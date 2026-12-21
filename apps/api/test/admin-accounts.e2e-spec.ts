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
const { users } = await import('../src/db/schema.js');
const { MailService } = await import('../src/mail/mail.service.js');
type Db = import('../src/db/db.module.js').Db;

type Who = { token: string; orgId: string; userId: string };

describe('Accounts opened by the Taqrir team (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let mail: InstanceType<typeof MailService>;
  let admin: Who;
  let owner: Who;
  let clinicId: string;
  let categoryId: string;

  const bearer = (who: { token: string }) => ({
    Authorization: `Bearer ${who.token}`,
  });
  const tokenIn = (url: string) =>
    url.match(/\/reset-password\/([A-Za-z0-9_-]+)/)![1];

  async function signUp(email: string, kind = 'clinic'): Promise<Who> {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Test',
        lastName: 'Admin',
        profession: 'speech_therapy',
        organization: { name: `Cabinet ${email}`, kind },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    return {
      token: res.body.accessToken,
      orgId: res.body.user.organizations[0].id,
      userId: res.body.user.id,
    };
  }

  async function activate(welcomeUrl: string, email: string) {
    const token = tokenIn(welcomeUrl);
    expect(
      (await http.get(`/api/auth/reset-password/${token}`).expect(200)).body
        .email,
    ).toBe(email);
    await http
      .post('/api/auth/reset-password')
      .send({ token, password: 'my-own-password-1' })
      .expect(200);
    const login = await http
      .post('/api/auth/login')
      .send({ email, password: 'my-own-password-1' })
      .expect(200);
    return login.body.accessToken as string;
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
    admin = await signUp('staff.accounts@example.ma', 'solo_practice');
    await db
      .update(users)
      .set({ isPlatformAdmin: true })
      .where(eq(users.id, admin.userId));
    owner = await signUp('owner.accounts@example.ma');
    clinicId = owner.orgId;
    categoryId = (
      await http
        .post('/api/organizations/current/categories')
        .set(bearer(owner))
        .send({ name: 'Psychologie' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('is reserved to platform admins', async () => {
    await http
      .post('/api/admin/accounts')
      .set(bearer(owner))
      .send({})
      .expect(404);
    await http.get('/api/admin/organizations').set(bearer(owner)).expect(404);
  });

  it('opens an individual practice whose owner chooses their own password', async () => {
    const res = await http
      .post('/api/admin/accounts')
      .set(bearer(admin))
      .send({
        mode: 'organization',
        organization: {
          name: 'Cabinet Imane Chraibi',
          kind: 'solo_practice',
          city: 'Meknès',
        },
        person: {
          email: 'Imane.Chraibi@example.ma',
          firstName: 'Imane',
          lastName: 'Chraibi',
          profession: 'psychology',
        },
      })
      .expect(201);
    expect(res.body).toMatchObject({
      role: 'owner',
      existingAccount: false,
      emailSent: true,
    });
    const sent = mail.outbox
      .filter((m) => m.to === 'imane.chraibi@example.ma')
      .at(-1)!;
    expect(sent.subject).toBe('Votre compte Taqrir est prêt');
    expect(sent.text).toContain(tokenIn(res.body.welcomeUrl));

    // Nobody knows a password until she sets one.
    await http
      .post('/api/auth/login')
      .send({
        email: 'imane.chraibi@example.ma',
        password: 'correct-horse-battery',
      })
      .expect(401);
    const token = await activate(
      res.body.welcomeUrl,
      'imane.chraibi@example.ma',
    );
    const me = (
      await http.get('/api/auth/me').set(bearer({ token })).expect(200)
    ).body;
    expect(me.emailVerifiedAt).not.toBeNull();
    expect(me.access.status).toBe('phone_required');
    expect(me.organizations).toEqual([
      expect.objectContaining({
        name: 'Cabinet Imane Chraibi',
        kind: 'solo_practice',
        role: 'owner',
      }),
    ]);

    // Once used, the account takes « Mot de passe oublié » like any other.
    await http
      .post(`/api/admin/accounts/${res.body.userId}/welcome-link`)
      .set(bearer(admin))
      .expect(409);
  });

  it('opens a clinic, then adds a new member with a role and categories', async () => {
    const clinic = (
      await http
        .post('/api/admin/accounts')
        .set(bearer(admin))
        .send({
          mode: 'organization',
          organization: {
            name: 'Centre Al Amal',
            kind: 'center',
            city: 'Oujda',
          },
          person: {
            email: 'direction.alamal@example.ma',
            firstName: 'Karim',
            lastName: 'Ziani',
            profession: null,
          },
        })
        .expect(201)
    ).body;
    expect(clinic.role).toBe('owner');

    const list = (
      await http
        .get('/api/admin/organizations?search=Al Amal')
        .set(bearer(admin))
        .expect(200)
    ).body;
    expect(list).toEqual([
      expect.objectContaining({
        id: clinic.organizationId,
        kind: 'center',
        memberCount: 1,
      }),
    ]);

    const lead = (
      await http
        .post('/api/admin/accounts')
        .set(bearer(admin))
        .send({
          mode: 'member',
          organizationId: clinicId,
          role: 'practitioner',
          categories: [{ id: categoryId, lead: true }],
          person: {
            email: 'lead.psy@example.ma',
            firstName: 'Nadia',
            lastName: 'Fassi',
            profession: 'psychology',
          },
        })
        .expect(201)
    ).body;
    const detail = (
      await http
        .get(`/api/admin/organizations/${clinicId}`)
        .set(bearer(admin))
        .expect(200)
    ).body;
    expect(detail.categories).toEqual([
      { id: categoryId, name: 'Psychologie' },
    ]);
    expect(
      detail.members.find((m: { userId: string }) => m.userId === lead.userId),
    ).toMatchObject({
      role: 'practitioner',
      categories: [{ id: categoryId, lead: true }],
    });

    // A fresh link replaces the first one.
    const again = (
      await http
        .post(`/api/admin/accounts/${lead.userId}/welcome-link`)
        .set(bearer(admin))
        .expect(200)
    ).body;
    expect(
      (await http.get(`/api/auth/reset-password/${tokenIn(lead.welcomeUrl)}`))
        .status,
    ).toBeGreaterThanOrEqual(400);
    const token = await activate(again.welcomeUrl, 'lead.psy@example.ma');
    const me = (
      await http.get('/api/auth/me').set(bearer({ token })).expect(200)
    ).body;
    expect(me.organizations).toEqual([
      expect.objectContaining({ id: clinicId, role: 'practitioner' }),
    ]);
  });

  it('gives an existing account access to another clinic without touching it', async () => {
    const res = await http
      .post('/api/admin/accounts')
      .set(bearer(admin))
      .send({
        mode: 'member',
        organizationId: clinicId,
        role: 'admin',
        person: { email: 'staff.accounts@example.ma' },
      })
      .expect(201);
    expect(res.body).toMatchObject({
      existingAccount: true,
      welcomeUrl: null,
      userId: admin.userId,
    });
    expect(
      mail.outbox.filter((m) => m.to === 'staff.accounts@example.ma').at(-1)!
        .subject,
    ).toContain('Accès à');
    const login = await http
      .post('/api/auth/login')
      .send({
        email: 'staff.accounts@example.ma',
        password: 'correct-horse-battery',
      })
      .expect(200);
    expect(login.body.user.organizations).toHaveLength(2);

    await http
      .post('/api/admin/accounts')
      .set(bearer(admin))
      .send({
        mode: 'member',
        organizationId: clinicId,
        role: 'assistant',
        person: { email: 'staff.accounts@example.ma' },
      })
      .expect(409);
  });

  it('refuses incomplete or wrong requests', async () => {
    const names = await http
      .post('/api/admin/accounts')
      .set(bearer(admin))
      .send({
        mode: 'member',
        organizationId: clinicId,
        role: 'assistant',
        person: { email: 'nobody.yet@example.ma' },
      })
      .expect(400);
    expect(names.body.code).toBe('names_required');
    await http
      .post('/api/admin/accounts')
      .set(bearer(admin))
      .send({
        mode: 'member',
        organizationId: admin.orgId,
        role: 'practitioner',
        categories: [{ id: categoryId, lead: false }],
        person: {
          email: 'cross.clinic@example.ma',
          firstName: 'A',
          lastName: 'B',
        },
      })
      .expect(400);
    await http
      .post('/api/admin/accounts')
      .set(bearer(admin))
      .send({
        mode: 'member',
        organizationId: '01a00000-0000-7000-8000-000000000000',
        role: 'practitioner',
        person: { email: 'lost@example.ma', firstName: 'A', lastName: 'B' },
      })
      .expect(404);
    // Nothing was created along the way.
    const [ghost] = await db
      .select()
      .from(users)
      .where(eq(users.email, 'cross.clinic@example.ma'));
    expect(ghost).toBeUndefined();
  });
});
