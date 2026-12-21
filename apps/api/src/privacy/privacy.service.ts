import type { OrgContext } from '../common/types.js';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, lt, max, or } from 'drizzle-orm';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  aiGenerations,
  answers,
  appointments,
  assessmentSessions,
  auditLogs,
  consents,
  goalScores,
  homeExerciseLogs,
  homeExercises,
  prescriptions,
  organizations,
  patientCategories,
  patientGuardians,
  patients,
  recordings,
  reportMessages,
  reports,
  shareLinks,
  invoices,
  invoiceLines,
  templates,
  templateVersions,
  therapyGoals,
  therapySessions,
  transcriptSegments,
  users,
  type LocalizedText,
} from '../db/schema.js';
import { PatientsService } from '../patients/patients.service.js';
import { AudioStorageService } from '../recordings/audio-storage.service.js';
import { formatAnswer } from '../reports/report-prompt.js';
import type { ReportSection } from '../reports/reports.service.js';
import { docToText } from '../reports/rich-text.js';
import type { AnswerValue } from '../sessions/answer-validation.js';

const fr = (text: LocalizedText | undefined) =>
  text?.fr ?? Object.values(text ?? {})[0] ?? '';
const fullName = (u: { firstName: string; lastName: string } | null) =>
  u ? `${u.firstName} ${u.lastName}` : null;
const sameName = (a: string, b: string) =>
  a
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase() ===
  b
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();

@Injectable()
export class PrivacyService {
  private readonly logger = new Logger(PrivacyService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly patients: PatientsService,
    private readonly audio: AudioStorageService,
  ) {}

