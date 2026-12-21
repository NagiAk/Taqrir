export function normalizeMoroccanMobile(raw: string): string | null {
  const compact = raw.replace(/[\s.\-()]/g, '');
  const m = /^(?:\+212|00212|212|0)([67]\d{8})$/.exec(compact);
  return m ? `+212${m[1]}` : null;
}

export const PHONE_HINT =
  'Numéro de mobile marocain attendu (06 ou 07, 10 chiffres).';
