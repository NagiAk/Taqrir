/**
 * Removes direct identifiers from free text before it is sent to an AI provider, and
 * puts the patient's first name back into the generated draft afterwards.
 *
 * Names are matched as whole words, ignoring case and accents ("Benjelloun" also
 * matches "BENJELLOUN" and "benjellôun"). Phone numbers and e-mail addresses are
 * removed by pattern. This is a safety net on top of what we send (age and sex, never
 * the birth date, address or record ids): it cannot catch every way a person can be
 * named in a free-text note, which is why the practitioner reviews every draft.
 */

export const PLACEHOLDER = {
  firstName: '[PRÉNOM]',
  lastName: '[NOM]',
  relative: '[PROCHE]',
  phone: '[TÉLÉPHONE]',
  email: '[EMAIL]',
} as const;

export type Identity = {
  firstName: string;
  lastName: string;
  relatives: string[];
};

type Term = { text: string; replacement: string };

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
// Moroccan numbers (06 12 34 56 78, +212 6 12…, 0522-…) and international ones (+33…).
// Narrow on purpose: dates ("03/09/2019") and scores must not match.
const PHONE =
  /(?:(?:\+|00)212[\s.-]?0?|\b0)[5-8](?:[\s.-]?\d){8}\b|(?:\+|\b00)[1-9](?:[\s.-]?\d){7,13}\b/g;

const fold = (c: string) =>
  c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const isLetter = (c: string | undefined) =>
  c !== undefined && /[\p{L}\p{N}]/u.test(c);

function terms(identity: Identity): Term[] {
  const list: Term[] = [];
  const add = (value: string, replacement: string) => {
    for (const part of [value, ...value.split(/[\s'’-]+/)]) {
      const text = part.trim();
      // Very short tokens ("El", "Ben") would replace ordinary words.
      if (text.length >= 3 && !list.some((t) => fold(t.text) === fold(text)))
        list.push({ text, replacement });
    }
  };
  add(identity.firstName, PLACEHOLDER.firstName);
  add(identity.lastName, PLACEHOLDER.lastName);
  for (const r of identity.relatives) add(r, PLACEHOLDER.relative);
  // Longest first, so "El Amrani" is replaced before "Amrani".
  return list.sort((a, b) => b.text.length - a.text.length);
}

function replaceTerm(
  source: string,
  term: string,
  replacement: string,
): string {
  // Fold character by character, keeping the index of each folded char in the source.
  let folded = '';
  const origin: number[] = [];
  for (let i = 0; i < source.length; i++) {
    const f = fold(source[i]);
    for (const c of f) {
      folded += c;
      origin.push(i);
    }
  }
  const needle = [...term].map(fold).join('');
  if (!needle) return source;

  let out = '';
  let copied = 0;
  let from = 0;
  for (;;) {
    const at = folded.indexOf(needle, from);
    if (at === -1) break;
    const start = origin[at];
    const end = origin[at + needle.length - 1] + 1;
    if (!isLetter(source[start - 1]) && !isLetter(source[end])) {
      out += source.slice(copied, start) + replacement;
      copied = end;
    }
    from = at + needle.length;
  }
  return out + source.slice(copied);
}

export function anonymizeText(text: string, identity: Identity): string {
  // Without an "@" there is no e-mail, and EMAIL is slow on very long unbroken text.
  let out = text.includes('@') ? text.replace(EMAIL, PLACEHOLDER.email) : text;
  out = out.replace(PHONE, PLACEHOLDER.phone);
  for (const t of terms(identity))
    out = replaceTerm(out, t.text, t.replacement);
  return out;
}

export function reidentify(text: string, identity: Identity): string {
  return text
    .replaceAll(PLACEHOLDER.firstName, identity.firstName)
    .replaceAll(PLACEHOLDER.lastName, identity.lastName)
    .replaceAll(PLACEHOLDER.relative, 'le parent')
    .replaceAll(PLACEHOLDER.phone, '')
    .replaceAll(PLACEHOLDER.email, '');
}
