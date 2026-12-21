import type { TemplateDefinition, TemplateField } from '../db/schema.js';
import {
  applyNorms,
  formatZ,
  LEVEL_TEXT,
  type NormLevel,
} from '../templates/norms.js';

/**
 * A patient's scores across assessments. A measure is a number or score field, matched between
 * sessions by its French label (accents and case ignored), so a re-assessment with a newer
 * version or a copy of the template still lines up with the first one.
 */

export type ProgressSession = {
  id: string;
  date: Date;
  ageMonths: number | null;
  definition: TemplateDefinition;
  answers: Record<string, unknown>;
};

export type ProgressPoint = {
  sessionId: string;
  date: string;
  ageMonths: number | null;
  value: number;
  max: number | null;
  z: number | null;
  percentile: number | null;
  level: NormLevel | null;
};

export type Measure = {
  key: string;
  label: string;
  section: string;
  /** False for errors or times (a lower score is better); null when no session had norms. */
  higherIsBetter: boolean | null;
  points: ProgressPoint[];
};

export const measureKey = (label: string) =>
  label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const isMeasure = (f: TemplateField) =>
  f.type === 'number' || f.type === 'score';

export function buildProgress(sessions: ProgressSession[]): Measure[] {
  const ordered = [...sessions].sort(
    (a, b) => a.date.getTime() - b.date.getTime(),
  );
  const measures = new Map<string, Measure>();
  const order = new Map<string, number>();
  for (const s of ordered) {
    let position = 0;
    for (const section of s.definition.sections) {
      for (const field of section.fields) {
        if (!isMeasure(field)) continue;
        const key = measureKey(
          field.label.fr ?? Object.values(field.label)[0] ?? field.key,
        );
        if (!key) continue;
        order.set(key, position++);
        const value = s.answers[field.key];
        const m = measures.get(key) ?? {
          key,
          label: '',
          section: '',
          higherIsBetter: null,
          points: [],
        };
        m.label = field.label.fr ?? m.label;
        m.section = section.title.fr ?? m.section;
        if (field.norms) m.higherIsBetter = field.norms.higherIsBetter;
        if (typeof value === 'number' && Number.isFinite(value)) {
          const norm = applyNorms(field.norms, value, s.ageMonths);
          m.points.push({
            sessionId: s.id,
            date: s.date.toISOString(),
            ageMonths: s.ageMonths,
            value,
            max: field.type === 'score' ? (field.max ?? null) : null,
            z: norm ? round(norm.z, 2) : null,
            percentile: norm ? round(norm.percentile, 1) : null,
            level: norm?.level ?? null,
          });
        }
        measures.set(key, m);
      }
    }
  }
  return [...measures.values()]
    .filter((m) => m.points.length)
    .sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
}

const round = (n: number, digits: number) =>
  Math.round(n * 10 ** digits) / 10 ** digits;

export type Change = 'better' | 'stable' | 'worse' | null;

/**
 * Better or worse between two points: on the SD when both have norms (half an SD or more counts),
 * otherwise on the raw score when the direction is known. Null when it can't be told.
 */
export function changeBetween(
  m: Measure,
  before: ProgressPoint,
  after: ProgressPoint,
): Change {
  const higher = m.higherIsBetter ?? true;
  if (before.z !== null && after.z !== null) {
    const diff = (after.z - before.z) * (higher ? 1 : -1);
    return diff >= 0.5 ? 'better' : diff <= -0.5 ? 'worse' : 'stable';
  }
  if (m.higherIsBetter === null) return null;
  if (after.value === before.value) return 'stable';
  return after.value > before.value === higher ? 'better' : 'worse';
}

const CHANGE_TEXT: Record<Exclude<Change, null>, string> = {
  better: 'en progrès',
  stable: 'stable',
  worse: 'en baisse',
};

const dateFr = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(iso));
const num = (n: number) => String(n).replace('.', ',');
const pointText = (p: ProgressPoint) =>
  `${num(p.value)}${p.max !== null ? ` / ${p.max}` : ''}${p.z !== null && p.level ? ` (${formatZ(p.z)}, ${LEVEL_TEXT[p.level]})` : ''}`;

export function comparisonLines(
  measures: Measure[],
  sessionId: string,
): string[] {
  const lines: string[] = [];
  for (const m of measures) {
    const i = m.points.findIndex((p) => p.sessionId === sessionId);
    if (i < 1) continue;
    const before = m.points[i - 1];
    const now = m.points[i];
    const change = changeBetween(m, before, now);
    lines.push(
      `${m.label} : ${pointText(before)} le ${dateFr(before.date)} → ${pointText(now)}${change ? ` ; ${CHANGE_TEXT[change]}` : ''}.`,
    );
  }
  return lines;
}
