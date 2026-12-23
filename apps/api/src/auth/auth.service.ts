import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import { createHash, randomUUID } from 'node:crypto';
import { and, count, eq, gt, isNull } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { DB, type Db } from '../db/db.module.js';
import {
  auditLogs,
  memberships,
  organizations,
  refreshTokens,
  users,
} from '../db/schema.js';
import { AuditService } from '../audit/audit.service.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import type { ClientInfo } from '../common/types.js';
import type {
  LoginInput,
  RegisterInput,
  RegisterInvitedInput,
  UpdateProfileInput,
} from './auth.schemas.js';
import { TeamService } from '../team/team.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import { TokensService, type IssuedSession } from './tokens.service.js';
import { TwoFactorService, type MfaChallenge } from './two-factor.service.js';
import { AccessService, accessColumns } from '../access/access.service.js';
import { PhoneVerificationService } from '../access/phone-verification.service.js';

/** Error code for a refresh that lost a race with another tab. The client should retry. */
export const REFRESH_RACE = 'refresh_race';

/** Wrong passwords accepted on one account, all addresses together, before it is paused. */
export const LOGIN_MAX_FAILURES = 10;
const LOGIN_PAUSE_MS = 15 * 60_000;

function isDuplicateEntry(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === 'ER_DUP_ENTRY' || e?.cause?.code === 'ER_DUP_ENTRY';
}

