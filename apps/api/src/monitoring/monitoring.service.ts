import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, desc, eq, gt, isNotNull, isNull, sql } from 'drizzle-orm';
import { DB, type Db } from '../db/db.module.js';
import { errorEvents, organizations, users } from '../db/schema.js';
import { MailService } from '../mail/mail.service.js';
import { errorAlertMail } from '../mail/templates.js';
import { fingerprint, scrubMessage, scrubStack } from './scrub.js';

export type ErrorReport = {
  source: 'api' | 'web';
  name: string;
  message: string;
  stack?: string;
  route?: string | null;
  method?: string | null;
  status?: number | null;
  userId?: string | null;
  organizationId?: string | null;
};

/** Browser errors arrive without sign-in: made-up ones must not flood the staff's mailbox. */
const WEB_ALERT_EVERY_MS = 10 * 60_000;

@Injectable()
export class MonitoringService {
  private readonly logger = new Logger(MonitoringService.name);
  readonly startedAt = new Date();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly mail: MailService,
  ) {}

  /** Never throws: monitoring must not break the request it watches. */
  async record(report: ErrorReport): Promise<void> {
    try {
      const name = (report.name || 'Error').slice(0, 120);
      const message = scrubMessage(report.message || '(sans message)');
      const stack = scrubStack(report.stack);
      const fp = fingerprint(report.source, name, message, stack);
      const now = new Date();
      const [existing] = await this.db
        .select()
        .from(errorEvents)
        .where(eq(errorEvents.fingerprint, fp));
      const values = {
        message,
        stack,
        route: report.route?.slice(0, 300) ?? null,
        method: report.method?.slice(0, 10) ?? null,
        status: report.status ?? null,
        lastUserId: report.userId ?? null,
        lastOrganizationId: report.organizationId ?? null,
        lastSeenAt: now,
      };
      if (!existing) {
        await this.db
          .insert(errorEvents)
          .values({
            fingerprint: fp,
            source: report.source,
            name,
            firstSeenAt: now,
            ...values,
          })
          .onDuplicateKeyUpdate({
            set: { count: sql`${errorEvents.count} + 1`, lastSeenAt: now },
          });
      } else {
        await this.db
          .update(errorEvents)
          .set({
            ...values,
            count: sql`${errorEvents.count} + 1`,
            resolvedAt: null,
          })
          .where(eq(errorEvents.id, existing.id));
      }
      // One alert when an error first appears, one more each time it comes back after being
      // marked resolved: never a mail per occurrence.
      const reopened = !!existing?.resolvedAt;
      if (!existing || reopened)
        await this.alert(fp, {
          name,
          message,
          source: report.source,
          route: values.route,
          reopened,
        });
    } catch (err) {
      this.logger.error('Could not record an error', err as Error);
    }
  }

  private async alert(
    fp: string,
    e: {
      name: string;
      message: string;
      source: string;
      route: string | null;
      reopened: boolean;
    },
  ) {
    if (e.source === 'web') {
      const [recent] = await this.db
        .select({ id: errorEvents.id })
        .from(errorEvents)
        .where(
          and(
            eq(errorEvents.source, 'web'),
            gt(
              errorEvents.lastAlertAt,
              new Date(Date.now() - WEB_ALERT_EVERY_MS),
            ),
          ),
        )
        .limit(1);
      if (recent) return; // still in the admin's error list
    }
    await this.db
      .update(errorEvents)
      .set({ lastAlertAt: new Date() })
      .where(eq(errorEvents.fingerprint, fp));
    const admins = await this.db
      .select({ email: users.email, firstName: users.firstName })
      .from(users)
      .where(and(eq(users.isPlatformAdmin, true), isNull(users.deletedAt)));
    for (const a of admins)
      await this.mail.send(errorAlertMail({ to: a.email, ...e }));
  }

  async list(status: 'open' | 'resolved') {
    const rows = await this.db
      .select({ e: errorEvents, organization: organizations.name })
      .from(errorEvents)
      .leftJoin(
        organizations,
        eq(organizations.id, errorEvents.lastOrganizationId),
      )
      .where(
        status === 'open'
          ? isNull(errorEvents.resolvedAt)
          : isNotNull(errorEvents.resolvedAt),
      )
      .orderBy(desc(errorEvents.lastSeenAt))
      .limit(200);
    return rows.map(({ e, organization }) => ({
      id: e.id,
      source: e.source,
      name: e.name,
      message: e.message,
      stack: e.stack,
      route: e.route,
      method: e.method,
      status: e.status,
      count: e.count,
      firstSeenAt: e.firstSeenAt,
      lastSeenAt: e.lastSeenAt,
      resolvedAt: e.resolvedAt,
      organization,
    }));
  }

  async resolve(id: string) {
    await this.db
      .update(errorEvents)
      .set({ resolvedAt: new Date() })
      .where(and(eq(errorEvents.id, id), isNull(errorEvents.resolvedAt)));
  }

  async openCount(since: Date) {
    const [row] = await this.db
      .select({
        groups: sql<number>`count(*)`,
        recent: sql<number>`coalesce(sum(${errorEvents.lastSeenAt} >= ${since}), 0)`,
      })
      .from(errorEvents)
      .where(isNull(errorEvents.resolvedAt));
    return { groups: Number(row.groups), recent: Number(row.recent) };
  }
}
