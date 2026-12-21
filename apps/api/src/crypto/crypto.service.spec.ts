import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { CryptoService, normalizeForSearch } from './crypto.service.js';

const make = (key = randomBytes(32).toString('base64')) =>
  new CryptoService(
    new ConfigService({
      DATA_ENCRYPTION_KEY: key,
      BLIND_INDEX_KEY: randomBytes(32).toString('base64'),
    }),
  );

describe('CryptoService', () => {
  const crypto = make();

  it('round-trips text, including Arabic and accents', () => {
    for (const text of [
      'Salma Bennani',
      'سلمى بناني',
      'Élodie Aït-Ouarab',
      '',
    ]) {
      expect(crypto.decrypt(crypto.encrypt(text))).toBe(text);
    }
  });

  it('never produces the same ciphertext twice and never contains the plaintext', () => {
    const a = crypto.encrypt('Bennani');
    const b = crypto.encrypt('Bennani');
    expect(a).not.toBe(b);
    expect(a).not.toContain('Bennani');
  });

  it('rejects tampered ciphertext', () => {
    const parts = crypto.encrypt('Bennani').split('.');
    parts[3] = Buffer.from('Bennanx').toString('base64url');
    expect(() => crypto.decrypt(parts.join('.'))).toThrow();
  });

  it('cannot be decrypted with another key', () => {
    expect(() => make().decrypt(crypto.encrypt('Bennani'))).toThrow();
  });

  it('builds the same blind index for equivalent spellings', () => {
    expect(crypto.blindIndex('  Él  Amrani ')).toBe(
      crypto.blindIndex('el amrani'),
    );
    expect(crypto.blindIndex('El Amrani')).not.toBe(
      crypto.blindIndex('Amrani'),
    );
    expect(normalizeForSearch('ÉLODIE')).toBe('elodie');
  });
});
