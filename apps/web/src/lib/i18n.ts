/**
 * Interface language. French is the source: every visible text is written in French and
 * wrapped in t(); the Arabic dictionary is keyed by that French text. A text missing from the
 * dictionary shows in French.
 *
 * The language is a module-level value, not React state: LangProvider sets it, then remounts
 * the app (a key on its children), so every t() call re-reads it. Texts in module-level
 * constants are therefore translated where they are shown, not where they are declared.
 */
export type UiLang = "fr" | "ar";

let current: UiLang = "fr";
let dictionary: Record<string, string> = {};

export const uiLang = () => current;
export const isRtl = () => current === "ar";
/** The Arabic dictionary is large, so only those who read it download it. */
export async function loadUiLang(l: UiLang) {
  if (l === "ar") dictionary = (await import("./i18n-ar")).AR;
}
export function setUiLang(l: UiLang) {
  current = l;
}

export function t(
  fr: string,
  vars?: Record<string, string | number | null | undefined>,
): string {
  let s = current === "ar" ? (dictionary[fr] ?? fr) : fr;
  if (vars)
    s = s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
  return s;
}

/** Dates and numbers: Arabic with Western digits, as written in Morocco. */
export const locale = () => (current === "ar" ? "ar-MA-u-nu-latn" : "fr-FR");

export const tn = (
  one: string,
  many: string,
  n: number,
  vars?: Record<string, string | number | null | undefined>,
) => t(n <= 1 ? one : many, { ...vars, n });

export const backArrow = () => (current === "ar" ? "→" : "←");
export const forwardArrow = () => (current === "ar" ? "←" : "→");
