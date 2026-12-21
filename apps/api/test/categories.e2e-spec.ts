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
const { categoryMembers, memberships } = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

type Account = { token: string; userId: string; orgId: string };
type Category = {
  id: string;
  name: string;
  patientCount: number;
  templateCount: number;
  members: { userId: string; isLead: boolean }[];
};

describe('Categories (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  // owner: clinic owner · lead: leads Orthophonie · member: in Orthophonie · psy: in Psychologie
  let owner: Account;
  let lead: Account;
  let member: Account;
  let psy: Account;
  let ortho: string;
  let psycho: string;

  const as = (a: Account) => {
    const wrap = (r: request.Test) =>
      r
        .set('Authorization', `Bearer ${a.token}`)
        .set('X-Organization-Id', owner.orgId);
    return {
      get: (url: string) => wrap(http.get(url)),
      post: (url: string) => wrap(http.post(url)),
      put: (url: string) => wrap(http.put(url)),
      patch: (url: string) => wrap(http.patch(url)),
      delete: (url: string) => wrap(http.delete(url)),
    };
  };
  const cats = '/api/organizations/current/categories';

  async function signUp(email: string): Promise<Account> {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Test',
        lastName: email.split('@')[0],
        profession: 'speech_therapy',
        organization: { name: `Cabinet ${email}`, kind: 'clinic' },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    return {
      token: res.body.accessToken,
      userId: res.body.user.id,
      orgId: res.body.user.organizations[0].id,
    };
  }

  const newPatient = (by: Account, firstName: string, categoryIds?: string[]) =>
    as(by)
      .post('/api/patients')
      .send({
        firstName,
        lastName: 'Alaoui',
        birthDate: '1990-04-02',
        ...(categoryIds ? { categoryIds } : {}),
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

    owner = await signUp('cat.owner@example.ma');
    lead = await signUp('cat.lead@example.ma');
    member = await signUp('cat.member@example.ma');
    psy = await signUp('cat.psy@example.ma');
    for (const a of [lead, member, psy]) {
      await db.insert(memberships).values({
        organizationId: owner.orgId,
        userId: a.userId,
        role: 'practitioner',
      });
    }
  });

  afterAll(async () => {
    await app.close();
  });

  it('lets only owners and admins create categories', async () => {
    await as(member).post(cats).send({ name: 'Orthophonie' }).expect(403);
    ortho = (
      await as(owner).post(cats).send({ name: 'Orthophonie' }).expect(201)
    ).body.id;
    psycho = (
      await as(owner).post(cats).send({ name: 'Psychologie' }).expect(201)
    ).body.id;
    expect(
      (await as(owner).post(cats).send({ name: 'Orthophonie' }).expect(409))
        .body.code,
    ).toBe('category_exists');
    await as(owner)
      .patch(`${cats}/${psycho}`)
      .send({ name: 'Psychologie clinique' })
      .expect(200);
  });

  it('assigns members and leads; leads manage their own members only', async () => {
    await as(owner)
      .put(`${cats}/${ortho}/members/${lead.userId}`)
      .send({ isLead: true })
      .expect(200);
    await as(owner)
      .put(`${cats}/${psycho}/members/${psy.userId}`)
      .send({})
      .expect(200);

    // A lead adds members to their category, but doesn't appoint leads or touch others.
    await as(lead)
      .put(`${cats}/${ortho}/members/${member.userId}`)
      .send({})
      .expect(200);
    expect(
      (
        await as(lead)
          .put(`${cats}/${ortho}/members/${member.userId}`)
          .send({ isLead: true })
          .expect(403)
      ).body.code,
    ).toBe('not_clinic_admin');
    expect(
      (
        await as(lead)
          .put(`${cats}/${psycho}/members/${member.userId}`)
          .send({})
          .expect(403)
      ).body.code,
    ).toBe('not_category_lead');
    await as(member)
      .put(`${cats}/${ortho}/members/${psy.userId}`)
      .send({})
      .expect(403);
    await as(owner)
      .put(
        `${cats}/${ortho}/members/${(await signUp('cat.outsider@example.ma')).userId}`,
      )
      .send({})
      .expect(404);
    await as(lead)
      .put(`${cats}/${ortho}/members/${psy.userId}`)
      .send({})
      .expect(200);
    await as(lead).delete(`${cats}/${ortho}/members/${psy.userId}`).expect(200);

    const list = (await as(member).get(cats).expect(200)).body as Category[];
    expect(list.map((c) => c.name)).toEqual([
      'Orthophonie',
      'Psychologie clinique',
    ]);
    expect(list[0].members.map((m) => [m.userId, m.isLead])).toEqual([
      [lead.userId, true],
      [member.userId, false],
    ]);
  });

  let shared: string;
  let orthoPatient: string;
  let psyPatient: string;

  it('scopes patients: own categories, plus those with no category', async () => {
    shared = (await newPatient(owner, 'Commun').expect(201)).body.id;
    const created = (await newPatient(member, 'Ortho').expect(201)).body;
    orthoPatient = created.id;
    expect(created.categories).toEqual([{ id: ortho, name: 'Orthophonie' }]);
    psyPatient = (await newPatient(owner, 'Psy', [psycho]).expect(201)).body.id;
    expect(
      (await newPatient(member, 'Ailleurs', [psycho]).expect(403)).body.code,
    ).toBe('not_in_category');

    const names = async (a: Account) =>
      (
        (await as(a).get('/api/patients').expect(200)).body as {
          firstName: string;
        }[]
      )
        .map((p) => p.firstName)
        .sort();
    expect(await names(owner)).toEqual(['Commun', 'Ortho', 'Psy']);
    expect(await names(member)).toEqual(['Commun', 'Ortho']);
    expect(await names(lead)).toEqual(['Commun', 'Ortho']);
    expect(await names(psy)).toEqual(['Commun', 'Psy']);
    await as(psy).get(`/api/patients/${shared}`).expect(200);
    await as(psy).get(`/api/patients/${orthoPatient}`).expect(404);
    await as(member).get(`/api/patients/${psyPatient}`).expect(404);
    await as(member)
      .patch(`/api/patients/${psyPatient}`)
      .send({ firstName: 'X' })
      .expect(404);

    const filtered = (
      await as(owner).get(`/api/patients?categoryId=${psycho}`).expect(200)
    ).body;
    expect(filtered.map((p: { id: string }) => p.id)).toEqual([psyPatient]);
  });

  it('hides sessions of patients outside your categories', async () => {
    await as(owner)
      .post(`/api/patients/${psyPatient}/consents`)
      .send({
        type: 'data_processing',
        grantedBy: 'patient',
        method: 'paper_signed',
      })
      .expect(201);
    const templates = await as(owner)
      .get('/api/templates?profession=psychology')
      .expect(200);
    const session = (
      await as(owner)
        .post('/api/sessions')
        .send({
          patientId: psyPatient,
          templateId: templates.body[0].id,
          kind: 'initial_assessment',
          spokenLanguages: ['fr'],
        })
        .expect(201)
    ).body;
    await as(member).get(`/api/sessions/${session.id}`).expect(404);
    await as(member).get(`/api/sessions/${session.id}/report`).expect(404);
    await as(member).get(`/api/sessions/${session.id}/recordings`).expect(404);
    expect((await as(member).get('/api/sessions').expect(200)).body).toEqual(
      [],
    );
    await as(psy).get(`/api/sessions/${session.id}`).expect(200);
    await as(member)
      .post('/api/sessions')
      .send({
        patientId: psyPatient,
        templateId: templates.body[0].id,
        kind: 'follow_up',
        spokenLanguages: ['fr'],
      })
      .expect(404);
  });

  it('lets leads re-file patients within their categories only', async () => {
    await as(member)
      .put(`/api/patients/${orthoPatient}/categories`)
      .send({ categoryIds: [ortho, psycho] })
      .expect(403);
    expect(
      (
        await as(lead)
          .put(`/api/patients/${orthoPatient}/categories`)
          .send({ categoryIds: [ortho, psycho] })
          .expect(403)
      ).body.code,
    ).toBe('not_category_lead');
    expect(
      (
        await as(lead)
          .put(`/api/patients/${orthoPatient}/categories`)
          .send({ categoryIds: [] })
          .expect(409)
      ).body.code,
    ).toBe('patient_needs_category');

    // The owner shares the file with psychology: now the psychologist sees it.
    const res = await as(owner)
      .put(`/api/patients/${orthoPatient}/categories`)
      .send({ categoryIds: [ortho, psycho] })
      .expect(200);
    expect(res.body.categories.map((c: { name: string }) => c.name)).toEqual([
      'Orthophonie',
      'Psychologie clinique',
    ]);
    await as(psy).get(`/api/patients/${orthoPatient}`).expect(200);
    // The lead can take their own category off again; the file then leaves their view.
    const gone = await as(lead)
      .put(`/api/patients/${orthoPatient}/categories`)
      .send({ categoryIds: [psycho] })
      .expect(200);
    expect(gone.body).toEqual({ id: orthoPatient, hidden: true });
    await as(member).get(`/api/patients/${orthoPatient}`).expect(404);
    await as(owner)
      .put(`/api/patients/${orthoPatient}/categories`)
      .send({ categoryIds: [ortho] })
      .expect(200);
  });

  it('gives category templates to their members, edited by their leads', async () => {
    expect(
      (
        await as(member)
          .post('/api/templates')
          .send({
            title: 'Bilan ortho maison',
            profession: 'speech_therapy',
            categoryId: ortho,
          })
          .expect(403)
      ).body.code,
    ).toBe('not_category_lead');
    const tpl = (
      await as(lead)
        .post('/api/templates')
        .send({
          title: 'Bilan ortho maison',
          profession: 'speech_therapy',
          categoryId: ortho,
        })
        .expect(201)
    ).body;
    expect(tpl.categoryId).toBe(ortho);

    const titles = async (a: Account) =>
      (
        (await as(a).get('/api/templates').expect(200)).body as {
          title: string;
        }[]
      ).map((t) => t.title);
    expect(await titles(member)).toContain('Bilan ortho maison');
    expect(await titles(owner)).toContain('Bilan ortho maison');
    expect(await titles(psy)).not.toContain('Bilan ortho maison');
    await as(psy).get(`/api/templates/${tpl.id}`).expect(404);

    expect(
      (
        await as(member)
          .patch(`/api/templates/${tpl.id}`)
          .send({ title: 'Renommé' })
          .expect(403)
      ).body.code,
    ).toBe('not_category_lead');
    await as(lead)
      .patch(`/api/templates/${tpl.id}`)
      .send({ title: 'Bilan ortho du cabinet' })
      .expect(200);
    expect(
      (
        await as(lead)
          .patch(`/api/templates/${tpl.id}`)
          .send({ categoryId: null })
          .expect(403)
      ).body.code,
    ).toBe('not_clinic_admin');
    await as(owner)
      .patch(`/api/templates/${tpl.id}`)
      .send({ categoryId: null })
      .expect(200);
    expect(await titles(psy)).toContain('Bilan ortho du cabinet');
  });

  it('summarizes each visible category for the home page', async () => {
    type Overview = {
      categories: {
        name: string;
        isLead: boolean;
        isMember: boolean;
        memberCount: number;
        patientCount: number;
        openSessions: number;
        sessionsLast30Days: number;
        draftReports: number;
        lastActivityAt: string | null;
      }[];
      unassigned: { patientCount: number } | null;
    };
    const ov = async (a: Account) =>
      (await as(a).get(`${cats}/overview`).expect(200)).body as Overview;

    const all = await ov(owner);
    expect(
      all.categories.map((c) => [
        c.name,
        c.patientCount,
        c.openSessions,
        c.sessionsLast30Days,
      ]),
    ).toEqual([
      ['Orthophonie', 1, 0, 0],
      ['Psychologie clinique', 1, 1, 1],
    ]);
    expect(all.categories[1].lastActivityAt).not.toBeNull();
    expect(all.unassigned?.patientCount).toBe(1);

    const mine = await ov(member);
    expect(mine.categories.map((c) => [c.name, c.isMember, c.isLead])).toEqual([
      ['Orthophonie', true, false],
    ]);
    expect((await ov(lead)).categories.map((c) => [c.name, c.isLead])).toEqual([
      ['Orthophonie', true],
    ]);
    expect((await ov(psy)).categories.map((c) => c.name)).toEqual([
      'Psychologie clinique',
    ]);

    const none = (
      await as(member).get('/api/patients?categoryId=none').expect(200)
    ).body;
    expect(none.map((p: { firstName: string }) => p.firstName)).toEqual([
      'Commun',
    ]);
  });

  it('deletes only empty categories, and leaving the clinic leaves its categories', async () => {
    expect(
      (await as(owner).delete(`${cats}/${ortho}`).expect(409)).body.code,
    ).toBe('category_not_empty');
    const empty = (
      await as(owner).post(cats).send({ name: 'Psychomotricité' }).expect(201)
    ).body.id;
    await as(owner)
      .put(`${cats}/${empty}/members/${member.userId}`)
      .send({})
      .expect(200);
    await as(owner).delete(`${cats}/${empty}`).expect(204);

    await as(owner)
      .delete(`/api/organizations/current/members/${member.userId}`)
      .expect(204);
    expect(
      await db
        .select()
        .from(categoryMembers)
        .where(eq(categoryMembers.userId, member.userId)),
    ).toEqual([]);
  });
});
