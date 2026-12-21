import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { verify } from '@node-rs/argon2';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service.js';
import type { ClientInfo, OrgContext } from '../common/types.js';
import { safeName, ZipWriter } from '../common/zip.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  appointments,
  assessmentSessions,
  memberships,
  organizations,
  patients,
  recordings,
  reports,
  templates,
  templateVersions,
  users,
} from '../db/schema.js';
import { InvoicingService } from '../invoicing/invoicing.service.js';
import { MailService } from '../mail/mail.service.js';
import { clinicExportMail } from '../mail/templates.js';
import { AudioStorageService } from '../recordings/audio-storage.service.js';
import type { ReportSection } from '../reports/reports.service.js';
import { docToHtml, textToDoc } from '../reports/rich-text.js';
import { PrivacyService } from './privacy.service.js';

type Cell = string | number | null | undefined;

/** `;`-separated with a BOM, as French Excel opens it (same convention as the invoice export). */
export function toCsv(rows: Cell[][]) {
  const cell = (v: Cell) => {
    const s = v == null ? '' : String(v);
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

const day = (d: Date | null | undefined) =>
  d ? d.toISOString().slice(0, 10) : '';
const esc = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  );
const AUDIO_EXT: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};
const SCHEMES: Record<string, string> = {
  none: 'Aucune',
  amo_cnss: 'AMO CNSS',
  amo_cnops: 'AMO CNOPS',
};
const REPORT_STATUS: Record<string, string> = {
  draft: 'Brouillon',
  finalized: 'Finalisé',
  sent: 'Envoyé',
};

/**
 * Everything a clinic holds, in one ZIP its owner can keep or take elsewhere: each patient's file
 * (the same JSON as the right-of-access export), reports as printable pages, audio on request,
 * and CSV tables for the patients, appointments, invoices, payments and team, plus the clinic's
 * own templates. Owner only, password asked again, each file logged, owners told by e-mail.
 */
@Injectable()
export class ClinicExportService {
  private readonly logger = new Logger(ClinicExportService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly privacy: PrivacyService,
    private readonly invoicing: InvoicingService,
    private readonly audio: AudioStorageService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
  ) {}

