import type { Lang, TemplateDefinition, TemplateField } from '../db/schema.js';
import type { AnswerValue } from '../sessions/answer-validation.js';
import { applyNorms, describeNorm, formatAge } from '../templates/norms.js';
import { anonymizeText, PLACEHOLDER, type Identity } from './anonymize.js';
import { answerSentence } from './sentences.js';

const t = (text: Partial<Record<Lang, string>> | undefined, lang: Lang) =>
  text ? (text[lang] ?? text.fr ?? Object.values(text)[0] ?? '') : '';

const WRITING: Partial<Record<Lang, string>> = {
  ary: 'Moroccan Arabic (Darija), written in Arabic script',
  zgh: 'Standard Moroccan Amazigh, written in Tifinagh',
};

export const LANGUAGE_NAMES: Record<Lang, string> = {
  fr: 'French',
  ar: 'Modern Standard Arabic',
  ary: 'Moroccan Arabic (Darija)',
  zgh: 'Standard Moroccan Amazigh',
  en: 'English',
};

const PROFESSION_NAMES = {
  speech_therapy: 'speech and language therapist',
  psychology: 'psychologist',
} as const;
const KIND_NAMES = {
  initial_assessment: 'initial assessment',
  follow_up: 'follow-up session',
  reassessment: 'reassessment',
} as const;

export type ReportPromptInput = {
  definition: TemplateDefinition;
  answers: Record<string, AnswerValue>;
  identity: Identity;
  profession: keyof typeof PROFESSION_NAMES;
  kind: keyof typeof KIND_NAMES;
  age: number | null;
  ageMonths?: number | null;
  sex: 'male' | 'female' | null;
  spokenLanguages: Lang[];
  reportLanguage: Lang;
  /** Speech-to-text of the session recordings, if any (not yet anonymized). */
  transcript?: string;
};

export type ReportSectionSpec = { key: string; title: string };

export function reportSections(
  definition: TemplateDefinition,
  lang: Lang,
): ReportSectionSpec[] {
  return definition.report.sections.map((key) => {
    const section = definition.sections.find((s) => s.key === key)!;
    return { key, title: t(section.title, lang) };
  });
}

/**
 * One answer as readable text (template labels are in French, the reference language). A score
 * with norms says where it sits for the patient's age: "18 / 30 (−1,50 ET ; percentile 7 ; zone de fragilité)".
 */
export function formatAnswer(
  field: TemplateField,
  value: AnswerValue,
  ageMonths?: number | null,
): string {
  if (
    (field.type === 'number' || field.type === 'score') &&
    typeof value === 'number'
  ) {
    const base =
      field.type === 'score' && field.max !== undefined
        ? `${value} / ${field.max}`
        : String(value);
    const norm = applyNorms(field.norms, value, ageMonths);
    return norm ? `${base} (${describeNorm(norm)})` : base;
  }
  const option = (k: string) =>
    t(field.options?.find((o) => o.key === k)?.label, 'fr') || k;
  switch (field.type) {
    case 'boolean':
      return value ? 'Oui' : 'Non';
    case 'single_choice':
      return option(value as string);
    case 'multi_choice':
      return (value as string[]).map(option).join(', ');
    case 'date': {
      const [y, m, d] = String(value).split('-');
      return `${d}/${m}/${y}`;
    }
    default:
      return String(value);
  }
}

type NotesInput = Pick<
  ReportPromptInput,
  'definition' | 'answers' | 'identity' | 'ageMonths' | 'sex' | 'reportLanguage'
>;

const answered = (v: AnswerValue | undefined | null) =>
  v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length);