  async exportPatient(org: OrgContext, patientId: string) {
    const patient = await this.patients.get(org, patientId);
    const [clinic] = await this.db
      .select({ name: organizations.name, city: organizations.city })
      .from(organizations)
      .where(eq(organizations.id, org.organizationId));
    const ids = await this.relatedIds(patientId);

    const sessionRows = ids.sessions.length
      ? await this.db
          .select({
            id: assessmentSessions.id,
            kind: assessmentSessions.kind,
            status: assessmentSessions.status,
            occurredAt: assessmentSessions.occurredAt,
            durationMinutes: assessmentSessions.durationMinutes,
            createdAt: assessmentSessions.createdAt,
            template: templates.title,
            definition: templateVersions.definition,
            practitionerFirstName: users.firstName,
            practitionerLastName: users.lastName,
          })
          .from(assessmentSessions)
          .innerJoin(
            templateVersions,
            eq(templateVersions.id, assessmentSessions.templateVersionId),
          )
          .innerJoin(templates, eq(templates.id, templateVersions.templateId))
          .innerJoin(users, eq(users.id, assessmentSessions.practitionerId))
          .where(inArray(assessmentSessions.id, ids.sessions))
          .orderBy(asc(assessmentSessions.createdAt))
      : [];
    const [answerRows, reportRows, recordingRows, segmentRows] =
      await Promise.all([
        ids.sessions.length
          ? this.db
              .select()
              .from(answers)
              .where(inArray(answers.sessionId, ids.sessions))
          : [],
        ids.sessions.length
          ? this.db
              .select()
              .from(reports)
              .where(inArray(reports.sessionId, ids.sessions))
          : [],
        ids.sessions.length
          ? this.db
              .select()
              .from(recordings)
              .where(
                and(
                  inArray(recordings.sessionId, ids.sessions),
                  isNull(recordings.deletedAt),
                ),
              )
          : [],
        ids.recordings.length
          ? this.db
              .select()
              .from(transcriptSegments)
              .where(inArray(transcriptSegments.recordingId, ids.recordings))
              .orderBy(asc(transcriptSegments.position))
          : [],
      ]);

    const assessments = sessionRows.map((s) => {
      const values = new Map(
        answerRows
          .filter((a) => a.sessionId === s.id)
          .map((a) => [
            a.fieldKey,
            JSON.parse(this.crypto.decrypt(a.value)) as AnswerValue,
          ]),
      );
      return {
        date: s.occurredAt ?? s.createdAt,
        kind: s.kind,
        status: s.status,
        durationMinutes: s.durationMinutes,
        template: s.template,
        practitioner: `${s.practitionerFirstName} ${s.practitionerLastName}`,
        answers: s.definition.sections.flatMap((section) =>
          section.fields
            .filter((f) => values.has(f.key) && values.get(f.key) !== null)
            .map((f) => ({
              section: fr(section.title),
              question: fr(f.label),
              answer: formatAnswer(f, values.get(f.key)!),
            })),
        ),
        reports: reportRows
          .filter((r) => r.sessionId === s.id)
          .map((r) => ({
            language: r.language,
            status: r.status,
            finalizedAt: r.finalizedAt,
            sections: (
              JSON.parse(this.crypto.decrypt(r.content)) as {
                sections: ReportSection[];
              }
            ).sections.map((sec) => ({
              title: sec.title,
              text: sec.doc ? docToText(sec.doc) : sec.content,
            })),
          })),
        recordings: recordingRows
          .filter((r) => r.sessionId === s.id)
          .map((r) => ({
            recordedAt: r.createdAt,
            durationSeconds: r.durationMs
              ? Math.round(r.durationMs / 1000)
              : null,
            audioKept: r.audioDeletedAt === null,
            transcript: segmentRows
              .filter((seg) => seg.recordingId === r.id)
              .map((seg) => ({
                atSeconds: Math.round(seg.startMs / 1000),
                speaker: seg.speaker,
                text: this.crypto.decrypt(seg.textEnc),
              })),
          })),
      };
    });

    const [goalRows, therapyRows, scoreRows, appointmentRows] =
      await Promise.all([
        this.db
          .select()
          .from(therapyGoals)
          .where(eq(therapyGoals.patientId, patientId))
          .orderBy(asc(therapyGoals.position)),
        this.db
          .select({
            s: therapySessions,
            firstName: users.firstName,
            lastName: users.lastName,
          })
          .from(therapySessions)
          .innerJoin(users, eq(users.id, therapySessions.practitionerId))
          .where(eq(therapySessions.patientId, patientId))
          .orderBy(asc(therapySessions.occurredAt)),
        ids.therapyGoals.length
          ? this.db
              .select()
              .from(goalScores)
              .where(inArray(goalScores.goalId, ids.therapyGoals))
          : [],
        this.db
          .select({
            a: appointments,
            firstName: users.firstName,
            lastName: users.lastName,
          })
          .from(appointments)
          .innerJoin(users, eq(users.id, appointments.practitionerId))
          .where(eq(appointments.patientId, patientId))
          .orderBy(asc(appointments.startsAt)),
      ]);
    const prescriptionRows = await this.db
      .select()
      .from(prescriptions)
      .where(eq(prescriptions.patientId, patientId))
      .orderBy(asc(prescriptions.prescribedOn));
    const [exerciseRows, exerciseLogRows] = await Promise.all([
      this.db
        .select()
        .from(homeExercises)
        .where(eq(homeExercises.patientId, patientId))
        .orderBy(asc(homeExercises.position)),
      ids.exercises.length
        ? this.db
            .select()
            .from(homeExerciseLogs)
            .where(inArray(homeExerciseLogs.exerciseId, ids.exercises))
            .orderBy(asc(homeExerciseLogs.doneOn))
        : [],
    ]);
    const [invoiceRows, lineRows, [cover]] = await Promise.all([
      this.db
        .select()
        .from(invoices)
        .where(eq(invoices.patientId, patientId))
        .orderBy(asc(invoices.createdAt)),
      ids.invoices.length
        ? this.db
            .select()
            .from(invoiceLines)
            .where(inArray(invoiceLines.invoiceId, ids.invoices))
            .orderBy(asc(invoiceLines.position))
        : [],
      this.db
        .select({
          scheme: patients.insuranceScheme,
          insurerName: patients.insurerName,
          numberEnc: patients.insuranceNumberEnc,
          insuredNameEnc: patients.insuredNameEnc,
        })
        .from(patients)
        .where(eq(patients.id, patientId)),
    ]);
    const sessionDate = new Map(
      therapyRows.map((r) => [r.s.id, r.s.occurredAt]),
    );

    const {
      id: _id,
      age: _age,
      consents: _c,
      consentHistory,
      guardians,
      categories,
      ...identity
    } = patient;
    return {
      format: 'taqrir.patient-export',
      version: 1,
      exportedAt: new Date(),
      clinic,
      patient: { ...identity, categories: categories.map((c) => c.name) },
      guardians: guardians.map(({ id: _g, ...g }) => g),
      consents: consentHistory.map((c) => ({
        type: c.type,
        grantedBy: c.grantedBy,
        guardian:
          guardians.find((g) => g.id === c.guardianId)?.fullName ?? null,
        method: c.method,
        grantedAt: c.grantedAt,
        revokedAt: c.revokedAt,
      })),
      insurance: {
        scheme: cover.scheme,
        insurerName: cover.insurerName,
        number: this.crypto.decryptNullable(cover.numberEnc),
        insuredName: this.crypto.decryptNullable(cover.insuredNameEnc),
      },
      assessments,
      therapy: {
        goals: goalRows.map((g) => ({
          title: this.crypto.decrypt(g.titleEnc),
          target: this.crypto.decryptNullable(g.targetEnc),
          scale: g.scale,
          status: g.status,
          createdAt: g.createdAt,
          closedAt: g.closedAt,
          scores: scoreRows
            .filter((sc) => sc.goalId === g.id)
            .map((sc) => ({
              date: sessionDate.get(sc.therapySessionId) ?? null,
              value: sc.value,
              note: this.crypto.decryptNullable(sc.noteEnc),
            }))
            .sort(
              (a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0),
            ),
        })),
        sessions: therapyRows.map(({ s, ...u }) => ({
          date: s.occurredAt,
          durationMinutes: s.durationMinutes,
          attendance: s.attendance,
          practitioner: fullName(u),
          notes: this.crypto.decryptNullable(s.notesEnc),
        })),
        prescriptions: prescriptionRows.map((p) => ({
          prescriber: p.prescriberName,
          specialty: p.prescriberSpecialty,
          prescribedOn: p.prescribedOn,
          sessionsPrescribed: p.sessionsPrescribed,
          indication: this.crypto.decryptNullable(p.indicationEnc),
          closedAt: p.closedAt,
        })),
        homeExercises: exerciseRows.map((e) => ({
          title: this.crypto.decrypt(e.titleEnc),
          instructions: this.crypto.decryptNullable(e.instructionsEnc),
          timesPerWeek: e.timesPerWeek,
          status: e.status,
          createdAt: e.createdAt,
          archivedAt: e.archivedAt,
          doneOn: exerciseLogRows
            .filter((l) => l.exerciseId === e.id)
            .map((l) => ({
              date: l.doneOn,
              note: this.crypto.decryptNullable(l.noteEnc),
            })),
        })),
      },
      appointments: appointmentRows.map(({ a, ...u }) => ({
        startsAt: a.startsAt,
        durationMinutes: a.durationMinutes,
        kind: a.kind,
        status: a.status,
        practitioner: fullName(u),
        note: this.crypto.decryptNullable(a.noteEnc),
        reminderSentAt: a.reminderSentAt,
      })),
      invoices: invoiceRows.map((i) => ({
        number: i.number,
        status: i.status,
        issuedAt: i.issuedAt,
        payer: this.crypto.decryptNullable(i.payerNameEnc),
        totalMad: i.totalCents / 100,
        cancelReason: i.cancelReason,
        lines: lineRows
          .filter((l) => l.invoiceId === i.id)
          .map((l) => ({
            date: l.performedOn,
            label: this.crypto.decrypt(l.labelEnc),
            code: l.code,
            quantity: l.quantity,
            unitMad: l.unitCents / 100,
          })),
      })),
    };
  }

