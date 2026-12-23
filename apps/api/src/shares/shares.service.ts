import type { OrgContext } from '../common/types.js';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';
import { normalizeMoroccanMobile } from '../access/phone.js';
import type { Env } from '../config.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  assessmentSessions,
  consents,
  organizations,
  patientGuardians,
  patients,
  reports,
  shareLinks,
  templates,
  templateVersions,
  users,
} from '../db/schema.js';
import { MAJORITY_AGE, PatientsService } from '../patients/patients.service.js';
import { textToDoc, type RichNode } from '../reports/rich-text.js';
import type { ReportSection } from '../reports/reports.service.js';
import { SmsService } from '../sms/sms.service.js';
import { ExercisesService } from '../therapy/exercises.service.js';
import type { LogExerciseInput } from '../therapy/therapy.schemas.js';
import type { CreateShareInput, SignShareInput } from './shares.schemas.js';

type ShareRow = typeof shareLinks.$inferSelect;
export const MAX_ATTEMPTS = 5;

const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const DAY = 86_400_000;

@Injectable()
export class SharesService {
  private readonly webOrigin: string;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly patients: PatientsService,
    private readonly sms: SmsService,
    private readonly exercises: ExercisesService,
    config: ConfigService<Env, true>,
  ) {
    this.webOrigin = config
      .get('WEB_ORIGIN', { infer: true })
      .replace(/\/$/, '');
  }

  /** Creates a link; the token is returned this once and never stored. */
  async create(org: OrgContext, userId: string, input: CreateShareInput) {
    const patient = await this.patients.get(org, input.patientId);
    if (patient.archived)
      throw new BadRequestException('Ce dossier est archivé.');
    if (!patient.birthDate) {
      throw new BadRequestException({
        message:
          'Renseignez la date de naissance du patient : elle sert à ouvrir le lien.',
        code: 'birth_date_required',
      });
    }
    const guardian = input.guardianId
      ? patient.guardians.find((g) => g.id === input.guardianId)
      : null;
    if (input.guardianId && !guardian)
      throw new BadRequestException(
        'Ce parent ou tuteur n’est pas rattaché à ce patient.',
      );
    const minor = patient.age !== null && patient.age < MAJORITY_AGE;
    if (!guardian && minor)
      throw new BadRequestException(
        'Patient mineur : choisissez le parent destinataire.',
      );

    let reportId: string | null = null;
    if (input.kind === 'report') {
      const [r] = await this.db
        .select({ id: reports.id, status: reports.status })
        .from(reports)
        .innerJoin(
          assessmentSessions,
          eq(assessmentSessions.id, reports.sessionId),
        )
        .where(
          and(
            eq(assessmentSessions.id, input.sessionId),
            eq(assessmentSessions.patientId, patient.id),
            eq(reports.language, assessmentSessions.reportLanguage),
          ),
        );
      if (!r) throw new NotFoundException('Report not found');
      if (r.status === 'draft')
        throw new ConflictException({
          message: 'Finalisez le compte rendu avant de le partager.',
          code: 'report_not_final',
        });
      reportId = r.id;
    } else if (input.kind === 'exercises') {
      if (!(await this.exercises.activeCount(patient.id)))
        throw new BadRequestException({
          message: 'Ajoutez au moins un exercice avant de le partager.',
          code: 'no_exercise',
        });
    } else {
      const already = input.types.filter((t) => patient.consents[t]);
      if (already.length === input.types.length)
        throw new ConflictException('Ces consentements sont déjà recueillis.');
    }

    const token = randomBytes(24).toString('base64url');
    const id = uuidv7();
    const expiresAt = new Date(Date.now() + input.days * DAY);
    await this.db.insert(shareLinks).values({
      id,
      organizationId: org.organizationId,
      patientId: patient.id,
      kind: input.kind,
      reportId,
      consentTypes:
        input.kind === 'consent'
          ? input.types.filter((t) => !patient.consents[t])
          : null,
      guardianId: guardian?.id ?? null,
      tokenHash: hashToken(token),
      expiresAt,
      createdById: userId,
    });
    if (input.kind === 'report') {
      await this.db
        .update(reports)
        .set({ status: 'sent' })
        .where(and(eq(reports.id, reportId!), eq(reports.status, 'finalized')));
    }

    const url = `${this.webOrigin}/p/${token}`;
    let sms: 'sent' | 'no_phone' | 'failed' | 'demo' | null = null;
    if (input.sendSms && org.demo) sms = 'demo';
    else if (input.sendSms) {
      const raw = guardian ? guardian.phone : patient.phone;
      const to = raw ? normalizeMoroccanMobile(raw) : null;
      if (!to) sms = 'no_phone';
      else {
        const [clinic] = await this.db
          .select({ name: organizations.name })
          .from(organizations)
          .where(eq(organizations.id, org.organizationId));
        const until = new Intl.DateTimeFormat('fr-FR', {
          day: 'numeric',
          month: 'long',
          timeZone: 'Africa/Casablanca',
        }).format(expiresAt);
        // No name and no health detail in the text: the phone may be shared.
        const what = {
          report: 'un compte rendu à consulter',
          consent: 'un consentement à signer',
          exercises: 'des exercices à faire à la maison',
        }[input.kind];
        const text = `${clinic.name} : ${what}. ${url} (jusqu’au ${until}). Il vous sera demandé la date de naissance du patient.`;
        sms = (await this.sms.send({ to, text })) ? 'sent' : 'failed';
      }
    }
    return { share: await this.get(org, id), url, sms };
  }

  async list(org: OrgContext, patientId: string) {
    await this.patients.get(org, patientId);
    const rows = await this.select(org)
      .where(
        and(
          eq(shareLinks.organizationId, org.organizationId),
          eq(shareLinks.patientId, patientId),
        ),
      )
      .orderBy(desc(shareLinks.createdAt));
    return rows.map((r) => this.present(r));
  }

  async revoke(org: OrgContext, id: string) {
    const share = await this.get(org, id);
    await this.db
      .update(shareLinks)
      .set({ revokedAt: new Date() })
      .where(and(eq(shareLinks.id, id), isNull(shareLinks.revokedAt)));
    return { ...(await this.get(org, id)), patientId: share.patientId };
  }

  private async get(org: OrgContext, id: string) {
    const [row] = await this.select(org).where(
      and(
        eq(shareLinks.id, id),
        eq(shareLinks.organizationId, org.organizationId),
      ),
    );
    if (!row) throw new NotFoundException('Share not found');
    await this.patients.get(org, row.s.patientId); // visibility
    return this.present(row);
  }

  private select(_org: OrgContext) {
    return this.db
      .select({
        s: shareLinks,
        guardianNameEnc: patientGuardians.fullNameEnc,
        guardianRelationship: patientGuardians.relationship,
        sessionId: reports.sessionId,
        sessionDate: assessmentSessions.occurredAt,
        authorFirstName: users.firstName,
        authorLastName: users.lastName,
      })
      .from(shareLinks)
      .leftJoin(
        patientGuardians,
        eq(patientGuardians.id, shareLinks.guardianId),
      )
      .leftJoin(reports, eq(reports.id, shareLinks.reportId))
      .leftJoin(
        assessmentSessions,
        eq(assessmentSessions.id, reports.sessionId),
      )
      .innerJoin(users, eq(users.id, shareLinks.createdById))
      .$dynamic();
  }

  private present(
    r: Awaited<
      ReturnType<ReturnType<SharesService['select']>['execute']>
    >[number],
  ) {
    const s = r.s;
    return {
      id: s.id,
      patientId: s.patientId,
      kind: s.kind,
      status: this.status(s),
      sessionId: r.sessionId,
      sessionDate: r.sessionDate,
      consentTypes: s.consentTypes,
      recipient: r.guardianNameEnc
        ? {
            fullName: this.crypto.decrypt(r.guardianNameEnc),
            relationship: r.guardianRelationship,
          }
        : null,
      expiresAt: s.expiresAt,
      openCount: s.openCount,
      lastOpenedAt: s.lastOpenedAt,
      completedAt: s.completedAt,
      signerName: this.crypto.decryptNullable(s.signerNameEnc),
      createdAt: s.createdAt,
      createdBy: `${r.authorFirstName} ${r.authorLastName}`,
    };
  }

  private status(
    s: ShareRow,
  ): 'active' | 'expired' | 'revoked' | 'locked' | 'signed' {
    if (s.revokedAt) return 'revoked';
    if (s.completedAt) return 'signed';
    if (s.failedAttempts >= MAX_ATTEMPTS) return 'locked';
    if (s.expiresAt.getTime() <= Date.now()) return 'expired';
    return 'active';
  }

  /** What the page may show before the birth date: no patient name. */
  async peek(token: string) {
    const s = await this.byToken(token);
    const [clinic] = await this.db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, s.organizationId));
    return {
      kind: s.kind,
      status: this.status(s),
      clinic: clinic.name,
      expiresAt: s.expiresAt,
      attemptsLeft: Math.max(0, MAX_ATTEMPTS - s.failedAttempts),
    };
  }

  async open(token: string, birthDate: string) {
    const s = await this.unlock(token, birthDate);
    await this.db
      .update(shareLinks)
      .set({
        openCount: sql`${shareLinks.openCount} + 1`,
        lastOpenedAt: new Date(),
      })
      .where(eq(shareLinks.id, s.id));
    return {
      share: s,
      content:
        s.kind === 'report'
          ? await this.reportDocument(s)
          : s.kind === 'exercises'
            ? await this.exercisePlan(s)
            : await this.consentRequest(s),
    };
  }

  async sign(token: string, input: SignShareInput) {
    const s = await this.unlock(token, input.birthDate);
    if (s.kind !== 'consent')
      throw new BadRequestException('Ce lien ne sert pas à signer.');
    if (s.completedAt)
      throw new ConflictException({
        message: 'Déjà signé.',
        code: 'already_signed',
      });

    const now = new Date();
    const granted: string[] = [];
    await this.db.transaction(async (tx) => {
      // Claim the link first: a double submit signs once.
      const [claim] = await tx
        .update(shareLinks)
        .set({ completedAt: now })
        .where(and(eq(shareLinks.id, s.id), isNull(shareLinks.completedAt)));
      if (claim.affectedRows !== 1)
        throw new ConflictException({
          message: 'Déjà signé.',
          code: 'already_signed',
        });
      await tx
        .update(shareLinks)
        .set({
          signerNameEnc: this.crypto.encrypt(input.signerName),
          signatureEnc: this.crypto.encrypt(input.signature),
        })
        .where(eq(shareLinks.id, s.id));
      for (const type of s.consentTypes ?? []) {
        const [active] = await tx
          .select({ id: consents.id })
          .from(consents)
          .where(
            and(
              eq(consents.patientId, s.patientId),
              eq(consents.type, type),
              isNull(consents.revokedAt),
            ),
          );
        if (active) continue;
        await tx.insert(consents).values({
          id: uuidv7(),
          patientId: s.patientId,
          type,
          grantedBy: s.guardianId ? 'guardian' : 'patient',
          guardianId: s.guardianId,
          method: 'in_app_signature',
          recordedById: s.createdById,
          grantedAt: now,
        });
        granted.push(type);
      }
    });
    return { share: s, granted };
  }

  async logExercise(token: string, input: LogExerciseInput) {
    const s = await this.unlock(token, input.birthDate);
    if (s.kind !== 'exercises')
      throw new BadRequestException('Ce lien ne sert pas aux exercices.');
    await this.exercises.familyLog(s.patientId, s.id, input);
    return { share: s, plan: await this.exercisePlan(s) };
  }

  private async exercisePlan(s: ShareRow) {
    const [row] = await this.db
      .select({
        firstNameEnc: patients.firstNameEnc,
        clinic: organizations.name,
        city: organizations.city,
      })
      .from(patients)
      .innerJoin(organizations, eq(organizations.id, patients.organizationId))
      .where(eq(patients.id, s.patientId));
    return {
      type: 'exercises' as const,
      clinic: { name: row.clinic, city: row.city },
      patient: { firstName: this.crypto.decrypt(row.firstNameEnc) },
      ...(await this.exercises.forFamily(s.patientId)),
    };
  }

  private async byToken(token: string): Promise<ShareRow> {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token))
      throw new NotFoundException('Lien introuvable.');
    const [s] = await this.db
      .select()
      .from(shareLinks)
      .where(eq(shareLinks.tokenHash, hashToken(token)));
    if (!s) throw new NotFoundException('Lien introuvable.');
    return s;
  }

  private async unlock(token: string, birthDate: string): Promise<ShareRow> {
    const { id } = await this.byToken(token);
    // Locked until the try is counted, so dates sent in parallel can't exceed MAX_ATTEMPTS. A
    // wrong date is returned, not thrown, or the rollback would forget the try.
    const { s, ok } = await this.db.transaction(async (tx) => {
      const [s] = await tx
        .select()
        .from(shareLinks)
        .where(eq(shareLinks.id, id))
        .for('update');
      const status = s && this.status(s);
      if (!s || status === 'revoked' || status === 'expired')
        throw new GoneException({
          message:
            'Ce lien n’est plus valable. Demandez-en un nouveau au cabinet.',
          code: status ?? 'revoked',
        });
      if (status === 'locked')
        throw new ForbiddenException({
          message:
            'Trop d’essais : ce lien est bloqué. Demandez-en un nouveau au cabinet.',
          code: 'locked',
        });
      const [p] = await tx
        .select({ birthDateEnc: patients.birthDateEnc })
        .from(patients)
        .where(eq(patients.id, s.patientId));
      const ok =
        !!p && this.crypto.decryptNullable(p.birthDateEnc) === birthDate;
      if (!ok)
        await tx
          .update(shareLinks)
          .set({ failedAttempts: s.failedAttempts + 1 })
          .where(eq(shareLinks.id, s.id));
      return { s, ok };
    });
    if (!ok) {
      const left = MAX_ATTEMPTS - s.failedAttempts - 1;
      if (left <= 0)
        throw new ForbiddenException({
          message:
            'Trop d’essais : ce lien est bloqué. Demandez-en un nouveau au cabinet.',
          code: 'locked',
        });
      throw new BadRequestException({
        message: `Date de naissance incorrecte. Encore ${left} essai${left > 1 ? 's' : ''}.`,
        code: 'wrong_birth_date',
        attemptsLeft: left,
      });
    }
    return s;
  }

  private async reportDocument(s: ShareRow) {
    const [row] = await this.db
      .select({
        report: reports,
        session: assessmentSessions,
        template: templates.title,
        patientFirstNameEnc: patients.firstNameEnc,
        patientLastNameEnc: patients.lastNameEnc,
        patientBirthDateEnc: patients.birthDateEnc,
        clinic: {
          name: organizations.name,
          address: organizations.address,
          city: organizations.city,
          phone: organizations.phone,
          email: organizations.email,
        },
      })
      .from(reports)
      .innerJoin(
        assessmentSessions,
        eq(assessmentSessions.id, reports.sessionId),
      )
      .innerJoin(
        templateVersions,
        eq(templateVersions.id, assessmentSessions.templateVersionId),
      )
      .innerJoin(templates, eq(templates.id, templateVersions.templateId))
      .innerJoin(patients, eq(patients.id, assessmentSessions.patientId))
      .innerJoin(
        organizations,
        eq(organizations.id, assessmentSessions.organizationId),
      )
      .where(eq(reports.id, s.reportId!));
    if (!row)
      throw new GoneException({
        message: 'Ce compte rendu n’est plus disponible.',
        code: 'revoked',
      });
    // Reopened for changes since the link was made: not shown until finalized again.
    if (row.report.status === 'draft')
      throw new GoneException({
        message:
          'Le cabinet est en train de modifier ce compte rendu. Réessayez plus tard.',
        code: 'report_reopened',
      });
    const signerId = row.report.finalizedById ?? row.session.practitionerId;
    const [signer] = await this.db
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        professionalTitle: users.professionalTitle,
      })
      .from(users)
      .where(eq(users.id, signerId));
    const sections = (
      JSON.parse(this.crypto.decrypt(row.report.content)) as {
        sections: ReportSection[];
      }
    ).sections;
    return {
      type: 'report' as const,
      language: row.report.language,
      finalizedAt: row.report.finalizedAt,
      updatedAt: row.report.updatedAt,
      clinic: row.clinic,
      signer: signer ?? null,
      patient: {
        firstName: this.crypto.decrypt(row.patientFirstNameEnc),
        lastName: this.crypto.decrypt(row.patientLastNameEnc),
        birthDate: this.crypto.decryptNullable(row.patientBirthDateEnc),
      },
      session: {
        kind: row.session.kind,
        templateTitle: row.template,
        date: row.session.occurredAt ?? row.session.createdAt,
        spokenLanguages: row.session.spokenLanguages,
      },
      sections: sections.map((sec) => ({
        key: sec.key,
        title: sec.title,
        doc: (sec.doc ?? textToDoc(sec.content)) as RichNode,
      })),
    };
  }

  private async consentRequest(s: ShareRow) {
    const [row] = await this.db
      .select({
        firstNameEnc: patients.firstNameEnc,
        lastNameEnc: patients.lastNameEnc,
        clinic: organizations.name,
        city: organizations.city,
      })
      .from(patients)
      .innerJoin(organizations, eq(organizations.id, patients.organizationId))
      .where(eq(patients.id, s.patientId));
    const [guardian] = s.guardianId
      ? await this.db
          .select({
            fullNameEnc: patientGuardians.fullNameEnc,
            relationship: patientGuardians.relationship,
          })
          .from(patientGuardians)
          .where(eq(patientGuardians.id, s.guardianId))
      : [];
    return {
      type: 'consent' as const,
      clinic: { name: row.clinic, city: row.city },
      patient: {
        firstName: this.crypto.decrypt(row.firstNameEnc),
        lastName: this.crypto.decrypt(row.lastNameEnc),
      },
      recipient: guardian
        ? {
            fullName: this.crypto.decrypt(guardian.fullNameEnc),
            relationship: guardian.relationship,
          }
        : null,
      types: s.consentTypes ?? [],
      signedAt: s.completedAt,
    };
  }
}
