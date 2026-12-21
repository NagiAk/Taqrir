import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { patientVisible } from '../categories/access.js';
import type { OrgContext } from '../common/types.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import { homeExerciseLogs, homeExercises, therapyGoals } from '../db/schema.js';
import { localDay } from '../invoicing/invoicing.service.js';
import type {
  CreateExerciseInput,
  UpdateExerciseInput,
} from './therapy.schemas.js';
import { TherapyService } from './therapy.service.js';

const DAY = 86_400_000;
/** How far back the clinician sees ticks, and how far back a family may tick. */
const CLINICIAN_DAYS = 35;
export const FAMILY_DAYS = 7;

export const dayOffset = (days: number, from = new Date()) =>
  localDay(new Date(from.getTime() - days * DAY));

@Injectable()
export class ExercisesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly therapy: TherapyService,
  ) {}

  async list(org: OrgContext, patientId: string) {
    await this.therapy.findPatient(org, patientId);
    const rows = await this.db
      .select()
      .from(homeExercises)
      .where(
        and(
          eq(homeExercises.organizationId, org.organizationId),
          eq(homeExercises.patientId, patientId),
        ),
      )
      .orderBy(asc(homeExercises.position), asc(homeExercises.createdAt));
    const logs = await this.logs(
      rows.map((r) => r.id),
      dayOffset(CLINICIAN_DAYS - 1),
    );
    return rows
      .map((r) => ({ ...this.present(r), log: logs.get(r.id) ?? [] }))
      .sort(
        (a, b) => Number(a.status !== 'active') - Number(b.status !== 'active'),
      );
  }

  async create(org: OrgContext, userId: string, input: CreateExerciseInput) {
    await this.therapy.findPatient(org, input.patientId, true);
    if (input.goalId) await this.checkGoal(input.patientId, input.goalId);
    const [last] = await this.db
      .select({ position: homeExercises.position })
      .from(homeExercises)
      .where(eq(homeExercises.patientId, input.patientId))
      .orderBy(desc(homeExercises.position))
      .limit(1);
    const id = uuidv7();
    await this.db.insert(homeExercises).values({
      id,
      organizationId: org.organizationId,
      patientId: input.patientId,
      goalId: input.goalId ?? null,
      titleEnc: this.crypto.encrypt(input.title),
      instructionsEnc: this.crypto.encryptNullable(input.instructions ?? null),
      timesPerWeek: input.timesPerWeek,
      position: (last?.position ?? -1) + 1,
      createdById: userId,
    });
    return { ...this.present(await this.find(org, id)), log: [] };
  }

  async update(org: OrgContext, id: string, input: UpdateExerciseInput) {
    const ex = await this.find(org, id);
    await this.therapy.findPatient(org, ex.patientId, true);
    if (input.goalId) await this.checkGoal(ex.patientId, input.goalId);
    await this.db
      .update(homeExercises)
      .set({
        ...(input.title !== undefined && {
          titleEnc: this.crypto.encrypt(input.title),
        }),
        ...(input.instructions !== undefined && {
          instructionsEnc: this.crypto.encryptNullable(input.instructions),
        }),
        ...(input.timesPerWeek !== undefined && {
          timesPerWeek: input.timesPerWeek,
        }),
        ...(input.goalId !== undefined && { goalId: input.goalId }),
        ...(input.status !== undefined &&
          input.status !== ex.status && {
            status: input.status,
            archivedAt: input.status === 'archived' ? new Date() : null,
          }),
      })
      .where(eq(homeExercises.id, id));
    const logs = await this.logs([id], dayOffset(CLINICIAN_DAYS - 1));
    return {
      ...this.present(await this.find(org, id)),
      log: logs.get(id) ?? [],
    };
  }

  async activeCount(patientId: string) {
    const rows = await this.db
      .select({ id: homeExercises.id })
      .from(homeExercises)
      .where(
        and(
          eq(homeExercises.patientId, patientId),
          eq(homeExercises.status, 'active'),
        ),
      );
    return rows.length;
  }

  async forFamily(patientId: string) {
    const rows = await this.db
      .select()
      .from(homeExercises)
      .where(
        and(
          eq(homeExercises.patientId, patientId),
          eq(homeExercises.status, 'active'),
        ),
      )
      .orderBy(asc(homeExercises.position), asc(homeExercises.createdAt));
    const logs = await this.logs(
      rows.map((r) => r.id),
      dayOffset(FAMILY_DAYS - 1),
    );
    const goals = await this.goalTitles(rows);
    return {
      today: localDay(new Date()),
      days: Array.from({ length: FAMILY_DAYS }, (_, i) =>
        dayOffset(FAMILY_DAYS - 1 - i),
      ),
      exercises: rows.map((r) => ({
        id: r.id,
        title: this.crypto.decrypt(r.titleEnc),
        instructions: this.crypto.decryptNullable(r.instructionsEnc),
        timesPerWeek: r.timesPerWeek,
        goal: r.goalId ? (goals.get(r.goalId) ?? null) : null,
        log: logs.get(r.id) ?? [],
      })),
    };
  }

  async familyLog(
    patientId: string,
    shareId: string | null,
    input: {
      exerciseId: string;
      date: string;
      done: boolean;
      note?: string | null;
    },
  ) {
    const [ex] = await this.db
      .select({ id: homeExercises.id })
      .from(homeExercises)
      .where(
        and(
          eq(homeExercises.id, input.exerciseId),
          eq(homeExercises.patientId, patientId),
          eq(homeExercises.status, 'active'),
        ),
      );
    if (!ex) throw new NotFoundException('Exercice introuvable.');
    const today = localDay(new Date());
    if (input.date > today || input.date < dayOffset(FAMILY_DAYS - 1))
      throw new BadRequestException({
        message: 'Seuls les 7 derniers jours peuvent être cochés.',
        code: 'date_out_of_range',
      });
    if (!input.done) {
      await this.db
        .delete(homeExerciseLogs)
        .where(
          and(
            eq(homeExerciseLogs.exerciseId, ex.id),
            eq(homeExerciseLogs.doneOn, input.date),
          ),
        );
      return;
    }
    const noteEnc = input.note ? this.crypto.encrypt(input.note) : null;
    await this.db
      .insert(homeExerciseLogs)
      .values({
        id: uuidv7(),
        exerciseId: ex.id,
        doneOn: input.date,
        noteEnc,
        shareId,
      })
      .onDuplicateKeyUpdate({
        set: input.note !== undefined ? { noteEnc } : { shareId },
      });
  }

  private async logs(ids: string[], from: string) {
    const out = new Map<string, { date: string; note: string | null }[]>();
    if (!ids.length) return out;
    const rows = await this.db
      .select()
      .from(homeExerciseLogs)
      .where(
        and(
          inArray(homeExerciseLogs.exerciseId, ids),
          gte(homeExerciseLogs.doneOn, from),
        ),
      )
      .orderBy(asc(homeExerciseLogs.doneOn));
    for (const r of rows) {
      const list = out.get(r.exerciseId) ?? [];
      list.push({
        date: r.doneOn,
        note: this.crypto.decryptNullable(r.noteEnc),
      });
      out.set(r.exerciseId, list);
    }
    return out;
  }

  private async goalTitles(rows: { goalId: string | null }[]) {
    const ids = [
      ...new Set(rows.map((r) => r.goalId).filter(Boolean)),
    ] as string[];
    if (!ids.length) return new Map<string, string>();
    const goals = await this.db
      .select({ id: therapyGoals.id, titleEnc: therapyGoals.titleEnc })
      .from(therapyGoals)
      .where(inArray(therapyGoals.id, ids));
    return new Map(goals.map((g) => [g.id, this.crypto.decrypt(g.titleEnc)]));
  }

  private async checkGoal(patientId: string, goalId: string) {
    const [goal] = await this.db
      .select({ id: therapyGoals.id })
      .from(therapyGoals)
      .where(
        and(eq(therapyGoals.id, goalId), eq(therapyGoals.patientId, patientId)),
      );
    if (!goal)
      throw new BadRequestException(
        'Cet objectif n’est pas celui de ce patient.',
      );
  }

  private async find(org: OrgContext, id: string) {
    const [row] = await this.db
      .select()
      .from(homeExercises)
      .where(
        and(
          eq(homeExercises.id, id),
          eq(homeExercises.organizationId, org.organizationId),
          patientVisible(org, homeExercises.patientId),
        ),
      );
    if (!row) throw new NotFoundException('Exercise not found');
    return row;
  }

  private present(r: typeof homeExercises.$inferSelect) {
    return {
      id: r.id,
      patientId: r.patientId,
      goalId: r.goalId,
      title: this.crypto.decrypt(r.titleEnc),
      instructions: this.crypto.decryptNullable(r.instructionsEnc),
      timesPerWeek: r.timesPerWeek,
      status: r.status,
      archivedAt: r.archivedAt,
      createdAt: r.createdAt,
    };
  }
}