@Injectable()
export class AuthService {
  /** Used so a login with an unknown email takes as long as one with a wrong password. */
  private readonly dummyHash = hash(`dummy-${randomUUID()}`);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
    private readonly orgs: OrganizationsService,
    private readonly team: TeamService,
    private readonly twoFactor: TwoFactorService,
    private readonly verification: EmailVerificationService,
    private readonly access: AccessService,
    private readonly phones: PhoneVerificationService,
  ) {}

  async register(
    input: RegisterInput,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const [existing] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, input.email))
      .limit(1);
    if (existing)
      throw new ConflictException('An account already exists for this email');
    await this.phones.assertAvailable(input.phone);

    const userId = uuidv7();
    const organizationId = uuidv7();
    const passwordHash = await hash(input.password);

    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(users).values({
          id: userId,
          email: input.email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone,
          profession: input.profession,
          preferredLanguage: input.preferredLanguage ?? 'fr',
        });
        await tx.insert(organizations).values({
          id: organizationId,
          name: input.organization.name,
          kind: input.organization.kind,
          city: input.organization.city ?? null,
          defaultReportLanguage: input.preferredLanguage ?? 'fr',
        });
        await tx
          .insert(memberships)
          .values({ organizationId, userId, role: 'owner' });
      });
    } catch (err) {
      if (isDuplicateEntry(err))
        throw new ConflictException('An account already exists for this email');
      throw err;
    }

    await this.audit.log({
      action: 'auth.register',
      entityType: 'user',
      entityId: userId,
      userId,
      organizationId,
      client,
    });
    this.verification.sendInBackground(userId, client);
    this.phones.sendInBackground(userId, client);
    return this.tokens.issue(userId, input.email, client);
  }

  async registerInvited(
    input: RegisterInvitedInput,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const inv = await this.team.byToken(input.token);
    const [existing] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, inv.email))
      .limit(1);
    if (existing) {
      throw new ConflictException({
        message:
          'Un compte existe déjà pour cette adresse : connectez-vous pour accepter.',
        code: 'account_exists',
      });
    }
    await this.phones.assertAvailable(input.phone);
    const userId = uuidv7();
    const passwordHash = await hash(input.password);
    try {
      await this.db.transaction(async (tx) => {
        await tx.insert(users).values({
          id: userId,
          email: inv.email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone,
          profession: input.profession ?? null,
          // The link was delivered to this address, which proves the user can read it.
          emailVerifiedAt: new Date(),
        });
        await this.team.consume(tx, inv, userId);
      });
    } catch (err) {
      if (isDuplicateEntry(err))
        throw new ConflictException('An account already exists for this email');
      throw err;
    }
    await this.audit.log({
      action: 'auth.register_invited',
      entityType: 'user',
      entityId: userId,
      userId,
      organizationId: inv.organizationId,
      client,
      metadata: { role: inv.role },
    });
    this.phones.sendInBackground(userId, client);
    return this.tokens.issue(userId, inv.email, client);
  }

  /**
   * The per-address limit doesn't stop someone guessing one account from many addresses. Addresses
   * the user already signed in from are let through, so nobody can lock them out from afar.
   * shortcut: tries sent at the same instant are not counted yet, lock the row if bursts are seen.
   */
  private async assertNotGuessed(
    userId: string | undefined,
    auditId: string,
    client: ClientInfo,
  ) {
    const [{ failures }] = await this.db
      .select({ failures: count() })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, 'user'),
          eq(auditLogs.entityId, auditId),
          eq(auditLogs.action, 'auth.login_failed'),
          gt(auditLogs.createdAt, new Date(Date.now() - LOGIN_PAUSE_MS)),
        ),
      );
    if (failures < LOGIN_MAX_FAILURES) return;
    const [known] =
      userId && client.ip
        ? await this.db
            .select({ id: refreshTokens.id })
            .from(refreshTokens)
            .where(
              and(
                eq(refreshTokens.userId, userId),
                eq(refreshTokens.ip, client.ip),
              ),
            )
            .limit(1)
        : [];
    if (known) return;
    throw new HttpException(
      {
        message:
          'Trop d’essais sur ce compte. Réessayez dans 15 minutes, ou réinitialisez votre mot de passe.',
        code: 'login_paused',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  async login(
    input: LoginInput,
    client: ClientInfo,
  ): Promise<IssuedSession | MfaChallenge> {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        passwordHash: users.passwordHash,
        twoFactor: users.twoFactorMethod,
      })
      .from(users)
      .where(and(eq(users.email, input.email), isNull(users.deletedAt)))
      .limit(1);

    // Unknown emails are paused too, or the pause would tell which ones have an account.
    const auditId =
      user?.id ??
      createHash('sha256').update(input.email).digest('hex').slice(0, 36);
    await this.assertNotGuessed(user?.id, auditId, client);
    const valid = user
      ? await verify(user.passwordHash, input.password)
      : (await verify(await this.dummyHash, input.password), false);

    if (!user || !valid) {
      await this.audit.log({
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: auditId,
        userId: user?.id ?? null,
        client,
        metadata: user ? undefined : { reason: 'unknown_email' },
      });
      throw new UnauthorizedException('Invalid email or password');
    }

    if (user.twoFactor === 'totp') {
      await this.audit.log({
        action: 'auth.login_password_ok',
        entityType: 'user',
        entityId: user.id,
        userId: user.id,
        client,
      });
      return this.twoFactor.challenge(user.id);
    }
    await this.db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, user.id));
    await this.audit.log({
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      userId: user.id,
      client,
    });
    return this.tokens.issue(user.id, user.email, client);
  }

  async refresh(raw: string, client: ClientInfo): Promise<IssuedSession> {
    const result = await this.tokens.rotate(raw, client);
    if (result.ok) {
      if (result.recovered) {
        await this.audit.log({
          action: 'auth.refresh_recovered',
          entityType: 'user',
          entityId: result.session.userId,
          userId: result.session.userId,
          client,
          metadata: { reason: 'previous_reply_lost' },
        });
      }
      return result.session;
    }

    if (result.reason === 'reused') {
      await this.audit.log({
        action: 'auth.refresh_token_reused',
        entityType: 'user',
        entityId: result.userId,
        userId: result.userId,
        client,
        metadata: { effect: 'all_sessions_revoked' },
      });
    }
    if (result.reason === 'race') {
      throw new UnauthorizedException({
        message: 'Session refreshed in another tab',
        code: REFRESH_RACE,
      });
    }
    throw new UnauthorizedException('Session expired, please sign in again');
  }

  async logout(raw: string, client: ClientInfo): Promise<void> {
    const userId = await this.tokens.revoke(raw);
    if (userId) {
      await this.audit.log({
        action: 'auth.logout',
        entityType: 'user',
        entityId: userId,
        userId,
        client,
      });
    }
  }

  async updateProfile(
    userId: string,
    input: UpdateProfileInput,
    client: ClientInfo,
  ) {
    if (Object.keys(input).length > 0) {
      await this.db.update(users).set(input).where(eq(users.id, userId));
      await this.audit.log({
        action: 'user.profile_update',
        entityType: 'user',
        entityId: userId,
        userId,
        client,
        metadata: { fields: Object.keys(input) },
      });
    }
    return this.me(userId);
  }

  async me(userId: string) {
    const [user] = await this.db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        phone: users.phone,
        profession: users.profession,
        professionalTitle: users.professionalTitle,
        inpe: users.inpe,
        preferredLanguage: users.preferredLanguage,
        twoFactorMethod: users.twoFactorMethod,
        emailVerifiedAt: users.emailVerifiedAt,
        ...accessColumns,
      })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)));
    if (!user) throw new NotFoundException('User not found');
    const {
      trialEndsAt: _t,
      paidUntil: _p,
      suspendedAt: _s,
      accessStatus: _a,
      ...profile
    } = user;
    return {
      ...profile,
      access: await this.access.sync(userId, user),
      organizations: await this.orgs.listForUser(userId),
    };
  }
}
