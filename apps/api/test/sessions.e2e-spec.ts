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
const { answers, auditLogs, memberships } = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

type Session = {
  id: string;
  status: string;
  fieldCount: number;
  answeredCount: number;
  template: { id: string; version: number };
  patient: { id: string; firstName: string };
  answers: Record<string, unknown>;
  definition: { sections: { fields: { key: string }[] }[] };
};

describe('Sessions & answers (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let clinic: { token: string; orgId: string; userId: string };
  let other: { token: string; orgId: string; userId: string };
  let patientId: string;
  let builtinId: string;
  let session: Session;

  const as = (who: { token: string }) => ({
    get: (url: string) =>
      http.get(url).set('Authorization', `Bearer ${who.token}`),
    post: (url: string) =>
      http.post(url).set('Authorization', `Bearer ${who.token}`),
    patch: (url: string) =>
      http.patch(url).set('Authorization', `Bearer ${who.token}`),
    put: (url: string) =>
      http.put(url).set('Authorization', `Bearer ${who.token}`),
  });

  async function signUp(email: string, orgName: string) {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Test',
        lastName: 'User',
        profession: 'speech_therapy',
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

  const newSession = (templateId = builtinId) =>
    as(clinic)
      .post('/api/sessions')
      .send({
        patientId,
        templateId,
        kind: 'initial_assessment',
        spokenLanguages: ['ary', 'fr'],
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

    clinic = await signUp('clinic.sessions@example.ma', 'Cabinet Sessions');
    other = await signUp('other.sessions@example.ma', 'Autre cabinet');
    patientId = (
      await as(clinic)
        .post('/api/patients')
        .send({ firstName: 'Omar', lastName: 'Tazi', birthDate: '1990-05-04' })
        .expect(201)
    ).body.id;
    const list = await as(clinic)
      .get('/api/templates?profession=speech_therapy')
      .expect(200);
    builtinId = list.body.find((t: { builtin: boolean }) => t.builtin).id;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('creating', () => {
    it('requires the data-processing consent first', async () => {
      const res = await newSession().expect(409);
      expect(res.body.code).toBe('consent_required');
    });

    it('creates an in-progress session pinned to the template version', async () => {
      await as(clinic)
        .post(`/api/patients/${patientId}/consents`)
        .send({
          type: 'data_processing',
          grantedBy: 'patient',
          method: 'paper_signed',
        })
        .expect(201);
      session = (await newSession().expect(201)).body;
      expect(session).toMatchObject({
        status: 'in_progress',
        answeredCount: 0,
        answers: {},
      });
      expect(session.patient.firstName).toBe('Omar');
      expect(session.fieldCount).toBeGreaterThan(0);
      expect(session.definition.sections.length).toBeGreaterThan(0);
    });

    it('rejects an unknown template', async () => {
      await newSession('0190a0a0-0000-7000-8000-000000000000').expect(404);
    });

    it('keeps sessions invisible to other clinics and to assistants', async () => {
      await as(other).get(`/api/sessions/${session.id}`).expect(404);
      await as(other)
        .put(`/api/sessions/${session.id}/answers`)
        .send({ answers: { reason: 'x' } })
        .expect(404);

      await db.insert(memberships).values({
        organizationId: clinic.orgId,
        userId: other.userId,
        role: 'assistant',
      });
      await as(other)
        .get(`/api/sessions/${session.id}`)
        .set('X-Organization-Id', clinic.orgId)
        .expect(403);
      await as(other)
        .get('/api/sessions')
        .set('X-Organization-Id', clinic.orgId)
        .expect(403);
    });
  });

  describe('answers', () => {
    it('saves valid answers and returns them', async () => {
      const res = await as(clinic)
        .put(`/api/sessions/${session.id}/answers`)
        .send({
          answers: {
            reason: 'Difficultés de prononciation signalées par l’enseignante.',
            referred_by: 'school',
            home_languages: ['ary', 'fr'],
            hearing_checked: true,
          },
        })
        .expect(200);
      expect(res.body.answeredCount).toBe(4);

      const full = await as(clinic)
        .get(`/api/sessions/${session.id}`)
        .expect(200);
      expect(full.body.answers).toEqual({
        reason: 'Difficultés de prononciation signalées par l’enseignante.',
        referred_by: 'school',
        home_languages: ['ary', 'fr'],
        hearing_checked: true,
      });
    });

    it('stores answers encrypted', async () => {
      const rows = await db
        .select()
        .from(answers)
        .where(eq(answers.sessionId, session.id));
      expect(rows).toHaveLength(4);
      const raw = JSON.stringify(rows);
      for (const plain of ['prononciation', 'school', '"ary"'])
        expect(raw).not.toContain(plain);
    });

    it('checks every value against the template', async () => {
      const res = await as(clinic)
        .put(`/api/sessions/${session.id}/answers`)
        .send({
          answers: {
            not_a_field: 'x',
            referred_by: 'astrologer',
            home_languages: ['ary', 'ary'],
            hearing_checked: 'yes',
            reason: 42,
          },
        })
        .expect(400);
      const paths = res.body.issues.map((i: { path: string }) => i.path).sort();
      expect(paths).toEqual([
        'hearing_checked',
        'home_languages',
        'not_a_field',
        'reason',
        'referred_by',
      ]);
    });

    it('clears an answer with null', async () => {
      const res = await as(clinic)
        .put(`/api/sessions/${session.id}/answers`)
        .send({ answers: { hearing_checked: null } })
        .expect(200);
      expect(res.body.answeredCount).toBe(3);
    });

    it('never writes answer values to the audit log', async () => {
      const logs = await db
        .select({ metadata: auditLogs.metadata })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.action, 'session.answers_save'),
            eq(auditLogs.entityId, session.id),
          ),
        );
      expect(logs.length).toBeGreaterThan(0);
      expect(JSON.stringify(logs)).not.toContain('prononciation');
      expect(JSON.stringify(logs)).toContain('referred_by');
    });
  });

  describe('lifecycle', () => {
    it('refuses to complete while required fields are empty', async () => {
      const res = await as(clinic)
        .patch(`/api/sessions/${session.id}`)
        .send({ status: 'completed' })
        .expect(400);
      expect(res.body.issues.map((i: { path: string }) => i.path)).toContain(
        'summary',
      );
    });

    it('completes, locks answers, and can be reopened', async () => {
      await as(clinic)
        .put(`/api/sessions/${session.id}/answers`)
        .send({ answers: { summary: 'Trouble phonologique.' } })
        .expect(200);
      const done = await as(clinic)
        .patch(`/api/sessions/${session.id}`)
        .send({ status: 'completed' })
        .expect(200);
      expect(done.body.status).toBe('completed');

      await as(clinic)
        .put(`/api/sessions/${session.id}/answers`)
        .send({ answers: { summary: 'x' } })
        .expect(409);
      await as(clinic)
        .patch(`/api/sessions/${session.id}`)
        .send({ kind: 'follow_up' })
        .expect(409);

      await as(clinic)
        .patch(`/api/sessions/${session.id}`)
        .send({ status: 'in_progress' })
        .expect(200);
      await as(clinic)
        .put(`/api/sessions/${session.id}/answers`)
        .send({ answers: { summary: 'Trouble phonologique léger.' } })
        .expect(200);
    });

    it('cannot leave the cancelled state', async () => {
      const s = (await newSession().expect(201)).body as Session;
      await as(clinic)
        .patch(`/api/sessions/${s.id}`)
        .send({ status: 'cancelled' })
        .expect(200);
      await as(clinic)
        .patch(`/api/sessions/${s.id}`)
        .send({ status: 'in_progress' })
        .expect(409);
    });

    it('keeps its template version when the template changes later', async () => {
      const copy = (
        await as(clinic)
          .post(`/api/templates/${builtinId}/duplicate`)
          .send({})
          .expect(201)
      ).body;
      const s = (await newSession(copy.id).expect(201)).body as Session;

      const definition = structuredClone(copy.definition);
      definition.sections[0].fields.push({
        key: 'extra_field',
        type: 'boolean',
        label: { fr: 'Nouveau' },
      });
      await as(clinic)
        .patch(`/api/templates/${copy.id}`)
        .send({ definition })
        .expect(200);

      const after = (await as(clinic).get(`/api/sessions/${s.id}`).expect(200))
        .body as Session;
      expect(after.template.version).toBe(1);
      expect(after.fieldCount).toBe(s.fieldCount);
      await as(clinic)
        .put(`/api/sessions/${s.id}/answers`)
        .send({ answers: { extra_field: true } })
        .expect(400);
    });

    it('lists sessions per patient with progress', async () => {
      const res = await as(clinic)
        .get(`/api/sessions?patientId=${patientId}`)
        .expect(200);
      expect(res.body.length).toBe(3);
      const first = res.body.find((s: Session) => s.id === session.id);
      expect(first).toMatchObject({ answeredCount: 4, status: 'in_progress' });
      expect(first).not.toHaveProperty('answers');
    });

    it('refuses new sessions for archived patients', async () => {
      await as(clinic).post(`/api/patients/${patientId}/archive`).expect(200);
      await newSession().expect(400);
      await as(clinic).post(`/api/patients/${patientId}/restore`).expect(200);
    });
  });
});
