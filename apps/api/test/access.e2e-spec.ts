import { HttpException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { lastSmsCode, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { PhoneVerificationService } =
  await import('../src/access/phone-verification.service.js');
const { DB } = await import('../src/db/db.module.js');
const { users } = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

type Account = { token: string; userId: string; orgId: string; phone: string };

const DAY = 24 * 3600 * 1000;

describe('Phone check, trial and paid access (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;

  const bearer = (a: { token: string }) => ({
    Authorization: `Bearer ${a.token}`,
  });
  const me = async (a: Account) =>
    (await http.get('/api/auth/me').set(bearer(a)).expect(200)).body;
  const patients = (a: Account) => http.get('/api/patients').set(bearer(a));

  async function signUp(email: string, phone = testPhone()): Promise<Account> {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone,
        firstName: 'Nora',
        lastName: 'Fassi',
        profession: 'psychology',
        organization: { name: `Cabinet ${email}`, kind: 'solo_practice' },
      })
      .expect(201);
    return {
      token: res.body.accessToken,
      userId: res.body.user.id,
      orgId: res.body.user.organizations[0].id,
      phone: res.body.user.phone,
    };
  }

  async function confirm(a: Account) {
    const code = await lastSmsCode(app, (await me(a)).phone);
    return (
      await http
        .post('/api/auth/phone/verify')
        .set(bearer(a))
        .send({ code })
        .expect(200)
    ).body;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DB);
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
  });

  describe('sign-up', () => {
    it('needs a Moroccan mobile number and stores it normalized', async () => {
      const base = {
        email: 'bad.phone@example.ma',
        password: 'correct-horse-battery',
        firstName: 'Amal',
        lastName: 'Berrada',
        profession: 'psychology',
        organization: { name: 'X', kind: 'solo_practice' },
      };
      for (const phone of [undefined, '12345', '+33612345678', '0512345678']) {
        const res = await http
          .post('/api/auth/register')
          .send({ ...base, phone })
          .expect(400);
        expect(res.body.issues.map((i: { path: string }) => i.path)).toContain(
          'phone',
        );
      }
      const a = await signUp('normalized@example.ma', '07 61 23 45 67');
      expect(a.phone).toBe('+212761234567');
    });
  });

  describe('confirming the number', () => {
    let nora: Account;

    beforeAll(async () => {
      nora = await signUp('nora@example.ma');
    });

    it('keeps clinic data closed until the number is confirmed', async () => {
      expect((await me(nora)).access).toMatchObject({
        status: 'phone_required',
        trialEndsAt: null,
      });
      const res = await patients(nora).expect(403);
      expect(res.body.code).toBe('phone_unverified');
      // Account routes still work, so the user can confirm or sign out.
      await http.get('/api/organizations').set(bearer(nora)).expect(200);
    });

    it('refuses a wrong code, then starts a 14-day trial with the right one', async () => {
      const code = await lastSmsCode(app, nora.phone);
      const wrong = code === '000000' ? '111111' : '000000';
      const bad = await http
        .post('/api/auth/phone/verify')
        .set(bearer(nora))
        .send({ code: wrong })
        .expect(400);
      expect(bad.body.code).toBe('invalid_code');

      const ok = await http
        .post('/api/auth/phone/verify')
        .set(bearer(nora))
        .send({ code })
        .expect(200);
      expect(ok.body.startedTrial).toBe(true);
      expect(ok.body.user.access).toMatchObject({
        status: 'trial',
        daysLeft: 14,
      });
      expect(ok.body.user.phoneVerifiedAt).toEqual(expect.any(String));
      await patients(nora).expect(200);
    });

    it('limits how often codes are sent', async () => {
      const other = await signUp('rate@example.ma');
      await lastSmsCode(app, other.phone);
      const res = await http
        .post('/api/auth/phone')
        .set(bearer(other))
        .send({})
        .expect(429);
      expect(res.body.code).toBe('too_soon');
    });

    it('locks a code after 5 wrong tries', async () => {
      const other = await signUp('tries@example.ma');
      const code = await lastSmsCode(app, other.phone);
      const wrong = code === '000000' ? '111111' : '000000';
      for (let i = 0; i < 5; i++)
        await http
          .post('/api/auth/phone/verify')
          .set(bearer(other))
          .send({ code: wrong })
          .expect(400);
      const res = await http
        .post('/api/auth/phone/verify')
        .set(bearer(other))
        .send({ code })
        .expect(429);
      expect(res.body.code).toBe('too_many_attempts');
    });

    it('locks a code after 5 wrong tries sent at the same moment', async () => {
      const other = await signUp('burst@example.ma');
      const code = await lastSmsCode(app, other.phone);
      const wrong = code === '000000' ? '111111' : '000000';
      const phones = app.get(PhoneVerificationService);
      const client = { ip: null, userAgent: null };
      const results = await Promise.allSettled(
        Array.from({ length: 12 }, () =>
          phones.verify(other.userId, wrong, client),
        ),
      );
      expect(
        results.filter(
          (r) =>
            r.status === 'rejected' &&
            (r.reason as HttpException).getStatus() === 400,
        ),
      ).toHaveLength(5);
      await expect(
        phones.verify(other.userId, code, client),
      ).rejects.toMatchObject({ response: { code: 'too_many_attempts' } });
    });

    it('gives each number to one account only, so a trial cannot be restarted', async () => {
      const dup = await http.post('/api/auth/register').send({
        email: 'again@example.ma',
        password: 'correct-horse-battery',
        phone: nora.phone,
        firstName: 'Amal',
        lastName: 'Berrada',
        profession: 'psychology',
        organization: { name: 'Cabinet Y', kind: 'solo_practice' },
      });
      expect(dup.status).toBe(409);
      expect(dup.body).toMatchObject({ code: 'phone_in_use' });

      const other = await signUp('other.number@example.ma');
      await db
        .update(users)
        .set({ phone: null })
        .where(eq(users.id, other.userId));
      const res = await http
        .post('/api/auth/phone')
        .set(bearer(other))
        .send({ phone: nora.phone })
        .expect(409);
      expect(res.body.code).toBe('phone_in_use');
    });

    it('changes a confirmed number without restarting the trial', async () => {
      const before = (await me(nora)).access.trialEndsAt;
      await db
        .update(users)
        .set({ trialEndsAt: new Date(Date.now() + 5 * DAY) })
        .where(eq(users.id, nora.userId));
      const trialEnd = (await me(nora)).access.trialEndsAt;
      expect(trialEnd).not.toBe(before);

      const fresh = testPhone();
      const { phoneVerifications } = await import('../src/db/schema.js');
      await db
        .delete(phoneVerifications)
        .where(eq(phoneVerifications.userId, nora.userId));
      const sent = await http
        .post('/api/auth/phone')
        .set(bearer(nora))
        .send({ phone: fresh })
        .expect(200);
      expect((await me(nora)).phone).toBe(nora.phone);

      const code = await lastSmsCode(app, sent.body.phone);
      const res = await http
        .post('/api/auth/phone/verify')
        .set(bearer(nora))
        .send({ code })
        .expect(200);
      expect(res.body.startedTrial).toBe(false);
      expect(res.body.user.phone).toBe(sent.body.phone);
      expect(res.body.user.access.trialEndsAt).toBe(trialEnd);
      nora.phone = sent.body.phone;
    });
  });

  describe('after the trial', () => {
    let karim: Account;
    let admin: Account;

    beforeAll(async () => {
      karim = await signUp('karim.trial@example.ma');
      await confirm(karim);
      admin = await signUp('staff@taqrir.test');
      await db
        .update(users)
        .set({ isPlatformAdmin: true })
        .where(eq(users.id, admin.userId));
    });

    it('closes clinic data when the trial ends, and records the status', async () => {
      await db
        .update(users)
        .set({ trialEndsAt: new Date(Date.now() - 1000) })
        .where(eq(users.id, karim.userId));
      const res = await patients(karim).expect(403);
      expect(res.body).toMatchObject({
        code: 'access_expired',
        access: { status: 'expired' },
      });
      const [row] = await db
        .select({ status: users.accessStatus })
        .from(users)
        .where(eq(users.id, karim.userId));
      expect(row.status).toBe('expired');
      // They can still sign in and see where they stand.
      expect((await me(karim)).access.status).toBe('expired');
    });

    it('hides the admin area from everyone but platform staff', async () => {
      await http.get('/api/admin/accounts').set(bearer(karim)).expect(404);
      const list = (
        await http
          .get('/api/admin/accounts?status=expired&search=karim.trial')
          .set(bearer(admin))
          .expect(200)
      ).body;
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        email: 'karim.trial@example.ma',
        access: { status: 'expired' },
        clinics: 'Cabinet karim.trial@example.ma',
      });
    });

    it('opens a paid period on a recorded payment, and a second one extends it', async () => {
      const first = await http
        .post(`/api/admin/accounts/${karim.userId}/activate`)
        .set(bearer(admin))
        .send({
          months: 1,
          amountMad: 299,
          method: 'bank_transfer',
          reference: 'VIR-0001',
        })
        .expect(200);
      expect(first.body.access.status).toBe('active');
      await patients(karim).expect(200);

      const second = await http
        .post(`/api/admin/accounts/${karim.userId}/activate`)
        .set(bearer(admin))
        .send({ months: 12, amountMad: 2990, method: 'cash' })
        .expect(200);
      const months =
        (new Date(second.body.paidUntil).getTime() - Date.now()) / (30.4 * DAY);
      expect(months).toBeGreaterThan(12.5);
      expect(months).toBeLessThan(13.5);

      const history = (
        await http
          .get(`/api/admin/accounts/${karim.userId}/history`)
          .set(bearer(admin))
          .expect(200)
      ).body;
      expect(
        history.map((h: { amountMadCents: number; method: string }) => [
          h.amountMadCents,
          h.method,
        ]),
      ).toEqual([
        [299000, 'cash'],
        [29900, 'bank_transfer'],
      ]);
      await http
        .post(`/api/admin/accounts/${karim.userId}/activate`)
        .set(bearer(admin))
        .send({ months: 0, amountMad: 1, method: 'cash' })
        .expect(400);
    });

    it('asks before recording the same payment twice, and can cancel the extra one', async () => {
      const url = `/api/admin/accounts/${karim.userId}`;
      const pay = (extra: object = {}) =>
        http
          .post(`${url}/activate`)
          .set(bearer(admin))
          .send({ months: 1, amountMad: 150, method: 'cheque', ...extra });
      const periods = async () =>
        (await http.get(`${url}/history`).set(bearer(admin)).expect(200))
          .body as { id: string; status: string }[];
      const cancel = (id: string) =>
        http.post(`${url}/periods/${id}/cancel`).set(bearer(admin));

      const before = await periods();
      // A retry sent at the same moment: one goes through.
      const both = await Promise.all([pay(), pay()]);
      expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
      const once = both.find((r) => r.status === 200)!.body.paidUntil;
      expect((await pay().expect(409)).body.code).toBe('duplicate_payment');
      expect(await periods()).toHaveLength(before.length + 1);
      const first = (await periods())[0]!.id;

      await pay({ allowDuplicate: true }).expect(200);
      await pay({ reference: 'CHQ-1' }).expect(409);
      const extra = (await periods())[0]!.id;
      expect((await cancel(first).expect(409)).body.code).toBe(
        'not_latest_period',
      );
      expect((await cancel(extra).expect(200)).body.paidUntil).toBe(once);
      await cancel(extra).expect(404);
      expect((await periods())[0]).toMatchObject({
        id: extra,
        status: 'cancelled',
      });
      await http
        .post(`${url}/periods/${first}/cancel`)
        .set(bearer(karim))
        .expect(404);
      await cancel(first).expect(200);
    });

    it('extends trials and suspends accounts', async () => {
      const late = await signUp('late@example.ma');
      await confirm(late);
      await db
        .update(users)
        .set({ trialEndsAt: new Date(Date.now() - DAY) })
        .where(eq(users.id, late.userId));
      const ext = await http
        .post(`/api/admin/accounts/${late.userId}/trial`)
        .set(bearer(admin))
        .send({ days: 7 })
        .expect(200);
      expect(ext.body.access).toMatchObject({ status: 'trial', daysLeft: 7 });

      await http
        .post(`/api/admin/accounts/${late.userId}/suspend`)
        .set(bearer(admin))
        .send({ suspended: true })
        .expect(200);
      expect((await patients(late).expect(403)).body.code).toBe(
        'account_suspended',
      );
      await http
        .post(`/api/admin/accounts/${late.userId}/suspend`)
        .set(bearer(admin))
        .send({ suspended: false })
        .expect(200);
      await patients(late).expect(200);
      await http
        .post(`/api/admin/accounts/${admin.userId}/suspend`)
        .set(bearer(admin))
        .send({ suspended: true })
        .expect(400);
    });
  });
});
