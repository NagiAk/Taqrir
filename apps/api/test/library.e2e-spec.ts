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
type Db = import('../src/db/db.module.js').Db;

type Who = { token: string; orgId: string; userId: string };

describe('Shared template library (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let author: Who;
  let reader: Who;
  let admin: Who;
  let templateId: string;
  let entryId: string;

  const as = (who: Who) => ({
    get: (url: string) =>
      http.get(url).set('Authorization', `Bearer ${who.token}`),
    post: (url: string) =>
      http.post(url).set('Authorization', `Bearer ${who.token}`),
    put: (url: string) =>
      http.put(url).set('Authorization', `Bearer ${who.token}`),
    patch: (url: string) =>
      http.patch(url).set('Authorization', `Bearer ${who.token}`),
    delete: (url: string) =>
      http.delete(url).set('Authorization', `Bearer ${who.token}`),
  });

  async function signUp(
    email: string,
    firstName: string,
    city: string,
  ): Promise<Who> {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName,
        lastName: 'Lib',
        profession: 'speech_therapy',
        organization: {
          name: `Cabinet ${firstName}`,
          kind: 'solo_practice',
          city,
        },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    return {
      token: res.body.accessToken,
      orgId: res.body.user.organizations[0].id,
      userId: res.body.user.id,
    };
  }

  const publish = (body: object = {}) =>
    as(author)
      .put(`/api/templates/${templateId}/library`)
      .send({
        title: 'Bilan bégaiement adulte',
        description: 'Entretien et observation.',
        showAuthor: true,
        confirmNoPatientData: true,
        ...body,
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
    author = await signUp('library.author@example.ma', 'Houda', 'Fès');
    reader = await signUp('library.reader@example.ma', 'Rachid', 'Tanger');
    admin = await signUp('library.admin@example.ma', 'Admin', 'Rabat');
    await db
      .update(users)
      .set({ isPlatformAdmin: true })
      .where(eq(users.id, admin.userId));

    templateId = (
      await as(author)
        .post('/api/templates')
        .send({ title: 'Mon bilan bégaiement', profession: 'speech_therapy' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('publishes only with the no-patient-data confirmation, and never a built-in template', async () => {
    await publish({ confirmNoPatientData: false }).expect(400);
    const builtin = (
      await as(author).get('/api/templates').expect(200)
    ).body.find((t: { builtin: boolean }) => t.builtin);
    await as(author)
      .put(`/api/templates/${builtin.id}/library`)
      .send({ title: 'Copie', showAuthor: true, confirmNoPatientData: true })
      .expect(403);
    expect(
      (await as(author).get(`/api/templates/${templateId}/library`).expect(200))
        .body,
    ).toEqual({});

    const status = (await publish().expect(200)).body;
    entryId = status.id;
    expect(status).toMatchObject({
      live: true,
      upToDate: true,
      copyCount: 0,
      sourceVersion: 1,
    });
  });

  it('shows the entry to other clinics, with its author, and lets them copy it', async () => {
    const list = (
      await as(reader).get('/api/library?profession=speech_therapy').expect(200)
    ).body;
    const entry = list.find((e: { id: string }) => e.id === entryId);
    expect(entry).toMatchObject({
      title: 'Bilan bégaiement adulte',
      mine: false,
      author: { name: 'Houda Lib', city: 'Fès' },
    });
    expect(
      (
        await as(reader).get('/api/library?search=bégaiement').expect(200)
      ).body.map((e: { id: string }) => e.id),
    ).toContain(entryId);
    expect(
      (await as(reader).get('/api/library?search=zzz-nothing').expect(200))
        .body,
    ).toEqual([]);

    const detail = (await as(reader).get(`/api/library/${entryId}`).expect(200))
      .body;
    expect(detail.definition.sections.length).toBeGreaterThan(0);

    const copy = (
      await as(reader).post(`/api/library/${entryId}/copy`).expect(201)
    ).body;
    expect(copy).toMatchObject({
      title: 'Bilan bégaiement adulte',
      builtin: false,
      version: 1,
    });
    // The copy is the reader's own: they may change it, the author's stays as it was.
    await as(reader)
      .patch(`/api/templates/${copy.id}`)
      .send({ title: 'Bilan bégaiement — ma version' })
      .expect(200);
    expect(
      (await as(author).get(`/api/templates/${templateId}`).expect(200)).body
        .title,
    ).toBe('Mon bilan bégaiement');
    expect(
      (await as(author).get(`/api/templates/${templateId}/library`).expect(200))
        .body.copyCount,
    ).toBe(1);

    await as(author).post(`/api/library/${entryId}/copy`).expect(201);
    expect(
      (await as(author).get(`/api/templates/${templateId}/library`).expect(200))
        .body.copyCount,
    ).toBe(1);
  });

  it('keeps the public copy frozen until the author updates it', async () => {
    const tpl = (
      await as(author).get(`/api/templates/${templateId}`).expect(200)
    ).body;
    const definition = structuredClone(tpl.definition);
    definition.sections[0].fields.push({
      key: 'onset',
      type: 'short_text',
      label: { fr: 'Âge d’apparition' },
    });
    await as(author)
      .patch(`/api/templates/${templateId}`)
      .send({ definition })
      .expect(200);

    expect(
      (await as(author).get(`/api/templates/${templateId}/library`).expect(200))
        .body.upToDate,
    ).toBe(false);
    expect(
      (await as(reader).get(`/api/library/${entryId}`).expect(200)).body
        .fieldCount,
    ).toBe(tpl.fieldCount);

    const updated = (await publish({ showAuthor: false }).expect(200)).body;
    expect(updated).toMatchObject({
      upToDate: true,
      sourceVersion: 2,
      copyCount: 1,
    });
    const entry = (await as(reader).get(`/api/library/${entryId}`).expect(200))
      .body;
    expect(entry.fieldCount).toBe(tpl.fieldCount + 1);
    expect(entry.author).toBeNull();
  });

  it('credits the entry a copy was made from when the copy is published in turn', async () => {
    const mine = (await as(reader).get('/api/templates').expect(200)).body.find(
      (t: { title: string }) => t.title === 'Bilan bégaiement — ma version',
    );
    await as(reader)
      .put(`/api/templates/${mine.id}/library`)
      .send({
        title: 'Bilan bégaiement — variante',
        showAuthor: true,
        confirmNoPatientData: true,
      })
      .expect(200);
    const list = (await as(author).get('/api/library').expect(200)).body;
    const variant = list.find(
      (e: { title: string }) => e.title === 'Bilan bégaiement — variante',
    );
    expect(variant.basedOn).toEqual({
      id: entryId,
      title: 'Bilan bégaiement adulte',
    });
  });

  it('lets the author withdraw and republish, and the platform take an entry down for good', async () => {
    expect(
      (
        await as(author)
          .delete(`/api/templates/${templateId}/library`)
          .expect(200)
      ).body.live,
    ).toBe(false);
    await as(reader).get(`/api/library/${entryId}`).expect(404);
    await as(reader).post(`/api/library/${entryId}/copy`).expect(404);
    expect((await publish().expect(200)).body.live).toBe(true);

    await as(reader)
      .post(`/api/library/${entryId}/remove`)
      .send({ reason: 'Contenu inapproprié' })
      .expect(403);
    await as(admin)
      .post(`/api/library/${entryId}/remove`)
      .send({ reason: 'Nom d’un patient dans une aide' })
      .expect(201);
    await as(reader).get(`/api/library/${entryId}`).expect(404);
    const status = (
      await as(author).get(`/api/templates/${templateId}/library`).expect(200)
    ).body;
    expect(status).toMatchObject({
      live: false,
      removedReason: 'Nom d’un patient dans une aide',
    });
    await publish().expect(403);
  });

  it('takes an archived template out of the library', async () => {
    const other = (
      await as(author)
        .post('/api/templates')
        .send({ title: 'Bilan voix', profession: 'speech_therapy' })
        .expect(201)
    ).body.id;
    const entry = (
      await as(author)
        .put(`/api/templates/${other}/library`)
        .send({
          title: 'Bilan voix',
          showAuthor: true,
          confirmNoPatientData: true,
        })
        .expect(200)
    ).body;
    await as(author).delete(`/api/templates/${other}`).expect(204);
    await as(reader).get(`/api/library/${entry.id}`).expect(404);
  });

  it('accepts nothing from a demo clinic, which can still copy', async () => {
    const demo = (await http.post('/api/demo').expect(201)).body
      .accessToken as string;
    const who = { token: demo, orgId: '', userId: '' };
    const own = (await as(who).get('/api/templates').expect(200)).body.find(
      (t: { builtin: boolean }) => !t.builtin,
    );
    const tpl =
      own ??
      (
        await as(who)
          .post('/api/templates')
          .send({ title: 'Démo', profession: 'speech_therapy' })
          .expect(201)
      ).body;
    await as(who)
      .put(`/api/templates/${tpl.id}/library`)
      .send({ title: 'Démo', showAuthor: true, confirmNoPatientData: true })
      .expect(403);
    const variant = (await as(who).get('/api/library').expect(200)).body[0];
    await as(who).post(`/api/library/${variant.id}/copy`).expect(201);
  });
});
