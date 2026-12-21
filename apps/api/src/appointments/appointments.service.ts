import type { OrgContext } from '../common/types.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, gt, inArray, lt, ne, type SQL } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { normalizeMoroccanMobile } from '../access/phone.js';
import { patientVisible } from '../categories/access.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  appointments,
  memberships,
  patientGuardians,
  patients,
  users,
} from '../db/schema.js';
import { mask } from '../sms/sms.service.js';
import type {
  CreateAppointmentInput,
  ListAppointmentsQuery,
  UpdateAppointmentInput,
} from './appointments.schemas.js';

type Row = typeof appointments.$inferSelect;

@Injectable()
export class AppointmentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
  ) {}

  async list(org: OrgContext, q: ListAppointmentsQuery) {
    return this.select(
      org,
      and(
        gt(appointments.startsAt, new Date(new Date(q.from).getTime() - 1)),
        lt(appointments.startsAt, new Date(q.to)),
        q.practitionerId
          ? eq(appointments.practitionerId, q.practitionerId)
          : undefined,
        q.patientId ? eq(appointments.patientId, q.patientId) : undefined,
      ),
    );
  }

  async create(org: OrgContext, userId: string, input: CreateAppointmentInput) {
    const patient = await this.findPatient(org, input.patientId);
    if (patient.archivedAt)
      throw new BadRequestException(
        'Ce dossier est archivé : restaurez-le avant de prendre rendez-vous.',
      );
    const practitionerId =
      input.practitionerId ?? (org.role === 'assistant' ? null : userId);
    if (!practitionerId)
      throw new BadRequestException('Choisissez le praticien.');
    await this.checkPractitioner(org, practitionerId);
    const startsAt = new Date(input.startsAt);
    if (!input.allowOverlap)
      await this.checkOverlap(
        org,
        practitionerId,
        startsAt,
        input.durationMinutes,
      );

    const id = uuidv7();
    await this.db.insert(appointments).values({
      id,
      organizationId: org.organizationId,
      patientId: patient.id,
      practitionerId,
      startsAt,
      durationMinutes: input.durationMinutes,
      kind: input.kind,
      noteEnc: this.crypto.encryptNullable(input.note),
      remind: input.remind ?? true,
      createdById: userId,
    });
    return this.get(org, id);
  }

  async update(org: OrgContext, id: string, input: UpdateAppointmentInput) {
    const current = await this.find(org, id);
    const practitionerId = input.practitionerId ?? current.practitionerId;
    const startsAt = input.startsAt
      ? new Date(input.startsAt)
      : current.startsAt;
    const duration = input.durationMinutes ?? current.durationMinutes;
    const moved = startsAt.getTime() !== current.startsAt.getTime();
    if (input.practitionerId) await this.checkPractitioner(org, practitionerId);
    const status = input.status ?? current.status;
    if (
      status !== 'cancelled' &&
      !input.allowOverlap &&
      (moved ||
        duration !== current.durationMinutes ||
        practitionerId !== current.practitionerId ||
        current.status === 'cancelled')
    ) {
      await this.checkOverlap(org, practitionerId, startsAt, duration, id);
    }
    await this.db
      .update(appointments)
      .set({
        practitionerId,
        startsAt,
        durationMinutes: duration,
        ...(input.kind && { kind: input.kind }),
        ...(input.note !== undefined && {
          noteEnc: this.crypto.encryptNullable(input.note),
        }),
        ...(input.remind !== undefined && { remind: input.remind }),
        ...(input.status && { status: input.status }),
        ...(moved && { reminderSentAt: null, reminderChannel: null }),
      })
      .where(eq(appointments.id, id));
    return this.get(org, id);
  }

  async get(org: OrgContext, id: string) {
    const [a] = await this.select(org, eq(appointments.id, id));
    if (!a) throw new NotFoundException('Appointment not found');
    return a;
  }

  /**
   * Where a patient's reminders go: their own mobile, else the first guardian's.
   * Null when neither has a Moroccan mobile number.
   */
  async reminderNumbers(patientIds: string[]): Promise<Map<string, string>> {
    if (!patientIds.length) return new Map();
    const [own, guardians] = await Promise.all([
      this.db
        .select({ id: patients.id, phoneEnc: patients.phoneEnc })
        .from(patients)
        .where(inArray(patients.id, patientIds)),
      this.db
        .select({
          patientId: patientGuardians.patientId,
          phoneEnc: patientGuardians.phoneEnc,
        })
        .from(patientGuardians)
        .where(inArray(patientGuardians.patientId, patientIds))
        .orderBy(asc(patientGuardians.createdAt)),
    ]);
    const out = new Map<string, string>();
    const mobile = (enc: string | null) => {
      const raw = this.crypto.decryptNullable(enc);
      return raw ? normalizeMoroccanMobile(raw) : null;
    };
    for (const p of own) {
      const n = mobile(p.phoneEnc);
      if (n) out.set(p.id, n);
    }
    for (const g of guardians) {
      if (out.has(g.patientId)) continue;
      const n = mobile(g.phoneEnc);
      if (n) out.set(g.patientId, n);
    }
    return out;
  }

  private async select(org: OrgContext, where: SQL | undefined) {
    const rows = await this.db
      .select({
        a: appointments,
        patientFirstNameEnc: patients.firstNameEnc,
        patientLastNameEnc: patients.lastNameEnc,
        practitionerFirstName: users.firstName,
        practitionerLastName: users.lastName,
      })
      .from(appointments)
      .innerJoin(patients, eq(patients.id, appointments.patientId))
      .innerJoin(users, eq(users.id, appointments.practitionerId))
      .where(
        and(
          eq(appointments.organizationId, org.organizationId),
          patientVisible(org, appointments.patientId),
          where,
        ),
      )
      .orderBy(asc(appointments.startsAt))
      .limit(2000);
    const numbers = await this.reminderNumbers([
      ...new Set(rows.map((r) => r.a.patientId)),
    ]);
    return rows.map(({ a, ...r }) => {
      const number = numbers.get(a.patientId);
      return {
        id: a.id,
        startsAt: a.startsAt,
        durationMinutes: a.durationMinutes,
        kind: a.kind,
        status: a.status,
        note: this.crypto.decryptNullable(a.noteEnc),
        patient: {
          id: a.patientId,
          firstName: this.crypto.decrypt(r.patientFirstNameEnc),
          lastName: this.crypto.decrypt(r.patientLastNameEnc),
        },
        practitioner: {
          id: a.practitionerId,
          firstName: r.practitionerFirstName,
          lastName: r.practitionerLastName,
        },
        reminder: {
          enabled: a.remind,
          to: number ? mask(number) : null,
          sentAt: a.reminderSentAt,
          channel: a.reminderChannel,
        },
      };
    });
  }

  private async find(org: OrgContext, id: string): Promise<Row> {
    const [a] = await this.db
      .select()
      .from(appointments)
      .where(
        and(
          eq(appointments.id, id),
          eq(appointments.organizationId, org.organizationId),
          patientVisible(org, appointments.patientId),
        ),
      );
    if (!a) throw new NotFoundException('Appointment not found');
    return a;
  }

  private async findPatient(org: OrgContext, patientId: string) {
    const [p] = await this.db
      .select({ id: patients.id, archivedAt: patients.archivedAt })
      .from(patients)
      .where(
        and(
          eq(patients.id, patientId),
          eq(patients.organizationId, org.organizationId),
          patientVisible(org, patients.id),
        ),
      );
    if (!p) throw new NotFoundException('Patient not found');
    return p;
  }

  private async checkPractitioner(org: OrgContext, userId: string) {
    const [m] = await this.db
      .select({ role: memberships.role })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, org.organizationId),
          eq(memberships.userId, userId),
        ),
      );
    if (!m || m.role === 'assistant')
      throw new BadRequestException('Ce membre ne reçoit pas de patients.');
  }

  private async checkOverlap(
    org: OrgContext,
    practitionerId: string,
    startsAt: Date,
    minutes: number,
    exceptId?: string,
  ) {
    const end = new Date(startsAt.getTime() + minutes * 60_000);
    // Candidates start before this one ends, at most 8 h earlier (the longest appointment).
    const nearby = await this.db
      .select({
        id: appointments.id,
        startsAt: appointments.startsAt,
        durationMinutes: appointments.durationMinutes,
      })
      .from(appointments)
      .where(
        and(
          eq(appointments.organizationId, org.organizationId),
          eq(appointments.practitionerId, practitionerId),
          ne(appointments.status, 'cancelled'),
          lt(appointments.startsAt, end),
          gt(
            appointments.startsAt,
            new Date(startsAt.getTime() - 8 * 3600_000),
          ),
          exceptId ? ne(appointments.id, exceptId) : undefined,
        ),
      );
    if (
      nearby.some(
        (a) =>
          a.startsAt.getTime() + a.durationMinutes * 60_000 >
          startsAt.getTime(),
      )
    ) {
      throw new ConflictException({
        message: 'Le praticien a déjà un rendez-vous sur ce créneau.',
        code: 'overlap',
      });
    }
  }
}
