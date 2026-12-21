import { Inject, Injectable } from '@nestjs/common';
import type { AnyMySqlColumn } from 'drizzle-orm/mysql-core';
import {
  and,
  count,
  eq,
  gte,
  isNotNull,
  isNull,
  lt,
  notLike,
  sql,
} from 'drizzle-orm';
import { accessColumns, computeAccess } from '../access/access.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  appointments,
  assessmentSessions,
  libraryTemplates,
  organizations,
  patients,
  payments,
  reports,
  therapySessions,
  users,
} from '../db/schema.js';
import { DEMO_EMAIL_DOMAIN } from '../demo/demo-data.js';

const DAY = 24 * 3600 * 1000;

const monthStart = (now: Date, back = 0) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
const monthKey = (d: Date) => d.toISOString().slice(0, 7);

const weekStart = (d: Date) => {
  const x = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x;
};

function series(
  keys: string[],
  rows: { key: string; n: number }[],
  value = 'count',
) {
  const by = new Map(rows.map((r) => [r.key, Number(r.n)]));
  return keys.map((key) => ({ period: key, [value]: by.get(key) ?? 0 }));
}

/**
 * Platform figures for Taqrir's staff: accounts and their access, sign-ups, revenue, and how
 * much the product is used. Counts only, never patient data. Demo clinics and staff accounts
 * are left out.
 */
@Injectable()
export class StatsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async overview(now = new Date()) {
    const realUser = and(
      isNull(users.deletedAt),
      eq(users.isPlatformAdmin, false),
      notLike(users.email, `%@${DEMO_EMAIL_DOMAIN}`),
    );
    const realOrg = and(
      isNull(organizations.deletedAt),
      isNull(organizations.demoExpiresAt),
    );
    const months = Array.from({ length: 12 }, (_, i) =>
      monthKey(monthStart(now, 11 - i)),
    );
    const since12m = monthStart(now, 11);
    const since6m = monthStart(now, 5);
    const thisWeek = weekStart(now);
    const weeks = Array.from({ length: 12 }, (_, i) =>
      new Date(thisWeek.getTime() - (11 - i) * 7 * DAY)
        .toISOString()
        .slice(0, 10),
    );

