import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, eq } from 'drizzle-orm';
import request from 'supertest';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DB } = await import('../src/db/db.module.js');
const { auditLogs, memberships } = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

type Template = {
  id: string;
  title: string;
  builtin: boolean;
  profession: string;
  version: number;
  fieldCount: number;
  definition: {
    sections: { key: string; fields: { key: string; type: string }[] }[];
    report: { sections: string[] };
  };
};

describe('Templates (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;

  let ortho: { token: string; orgId: string; userId: string };
  let psy: { token: string; orgId: string; userId: string };
  let orthoBuiltinId: string;
  let copy: Template;

  const as = (who: { token: string }) => ({
    get: (url: string) =>
      http.get(url).set('Authorization', `Bearer ${who.token}`),
    post: (url: string) =>
      http.post(url).set('Authorization', `Bearer ${who.token}`),
    patch: (url: string) =>
      http.patch(url).set('Authorization', `Bearer ${who.token}`),
    delete: (url: string) =>
      http.delete(url).set('Authorization', `Bearer ${who.token}`),
  });

  async function signUp(email: string, profession: string, orgName: string) {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Test',
        lastName: 'User',
        profession,
        organization: { name: orgName, kind: 'clinic' },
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
    http = request(app.getHttpServer());

    ortho = await signUp(
      'ortho.templates@example.ma',
      'speech_therapy',
      'Cabinet Ortho',
    );
    psy = await signUp('psy.templates@example.ma', 'psychology', 'Cabinet Psy');
  });

  afterAll(async () => {
    await app.close();
  });

  it('requires authentication', async () => {
    await http.get('/api/templates').expect(401);
  });

  it('lists the built-in templates for every organization', async () => {
    const res = await as(ortho).get('/api/templates').expect(200);
    const builtins = res.body.filter((t: Template) => t.builtin);
    expect(builtins.map((t: Template) => t.profession).sort()).toEqual([
      'psychology',
      'speech_therapy',
    ]);
    expect(
      builtins.every((t: Template) => t.version >= 1 && t.fieldCount > 0),
    ).toBe(true);
    orthoBuiltinId = builtins.find(
      (t: Template) => t.profession === 'speech_therapy',
    ).id;
  });

  it('filters by profession and validates the filter', async () => {
    const res = await as(ortho)
      .get('/api/templates?profession=psychology')
      .expect(200);
    expect(res.body.every((t: Template) => t.profession === 'psychology')).toBe(
      true,
    );
    await as(ortho).get('/api/templates?profession=dentist').expect(400);
  });

  it('returns a template with its full definition', async () => {
    const res = await as(ortho)
      .get(`/api/templates/${orthoBuiltinId}`)
      .expect(200);
    const t = res.body as Template;
    expect(t.definition.sections.length).toBeGreaterThan(0);
    const keys = t.definition.sections.flatMap((s) =>
      s.fields.map((f) => f.key),
    );
    expect(new Set(keys).size).toBe(keys.length);
    expect(t.fieldCount).toBe(keys.length);
  });

  it('answers 400 for a malformed id and 404 for an unknown one', async () => {
    await as(ortho).get('/api/templates/not-a-uuid').expect(400);
    await as(ortho)
      .get('/api/templates/0190a0a0-0000-7000-8000-000000000000')
      .expect(404);
  });

  it('refuses to modify a built-in template', async () => {
    await as(ortho)
      .patch(`/api/templates/${orthoBuiltinId}`)
      .send({ title: 'Mine now' })
      .expect(403);
    await as(ortho).delete(`/api/templates/${orthoBuiltinId}`).expect(403);
  });

  it('duplicates a built-in template into the organization', async () => {
    const res = await as(ortho)
      .post(`/api/templates/${orthoBuiltinId}/duplicate`)
      .send({})
      .expect(201);
    copy = res.body;
    expect(copy).toMatchObject({
      builtin: false,
      version: 1,
      profession: 'speech_therapy',
    });
    expect(copy.title).toMatch(/\(copie\)$/);

    const list = await as(ortho).get('/api/templates').expect(200);
    expect(list.body.map((t: Template) => t.id)).toContain(copy.id);
  });

  it("keeps a clinic's templates invisible to other clinics", async () => {
    await as(psy).get(`/api/templates/${copy.id}`).expect(404);
    await as(psy)
      .patch(`/api/templates/${copy.id}`)
      .send({ title: 'Stolen' })
      .expect(404);
    const list = await as(psy).get('/api/templates').expect(200);
    expect(list.body.map((t: Template) => t.id)).not.toContain(copy.id);
  });

  it('creates a new version only when the definition changes', async () => {
    const definition = structuredClone(copy.definition);
    definition.sections[0].fields.push({
      key: 'bilingual_school',
      type: 'boolean',
      label: { fr: 'Scolarité bilingue' },
    } as never);

    const v2 = await as(ortho)
      .patch(`/api/templates/${copy.id}`)
      .send({ definition })
      .expect(200);
    expect(v2.body.version).toBe(2);
    expect(v2.body.fieldCount).toBe(copy.fieldCount + 1);

    const sameAgain = await as(ortho)
      .patch(`/api/templates/${copy.id}`)
      .send({ definition })
      .expect(200);
    expect(sameAgain.body.version).toBe(2);

    const renamed = await as(ortho)
      .patch(`/api/templates/${copy.id}`)
      .send({ title: 'Bilan langage — mon cabinet' })
      .expect(200);
    expect(renamed.body).toMatchObject({
      title: 'Bilan langage — mon cabinet',
      version: 2,
    });
  });

  it('refuses to save over a newer version than the one the editor started from', async () => {
    const definition = structuredClone(copy.definition);
    definition.sections[0].fields.push({
      key: 'editor_a',
      type: 'short_text',
      label: { fr: 'A' },
    } as never);
    // copy is at version 2 after the previous test.
    const a = await as(ortho)
      .patch(`/api/templates/${copy.id}`)
      .send({ definition, baseVersion: 2 })
      .expect(200);
    expect(a.body.version).toBe(3);

    const stale = structuredClone(copy.definition);
    stale.sections[0].fields.push({
      key: 'editor_b',
      type: 'short_text',
      label: { fr: 'B' },
    } as never);
    const b = await as(ortho)
      .patch(`/api/templates/${copy.id}`)
      .send({ definition: stale, baseVersion: 2 })
      .expect(409);
    expect(b.body.code).toBe('version_conflict');
    // Nothing from the refused save is applied, title included.
    await as(ortho)
      .patch(`/api/templates/${copy.id}`)
      .send({ title: 'Ignoré', baseVersion: 2 })
      .expect(409);
    const now = await as(ortho).get(`/api/templates/${copy.id}`).expect(200);
    expect(now.body).toMatchObject({
      version: 3,
      title: 'Bilan langage — mon cabinet',
    });
  });

  it('creates a blank template, or one from a given definition', async () => {
    const blank = await as(psy)
      .post('/api/templates')
      .send({ title: 'Suivi hebdomadaire', profession: 'psychology' })
      .expect(201);
    expect(blank.body).toMatchObject({
      title: 'Suivi hebdomadaire',
      builtin: false,
      version: 1,
      sectionCount: 1,
      fieldCount: 1,
    });
    expect(blank.body.definition.report.sections).toEqual(['notes']);

    const definition = {
      sections: [
        {
          key: 'seance',
          title: { fr: 'Séance', ar: 'الحصة' },
          fields: [
            {
              key: 'humeur',
              type: 'score',
              label: { fr: 'Humeur' },
              min: 0,
              max: 10,
            },
          ],
        },
      ],
      report: { sections: ['seance'] },
    };
    const custom = await as(psy)
      .post('/api/templates')
      .send({
        title: 'Échelle humeur',
        profession: 'psychology',
        reportLanguage: 'ar',
        definition,
      })
      .expect(201);
    expect(custom.body).toMatchObject({ reportLanguage: 'ar', definition });

    await as(psy)
      .post('/api/templates')
      .send({ title: 'x', profession: 'psychology' })
      .expect(400);
    await as(psy)
      .post('/api/templates')
      .send({
        title: 'Mauvais',
        profession: 'psychology',
        definition: { sections: [], report: { sections: [] } },
      })
      .expect(400);
    await as(ortho).get(`/api/templates/${custom.body.id}`).expect(404);
  });

  it('rejects an invalid definition', async () => {
    const definition = structuredClone(copy.definition);
    // Same field key twice: answers are stored per key, so this must be refused.
    definition.sections[1].fields.push({ ...definition.sections[0].fields[0] });
    const res = await as(ortho)
      .patch(`/api/templates/${copy.id}`)
      .send({ definition })
      .expect(400);
    expect(JSON.stringify(res.body.issues)).toContain('Duplicate field key');

    const badReport = structuredClone(copy.definition);
    badReport.report.sections.push('does_not_exist');
    await as(ortho)
      .patch(`/api/templates/${copy.id}`)
      .send({ definition: badReport })
      .expect(400);
  });

  it('proposes a template from a description (sections from the description without AI)', async () => {
    const res = await as(ortho)
      .post('/api/templates/generate')
      .send({
        profession: 'speech_therapy',
        description: 'Anamnèse\nLangage oral\nLangage écrit\nConclusion',
      })
      .expect(200);
    expect(res.body.source).toBe('plain');
    expect(
      res.body.definition.sections.map(
        (s: { title: { fr: string } }) => s.title.fr,
      ),
    ).toEqual(['Anamnèse', 'Langage oral', 'Langage écrit', 'Conclusion']);
    await as(ortho)
      .post('/api/templates')
      .send({
        title: res.body.title,
        profession: 'speech_therapy',
        definition: res.body.definition,
      })
      .expect(201);
    await as(ortho)
      .post('/api/templates/generate')
      .send({ profession: 'speech_therapy', description: 'court' })
      .expect(400);
  });

  it('keeps report wording and age norms, and refuses norms that make no sense', async () => {
    const norms = {
      source: 'Manuel du test, étalonnage 2018',
      higherIsBetter: true,
      bands: [
        { fromMonths: 48, toMonths: 59, mean: 20, sd: 4 },
        { fromMonths: 60, toMonths: 71, mean: 24, sd: 4 },
      ],
    };
    const score = {
      key: 'lexique',
      type: 'score',
      label: { fr: 'Lexique' },
      max: 30,
      norms,
      sentence: { fr: '{prénom} obtient {réponse} ({zone}).' },
    };
    const choice = {
      key: 'niveau',
      type: 'single_choice',
      label: { fr: 'Niveau' },
      options: [
        {
          key: 'ok',
          label: { fr: 'Bon' },
          sentence: { fr: '{prénom} réussit bien.' },
        },
        { key: 'low', label: { fr: 'Faible' } },
      ],
    };
    const yes = {
      key: 'audition',
      type: 'boolean',
      label: { fr: 'Audition' },
      sentence: { fr: 'Audition vérifiée.' },
      sentenceNo: { fr: 'Audition à vérifier.' },
    };
    const definition = {
      sections: [
        { key: 'bilan', title: { fr: 'Bilan' }, fields: [score, choice, yes] },
      ],
      report: { sections: ['bilan'] },
    };
    const created = await as(ortho)
      .post('/api/templates')
      .send({
        title: 'Lexique normé',
        profession: 'speech_therapy',
        definition,
      })
      .expect(201);
    expect(created.body.definition).toEqual(definition);

    const bad = (field: object) =>
      as(ortho)
        .post('/api/templates')
        .send({
          title: 'Mauvais',
          profession: 'speech_therapy',
          definition: {
            ...definition,
            sections: [{ ...definition.sections[0], fields: [field] }],
          },
        })
        .expect(400);
    await bad({
      ...score,
      norms: {
        ...norms,
        bands: [norms.bands[0], { ...norms.bands[1], fromMonths: 55 }],
      },
    }); // overlap
    await bad({
      ...score,
      norms: { ...norms, bands: [{ ...norms.bands[0], sd: 0 }] },
    });
    await bad({
      ...score,
      norms: { ...norms, fragileBelow: -2, deficitBelow: -1 },
    });
    await bad({ key: 'x', type: 'short_text', label: { fr: 'X' }, norms }); // norms on text
    await bad({ ...choice, sentenceNo: { fr: 'Non.' } }); // "no" wording outside yes/no
  });

  it('does not let an assistant edit templates', async () => {
    await db.insert(memberships).values({
      organizationId: ortho.orgId,
      userId: psy.userId,
      role: 'assistant',
    });
    const assistant = { token: psy.token };
    const asAssistant = (url: string) =>
      as(assistant).post(url).set('X-Organization-Id', ortho.orgId).send({});

    await as(assistant)
      .get(`/api/templates/${copy.id}`)
      .set('X-Organization-Id', ortho.orgId)
      .expect(200);
    await asAssistant(`/api/templates/${orthoBuiltinId}/duplicate`).expect(403);
  });

  it('archives a template and audits every change', async () => {
    await as(ortho).delete(`/api/templates/${copy.id}`).expect(204);
    await as(ortho).get(`/api/templates/${copy.id}`).expect(404);

    const actions = (
      await db
        .select({ action: auditLogs.action })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.entityType, 'template'),
            eq(auditLogs.organizationId, ortho.orgId),
          ),
        )
    ).map((r) => r.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'template.duplicate',
        'template.update',
        'template.archive',
      ]),
    );
  });
});
