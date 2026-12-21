import {
  localHour,
  reminderDue,
  reminderParts,
  reminderText,
} from './reminder.js';

describe('appointment reminders', () => {
  // Morocco is UTC+1 all year.
  const at = (iso: string) => new Date(iso);

  it('goes out the day before, in the daytime only', () => {
    const appointment = at('2026-12-17T09:00:00Z'); // Thursday 10:00 in Rabat
    expect(localHour(at('2026-12-16T09:30:00Z'))).toBe(10);
    expect(reminderDue(appointment, at('2026-12-16T08:30:00Z'))).toBe(false); // 24 h 30 before
    expect(reminderDue(appointment, at('2026-12-16T09:30:00Z'))).toBe(true);
    expect(reminderDue(appointment, at('2026-12-16T21:00:00Z'))).toBe(false); // 22:00 in Rabat
    expect(reminderDue(appointment, at('2026-12-17T07:30:00Z'))).toBe(false); // 1 h 30 before
  });

  it('writes a short message in French or Arabic, without the reason for the visit', () => {
    const base = {
      firstName: 'Yassine',
      clinic: 'Cabinet Nour',
      clinicPhone: '05 37 00 00 00',
      startsAt: at('2026-12-17T09:00:00Z'),
    };
    expect(reminderText(reminderParts({ ...base, lang: 'fr' }))).toBe(
      'Rappel : rendez-vous de Yassine au Cabinet Nour le jeudi 17 décembre à 10h00. Empêchement ? Appelez le 05 37 00 00 00.',
    );
    const ar = reminderText(reminderParts({ ...base, lang: 'ary' }));
    expect(ar).toContain('تذكير');
    expect(ar).toContain('10h00');
    expect(
      reminderText(reminderParts({ ...base, clinicPhone: null, lang: null })),
    ).not.toContain('Appelez');
  });
});
