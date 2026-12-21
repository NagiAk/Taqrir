import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { patientVisible } from '../categories/access.js';
import type { OrgContext } from '../common/types.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  organizations,
  patients,
  prescriptions,
  therapySessions,
  users,
} from '../db/schema.js';
import { localDay } from '../invoicing/invoicing.service.js';
import type {
  CreatePrescriptionInput,
  UpdatePrescriptionInput,
} from './therapy.schemas.js';
import { TherapyService } from './therapy.service.js';

type Row = typeof prescriptions.$inferSelect;
type Session = {
  id: string;
  occurredAt: Date;
  durationMinutes: number | null;
  practitionerId: string;
};

/**
 * Doctors' prescriptions of sessions, for insurers. Each session the patient attended counts
 * against the latest prescription dated on or before it that was still open that day.
 */
@Injectable()
export class PrescriptionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly therapy: TherapyService,
  ) {}

  async list(org: OrgContext, patientId: string) {
    await this.therapy.findPatient(org, patientId);
    const { rows, byPrescription, uncovered } = await this.assign(patientId);
    return {
      prescriptions: rows
        .map((r) => this.present(r, byPrescription.get(r.id) ?? []))
        .reverse(),
      uncovered: {
        count: uncovered.length,
        since: uncovered[0] ? localDay(uncovered[0].occurredAt) : null,
      },
    };
  }

  async create(
    org: OrgContext,
    userId: string,
    input: CreatePrescriptionInput,
  ) {
    await this.therapy.findPatient(org, input.patientId, true);
    const id = uuidv7();
    await this.db.insert(prescriptions).values({
      id,
      organizationId: org.organizationId,
      patientId: input.patientId,
      prescriberName: input.prescriberName,
      prescriberSpecialty: input.prescriberSpecialty ?? null,
      prescribedOn: input.prescribedOn,
      sessionsPrescribed: input.sessionsPrescribed ?? null,
      indicationEnc: this.crypto.encryptNullable(input.indication ?? null),
      createdById: userId,
    });
    return this.one(org, id);
  }

  async update(org: OrgContext, id: string, input: UpdatePrescriptionInput) {
    const row = await this.find(org, id);
    await this.therapy.findPatient(org, row.patientId, true);
    await this.db
      .update(prescriptions)
      .set({
        ...(input.prescriberName !== undefined && {
          prescriberName: input.prescriberName,
        }),
        ...(input.prescriberSpecialty !== undefined && {
          prescriberSpecialty: input.prescriberSpecialty,
        }),
        ...(input.prescribedOn !== undefined && {
          prescribedOn: input.prescribedOn,
        }),
        ...(input.sessionsPrescribed !== undefined && {
          sessionsPrescribed: input.sessionsPrescribed,
        }),
        ...(input.indication !== undefined && {
          indicationEnc: this.crypto.encryptNullable(input.indication),
        }),
        ...(input.closed !== undefined && {
          closedAt: input.closed ? (row.closedAt ?? new Date()) : null,
        }),
      })
      .where(eq(prescriptions.id, id));
    return this.one(org, id);
  }

  async calendar(org: OrgContext, id: string) {
    const row = await this.find(org, id);
    await this.therapy.findPatient(org, row.patientId);
    const { byPrescription } = await this.assign(row.patientId);
    const sessions = byPrescription.get(id) ?? [];
    const ids = [...new Set(sessions.map((s) => s.practitionerId))];
    const [[patient], [clinic], people] = await Promise.all([
      this.db.select().from(patients).where(eq(patients.id, row.patientId)),
      this.db
        .select({
          name: organizations.name,
          address: organizations.address,
          city: organizations.city,
          phone: organizations.phone,
          email: organizations.email,
        })
        .from(organizations)
        .where(eq(organizations.id, org.organizationId)),
      this.db
        .select({
          id: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          professionalTitle: users.professionalTitle,
          inpe: users.inpe,
        })
        .from(users)
        .where(inArray(users.id, ids.length ? ids : ['-'])),
    ]);
    const byId = new Map(people.map((u) => [u.id, u]));
    const involved = ids.map((pid) => byId.get(pid)).filter((u) => !!u);
    return {
      clinic,
      patient: {
        firstName: this.crypto.decrypt(patient.firstNameEnc),
        lastName: this.crypto.decrypt(patient.lastNameEnc),
        birthDate: this.crypto.decryptNullable(patient.birthDateEnc),
      },
      insurance: {
        scheme: patient.insuranceScheme,
        insurerName: patient.insurerName,
        number: this.crypto.decryptNullable(patient.insuranceNumberEnc),
        insuredName: this.crypto.decryptNullable(patient.insuredNameEnc),
      },
      prescription: this.present(row, sessions),
      practitioners: involved,
      sessions: sessions.map((s, i) => ({
        number: i + 1,
        date: s.occurredAt,
        durationMinutes: s.durationMinutes,
        practitionerId: s.practitionerId,
      })),
    };
  }

  private async assign(patientId: string) {
    const [rows, sessions] = await Promise.all([
      this.db
        .select()
        .from(prescriptions)
        .where(eq(prescriptions.patientId, patientId))
        .orderBy(asc(prescriptions.prescribedOn), asc(prescriptions.createdAt)),
      this.db
        .select({
          id: therapySessions.id,
          occurredAt: therapySessions.occurredAt,
          durationMinutes: therapySessions.durationMinutes,
          practitionerId: therapySessions.practitionerId,
        })
        .from(therapySessions)
        .where(
          and(
            eq(therapySessions.patientId, patientId),
            eq(therapySessions.attendance, 'present'),
          ),
        )
        .orderBy(asc(therapySessions.occurredAt)),
    ]);
    const byPrescription = new Map<string, Session[]>();
    const uncovered: Session[] = [];
    for (const s of sessions) {
      const day = localDay(s.occurredAt);
      const open = rows.filter(
        (r) =>
          r.prescribedOn <= day && (!r.closedAt || localDay(r.closedAt) >= day),
      );
      const to = open.at(-1);
      if (!to) {
        uncovered.push(s);
        continue;
      }
      byPrescription.set(to.id, [...(byPrescription.get(to.id) ?? []), s]);
    }
    return { rows, byPrescription, uncovered };
  }

  private async one(org: OrgContext, id: string) {
    const row = await this.find(org, id);
    const { byPrescription } = await this.assign(row.patientId);
    return this.present(row, byPrescription.get(id) ?? []);
  }

  private async find(org: OrgContext, id: string) {
    const [row] = await this.db
      .select()
      .from(prescriptions)
      .where(
        and(
          eq(prescriptions.id, id),
          eq(prescriptions.organizationId, org.organizationId),
          patientVisible(org, prescriptions.patientId),
        ),
      );
    if (!row) throw new NotFoundException('Prescription not found');
    return row;
  }

  private present(r: Row, sessions: Session[]) {
    const used = sessions.length;
    return {
      id: r.id,
      patientId: r.patientId,
      prescriberName: r.prescriberName,
      prescriberSpecialty: r.prescriberSpecialty,
      prescribedOn: r.prescribedOn,
      sessionsPrescribed: r.sessionsPrescribed,
      indication: this.crypto.decryptNullable(r.indicationEnc),
      closedAt: r.closedAt,
      used,
      remaining:
        r.sessionsPrescribed === null ? null : r.sessionsPrescribed - used,
      lastSessionAt: sessions.at(-1)?.occurredAt ?? null,
      createdAt: r.createdAt,
    };
  }
}
