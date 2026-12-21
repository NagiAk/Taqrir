import { z } from 'zod';
import { LANGS, type TemplateDefinition } from '../db/schema.js';

const key = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^[a-z][a-z0-9_]*$/,
    'Keys use lowercase letters, digits and _ and start with a letter',
  );

const localized = z
  .partialRecord(z.enum(LANGS), z.string().trim().min(1).max(500))
  .refine(
    (v) => Object.keys(v).length > 0,
    'At least one language is required',
  );

const optionKey = z
  .string()
  .min(1)
  .max(64)
  .regex(
    /^[a-z0-9][a-z0-9_]*$/,
    'Option keys use lowercase letters, digits and _',
  );

const sentence = z
  .partialRecord(z.enum(LANGS), z.string().trim().min(1).max(1000))
  .refine(
    (v) => Object.keys(v).length > 0,
    'At least one language is required',
  );

const option = z.object({
  key: optionKey,
  label: localized,
  sentence: sentence.optional(),
});

const months = z.number().int().min(0).max(1200);
const band = z
  .object({
    fromMonths: months,
    toMonths: months,
    mean: z.number().finite(),
    sd: z.number().finite().positive(),
  })
  .refine((b) => b.fromMonths <= b.toMonths, {
    message: 'Age band ends before it starts',
    path: ['toMonths'],
  });

const norms = z
  .object({
    source: z.string().trim().max(200).optional(),
    higherIsBetter: z.boolean(),
    fragileBelow: z.number().min(-5).max(0).optional(),
    deficitBelow: z.number().min(-5).max(0).optional(),
    bands: z.array(band).min(1).max(60),
  })
  .superRefine((n, ctx) => {
    if ((n.deficitBelow ?? -2) > (n.fragileBelow ?? -1)) {
      ctx.addIssue({
        code: 'custom',
        path: ['deficitBelow'],
        message: 'The deficit limit must be below the fragile one',
      });
    }
    const sorted = [...n.bands].sort((a, b) => a.fromMonths - b.fromMonths);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].fromMonths <= sorted[i - 1].toMonths) {
        ctx.addIssue({
          code: 'custom',
          path: ['bands'],
          message: 'Age bands overlap',
        });
        break;
      }
    }
  });

const field = z
  .object({
    key,
    type: z.enum([
      'short_text',
      'long_text',
      'boolean',
      'single_choice',
      'multi_choice',
      'number',
      'score',
      'date',
    ]),
    label: localized,
    help: localized.optional(),
    required: z.boolean().optional(),
    options: z.array(option).min(2).max(40).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    sentence: sentence.optional(),
    sentenceNo: sentence.optional(),
    norms: norms.optional(),
  })
  .superRefine((f, ctx) => {
    if (f.sentenceNo && f.type !== 'boolean') {
      ctx.addIssue({
        code: 'custom',
        path: ['sentenceNo'],
        message: 'Only yes/no fields have a "no" sentence',
      });
    }
    if (f.norms && f.type !== 'number' && f.type !== 'score') {
      ctx.addIssue({
        code: 'custom',
        path: ['norms'],
        message: 'Only number and score fields have norms',
      });
    }
    const isChoice = f.type === 'single_choice' || f.type === 'multi_choice';
    if (isChoice && !f.options) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Choice fields need at least 2 options',
      });
    }
    if (!isChoice && f.options) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Only choice fields have options',
      });
    }
    if (
      f.options &&
      new Set(f.options.map((o) => o.key)).size !== f.options.length
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Option keys must be unique',
      });
    }
    if (f.type === 'score' && f.max === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['max'],
        message: 'Score fields need a max',
      });
    }
    if (f.min !== undefined && f.max !== undefined && f.min > f.max) {
      ctx.addIssue({
        code: 'custom',
        path: ['min'],
        message: 'min must be <= max',
      });
    }
  });

const section = z.object({
  key,
  title: localized,
  fields: z.array(field).min(1).max(60),
});

export const templateDefinitionSchema = z
  .object({
    sections: z.array(section).min(1).max(30),
    report: z.object({ sections: z.array(key) }),
  })
  .superRefine((d, ctx) => {
    const sectionKeys = d.sections.map((s) => s.key);
    if (new Set(sectionKeys).size !== sectionKeys.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['sections'],
        message: 'Section keys must be unique',
      });
    }
    // Answers are stored per field key, so field keys are unique across all sections.
    const fieldKeys = d.sections.flatMap((s) => s.fields.map((f) => f.key));
    const seen = new Set<string>();
    for (const k of fieldKeys) {
      if (seen.has(k))
        ctx.addIssue({
          code: 'custom',
          path: ['sections'],
          message: `Duplicate field key "${k}"`,
        });
      seen.add(k);
    }
    for (const k of d.report.sections) {
      if (!sectionKeys.includes(k)) {
        ctx.addIssue({
          code: 'custom',
          path: ['report', 'sections'],
          message: `Unknown section "${k}"`,
        });
      }
    }
  }) satisfies z.ZodType<TemplateDefinition>;

export function countFields(definition: TemplateDefinition): number {
  return definition.sections.reduce((n, s) => n + s.fields.length, 0);
}
