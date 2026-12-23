import type { OrgContext } from '../common/types.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, isNull, ne } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { AiError, aiHttpError, AiService } from '../ai/ai.service.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  aiGenerations,
  reportMessages,
  reports,
  shareLinks,
  users,
} from '../db/schema.js';
import { PatientsService } from '../patients/patients.service.js';
import { RecordingsService } from '../recordings/recordings.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { comparisonLines } from '../sessions/progress.js';
import { anonymizeText, reidentify, type Identity } from './anonymize.js';
import {
  buildAssistPrompt,
  LETTER_ACTIONS,
  offlineAssist,
  SELECTION_ACTIONS,
  type AssistInput,
} from './assist-prompt.js';
import { ReportCollabService } from './report-collab.service.js';
import {
  offlineStepText,
  renderAnswers,
  reportSections,
} from './report-prompt.js';
import { textToDoc, type RichNode } from './rich-text.js';
import type {
  AssistBody,
  CreateReportInput,
  SaveReportInput,
} from './reports.schemas.js';

/** `content` is plain text (checks, AI); `doc` the rich text edited in the app (absent on older reports). */
export type ReportSection = {
  key: string;
  title: string;
  content: string;
  doc?: RichNode;
};

export type AssistEvent =
  | { text: string }
  | { done: true; source: 'ai' | 'plain' }
  | { error: string; code: string };

/** Markers the draft leaves for the practitioner; a report can't be finalized with them. */
const TODO_MARKERS = [
  '[À compléter',
  '[Brouillon sans IA',
  '[PRÉNOM]',
  '[NOM]',
  '[PROCHE]',
];

type Session = Awaited<ReturnType<SessionsService['get']>>;

