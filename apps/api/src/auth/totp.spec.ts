import { base32Decode, base32Encode, hotp, verifyTotp } from './totp.js';

// RFC 6238 appendix B test secret ("12345678901234567890", SHA-1).
const SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it('round-trips base32', () => {
    expect(SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(SECRET).toString()).toBe('12345678901234567890');
  });

  it('matches the RFC test vectors (last 6 digits)', () => {
    // T = 59 s → 94287082; T = 1111111109 s → 07081804; T = 2000000000 s → 69279037
    expect(hotp(SECRET, 1)).toBe('287082');
    expect(hotp(SECRET, Math.floor(1111111109 / 30))).toBe('081804');
    expect(hotp(SECRET, Math.floor(2000000000 / 30))).toBe('279037');
  });

  it('accepts one step of clock drift and refuses replays', () => {
    const now = 1111111109_000;
    const step = Math.floor(now / 30000);
    expect(verifyTotp(SECRET, '081804', null, now)).toBe(step);
    expect(verifyTotp(SECRET, hotp(SECRET, step - 1), null, now)).toBe(
      step - 1,
    );
    expect(verifyTotp(SECRET, hotp(SECRET, step - 2), null, now)).toBeNull();
    expect(verifyTotp(SECRET, '081804', step, now)).toBeNull();
    expect(verifyTotp(SECRET, '08 18 04', null, now)).toBe(step);
    expect(verifyTotp(SECRET, 'abcdef', null, now)).toBeNull();
  });
});
