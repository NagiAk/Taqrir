import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { constants } from 'node:fs';
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { v7 as uuidv7 } from 'uuid';
import type { Env } from '../config.js';
import { CryptoService } from '../crypto/crypto.service.js';

/**
 * Stores session audio encrypted on local disk (a Docker volume). Keys are random ids,
 * never patient data. Swap for S3-compatible storage later behind the same three methods.
 */
@Injectable()
export class AudioStorageService {
  private readonly dir: string;

  constructor(
    config: ConfigService<Env, true>,
    private readonly crypto: CryptoService,
  ) {
    this.dir = resolve(config.get('AUDIO_STORAGE_DIR', { infer: true }));
  }

  async put(data: Buffer): Promise<string> {
    const key = `${uuidv7()}.bin`;
    await mkdir(this.dir, { recursive: true });
    await writeFile(this.path(key), this.crypto.encryptBytes(data), {
      flag: 'wx',
    });
    return key;
  }

  async get(key: string): Promise<Buffer> {
    return this.crypto.decryptBytes(await readFile(this.path(key)));
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  async writable(): Promise<boolean> {
    await mkdir(this.dir, { recursive: true });
    await access(this.dir, constants.W_OK);
    return true;
  }

  private path(key: string) {
    if (!/^[0-9a-f-]{36}\.bin$/.test(key))
      throw new Error('Invalid storage key');
    return join(this.dir, key);
  }
}
