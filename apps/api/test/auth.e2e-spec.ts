import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, eq, isNotNull } from 'drizzle-orm';
import request from 'supertest';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { AuthService } = await import('../src/auth/auth.service.js');
const { DB } = await import('../src/db/db.module.js');
const { auditLogs, memberships, refreshTokens } =
  await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

const PASSWORD = 'correct-horse-battery';

const registration = (email: string, orgName = 'Cabinet Atlas') => ({
  email,
  password: PASSWORD,
  phone: testPhone(),
  firstName: 'Salma',
  lastName: 'Bennani',
  profession: 'speech_therapy',
  organization: { name: orgName, kind: 'solo_practice', city: 'Rabat' },
});

function refreshCookie(res: request.Response): string | undefined {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find(
    (c) => c.startsWith('taqrir_rt=') && !c.startsWith('taqrir_rt=;'),
  );
  return cookie?.split(';')[0];
}

describe('Auth & organizations (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;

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

  it('health check reaches the database', async () => {
    const res = await http.get('/api/health').expect(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      database: { ok: true },
      storage: { ok: true },
    });
  });

  describe('register', () => {
    it('creates the user, their organization as owner, and a session', async () => {
      const res = await http
        .post('/api/auth/register')
        .send(registration('Salma@Example.ma'))
        .expect(201);

      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.user).toMatchObject({
        email: 'salma@example.ma',
        profession: 'speech_therapy',
        preferredLanguage: 'fr',
      });
      expect(res.body.user).not.toHaveProperty('passwordHash');
      expect(res.body.user.organizations).toHaveLength(1);
      expect(res.body.user.organizations[0]).toMatchObject({
        name: 'Cabinet Atlas',
        role: 'owner',
        country: 'MA',
      });

      const setCookie = (res.headers['set-cookie'] as unknown as string[]).join(
        ';',
      );
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('Path=/api/auth');
    });

    it('rejects a duplicate email regardless of case', async () => {
      await http
        .post('/api/auth/register')
        .send(registration('SALMA@example.ma'))
        .expect(409);
    });

    it('rejects invalid input with field-level issues', async () => {
      const res = await http
        .post('/api/auth/register')
        .send({
          ...registration('weak@example.ma'),
          password: 'short',
          profession: 'dentist',
        })
        .expect(400);
      const paths = res.body.issues.map((i: { path: string }) => i.path);
      expect(paths).toEqual(expect.arrayContaining(['password', 'profession']));
    });

    it('refuses a common password at sign-up, invitation and reset', async () => {
      const token = 'x'.repeat(43);
      for (const [url, body] of [
        [
          'register',
          { ...registration('weak@example.ma'), password: 'Azerty12345' },
        ],
        ['register-invited', { token, password: 'Azerty12345' }],
        ['reset-password', { token, password: 'Azerty12345' }],
      ] as const) {
        const res = await http.post(`/api/auth/${url}`).send(body).expect(400);
        expect(res.body.issues).toContainEqual({
          path: 'password',
          message: expect.stringContaining('trop courant'),
        });
      }
    });
  });

  describe('login', () => {
    it('gives the same 401 for a wrong password and an unknown email', async () => {
      const wrong = await http
        .post('/api/auth/login')
        .send({ email: 'salma@example.ma', password: 'wrong-password' })
        .expect(401);
      const unknown = await http
        .post('/api/auth/login')
        .send({ email: 'nobody@example.ma', password: 'wrong-password' })
        .expect(401);
      expect(wrong.body.message).toBe(unknown.body.message);
    });

    it('pauses an account guessed from many addresses, but not for its owner', async () => {
      const signedUp = await http
        .post('/api/auth/register')
        .send(registration('guessed@example.ma'))
        .expect(201);
      const userId = signedUp.body.user.id as string;
      const auth = app.get(AuthService);
      const login = (password: string, ip: string) =>
        auth.login(
          { email: 'guessed@example.ma', password },
          { ip, userAgent: null },
        );
      const fails = async (n: number) => {
        for (let i = 0; i < n; i++)
          await expect(login('wrong-password', `10.1.1.${i}`)).rejects.toThrow(
            'Invalid email or password',
          );
      };
      await fails(9);
      await login(PASSWORD, '10.2.2.2'); // still open, and now a known address
      await fails(1);
      await expect(login(PASSWORD, '10.3.3.3')).rejects.toMatchObject({
        response: { code: 'login_paused' },
      });
      await login(PASSWORD, '10.2.2.2');

      // An email without an account is paused the same way, so the pause reveals nothing.
      const unknown = (i: number) =>
        auth.login(
          { email: 'no-account@example.ma', password: 'wrong-password' },
          { ip: `10.4.4.${i}`, userAgent: null },
        );
      for (let i = 0; i < 10; i++)
        await expect(unknown(i)).rejects.toThrow('Invalid email or password');
      await expect(unknown(10)).rejects.toMatchObject({
        response: { code: 'login_paused' },
      });

      await db
        .update(auditLogs)
        .set({ createdAt: new Date(Date.now() - 16 * 60_000) })
        .where(eq(auditLogs.entityId, userId));
      await login(PASSWORD, '10.3.3.3');
    });

    it('logs in and records audit entries', async () => {
      const res = await http
        .post('/api/auth/login')
        .send({ email: ' Salma@example.ma ', password: PASSWORD })
        .expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(refreshCookie(res)).toBeDefined();

      const userId = res.body.user.id as string;
      const actions = (
        await db
          .select({ action: auditLogs.action })
          .from(auditLogs)
          .where(eq(auditLogs.userId, userId))
      ).map((r) => r.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          'auth.register',
          'auth.login',
          'auth.login_failed',
        ]),
      );
    });
  });

  describe('me', () => {
    it('requires an access token', async () => {
      await http.get('/api/auth/me').expect(401);
      await http
        .get('/api/auth/me')
        .set('Authorization', 'Bearer not-a-jwt')
        .expect(401);
    });

    it('returns the profile with a valid token', async () => {
      const login = await http
        .post('/api/auth/login')
        .send({ email: 'salma@example.ma', password: PASSWORD });
      const res = await http
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${login.body.accessToken}`)
        .expect(200);
      expect(res.body.email).toBe('salma@example.ma');
    });
  });

  describe('refresh tokens', () => {
    const loginCookie = async () => {
      const login = await http
        .post('/api/auth/login')
        .send({ email: 'salma@example.ma', password: PASSWORD });
      return {
        cookie: refreshCookie(login)!,
        userId: login.body.user.id as string,
      };
    };
    const refresh = (cookie: string) =>
      http.post('/api/auth/refresh').set('Cookie', cookie);
    const auditCount = async (action: string, userId: string) =>
      (
        await db
          .select({ action: auditLogs.action })
          .from(auditLogs)
          .where(
            and(eq(auditLogs.action, action), eq(auditLogs.userId, userId)),
          )
      ).length;

    it('rotates the refresh token on every use', async () => {
      const { cookie: a } = await loginCookie();
      const res = await refresh(a).expect(200);
      const b = refreshCookie(res)!;
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(b).toBeDefined();
      expect(b).not.toBe(a);
    });

    it('recovers when the reply carrying the new token was lost', async () => {
      const { cookie: a, userId } = await loginCookie();
      const lost = refreshCookie(await refresh(a).expect(200))!; // the client never receives this

      // The client retries with the token it still has: it gets a fresh one, not a lockout.
      const c = refreshCookie(await refresh(a).expect(200))!;
      expect(c).not.toBe(lost);
      const d = refreshCookie(await refresh(c).expect(200))!;
      expect(d).toBeDefined();
      expect(
        await auditCount('auth.refresh_recovered', userId),
      ).toBeGreaterThan(0);

      // Only a thief could hold the lost token: presenting it revokes the whole family.
      await refresh(lost).expect(401);
      await refresh(d).expect(401);
    });

    it('treats two tabs refreshing at once as a race, not a theft', async () => {
      const { cookie: a } = await loginCookie();
      const b = refreshCookie(await refresh(a).expect(200))!;
      const c = refreshCookie(await refresh(b).expect(200))!; // tab 1 already used b

      const raced = await refresh(a).expect(401); // tab 2 still sends a
      expect(raced.body.code).toBe('refresh_race');
      expect(raced.headers['set-cookie']).toBeUndefined(); // the browser keeps tab 1's cookie
      await refresh(c).expect(200);
    });

    it('revokes every session when a used token comes back after the grace window', async () => {
      const { cookie: a, userId } = await loginCookie();
      const b = refreshCookie(await refresh(a).expect(200))!;
      const c = refreshCookie(await refresh(b).expect(200))!;

      await db
        .update(refreshTokens)
        .set({ revokedAt: new Date(Date.now() - 60_000) })
        .where(
          and(
            eq(refreshTokens.userId, userId),
            isNotNull(refreshTokens.revokedAt),
          ),
        );
      await refresh(a).expect(401);
      await refresh(c).expect(401);
      expect(
        await auditCount('auth.refresh_token_reused', userId),
      ).toBeGreaterThan(0);
    });

    it('rejects a refresh without a cookie', async () => {
      await http.post('/api/auth/refresh').expect(401);
    });

    it('logout revokes the session', async () => {
      const login = await http
        .post('/api/auth/login')
        .send({ email: 'salma@example.ma', password: PASSWORD });
      const cookie = refreshCookie(login)!;
      await http.post('/api/auth/logout').set('Cookie', cookie).expect(204);
      await http.post('/api/auth/refresh').set('Cookie', cookie).expect(401);
    });
  });

  describe('organizations', () => {
    let ownerToken: string;
    let ownerOrgId: string;
    let otherToken: string;
    let otherUserId: string;
    let otherOrgId: string;

    beforeAll(async () => {
      const owner = await http
        .post('/api/auth/login')
        .send({ email: 'salma@example.ma', password: PASSWORD });
      ownerToken = owner.body.accessToken;
      ownerOrgId = owner.body.user.organizations[0].id;

      const other = await http
        .post('/api/auth/register')
        .send(registration('youssef@example.ma', 'Centre Nour'))
        .expect(201);
      otherToken = other.body.accessToken;
      otherUserId = other.body.user.id;
      otherOrgId = other.body.user.organizations[0].id;
      // Clinic data needs a confirmed mobile number (covered in access.e2e-spec.ts).
      await confirmPhone(app, http, ownerToken);
      await confirmPhone(app, http, otherToken);
    });

    it('uses the only organization when no header is sent', async () => {
      const res = await http
        .get('/api/organizations/current')
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);
      expect(res.body).toMatchObject({ id: ownerOrgId, role: 'owner' });
    });

    it("refuses access to another clinic's organization", async () => {
      await http
        .get('/api/organizations/current')
        .set('Authorization', `Bearer ${ownerToken}`)
        .set('X-Organization-Id', otherOrgId)
        .expect(403);
    });

    it('lets the owner update the organization and audits it', async () => {
      const res = await http
        .patch('/api/organizations/current')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ city: 'Casablanca', defaultReportLanguage: 'ar' })
        .expect(200);
      expect(res.body).toMatchObject({
        city: 'Casablanca',
        defaultReportLanguage: 'ar',
      });

      const [entry] = await db
        .select({ action: auditLogs.action })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.action, 'organization.update'),
            eq(auditLogs.entityId, ownerOrgId),
          ),
        );
      expect(entry).toBeDefined();
    });

    it('rejects unknown fields on update', async () => {
      await http
        .patch('/api/organizations/current')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ country: 'FR' })
        .expect(400);
    });

    it('stores letterhead details and validates them', async () => {
      const res = await http
        .patch('/api/organizations/current')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          address: '12 rue Oued Ziz, Agdal',
          phone: '+212 537 00 00 00',
          email: 'contact@cabinet.ma',
        })
        .expect(200);
      expect(res.body).toMatchObject({
        address: '12 rue Oued Ziz, Agdal',
        phone: '+212 537 00 00 00',
        email: 'contact@cabinet.ma',
      });

      const bad = await http
        .patch('/api/organizations/current')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ phone: 'call me', email: 'nope' })
        .expect(400);
      expect(
        bad.body.issues.map((i: { path: string }) => i.path).sort(),
      ).toEqual(['email', 'phone']);
    });

    it('lets a user update their own profile, and nothing else', async () => {
      const res = await http
        .patch('/api/auth/me')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ professionalTitle: 'Orthophoniste diplômée' })
        .expect(200);
      expect(res.body).toMatchObject({
        professionalTitle: 'Orthophoniste diplômée',
      });

      await http
        .patch('/api/auth/me')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ phone: '0612345678' })
        .expect(400);

      await http
        .patch('/api/auth/me')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ email: 'x@y.ma' })
        .expect(400);
      await http
        .patch('/api/auth/me')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ isPlatformAdmin: true })
        .expect(400);
      await http.patch('/api/auth/me').send({ firstName: 'X' }).expect(401);
    });

    describe('when a user belongs to two organizations', () => {
      beforeAll(async () => {
        await db.insert(memberships).values({
          organizationId: ownerOrgId,
          userId: otherUserId,
          role: 'assistant',
        });
      });

      it('requires the X-Organization-Id header', async () => {
        await http
          .get('/api/organizations/current')
          .set('Authorization', `Bearer ${otherToken}`)
          .expect(400);
      });

      it('lists both organizations with the right roles', async () => {
        const res = await http
          .get('/api/organizations')
          .set('Authorization', `Bearer ${otherToken}`)
          .expect(200);
        const roles = Object.fromEntries(
          res.body.map((o: { id: string; role: string }) => [o.id, o.role]),
        );
        expect(roles).toEqual({
          [otherOrgId]: 'owner',
          [ownerOrgId]: 'assistant',
        });
      });

      it('lets an assistant read but not update the organization', async () => {
        await http
          .get('/api/organizations/current')
          .set('Authorization', `Bearer ${otherToken}`)
          .set('X-Organization-Id', ownerOrgId)
          .expect(200);
        await http
          .patch('/api/organizations/current')
          .set('Authorization', `Bearer ${otherToken}`)
          .set('X-Organization-Id', ownerOrgId)
          .send({ name: 'Hijacked' })
          .expect(403);
      });
    });
  });
});