@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly ai: AiService,
    private readonly sessions: SessionsService,
    private readonly patients: PatientsService,
    private readonly recordings: RecordingsService,
    private readonly collab: ReportCollabService,
  ) {}

  async get(org: OrgContext, sessionId: string) {
    const session = await this.sessions.get(org, sessionId);
    const row = await this.findRow(session);
    if (!row)
      throw new NotFoundException({
        message: 'No report for this session yet',
        code: 'report_not_found',
      });
    return this.present(row, session);
  }

  async create(
    org: OrgContext,
    userId: string,
    sessionId: string,
    input: CreateReportInput,
  ) {
    const { organizationId } = org;
    const session = await this.sessions.get(org, sessionId);
    if (session.status === 'cancelled')
      throw new ConflictException('Cette séance est annulée.');

    const existing = await this.findRow(session);
    if (existing && !input.replace) {
      throw new ConflictException({
        message: 'Un compte rendu existe déjà pour cette séance.',
        code: 'report_exists',
      });
    }
    if (existing?.status !== undefined && existing.status !== 'draft') {
      throw new ConflictException(
        'Ce compte rendu est finalisé : rouvrez-le avant de le remplacer.',
      );
    }

    const specs = reportSections(session.definition, session.reportLanguage);
    let texts: Record<string, string> = {};
    let generation: {
      provider: string;
      model: string;
      inputTokens: number | null;
      outputTokens: number | null;
      latencyMs: number;
    } | null = null;

    if (input.source === 'ai') {
      if (!session.patient.consents.ai_processing) {
        throw new ConflictException({
          message:
            'Le patient (ou son représentant) n’a pas consenti à l’assistance par IA.',
          code: 'consent_required',
        });
      }
      const transcript = await this.recordings.transcriptText(session.id);
      if (session.answeredCount === 0 && !transcript.trim()) {
        throw new BadRequestException(
          'Renseignez au moins quelques réponses (ou ajoutez un enregistrement transcrit) avant de générer un brouillon.',
        );
      }
      const identity = await this.identity(org, session);
      const started = Date.now();
      try {
        const draft = await this.ai.draftReport(
          {
            definition: session.definition,
            answers: session.answers,
            identity,
            profession: session.template.profession,
            kind: session.kind,
            age: session.patient.age,
            ageMonths: session.patient.ageMonths,
            sex: session.patient.sex,
            spokenLanguages: session.spokenLanguages,
            reportLanguage: session.reportLanguage,
            transcript,
          },
          org.demo,
        );
        texts = Object.fromEntries(
          Object.entries(draft.sections).map(([k, v]) => [
            k,
            reidentify(v, identity),
          ]),
        );
        generation = { ...draft, latencyMs: Date.now() - started };
      } catch (err) {
        if (!(err instanceof AiError)) throw err;
        await this.logGeneration(organizationId, userId, session.id, null, {
          provider: this.ai.providerName,
          model: 'unknown',
          inputTokens: null,
          outputTokens: null,
          latencyMs: Date.now() - started,
          errorCode: err.code,
        });
        throw aiHttpError(err);
      }
    }

    const sections: ReportSection[] = specs.map((s) => ({
      ...s,
      content: texts[s.key] ?? '',
      doc: textToDoc(texts[s.key] ?? ''),
    }));
    const content = this.encrypt(sections);
    let reportId: string;
    if (existing) {
      reportId = existing.id;
      await this.updateDraft(existing.id, {
        content,
        version: existing.version + 1,
      });
      await this.collab.replaceSections(organizationId, existing.id, sections);
    } else {
      reportId = uuidv7();
      await this.db.insert(reports).values({
        id: reportId,
        sessionId: session.id,
        language: session.reportLanguage,
        content,
      });
    }
    if (generation)
      await this.logGeneration(
        organizationId,
        userId,
        session.id,
        reportId,
        generation,
      );
    return this.get(org, sessionId);
  }

  async stepText(
    org: OrgContext,
    userId: string,
    sessionId: string,
    stepKey: string,
  ) {
    const session = await this.sessions.get(org, sessionId);
    if (!session.definition.sections.some((s) => s.key === stepKey))
      throw new NotFoundException(
        'Questionnaire introuvable dans le modèle de cette séance.',
      );
    const identity = await this.identity(org, session);
    const input = {
      definition: session.definition,
      answers: session.answers,
      identity,
      profession: session.template.profession,
      kind: session.kind,
      age: session.patient.age,
      ageMonths: session.patient.ageMonths,
      sex: session.patient.sex,
      spokenLanguages: session.spokenLanguages,
      reportLanguage: session.reportLanguage,
      stepKey,
    };
    const useAi =
      session.patient.consents.ai_processing &&
      this.ai.providerName === 'anthropic' &&
      !org.demo;
    if (!useAi) {
      return {
        paragraphs: offlineStepText(input, stepKey).map((p) =>
          reidentify(p, identity),
        ),
        source: 'plain' as const,
        reason: session.patient.consents.ai_processing
          ? 'ai_off'
          : 'no_consent',
      };
    }
    const row = await this.findRow(session);
    const started = Date.now();
    try {
      const result = await this.ai.writeStep(input);
      await this.logGeneration(
        org.organizationId,
        userId,
        session.id,
        row?.id ?? null,
        { ...result, latencyMs: Date.now() - started },
        'section_rewrite',
      );
      return {
        paragraphs: result.paragraphs.map((p) => reidentify(p, identity)),
        source: 'ai' as const,
        reason: null,
      };
    } catch (err) {
      if (!(err instanceof AiError)) throw err;
      await this.logGeneration(
        org.organizationId,
        userId,
        session.id,
        row?.id ?? null,
        {
          provider: this.ai.providerName,
          model: 'unknown',
          inputTokens: null,
          outputTokens: null,
          latencyMs: Date.now() - started,
          errorCode: err.code,
        },
        'section_rewrite',
      );
      throw aiHttpError(err);
    }
  }

  async prepareAssist(
    org: OrgContext,
    userId: string,
    sessionId: string,
    body: AssistBody,
  ) {
    const session = await this.sessions.get(org, sessionId);
    if (session.status === 'cancelled')
      throw new ConflictException('Cette séance est annulée.');
    const row = await this.requireRow(session);
    // The comparison works without AI too (plain lines), so it doesn't need the consent.
    const aiAllowed = !!session.patient.consents.ai_processing;
    if (!aiAllowed && body.action !== 'progress') {
      throw new ConflictException({
        message:
          'Le patient (ou son représentant) n’a pas consenti à l’assistance par IA.',
        code: 'consent_required',
      });
    }
    const onSelection = SELECTION_ACTIONS.includes(body.action);
    if (onSelection && !body.selection)
      throw new BadRequestException(
        'Sélectionnez d’abord le passage à reformuler.',
      );

    const identity = await this.identity(org, session);
    const input: AssistInput = {
      action: body.action,
      profession: session.template.profession,
      reportLanguage: session.reportLanguage,
      age: session.patient.age,
      sex: session.patient.sex,
    };
    if (body.action === 'progress') {
      const comparison = comparisonLines(
        await this.sessions.progress(org, session.patient.id),
        session.id,
      );
      if (!comparison.length) {
        throw new BadRequestException({
          message:
            'Aucun score de cette séance ne peut être comparé à un bilan précédent de ce patient.',
          code: 'nothing_to_compare',
        });
      }
      input.comparison = comparison;
    }
    if (onSelection) input.selection = anonymizeText(body.selection!, identity);
    else {
      input.notes = renderAnswers({
        ...session,
        identity,
        ageMonths: session.patient.ageMonths,
        sex: session.patient.sex,
      });
      input.report = anonymizeText(
        this.decrypt(row.content)
          .filter((s) => s.content.trim())
          .map((s) => `## ${s.title}\n${s.content.trim()}`)
          .join('\n\n'),
        identity,
      );
    }
    const purpose = LETTER_ACTIONS.includes(body.action)
      ? ('letter' as const)
      : ('report_assist' as const);

    return {
      run: async (emit: (e: AssistEvent) => void, signal?: AbortSignal) => {
        const out = reidentifyStream(identity, (text) => emit({ text }));
        if (this.ai.providerName !== 'anthropic' || !aiAllowed || org.demo) {
          out.push(offlineAssist(input));
          out.end();
          emit({ done: true, source: 'plain' });
          return;
        }
        const { system, user } = buildAssistPrompt(input);
        const started = Date.now();
        try {
          const result = await this.ai.streamText(
            system,
            user,
            LETTER_ACTIONS.includes(body.action) ? 3000 : 4000,
            (t) => out.push(t),
            signal,
          );
          out.end();
          await this.logGeneration(
            org.organizationId,
            userId,
            session.id,
            row.id,
            { ...result, latencyMs: Date.now() - started },
            purpose,
          );
          emit({ done: true, source: 'ai' });
        } catch (err) {
          if (!(err instanceof AiError)) throw err;
          await this.logGeneration(
            org.organizationId,
            userId,
            session.id,
            row.id,
            {
              provider: 'anthropic',
              model: 'unknown',
              inputTokens: null,
              outputTokens: null,
              latencyMs: Date.now() - started,
              errorCode: err.code,
            },
            purpose,
          );
          if (err.code === 'aborted') return;
          const http = aiHttpError(err).getResponse() as {
            message: string;
            code: string;
          };
          emit({
            error:
              err.code === 'refusal'
                ? 'L’IA n’a pas pu rédiger ce texte.'
                : http.message,
            code: http.code,
          });
        }
      },
    };
  }

  async save(org: OrgContext, sessionId: string, input: SaveReportInput) {
    const session = await this.sessions.get(org, sessionId);
    const row = await this.requireRow(session);
    if (row.status !== 'draft')
      throw new ConflictException(
        'Ce compte rendu est finalisé : rouvrez-le pour le modifier.',
      );

    const current = this.decrypt(row.content);
    const updates = new Map(input.sections.map((s) => [s.key, s.content]));
    const unknown = [...updates.keys()].filter(
      (k) => !current.some((s) => s.key === k),
    );
    if (unknown.length) {
      throw new BadRequestException({
        message: 'Sections inconnues',
        issues: unknown.map((k) => ({
          path: k,
          message: 'Section absente de ce compte rendu',
        })),
      });
    }
    const sections = current.map((s) =>
      updates.has(s.key)
        ? {
            ...s,
            content: updates.get(s.key)!,
            doc: textToDoc(updates.get(s.key)!),
          }
        : s,
    );
    await this.updateDraft(row.id, { content: this.encrypt(sections) });
    await this.collab.replaceSections(org.organizationId, row.id, sections, [
      ...updates.keys(),
    ]);
    const [saved] = await this.db
      .select({ updatedAt: reports.updatedAt })
      .from(reports)
      .where(eq(reports.id, row.id));
    return { savedAt: saved.updatedAt };
  }

  /** A colleague may have finalized it since it was read, above all while the AI was writing. */
  private async updateDraft(
    id: string,
    set: { content: string; version?: number },
  ) {
    const [res] = await this.db
      .update(reports)
      .set(set)
      .where(and(eq(reports.id, id), eq(reports.status, 'draft')));
    if (!res.affectedRows)
      throw new ConflictException(
        'Ce compte rendu est finalisé : rouvrez-le pour le modifier.',
      );
  }

  async finalize(org: OrgContext, userId: string, sessionId: string) {
    const session = await this.sessions.get(org, sessionId);
    const row = await this.requireRow(session);
    if (row.status !== 'draft')
      throw new ConflictException('Ce compte rendu est déjà finalisé.');
    // Edits still waiting in the live document are checked too.
    await this.collab.flush(org.organizationId, row.id);
    if (session.status !== 'completed') {
      throw new ConflictException({
        message: 'Terminez la séance avant de finaliser son compte rendu.',
        code: 'session_not_completed',
      });
    }
    // Checked and finalized under one lock: the text that was checked is the text that is kept,
    // even if someone is still typing (see ReportCollabService.persist).
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ content: reports.content, status: reports.status })
        .from(reports)
        .where(eq(reports.id, row.id))
        .for('update');
      if (current?.status !== 'draft')
        throw new ConflictException('Ce compte rendu est déjà finalisé.');
      const issues = this.decrypt(current.content).flatMap((s) => {
        if (!s.content.trim())
          return [{ path: s.key, message: 'Section vide' }];
        if (TODO_MARKERS.some((m) => s.content.includes(m)))
          return [{ path: s.key, message: 'Passage « [ … ] » à compléter' }];
        return [];
      });
      if (issues.length) {
        throw new BadRequestException({
          message: 'Relisez les sections signalées avant de finaliser.',
          issues,
        });
      }
      await tx
        .update(reports)
        .set({
          status: 'finalized',
          finalizedAt: new Date(),
          finalizedById: userId,
        })
        .where(eq(reports.id, row.id));
    });
    this.collab.statusChanged(org.organizationId, row.id);
    return this.get(org, sessionId);
  }

  async reopen(org: OrgContext, sessionId: string) {
    const session = await this.sessions.get(org, sessionId);
    const row = await this.requireRow(session);
    await this.db.transaction(async (tx) => {
      const [res] = await tx
        .update(reports)
        .set({ status: 'draft', finalizedAt: null, finalizedById: null })
        .where(and(eq(reports.id, row.id), ne(reports.status, 'draft')));
      if (!res.affectedRows)
        throw new ConflictException('Ce compte rendu n’est pas finalisé.');
      // The family gets a new link to the corrected version, never this text changing under it.
      await tx
        .update(shareLinks)
        .set({ revokedAt: new Date() })
        .where(
          and(eq(shareLinks.reportId, row.id), isNull(shareLinks.revokedAt)),
        );
    });
    this.collab.statusChanged(org.organizationId, row.id);
    return this.get(org, sessionId);
  }

  async messages(org: OrgContext, sessionId: string) {
    const row = await this.requireRow(await this.sessions.get(org, sessionId));
    const rows = await this.db
      .select({
        id: reportMessages.id,
        body: reportMessages.bodyEnc,
        createdAt: reportMessages.createdAt,
        userId: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
      })
      .from(reportMessages)
      .innerJoin(users, eq(users.id, reportMessages.userId))
      .where(eq(reportMessages.reportId, row.id))
      .orderBy(desc(reportMessages.createdAt), desc(reportMessages.id))
      .limit(500);
    return rows
      .reverse()
      .map((m) =>
        this.presentMessage({ ...m, body: this.crypto.decrypt(m.body) }),
      );
  }

  async postMessage(org: OrgContext, sessionId: string, body: string) {
    const row = await this.requireRow(await this.sessions.get(org, sessionId));
    const id = uuidv7();
    await this.db.insert(reportMessages).values({
      id,
      reportId: row.id,
      userId: org.userId,
      bodyEnc: this.crypto.encrypt(body),
    });
    const [m] = await this.db
      .select({
        createdAt: reportMessages.createdAt,
        firstName: users.firstName,
        lastName: users.lastName,
      })
      .from(reportMessages)
      .innerJoin(users, eq(users.id, reportMessages.userId))
      .where(eq(reportMessages.id, id));
    const message = this.presentMessage({
      id,
      body,
      createdAt: m!.createdAt,
      userId: org.userId,
      firstName: m!.firstName,
      lastName: m!.lastName,
    });
    this.collab.broadcast(org.organizationId, row.id, {
      type: 'chat',
      message,
    });
    return message;
  }

  private presentMessage(m: {
    id: string;
    body: string;
    createdAt: Date;
    userId: string;
    firstName: string;
    lastName: string;
  }) {
    return {
      id: m.id,
      body: m.body,
      createdAt: m.createdAt,
      author: { id: m.userId, firstName: m.firstName, lastName: m.lastName },
    };
  }

  private async identity(org: OrgContext, session: Session): Promise<Identity> {
    const patient = await this.patients.get(org, session.patient.id);
    return {
      firstName: patient.firstName,
      lastName: patient.lastName,
      relatives: patient.guardians.map((g) => g.fullName),
    };
  }

  private async findRow(session: Session) {
    const [row] = await this.db
      .select()
      .from(reports)
      .where(
        and(
          eq(reports.sessionId, session.id),
          eq(reports.language, session.reportLanguage),
        ),
      );
    return row ?? null;
  }

  private async requireRow(session: Session) {
    const row = await this.findRow(session);
    if (!row)
      throw new NotFoundException({
        message: 'No report for this session yet',
        code: 'report_not_found',
      });
    return row;
  }

  private async present(row: typeof reports.$inferSelect, session: Session) {
    const [lastGeneration] = await this.db
      .select({
        provider: aiGenerations.provider,
        model: aiGenerations.model,
        createdAt: aiGenerations.createdAt,
      })
      .from(aiGenerations)
      .where(
        and(
          eq(aiGenerations.reportId, row.id),
          eq(aiGenerations.status, 'success'),
        ),
      )
      .orderBy(desc(aiGenerations.createdAt))
      .limit(1);
    const [finalizedBy] = row.finalizedById
      ? await this.db
          .select({
            firstName: users.firstName,
            lastName: users.lastName,
            professionalTitle: users.professionalTitle,
          })
          .from(users)
          .where(eq(users.id, row.finalizedById))
      : [];
    return {
      id: row.id,
      sessionId: session.id,
      language: row.language,
      status: row.status,
      version: row.version,
      sections: this.decrypt(row.content).map((s) => ({
        ...s,
        doc: s.doc ?? textToDoc(s.content),
      })),
      finalizedAt: row.finalizedAt,
      finalizedBy: finalizedBy ?? null,
      lastGeneration: lastGeneration ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private logGeneration(
    organizationId: string,
    userId: string,
    sessionId: string,
    reportId: string | null,
    g: {
      provider: string;
      model: string;
      inputTokens: number | null;
      outputTokens: number | null;
      latencyMs: number;
      errorCode?: string;
    },
    purpose:
      | 'report_draft'
      | 'section_rewrite'
      | 'report_assist'
      | 'letter' = 'report_draft',
  ) {
    return this.db.insert(aiGenerations).values({
      organizationId,
      userId,
      sessionId,
      reportId,
      purpose,
      provider: g.provider,
      model: g.model,
      inputTokens: g.inputTokens,
      outputTokens: g.outputTokens,
      latencyMs: g.latencyMs,
      anonymized: true,
      status: g.errorCode ? 'error' : 'success',
      errorCode: g.errorCode ?? null,
    });
  }

  private encrypt(sections: ReportSection[]): string {
    return this.crypto.encrypt(JSON.stringify({ sections }));
  }

  private decrypt(content: string): ReportSection[] {
    return (
      JSON.parse(this.crypto.decrypt(content)) as { sections: ReportSection[] }
    ).sections;
  }
}

/**
 * Puts identifiers back into streamed text. A placeholder like "[PRÉNOM]" can be split across
 * pieces, so text from an unclosed "[" is held until it closes (or grows too long to be one).
 */
export function reidentifyStream(
  identity: Identity,
  emit: (text: string) => void,
) {
  let pending = '';
  const flush = (all: boolean) => {
    let cut = pending.length;
    if (!all) {
      const open = pending.lastIndexOf('[');
      if (
        open !== -1 &&
        !pending.includes(']', open) &&
        pending.length - open < 24
      )
        cut = open;
    }
    if (cut > 0) {
      emit(reidentify(pending.slice(0, cut), identity));
      pending = pending.slice(cut);
    }
  };
  return {
    push(text: string) {
      pending += text;
      flush(false);
    },
    end() {
      flush(true);
    },
  };
}