  /**
   * Deletes the file for good: identity, sessions, answers, reports, recordings (audio files
   * included), therapy and appointments. The audit log keeps its entries, which hold ids and no
   * health data, as the record of who did what. The file must be archived first, and the person
   * confirms by typing the last name.
   */
  async erasePatient(
    org: OrgContext,
    patientId: string,
    confirmLastName: string,
  ) {
    const patient = await this.patients.get(org, patientId);
    if (!patient.archived)
      throw new BadRequestException('Archivez d’abord ce dossier.');
    if (!sameName(patient.lastName, confirmLastName)) {
      throw new BadRequestException({
        message: 'Le nom saisi ne correspond pas au dossier.',
        code: 'confirmation_mismatch',
      });
    }
    const ids = await this.relatedIds(patientId);
    const audioKeys = ids.sessions.length
      ? (
          await this.db
            .select({ key: recordings.storageKey })
            .from(recordings)
            .where(inArray(recordings.sessionId, ids.sessions))
        ).map((r) => r.key)
      : [];

    await this.db.transaction(async (tx) => {
      // Links first: they point at the report.
      await tx.delete(shareLinks).where(eq(shareLinks.patientId, patientId));
      // Invoices: drafts go; issued ones are accounting records (kept 10 years under the
      // commercial code) and stay, with the name copied at issue, detached from the file.
      if (ids.draftInvoices.length) {
        await tx
          .delete(invoiceLines)
          .where(inArray(invoiceLines.invoiceId, ids.draftInvoices));
        await tx
          .delete(invoices)
          .where(inArray(invoices.id, ids.draftInvoices));
      }
      if (ids.invoices.length) {
        await tx
          .update(invoiceLines)
          .set({ appointmentId: null })
          .where(inArray(invoiceLines.invoiceId, ids.invoices));
        await tx
          .update(invoices)
          .set({ patientId: null })
          .where(eq(invoices.patientId, patientId));
      }
      if (ids.exercises.length)
        await tx
          .delete(homeExerciseLogs)
          .where(inArray(homeExerciseLogs.exerciseId, ids.exercises));
      await tx
        .delete(homeExercises)
        .where(eq(homeExercises.patientId, patientId));
      await tx
        .delete(prescriptions)
        .where(eq(prescriptions.patientId, patientId));
      if (ids.therapyGoals.length)
        await tx
          .delete(goalScores)
          .where(inArray(goalScores.goalId, ids.therapyGoals));
      await tx
        .delete(therapySessions)
        .where(eq(therapySessions.patientId, patientId));
      await tx
        .delete(therapyGoals)
        .where(eq(therapyGoals.patientId, patientId));
      await tx
        .delete(appointments)
        .where(eq(appointments.patientId, patientId));
      if (ids.sessions.length) {
        // AI usage stays for billing, without the link to the file.
        await tx
          .update(aiGenerations)
          .set({ sessionId: null, reportId: null })
          .where(
            or(
              inArray(aiGenerations.sessionId, ids.sessions),
              ids.reports.length
                ? inArray(aiGenerations.reportId, ids.reports)
                : undefined,
            ),
          );
        if (ids.reports.length)
          await tx
            .delete(reportMessages)
            .where(inArray(reportMessages.reportId, ids.reports));
        await tx
          .delete(reports)
          .where(inArray(reports.sessionId, ids.sessions));
        await tx
          .delete(answers)
          .where(inArray(answers.sessionId, ids.sessions));
        if (ids.recordings.length)
          await tx
            .delete(transcriptSegments)
            .where(inArray(transcriptSegments.recordingId, ids.recordings));
        await tx
          .delete(recordings)
          .where(inArray(recordings.sessionId, ids.sessions));
        await tx
          .delete(assessmentSessions)
          .where(inArray(assessmentSessions.id, ids.sessions));
      }
      await tx.delete(consents).where(eq(consents.patientId, patientId));
      await tx
        .delete(patientGuardians)
        .where(eq(patientGuardians.patientId, patientId));
      await tx
        .delete(patientCategories)
        .where(eq(patientCategories.patientId, patientId));
      await tx.delete(patients).where(eq(patients.id, patientId));
    });

    // Audio files last: if one can't be removed, the database no longer points to it anyway.
    let audioFailed = 0;
    for (const key of audioKeys) {
      await this.audio.remove(key).catch((err: Error) => {
        audioFailed++;
        this.logger.error(
          `Audio file of an erased patient not removed: ${err.message}`,
        );
      });
    }
    return {
      counts: {
        assessments: ids.sessions.length,
        reports: ids.reports.length,
        recordings: ids.recordings.length,
        therapyGoals: ids.therapyGoals.length,
        therapySessions: ids.therapySessions.length,
        homeExercises: ids.exercises.length,
        appointments: ids.appointments.length,
        invoicesKept: ids.invoices.length - ids.draftInvoices.length,
      },
      audioFailed,
    };
  }

