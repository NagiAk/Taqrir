import { isCommonPassword } from './common-password.js';

describe('isCommonPassword', () => {
  it.each([
    '1234567890',
    '0612345678',
    '01/01/1990',
    'aaaaaaaaaaaa',
    'azertyuiop',
    'poiuytreza',
    'Azerty12345',
    'azertyazerty',
    'Password123!',
    'P@ssw0rd2026',
    'mot-de-passe-1',
    'Taqrir2026!',
    'Casablanca2026',
  ])('refuses %s', (p) => expect(isCommonPassword(p)).toBe(true));

  it.each([
    'correct-horse-battery',
    'le chat dort sur le toit',
    'my-own-password-1',
    'kT9#vQ2!mZx7',
    'قطتي تنام فوق السطح',
  ])('accepts %s', (p) => expect(isCommonPassword(p)).toBe(false));
});
