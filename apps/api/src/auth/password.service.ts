import {
  ConflictException,
  GoneException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash, verify } from '@node-rs/argon2';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service.js';
import type { ClientInfo } from '../common/types.js';
import type { Env } from '../config.js';
import { DB, type Db } from '../db/db.module.js';
import { passwordResetTokens, users } from '../db/schema.js';
import { MailService } from '../mail/mail.service.js';
import { passwordChangedMail, passwordResetMail } from '../mail/templates.js';
import { TokensService, type IssuedSession } from './tokens.service.js';
import { TwoFactorService, type MfaChallenge } from './two-factor.service.js';

export const RESET_TTL_MS = 60 * 60 * 1000;
export const RESET_RESEND_MS = 60 * 1000;

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

@Injectable()
export class PasswordService {
  private readonly logger = new Logger('Password');

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly tokens: TokensService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
    private readonly twoFactor: TwoFactorService,
  ) {}

  private get web() {
    return this.config.get('WEB_ORIGIN', { infer: true });
  }

  /**
   * Starts a reset. Always resolves the same way, so the reply never tells whether an
   * account exists; the lookup and e-mail run after the response is sent.
   */
  requestReset(email: string, client: ClientInfo): void {
    this.sendReset(email, client).catch((err: Error) =>
      this.logger.error(`Reset request failed: ${err.message}`),
    );
  }

  /** Exposed for tests, which await it instead of racing the background send. */
  async sendReset(email: string, client: ClientInfo): Promise<void> {
    const [user] = await this.db
      .select({ id: users.id, email: users.email, firstName: users.firstName })
      .from(users)
      .where(and(eq(users.email, email), isNull(users.deletedAt)));
    if (!user) return;

    const [recent] = await this.db
      .select({ createdAt: passwordResetTokens.createdAt })
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.userId, user.id))
      .orderBy(desc(passwordResetTokens.createdAt))
      .limit(1);
    if (recent && Date.now() - recent.createdAt.getTime() < RESET_RESEND_MS)
      return;

    const token = randomBytes(32).toString('base64url');
    await this.db.transaction(async (tx) => {
      // Only the newest link works.
      await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(passwordResetTokens.userId, user.id),
            isNull(passwordResetTokens.usedAt),
          ),
        );
      await tx.insert(passwordResetTokens).values({
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + RESET_TTL_MS),
        ip: client.ip,
      });
    });
    const sent = await this.mail.send(
      passwordResetMail(
        user.email,
        user.firstName,
        `${this.web}/reset-password/${token}`,
      ),
    );
    await this.audit.log({
      action: 'auth.password_reset_requested',
      entityType: 'user',
      entityId: user.id,
      userId: user.id,
      client,
      metadata: { emailSent: sent },
    });
  }

  async lookup(token: string) {
    const row = await this.usable(token);
    const [user] = await this.db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, row.userId));
    return { email: user.email };
  }

  async reset(
    token: string,
    password: string,
    client: ClientInfo,
  ): Promise<IssuedSession | MfaChallenge> {
    const row = await this.usable(token);
    const passwordHash = await hash(password);
    await this.db.transaction(async (tx) => {
      const [used] = await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(passwordResetTokens.id, row.id),
            isNull(passwordResetTokens.usedAt),
          ),
        );
      if (used.affectedRows !== 1)
        throw new ConflictException({
          message: 'Ce lien a déjà été utilisé.',
          code: 'reset_used',
        });
      // Opening the link proves the inbox belongs to the user.
      const [user] = await tx
        .select({ verified: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.id, row.userId));
      await tx
        .update(users)
        .set({
          passwordHash,
          ...(user.verified ? {} : { emailVerifiedAt: new Date() }),
        })
        .where(eq(users.id, row.userId));
    });
    const session = await this.afterChange(
      row.userId,
      'auth.password_reset',
      client,
    );
    const [user] = await this.db
      .select({ twoFactor: users.twoFactorMethod })
      .from(users)
      .where(eq(users.id, row.userId));
    if (user.twoFactor !== 'totp') return session;
    await this.tokens.revoke(session.refreshToken);
    return this.twoFactor.challenge(row.userId);
  }

  async change(
    userId: string,
    current: string,
    next: string,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const [user] = await this.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId));
    if (!user || !(await verify(user.passwordHash, current))) {
      await this.audit.log({
        action: 'auth.password_change_failed',
        entityType: 'user',
        entityId: userId,
        userId,
        client,
      });
      throw new UnauthorizedException({
        message: 'Mot de passe actuel incorrect.',
        code: 'wrong_password',
      });
    }
    await this.db
      .update(users)
      .set({ passwordHash: await hash(next) })
      .where(eq(users.id, userId));
    return this.afterChange(userId, 'auth.password_change', client);
  }

  private async afterChange(
    userId: string,
    action: string,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    await this.tokens.revokeAll(userId);
    const [user] = await this.db
      .select({ email: users.email, firstName: users.firstName })
      .from(users)
      .where(eq(users.id, userId));
    const sent = await this.mail.send(
      passwordChangedMail(user.email, user.firstName, `${this.web}/login`),
    );
    await this.audit.log({
      action,
      entityType: 'user',
      entityId: userId,
      userId,
      client,
      metadata: { noticeSent: sent },
    });
    return this.tokens.issue(userId, user.email, client);
  }

  private async usable(token: string) {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token))
      throw new NotFoundException('Reset link not found');
    const [row] = await this.db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, sha256(token)));
    if (!row) throw new NotFoundException('Reset link not found');
    if (row.usedAt)
      throw new GoneException({
        message: 'Ce lien a déjà été utilisé ou remplacé par un plus récent.',
        code: 'reset_used',
      });
    if (row.expiresAt.getTime() <= Date.now()) {
      throw new GoneException({
        message: 'Ce lien a expiré. Demandez-en un nouveau.',
        code: 'reset_expired',
      });
    }
    return row;
  }
}
