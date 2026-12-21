import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, between, eq, isNotNull, isNull, notLike, or } from 'drizzle-orm';
import { DEMO_EMAIL_DOMAIN } from '../demo/demo-data.js';
import type { Env } from '../config.js';
import { DB, type Db } from '../db/db.module.js';
import { accessReminders, users } from '../db/schema.js';
import { MailService } from '../mail/mail.service.js';
import {
  accessReminderMail,
  type AccessReminderKind,
} from '../mail/templates.js';
import {
  AccessService,
  accessColumns,
  computeAccess,
} from './access.service.js';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
/** "Ended" e-mails go out only for periods that ended recently, never for long-dead accounts. */
const ENDED_GRACE = 2 * DAY;

type Due = { kind: AccessReminderKind; end: Date };

export function dueReminder(
  u: Parameters<typeof computeAccess>[0],
  now: Date,
): Due | null {
  const { status } = computeAccess(u, now);
  if (status === 'trial' && u.trialEndsAt) {
    const left = u.trialEndsAt.getTime() - now.getTime();
    if (left <= DAY) return { kind: 'trial_1d', end: u.trialEndsAt };
    if (left <= 3 * DAY) return { kind: 'trial_3d', end: u.trialEndsAt };
  }
  if (
    status === 'active' &&
    !u.isPlatformAdmin &&
    u.paidUntil &&
    u.paidUntil.getTime() - now.getTime() <= 7 * DAY
  ) {
    return { kind: 'paid_7d', end: u.paidUntil };
  }
  if (status === 'expired') {
    const recent = (d: Date | null) =>
      !!d && now.getTime() - d.getTime() <= ENDED_GRACE;
    if (u.paidUntil && (!u.trialEndsAt || u.paidUntil >= u.trialEndsAt)) {
      return recent(u.paidUntil)
        ? { kind: 'paid_ended', end: u.paidUntil }
        : null;
    }
    if (recent(u.trialEndsAt))
      return { kind: 'trial_ended', end: u.trialEndsAt! };
  }
  return null;
}

@Injectable()
export class AccessRemindersService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(AccessRemindersService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly mail: MailService,
    private readonly access: AccessService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    const minutes = this.config.get('REMINDERS_INTERVAL_MINUTES', {
      infer: true,
    });
    if (!minutes || this.config.get('NODE_ENV', { infer: true }) === 'test')
      return;
    const tick = () =>
      void this.sweep().catch((err: Error) =>
        this.logger.error(`Reminder sweep failed: ${err.message}`),
      );
    // First pass shortly after start, then on the interval. Several API instances are safe:
    // the unique (user, kind, period end) row is claimed before any e-mail goes out.
    this.timer = setTimeout(() => {
      tick();
      this.timer = setInterval(tick, minutes * 60_000);
      this.timer.unref();
    }, 30_000);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearTimeout(this.timer);
    clearInterval(this.timer);
  }

  async sweep(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const from = new Date(now.getTime() - ENDED_GRACE);
      const candidates = await this.db
        .select({
          id: users.id,
          email: users.email,
          firstName: users.firstName,
          ...accessColumns,
        })
        .from(users)
        .where(
          and(
            isNotNull(users.phoneVerifiedAt),
            isNull(users.suspendedAt),
            eq(users.isPlatformAdmin, false),
            notLike(users.email, `%@${DEMO_EMAIL_DOMAIN}`),
            or(
              between(
                users.trialEndsAt,
                from,
                new Date(now.getTime() + 3 * DAY),
              ),
              between(users.paidUntil, from, new Date(now.getTime() + 7 * DAY)),
            ),
          ),
        );

      const appUrl = this.config.get('WEB_ORIGIN', { infer: true });
      const supportEmail = this.config.get('SUPPORT_EMAIL', { infer: true });
      let sent = 0;
      for (const u of candidates) {
        // Keeps the stored status right for the admin list, even if the user never signs in again.
        await this.access.sync(u.id, u, now);

        const due = dueReminder(u, now);
        if (!due) continue;
        if (!(await this.claim(u.id, due))) continue;
        const ok = await this.mail.send(
          accessReminderMail({
            to: u.email,
            firstName: u.firstName,
            kind: due.kind,
            end: due.end,
            appUrl,
            supportEmail,
          }),
        );
        if (ok) sent++;
      }
      if (sent) this.logger.log(`Access reminders sent: ${sent}`);
      return sent;
    } finally {
      this.running = false;
    }
  }

  private async claim(userId: string, due: Due): Promise<boolean> {
    try {
      await this.db
        .insert(accessReminders)
        .values({ userId, kind: due.kind, periodEnd: due.end });
      return true;
    } catch (err) {
      const code =
        (err as { code?: string; cause?: { code?: string } }).cause?.code ??
        (err as { code?: string }).code;
      if (code === 'ER_DUP_ENTRY') return false;
      throw err;
    }
  }
}
