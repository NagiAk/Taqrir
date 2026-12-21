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
const { invitations, memberships, users } = await import('../src/db/schema.js');
const { MailService } = await import('../src/mail/mail.service.js');
type Db = import('../src/db/db.module.js').Db;

type Account = { token: string; userId: string; orgId: string; email: string };

describe('Team & invitations (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let owner: Account;
  let outsider: Account;

  const as = (a: { token: string }, orgId?: string) => {
    const wrap = (r: request.Test) => {
      r.set('Authorization', `Bearer ${a.token}`);
      if (orgId) r.set('X-Organization-Id', orgId);
      return r;
    };
    return {
      get: (url: string) => wrap(http.get(url)),
      post: (url: string) => wrap(http.post(url)),
      patch: (url: string) => wrap(http.patch(url)),
      delete: (url: string) => wrap(http.delete(url)),
    };
  };
  const tokenOf = (url: string) => url.split('/invite/')[1];

  async function signUp(email: string, org: string): Promise<Account> {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Test',
        lastName: email.split('@')[0],
        profession: 'speech_therapy',
        organization: { name: org, kind: 'clinic' },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    // Inviting needs a confirmed address (covered in auth-security.e2e-spec.ts).
    await db
      .update(users)
      .set({ emailVerifiedAt: new Date() })
      .where(eq(users.id, res.body.user.id));
    return {
      token: res.body.accessToken,
      userId: res.body.user.id,
      orgId: res.body.user.organizations[0].id,
      email,
    };
  }

  async function invite(email: string, role: string, by: Account = owner) {
    const res = await as(by, owner.orgId)
      .post('/api/organizations/current/invitations')
      .send({ email, role })
      .expect(201);
    return res.body as {
      id: string;
      acceptUrl: string;
      email: string;
      role: string;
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
    http = request(app.getHttpServer());
    owner = await signUp('owner.team@example.ma', 'Centre Atlas');
    outsider = await signUp('outsider.team@example.ma', 'Autre cabinet');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('inviting', () => {
    it('creates a link to the web app and stores only a hash of the token', async () => {
      const inv = await invite(
        '  Nouvelle.Collegue@Example.MA ',
        'practitioner',
      );
      expect(inv).toMatchObject({
        email: 'nouvelle.collegue@example.ma',
        role: 'practitioner',
      });
      expect(inv.acceptUrl).toMatch(
        /^http:\/\/localhost:3000\/invite\/[A-Za-z0-9_-]{40,}$/,
      );
      const [row] = await db
        .select()
        .from(invitations)
        .where(eq(invitations.id, inv.id));
      expect(row.tokenHash).toHaveLength(64);
      expect(row.tokenHash).not.toBe(tokenOf(inv.acceptUrl));

      expect((inv as { emailSent?: boolean }).emailSent).toBe(true);
      const sent = app
        .get(MailService)
        .outbox.find((m) => m.to === 'nouvelle.collegue@example.ma')!;
      expect(sent.subject).toContain('Centre Atlas');
      expect(sent.text).toContain(inv.acceptUrl);
      expect(sent.html).toContain('praticien');
    });

    it('replaces the previous link when inviting the same address again', async () => {
      const first = await invite('twice@example.ma', 'assistant');
      const second = await invite('twice@example.ma', 'practitioner');
      const list = (
        await as(owner)
          .get('/api/organizations/current/invitations')
          .expect(200)
      ).body;
      expect(
        list.filter((i: { email: string }) => i.email === 'twice@example.ma'),
      ).toHaveLength(1);
      const old = await http
        .get(`/api/invitations/${tokenOf(first.acceptUrl)}`)
        .expect(200);
      expect(old.body.status).toBe('revoked');
      const current = await http
        .get(`/api/invitations/${tokenOf(second.acceptUrl)}`)
        .expect(200);
      expect(current.body).toMatchObject({
        status: 'pending',
        role: 'practitioner',
        organization: { name: 'Centre Atlas' },
      });
    });

    it('refuses to invite an existing member, an owner role, or from a non-manager', async () => {
      const res = await as(owner)
        .post('/api/organizations/current/invitations')
        .send({ email: owner.email, role: 'admin' })
        .expect(409);
      expect(res.body.code).toBe('already_member');
      await as(owner)
        .post('/api/organizations/current/invitations')
        .send({ email: 'x@example.ma', role: 'owner' })
        .expect(400);
      await as(outsider, owner.orgId)
        .post('/api/organizations/current/invitations')
        .send({ email: 'x@example.ma', role: 'assistant' })
        .expect(403);
    });

    it('returns 404 for unknown or malformed tokens', async () => {
      await http
        .get('/api/invitations/not-a-real-token-but-long-enough-1234')
        .expect(404);
      await http.get('/api/invitations/short').expect(404);
    });
  });

  describe('accepting', () => {
    it('creates an account from the link and joins the clinic only', async () => {
      const inv = await invite('new.practitioner@example.ma', 'practitioner');
      const lookup = await http
        .get(`/api/invitations/${tokenOf(inv.acceptUrl)}`)
        .expect(200);
      expect(lookup.body.hasAccount).toBe(false);

      const res = await http
        .post('/api/auth/register-invited')
        .send({
          token: tokenOf(inv.acceptUrl),
          password: 'another-strong-pass',
          phone: testPhone(),
          firstName: 'Hind',
          lastName: 'Alaoui',
          profession: 'psychology',
        })
        .expect(201);
      expect(res.headers['set-cookie']?.[0]).toContain('taqrir_rt=');
      expect(res.body.user.email).toBe('new.practitioner@example.ma');
      expect(res.body.user.organizations).toEqual([
        expect.objectContaining({ id: owner.orgId, role: 'practitioner' }),
      ]);

      const again = await http
        .post('/api/auth/register-invited')
        .send({
          token: tokenOf(inv.acceptUrl),
          password: 'another-strong-pass',
          phone: testPhone(),
          firstName: 'X',
          lastName: 'Y',
        })
        .expect(409);
      expect(again.body.code).toBe('account_exists');
    });

    it('lets an existing user accept while signed in, joining a second clinic', async () => {
      const inv = await invite(outsider.email, 'assistant');
      const lookup = await http
        .get(`/api/invitations/${tokenOf(inv.acceptUrl)}`)
        .expect(200);
      expect(lookup.body.hasAccount).toBe(true);

      await http
        .post(`/api/invitations/${tokenOf(inv.acceptUrl)}/accept`)
        .expect(401);
      const res = await as(outsider)
        .post(`/api/invitations/${tokenOf(inv.acceptUrl)}/accept`)
        .expect(200);
      expect(res.body).toEqual({
        organizationId: owner.orgId,
        role: 'assistant',
      });

      const me = await as(outsider).get('/api/auth/me').expect(200);
      expect(
        me.body.organizations.map((o: { id: string }) => o.id).sort(),
      ).toEqual([outsider.orgId, owner.orgId].sort());
      // Two clinics now: the header is required, and the assistant role applies in the new one.
      await as(outsider).get('/api/patients').expect(400);
      await as(outsider, owner.orgId).get('/api/sessions').expect(403);
      await as(outsider, outsider.orgId).get('/api/sessions').expect(200);
    });

    it('refuses an invitation meant for someone else, used, revoked or expired', async () => {
      const forOther = await invite('someone.else@example.ma', 'assistant');
      const mismatch = await as(outsider)
        .post(`/api/invitations/${tokenOf(forOther.acceptUrl)}/accept`)
        .expect(403);
      expect(mismatch.body.code).toBe('email_mismatch');

      const revoked = await invite('revoked@example.ma', 'assistant');
      await as(owner)
        .delete(`/api/organizations/current/invitations/${revoked.id}`)
        .expect(204);
      const r = await http
        .post('/api/auth/register-invited')
        .send({
          token: tokenOf(revoked.acceptUrl),
          password: 'another-strong-pass',
          phone: testPhone(),
          firstName: 'A',
          lastName: 'B',
        })
        .expect(410);
      expect(r.body.code).toBe('invitation_revoked');

      const expired = await invite('expired@example.ma', 'assistant');
      await db
        .update(invitations)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(invitations.id, expired.id));
      const e = await http
        .post('/api/auth/register-invited')
        .send({
          token: tokenOf(expired.acceptUrl),
          password: 'another-strong-pass',
          phone: testPhone(),
          firstName: 'A',
          lastName: 'B',
        })
        .expect(410);
      expect(e.body.code).toBe('invitation_expired');
    });
  });

  describe('managing members', () => {
    let admin: Account;
    let practitionerId: string;

    beforeAll(async () => {
      const inv = await invite('admin.team@example.ma', 'admin');
      const res = await http
        .post('/api/auth/register-invited')
        .send({
          token: tokenOf(inv.acceptUrl),
          password: 'another-strong-pass',
          phone: testPhone(),
          firstName: 'Admin',
          lastName: 'Team',
        })
        .expect(201);
      await confirmPhone(app, http, res.body.accessToken);
      admin = {
        token: res.body.accessToken,
        userId: res.body.user.id,
        orgId: owner.orgId,
        email: 'admin.team@example.ma',
      };
      const members = (
        await as(owner).get('/api/organizations/current/members').expect(200)
      ).body;
      practitionerId = members.find(
        (m: { email: string }) => m.email === 'new.practitioner@example.ma',
      ).userId;
    });

    it('lists members with their roles', async () => {
      const members = (
        await as(admin).get('/api/organizations/current/members').expect(200)
      ).body;
      expect(members.map((m: { role: string }) => m.role)).toEqual([
        'owner',
        'practitioner',
        'assistant',
        'admin',
      ]);
    });

    it('lets an admin change roles, but not touch owners or create owners', async () => {
      await as(admin)
        .patch(`/api/organizations/current/members/${practitionerId}`)
        .send({ role: 'assistant' })
        .expect(200);
      await as(admin)
        .patch(`/api/organizations/current/members/${practitionerId}`)
        .send({ role: 'owner' })
        .expect(403);
      await as(admin)
        .patch(`/api/organizations/current/members/${owner.userId}`)
        .send({ role: 'admin' })
        .expect(403);
      await as(admin)
        .delete(`/api/organizations/current/members/${owner.userId}`)
        .expect(403);
      await as(admin)
        .patch(`/api/organizations/current/members/${admin.userId}`)
        .send({ role: 'owner' })
        .expect(403);
    });

    it('never leaves a clinic without an owner', async () => {
      const leave = await as(owner)
        .delete(`/api/organizations/current/members/${owner.userId}`)
        .expect(409);
      expect(leave.body.code).toBe('last_owner');
      await as(owner)
        .patch(`/api/organizations/current/members/${admin.userId}`)
        .send({ role: 'owner' })
        .expect(200);
      await as(admin)
        .patch(`/api/organizations/current/members/${owner.userId}`)
        .send({ role: 'admin' })
        .expect(200);
      await as(admin)
        .patch(`/api/organizations/current/members/${owner.userId}`)
        .send({ role: 'owner' })
        .expect(200);
    });

    it('removes members immediately and lets anyone leave', async () => {
      await as(owner)
        .delete(`/api/organizations/current/members/${practitionerId}`)
        .expect(204);
      const [gone] = await db
        .select()
        .from(memberships)
        .where(eq(memberships.userId, practitionerId));
      expect(gone).toBeUndefined();

      await as(outsider, owner.orgId)
        .delete(`/api/organizations/current/members/${outsider.userId}`)
        .expect(204);
      await as(outsider, owner.orgId)
        .get('/api/organizations/current')
        .expect(403);
      await as(outsider).get('/api/patients').expect(200);
    });

    it('hides another clinic’s members', async () => {
      await as(outsider, owner.orgId)
        .get('/api/organizations/current/members')
        .expect(403);
    });
  });
});
