import { z } from 'zod';
import type {
  Profession,
  TemplateDefinition,
  TemplateField,
} from '../db/schema.js';
import { templateDefinitionSchema } from './template-definition.js';

export const generateTemplateSchema = z
  .object({
    profession: z.enum(['speech_therapy', 'psychology']),
    description: z.string().trim().min(10).max(4000),
    example: z.string().trim().max(30_000).optional(),
  })
  .strict();
export type GenerateTemplateInput = z.infer<typeof generateTemplateSchema>;

const FIELD_TYPES = [
  'short_text',
  'long_text',
  'boolean',
  'single_choice',
  'multi_choice',
  'number',
  'score',
  'date',
] as const;

/** What the model answers (every property required: structured outputs). */
export const builderOutputSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          in_report: { type: 'boolean' },
          fields: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                type: { type: 'string', enum: [...FIELD_TYPES] },
                help: { type: 'string' },
                required: { type: 'boolean' },
                options: { type: 'array', items: { type: 'string' } },
                option_sentences: { type: 'array', items: { type: 'string' } },
                sentence: { type: 'string' },
                sentence_no: { type: 'string' },
                max: { type: 'number' },
              },
              required: [
                'label',
                'type',
                'help',
                'required',
                'options',
                'option_sentences',
                'sentence',
                'sentence_no',
                'max',
              ],
              additionalProperties: false,
            },
          },
        },
        required: ['title', 'in_report', 'fields'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'description', 'sections'],
  additionalProperties: false,
} as const;

const builderOutput = z.object({
  title: z.string(),
  description: z.string(),
  sections: z.array(
    z.object({
      title: z.string(),
      in_report: z.boolean(),
      fields: z.array(
        z.object({
          label: z.string(),
          type: z.enum(FIELD_TYPES),
          help: z.string(),
          required: z.boolean(),
          options: z.array(z.string()),
          option_sentences: z.array(z.string()),
          sentence: z.string(),
          sentence_no: z.string(),
          max: z.number(),
        }),
      ),
    }),
  ),
});
export type BuilderOutput = z.infer<typeof builderOutput>;
export const parseBuilderOutput = (json: unknown) => builderOutput.parse(json);

const PROFESSION_NAMES: Record<Profession, string> = {
  speech_therapy: 'speech and language therapists',
  psychology: 'psychologists',
};

export function buildBuilderPrompt(input: GenerateTemplateInput) {
  const system = `You design assessment templates for ${PROFESSION_NAMES[input.profession]} working in Morocco, in the app Taqrir. A template is the questionnaire the practitioner fills in during an assessment session; the report is then written from the answers.

A template has sections (rubriques), each with fields (questions). Field types: short_text, long_text, boolean (yes/no), single_choice, multi_choice, number, score (a test score with a maximum), date.

Rules:
- Write every label, help text, option and sentence in French (the app's reference language).
- Follow the practitioner's description: their sections, areas assessed and tests. Add the usual sections of such an assessment only where the description leaves a gap (anamnesis, clinical observation, conclusion, recommendations). Typically 4 to 8 sections and 5 to 15 fields each.
- For each area assessed, prefer the pattern "<Area> — épreuve utilisée" (short_text), "<Area> — résultat" (short_text, or score with its maximum when the description gives one), "<Area> — interprétation" (single_choice: Dans la norme / Fragile / Déficitaire / Non évalué), "<Area> — observations qualitatives" (long_text). Keep the "Area — detail" form: the app groups such fields into one paragraph.
- Choices: 2 to 10 short options. Use multi_choice when several can apply. Morocco: languages spoken at home are often Darija, French, Arabic, Amazigh.
- help: one short hint where useful, else "". required: true only for the reason for consultation and the conclusion. max: the score maximum for score fields, else 0.
- Report wording: for the fields whose answer reads well as a sentence (choices, yes/no, tests used, scores), write "sentence" (and for each option, "option_sentences" in the same order as "options"; for yes/no, "sentence" when yes and "sentence_no" when no), else "". Placeholders: {prénom} (the patient's first name), {réponse} (the answer), {il|elle} and similar masculine|feminine pairs such as {évalué|évaluée}. Long free-text fields: "" or "{réponse}".
- in_report: true for the sections that become parts of the report; false for purely administrative ones.
- Never put test norms, scores or patient details in the template. If an example report is given, learn its structure and vocabulary only: nothing specific to that patient goes into the template.
- title: a short template title; description: one sentence.`;

  const user = `What the practitioner wants:\n\n${input.description}${input.example ? `\n\nAn earlier report of theirs, for its structure (identifiers removed):\n\n${input.example}` : ''}`;
  return { system, user };
}

