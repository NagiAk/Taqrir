import type { Lang } from '../db/schema.js';
import { PLACEHOLDER } from './anonymize.js';
import { LANGUAGE_NAMES } from './report-prompt.js';

/**
 * The report assistant: one-shot writing help inside the report editor. Each action has a
 * stable system prompt (cached) and a user turn with the anonymized material.
 */

export const ASSIST_ACTIONS = [
  'family',
  'polish',
  'conclusion',
  'recommendations',
  'progress',
  'school_letter',
  'insurer_report',
] as const;
export type AssistAction = (typeof ASSIST_ACTIONS)[number];

export const SELECTION_ACTIONS: readonly AssistAction[] = ['family', 'polish'];
export const LETTER_ACTIONS: readonly AssistAction[] = [
  'school_letter',
  'insurer_report',
];

const PROFESSION_NAMES = {
  speech_therapy: 'speech and language therapist',
  psychology: 'psychologist',
} as const;

const WRITING: Partial<Record<Lang, string>> = {
  ary: 'Moroccan Arabic (Darija), written in Arabic script',
  zgh: 'Standard Moroccan Amazigh, written in Tifinagh',
};

export type AssistInput = {
  action: AssistAction;
  profession: keyof typeof PROFESSION_NAMES;
  reportLanguage: Lang;
  /** Anonymized. The selected passage (selection actions). */
  selection?: string;
  /** Anonymized. The session notes, section by section (other actions). */
  notes?: string;
  /** Anonymized. The report as written so far (other actions). */
  report?: string;
  comparison?: string[];
  age: number | null;
  sex: 'male' | 'female' | null;
};

const COMMON = `Identifiers were removed from what you receive. Refer to the patient as ${PLACEHOLDER.firstName}, exactly like that; the app puts the first name back. Never guess names; refer to relatives by their role. Plain text only: no markdown, no headings, no bullet characters; separate paragraphs with a blank line.`;

const TASKS: Record<AssistAction, { role: string; rules: string }> = {
  family: {
    role: 'You rewrite a passage of a clinical report so that the patient’s family can read it.',
    rules: `- Same facts, same conclusions, nothing added and nothing left out that matters to the family.
- Plain, warm, everyday language; short sentences. Replace technical terms with what they mean, or explain them in a few words.
- Scores and standard deviations: say what they mean ("below what is expected for his age") rather than repeating the figures, unless a figure is needed.
- Write in the language of the passage.`,
  },
  polish: {
    role: 'You improve the wording of a passage of a clinical report written by the practitioner.',
    rules: `- Keep every fact, figure, nuance and conclusion exactly; never add information.
- Fix spelling, grammar and punctuation; make sentences clear, professional and fluent; remove repetitions.
- Keep the practitioner’s technical vocabulary and the length roughly the same.
- Write in the language of the passage.`,
  },
  conclusion: {
    role: 'You draft the conclusion of a clinical assessment report from the practitioner’s notes and the report written so far.',
    rules: `- Synthesise the main results: strengths, difficulties, and how they affect daily life or school, in one to three paragraphs.
- Use only what the notes and report contain. Never invent results, and never state a diagnosis or hypothesis the practitioner did not write; if they wrote one, phrase it as they did.
- If the material is too thin for a conclusion, write one sentence in square brackets saying what is missing, e.g. "[À compléter : …]", in the report language.`,
  },
  recommendations: {
    role: 'You suggest recommendations at the end of a clinical assessment report, for the practitioner to review.',
    rules: `- One recommendation per line, each a full sentence, at most eight: therapy (goals, frequency if the notes give it), advice for the family, adjustments at school, and referrals to other professionals only where the notes point to a need.
- Base every line on the notes or the report; nothing generic that the material doesn’t support.
- No numbering and no bullet characters: the app makes the list.`,
  },
  progress: {
    role: 'You write the paragraph of a re-assessment report that compares the results with the previous assessment.',
    rules: `- Use the comparison lines given: each measure with the score, SD and zone before and now. Group the measures that improved, those stable and those that declined; name the measures and the change in zone, with the figures where they help.
- Stay factual: "progress", "stable" and "decline" are as given (half an SD or more counts as a change). Do not explain the causes unless the notes or report state them.
- One or two paragraphs.`,
  },
  school_letter: {
    role: 'You write a short letter from the practitioner to the patient’s school (teacher, headmaster), sent with the family’s agreement.',
    rules: `- Professional secrecy: share only what the school needs to help in class: the difficulties as they show at school, the patient’s strengths, and concrete classroom adjustments. No medical history, family details or diagnosis labels beyond what the report’s conclusion states.
- Structure: greeting ("Madame, Monsieur," in French), why you are writing, what the assessment found in plain words, three to six practical adjustments, an offer to stay in touch, a polite closing formula. No signature, date or address: the app adds them.
- About one page at most.`,
  },
  insurer_report: {
    role: 'You write the report a Moroccan health insurer (AMO / CNSS, CNOPS or a private mutual insurer) receives to cover a course of therapy.',
    rules: `- Factual and concise, for a medical adviser: reason for referral, assessment carried out (tests used), main results, the difficulties that justify therapy, the therapy proposed (goals, frequency, expected duration).
- Use only the notes and report. Where the insurer would need something the material lacks (frequency, number of sessions, prescribing doctor), write it in square brackets as "[À compléter : …]" in the report language.
- No greeting formula; no signature, date or address: the app adds them.`,
  },
};

