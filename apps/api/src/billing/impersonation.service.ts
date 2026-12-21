import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { alias } from 'drizzle-orm/mysql-core';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import type { ClientInfo } from '../common/types.js';
import { DB, type Db } from '../db/db.module.js';
import { impersonations, users } from '../db/schema.js';
import { MailService } from '../mail/mail.service.js';
import { supportAccessMail } from '../mail/templates.js';

/** How long a support access lasts. No refresh: a new access is needed after it. */
export const IMPERSONATION_MINUTES = 30;

/**
 * Platform admins opening someone's account to help them. The access token names an
 * `impersonations` row that every request checks; the admin's own session is untouched.
 * The owner is told by e-mail, and everything done meanwhile is logged with the admin's id.
 */
@Injectable()
export class ImpersonationService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly jwt: JwtService,
    private readonly mail: MailService,
  ) {}

  async start(
    adminId: string,
    userId: string,
    reason: string,
    client: ClientInfo,
  ) {
    if (adminId === userId)
      throw new BadRequestException('Vous êtes déjà dans votre compte.');
    const [user] = await this.db
      .select({
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        isPlatformAdmin: users.isPlatformAdmin,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(eq(users.id, userId));
    if (!user || user.deletedAt)
      throw new NotFoundException('Account not found');
    if (user.isPlatformAdmin)
      throw new ForbiddenException({
        message:
          'Le compte d’un autre membre de l’équipe Taqrir ne s’ouvre pas.',
        code: 'impersonation_admin',
      });

    const id = uuidv7();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + IMPERSONATION_MINUTES * 60_000);
    await this.db.transaction(async (tx) => {
      // One access at a time per admin.
      await tx
        .update(impersonations)
        .set({ endedAt: now })
        .where(
          and(
            eq(impersonations.adminId, adminId),
            isNull(impersonations.endedAt),
          ),
        );
      await tx.insert(impersonations).values({
        id,
        adminId,
        userId,
        reason,
        expiresAt,
        ip: client.ip,
        userAgent: client.userAgent,
      });
    });
    const accessToken = await this.jwt.signAsync(
      { sub: userId, email: user.email, typ: 'access', imp: id, act: adminId },
      { expiresIn: `${IMPERSONATION_MINUTES}m` },
    );
    const emailSent = await this.mail.send(
      supportAccessMail({
        to: user.email,
        firstName: user.firstName,
        reason,
        minutes: IMPERSONATION_MINUTES,
      }),
    );
    return {
      id,
      accessToken,
      expiresAt,
      user: { id: userId, firstName: user.firstName, lastName: user.lastName },
      emailSent,
    };
  }

  async current(impersonationId: string) {
    const admin = alias(users, 'admin');
    const [row] = await this.db
      .select({
        id: impersonations.id,
        reason: impersonations.reason,
        expiresAt: impersonations.expiresAt,
        startedAt: impersonations.createdAt,
        admin: { firstName: admin.firstName, lastName: admin.lastName },
      })
      .from(impersonations)
      .innerJoin(admin, eq(admin.id, impersonations.adminId))
      .where(eq(impersonations.id, impersonationId));
    return row ?? null;
  }

  async end(impersonationId: string) {
    await this.db
      .update(impersonations)
      .set({ endedAt: new Date() })
      .where(
        and(
          eq(impersonations.id, impersonationId),
          isNull(impersonations.endedAt),
        ),
      );
  }

  history(userId: string) {
    const admin = alias(users, 'admin');
    return this.db
      .select({
        id: impersonations.id,
        reason: impersonations.reason,
        startedAt: impersonations.createdAt,
        endedAt: impersonations.endedAt,
        expiresAt: impersonations.expiresAt,
        admin: { firstName: admin.firstName, lastName: admin.lastName },
      })
      .from(impersonations)
      .innerJoin(admin, eq(admin.id, impersonations.adminId))
      .where(eq(impersonations.userId, userId))
      .orderBy(desc(impersonations.createdAt))
      .limit(20);
  }

  live() {
    return this.db
      .select({ id: impersonations.id, userId: impersonations.userId })
      .from(impersonations)
      .where(
        and(
          isNull(impersonations.endedAt),
          gt(impersonations.expiresAt, new Date()),
        ),
      );
  }
}