function slug(text: string, fallback: string): string {
  const s = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48)
    .replace(/_+$/, '');
  return s || fallback;
}

function claim(base: string, used: Set<string>, letterFirst: boolean): string {
  const start = letterFirst && !/^[a-z]/.test(base) ? `k_${base}` : base;
  let key = start;
  for (let n = 2; used.has(key); n++) key = `${start}_${n}`;
  used.add(key);
  return key;
}

const fr = (text: string) => ({ fr: text.trim().slice(0, 500) });
const words = (text: string) => text.trim().slice(0, 1000);

export function toDefinition(out: BuilderOutput): {
  title: string;
  description: string;
  definition: TemplateDefinition;
} {
  const sectionKeys = new Set<string>();
  const fieldKeys = new Set<string>();
  const sections = out.sections
    .filter((s) => s.title.trim() && s.fields.some((f) => f.label.trim()))
    .slice(0, 30)
    .map((s) => {
      const fields = s.fields
        .filter((f) => f.label.trim())
        .slice(0, 60)
        .map((f): TemplateField => {
          let type: TemplateField['type'] = f.type;
          const options = [
            ...new Set(f.options.map((o) => o.trim()).filter(Boolean)),
          ].slice(0, 40);
          if (
            (type === 'single_choice' || type === 'multi_choice') &&
            options.length < 2
          )
            type = 'short_text';
          if (type === 'score' && !(f.max > 0)) type = 'number';
          const field: TemplateField = {
            key: claim(slug(f.label, 'champ'), fieldKeys, true),
            type,
            label: fr(f.label),
          };
          if (f.help.trim()) field.help = fr(f.help);
          if (f.required) field.required = true;
          if (type === 'single_choice' || type === 'multi_choice') {
            const optionKeys = new Set<string>();
            field.options = options.map((label) => {
              const original = f.options.findIndex((o) => o.trim() === label);
              const sentence = f.option_sentences[original]?.trim();
              return {
                key: claim(slug(label, 'option'), optionKeys, false),
                label: fr(label),
                ...(sentence ? { sentence: { fr: words(sentence) } } : {}),
              };
            });
          }
          if (type === 'score') {
            field.min = 0;
            field.max = f.max;
          }
          if (f.sentence.trim()) field.sentence = { fr: words(f.sentence) };
          if (type === 'boolean' && f.sentence_no.trim())
            field.sentenceNo = { fr: words(f.sentence_no) };
          return field;
        });
      return {
        key: claim(slug(s.title, 'rubrique'), sectionKeys, true),
        title: fr(s.title),
        fields,
        inReport: s.in_report,
      };
    });
  if (!sections.some((s) => s.inReport))
    sections.forEach((s) => (s.inReport = true));
  const definition: TemplateDefinition = {
    sections: sections.map(({ key, title, fields }) => ({
      key,
      title,
      fields,
    })),
    report: { sections: sections.filter((s) => s.inReport).map((s) => s.key) },
  };
  const valid = templateDefinitionSchema.safeParse(definition);
  if (!valid.success || !definition.sections.length)
    throw new Error('invalid template');
  return {
    title: out.title.trim().slice(0, 200) || 'Nouveau modèle',
    description: out.description.trim().slice(0, 2000),
    definition,
  };
}

export function offlineTemplate(input: GenerateTemplateInput): BuilderOutput {
  // "Bilan dyslexie : anamnèse, lecture…": the words before the colon name the assessment, not a section.
  const items = input.description
    .replace(/^[^\n:]{1,80}:\s*(?=\S)/, '')
    .split(/\n|[,;]|\s—\s/)
    .map((s) => s.replace(/^[-•*\d.)\s]+/, '').trim())
    .filter((s) => s.length >= 3)
    .slice(0, 12);
  const titles =
    items.length >= 2
      ? items
      : ['Anamnèse', 'Observation clinique', 'Évaluation', 'Conclusion'];
  return {
    title:
      input.profession === 'psychology'
        ? 'Nouveau bilan psychologique'
        : 'Nouveau bilan orthophonique',
    description:
      'Modèle créé sans IA à partir de votre description, à compléter.',
    sections: titles.map((title) => ({
      title: title.charAt(0).toUpperCase() + title.slice(1, 120),
      in_report: true,
      fields: [
        {
          label: 'Observations',
          type: 'long_text',
          help: '',
          required: false,
          options: [],
          option_sentences: [],
          sentence: '{réponse}',
          sentence_no: '',
          max: 0,
        },
      ],
    })),
  };
}