function noteLine(input: NotesInput, field: TemplateField): string {
  const value = input.answers[field.key];
  const answer = anonymizeText(
    formatAnswer(field, value, input.ageMonths),
    input.identity,
  );
  const wording = answerSentence(
    field,
    value,
    choiceCase(
      field,
      anonymizeText(formatAnswer(field, value), input.identity),
    ),
    {
      sex: input.sex,
      ageMonths: input.ageMonths,
      lang: input.reportLanguage,
    },
  );
  return `- ${t(field.label, 'fr')} : ${answer}${wording ? `\n  (practitioner's wording: "${wording}")` : ''}`;
}

const choiceCase = (field: TemplateField, answer: string) =>
  field.type === 'single_choice' ||
  field.type === 'multi_choice' ||
  field.type === 'boolean'
    ? answer.toLowerCase()
    : answer;

export function renderAnswers(input: NotesInput): string {
  const blocks: string[] = [];
  for (const section of input.definition.sections) {
    const lines = section.fields
      .filter((f) => answered(input.answers[f.key]))
      .map((f) => noteLine(input, f));
    blocks.push(
      `## ${t(section.title, 'fr')} [${section.key}]\n${lines.length ? lines.join('\n') : '(aucune réponse)'}`,
    );
  }
  return blocks.join('\n\n');
}

/** Characters of transcript sent to the model at most (very long sessions are cut, keeping the start). */
const TRANSCRIPT_MAX_CHARS = 60_000;

export function renderTranscript(
  input: Pick<ReportPromptInput, 'transcript' | 'identity'>,
): string {
  const text = input.transcript?.trim();
  if (!text) return '';
  const anonymized = anonymizeText(text, input.identity);
  const cut =
    anonymized.length > TRANSCRIPT_MAX_CHARS
      ? `${anonymized.slice(0, TRANSCRIPT_MAX_CHARS)}\n[… transcription tronquée]`
      : anonymized;
  return `\n\nSession transcript (automatic speech-to-text):\n\n${cut}`;
}

function patientAge(
  input: Pick<ReportPromptInput, 'age' | 'ageMonths'>,
): string {
  if (input.ageMonths != null)
    return `${Math.floor(input.ageMonths / 12)} years ${input.ageMonths % 12} months old (${formatAge(input.ageMonths)})`;
  return input.age !== null ? `${input.age} years old` : 'age not given';
}

const NOTES_RULES = `- Some answers come with the practitioner's own wording for the report. Use it: keep its meaning and its terms, adapting only what is needed to join sentences and to write in the report language.
- Scores may come with their position against the test norms, computed by the app (standard deviations "ET", percentile, zone). Report those figures as given; never compute or estimate others.`;

export function buildReportPrompt(input: ReportPromptInput) {
  const sections = reportSections(input.definition, input.reportLanguage);
  const sex =
    input.sex === 'male'
      ? 'male'
      : input.sex === 'female'
        ? 'female'
        : 'not specified';

  // Stable across requests (cacheable); everything about this patient goes in the user turn.
  const system = `You draft clinical assessment reports for ${PROFESSION_NAMES[input.profession]}s working in Morocco.

The practitioner gives you the notes they took during a session, organised by the sections of their assessment template. You turn them into the written report they will review, correct and sign. The report is addressed to the family and to other professionals (doctors, school).

Rules:
- Use only the information in the notes. Never invent observations, test names, scores, percentiles, history or diagnoses. If a report section has too little information, write one short sentence in square brackets saying what the practitioner should add, e.g. "[À compléter : résultats de l'évaluation de la compréhension.]", written in the report language.
- Stay with the practitioner's conclusions: you may phrase a hypothesis they wrote, never add your own.
- Professional, factual, kind; third person; no jargon without a short explanation. Moroccan families often speak several languages at home (Darija, French, Amazigh, Arabic): describe multilingualism as a fact of the child's environment, never as a cause of difficulty unless the notes say so.
- Identifiers were removed from the notes. Refer to the patient as ${PLACEHOLDER.firstName}, exactly like that; the app puts the first name back. Never try to guess real names; refer to relatives by their role (la mère, le père).
- Plain paragraphs only: no headings, no markdown, no bullet lists unless the notes are a list of items. The app adds each section's title.
- Each section from a few sentences to a few short paragraphs, depending on how much the notes contain.
- A transcript of the session audio may follow the notes. It is automatic speech-to-text: it can contain recognition errors and mixes languages (often Darija and French). Use it to add concrete details and the child's or family's own words, but where it disagrees with the practitioner's notes, the notes win. Never quote long passages; translate what you use into the report language.
${NOTES_RULES}`;

  const user = `Write the report in ${WRITING[input.reportLanguage] ?? LANGUAGE_NAMES[input.reportLanguage]}.

Session: ${KIND_NAMES[input.kind]}. Patient: ${patientAge(input)}, sex ${sex}. Languages spoken during the session: ${input.spokenLanguages.map((l) => LANGUAGE_NAMES[l]).join(', ')}.

Report sections to write, by key (each built mainly from the template section with the same key, using the rest of the notes where relevant):
${sections.map((s) => `- ${s.key}: ${s.title}`).join('\n')}

Practitioner's notes:

${renderAnswers(input)}${renderTranscript(input)}`;

  return { system, user, sections };
}

export function reportOutputSchema(sectionKeys: string[]) {
  return {
    type: 'object',
    properties: {
      sections: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            key: { type: 'string', enum: sectionKeys },
            content: { type: 'string' },
          },
          required: ['key', 'content'],
          additionalProperties: false,
        },
      },
    },
    required: ['sections'],
    additionalProperties: false,
  } as const;
}

function stepNotes(input: NotesInput, stepKey: string): string[] {
  const step = input.definition.sections.find((s) => s.key === stepKey);
  if (!step) return [];
  return step.fields
    .filter((f) => answered(input.answers[f.key]))
    .map((f) => noteLine(input, f));
}

