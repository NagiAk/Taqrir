/** Same rule as the API: a Moroccan mobile (06/07), in any usual spelling. */
import { t } from "@/lib/i18n";
export function normalizeMoroccanMobile(raw: string): string | null {
  const compact = raw.replace(/[\s.\-()]/g, "");
  const m = /^(?:\+212|00212|212|0)([67]\d{8})$/.exec(compact);
  return m ? `+212${m[1]}` : null;
}

export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const m = /^\+212(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(phone);
  return m ? `0${m[1]} ${m[2]} ${m[3]} ${m[4]} ${m[5]}` : phone;
}

export const phoneHint = () =>
  t("Mobile marocain (06 ou 07). Un code par SMS le confirmera.");
