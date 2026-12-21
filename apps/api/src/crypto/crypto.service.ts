import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';

const VERSION = 'v1';

/** Lowercase, no accents, single spaces: "  Benani  Él " and "benani el" compare equal. */
export function normalizeForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Application-level encryption for personal and health data. MySQL only ever stores
 * ciphertext; the key lives in the environment (later: a KMS), never in the database.
 */
const BYTES_MAGIC = Buffer.from('TQB1');

@Injectable()
export class CryptoService {
  private readonly key: Buffer;
  private readonly indexKey: Buffer;

  constructor(config: ConfigService) {
    this.key = Buffer.from(
      config.getOrThrow<string>('DATA_ENCRYPTION_KEY'),
      'base64',
    );
    this.indexKey = Buffer.from(
      config.getOrThrow<string>('BLIND_INDEX_KEY'),
      'base64',
    );
  }

  /** AES-256-GCM. Output: "v1.<iv>.<tag>.<ciphertext>" in base64url. */
  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    return [VERSION, iv, cipher.getAuthTag(), data]
      .map((p) => (typeof p === 'string' ? p : p.toString('base64url')))
      .join('.');
  }

  decrypt(payload: string): string {
    const [version, iv, tag, data] = payload.split('.');
    if (version !== VERSION || !iv || !tag || data === undefined)
      throw new Error('Unsupported ciphertext format');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(data, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /** Binary variant for files: MAGIC | iv (12) | tag (16) | ciphertext. */
  encryptBytes(data: Buffer): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([cipher.update(data), cipher.final()]);
    return Buffer.concat([BYTES_MAGIC, iv, cipher.getAuthTag(), body]);
  }

  decryptBytes(blob: Buffer): Buffer {
    if (blob.length < 32 || !blob.subarray(0, 4).equals(BYTES_MAGIC))
      throw new Error('Unsupported file format');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      blob.subarray(4, 16),
    );
    decipher.setAuthTag(blob.subarray(16, 32));
    return Buffer.concat([
      decipher.update(blob.subarray(32)),
      decipher.final(),
    ]);
  }

  encryptNullable(value: string | null | undefined): string | null {
    return value === null || value === undefined || value === ''
      ? null
      : this.encrypt(value);
  }

  decryptNullable(value: string | null): string | null {
    return value === null ? null : this.decrypt(value);
  }

  /** Deterministic keyed hash for exact-match lookups on encrypted columns. */
  blindIndex(value: string): string {
    return createHmac('sha256', this.indexKey)
      .update(normalizeForSearch(value))
      .digest('hex');
  }
}
