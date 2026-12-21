import type { INestApplication } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type request from 'supertest';

export const testPhone = () =>
  `06${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;

export async function lastSmsCode(
  app: INestApplication,
  phone: string,
): Promise<string> {
  const { SmsService } = await import('../src/sms/sms.service.js');
  const sms = app.get(SmsService);
  for (let i = 0; i < 40; i++) {
    const msg = sms.outbox.filter((m) => m.to === phone).at(-1);
    if (msg) return /(\d{6})/.exec(msg.text)![1];
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`No SMS sent to ${phone}`);
}

export async function confirmPhone(
  app: INestApplication,
  http: ReturnType<typeof request>,
  token: string,
) {
  const me = await http
    .get('/api/auth/me')
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  const code = await lastSmsCode(app, me.body.phone);
  await http
    .post('/api/auth/phone/verify')
    .set('Authorization', `Bearer ${token}`)
    .send({ code })
    .expect(200);
}
