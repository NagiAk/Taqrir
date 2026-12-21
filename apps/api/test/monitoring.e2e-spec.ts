import { Controller, Get, INestApplication, Param } from '@nestjs/common';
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
const { Public } = await import('../src/common/decorators.js');
const schema = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

/** A route that fails the way a bug would, mentioning personal data in its message. */
@Controller('boom')
class BoomController {
  @Public()
  @Get(':id')
  boom(@Param('id') id: string) {
    throw new TypeError(
      `Cannot read properties of undefined (patient ${id}, contact samira@example.ma, 0661234567)`,
    );
  }
}

describe('Monitoring: errors and health (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let adminToken: string;
  let userToken: string;
  const marker = `m${Date.now()}`;

  async function signUp(email: string) {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Omar',
        lastName: 'Tazi',
        profession: 'psychology',
        organization: { name: `Cabinet ${email}`, kind: 'solo_practice' },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    return res.body.accessToken as string;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [BoomController],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DB);
    http = request(app.getHttpServer());
    adminToken = await signUp(`errors.admin.${marker}@example.ma`);
    userToken = await signUp(`errors.user.${marker}@example.ma`);
    await db
      .update(schema.users)
      .set({ isPlatformAdmin: true })
      .where(eq(schema.users.email, `errors.admin.${marker}@example.ma`));
  });

  afterAll(async () => {
    await db
      .update(schema.users)
      .set({ isPlatformAdmin: false })
      .where(eq(schema.users.email, `errors.admin.${marker}@example.ma`));
    await app.close();
  });

  const adminList = async (status = 'open') =>
    (
      await http
        .get(`/api/admin/errors?status=${status}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)
    ).body as {
      id: string;
      message: string;
      route: string;
      count: number;
      source: string;
      stack: string;
    }[];
  const boomGroup = async (status = 'open') =>
    (await adminList(status)).find((e) => e.route === '/api/boom/:id');

  it('records a server error once per group, without personal data, and alerts the admins', async () => {
    const outbox = app.get(MailService).outbox;
    // Start clean if an earlier run left the group open.
    const old = await boomGroup();
    if (old)
      await http
        .post(`/api/admin/errors/${old.id}/resolve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(204);
    const before = outbox.length;

    const id = '01a28510-aaaa-7bbb-8ccc-123456789abc';
    const res = await http.get(`/api/boom/${id}`).expect(500);
    expect(res.body).toEqual({
      statusCode: 500,
      message: 'Internal server error',
    });
    await http
      .get('/api/boom/01a28510-dddd-7eee-8fff-abcdefabcdef')
      .expect(500);
    await new Promise((r) => setTimeout(r, 200));

    const group = (await boomGroup())!;
    expect(group).toMatchObject({ source: 'api', count: 2 });
    expect(group.message).toBe(
      'Cannot read properties of undefined (patient :id, contact <email>, <tel>)',
    );
    expect(group.message).not.toContain(id);
    expect(group.stack).toContain('test/monitoring.e2e-spec.ts');
    expect(group.stack).not.toMatch(/Users|SETUP|samira|[A-Z]:\//);

    const alerts = outbox
      .slice(before)
      .filter((m) => m.subject.includes('Nouvelle erreur'));
    expect(alerts.map((m) => m.to)).toContain(
      `errors.admin.${marker}@example.ma`,
    );
    expect(alerts.every((m) => !m.text.includes('samira'))).toBe(true);
    expect(
      outbox.slice(before).filter((m) => m.subject.includes('TypeError')),
    ).toHaveLength(alerts.length); // one alert, not one per occurrence

    await http
      .post(`/api/admin/errors/${group.id}/resolve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);
    expect(await boomGroup()).toBeUndefined();
    expect((await boomGroup('resolved'))?.id).toBe(group.id);
    const mid = outbox.length;
    await http.get(`/api/boom/${id}`).expect(500);
    await new Promise((r) => setTimeout(r, 200));
    expect((await boomGroup())?.count).toBe(3);
    expect(
      outbox.slice(mid).some((m) => m.subject.includes('résolue est revenue')),
    ).toBe(true);
  });

  it('takes browser errors without sign-in, path stripped of ids and query', async () => {
    await http
      .post('/api/monitoring/client-errors')
      .send({
        name: 'TypeError',
        message: `x is undefined ${marker}`,
        stack:
          'TypeError: x\n    at render (app/app/patients/[id]/page.js:10:5)',
        path: '/app/patients/01a28510-aaaa-7bbb-8ccc-123456789abc?tab=notes',
      })
      .expect(204);
    const group = (await adminList()).find(
      (e) =>
        e.message.includes(marker.replace(/\d+/g, '#').slice(0, 1)) &&
        e.message.startsWith('x is undefined'),
    )!;
    expect(group).toMatchObject({
      source: 'web',
      route: '/app/patients/:id',
    });
    await http
      .post('/api/monitoring/client-errors')
      .send({ message: 'x'.repeat(5000), path: '/' })
      .expect(400);
  });

  it('keeps the error list for Taqrir staff', async () => {
    await http
      .get('/api/admin/errors')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(404);
    await http.get('/api/admin/errors').expect(401);
  });

  it('answers the uptime monitor', async () => {
    const res = await http.get('/api/health').expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toMatchObject({
      status: 'ok',
      database: { ok: true },
      storage: { ok: true },
    });
    expect(res.body.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });
});
