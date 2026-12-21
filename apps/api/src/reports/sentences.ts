import type { Lang, LocalizedText, TemplateField } from '../db/schema.js';
import type { AnswerValue } from '../sessions/answer-validation.js';
import {
  applyNorms,
  describeNorm,
  formatPercentile,
  formatZ,
  LEVEL_TEXT,
} from '../templates/norms.js';
import { PLACEHOLDER } from './anonymize.js';

/**
 * The practitioner's own report wording, written once per answer in the template:
 * "{prénom} a été {évalué|évaluée} avec {réponse}." becomes, for a girl,
 * "[PRÉNOM] a été évaluée avec EVALO 2-6." (the first name goes back in afterwards).
 */

export type SentenceContext = {
  sex: 'male' | 'female' | null;
  ageMonths?: number | null;
  lang: Lang;
};

const pick = (text: LocalizedText | undefined, lang: Lang) =>
  text ? (text[lang] ?? text.fr ?? Object.values(text)[0]) : undefined;

const bare = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function fillSentence(
  template: string,
  ctx: SentenceContext,
  values: { answer: string; z?: string; percentile?: string; zone?: string },
): string {
  const filled = template.replace(/\{([^{}]+)\}/g, (whole, inner: string) => {
    if (inner.includes('|')) {
      const [masculine, feminine] = inner.split('|', 2).map((s) => s.trim());
      return ctx.sex === 'male'
        ? masculine
        : ctx.sex === 'female'
          ? feminine
          : `${masculine}/${feminine}`;
    }
    switch (bare(inner)) {
      case 'prenom':
        return PLACEHOLDER.firstName;
      case 'reponse':
        return values.answer;
      case 'age':
        return ctx.ageMonths != null
          ? `${Math.floor(ctx.ageMonths / 12)} ans`
          : whole;
      case 'et':
      case 'z':
        return values.z ?? whole;
      case 'percentile':
        return values.percentile ?? whole;
      case 'zone':
        return values.zone ?? whole;
      default:
        return whole;
    }
  });
  const text = filled.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const capitalised = text.charAt(0).toUpperCase() + text.slice(1);
  return /[.!?…:»"]$/.test(capitalised) ? capitalised : `${capitalised}.`;
}

export function answerSentence(
  field: TemplateField,
  value: AnswerValue,
  answer: string,
  ctx: SentenceContext,
): string | null {
  const values: {
    answer: string;
    z?: string;
    percentile?: string;
    zone?: string;
  } = { answer };
  if (
    (field.type === 'number' || field.type === 'score') &&
    typeof value === 'number'
  ) {
    const norm = applyNorms(field.norms, value, ctx.ageMonths);
    const template = pick(field.sentence, ctx.lang);
    if (!norm || !template)
      return template ? fillSentence(template, ctx, values) : null;
    // A sentence that doesn't place the score itself still gets the norms after the score.
    const placed = /\{\s*(et|z|percentile|zone)\s*\}/i.test(template);
    return fillSentence(template, ctx, {
      answer: placed ? answer : `${answer} (${describeNorm(norm)})`,
      z: formatZ(norm.z),
      percentile: formatPercentile(norm.percentile),
      zone: LEVEL_TEXT[norm.level],
    });
  }

  if (field.type === 'boolean') {
    const template = pick(value ? field.sentence : field.sentenceNo, ctx.lang);
    return template ? fillSentence(template, ctx, values) : null;
  }
  if (field.type === 'single_choice' || field.type === 'multi_choice') {
    const chosen = (Array.isArray(value) ? value : [value]).map((k) =>
      field.options?.find((o) => o.key === k),
    );
    const own = chosen.map((o) => pick(o?.sentence, ctx.lang));
    if (own.some(Boolean)) {
      const rest = chosen
        .filter((_, i) => !own[i])
        .map((o) => pick(o?.label, 'fr') ?? '');
      const parts = own
        .filter((s): s is string => !!s)
        .map((s) => fillSentence(s, ctx, values));
      const general = pick(field.sentence, ctx.lang);
      if (rest.length)
        parts.push(
          general
            ? fillSentence(general, ctx, {
                ...values,
                answer: rest.join(', ').toLowerCase(),
              })
            : `${rest.join(', ')}.`,
        );
      return parts.join(' ');
    }
  }
  const template = pick(field.sentence, ctx.lang);
  return template ? fillSentence(template, ctx, values) : null;
}
