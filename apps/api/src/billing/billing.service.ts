import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, isNull, like, or, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import {
  accessColumns,
  AccessService,
  computeAccess,
} from '../access/access.service.js';
import { DB, type Db } from '../db/db.module.js';
import { payments, subscriptions, users } from '../db/schema.js';
import type { ActivateInput, ListAccountsQuery } from './billing.schemas.js';

const DAY = 24 * 3600 * 1000;

function addMonths(from: Date, months: number) {
  const d = new Date(from);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  // 31 Jan + 1 month → 28/29 Feb, not 3 March.
  if (d.getUTCDate() < day) d.setUTCDate(0);
  return d;
}

@Injectable()
export class BillingService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly access: AccessService,
  ) {}

  async listAccounts(query: ListAccountsQuery) {
    const term = query.search
      ? `%${query.search.replace(/[%_\\]/g, '\\$&')}%`
      : null;
    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        phone: users.phone,
        profession: users.profession,
        createdAt: users.createdAt,
        lastLoginAt: users.lastLoginAt,
        ...accessColumns,
        // Written out in full: inside a select list drizzle leaves column names unqualified.
        clinics: sql<
          string | null
        >`(select group_concat(o.name order by o.name separator ' · ') from memberships m join organizations o on o.id = m.organization_id where m.user_id = users.id and o.deleted_at is null)`,
      })
      .from(users)
      .where(
        and(
          isNull(users.deletedAt),
          term
            ? or(
                like(users.email, term),
                like(users.firstName, term),
                like(users.lastName, term),
                like(users.phone, term),
              )
            : undefined,
        ),
      )
      .orderBy(desc(users.createdAt))
      .limit(300);

    const now = new Date();
    return rows
      .map((r) => {
        const {
          trialEndsAt: _t,
          paidUntil: _p,
          suspendedAt,
          accessStatus: _a,
          isPlatformAdmin,
          phoneVerifiedAt,
          ...rest
        } = r;
        return {
          ...rest,
          isPlatformAdmin,
          phoneVerifiedAt,
          suspendedAt,
          access: computeAccess(r, now),
        };
      })
      .filter((r) => !query.status || r.access.status === query.status);
  }

  async history(userId: string) {
    await this.find(userId);
    return this.db
      .select({
        id: subscriptions.id,
        start: subscriptions.currentPeriodStart,
        end: subscriptions.currentPeriodEnd,
        createdAt: subscriptions.createdAt,
        amountMadCents: payments.amountMadCents,
        method: payments.method,
        reference: payments.reference,
        recordedBy: sql<
          string | null
        >`concat(${users.firstName}, ' ', ${users.lastName})`,
      })
      .from(subscriptions)
      .leftJoin(payments, eq(payments.subscriptionId, subscriptions.id))
      .leftJoin(users, eq(users.id, subscriptions.createdById))
      .where(eq(subscriptions.userId, userId))
      .orderBy(desc(subscriptions.createdAt));
  }

  /**
   * Records a payment and opens a paid period of `months`, starting now or, when one is
   * still running, where it ends (paying early never loses days).
   */
  async activate(userId: string, input: ActivateInput, adminId: string) {
    const end = await this.db.transaction(async (tx) => {
      const [u] = await tx
        .select({ paidUntil: users.paidUntil })
        .from(users)
        .where(eq(users.id, userId))
        .for('update');
      if (!u) throw new NotFoundException('User not found');
      const now = new Date();
      const start = u.paidUntil && u.paidUntil > now ? u.paidUntil : now;
      const end = addMonths(start, input.months);
      const subscriptionId = uuidv7();
      await tx.insert(subscriptions).values({
        id: subscriptionId,
        userId,
        status: 'active',
        currentPeriodStart: start,
        currentPeriodEnd: end,
        createdById: adminId,
      });
      await tx.insert(payments).values({
        userId,
        subscriptionId,
        amountMadCents: Math.round(input.amountMad * 100),
        method: input.method,
        status: 'confirmed',
        reference: input.reference ?? null,
        confirmedById: adminId,
        paidAt: now,
      });
      await tx
        .update(users)
        .set({ paidUntil: end })
        .where(eq(users.id, userId));
      return end;
    });
    return { paidUntil: end, access: await this.access.of(userId) };
  }

  async extendTrial(userId: string, days: number) {
    const u = await this.find(userId);
    const now = Date.now();
    const base =
      u.trialEndsAt && u.trialEndsAt.getTime() > now
        ? u.trialEndsAt.getTime()
        : now;
    const trialEndsAt = new Date(base + days * DAY);
    await this.db
      .update(users)
      .set({ trialEndsAt })
      .where(eq(users.id, userId));
    return { trialEndsAt, access: await this.access.of(userId) };
  }

  async setSuspended(userId: string, suspended: boolean, adminId: string) {
    if (userId === adminId)
      throw new BadRequestException('You cannot suspend your own account');
    await this.find(userId);
    await this.db
      .update(users)
      .set({ suspendedAt: suspended ? new Date() : null })
      .where(eq(users.id, userId));
    return { access: await this.access.of(userId) };
  }

  async isPlatformAdmin(userId: string) {
    const [u] = await this.db
      .select({ admin: users.isPlatformAdmin })
      .from(users)
      .where(eq(users.id, userId));
    return !!u?.admin;
  }

  private async find(userId: string) {
    const [u] = await this.db
      .select({ id: users.id, trialEndsAt: users.trialEndsAt })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)));
    if (!u) throw new NotFoundException('User not found');
    return u;
  }
}