  /** Checked before the first byte is sent, so a wrong password is a normal 401. */
  async authorize(org: OrgContext, password: string, client: ClientInfo) {
    if (org.role !== 'owner')
      throw new ForbiddenException('Réservé au titulaire du cabinet.');
    const [user] = await this.db
      .select({ hash: users.passwordHash })
      .from(users)
      .where(eq(users.id, org.userId));
    if (!user || !(await verify(user.hash, password))) {
      await this.audit.log({
        action: 'organization.export_denied',
        entityType: 'organization',
        entityId: org.organizationId,
        organizationId: org.organizationId,
        userId: org.userId,
        client,
      });
      throw new UnauthorizedException({
        message: 'Mot de passe incorrect.',
        code: 'wrong_password',
      });
    }
    const [clinic] = await this.db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, org.organizationId));
    return clinic.name;
  }

  async write(
    org: OrgContext,
    opts: { includeAudio: boolean },
    sink: (chunk: Buffer) => Promise<void>,
    client: ClientInfo,
  ) {
    const zip = new ZipWriter(sink);
    const [clinic] = await this.db
      .select()
      .from(organizations)
      .where(eq(organizations.id, org.organizationId));
    const patientRows = await this.db
      .select()
      .from(patients)
      .where(eq(patients.organizationId, org.organizationId));
    const people = patientRows
      .map((p) => ({
        row: p,
        firstName: this.crypto.decrypt(p.firstNameEnc),
        lastName: this.crypto.decrypt(p.lastNameEnc),
      }))
      .sort((a, b) =>
        `${a.lastName} ${a.firstName}`.localeCompare(
          `${b.lastName} ${b.firstName}`,
          'fr',
        ),
      );
    const folderOf = new Map<string, string>();
    for (const p of people)
      folderOf.set(
        p.row.id,
        safeName(`${p.lastName} ${p.firstName}`, 'patient') +
          ` (${p.row.id.slice(-8)})`,
      );
    const nameOf = new Map(
      people.map((p) => [p.row.id, `${p.lastName} ${p.firstName}`]),
    );

    await zip.add(
      'LISEZ-MOI.txt',
      readme(clinic.name, people.length, opts.includeAudio),
    );
    await zip.add(
      'patients.csv',
      toCsv([
        [
          'Nom',
          'Prénom',
          'Date de naissance',
          'Sexe',
          'Téléphone',
          'E-mail',
          'Couverture',
          'Organisme',
          'Archivé le',
          'Créé le',
          'Dossier',
        ],
        ...people.map(({ row, firstName, lastName }) => [
          lastName,
          firstName,
          this.crypto.decryptNullable(row.birthDateEnc),
          row.sex === 'female' ? 'F' : row.sex === 'male' ? 'M' : '',
          this.crypto.decryptNullable(row.phoneEnc),
          this.crypto.decryptNullable(row.emailEnc),
          row.insuranceScheme
            ? (SCHEMES[row.insuranceScheme] ?? row.insuranceScheme)
            : '',
          row.insurerName,
          day(row.archivedAt),
          day(row.createdAt),
          `patients/${folderOf.get(row.id)}`,
        ]),
      ]),
    );

    for (const p of people) {
      const folder = `patients/${folderOf.get(p.row.id)}`;
      const file = await this.privacy.exportPatient(org, p.row.id);
      await zip.add(`${folder}/dossier.json`, JSON.stringify(file, null, 2));
      await this.patientDocuments(zip, folder, p.row.id, {
        clinic: clinic.name,
        patient: `${p.firstName} ${p.lastName}`,
        includeAudio: opts.includeAudio,
      });
      await this.audit.log({
        action: 'patient.export',
        entityType: 'patient',
        entityId: p.row.id,
        organizationId: org.organizationId,
        userId: org.userId,
        client,
        metadata: { scope: 'clinic' },
      });
    }

    const appointmentRows = await this.db
      .select({
        a: appointments,
        firstName: users.firstName,
        lastName: users.lastName,
      })
      .from(appointments)
      .innerJoin(users, eq(users.id, appointments.practitionerId))
      .where(eq(appointments.organizationId, org.organizationId))
      .orderBy(asc(appointments.startsAt));
    await zip.add(
      'rendez-vous.csv',
      toCsv([
        [
          'Début (UTC)',
          'Durée (min)',
          'Patient',
          'Praticien',
          'Type',
          'Statut',
        ],
        ...appointmentRows.map(({ a, firstName, lastName }) => [
          a.startsAt.toISOString().slice(0, 16).replace('T', ' '),
          a.durationMinutes,
          nameOf.get(a.patientId) ?? '',
          `${firstName} ${lastName}`,
          a.kind,
          a.status,
        ]),
      ]),
    );
    const all = { from: '2000-01-01', to: day(new Date()) };
    await zip.add(
      'factures.csv',
      await this.invoicing.exportCsv(org, { ...all, kind: 'invoices' }),
    );
    await zip.add(
      'encaissements.csv',
      await this.invoicing.exportCsv(org, { ...all, kind: 'payments' }),
    );
    const team = await this.db
      .select({
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        role: memberships.role,
        since: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.organizationId, org.organizationId))
      .orderBy(asc(users.lastName));
    await zip.add(
      'equipe.csv',
      toCsv([
        ['Nom', 'Prénom', 'E-mail', 'Rôle', 'Membre depuis'],
        ...team.map((m) => [
          m.lastName,
          m.firstName,
          m.email,
          m.role,
          day(m.since),
        ]),
      ]),
    );

    const own = await this.db
      .select({ id: templates.id, title: templates.title })
      .from(templates)
      .where(eq(templates.organizationId, org.organizationId));
    for (const tpl of own) {
      const [latest] = await this.db
        .select({
          version: templateVersions.version,
          definition: templateVersions.definition,
        })
        .from(templateVersions)
        .where(eq(templateVersions.templateId, tpl.id))
        .orderBy(desc(templateVersions.version))
        .limit(1);
      if (!latest) continue;
      await zip.add(
        `modeles/${safeName(tpl.title, 'modele')}.json`,
        JSON.stringify(
          {
            format: 'taqrir.template',
            title: tpl.title,
            version: latest.version,
            definition: latest.definition,
          },
          null,
          2,
        ),
      );
    }

    await zip.finish();
    await this.audit.log({
      action: 'organization.export',
      entityType: 'organization',
      entityId: org.organizationId,
      organizationId: org.organizationId,
      userId: org.userId,
      client,
      metadata: { patients: people.length, audio: opts.includeAudio },
    });
    await this.notifyOwners(org, clinic.name, people.length);
  }

  private async patientDocuments(
    zip: ZipWriter,
    folder: string,
    patientId: string,
    ctx: { clinic: string; patient: string; includeAudio: boolean },
  ) {
    const sessions = await this.db
      .select({
        id: assessmentSessions.id,
        occurredAt: assessmentSessions.occurredAt,
        createdAt: assessmentSessions.createdAt,
        template: templates.title,
        firstName: users.firstName,
        lastName: users.lastName,
      })
      .from(assessmentSessions)
      .innerJoin(
        templateVersions,
        eq(templateVersions.id, assessmentSessions.templateVersionId),
      )
      .innerJoin(templates, eq(templates.id, templateVersions.templateId))
      .innerJoin(users, eq(users.id, assessmentSessions.practitionerId))
      .where(eq(assessmentSessions.patientId, patientId));
    if (!sessions.length) return;
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const ids = sessions.map((s) => s.id);

    const reportRows = await this.db
      .select()
      .from(reports)
      .where(inArray(reports.sessionId, ids));
    for (const r of reportRows) {
      const s = byId.get(r.sessionId)!;
      const date = day(s.occurredAt ?? s.createdAt);
      const { sections } = JSON.parse(this.crypto.decrypt(r.content)) as {
        sections: ReportSection[];
      };
      const draft = r.status === 'draft' ? ' - brouillon' : '';
      await zip.add(
        `${folder}/comptes-rendus/${date} ${safeName(s.template)}${r.language === 'fr' ? '' : ` (${r.language})`}${draft}.html`,
        reportPage({
          clinic: ctx.clinic,
          patient: ctx.patient,
          title: s.template,
          date,
          practitioner: `${s.firstName} ${s.lastName}`,
          status: REPORT_STATUS[r.status] ?? r.status,
          rtl: r.language === 'ar' || r.language === 'ary',
          lang: r.language,
          sections: sections.map((sec) => ({
            title: sec.title,
            html: docToHtml(sec.doc ?? textToDoc(sec.content ?? '')),
          })),
        }),
      );
    }

    if (!ctx.includeAudio) return;
    const audioRows = await this.db
      .select()
      .from(recordings)
      .where(
        and(
          inArray(recordings.sessionId, ids),
          isNull(recordings.deletedAt),
          isNull(recordings.audioDeletedAt),
        ),
      );
    for (const rec of audioRows) {
      try {
        const data = await this.audio.get(rec.storageKey);
        const ext = AUDIO_EXT[rec.mimeType.split(';')[0]] ?? 'bin';
        const iso = rec.createdAt.toISOString();
        await zip.add(
          `${folder}/audio/${iso.slice(0, 10)} ${iso.slice(11, 16).replace(':', 'h')}.${ext}`,
          data,
          false,
        );
      } catch (err) {
        // A missing audio file must not break the whole export; the JSON still lists it.
        this.logger.warn(
          `Audio ${rec.id} missing from the export: ${(err as Error).message}`,
        );
      }
    }
  }

  private async notifyOwners(org: OrgContext, clinic: string, count: number) {
    if (org.demo) return;
    const owners = await this.db
      .select({ email: users.email, firstName: users.firstName })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, org.organizationId),
          eq(memberships.role, 'owner'),
          isNull(users.deletedAt),
        ),
      );
    const [by] = await this.db
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, org.userId));
    for (const o of owners)
      await this.mail.send(
        clinicExportMail({
          to: o.email,
          firstName: o.firstName,
          clinic,
          by: `${by.firstName} ${by.lastName}`,
          patients: count,
        }),
      );
  }
}

