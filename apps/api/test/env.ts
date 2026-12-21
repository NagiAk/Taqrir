import { config } from 'dotenv';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Loads .env, then points the app at the separate taqrir_test database. */
export function loadTestEnv() {
  config({ quiet: true });
  const url = process.env.DATABASE_URL ?? '';
  process.env.DATABASE_URL = url.replace(/\/taqrir(\?|$)/, '/taqrir_test$1');
  if (!process.env.DATABASE_URL.includes('/taqrir_test')) {
    throw new Error(
      'Refusing to run e2e tests: DATABASE_URL does not point to taqrir_test',
    );
  }
  process.env.NODE_ENV = 'test';
  process.env.AUTH_RATE_LIMIT = '1000';
  // Never call a real AI provider from tests.
  process.env.AI_PROVIDER = 'offline';
  // Keep e-mails in MailService.outbox instead of sending them.
  process.env.MAIL_TRANSPORT = 'memory';
  // Keep text messages (phone codes) in SmsService.outbox.
  process.env.SMS_TRANSPORT = 'memory';
  process.env.AUDIO_STORAGE_DIR = join(tmpdir(), 'taqrir-test-audio');
}
