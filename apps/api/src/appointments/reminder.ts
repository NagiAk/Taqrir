import type { Lang } from '../db/schema.js';

export const CLINIC_TIME_ZONE = 'Africa/Casablanca';

const HOUR = 3600_000;
/** A reminder goes out between 24 h and 2 h before, in the daytime only (8:00–20:59). */
export const REMIND_FROM = 24 * HOUR;
export const REMIND_UNTIL = 2 * HOUR;

export function localHour(at: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: CLINIC_TIME_ZONE,
    }).format(at),
  );
}

export function reminderDue(startsAt: Date, now: Date): boolean {
  const left = startsAt.getTime() - now.getTime();
  if (left > REMIND_FROM || left < REMIND_UNTIL) return false;
  const hour = localHour(now);
  return hour >= 8 && hour < 21;
}

export type ReminderParts = {
  firstName: string;
  clinic: string;
  date: string;
  time: string;
  phone: string | null;
};

const arabic = (lang: Lang | null) => lang === 'ar' || lang === 'ary';

export function reminderParts(input: {
  firstName: string;
  clinic: string;
  clinicPhone: string | null;
  startsAt: Date;
  lang: Lang | null;
}): ReminderParts & { lang: 'ar' | 'fr' } {
  const lang = arabic(input.lang) ? 'ar' : 'fr';
  const locale = lang === 'ar' ? 'ar-MA' : 'fr-FR';
  const date = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: CLINIC_TIME_ZONE,
  }).format(input.startsAt);
  const time = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: CLINIC_TIME_ZONE,
  })
    .format(input.startsAt)
    .replace(':', 'h');
  return {
    lang,
    firstName: input.firstName,
    clinic: input.clinic,
    date,
    time,
    phone: input.clinicPhone,
  };
}

/**
 * The SMS text: first name, clinic, day and time, and the clinic's number. Nothing about the
 * reason for the visit (the phone may be shared or seen by others).
 */
export function reminderText(p: ReturnType<typeof reminderParts>): string {
  if (p.lang === 'ar') {
    return `تذكير: موعد ${p.firstName} في ${p.clinic} يوم ${p.date} على الساعة ${p.time}.${p.phone ? ` للإلغاء أو التغيير: ${p.phone}` : ''}`;
  }
  return `Rappel : rendez-vous de ${p.firstName} au ${p.clinic} le ${p.date} à ${p.time}.${p.phone ? ` Empêchement ? Appelez le ${p.phone}.` : ''}`;
}
