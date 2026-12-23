import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { verify } from '@node-rs/argon2';
import { and, count, eq, isNull } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { ClientInfo } from '../common/types.js';
import type { Env } from '../config.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  memberships,
  organizations,
  recoveryCodes,
  users,
} from '../db/schema.js';
import { MailService } from '../mail/mail.service.js';
import { twoFactorNoticeMail, type TwoFactorEvent } from '../mail/templates.js';
import { TokensService, type IssuedSession } from './tokens.service.js';
import {
  base32Encode,
  generateSecret,
  otpauthUrl,
  verifyTotp,
} from './totp.js';

export type MfaChallenge = { mfaRequired: true; mfaToken: string };

export const MFA_TOKEN_TTL = '5m';
export const MFA_MAX_FAILURES = 5;
export const MFA_LOCK_MS = 15 * 60 * 1000;
export const RECOVERY_CODE_COUNT = 10;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
const normalizeRecovery = (code: string) =>
  code.toLowerCase().replace(/[^a-z0-9]/g, '');

@Injectable()
export class TwoFactorService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly jwt: JwtService,
    private readonly tokens: TokensService,
    private readonly crypto: CryptoService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** Short-lived proof that the password step passed. Never accepted as an access token. */
  async challenge(userId: string): Promise<MfaChallenge> {
    return {
      mfaRequired: true,
      mfaToken: await this.jwt.signAsync(
        { sub: userId, typ: 'mfa' },
        { expiresIn: MFA_TOKEN_TTL },
      ),
    };
  }

  async completeLogin(
    mfaToken: string,
    code: string,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    let userId: string;
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; typ: string }>(
        mfaToken,
      );
      if (payload.typ !== 'mfa') throw new Error('wrong token type');
      userId = payload.sub;
    } catch {
      throw new UnauthorizedException({
        message: 'La vérification a expiré : reconnectez-vous.',
        code: 'mfa_expired',
      });
    }
    const result = await this.checkCode(userId, code, client);
    const [user] = await this.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, userId));
    await this.db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, userId));
    await this.audit.log({
      action: 'auth.login',
      entityType: 'user',
      entityId: userId,
      userId,
      client,
      metadata: { secondFactor: result.method },
    });
    return this.tokens.issue(userId, user.email, client);
  }

  /**
   * Checks an authenticator code, or a recovery code (used up). Wrong codes count towards a
   * temporary lock of the second step, which holds whatever the IP.
   */
  async checkCode(
    userId: string,
    code: string,
    client: ClientInfo,
  ): Promise<{ method: 'totp' | 'recovery' }> {
    // The row stays locked until the verdict is stored: codes sent in parallel are checked one
    // at a time, so a burst can't get past the lock. A failure is returned, not thrown, or the
    // rollback would forget it.
    const result = await this.db.transaction(async (tx) => {
      const [user] = await tx
        .select({
          method: users.twoFactorMethod,
          secretEnc: users.totpSecretEnc,
          lastStep: users.totpLastStep,
          failures: users.mfaFailures,
          lockedUntil: users.mfaLockedUntil,
          email: users.email,
          firstName: users.firstName,
        })
        .from(users)
        .where(and(eq(users.id, userId), isNull(users.deletedAt)))
        .for('update');
      if (!user || user.method !== 'totp' || !user.secretEnc) {
        throw new UnauthorizedException({
          message: 'La vérification a expiré : reconnectez-vous.',
          code: 'mfa_expired',
        });
      }
      if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
        throw new HttpException(
          {
            message:
              'Trop de codes incorrects. Réessayez dans quelques minutes.',
            code: 'mfa_locked',
            retryAt: user.lockedUntil,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      const clean = code.replace(/\s/g, '');
      if (/^\d{6}$/.test(clean)) {
        const step = verifyTotp(
          this.crypto.decrypt(user.secretEnc),
          clean,
          user.lastStep,
        );
        if (step !== null) {
          await tx
            .update(users)
            .set({ totpLastStep: step, mfaFailures: 0, mfaLockedUntil: null })
            .where(eq(users.id, userId));
          return { method: 'totp' as const, user };
        }
      } else {
        const normalized = normalizeRecovery(clean);
        if (normalized.length === 10) {
          const [res] = await tx
            .update(recoveryCodes)
            .set({ usedAt: new Date() })
            .where(
              and(
                eq(recoveryCodes.userId, userId),
                eq(recoveryCodes.codeHash, sha256(normalized)),
                isNull(recoveryCodes.usedAt),
              ),
            );
          if (res.affectedRows === 1) {
            await tx
              .update(users)
              .set({ mfaFailures: 0, mfaLockedUntil: null })
              .where(eq(users.id, userId));
            return { method: 'recovery' as const, user };
          }
        }
      }

      const failures = user.failures + 1;
      const lock = failures >= MFA_MAX_FAILURES;
      await tx
        .update(users)
        .set(
          lock
            ? {
                mfaFailures: 0,
                mfaLockedUntil: new Date(Date.now() + MFA_LOCK_MS),
              }
            : { mfaFailures: failures },
        )
        .where(eq(users.id, userId));
      return { method: null, lock };
    });

    if (result.method === null) {
      await this.audit.log({
        action: result.lock ? 'auth.mfa_locked' : 'auth.mfa_failed',
        entityType: 'user',
        entityId: userId,
        userId,
        client,
      });
      throw new UnauthorizedException({
        message: 'Code incorrect.',
        code: 'invalid_code',
      });
    }
    if (result.method === 'recovery') {
      const remaining = await this.recoveryLeft(userId);
      await this.notify(
        result.user,
        'recovery_used',
        client,
        userId,
        remaining,
      );
    }
    return { method: result.method };
  }

  async status(userId: string) {
    const [user] = await this.db
      .select({
        method: users.twoFactorMethod,
        enabledAt: users.twoFactorEnabledAt,
      })
      .from(users)
      .where(eq(users.id, userId));
    if (!user) throw new NotFoundException('User not found');
    const enabled = user.method === 'totp';
    return {
      enabled,
      enabledAt: enabled ? user.enabledAt : null,
      recoveryCodesLeft: enabled ? await this.recoveryLeft(userId) : 0,
      requiredBy: await this.requiringClinics(userId),
    };
  }

  async setup(userId: string) {
    const [user] = await this.db
      .select({ method: users.twoFactorMethod, email: users.email })
      .from(users)
      .where(eq(users.id, userId));
    if (user.method !== 'none')
      throw new ConflictException({
        message: 'La double authentification est déjà activée.',
        code: 'already_enabled',
      });
    const secret = generateSecret();
    await this.db
      .update(users)
      .set({ totpSecretEnc: this.crypto.encrypt(secret), totpLastStep: null })
      .where(eq(users.id, userId));
    return { secret, otpauthUrl: otpauthUrl(secret, user.email) };
  }

  async enable(userId: string, code: string, client: ClientInfo) {
    const [user] = await this.db
      .select({
        method: users.twoFactorMethod,
        secretEnc: users.totpSecretEnc,
        email: users.email,
        firstName: users.firstName,
      })
      .from(users)
      .where(eq(users.id, userId));
    if (user.method !== 'none')
      throw new ConflictException({
        message: 'La double authentification est déjà activée.',
        code: 'already_enabled',
      });
    if (!user.secretEnc)
      throw new ConflictException({
        message: 'Commencez par scanner le QR code.',
        code: 'setup_required',
      });
    const step = verifyTotp(this.crypto.decrypt(user.secretEnc), code, null);
    if (step === null) {
      throw new UnauthorizedException({
        message:
          'Code incorrect. Vérifiez que l’heure de votre téléphone est à jour.',
        code: 'invalid_code',
      });
    }
    const codes = await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          twoFactorMethod: 'totp',
          twoFactorEnabledAt: new Date(),
          totpLastStep: step,
          mfaFailures: 0,
          mfaLockedUntil: null,
        })
        .where(eq(users.id, userId));
      return this.replaceRecoveryCodes(tx, userId);
    });
    await this.notify(user, 'enabled', client, userId);
    return { recoveryCodes: codes };
  }

  async disable(
    userId: string,
    password: string,
    code: string,
    client: ClientInfo,
  ) {
    await this.checkPassword(userId, password, client);
    const required = await this.requiringClinics(userId);
    if (required.length) {
      throw new ConflictException({
        message: `La double authentification est obligatoire dans : ${required.map((o) => o.name).join(', ')}.`,
        code: 'two_factor_required_by_clinic',
      });
    }
    await this.checkCode(userId, code, client);
    const [user] = await this.db
      .select({ email: users.email, firstName: users.firstName })
      .from(users)
      .where(eq(users.id, userId));
    await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          twoFactorMethod: 'none',
          totpSecretEnc: null,
          totpLastStep: null,
          twoFactorEnabledAt: null,
        })
        .where(eq(users.id, userId));
      await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    });
    await this.notify(user, 'disabled', client, userId);
  }

  async regenerateRecoveryCodes(
    userId: string,
    password: string,
    client: ClientInfo,
  ) {
    await this.checkPassword(userId, password, client);
    const [user] = await this.db
      .select({
        method: users.twoFactorMethod,
        email: users.email,
        firstName: users.firstName,
      })
      .from(users)
      .where(eq(users.id, userId));
    if (user.method !== 'totp')
      throw new ConflictException({
        message: 'La double authentification n’est pas activée.',
        code: 'not_enabled',
      });
    const codes = await this.db.transaction((tx) =>
      this.replaceRecoveryCodes(tx, userId),
    );
    await this.notify(user, 'recovery_regenerated', client, userId);
    return { recoveryCodes: codes };
  }

  async requiringClinics(userId: string) {
    return this.db
      .select({ id: organizations.id, name: organizations.name })
      .from(memberships)
      .innerJoin(
        organizations,
        eq(organizations.id, memberships.organizationId),
      )
      .where(
        and(
          eq(memberships.userId, userId),
          eq(organizations.requireTwoFactor, true),
          isNull(organizations.deletedAt),
        ),
      );
  }

  private async replaceRecoveryCodes(
    tx: Parameters<Parameters<Db['transaction']>[0]>[0],
    userId: string,
  ) {
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
      const raw = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
      return `${raw.slice(0, 5)}-${raw.slice(5)}`;
    });
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx
      .insert(recoveryCodes)
      .values(
        codes.map((c) => ({ userId, codeHash: sha256(normalizeRecovery(c)) })),
      );
    return codes;
  }

  private async recoveryLeft(userId: string) {
    const [row] = await this.db
      .select({ n: count() })
      .from(recoveryCodes)
      .where(
        and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt)),
      );
    return row.n;
  }

  private async checkPassword(
    userId: string,
    password: string,
    client: ClientInfo,
  ) {
    const [user] = await this.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId));
    if (!user || !(await verify(user.passwordHash, password))) {
      await this.audit.log({
        action: 'auth.password_check_failed',
        entityType: 'user',
        entityId: userId,
        userId,
        client,
      });
      throw new UnauthorizedException({
        message: 'Mot de passe incorrect.',
        code: 'wrong_password',
      });
    }
  }

  private async notify(
    user: { email: string; firstName: string },
    event: TwoFactorEvent,
    client: ClientInfo,
    userId: string,
    remaining?: number,
  ) {
    const url = `${this.config.get('WEB_ORIGIN', { infer: true })}/app/settings#securite`;
    const sent = await this.mail.send(
      twoFactorNoticeMail(user.email, user.firstName, event, url, remaining),
    );
    await this.audit.log({
      action: `auth.2fa_${event}`,
      entityType: 'user',
      entityId: userId,
      userId,
      client,
      metadata: { noticeSent: sent },
    });
  }
}
