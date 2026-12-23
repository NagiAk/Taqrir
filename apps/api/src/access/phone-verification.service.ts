import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, gt, isNotNull, ne } from 'drizzle-orm';
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { AuditService } from '../audit/audit.service.js';
import type { ClientInfo } from '../common/types.js';
import type { Env } from '../config.js';
import { DB, type Db } from '../db/db.module.js';
import { phoneVerifications, users } from '../db/schema.js';
import { mask, SmsService } from '../sms/sms.service.js';
import { AccessService } from './access.service.js';
import { normalizeMoroccanMobile, PHONE_HINT } from './phone.js';

export const CODE_TTL_MS = 10 * 60 * 1000;
export const RESEND_MS = 60 * 1000;
const MAX_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;
const DAY = 24 * 3600 * 1000;

const hashCode = (verificationId: string, code: string) =>
  createHash('sha256').update(`${verificationId}:${code}`).digest('hex');

/**
 * Confirms a user's mobile number with a 6-digit SMS code. The first confirmation starts the
 * free trial. A number can belong to one confirmed account only, so a new account can't
 * restart a trial with the same phone.
 */
@Injectable()
export class PhoneVerificationService {
  private readonly logger = new Logger('PhoneVerification');

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly sms: SmsService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  normalize(raw: string) {
    const phone = normalizeMoroccanMobile(raw);
    if (!phone)
      throw new BadRequestException({
        message: PHONE_HINT,
        code: 'invalid_phone',
      });
    return phone;
  }

  async assertAvailable(phone: string, userId?: string) {
    const [taken] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.phone, phone),
          isNotNull(users.phoneVerifiedAt),
          userId ? ne(users.id, userId) : undefined,
        ),
      )
      .limit(1);
    if (taken) {
      throw new ConflictException({
        message: 'Ce numéro est déjà utilisé par un autre compte Taqrir.',
        code: 'phone_in_use',
      });
    }
  }

  /**
   * Sends a code to `rawPhone`, or to the number already on the account. Until confirmed, a
   * new number replaces the unconfirmed one; a confirmed number stays until the new one is.
   */
  async send(userId: string, rawPhone: string | undefined, client: ClientInfo) {
    const [user] = await this.db
      .select({ phone: users.phone, verifiedAt: users.phoneVerifiedAt })
      .from(users)
      .where(eq(users.id, userId));
    if (!user) throw new NotFoundException('User not found');
    const phone = rawPhone
      ? this.normalize(rawPhone)
      : user.phone
        ? normalizeMoroccanMobile(user.phone)
        : null;
    if (!phone)
      throw new BadRequestException({
        message: 'Indiquez votre numéro de mobile.',
        code: 'phone_missing',
      });
    if (user.verifiedAt && phone === user.phone) {
      throw new ConflictException({
        message: 'Ce numéro est déjà confirmé.',
        code: 'already_verified',
      });
    }
    await this.assertAvailable(phone, userId);

    const now = Date.now();
    const recent = await this.db
      .select({ createdAt: phoneVerifications.createdAt })
      .from(phoneVerifications)
      .where(
        and(
          eq(phoneVerifications.userId, userId),
          gt(phoneVerifications.createdAt, new Date(now - 3600_000)),
        ),
      )
      .orderBy(desc(phoneVerifications.createdAt));
    const last = recent[0]?.createdAt;
    if (last && now - last.getTime() < RESEND_MS) {
      const retryAfter = Math.ceil((RESEND_MS - (now - last.getTime())) / 1000);
      throw new HttpException(
        {
          message: `Patientez ${retryAfter} s avant de redemander un code.`,
          code: 'too_soon',
          retryAfter,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (recent.length >= MAX_PER_HOUR) {
      throw new HttpException(
        {
          message: 'Trop de codes demandés : réessayez dans une heure.',
          code: 'too_many_codes',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const id = uuidv7();
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.db.insert(phoneVerifications).values({
      id,
      userId,
      phone,
      codeHash: hashCode(id, code),
      expiresAt: new Date(now + CODE_TTL_MS),
    });
    if (!user.verifiedAt)
      await this.db.update(users).set({ phone }).where(eq(users.id, userId));

    const sent = await this.sms.send({
      to: phone,
      text: `Taqrir : votre code de vérification est ${code}. Il expire dans 10 minutes.`,
    });
    await this.audit.log({
      action: 'user.phone_code_sent',
      entityType: 'user',
      entityId: userId,
      userId,
      client,
      metadata: { to: mask(phone), sent },
    });
    return {
      sentTo: mask(phone),
      phone,
      sent,
      expiresInSeconds: CODE_TTL_MS / 1000,
      resendInSeconds: RESEND_MS / 1000,
    };
  }

  sendInBackground(userId: string, client: ClientInfo) {
    this.send(userId, undefined, client).catch((err: Error) =>
      this.logger.error(`Phone code failed: ${err.message}`),
    );
  }

  async verify(userId: string, code: string, client: ClientInfo) {
    // Locked until the try is counted, so codes sent in parallel can't exceed MAX_ATTEMPTS. A
    // wrong code is returned, not thrown, or the rollback would forget the try.
    const { row, ok } = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(phoneVerifications)
        .where(eq(phoneVerifications.userId, userId))
        .orderBy(desc(phoneVerifications.createdAt))
        .limit(1)
        .for('update');
      if (!row || row.usedAt || row.expiresAt < new Date()) {
        throw new BadRequestException({
          message: 'Ce code a expiré : demandez-en un nouveau.',
          code: 'code_expired',
        });
      }
      if (row.attempts >= MAX_ATTEMPTS) {
        throw new HttpException(
          {
            message: 'Trop d’essais : demandez un nouveau code.',
            code: 'too_many_attempts',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const ok = timingSafeEqual(
        Buffer.from(hashCode(row.id, code)),
        Buffer.from(row.codeHash),
      );
      if (!ok)
        await tx
          .update(phoneVerifications)
          .set({ attempts: row.attempts + 1 })
          .where(eq(phoneVerifications.id, row.id));
      return { row, ok };
    });
    if (!ok) {
      const left = MAX_ATTEMPTS - row.attempts - 1;
      throw new BadRequestException({
        message: left
          ? `Code incorrect (${left} essai${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}).`
          : 'Code incorrect : demandez un nouveau code.',
        code: 'invalid_code',
      });
    }

    await this.assertAvailable(row.phone, userId);
    const trialDays = this.config.get('TRIAL_DAYS', { infer: true });
    const now = new Date();
    const startedTrial = await this.db.transaction(async (tx) => {
      await tx
        .update(phoneVerifications)
        .set({ usedAt: now })
        .where(eq(phoneVerifications.id, row.id));
      const [u] = await tx
        .select({ trialEndsAt: users.trialEndsAt })
        .from(users)
        .where(eq(users.id, userId))
        .for('update');
      const trialEndsAt =
        u?.trialEndsAt ?? new Date(now.getTime() + trialDays * DAY);
      await tx
        .update(users)
        .set({ phone: row.phone, phoneVerifiedAt: now, trialEndsAt })
        .where(eq(users.id, userId));
      return !u?.trialEndsAt;
    });
    await this.audit.log({
      action: 'user.phone_verified',
      entityType: 'user',
      entityId: userId,
      userId,
      client,
      metadata: { to: mask(row.phone), startedTrial },
    });
    return { access: await this.access.of(userId), startedTrial };
  }
}
