/**
 * Amounts written out in French, as Moroccan invoices customarily end:
 * « Arrêtée la présente facture à la somme de mille deux cent cinquante dirhams. »
 */
const UNITS = [
  'zéro',
  'un',
  'deux',
  'trois',
  'quatre',
  'cinq',
  'six',
  'sept',
  'huit',
  'neuf',
  'dix',
  'onze',
  'douze',
  'treize',
  'quatorze',
  'quinze',
  'seize',
  'dix-sept',
  'dix-huit',
  'dix-neuf',
];
const TENS = [
  '',
  '',
  'vingt',
  'trente',
  'quarante',
  'cinquante',
  'soixante',
  'soixante',
  'quatre-vingt',
  'quatre-vingt',
];

function below100(n: number): string {
  if (n < 20) return UNITS[n];
  const t = Math.floor(n / 10);
  const u = n % 10;
  // 70–79 and 90–99 count on from soixante / quatre-vingt: soixante et onze, quatre-vingt-douze.
  if (t === 7 || t === 9)
    return TENS[t] + (t === 7 && u === 1 ? ' et ' : '-') + UNITS[10 + u];
  if (u === 0) return t === 8 ? 'quatre-vingts' : TENS[t];
  if (u === 1 && t !== 8) return `${TENS[t]} et un`;
  return `${TENS[t]}-${UNITS[u]}`;
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  let s = '';
  if (h > 0) s = h === 1 ? 'cent' : `${UNITS[h]} cent${r === 0 ? 's' : ''}`;
  if (r > 0) s += (s ? ' ' : '') + below100(r);
  return s;
}

export function numberToFrench(n: number): string {
  if (!Number.isInteger(n) || n < 0)
    throw new RangeError('A whole number ≥ 0 is needed');
  if (n === 0) return 'zéro';
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;
  const parts: string[] = [];
  if (millions)
    parts.push(
      millions === 1 ? 'un million' : `${below1000(millions)} millions`,
    );
  // « mille » never takes an s, and makes cent / vingt before it lose theirs: deux cent mille.
  if (thousands)
    parts.push(
      thousands === 1
        ? 'mille'
        : `${below1000(thousands).replace(/(cent|vingt)s$/, '$1')} mille`,
    );
  if (rest) parts.push(below1000(rest));
  return parts.join(' ');
}

export function amountInWords(cents: number): string {
  const dirhams = Math.floor(cents / 100);
  const c = cents % 100;
  let s = `${numberToFrench(dirhams)} ${dirhams > 1 ? 'dirhams' : 'dirham'}`;
  if (c) s += ` et ${numberToFrench(c)} ${c > 1 ? 'centimes' : 'centime'}`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}
