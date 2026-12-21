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
const { auditLogs, impersonations, users } =
  await import('../src/db/schema.js');
const { MailService } = await import('../src/mail/mail.service.js');
type Db = import('../src/db/db.module.js').Db;

type Who = { token: string; orgId: string; userId: string };

describe('Support access and platform statistics (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let mail: InstanceType<typeof MailService>;
  let admin: Who;
  let otherAdmin: Who;
  let user: Who;
  let support: { id: string; accessToken: string };

  const as = (token: string) => ({
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      http.post(url).set('Authorization', `Bearer ${token}`),
    patch: (url: string) =>
      http.patch(url).set('Authorization', `Bearer ${token}`),
  });

  async function signUp(email: string): Promise<Who> {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Leila',
        lastName: 'Support',
        profession: 'speech_therapy',
        organization: { name: `Cabinet ${email}`, kind: 'solo_practice' },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    return {
      token: res.body.accessToken,
      orgId: res.body.user.organizations[0].id,
      userId: res.body.user.id,
    };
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
    http = request(app.getHttpServer());
    admin = await signUp('staff.support@example.ma');
    otherAdmin = await signUp('staff.other@example.ma');
    for (const a of [admin, otherAdmin])
      await db
        .update(users)
        .set({ isPlatformAdmin: true })
        .where(eq(users.id, a.userId));
    user = await signUp('helped.user@example.ma');
  });

  afterAll(async () => {
    await app.close();
  });

  it('is reserved to platform admins, needs a reason, and never opens a staff account', async () => {
    await as(user.token)
      .post(`/api/admin/accounts/${admin.userId}/impersonate`)
      .send({ reason: 'Pour voir' })
      .expect(404);
    await as(admin.token)
      .post(`/api/admin/accounts/${user.userId}/impersonate`)
      .send({ reason: 'x' })
      .expect(400);
    await as(admin.token)
      .post(`/api/admin/accounts/${otherAdmin.userId}/impersonate`)
      .send({ reason: 'Vérifier son compte' })
      .expect(403);
    await as(admin.token)
      .post(`/api/admin/accounts/${admin.userId}/impersonate`)
      .send({ reason: 'Mon propre compte' })
      .expect(400);
  });

  it('opens the account, tells its owner, and logs what is done under the admin’s name', async () => {
    const res = await as(admin.token)
      .post(`/api/admin/accounts/${user.userId}/impersonate`)
      .send({ reason: 'Ticket : le compte rendu ne s’imprime pas' })
      .expect(200);
    support = res.body;
    expect(res.body).toMatchObject({
      emailSent: true,
      user: { id: user.userId },
    });
    const notice = mail.outbox
      .filter((m) => m.to === 'helped.user@example.ma')
      .at(-1)!;
    expect(notice.subject).toContain('accédé à votre compte');
    expect(notice.text).toContain('le compte rendu ne s’imprime pas');

    const me = (await as(support.accessToken).get('/api/auth/me').expect(200))
      .body;
    expect(me.id).toBe(user.userId);
    const current = (
      await as(support.accessToken).get('/api/auth/impersonation').expect(200)
    ).body;
    expect(current).toMatchObject({
      id: support.id,
      admin: { firstName: 'Leila' },
    });
    expect(
      (await as(user.token).get('/api/auth/impersonation').expect(200)).body,
    ).toEqual({});

    // A patient created meanwhile: the file's history says who really did it.
    const patient = (
      await as(support.accessToken)
        .post('/api/patients')
        .send({ firstName: 'Test', lastName: 'Support' })
        .expect(201)
    ).body.id;
    const log = (
      await as(user.token)
        .get(`/api/privacy/patients/${patient}/access-log`)
        .expect(200)
    ).body;
    expect(log.length).toBeGreaterThan(0);
    expect(log.every((e: { byTaqrirTeam: boolean }) => e.byTaqrirTeam)).toBe(
      true,
    );
    const [row] = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.entityId, patient));
    expect(row).toMatchObject({
      userId: user.userId,
      impersonatorId: admin.userId,
    });
    await as(user.token).get(`/api/patients/${patient}`).expect(200);
    const mine = (
      await as(user.token)
        .get(`/api/privacy/patients/${patient}/access-log`)
        .expect(200)
    ).body;
    expect(mine.some((e: { byTaqrirTeam: boolean }) => !e.byTaqrirTeam)).toBe(
      true,
    );
  });

  it('keeps the account’s security and the admin area out of reach', async () => {
    const t = support.accessToken;
    await as(t)
      .post('/api/auth/change-password')
      .send({ currentPassword: 'x', newPassword: 'whatever-1234' })
      .expect(403);
    await as(t).post('/api/auth/2fa/setup').send({}).expect(403);
    await as(t)
      .post('/api/auth/phone')
      .send({ phone: testPhone() })
      .expect(403);
    await as(t).patch('/api/auth/me').send({ firstName: 'Changé' }).expect(403);
    await as(t).get('/api/admin/accounts').expect(404);
    await as(t).get('/api/admin/stats').expect(404);
    await as(admin.token).get('/api/admin/stats').expect(200);
  });

  it('ends at once when the admin leaves, and is listed on the account', async () => {
    await as(support.accessToken)
      .post('/api/auth/impersonation/end')
      .expect(204);
    const after = await as(support.accessToken).get('/api/auth/me').expect(401);
    expect(after.body.code).toBe('impersonation_ended');

    const history = (
      await as(admin.token)
        .get(`/api/admin/accounts/${user.userId}/impersonations`)
        .expect(200)
    ).body;
    expect(history[0]).toMatchObject({
      id: support.id,
      admin: { firstName: 'Leila' },
    });
    expect(history[0].endedAt).not.toBeNull();
  });

  it('ends on its own after its time', async () => {
    const res = await as(admin.token)
      .post(`/api/admin/accounts/${user.userId}/impersonate`)
      .send({ reason: 'Vérifier la facture' })
      .expect(200);
    await as(res.body.accessToken).get('/api/auth/me').expect(200);
    await db
      .update(impersonations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(impersonations.id, res.body.id));
    await as(res.body.accessToken).get('/api/auth/me').expect(401);
  });

  it('gives the statistics page its figures', async () => {
    const stats = (await as(admin.token).get('/api/admin/stats').expect(200))
      .body;
    expect(stats.accounts.total).toBeGreaterThanOrEqual(1);
    expect(Object.keys(stats.accounts.byStatus).sort()).toEqual([
      'active',
      'expired',
      'phone_required',
      'suspended',
      'trial',
    ]);
    expect(stats.signupsByWeek).toHaveLength(12);
    expect(stats.signupsByWeek.at(-1).count).toBeGreaterThanOrEqual(1);
    expect(stats.revenue.byMonth).toHaveLength(12);
    expect(stats.usage.reportsFinalizedByMonth).toHaveLength(6);
    expect(stats.usage.patients).toBeGreaterThanOrEqual(1);
    // Staff accounts aren't customers.
    const listed = [...stats.trialsEnding, ...stats.renewalsDue].map(
      (r: { id: string }) => r.id,
    );
    expect(listed).not.toContain(admin.userId);
  });
});