export function buildStepPrompt(
  input: ReportPromptInput & { stepKey: string },
) {
  const step = input.definition.sections.find((s) => s.key === input.stepKey)!;
  const sex =
    input.sex === 'male'
      ? 'male'
      : input.sex === 'female'
        ? 'female'
        : 'not specified';
  const system = `You help ${PROFESSION_NAMES[input.profession]}s working in Morocco write their clinical reports.

The practitioner answered one questionnaire of their assessment template. You turn those answers into the passage of the report that covers them: flowing, well-written professional prose that they will review and sign.

Rules:
- Write real sentences that connect the answers (test used, results, interpretation, qualitative observations) into a readable account. Never copy the "question : answer" form, and never list the questions.
- Use only the information in the answers. Never invent observations, test names, scores, percentiles, history or diagnoses; leave out what was not answered, without mentioning it.
- Stay with the practitioner's interpretations; never add your own conclusions.
- Professional, factual, kind; third person. Describe multilingualism as a fact of the child's environment, never as a cause of difficulty unless the answers say so.
- Identifiers were removed. Refer to the patient as ${PLACEHOLDER.firstName}, exactly like that; the app puts the first name back. Refer to relatives by their role.
- Plain text only: no headings, no markdown, no bullet points. One paragraph per topic of the questionnaire (for example one per area assessed), usually one to four paragraphs.
${NOTES_RULES}`;
  const user = `Write in ${WRITING[input.reportLanguage] ?? LANGUAGE_NAMES[input.reportLanguage]}.

Session: ${KIND_NAMES[input.kind]}. Patient: ${patientAge(input)}, sex ${sex}.

Questionnaire: ${t(step.title, 'fr')}

Answers:
${stepNotes(input, input.stepKey).join('\n')}`;
  return { system, user };
}

export const stepOutputSchema = {
  type: 'object',
  properties: { paragraphs: { type: 'array', items: { type: 'string' } } },
  required: ['paragraphs'],
  additionalProperties: false,
} as const;

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

function phrase(
  detail: string,
  value: string,
  sex: 'male' | 'female' | null,
): { clause?: string; sentence?: string } {
  const d = detail.toLowerCase();
  const evaluated =
    sex === 'male' ? 'évalué' : sex === 'female' ? 'évaluée' : 'évalué(e)';
  if (d.startsWith('épreuve')) return { clause: `${evaluated} avec ${value}` };
  if (d.startsWith('résultat') || d.startsWith('score'))
    return { clause: `résultat : ${value}` };
  if (d.startsWith('interprétation'))
    return {
      clause:
        value === 'non évalué'
          ? `non ${evaluated}`
          : `performance jugée ${value}`,
    };
  if (d.startsWith('observation')) return { sentence: `${cap(value)}.` };
  return { clause: `${d} : ${value}` };
}

export function offlineStepText(input: NotesInput, stepKey: string): string[] {
  const step = input.definition.sections.find((s) => s.key === stepKey);
  if (!step) return [];
  const ctx = {
    sex: input.sex,
    ageMonths: input.ageMonths,
    lang: input.reportLanguage,
  };
  const topics = new Map<
    string,
    { clauses: string[]; sentences: string[]; own: boolean }
  >();
  for (const f of step.fields) {
    const v = input.answers[f.key];
    if (!answered(v)) continue;
    const label = t(f.label, 'fr');
    const [topic, detail] = label.includes(' — ')
      ? (label.split(' — ', 2) as [string, string])
      : [label, ''];
    const written = (ageMonths?: number | null) =>
      choiceCase(
        f,
        anonymizeText(formatAnswer(f, v, ageMonths), input.identity)
          .trim()
          .replace(/[.\s]+$/, ''),
      );
    const value = written(input.ageMonths);
    const entry = topics.get(topic) ?? {
      clauses: [],
      sentences: [],
      own: false,
    };
    const own = answerSentence(f, v, written(), ctx);
    if (own) {
      if (!entry.clauses.length && !entry.sentences.length) entry.own = true;
      entry.sentences.push(own);
    } else {
      const ph = detail
        ? phrase(detail, value, input.sex)
        : { sentence: `${cap(value)}.` };
      if (ph.clause) entry.clauses.push(ph.clause);
      if (ph.sentence) entry.sentences.push(ph.sentence);
    }
    topics.set(topic, entry);
  }
  return [...topics].map(([topic, { clauses, sentences, own }]) => {
    if (clauses.length)
      return [`${topic} : ${clauses.join(', ')}.`, ...sentences].join(' ');
    if (own) return sentences.join(' ');
    const [first, ...rest] = sentences;
    return [`${topic} : ${first}`, ...rest].join(' ');
  });
}