export function buildAssistPrompt(input: AssistInput) {
  const task = TASKS[input.action];
  const system = `You help ${PROFESSION_NAMES[input.profession]}s working in Morocco with their clinical writing. ${task.role}

Rules:
${task.rules}
- ${COMMON}
- Answer with the text only, with no introduction or comment.`;

  const language =
    WRITING[input.reportLanguage] ?? LANGUAGE_NAMES[input.reportLanguage];
  const sex =
    input.sex === 'male'
      ? 'male'
      : input.sex === 'female'
        ? 'female'
        : 'not specified';
  const patient = `Patient: ${input.age !== null ? `${input.age} years old` : 'age not given'}, sex ${sex}.`;
  const user =
    input.selection !== undefined
      ? `${patient}\n\nPassage:\n\n${input.selection}`
      : `Write in ${language}.\n\n${patient}\n\n${input.comparison ? `Comparison with the previous assessment:\n\n${input.comparison.join('\n')}\n\n` : ''}Practitioner's notes:\n\n${input.notes || '(none)'}\n\nReport written so far:\n\n${input.report || '(empty)'}`;
  return { system, user };
}

/** Without AI: a clearly marked placeholder, so the flow still works and the report can't be finalized with it. */
export function offlineAssist(input: AssistInput): string {
  const p = PLACEHOLDER.firstName;
  const received =
    input.sex === 'male'
      ? 'reçu'
      : input.sex === 'female'
        ? 'reçue'
        : 'reçu(e)';
  switch (input.action) {
    case 'family':
    case 'polish':
      return `[Brouillon sans IA — à reformuler] ${input.selection ?? ''}`;
    case 'conclusion':
      return '[À compléter : conclusion du bilan. L’IA n’est pas configurée sur ce serveur.]';
    case 'recommendations':
      return '[À compléter : axes de prise en charge.]\n[À compléter : conseils à la famille.]\n[À compléter : aménagements scolaires.]';
    case 'progress':
      return `Par rapport au bilan précédent :\n\n${(input.comparison ?? []).join('\n')}`;
    case 'school_letter':
      return `Madame, Monsieur,\n\nAvec l’accord de sa famille, je vous écris au sujet de ${p}, que j’ai ${received} en bilan.\n\n[À compléter : ce que le bilan a montré, en mots simples.]\n\n[À compléter : aménagements proposés en classe.]\n\nJe reste à votre disposition pour en parler.\n\nVeuillez agréer, Madame, Monsieur, l’expression de mes salutations distinguées.`;
    case 'insurer_report':
      return `Motif : [À compléter]\n\nBilan réalisé : [À compléter : épreuves utilisées et principaux résultats.]\n\nPrise en charge proposée pour ${p} : [À compléter : objectifs, fréquence, nombre de séances.]`;
  }
}