    const people = await this.db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        createdAt: users.createdAt,
        lastLoginAt: users.lastLoginAt,
        ...accessColumns,
      })
      .from(users)
      .where(realUser);
    const byStatus = {
      phone_required: 0,
      trial: 0,
      active: 0,
      expired: 0,
      suspended: 0,
    };
    const trialsEnding: {
      id: string;
      name: string;
      email: string;
      until: Date;
      daysLeft: number;
    }[] = [];
    const renewalsDue: typeof trialsEnding = [];
    let trialsOver = 0;
    let paidEver = 0;
    for (const u of people) {
      const access = computeAccess(u, now);
      byStatus[access.status] += 1;
      const row = {
        id: u.id,
        name: `${u.firstName} ${u.lastName}`,
        email: u.email,
      };
      if (
        access.status === 'trial' &&
        u.trialEndsAt &&
        u.trialEndsAt.getTime() - now.getTime() <= 7 * DAY
      )
        trialsEnding.push({
          ...row,
          until: u.trialEndsAt,
          daysLeft: access.daysLeft ?? 0,
        });
      if (
        access.status === 'active' &&
        u.paidUntil &&
        u.paidUntil.getTime() - now.getTime() <= 14 * DAY
      )
        renewalsDue.push({
          ...row,
          until: u.paidUntil,
          daysLeft: access.daysLeft ?? 0,
        });
      if (u.paidUntil) paidEver += 1;
      if (u.paidUntil || (u.trialEndsAt && u.trialEndsAt <= now))
        trialsOver += 1;
    }
    const since = (days: number) => now.getTime() - days * DAY;
    const signups = people.filter((u) => u.createdAt >= monthStart(now)).length;
    const signupsLast = people.filter(
      (u) => u.createdAt >= monthStart(now, 1) && u.createdAt < monthStart(now),
    ).length;
    const weekRows = new Map<string, number>();
    for (const u of people) {
      const key = weekStart(u.createdAt).toISOString().slice(0, 10);
      weekRows.set(key, (weekRows.get(key) ?? 0) + 1);
    }

    const paidOn = sql`coalesce(${payments.paidAt}, ${payments.createdAt})`;
    const revenueRows = await this.db
      .select({
        key: sql<string>`date_format(${paidOn}, '%Y-%m')`,
        n: sql<number>`sum(${payments.amountMadCents})`,
        payments: count(),
      })
      .from(payments)
      .where(and(eq(payments.status, 'confirmed'), gte(paidOn, since12m)))
      .groupBy(sql`1`);
    const revenue = months.map((m) => {
      const r = revenueRows.find((x) => x.key === m);
      return {
        period: m,
        amountMadCents: Number(r?.n ?? 0),
        payments: Number(r?.payments ?? 0),
      };
    });

    const kinds = await this.db
      .select({ kind: organizations.kind, n: count() })
      .from(organizations)
      .where(realOrg)
      .groupBy(organizations.kind);

    const inRealOrg = (col: AnyMySqlColumn) =>
      sql`${col} in (select o.id from organizations o where o.deleted_at is null and o.demo_expires_at is null)`;
    const perMonth = async (
      table: typeof assessmentSessions | typeof therapySessions,
      at: Parameters<typeof gte>[0],
      org: AnyMySqlColumn,
      extra?: ReturnType<typeof and>,
    ) =>
      series(
        months.slice(6),
        await this.db
          .select({ key: sql<string>`date_format(${at}, '%Y-%m')`, n: count() })
          .from(table)
          .where(and(gte(at, since6m), inRealOrg(org), extra))
          .groupBy(sql`1`),
      );
    const [[patientCount], [apptCount], [library]] = await Promise.all([
      this.db
        .select({ n: count() })
        .from(patients)
        .where(
          and(isNull(patients.archivedAt), inRealOrg(patients.organizationId)),
        ),
      this.db
        .select({ n: count() })
        .from(appointments)
        .where(
          and(
            gte(appointments.startsAt, new Date(since(30))),
            lt(appointments.startsAt, now),
            inRealOrg(appointments.organizationId),
          ),
        ),
      this.db
        .select({
          entries: count(),
          copies: sql<number>`coalesce(sum(${libraryTemplates.copyCount}), 0)`,
        })
        .from(libraryTemplates)
        .where(
          and(
            isNull(libraryTemplates.withdrawnAt),
            isNull(libraryTemplates.removedAt),
          ),
        ),
    ]);

    return {
      generatedAt: now,
      accounts: {
        total: people.length,
        byStatus,
        newThisMonth: signups,
        newLastMonth: signupsLast,
        active7d: people.filter(
          (u) => u.lastLoginAt && u.lastLoginAt.getTime() >= since(7),
        ).length,
        active30d: people.filter(
          (u) => u.lastLoginAt && u.lastLoginAt.getTime() >= since(30),
        ).length,
        neverSignedIn: people.filter((u) => !u.lastLoginAt).length,
        conversion: { trialsOver, paid: paidEver },
      },
      signupsByWeek: series(
        weeks,
        [...weekRows].map(([key, n]) => ({ key, n })),
      ),
      trialsEnding: trialsEnding.sort((a, b) => +a.until - +b.until),
      renewalsDue: renewalsDue.sort((a, b) => +a.until - +b.until),
      revenue: {
        byMonth: revenue,
        thisMonthCents: revenue.at(-1)!.amountMadCents,
        lastMonthCents: revenue.at(-2)!.amountMadCents,
        last12mCents: revenue.reduce((s, r) => s + r.amountMadCents, 0),
      },
      organizations: {
        total: kinds.reduce((s, k) => s + Number(k.n), 0),
        byKind: Object.fromEntries(kinds.map((k) => [k.kind, Number(k.n)])),
      },
      usage: {
        patients: Number(patientCount.n),
        appointments30d: Number(apptCount.n),
        assessmentsByMonth: await perMonth(
          assessmentSessions,
          assessmentSessions.createdAt,
          assessmentSessions.organizationId,
        ),
        therapySessionsByMonth: await perMonth(
          therapySessions,
          therapySessions.createdAt,
          therapySessions.organizationId,
        ),
        reportsFinalizedByMonth: series(
          months.slice(6),
          await this.db
            .select({
              key: sql<string>`date_format(${reports.finalizedAt}, '%Y-%m')`,
              n: count(),
            })
            .from(reports)
            .innerJoin(
              assessmentSessions,
              eq(assessmentSessions.id, reports.sessionId),
            )
            .where(
              and(
                isNotNull(reports.finalizedAt),
                gte(reports.finalizedAt, since6m),
                inRealOrg(assessmentSessions.organizationId),
              ),
            )
            .groupBy(sql`1`),
        ),
        library: {
          entries: Number(library.entries),
          copies: Number(library.copies),
        },
      },
    };
  }
}
