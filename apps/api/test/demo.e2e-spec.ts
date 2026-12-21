import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import request from 'supertest';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DB } = await import('../src/db/db.module.js');
const { DemoService } = await import('../src/demo/demo.service.js');
const { SmsService } = await import('../src/sms/sms.service.js');
const schema = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

describe('Demo clinic (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let userId: string;
  let organizationId: string;

  const as = () => ({
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      http.post(url).set('Authorization', `Bearer ${token}`),
  });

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

  it('says whether the demo is open', async () => {
    const res = await http.get('/api/demo').expect(200);
    expect(res.body).toEqual({ enabled: true });
  });

  it('opens a filled demo clinic and signs the visitor in', async () => {
    const res = await http.post('/api/demo').expect(201);
    expect(res.headers['set-cookie']?.[0]).toMatch(/^taqrir_rt=/);
    token = res.body.accessToken;
    userId = res.body.user.id;
    expect(res.body.user.email).toMatch(/@demo\.taqrir\.invalid$/);
    expect(res.body.user.access.status).toBe('trial');
    const org = res.body.user.organizations[0];
    organizationId = org.id;
    expect(org.demoExpiresAt).toBeTruthy();

    const patients = (await as().get('/api/patients').expect(200)).body;
    expect(
      patients.map((p: { firstName: string }) => p.firstName).sort(),
    ).toEqual(['Adam', 'Lina', 'Omar']);
    const adam = patients.find(
      (p: { firstName: string }) => p.firstName === 'Adam',
    );

    const sessions = (await as().get('/api/sessions').expect(200)).body;
    const done = sessions.find(
      (s: { status: string }) => s.status === 'completed',
    );
    expect(
      sessions.some((s: { status: string }) => s.status === 'in_progress'),
    ).toBe(true);
    const report = (
      await as().get(`/api/sessions/${done.id}/report`).expect(200)
    ).body;
    expect(report.status).toBe('finalized');

    const goals = (
      await as().get(`/api/therapy/goals?patientId=${adam.id}`).expect(200)
    ).body;
    expect(goals).toHaveLength(2);
    const invoices = (await as().get('/api/invoicing/invoices').expect(200))
      .body;
    const list = invoices.invoices;
    expect(list).toHaveLength(1);
    expect(list[0].number).toMatch(/^F-\d{4}-0001$/);
  });

  it('keeps everything inside the demo: no invitations, no text messages', async () => {
    await as()
      .post('/api/organizations/current/invitations')
      .send({ email: 'colleague@example.ma', role: 'practitioner' })
      .expect(403);

    const sms = app.get(SmsService);
    const before = sms.outbox.length;
    const patients = (await as().get('/api/patients').expect(200)).body;
    const adam = patients.find(
      (p: { firstName: string }) => p.firstName === 'Adam',
    );
    const detail = (await as().get(`/api/patients/${adam.id}`).expect(200))
      .body;
    const done = (await as().get('/api/sessions').expect(200)).body.find(
      (s: { status: string }) => s.status === 'completed',
    );
    const share = await as()
      .post('/api/shares')
      .send({
        kind: 'report',
        patientId: adam.id,
        sessionId: done.id,
        guardianId: detail.guardians[0].id,
        days: 7,
        sendSms: true,
      })
      .expect(201);
    expect(share.body.sms).toBe('demo');
    expect(sms.outbox.length).toBe(before);
  });

  it('erases an expired demo clinic and its practitioner, and nothing else', async () => {
    const demo = app.get(DemoService);
    await expect(demo.sweep(new Date())).resolves.toBe(0);

    // A real clinic is never touched, even if asked.
    const [real] = await db
      .select({ id: schema.organizations.id })
      .from(schema.organizations)
      .where(sql`demo_expires_at IS NULL`)
      .limit(1);
    if (real)
      await expect(demo.purge(real.id)).rejects.toThrow('Not a demo clinic');

    await expect(
      demo.sweep(new Date(Date.now() + 25 * 3_600_000)),
    ).resolves.toBeGreaterThanOrEqual(1);
    expect(
      await db
        .select()
        .from(schema.organizations)
        .where(eq(schema.organizations.id, organizationId)),
    ).toHaveLength(0);
    expect(
      await db.select().from(schema.users).where(eq(schema.users.id, userId)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(schema.patients)
        .where(eq(schema.patients.organizationId, organizationId)),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(schema.invoices)
        .where(eq(schema.invoices.organizationId, organizationId)),
    ).toHaveLength(0);
    // The visitor's access token outlives the clinic by a few minutes, but reaches nothing.
    expect((await as().get('/api/patients')).status).toBeGreaterThanOrEqual(
      400,
    );
  });
});
