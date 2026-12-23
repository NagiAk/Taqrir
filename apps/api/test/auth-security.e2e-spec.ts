import { HttpException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { TwoFactorService } = await import('../src/auth/two-factor.service.js');
const { DB } = await import('../src/db/db.module.js');
const { memberships, recoveryCodes, users } =
  await import('../src/db/schema.js');
const { MailService } = await import('../src/mail/mail.service.js');
const { currentStep, hotp } = await import('../src/auth/totp.js');
type Db = import('../src/db/db.module.js').Db;

const PASSWORD = 'correct-horse-battery';

describe('Email verification & two-factor sign-in (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let mail: InstanceType<typeof MailService>;

  const as = (token: string, orgId?: string) => {
    const wrap = (r: request.Test) => {
      r.set('Authorization', `Bearer ${token}`);
      if (orgId) r.set('X-Organization-Id', orgId);
      return r;
    };
    return {
      get: (url: string) => wrap(http.get(url)),
      post: (url: string) => wrap(http.post(url)),
      patch: (url: string) => wrap(http.patch(url)),
    };
  };
  const lastMailTo = (to: string) =>
    [...mail.outbox].reverse().find((m) => m.to === to);
  const settle = () => new Promise((r) => setTimeout(r, 300));
  /** A code for a future step: the step just used can't be used again. */
  const code = (secret: string, ahead = 0) =>
    hotp(secret, currentStep() + ahead);
  /** Lets the test use a fresh code within the same 30 seconds. */
  const forgetLastStep = (userId: string) =>
    db.update(users).set({ totpLastStep: null }).where(eq(users.id, userId));

  async function signUp(email: string) {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: PASSWORD,
        phone: testPhone(),
        firstName: 'Leila',
        lastName: 'Tazi',
        profession: 'psychology',
        organization: { name: `Cabinet ${email}`, kind: 'solo_practice' },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    await settle();
    return {
      token: res.body.accessToken as string,
      userId: res.body.user.id as string,
      orgId: res.body.user.organizations[0].id as string,
      email,
    };
  }
  const login = (email: string, password = PASSWORD) =>
    http.post('/api/auth/login').send({ email, password });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DB);
    mail = app.get(MailService);
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
  });

  describe('email verification', () => {
    it('sends a link at sign-up, and invitations wait for it', async () => {
      const me = await signUp('verify.me@example.ma');
      const sent = lastMailTo(me.email)!;
      expect(sent.subject).toContain('Confirmez');
      const token = sent.text.match(/\/verify-email\/([A-Za-z0-9_-]+)/)![1];

      expect(
        (await as(me.token).get('/api/auth/me').expect(200)).body
          .emailVerifiedAt,
      ).toBeNull();
      const blocked = await as(me.token)
        .post('/api/organizations/current/invitations')
        .send({ email: 'x@example.ma', role: 'assistant' })
        .expect(403);
      expect(blocked.body.code).toBe('email_unverified');
      // Within a minute of the first link: nothing new is sent.
      expect(
        (await as(me.token).post('/api/auth/verify-email/resend').expect(200))
          .body.result,
      ).toBe('too_soon');

      await http
        .post('/api/auth/verify-email')
        .send({ token: 'x'.repeat(40) })
        .expect(404);
      expect(
        (await http.post('/api/auth/verify-email').send({ token }).expect(200))
          .body,
      ).toEqual({ email: me.email, alreadyVerified: false });
      expect(
        (await http.post('/api/auth/verify-email').send({ token }).expect(200))
          .body.alreadyVerified,
      ).toBe(true);
      expect(
        (await as(me.token).get('/api/auth/me').expect(200)).body
          .emailVerifiedAt,
      ).toBeTruthy();
      expect(
        (await as(me.token).post('/api/auth/verify-email/resend').expect(200))
          .body.result,
      ).toBe('already_verified');
      await as(me.token)
        .post('/api/organizations/current/invitations')
        .send({ email: 'x@example.ma', role: 'assistant' })
        .expect(201);
    });
  });

  describe('two-factor sign-in', () => {
    let me: Awaited<ReturnType<typeof signUp>>;
    let secret: string;
    let codes: string[];

    beforeAll(async () => {
      me = await signUp('two.factor@example.ma');
    });

    it('is set up by scanning a secret and confirming a first code', async () => {
      expect(
        (await as(me.token).get('/api/auth/2fa').expect(200)).body,
      ).toEqual({
        enabled: false,
        enabledAt: null,
        recoveryCodesLeft: 0,
        requiredBy: [],
      });
      await as(me.token)
        .post('/api/auth/2fa/enable')
        .send({ code: '123456' })
        .expect(409);

      const setup = (await as(me.token).post('/api/auth/2fa/setup').expect(200))
        .body;
      secret = setup.secret;
      expect(secret).toMatch(/^[A-Z2-7]{32}$/);
      expect(setup.otpauthUrl).toContain(
        'otpauth://totp/Taqrir%3Atwo.factor%40example.ma?secret=',
      );
      const [row] = await db
        .select({ enc: users.totpSecretEnc })
        .from(users)
        .where(eq(users.id, me.userId));
      expect(row.enc).toMatch(/^v1\./);

      const wrong = await as(me.token)
        .post('/api/auth/2fa/enable')
        .send({ code: code(secret, 5) })
        .expect(401);
      expect(wrong.body.code).toBe('invalid_code');
      const enabled = (
        await as(me.token)
          .post('/api/auth/2fa/enable')
          .send({ code: code(secret) })
          .expect(200)
      ).body;
      codes = enabled.recoveryCodes;
      expect(codes).toHaveLength(10);
      expect(codes[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
      expect(lastMailTo(me.email)!.subject).toContain('activée');
      expect(
        (await as(me.token).get('/api/auth/2fa').expect(200)).body,
      ).toMatchObject({ enabled: true, recoveryCodesLeft: 10 });
      await as(me.token).post('/api/auth/2fa/setup').expect(409);
    });

    it('asks for a code after the password, and the challenge is not a session', async () => {
      const res = await login(me.email).expect(200);
      expect(res.body).toEqual({
        mfaRequired: true,
        mfaToken: expect.any(String),
      });
      expect(res.headers['set-cookie']).toBeUndefined();
      await as(res.body.mfaToken).get('/api/auth/me').expect(401);

      await http
        .post('/api/auth/login/2fa')
        .send({ mfaToken: res.body.mfaToken, code: code(secret, 5) })
        .expect(401);
      await http
        .post('/api/auth/login/2fa')
        .send({ mfaToken: 'nope'.repeat(10), code: code(secret, 1) })
        .expect(401);
      const ok = await http
        .post('/api/auth/login/2fa')
        .send({ mfaToken: res.body.mfaToken, code: code(secret, 1) })
        .expect(200);
      expect(ok.body.user.email).toBe(me.email);
      expect(String(ok.headers['set-cookie'])).toContain('taqrir_rt=');

      // The same code can't be used twice.
      const again = await login(me.email).expect(200);
      expect(
        (
          await http
            .post('/api/auth/login/2fa')
            .send({ mfaToken: again.body.mfaToken, code: code(secret, 1) })
            .expect(401)
        ).body.code,
      ).toBe('invalid_code');
    });

    it('locks the second step after 5 wrong codes, even for a right one', async () => {
      await db
        .update(users)
        .set({ mfaFailures: 0 })
        .where(eq(users.id, me.userId));
      await forgetLastStep(me.userId);
      const { mfaToken } = (await login(me.email).expect(200)).body;
      for (let i = 0; i < 5; i++)
        await http
          .post('/api/auth/login/2fa')
          .send({ mfaToken, code: '000000' })
          .expect(401);
      const locked = await http
        .post('/api/auth/login/2fa')
        .send({ mfaToken, code: code(secret) })
        .expect(429);
      expect(locked.body.code).toBe('mfa_locked');
      await db
        .update(users)
        .set({ mfaLockedUntil: null })
        .where(eq(users.id, me.userId));
    });

    it('locks after 5 wrong codes sent at the same moment', async () => {
      await forgetLastStep(me.userId);
      const twoFactor = app.get(TwoFactorService);
      const client = { ip: null, userAgent: null };
      const results = await Promise.allSettled(
        Array.from({ length: 12 }, () =>
          twoFactor.checkCode(me.userId, '000000', client),
        ),
      );
      const codes = results.map(
        (r) =>
          r.status === 'rejected' &&
          (r.reason as HttpException).getStatus() === 401,
      );
      expect(codes.filter(Boolean)).toHaveLength(5); // the 7 others were refused unread
      await expect(
        twoFactor.checkCode(me.userId, code(secret), client),
      ).rejects.toMatchObject({ response: { code: 'mfa_locked' } });
      await db
        .update(users)
        .set({ mfaLockedUntil: null })
        .where(eq(users.id, me.userId));
    });

    it('accepts each recovery code once, and says so by e-mail', async () => {
      const { mfaToken } = (await login(me.email).expect(200)).body;
      await http
        .post('/api/auth/login/2fa')
        .send({ mfaToken, code: codes[0].toUpperCase().replace('-', ' ') })
        .expect(200);
      expect(lastMailTo(me.email)!.text).toContain('Il vous reste 9 codes');
      const second = (await login(me.email).expect(200)).body.mfaToken;
      await http
        .post('/api/auth/login/2fa')
        .send({ mfaToken: second, code: codes[0] })
        .expect(401);
      expect(
        (await as(me.token).get('/api/auth/2fa').expect(200)).body
          .recoveryCodesLeft,
      ).toBe(9);
    });

    it('still asks for a code after a password reset', async () => {
      await app
        .get((await import('../src/auth/password.service.js')).PasswordService)
        .sendReset(me.email, { ip: null, userAgent: null });
      const token = lastMailTo(me.email)!.text.match(
        /\/reset-password\/([A-Za-z0-9_-]+)/,
      )![1];
      const res = await http
        .post('/api/auth/reset-password')
        .send({ token, password: 'another-password-2' })
        .expect(200);
      expect(res.body.mfaRequired).toBe(true);
      expect(res.headers['set-cookie']).toBeUndefined();
      await forgetLastStep(me.userId);
      const ok = await http
        .post('/api/auth/login/2fa')
        .send({ mfaToken: res.body.mfaToken, code: code(secret) })
        .expect(200);
      me.token = ok.body.accessToken;
    });

    it('replaces recovery codes with the password', async () => {
      await as(me.token)
        .post('/api/auth/2fa/recovery-codes')
        .send({ password: 'wrong-password' })
        .expect(401);
      const fresh = (
        await as(me.token)
          .post('/api/auth/2fa/recovery-codes')
          .send({ password: 'another-password-2' })
          .expect(200)
      ).body.recoveryCodes;
      expect(fresh).toHaveLength(10);
      const rows = await db
        .select()
        .from(recoveryCodes)
        .where(eq(recoveryCodes.userId, me.userId));
      expect(rows).toHaveLength(10);
      expect(
        rows.every((r) => r.usedAt === null && r.codeHash.length === 64),
      ).toBe(true);
      codes = fresh;
    });

    describe('clinic requirement', () => {
      let colleague: Awaited<ReturnType<typeof signUp>>;

      beforeAll(async () => {
        colleague = await signUp('no.two.factor@example.ma');
        await db.insert(memberships).values({
          organizationId: me.orgId,
          userId: colleague.userId,
          role: 'practitioner',
        });
      });

      it('can only be turned on by someone who uses it', async () => {
        await db.insert(memberships).values({
          organizationId: colleague.orgId,
          userId: me.userId,
          role: 'admin',
        });
        const res = await as(colleague.token, colleague.orgId)
          .patch('/api/organizations/current')
          .send({ requireTwoFactor: true })
          .expect(409);
        expect(res.body.code).toBe('two_factor_needed_first');
        await as(me.token, me.orgId)
          .patch('/api/organizations/current')
          .send({ requireTwoFactor: true })
          .expect(200);
      });

      it('keeps members without two-factor out of the clinic data', async () => {
        const res = await as(colleague.token, me.orgId)
          .get('/api/patients')
          .expect(403);
        expect(res.body.code).toBe('two_factor_required');
        await as(colleague.token, colleague.orgId)
          .get('/api/patients')
          .expect(200);
        const me2 = (await as(colleague.token).get('/api/auth/me').expect(200))
          .body;
        expect(
          me2.organizations.find((o: { id: string }) => o.id === me.orgId)
            .requireTwoFactor,
        ).toBe(true);
        expect(
          (await as(colleague.token).get('/api/auth/2fa').expect(200)).body
            .requiredBy,
        ).toEqual([{ id: me.orgId, name: `Cabinet ${me.email}` }]);
      });

      it('stops a member from turning it off, until the clinic allows it', async () => {
        await forgetLastStep(me.userId);
        const refused = await as(me.token)
          .post('/api/auth/2fa/disable')
          .send({ password: 'another-password-2', code: code(secret) })
          .expect(409);
        expect(refused.body.code).toBe('two_factor_required_by_clinic');
        await as(me.token, me.orgId)
          .patch('/api/organizations/current')
          .send({ requireTwoFactor: false })
          .expect(200);

        await as(me.token)
          .post('/api/auth/2fa/disable')
          .send({ password: 'wrong-password', code: code(secret) })
          .expect(401);
        await as(me.token)
          .post('/api/auth/2fa/disable')
          .send({ password: 'another-password-2', code: codes[1] })
          .expect(204);
        expect(lastMailTo(me.email)!.subject).toContain('désactivée');
        expect(
          (await as(me.token).get('/api/auth/2fa').expect(200)).body.enabled,
        ).toBe(false);
        expect(
          await db
            .select()
            .from(recoveryCodes)
            .where(eq(recoveryCodes.userId, me.userId)),
        ).toEqual([]);
        expect(
          (await login(me.email, 'another-password-2').expect(200)).body
            .accessToken,
        ).toBeTruthy();
      });
    });
  });
});
