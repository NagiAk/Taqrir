import {
  GoneException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { ClientInfo } from '../common/types.js';
import type { Env } from '../config.js';
import { DB, type Db } from '../db/db.module.js';
import { emailVerificationTokens, users } from '../db/schema.js';
import { MailService } from '../mail/mail.service.js';
import { verifyEmailMail } from '../mail/templates.js';

export const VERIFY_TTL_MS = 48 * 60 * 60 * 1000;
export const VERIFY_RESEND_MS = 60 * 1000;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

@Injectable()
export class EmailVerificationService {
  private readonly logger = new Logger('EmailVerification');

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  sendInBackground(userId: string, client: ClientInfo): void {
    this.send(userId, client).catch((err: Error) =>
      this.logger.error(`Verification e-mail failed: ${err.message}`),
    );
  }

  async send(
    userId: string,
    client: ClientInfo,
  ): Promise<'sent' | 'not_sent' | 'already_verified' | 'too_soon'> {
    const [user] = await this.db
      .select({
        email: users.email,
        firstName: users.firstName,
        verified: users.emailVerifiedAt,
      })
      .from(users)
      .where(eq(users.id, userId));
    if (!user) throw new NotFoundException('User not found');
    if (user.verified) return 'already_verified';

    const [recent] = await this.db
      .select({ createdAt: emailVerificationTokens.createdAt })
      .from(emailVerificationTokens)
      .where(eq(emailVerificationTokens.userId, userId))
      .orderBy(desc(emailVerificationTokens.createdAt))
      .limit(1);
    if (recent && Date.now() - recent.createdAt.getTime() < VERIFY_RESEND_MS)
      return 'too_soon';

    const token = randomBytes(32).toString('base64url');
    await this.db.insert(emailVerificationTokens).values({
      userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
    });
    const sent = await this.mail.send(
      verifyEmailMail(
        user.email,
        user.firstName,
        `${this.config.get('WEB_ORIGIN', { infer: true })}/verify-email/${token}`,
      ),
    );
    await this.audit.log({
      action: 'auth.email_verification_sent',
      entityType: 'user',
      entityId: userId,
      userId,
      client,
      metadata: { emailSent: sent },
    });
    return sent ? 'sent' : 'not_sent';
  }

  async verify(token: string, client: ClientInfo) {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token))
      throw new NotFoundException('Verification link not found');
    const [row] = await this.db
      .select()
      .from(emailVerificationTokens)
      .where(eq(emailVerificationTokens.tokenHash, sha256(token)));
    if (!row) throw new NotFoundException('Verification link not found');
    const [user] = await this.db
      .select({ email: users.email, verified: users.emailVerifiedAt })
      .from(users)
      .where(and(eq(users.id, row.userId), isNull(users.deletedAt)));
    if (!user) throw new NotFoundException('Verification link not found');
    if (user.verified) return { email: user.email, alreadyVerified: true };
    if (row.expiresAt.getTime() <= Date.now()) {
      throw new GoneException({
        message:
          'Ce lien a expiré. Demandez-en un nouveau depuis votre compte.',
        code: 'verify_expired',
      });
    }
    await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ emailVerifiedAt: new Date() })
        .where(eq(users.id, row.userId));
      await tx
        .update(emailVerificationTokens)
        .set({ usedAt: new Date() })
        .where(eq(emailVerificationTokens.id, row.id));
    });
    await this.audit.log({
      action: 'auth.email_verified',
      entityType: 'user',
      entityId: row.userId,
      userId: row.userId,
      client,
    });
    return { email: user.email, alreadyVerified: false };
  }
}
