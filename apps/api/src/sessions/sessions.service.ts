import type { OrgContext } from '../common/types.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, count, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  answers,
  assessmentSessions,
  patients,
  templateVersions,
  templates,
  users,
  type TemplateDefinition,
} from '../db/schema.js';
import { ageFrom, PatientsService } from '../patients/patients.service.js';
import { ageInMonths } from '../templates/norms.js';
import { patientVisible } from '../categories/access.js';
import { TemplatesService } from '../templates/templates.service.js';
import { countFields } from '../templates/template-definition.js';
import { buildProgress, type Measure } from './progress.js';
import {
  checkAnswer,
  fieldIndex,
  missingRequired,
  type AnswerIssue,
  type AnswerValue,
} from './answer-validation.js';
import type {
  CreateSessionInput,
  ListSessionsQuery,
  SaveAnswersInput,
  SessionStatus,
  UpdateSessionInput,
} from './sessions.schemas.js';

const TRANSITIONS: Record<SessionStatus, SessionStatus[]> = {
  scheduled: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: ['in_progress'],
  cancelled: [],
};

const sessionColumns = {
  id: assessmentSessions.id,
  organizationId: assessmentSessions.organizationId,
  patientId: assessmentSessions.patientId,
  practitionerId: assessmentSessions.practitionerId,
  templateVersionId: assessmentSessions.templateVersionId,
  kind: assessmentSessions.kind,
  status: assessmentSessions.status,
  spokenLanguages: assessmentSessions.spokenLanguages,
  reportLanguage: assessmentSessions.reportLanguage,
  occurredAt: assessmentSessions.occurredAt,
  durationMinutes: assessmentSessions.durationMinutes,
  createdAt: assessmentSessions.createdAt,
  updatedAt: assessmentSessions.updatedAt,
  templateId: templates.id,
  templateTitle: templates.title,
  templateProfession: templates.profession,
  templateVersion: templateVersions.version,
  practitionerFirstName: users.firstName,
  practitionerLastName: users.lastName,
  practitionerTitle: users.professionalTitle,
  patientFirstNameEnc: patients.firstNameEnc,
  patientLastNameEnc: patients.lastNameEnc,
  patientBirthDateEnc: patients.birthDateEnc,
  patientSex: patients.sex,
};

type SessionRow = Awaited<
  ReturnType<SessionsService['selectSessions']>
>[number];