  async accessLog(org: OrgContext, patientId: string) {
    await this.patients.get(org, patientId);
    const ids = await this.relatedIds(patientId);
    const all = [
      patientId,
      ...ids.sessions,
      ...ids.reports,
      ...ids.recordings,
      ...ids.therapyGoals,
      ...ids.therapySessions,
      ...ids.exercises,
      ...ids.prescriptions,
      ...ids.appointments,
      ...ids.shares,
      ...ids.invoices,
    ];
    const rows = await this.db
      .select({
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        at: auditLogs.createdAt,
        ip: auditLogs.ip,
        userId: auditLogs.userId,
        impersonatorId: auditLogs.impersonatorId,
        firstName: users.firstName,
        lastName: users.lastName,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(
        and(
          eq(auditLogs.organizationId, org.organizationId),
          inArray(auditLogs.entityId, all),
        ),
      )
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(500);
    return rows.map(({ firstName, lastName, impersonatorId, ...r }) => ({
      ...r,
      user: firstName ? `${firstName} ${lastName}` : null,
      byTaqrirTeam: !!impersonatorId,
    }));
  }

  async retentionReview(org: OrgContext) {
    const [o] = await this.db
      .select({ years: organizations.retentionYears })
      .from(organizations)
      .where(eq(organizations.id, org.organizationId));
    if (!o?.years) return { retentionYears: null, due: [] };
    const cutoff = new Date();
    cutoff.setFullYear(cutoff.getFullYear() - o.years);

    const candidates = await this.db
      .select({
        id: patients.id,
        firstNameEnc: patients.firstNameEnc,
        lastNameEnc: patients.lastNameEnc,
        updatedAt: patients.updatedAt,
        archivedAt: patients.archivedAt,
      })
      .from(patients)
      .where(
        and(
          eq(patients.organizationId, org.organizationId),
          lt(patients.updatedAt, cutoff),
        ),
      );
    if (!candidates.length) return { retentionYears: o.years, due: [] };
    const ids = candidates.map((c) => c.id);
    const [s, t, a] = await Promise.all([
      this.db
        .select({
          id: assessmentSessions.patientId,
          last: max(assessmentSessions.updatedAt),
        })
        .from(assessmentSessions)
        .where(inArray(assessmentSessions.patientId, ids))
        .groupBy(assessmentSessions.patientId),
      this.db
        .select({
          id: therapySessions.patientId,
          last: max(therapySessions.occurredAt),
        })
        .from(therapySessions)
        .where(inArray(therapySessions.patientId, ids))
        .groupBy(therapySessions.patientId),
      this.db
        .select({
          id: appointments.patientId,
          last: max(appointments.startsAt),
        })
        .from(appointments)
        .where(inArray(appointments.patientId, ids))
        .groupBy(appointments.patientId),
    ]);
    const last = new Map(candidates.map((c) => [c.id, c.updatedAt]));
    for (const r of [...s, ...t, ...a]) {
      const at = r.last ? new Date(r.last) : null;
      if (at && at > last.get(r.id)!) last.set(r.id, at);
    }
    const due = candidates
      .filter((c) => last.get(c.id)! < cutoff)
      .map((c) => ({
        id: c.id,
        firstName: this.crypto.decrypt(c.firstNameEnc),
        lastName: this.crypto.decrypt(c.lastNameEnc),
        lastActivityAt: last.get(c.id)!,
        archived: c.archivedAt !== null,
      }))
      .sort((x, y) => x.lastActivityAt.getTime() - y.lastActivityAt.getTime());
    return { retentionYears: o.years, due };
  }

  assertManager(org: OrgContext) {
    if (org.role !== 'owner' && org.role !== 'admin')
      throw new ForbiddenException('Réservé aux responsables du cabinet.');
  }

  private async relatedIds(patientId: string) {
    const [
      sessionRows,
      goalRows,
      therapyRows,
      appointmentRows,
      shareRows,
      invoiceRows,
      exerciseRows,
      prescriptionRows,
    ] = await Promise.all([
      this.db
        .select({ id: assessmentSessions.id })
        .from(assessmentSessions)
        .where(eq(assessmentSessions.patientId, patientId)),
      this.db
        .select({ id: therapyGoals.id })
        .from(therapyGoals)
        .where(eq(therapyGoals.patientId, patientId)),
      this.db
        .select({ id: therapySessions.id })
        .from(therapySessions)
        .where(eq(therapySessions.patientId, patientId)),
      this.db
        .select({ id: appointments.id })
        .from(appointments)
        .where(eq(appointments.patientId, patientId)),
      this.db
        .select({ id: shareLinks.id })
        .from(shareLinks)
        .where(eq(shareLinks.patientId, patientId)),
      this.db
        .select({ id: invoices.id, status: invoices.status })
        .from(invoices)
        .where(eq(invoices.patientId, patientId)),
      this.db
        .select({ id: homeExercises.id })
        .from(homeExercises)
        .where(eq(homeExercises.patientId, patientId)),
      this.db
        .select({ id: prescriptions.id })
        .from(prescriptions)
        .where(eq(prescriptions.patientId, patientId)),
    ]);
    const sessions = sessionRows.map((r) => r.id);
    const [reportRows, recordingRows] = sessions.length
      ? await Promise.all([
          this.db
            .select({ id: reports.id })
            .from(reports)
            .where(inArray(reports.sessionId, sessions)),
          this.db
            .select({ id: recordings.id })
            .from(recordings)
            .where(inArray(recordings.sessionId, sessions)),
        ])
      : [[], []];
    return {
      sessions,
      reports: reportRows.map((r) => r.id),
      recordings: recordingRows.map((r) => r.id),
      therapyGoals: goalRows.map((r) => r.id),
      therapySessions: therapyRows.map((r) => r.id),
      appointments: appointmentRows.map((r) => r.id),
      shares: shareRows.map((r) => r.id),
      exercises: exerciseRows.map((r) => r.id),
      prescriptions: prescriptionRows.map((r) => r.id),
      invoices: invoiceRows.map((r) => r.id),
      draftInvoices: invoiceRows
        .filter((r) => r.status === 'draft')
        .map((r) => r.id),
    };
  }
}
