import type { OrgContext } from '../common/types.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { patientVisible } from '../categories/access.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  goalScores,
  patients,
  therapyGoals,
  therapySessions,
  users,
} from '../db/schema.js';
import { PatientsService } from '../patients/patients.service.js';
import {
  SCALE_MAX,
  type CreateGoalInput,
  type CreateTherapySessionInput,
  type UpdateGoalInput,
  type UpdateTherapySessionInput,
} from './therapy.schemas.js';

type ScoreInput = CreateTherapySessionInput['scores'][number];

/**
 * Therapy between assessments: a patient's goals, and the sessions that work on them. Goals,
 * notes and score notes are encrypted; values are plain numbers (no meaning without the goal).
 */
@Injectable()
export class TherapyService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly patientsService: PatientsService,
  ) {}

  async listGoals(org: OrgContext, patientId: string) {
    await this.findPatient(org, patientId);
    const goals = await this.db
      .select()
      .from(therapyGoals)
      .where(
        and(
          eq(therapyGoals.organizationId, org.organizationId),
          eq(therapyGoals.patientId, patientId),
        ),
      )
      .orderBy(asc(therapyGoals.position), asc(therapyGoals.createdAt));
    const scores = goals.length
      ? await this.db
          .select({
            goalId: goalScores.goalId,
            value: goalScores.value,
            sessionId: therapySessions.id,
            occurredAt: therapySessions.occurredAt,
          })
          .from(goalScores)
          .innerJoin(
            therapySessions,
            eq(therapySessions.id, goalScores.therapySessionId),
          )
          .where(
            inArray(
              goalScores.goalId,
              goals.map((g) => g.id),
            ),
          )
          .orderBy(asc(therapySessions.occurredAt))
      : [];
    const rank = { active: 0, achieved: 1, stopped: 2 } as const;
    return goals
      .map((g) => ({
        ...this.toGoal(g),
        points: scores
          .filter((s) => s.goalId === g.id)
          .map(({ goalId: _g, ...p }) => p),
      }))
      .sort((a, b) => rank[a.status] - rank[b.status]);
  }

  async createGoal(org: OrgContext, userId: string, input: CreateGoalInput) {
    await this.findPatient(org, input.patientId, true);
    const existing = await this.db
      .select({ position: therapyGoals.position })
      .from(therapyGoals)
      .where(eq(therapyGoals.patientId, input.patientId))
      .orderBy(desc(therapyGoals.position))
      .limit(1);
    const id = uuidv7();
    await this.db.insert(therapyGoals).values({
      id,
      organizationId: org.organizationId,
      patientId: input.patientId,
      titleEnc: this.crypto.encrypt(input.title),
      targetEnc: this.crypto.encryptNullable(input.target),
      scale: input.scale,
      position: (existing[0]?.position ?? -1) + 1,
      createdById: userId,
    });
    return this.toGoal(await this.findGoal(org, id));
  }

  async updateGoal(org: OrgContext, id: string, input: UpdateGoalInput) {
    const goal = await this.findGoal(org, id);
    await this.findPatient(org, goal.patientId, true);
    await this.db
      .update(therapyGoals)
      .set({
        ...(input.title !== undefined && {
          titleEnc: this.crypto.encrypt(input.title),
        }),
        ...(input.target !== undefined && {
          targetEnc: this.crypto.encryptNullable(input.target),
        }),
        ...(input.position !== undefined && { position: input.position }),
        ...(input.status !== undefined &&
          input.status !== goal.status && {
            status: input.status,
            closedAt: input.status === 'active' ? null : new Date(),
          }),
      })
      .where(eq(therapyGoals.id, id));
    return {
      ...this.toGoal(await this.findGoal(org, id)),
      patientId: goal.patientId,
    };
  }

  async listSessions(org: OrgContext, patientId: string) {
    await this.findPatient(org, patientId);
    const rows = await this.db
      .select({
        session: therapySessions,
        practitionerFirstName: users.firstName,
        practitionerLastName: users.lastName,
      })
      .from(therapySessions)
      .innerJoin(users, eq(users.id, therapySessions.practitionerId))
      .where(
        and(
          eq(therapySessions.organizationId, org.organizationId),
          eq(therapySessions.patientId, patientId),
        ),
      )
      .orderBy(desc(therapySessions.occurredAt))
      .limit(500);
    const scores = rows.length
      ? await this.db
          .select()
          .from(goalScores)
          .where(
            inArray(
              goalScores.therapySessionId,
              rows.map((r) => r.session.id),
            ),
          )
      : [];
    return rows.map((r) => ({
      ...this.toSession(r.session),
      practitioner: {
        id: r.session.practitionerId,
        firstName: r.practitionerFirstName,
        lastName: r.practitionerLastName,
      },
      scores: scores
        .filter((s) => s.therapySessionId === r.session.id)
        .map((s) => ({
          goalId: s.goalId,
          value: s.value,
          note: this.crypto.decryptNullable(s.noteEnc),
        })),
    }));
  }

  async createSession(
    org: OrgContext,
    userId: string,
    input: CreateTherapySessionInput,
  ) {
    await this.findPatient(org, input.patientId, true);
    await this.checkScores(
      org,
      input.patientId,
      input.attendance,
      input.scores,
    );
    const id = uuidv7();
    await this.db.transaction(async (tx) => {
      await tx.insert(therapySessions).values({
        id,
        organizationId: org.organizationId,
        patientId: input.patientId,
        practitionerId: userId,
        occurredAt: new Date(input.occurredAt),
        durationMinutes: input.durationMinutes ?? null,
        attendance: input.attendance,
        notesEnc: this.crypto.encryptNullable(input.notes),
      });
      await this.insertScores(tx, id, input.scores);
    });
    return this.getSession(org, id);
  }

  async updateSession(
    org: OrgContext,
    id: string,
    input: UpdateTherapySessionInput,
  ) {
    const session = await this.findSession(org, id);
    await this.findPatient(org, session.patientId, true);
    await this.checkScores(
      org,
      session.patientId,
      input.attendance,
      input.scores,
    );
    await this.db.transaction(async (tx) => {
      await tx
        .update(therapySessions)
        .set({
          occurredAt: new Date(input.occurredAt),
          durationMinutes: input.durationMinutes ?? null,
          attendance: input.attendance,
          notesEnc: this.crypto.encryptNullable(input.notes),
        })
        .where(eq(therapySessions.id, id));
      await tx.delete(goalScores).where(eq(goalScores.therapySessionId, id));
      await this.insertScores(tx, id, input.scores);
    });
    return this.getSession(org, id);
  }

  async deleteSession(org: OrgContext, id: string) {
    const session = await this.findSession(org, id);
    await this.db.delete(therapySessions).where(eq(therapySessions.id, id)); // scores cascade
    return { patientId: session.patientId };
  }

  private async getSession(org: OrgContext, id: string) {
    const session = await this.findSession(org, id);
    const list = await this.listSessions(org, session.patientId);
    return list.find((s) => s.id === id)!;
  }

  private async checkScores(
    org: OrgContext,
    patientId: string,
    attendance: string,
    scores: ScoreInput[],
  ) {
    if (!scores.length) return;
    if (attendance !== 'present')
      throw new BadRequestException('Une séance manquée n’a pas de scores.');
    const goals = await this.db
      .select({
        id: therapyGoals.id,
        scale: therapyGoals.scale,
        status: therapyGoals.status,
      })
      .from(therapyGoals)
      .where(
        and(
          eq(therapyGoals.organizationId, org.organizationId),
          eq(therapyGoals.patientId, patientId),
          inArray(
            therapyGoals.id,
            scores.map((s) => s.goalId),
          ),
        ),
      );
    for (const s of scores) {
      const goal = goals.find((g) => g.id === s.goalId);
      if (!goal)
        throw new BadRequestException('Objectif inconnu pour ce patient.');
      if (s.value > SCALE_MAX[goal.scale]) {
        throw new BadRequestException(
          goal.scale === 'level'
            ? 'Le niveau va de 0 à 4.'
            : 'Le pourcentage va de 0 à 100.',
        );
      }
    }
  }

  private async insertScores(
    tx: Pick<Db, 'insert'>,
    sessionId: string,
    scores: ScoreInput[],
  ) {
    if (!scores.length) return;
    await tx.insert(goalScores).values(
      scores.map((s) => ({
        id: uuidv7(),
        therapySessionId: sessionId,
        goalId: s.goalId,
        value: s.value,
        noteEnc: this.crypto.encryptNullable(s.note),
      })),
    );
  }

  async findPatient(org: OrgContext, patientId: string, forWrite = false) {
    const [patient] = await this.db
      .select({ id: patients.id, archivedAt: patients.archivedAt })
      .from(patients)
      .where(
        and(
          eq(patients.id, patientId),
          eq(patients.organizationId, org.organizationId),
          patientVisible(org, patients.id),
        ),
      );
    if (!patient) throw new NotFoundException('Patient not found');
    if (!forWrite) return patient;
    if (patient.archivedAt)
      throw new BadRequestException(
        'Ce dossier est archivé : restaurez-le pour le modifier.',
      );
    const consent = (
      await this.patientsService.consentStatuses([patient.id])
    ).get(patient.id)!;
    if (!consent.data_processing) {
      throw new ConflictException({
        message:
          'Recueillez le consentement au traitement des données avant de suivre ce patient.',
        code: 'consent_required',
      });
    }
    return patient;
  }

  private async findGoal(org: OrgContext, id: string) {
    const [goal] = await this.db
      .select()
      .from(therapyGoals)
      .where(
        and(
          eq(therapyGoals.id, id),
          eq(therapyGoals.organizationId, org.organizationId),
          patientVisible(org, therapyGoals.patientId),
        ),
      );
    if (!goal) throw new NotFoundException('Goal not found');
    return goal;
  }

  private async findSession(org: OrgContext, id: string) {
    const [session] = await this.db
      .select()
      .from(therapySessions)
      .where(
        and(
          eq(therapySessions.id, id),
          eq(therapySessions.organizationId, org.organizationId),
          patientVisible(org, therapySessions.patientId),
        ),
      );
    if (!session) throw new NotFoundException('Session not found');
    return session;
  }

  private toGoal(g: typeof therapyGoals.$inferSelect) {
    return {
      id: g.id,
      title: this.crypto.decrypt(g.titleEnc),
      target: this.crypto.decryptNullable(g.targetEnc),
      scale: g.scale,
      status: g.status,
      position: g.position,
      closedAt: g.closedAt,
      createdAt: g.createdAt,
    };
  }

  private toSession(s: typeof therapySessions.$inferSelect) {
    return {
      id: s.id,
      patientId: s.patientId,
      occurredAt: s.occurredAt,
      durationMinutes: s.durationMinutes,
      attendance: s.attendance,
      notes: this.crypto.decryptNullable(s.notesEnc),
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    };
  }
}