function readme(clinic: string, patients: number, audio: boolean) {
  return `Export complet du cabinet « ${clinic} »
Créé le ${new Date().toISOString().slice(0, 16).replace('T', ' ')} (UTC) depuis Taqrir.

${patients} dossier(s) patient.

CONTENU
- patients.csv       : la liste des patients (s'ouvre avec Excel).
- patients/<nom>/    : un dossier par patient :
    dossier.json     : tout le dossier (identité, parents, consentements, bilans et
                       réponses, comptes rendus, suivi, rendez-vous, factures).
    comptes-rendus/  : chaque compte rendu, à ouvrir dans un navigateur puis à
                       imprimer ou enregistrer en PDF.
${audio ? '    audio/           : les enregistrements des séances.\n' : ''}- rendez-vous.csv, factures.csv, encaissements.csv, equipe.csv : les tableaux du cabinet.
- modeles/           : vos propres modèles de bilan (format Taqrir).

ATTENTION
Ce fichier contient des données de santé, protégées par la loi 09-08. Conservez-le
chiffré (disque ou clé protégés par mot de passe), ne l'envoyez pas par e-mail, et
supprimez-le dès qu'il n'est plus utile.
`;
}

function reportPage(r: {
  clinic: string;
  patient: string;
  title: string;
  date: string;
  practitioner: string;
  status: string;
  rtl: boolean;
  lang: string;
  sections: { title: string; html: string }[];
}) {
  return `<!doctype html>
<html lang="${r.lang}" dir="${r.rtl ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<title>${esc(r.title)} · ${esc(r.patient)}</title>
<style>
body{font-family:Georgia,"Times New Roman",serif;max-width:760px;margin:40px auto;padding:0 24px;color:#1f2a28;line-height:1.6}
header{border-bottom:1px solid #ccc;margin-bottom:24px;padding-bottom:12px}
.clinic{font-size:13px;color:#555;margin:0}
h1{font-size:22px;margin:8px 0 4px}
.meta{font-size:13px;color:#555;margin:0}
h2{font-size:16px;margin:28px 0 8px}
table{border-collapse:collapse;margin:8px 0}
td,th{border:1px solid #bbb;padding:4px 8px;vertical-align:top}
@media print{body{margin:0}}
</style>
</head>
<body>
<header>
<p class="clinic">${esc(r.clinic)}</p>
<h1>${esc(r.title)}</h1>
<p class="meta">${esc(r.patient)} · ${esc(r.date)} · ${esc(r.practitioner)} · ${esc(r.status)}</p>
</header>
${r.sections.map((s) => `<section>\n<h2>${esc(s.title)}</h2>\n${s.html}\n</section>`).join('\n')}
</body>
</html>
`;
}
