import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DB } = await import('../src/db/db.module.js');
const { MailService } = await import('../src/mail/mail.service.js');
const { PasswordService } = await import('../src/auth/password.service.js');
const { auditLogs, passwordResetTokens, users } =
  await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

const client = { ip: '127.0.0.1', userAgent: 'test' };

describe('Password reset & change (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let mail: InstanceType<typeof MailService>;
  let passwords: InstanceType<typeof PasswordService>;
  let userId: string;
  const email = 'reset.me@example.ma';

  const linkIn = (text: string) =>
    text.match(/\/reset-password\/([A-Za-z0-9_-]+)/)?.[1];
  const lastMailTo = (to: string) =>
    [...mail.outbox].reverse().find((m) => m.to === to);
  const login = (password: string) =>
    http.post('/api/auth/login').send({ email, password });
  /** Requests a link now (the route sends in the background; tests await the same work). */
  async function requestLink() {
    await db
      .delete(passwordResetTokens)
      .where(eq(passwordResetTokens.userId, userId)); // skip the 1-minute resend limit
    await passwords.sendReset(email, client);
    return linkIn(lastMailTo(email)!.text)!;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DB);
    mail = app.get(MailService);
    passwords = app.get(PasswordService);
    http = request(app.getHttpServer());
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'original-password-1',
        phone: testPhone(),
        firstName: 'Samira',
        lastName: 'Idrissi',
        profession: 'psychology',
        organization: { name: 'Cabinet Reset', kind: 'solo_practice' },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    userId = res.body.user.id;
    // Sign-up sends the address confirmation in the background: let it land first.
    await new Promise((r) => setTimeout(r, 300));
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers the same for known and unknown addresses, and e-mails only real accounts', async () => {
    const before = mail.outbox.length;
    const known = await http
      .post('/api/auth/forgot-password')
      .send({ email: 'RESET.me@example.ma ' })
      .expect(202);
    const unknown = await http
      .post('/api/auth/forgot-password')
      .send({ email: 'nobody@example.ma' })
      .expect(202);
    expect(known.body).toEqual(unknown.body);
    await new Promise((r) => setTimeout(r, 300)); // the route sends in the background

    const sent = mail.outbox.slice(before);
    expect(sent.map((m) => m.to)).toEqual([email]);
    expect(sent[0].subject).toContain('Réinitialiser');
    expect(sent[0].html).toContain('Samira');
    const token = linkIn(sent[0].text)!;
    expect(sent[0].text).toContain(
      `http://localhost:3000/reset-password/${token}`,
    );

    const [row] = await db
      .select()
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.userId, userId));
    expect(row.tokenHash).toHaveLength(64);
    expect(row.tokenHash).not.toBe(token);
    await passwords.sendReset(email, client);
    expect(mail.outbox.length).toBe(before + 1);
  });

  it('resets the password once, signs out other sessions and signs this one in', async () => {
    const other = await login('original-password-1').expect(200);
    const otherCookie = other.headers['set-cookie'];
    const token = await requestLink();

    const lookup = await http
      .get(`/api/auth/reset-password/${token}`)
      .expect(200);
    expect(lookup.body).toEqual({ email });

    await http
      .post('/api/auth/reset-password')
      .send({ token, password: 'short' })
      .expect(400);
    const res = await http
      .post('/api/auth/reset-password')
      .send({ token, password: 'brand-new-password-2' })
      .expect(200);
    expect(res.body.user.email).toBe(email);
    expect(res.headers['set-cookie']?.[0]).toContain('taqrir_rt=');

    await login('original-password-1').expect(401);
    await login('brand-new-password-2').expect(200);
    await http.post('/api/auth/refresh').set('Cookie', otherCookie).expect(401);

    const again = await http
      .post('/api/auth/reset-password')
      .send({ token, password: 'yet-another-pass-3' })
      .expect(410);
    expect(again.body.code).toBe('reset_used');
    expect(lastMailTo(email)!.subject).toContain('modifié');

    const [user] = await db
      .select({ verified: users.emailVerifiedAt })
      .from(users)
      .where(eq(users.id, userId));
    expect(user.verified).not.toBeNull();
  });

  it('refuses expired, replaced and unknown links', async () => {
    const first = await requestLink();
    await db
      .update(passwordResetTokens)
      .set({ createdAt: new Date(Date.now() - 120_000) });
    await passwords.sendReset(email, client);
    const second = linkIn(lastMailTo(email)!.text)!;
    expect(second).not.toBe(first);
    expect(
      (await http.get(`/api/auth/reset-password/${first}`).expect(410)).body
        .code,
    ).toBe('reset_used');

    await db
      .update(passwordResetTokens)
      .set({ expiresAt: new Date(Date.now() - 1000) });
    expect(
      (await http.get(`/api/auth/reset-password/${second}`).expect(410)).body
        .code,
    ).toBe('reset_expired');

    await http
      .get('/api/auth/reset-password/not-a-real-token-but-long-enough')
      .expect(404);
    await http
      .post('/api/auth/reset-password')
      .send({
        token: 'not-a-real-token-but-long-enough',
        password: 'whatever-12345',
      })
      .expect(404);
  });

  it('changes the password when the current one is right', async () => {
    const session = await login('brand-new-password-2').expect(200);
    const auth = { Authorization: `Bearer ${session.body.accessToken}` };

    await http
      .post('/api/auth/change-password')
      .send({ currentPassword: 'x', newPassword: 'another-good-one-4' })
      .expect(401);
    const wrong = await http
      .post('/api/auth/change-password')
      .set(auth)
      .send({
        currentPassword: 'not-my-password',
        newPassword: 'another-good-one-4',
      })
      .expect(401);
    expect(wrong.body.code).toBe('wrong_password');
    await http
      .post('/api/auth/change-password')
      .set(auth)
      .send({
        currentPassword: 'brand-new-password-2',
        newPassword: 'brand-new-password-2',
      })
      .expect(400);

    const res = await http
      .post('/api/auth/change-password')
      .set(auth)
      .send({
        currentPassword: 'brand-new-password-2',
        newPassword: 'another-good-one-4',
      })
      .expect(200);
    expect(res.body.accessToken).toBeTruthy();
    await http
      .post('/api/auth/refresh')
      .set('Cookie', session.headers['set-cookie'])
      .expect(401);
    await login('another-good-one-4').expect(200);

    const actions = (
      await db
        .select({ a: auditLogs.action })
        .from(auditLogs)
        .where(eq(auditLogs.userId, userId))
    ).map((r) => r.a);
    expect(actions).toEqual(
      expect.arrayContaining([
        'auth.password_reset_requested',
        'auth.password_reset',
        'auth.password_change',
        'auth.password_change_failed',
      ]),
    );
  });
});
