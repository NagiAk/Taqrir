import type { FieldNorms, NormBand } from "./api";

import { t } from "@/lib/i18n";
/* Same computation as the API's (apps/api/src/templates/norms.ts), to show results while typing. */

export type NormLevel = "normal" | "fragile" | "deficit";
export type NormResult = {
  band: NormBand;
  z: number;
  percentile: number;
  level: NormLevel;
};

export const LEVEL_TEXT: Record<NormLevel, string> = {
  get normal() {
    return t("dans la norme");
  },
  get fragile() {
    return t("zone de fragilité");
  },
  get deficit() {
    return t("zone déficitaire");
  },
};

export const formatAge = (months: number) =>
  `${Math.floor(months / 12)};${months % 12}`;

export function parseAge(text: string): number | null {
  const m = text
    .trim()
    .match(/^(\d{1,3})(?:\s*(?:;|,|\.|ans?)\s*(\d{1,2})?\s*(?:mois)?)?$/i);
  if (!m) return null;
  const months = m[2] ? Number(m[2]) : 0;
  return months < 12 ? Number(m[1]) * 12 + months : null;
}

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
  const performance = norms.higherIsBetter ? z : -z;
  const level: NormLevel =
    performance < (norms.deficitBelow ?? -2)
      ? "deficit"
      : performance < (norms.fragileBelow ?? -1)
        ? "fragile"
        : "normal";
  return { band, z, percentile: normalCdf(z) * 100, level };
}

const decimal = (n: number, digits: number) =>
  n.toFixed(digits).replace(".", ",").replace("-", "−");
export const formatZ = (z: number) => `${z > 0 ? "+" : ""}${decimal(z, 2)} ET`;
export const formatPercentile = (p: number) =>
  p < 1 ? "< 1" : p > 99 ? "> 99" : String(Math.round(p));
export const formatNumber = (n: number) => String(n).replace(".", ",");
export const describeNorm = (r: NormResult) =>
  `${formatZ(r.z)} ; percentile ${formatPercentile(r.percentile)} ; ${LEVEL_TEXT[r.level]}`;
