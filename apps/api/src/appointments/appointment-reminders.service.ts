import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, between, eq, isNull } from 'drizzle-orm';
import type { Env } from '../config.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import { appointments, organizations, patients } from '../db/schema.js';
import { AppointmentsService } from './appointments.service.js';
import { MessagingService } from './messaging.service.js';
import {
  REMIND_FROM,
  REMIND_UNTIL,
  reminderDue,
  reminderParts,
} from './reminder.js';

@Injectable()
export class AppointmentRemindersService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(AppointmentRemindersService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly appointmentsService: AppointmentsService,
    private readonly messaging: MessagingService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    const minutes = this.config.get('APPOINTMENT_REMINDERS_INTERVAL_MINUTES', {
      infer: true,
    });
    if (!minutes || this.config.get('NODE_ENV', { infer: true }) === 'test')
      return;
    const tick = () =>
      void this.sweep().catch((err: Error) =>
        this.logger.error(`Appointment reminder sweep failed: ${err.message}`),
      );
    this.timer = setTimeout(() => {
      tick();
      this.timer = setInterval(tick, minutes * 60_000);
      this.timer.unref();
    }, 45_000);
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
      const due = await this.db
        .select({
          id: appointments.id,
          startsAt: appointments.startsAt,
          patientId: appointments.patientId,
          firstNameEnc: patients.firstNameEnc,
          lang: patients.preferredLanguage,
          clinic: organizations.name,
          clinicPhone: organizations.phone,
        })
        .from(appointments)
        .innerJoin(patients, eq(patients.id, appointments.patientId))
        .innerJoin(
          organizations,
          eq(organizations.id, appointments.organizationId),
        )
        .where(
          and(
            eq(appointments.status, 'booked'),
            eq(appointments.remind, true),
            isNull(appointments.reminderSentAt),
            isNull(patients.archivedAt),
            isNull(organizations.demoExpiresAt),
            between(
              appointments.startsAt,
              new Date(now.getTime() + REMIND_UNTIL),
              new Date(now.getTime() + REMIND_FROM),
            ),
          ),
        );
      const ready = due.filter((a) => reminderDue(a.startsAt, now));
      const numbers = await this.appointmentsService.reminderNumbers([
        ...new Set(ready.map((a) => a.patientId)),
      ]);
      let sent = 0;
      for (const a of ready) {
        const to = numbers.get(a.patientId);
        if (!to) continue;
        if (!(await this.claim(a.id, now))) continue;
        const channel = await this.messaging.sendReminder(
          to,
          reminderParts({
            firstName: this.crypto.decrypt(a.firstNameEnc),
            clinic: a.clinic,
            clinicPhone: a.clinicPhone,
            startsAt: a.startsAt,
            lang: a.lang,
          }),
        );
        // A failed send stays claimed (no channel): the calendar shows it, and it is not retried in a loop.
        if (channel) {
          await this.db
            .update(appointments)
            .set({ reminderChannel: channel })
            .where(eq(appointments.id, a.id));
          sent++;
        }
      }
      if (sent) this.logger.log(`Appointment reminders sent: ${sent}`);
      return sent;
    } finally {
      this.running = false;
    }
  }

  private async claim(id: string, now: Date): Promise<boolean> {
    const [res] = await this.db
      .update(appointments)
      .set({ reminderSentAt: now })
      .where(and(eq(appointments.id, id), isNull(appointments.reminderSentAt)));
    return res.affectedRows === 1;
  }
}