@Injectable()
export class SessionsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly patientsService: PatientsService,
    private readonly templatesService: TemplatesService,
  ) {}

  async create(org: OrgContext, userId: string, input: CreateSessionInput) {
    const { organizationId } = org;
    const [patient] = await this.db
      .select({ id: patients.id, archivedAt: patients.archivedAt })
      .from(patients)
      .where(
        and(
          eq(patients.id, input.patientId),
          eq(patients.organizationId, organizationId),
          patientVisible(org, patients.id),
        ),
      );
    if (!patient) throw new NotFoundException('Patient not found');
    if (patient.archivedAt)
      throw new BadRequestException(
        'Ce dossier est archivé : restaurez-le avant de créer une séance.',
      );

    const consent = (
      await this.patientsService.consentStatuses([patient.id])
    ).get(patient.id)!;
    if (!consent.data_processing) {
      throw new ConflictException({
        message:
          'Recueillez le consentement au traitement des données avant la première séance.',
        code: 'consent_required',
      });
    }

    // Pins the template's current version: later edits to the template won't change this session.
    const template = await this.templatesService.get(org, input.templateId);
    const occurredAt = input.occurredAt
      ? new Date(input.occurredAt)
      : new Date();

    const id = uuidv7();
    await this.db.insert(assessmentSessions).values({
      id,
      organizationId,
      patientId: patient.id,
      practitionerId: userId,
      templateVersionId: template.versionId,
      kind: input.kind,
      status:
        occurredAt.getTime() > Date.now() + 60 * 60 * 1000
          ? 'scheduled'
          : 'in_progress',
      spokenLanguages: input.spokenLanguages,
      reportLanguage: input.reportLanguage ?? template.reportLanguage,
      occurredAt,
      durationMinutes: input.durationMinutes ?? null,
    });
    return this.get(org, id);
  }

  async list(org: OrgContext, query: ListSessionsQuery) {
    const { organizationId } = org;
    const rows = await this.selectSessions(
      and(
        eq(assessmentSessions.organizationId, organizationId),
        patientVisible(org, assessmentSessions.patientId),
        query.patientId
          ? eq(assessmentSessions.patientId, query.patientId)
          : undefined,
        query.status ? eq(assessmentSessions.status, query.status) : undefined,
        query.practitionerId
          ? eq(assessmentSessions.practitionerId, query.practitionerId)
          : undefined,
      ),
      100,
    );
    const counts = await this.answerCounts(rows.map((r) => r.id));
    return rows.map((r) => ({
      ...this.summary(r),
      answeredCount: counts.get(r.id) ?? 0,
    }));
  }

  async get(org: OrgContext, id: string) {
    const row = await this.findRow(org, id);
    const answerRows = await this.db
      .select({
        fieldKey: answers.fieldKey,
        value: answers.value,
        updatedAt: answers.updatedAt,
      })
      .from(answers)
      .where(eq(answers.sessionId, id));
    const consent = (
      await this.patientsService.consentStatuses([row.patientId])
    ).get(row.patientId)!;

    const summary = this.summary(row);
    return {
      ...summary,
      answeredCount: answerRows.length,
      patient: { ...summary.patient, consents: consent },
      definition: row.definition,
      answers: Object.fromEntries(
        answerRows.map((a) => [a.fieldKey, this.decryptAnswer(a.value)]),
      ),
    };
  }

  async progress(org: OrgContext, patientId: string): Promise<Measure[]> {
    const rows = await this.selectSessions(
      and(
        eq(assessmentSessions.organizationId, org.organizationId),
        eq(assessmentSessions.patientId, patientId),
        ne(assessmentSessions.status, 'cancelled'),
        patientVisible(org, assessmentSessions.patientId),
      ),
      200,
    );
    // Same 404 as the patient page when the patient is missing or out of reach.
    if (!rows.length) {
      await this.patientsService.get(org, patientId);
      return [];
    }
    const measureKeys = new Map(
      rows.map((r) => [
        r.id,
        new Set(
          (r.definition as TemplateDefinition).sections.flatMap((s) =>
            s.fields
              .filter((f) => f.type === 'number' || f.type === 'score')
              .map((f) => f.key),
          ),
        ),
      ]),
    );
    const answerRows = await this.db
      .select({
        sessionId: answers.sessionId,
        fieldKey: answers.fieldKey,
        value: answers.value,
      })
      .from(answers)
      .where(
        inArray(
          answers.sessionId,
          rows.map((r) => r.id),
        ),
      );
    const bySession = new Map<string, Record<string, unknown>>();
    for (const a of answerRows) {
      if (!measureKeys.get(a.sessionId)?.has(a.fieldKey)) continue; // only numbers are decrypted
      const record = bySession.get(a.sessionId) ?? {};
      record[a.fieldKey] = this.decryptAnswer(a.value);
      bySession.set(a.sessionId, record);
    }
    return buildProgress(
      rows.map((r) => {
        const summary = this.summary(r);
        return {
          id: r.id,
          date: r.occurredAt ?? r.createdAt,
          ageMonths: summary.patient.ageMonths,
          definition: r.definition as TemplateDefinition,
          answers: bySession.get(r.id) ?? {},
        };
      }),
    );
  }

  async update(org: OrgContext, id: string, input: UpdateSessionInput) {
    const row = await this.findRow(org, id);

    if (input.status && input.status !== row.status) {
      if (!TRANSITIONS[row.status].includes(input.status)) {
        throw new ConflictException(
          `Impossible de passer une séance « ${row.status} » à « ${input.status} ».`,
        );
      }
      if (input.status === 'completed') {
        const answered = await this.db
          .select({ fieldKey: answers.fieldKey })
          .from(answers)
          .where(eq(answers.sessionId, id));
        const missing = missingRequired(
          row.definition,
          new Set(answered.map((a) => a.fieldKey)),
        );
        if (missing.length) {
          throw new BadRequestException({
            message:
              'Complétez les champs obligatoires avant de terminer la séance.',
            issues: missing.map((f) => ({
              path: f.key,
              message: f.label.fr ?? f.key,
            })),
          });
        }
      }
    } else if (row.status === 'cancelled' || row.status === 'completed') {
      if (Object.keys(input).some((k) => k !== 'status')) {
        throw new ConflictException('Rouvrez la séance pour la modifier.');
      }
    }

    const { occurredAt, ...rest } = input;
    const values = {
      ...rest,
      ...(occurredAt !== undefined
        ? { occurredAt: occurredAt ? new Date(occurredAt) : null }
        : {}),
    };
    if (Object.keys(values).length) {
      await this.db
        .update(assessmentSessions)
        .set(values)
        .where(eq(assessmentSessions.id, id));
    }
    return this.get(org, id);
  }

  async saveAnswers(
    org: OrgContext,
    userId: string,
    id: string,
    input: SaveAnswersInput,
  ) {
    const row = await this.findRow(org, id);
    if (row.status === 'completed' || row.status === 'cancelled') {
      throw new ConflictException(
        'Cette séance est terminée : rouvrez-la pour modifier les réponses.',
      );
    }

    const fields = fieldIndex(row.definition);
    const issues: AnswerIssue[] = [];
    for (const [key, value] of Object.entries(input.answers)) {
      const field = fields.get(key);
      if (!field)
        issues.push({ path: key, message: 'Champ inconnu dans ce modèle' });
      else if (value !== null) {
        const problem = checkAnswer(field, value);
        if (problem) issues.push({ path: key, message: problem });
      }
    }
    if (issues.length)
      throw new BadRequestException({ message: 'Réponses invalides', issues });

    const now = new Date();
    await this.db.transaction(async (tx) => {
      for (const [fieldKey, value] of Object.entries(input.answers)) {
        if (value === null || value === '') {
          await tx
            .delete(answers)
            .where(
              and(eq(answers.sessionId, id), eq(answers.fieldKey, fieldKey)),
            );
          continue;
        }
        const encrypted = this.crypto.encrypt(JSON.stringify(value));
        await tx
          .insert(answers)
          .values({
            sessionId: id,
            fieldKey,
            value: encrypted,
            source: 'manual',
            updatedById: userId,
          })
          .onDuplicateKeyUpdate({
            set: {
              value: encrypted,
              source: 'manual',
              updatedById: userId,
              updatedAt: now,
            },
          });
      }
      if (row.status === 'scheduled') {
        await tx
          .update(assessmentSessions)
          .set({ status: 'in_progress' })
          .where(eq(assessmentSessions.id, id));
      }
    });

    const [{ n }] = await this.db
      .select({ n: count() })
      .from(answers)
      .where(eq(answers.sessionId, id));
    return {
      savedAt: now,
      answeredCount: n,
      status: row.status === 'scheduled' ? 'in_progress' : row.status,
    };
  }

  private async selectSessions(where: ReturnType<typeof and>, limit = 1) {
    const rows = await this.db
      .select(sessionColumns)
      .from(assessmentSessions)
      .innerJoin(
        templateVersions,
        eq(templateVersions.id, assessmentSessions.templateVersionId),
      )
      .innerJoin(templates, eq(templates.id, templateVersions.templateId))
      .innerJoin(users, eq(users.id, assessmentSessions.practitionerId))
      .innerJoin(patients, eq(patients.id, assessmentSessions.patientId))
      .where(where)
      .orderBy(
        desc(
          sql`coalesce(${assessmentSessions.occurredAt}, ${assessmentSessions.createdAt})`,
        ),
      )
      .limit(limit);
    // A definition is a big JSON shared by many sessions: each version is read once.
    const versionIds = [...new Set(rows.map((r) => r.templateVersionId))];
    const versions = versionIds.length
      ? await this.db
          .select({
            id: templateVersions.id,
            definition: templateVersions.definition,
          })
          .from(templateVersions)
          .where(inArray(templateVersions.id, versionIds))
      : [];
    const definitions = new Map(versions.map((v) => [v.id, v.definition]));
    return rows.map((r) => ({
      ...r,
      definition: definitions.get(r.templateVersionId)!,
    }));
  }

  private async findRow(org: OrgContext, id: string): Promise<SessionRow> {
    const { organizationId } = org;
    const [row] = await this.selectSessions(
      and(
        eq(assessmentSessions.id, id),
        eq(assessmentSessions.organizationId, organizationId),
        patientVisible(org, assessmentSessions.patientId),
      ),
    );
    if (!row) throw new NotFoundException('Session not found');
    return row;
  }

  private async answerCounts(
    sessionIds: string[],
  ): Promise<Map<string, number>> {
    if (!sessionIds.length) return new Map();
    const rows = await this.db
      .select({ sessionId: answers.sessionId, n: count() })
      .from(answers)
      .where(inArray(answers.sessionId, sessionIds))
      .groupBy(answers.sessionId);
    return new Map(rows.map((r) => [r.sessionId, r.n]));
  }

  private decryptAnswer(value: string): AnswerValue {
    return JSON.parse(this.crypto.decrypt(value)) as AnswerValue;
  }

  private summary(row: SessionRow) {
    const birthDate = this.crypto.decryptNullable(row.patientBirthDateEnc);
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      spokenLanguages: row.spokenLanguages,
      reportLanguage: row.reportLanguage,
      occurredAt: row.occurredAt,
      durationMinutes: row.durationMinutes,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      fieldCount: countFields(row.definition as TemplateDefinition),
      template: {
        id: row.templateId,
        title: row.templateTitle,
        version: row.templateVersion,
        profession: row.templateProfession,
      },
      practitioner: {
        id: row.practitionerId,
        firstName: row.practitionerFirstName,
        lastName: row.practitionerLastName,
        professionalTitle: row.practitionerTitle,
      },
      patient: {
        id: row.patientId,
        firstName: this.crypto.decrypt(row.patientFirstNameEnc),
        lastName: this.crypto.decrypt(row.patientLastNameEnc),
        age: ageFrom(birthDate),
        // On the day of the session (test norms are by age at testing).
        ageMonths: ageInMonths(birthDate, row.occurredAt ?? row.createdAt),
        sex: row.patientSex,
      },
    };
  }
}
