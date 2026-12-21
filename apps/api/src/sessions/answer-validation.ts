import type { TemplateDefinition, TemplateField } from '../db/schema.js';

export type AnswerValue = string | number | boolean | string[];
export type AnswerIssue = { path: string; message: string };

const MAX_LENGTH: Partial<Record<TemplateField['type'], number>> = {
  short_text: 500,
  long_text: 20_000,
};

export function fieldIndex(
  definition: TemplateDefinition,
): Map<string, TemplateField> {
  return new Map(
    definition.sections.flatMap((s) =>
      s.fields.map((f) => [f.key, f] as const),
    ),
  );
}

export function checkAnswer(
  field: TemplateField,
  value: unknown,
): string | null {
  switch (field.type) {
    case 'short_text':
    case 'long_text': {
      if (typeof value !== 'string') return 'Texte attendu';
      if (value.length > MAX_LENGTH[field.type]!)
        return `${MAX_LENGTH[field.type]} caractères maximum`;
      return null;
    }
    case 'boolean':
      return typeof value === 'boolean' ? null : 'Oui ou non attendu';
    case 'single_choice':
      return typeof value === 'string' &&
        field.options?.some((o) => o.key === value)
        ? null
        : 'Choix inconnu';
    case 'multi_choice': {
      if (!Array.isArray(value) || value.length === 0)
        return 'Liste de choix attendue';
      if (new Set(value).size !== value.length) return 'Choix en double';
      const allowed = new Set(field.options?.map((o) => o.key));
      return value.every((v) => typeof v === 'string' && allowed.has(v))
        ? null
        : 'Choix inconnu';
    }
    case 'number':
    case 'score': {
      if (typeof value !== 'number' || !Number.isFinite(value))
        return 'Nombre attendu';
      const min = field.min ?? (field.type === 'score' ? 0 : undefined);
      if (min !== undefined && value < min) return `Minimum ${min}`;
      if (field.max !== undefined && value > field.max)
        return `Maximum ${field.max}`;
      return null;
    }
    case 'date':
      return typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(value))
        ? null
        : 'Date attendue (AAAA-MM-JJ)';
  }
}

export function missingRequired(
  definition: TemplateDefinition,
  answered: Set<string>,
): TemplateField[] {
  return definition.sections.flatMap((s) =>
    s.fields.filter((f) => f.required && !answered.has(f.key)),
  );
}
