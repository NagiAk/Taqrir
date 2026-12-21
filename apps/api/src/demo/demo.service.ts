import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash } from '@node-rs/argon2';
import { and, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { AppointmentsService } from '../appointments/appointments.service.js';
import { createAppointmentSchema } from '../appointments/appointments.schemas.js';
import { AuditService } from '../audit/audit.service.js';
import type { ClientInfo, OrgContext } from '../common/types.js';
import type { Env } from '../config.js';
import { DB, type Db } from '../db/db.module.js';
import {
  memberships,
  organizations,
  recordings,
  assessmentSessions,
  templates,
  users,
} from '../db/schema.js';
import {
  createActSchema,
  createInvoiceSchema,
  paymentSchema,
} from '../invoicing/invoicing.schemas.js';
import { InvoicingService } from '../invoicing/invoicing.service.js';
import {
  createPatientSchema,
  grantConsentSchema,
} from '../patients/patients.schemas.js';
import { PatientsService } from '../patients/patients.service.js';
import { AudioStorageService } from '../recordings/audio-storage.service.js';
import { ReportsService } from '../reports/reports.service.js';
import { saveAnswersSchema } from '../sessions/sessions.schemas.js';
import { SessionsService } from '../sessions/sessions.service.js';
import {
  createExerciseSchema,
  createGoalSchema,
  createTherapySessionSchema,
} from '../therapy/therapy.schemas.js';
import { dayOffset, ExercisesService } from '../therapy/exercises.service.js';
import { PrescriptionsService } from '../therapy/prescriptions.service.js';
import { TherapyService } from '../therapy/therapy.service.js';
import {
  ADAM_ANSWERS,
  ADAM_EXERCISES,
  ADAM_GOALS,
  ADAM_NOTES,
  ADAM_REPORT,
  ADAM_SCORES,
  DEMO_CLINIC,
  DEMO_EMAIL_DOMAIN,
  DEMO_PRACTITIONER,
  LINA_ANSWERS,
  at,
  bornAgo,
} from './demo-data.js';

const SPEECH_TEMPLATE = 'bilan-orthophonique-langage-oral-enfant';

/**
 * Demo clinics: a visitor gets a clinic of their own, filled with fictional patients, without
 * signing up. It is erased `DEMO_HOURS` after it was opened. While it lives, nothing leaves it:
 * no AI provider call, no text message, no invitation (see `OrgContext.demo`).
 */
@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService<Env, true>,
    private readonly audit: AuditService,
    private readonly patients: PatientsService,
    private readonly sessions: SessionsService,
    private readonly reports: ReportsService,
    private readonly therapy: TherapyService,
    private readonly exercises: ExercisesService,
    private readonly prescriptions: PrescriptionsService,
    private readonly appointments: AppointmentsService,
    private readonly invoicing: InvoicingService,
    private readonly audio: AudioStorageService,
  ) {}

  get enabled() {
    return this.config.get('DEMO_ENABLED', { infer: true }) === 'true';
  }

  async create(
    client: ClientInfo,
    now = new Date(),
  ): Promise<{ userId: string; email: string }> {
    const userId = uuidv7();
    const organizationId = uuidv7();
    const email = `demo-${userId}@${DEMO_EMAIL_DOMAIN}`;
    const expiresAt = new Date(
      now.getTime() +
        this.config.get('DEMO_HOURS', { infer: true }) * 3_600_000,
    );

    await this.db.transaction(async (tx) => {
      await tx.insert(users).values({
        id: userId,
        email,
        // Nobody knows this password: the demo is reached through its button only.
        passwordHash: await hash(randomBytes(32).toString('hex')),
        ...DEMO_PRACTITIONER,
        profession: 'speech_therapy',
        emailVerifiedAt: now,
        phoneVerifiedAt: now,
        accessStatus: 'trial',
        trialEndsAt: expiresAt,
      });
      await tx.insert(organizations).values({
        id: organizationId,
        ...DEMO_CLINIC,
        demoExpiresAt: expiresAt,
      });
      await tx
        .insert(memberships)
        .values({ organizationId, userId, role: 'owner' });
    });

    const org: OrgContext = {
      organizationId,
      role: 'owner',
      userId,
      categoryIds: [],
      leadCategoryIds: [],
      demo: true,
    };
    try {
      await this.fill(org, userId, now);
    } catch (err) {
      // A half-filled clinic is no use: remove it and let the visitor retry.
      await this.purge(organizationId).catch(() => undefined);
      throw err;
    }
    await this.audit.log({
      action: 'demo.create',
      entityType: 'organization',
      entityId: organizationId,
      userId,
      organizationId,
      client,
    });
    return { userId, email };
  }

  private async fill(org: OrgContext, userId: string, now: Date) {
    const [template] = await this.db
      .select({ id: templates.id })
      .from(templates)
      .where(
        and(
          isNull(templates.organizationId),
          eq(templates.slug, SPEECH_TEMPLATE),
        ),
      );
    if (!template)
      throw new Error(`Built-in template ${SPEECH_TEMPLATE} is missing`);

    const adam = await this.patients.create(
      org,
      userId,
      createPatientSchema.parse({
        firstName: 'Adam',
        lastName: 'Alaoui',
        birthDate: bornAgo(now, 6, 2),
        sex: 'male',
        preferredLanguage: 'ary',
        guardians: [
          {
            relationship: 'mother',
            fullName: 'Nadia Alaoui',
            phone: '0600000101',
          },
        ],
      }),
    );
    const lina = await this.patients.create(
      org,
      userId,
      createPatientSchema.parse({
        firstName: 'Lina',
        lastName: 'Berrada',
        birthDate: bornAgo(now, 3, 7),
        sex: 'female',
        preferredLanguage: 'ar',
        guardians: [
          {
            relationship: 'father',
            fullName: 'Karim Berrada',
            phone: '0600000102',
          },
        ],
      }),
    );
    const omar = await this.patients.create(
      org,
      userId,
      createPatientSchema.parse({
        firstName: 'Omar',
        lastName: 'Chraibi',
        birthDate: bornAgo(now, 9, 4),
        sex: 'male',
        preferredLanguage: 'fr',
        notes: 'Bégaiement signalé par l’école. Premier rendez-vous à venir.',
        guardians: [
          {
            relationship: 'mother',
            fullName: 'Leila Chraibi',
            phone: '0600000103',
          },
        ],
      }),
    );
    for (const [patient, types] of [
      [adam, ['data_processing', 'ai_processing']],
      [lina, ['data_processing', 'ai_processing']],
      [omar, ['data_processing']],
    ] as const) {
      for (const type of types) {
        await this.patients.grantConsent(
          org,
          userId,
          patient.id,
          grantConsentSchema.parse({
            type,
            grantedBy: 'guardian',
            guardianId: patient.guardians[0].id,
            method: 'paper_signed',
          }),
        );
      }
    }

    const assessedAt = at(now, -45, 10);
    const adamSession = await this.sessions.create(org, userId, {
      patientId: adam.id,
      templateId: template.id,
      kind: 'initial_assessment',
      occurredAt: assessedAt.toISOString(),
      durationMinutes: 60,
      spokenLanguages: ['ary', 'fr'],
      reportLanguage: 'fr',
    });
    await this.sessions.saveAnswers(
      org,
      userId,
      adamSession.id,
      saveAnswersSchema.parse({ answers: ADAM_ANSWERS }),
    );
    await this.sessions.update(org, adamSession.id, { status: 'completed' });
    const draft = await this.reports.create(org, userId, adamSession.id, {
      source: 'blank',
      replace: false,
    });
    await this.reports.save(org, adamSession.id, {
      sections: draft.sections.map((s) => ({
        key: s.key,
        content: ADAM_REPORT[s.key] ?? s.title,
      })),
    });
    await this.reports.finalize(org, userId, adamSession.id);

    await this.prescriptions.create(org, userId, {
      patientId: adam.id,
      prescriberName: 'Dr Hind Berrada',
      prescriberSpecialty: 'Pédiatre',
      prescribedOn: dayOffset(45),
      sessionsPrescribed: 7,
      indication: 'Bilan et rééducation orthophonique : retard de parole.',
    });

    const goals: { id: string }[] = [];
    for (const g of ADAM_GOALS)
      goals.push(
        await this.therapy.createGoal(
          org,
          userId,
          createGoalSchema.parse({ patientId: adam.id, ...g }),
        ),
      );
    for (const [i, scores] of ADAM_SCORES.entries()) {
      await this.therapy.createSession(
        org,
        userId,
        createTherapySessionSchema.parse({
          patientId: adam.id,
          occurredAt: at(now, -38 + i * 7, 17).toISOString(),
          durationMinutes: 45,
          attendance: scores ? 'present' : 'excused',
          notes: ADAM_NOTES[i],
          scores: scores
            ? scores.map((value, k) => ({ goalId: goals[k].id, value }))
            : [],
        }),
      );
    }

    for (const e of ADAM_EXERCISES) {
      const ex = await this.exercises.create(
        org,
        userId,
        createExerciseSchema.parse({
          patientId: adam.id,
          goalId: goals[e.goal].id,
          title: e.title,
          instructions: e.instructions,
          timesPerWeek: e.timesPerWeek,
        }),
      );
      for (const d of e.daysAgo)
        await this.exercises.familyLog(adam.id, null, {
          exerciseId: ex.id,
          date: dayOffset(d),
          done: true,
          note: e.note[d] ?? null,
        });
    }

    const linaSession = await this.sessions.create(org, userId, {
      patientId: lina.id,
      templateId: template.id,
      kind: 'initial_assessment',
      occurredAt: at(now, 0, 9).toISOString(),
      durationMinutes: 60,
      spokenLanguages: ['ary', 'ar'],
      reportLanguage: 'fr',
    });
    await this.sessions.saveAnswers(
      org,
      userId,
      linaSession.id,
      saveAnswersSchema.parse({ answers: LINA_ANSWERS }),
    );

    const book = (
      patientId: string,
      days: number,
      hour: number,
      kind: 'assessment' | 'therapy',
      minutes: number,
      note?: string,
    ) =>
      this.appointments.create(
        org,
        userId,
        createAppointmentSchema.parse({
          patientId,
          startsAt: at(now, days, hour).toISOString(),
          durationMinutes: minutes,
          kind,
          note: note ?? null,
          remind: true,
        }),
      );
    await book(adam.id, 1, 17, 'therapy', 45);
    await book(lina.id, 2, 10, 'assessment', 60, 'Suite du bilan');
    await book(omar.id, 3, 15, 'assessment', 60, 'Premier rendez-vous');
    await book(adam.id, 4, 17, 'therapy', 45);
    await book(adam.id, 8, 17, 'therapy', 45);

    const assessmentAct = await this.invoicing.createAct(
      org,
      createActSchema.parse({
        label: 'Bilan orthophonique',
        code: 'AMO 30',
        priceCents: 40_000,
        appointmentKind: 'assessment',
      }),
    );
    const therapyAct = await this.invoicing.createAct(
      org,
      createActSchema.parse({
        label: 'Séance de rééducation orthophonique',
        code: 'AMO 10',
        priceCents: 20_000,
        appointmentKind: 'therapy',
      }),
    );
    const day = (d: Date) => d.toISOString().slice(0, 10);
    const invoice = await this.invoicing.create(
      org,
      userId,
      createInvoiceSchema.parse({
        patientId: adam.id,
        payerName: 'Nadia Alaoui',
        lines: [
          {
            actId: assessmentAct.id,
            performedOn: day(assessedAt),
            label: assessmentAct.label,
            code: assessmentAct.code,
            quantity: 1,
            unitCents: 40_000,
          },
          ...[0, 1, 3].map((i) => ({
            actId: therapyAct.id,
            performedOn: day(at(now, -38 + i * 7, 17)),
            label: therapyAct.label,
            code: therapyAct.code,
            quantity: 1,
            unitCents: 20_000,
          })),
        ],
      }),
    );
    await this.invoicing.issue(org, invoice.id);
    await this.invoicing.addPayment(
      org,
      userId,
      invoice.id,
      paymentSchema.parse({
        amountCents: 60_000,
        method: 'cash',
        paidOn: day(at(now, -10, 12)),
      }),
    );
  }

  async sweep(now = new Date()): Promise<number> {
    const expired = await this.db
      .select({ id: organizations.id })
      .from(organizations)
      .where(lt(organizations.demoExpiresAt, now));
    let erased = 0;
    for (const { id } of expired) {
      try {
        await this.purge(id);
        erased++;
      } catch (err) {
        this.logger.error(
          `Demo clinic ${id} not erased: ${(err as Error).message}`,
        );
      }
    }
    return erased;
  }

  async purge(organizationId: string): Promise<void> {
    const [org] = await this.db
      .select({ demoExpiresAt: organizations.demoExpiresAt })
      .from(organizations)
      .where(eq(organizations.id, organizationId));
    if (!org) return;
    if (!org.demoExpiresAt) throw new Error('Not a demo clinic');

    const userIds = (
      await this.db
        .select({ id: users.id })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(
          and(
            eq(memberships.organizationId, organizationId),
            sql`${users.email} LIKE ${`%@${DEMO_EMAIL_DOMAIN}`}`,
          ),
        )
    ).map((u) => u.id);
    const audioKeys = (
      await this.db
        .select({ key: recordings.storageKey })
        .from(recordings)
        .innerJoin(
          assessmentSessions,
          eq(assessmentSessions.id, recordings.sessionId),
        )
        .where(eq(assessmentSessions.organizationId, organizationId))
    ).map((r) => r.key);

    const o = organizationId;
    // Children first, so every foreign key still holds at each step.
    const byOrg = (table: string) =>
      sql`DELETE FROM ${sql.raw(table)} WHERE organization_id = ${o}`;
    const via = (table: string, column: string, parent: string) =>
      sql`DELETE c FROM ${sql.raw(table)} c JOIN ${sql.raw(parent)} p ON p.id = c.${sql.raw(column)} WHERE p.organization_id = ${o}`;
    const via2 = (
      table: string,
      column: string,
      middle: string,
      middleColumn: string,
      parent: string,
    ) =>
      sql`DELETE c FROM ${sql.raw(table)} c JOIN ${sql.raw(middle)} m ON m.id = c.${sql.raw(column)} JOIN ${sql.raw(parent)} p ON p.id = m.${sql.raw(middleColumn)} WHERE p.organization_id = ${o}`;
    const steps = [
      byOrg('share_links'),
      via2(
        'report_messages',
        'report_id',
        'reports',
        'session_id',
        'assessment_sessions',
      ),
      byOrg('ai_generations'),
      via('reports', 'session_id', 'assessment_sessions'),
      via('answers', 'session_id', 'assessment_sessions'),
      via2(
        'transcript_segments',
        'recording_id',
        'recordings',
        'session_id',
        'assessment_sessions',
      ),
      via('recordings', 'session_id', 'assessment_sessions'),
      via('home_exercise_logs', 'exercise_id', 'home_exercises'),
      byOrg('home_exercises'),
      byOrg('prescriptions'),
      via('goal_scores', 'therapy_session_id', 'therapy_sessions'),
      byOrg('invoice_payments'),
      via('invoice_lines', 'invoice_id', 'invoices'),
      byOrg('invoices'),
      byOrg('invoice_counters'),
      byOrg('billing_acts'),
      byOrg('therapy_sessions'),
      byOrg('therapy_goals'),
      byOrg('appointments'),
      byOrg('assessment_sessions'),
      via('consents', 'patient_id', 'patients'),
      via('patient_guardians', 'patient_id', 'patients'),
      via('patient_categories', 'patient_id', 'patients'),
      byOrg('patients'),
      byOrg('library_templates'),
      via('template_versions', 'template_id', 'templates'),
      byOrg('templates'),
      via('category_members', 'category_id', 'categories'),
      byOrg('categories'),
      byOrg('invitations'),
      byOrg('audit_logs'),
      byOrg('memberships'),
      sql`DELETE FROM organizations WHERE id = ${o}`,
    ];
    await this.db.transaction(async (tx) => {
      for (const step of steps) await tx.execute(step);
      if (userIds.length) {
        for (const table of [
          'refresh_tokens',
          'password_reset_tokens',
          'email_verification_tokens',
          'phone_verifications',
          'access_reminders',
          'recovery_codes',
          'impersonations',
          'audit_logs',
          'memberships',
        ]) {
          await tx.execute(
            sql`DELETE FROM ${sql.raw(table)} WHERE user_id IN (${sql.join(
              userIds.map((u) => sql`${u}`),
              sql`, `,
            )})`,
          );
        }
        await tx.delete(users).where(inArray(users.id, userIds));
      }
    });
    for (const key of audioKeys) {
      await this.audio
        .remove(key)
        .catch((err: Error) =>
          this.logger.error(`Demo audio file not removed: ${err.message}`),
        );
    }
  }
}
