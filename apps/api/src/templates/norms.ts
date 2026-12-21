import type { FieldNorms, NormBand } from '../db/schema.js';

export type NormLevel = 'normal' | 'fragile' | 'deficit';

export type NormResult = {
  band: NormBand;
  /** Standard deviations from the band's mean, as the raw score reads ((score − mean) / sd). */
  z: number;
  percentile: number;
  level: NormLevel;
};

export const LEVEL_TEXT: Record<NormLevel, string> = {
  normal: 'dans la norme',
  fragile: 'zone de fragilité',
  deficit: 'zone déficitaire',
};

export function ageInMonths(birthDate: string | null, at: Date): number | null {
  if (!birthDate) return null;
  const [y, m, d] = birthDate.split('-').map(Number);
  let months = (at.getUTCFullYear() - y) * 12 + (at.getUTCMonth() + 1 - m);
  if (at.getUTCDate() < d) months -= 1;
  return months >= 0 ? months : null;
}

/** "5;3" (5 years 3 months), the usual way ages are written in assessments. */
export const formatAge = (months: number) =>
  `${Math.floor(months / 12)};${months % 12}`;

/** Standard normal cumulative distribution (Abramowitz–Stegun 7.1.26, error < 1.5e-7). */
function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

export function applyNorms(
  norms: FieldNorms | undefined,
  score: number,
  ageMonths: number | null | undefined,
): NormResult | null {
  if (!norms || ageMonths === null || ageMonths === undefined) return null;
  const band = norms.bands.find(
    (b) => ageMonths >= b.fromMonths && ageMonths <= b.toMonths,
  );
  if (!band) return null;
  const z = (score - band.mean) / band.sd;
  // Zones read on performance: for errors or times, a high score is the weak side.
  const performance = norms.higherIsBetter ? z : -z;
  const level: NormLevel =
    performance < (norms.deficitBelow ?? -2)
      ? 'deficit'
      : performance < (norms.fragileBelow ?? -1)
        ? 'fragile'
        : 'normal';
  return { band, z, percentile: normalCdf(z) * 100, level };
}

const decimal = (n: number, digits: number) =>
  n.toFixed(digits).replace('.', ',').replace('-', '−');

export const formatZ = (z: number) => `${z > 0 ? '+' : ''}${decimal(z, 2)} ET`;
export const formatPercentile = (p: number) =>
  p < 1 ? '< 1' : p > 99 ? '> 99' : String(Math.round(p));

export const describeNorm = (r: NormResult) =>
  `${formatZ(r.z)} ; percentile ${formatPercentile(r.percentile)} ; ${LEVEL_TEXT[r.level]}`;
