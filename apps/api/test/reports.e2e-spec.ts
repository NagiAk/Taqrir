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
const { aiGenerations, reports, users } = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

type Report = {
  id: string;
  status: string;
  version: number;
  sections: { key: string; title: string; content: string }[];
  lastGeneration: { provider: string } | null;
};

describe('Reports (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let otherToken: string;
  let patientId: string;
  let sessionId: string;

  const auth = (t = token) => ({
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${t}`),
    post: (url: string) => http.post(url).set('Authorization', `Bearer ${t}`),
    put: (url: string) => http.put(url).set('Authorization', `Bearer ${t}`),
    patch: (url: string) => http.patch(url).set('Authorization', `Bearer ${t}`),
  });
  const report = () => `/api/sessions/${sessionId}/report`;

  async function signUp(email: string) {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Test',
        lastName: 'User',
        profession: 'speech_therapy',
        organization: { name: `Cabinet ${email}`, kind: 'clinic' },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    return res.body.accessToken as string;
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

    token = await signUp('reports@example.ma');
    otherToken = await signUp('reports.other@example.ma');
    const patient = await auth()
      .post('/api/patients')
      .send({
        firstName: 'Ilyas',
        lastName: 'Berrada',
        birthDate: '2018-02-10',
      })
      .expect(201);
    patientId = patient.body.id;
    await auth()
      .post(`/api/patients/${patientId}/guardians`)
      .send({ relationship: 'mother', fullName: 'Salma Berrada' })
      .expect(201);
    const guardianId = (await auth().get(`/api/patients/${patientId}`)).body
      .guardians[0].id;
    await auth()
      .post(`/api/patients/${patientId}/consents`)
      .send({
        type: 'data_processing',
        grantedBy: 'guardian',
        guardianId,
        method: 'paper_signed',
      })
      .expect(201);

    const templates = await auth()
      .get('/api/templates?profession=speech_therapy')
      .expect(200);
    const session = await auth()
      .post('/api/sessions')
      .send({
        patientId,
        templateId: templates.body[0].id,
        kind: 'initial_assessment',
        spokenLanguages: ['ary', 'fr'],
      })
      .expect(201);
    sessionId = session.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('has no report at first', async () => {
    const res = await auth().get(report()).expect(404);
    expect(res.body.code).toBe('report_not_found');
  });

  it('requires the AI consent for an AI draft', async () => {
    const res = await auth().post(report()).send({ source: 'ai' }).expect(409);
    expect(res.body.code).toBe('consent_required');
  });

  it('needs some answers before drafting', async () => {
    const guardianId = (await auth().get(`/api/patients/${patientId}`)).body
      .guardians[0].id;
    await auth()
      .post(`/api/patients/${patientId}/consents`)
      .send({
        type: 'ai_processing',
        grantedBy: 'guardian',
        guardianId,
        method: 'paper_signed',
      })
      .expect(201);
    await auth().post(report()).send({ source: 'ai' }).expect(400);
  });

  it('drafts a report with one section per report section, first name restored', async () => {
    await auth()
      .put(`/api/sessions/${sessionId}/answers`)
      .send({
        answers: {
          reason:
            'Ilyas est adressé par l’école ; Mme Salma Berrada (0612345678) est inquiète.',
          referred_by: 'school',
        },
      })
      .expect(200);

    const res = await auth().post(report()).send({ source: 'ai' }).expect(201);
    const r = res.body as Report;
    expect(r).toMatchObject({
      status: 'draft',
      version: 1,
      lastGeneration: { provider: 'offline' },
    });
    expect(r.sections.map((s) => s.key)).toEqual([
      'anamnesis',
      'observation',
      'assessment',
      'conclusion',
      'plan',
    ]);
    expect(r.sections[0].title).toBe('Anamnèse');
    const anamnesis = r.sections[0].content;
    expect(anamnesis).toContain('Ilyas est adressé');
    expect(anamnesis).not.toContain('Salma');
    expect(anamnesis).not.toContain('0612345678');
    expect(r.sections[1].content).toContain('[À compléter');
  });

  it('writes one questionnaire as report text (plain sentences without AI)', async () => {
    const res = await auth()
      .post(`${report()}/steps/anamnesis/text`)
      .expect(200);
    expect(res.body).toMatchObject({ source: 'plain', reason: 'ai_off' });
    const text = (res.body.paragraphs as string[]).join('\n');
    expect(text).toContain('Ilyas est adressé');
    // The built-in template's own wording for "Adressé par : École" (sex unknown: both forms).
    expect(text).toContain('Ilyas nous est adressé/adressée par son école.');
    expect(text).not.toContain('0612345678');
    expect(res.body.paragraphs.every((p: string) => p.endsWith('.'))).toBe(
      true,
    );
    await auth().post(`${report()}/steps/nope/text`).expect(404);
    // Age on the session day, in months, for test norms (born 2018-02-10).
    const session = (await auth().get(`/api/sessions/${sessionId}`).expect(200))
      .body;
    expect(session.patient.ageMonths).toBeGreaterThan(12 * 8);
  });

  it('streams the assistant’s text as JSON lines, first name restored (placeholder without AI)', async () => {
    const lines = (text: string) =>
      text
        .trim()
        .split('\n')
        .map((l) => JSON.parse(l) as Record<string, unknown>);
    const letter = await auth()
      .post(`${report()}/assist`)
      .send({ action: 'school_letter' })
      .expect(200);
    expect(letter.headers['content-type']).toContain('application/x-ndjson');
    const events = lines(letter.text);
    expect(events.at(-1)).toEqual({ done: true, source: 'plain' });
    const text = events
      .flatMap((e) => (typeof e.text === 'string' ? [e.text] : []))
      .join('');
    expect(text).toContain('au sujet de Ilyas');
    expect(text).toContain('[À compléter');

    const rewrite = lines(
      (
        await auth()
          .post(`${report()}/assist`)
          .send({
            action: 'family',
            selection: 'Ilyas présente un retard de langage.',
          })
          .expect(200)
      ).text,
    );
    expect(
      rewrite
        .flatMap((e) => (typeof e.text === 'string' ? [e.text] : []))
        .join(''),
    ).toContain('Ilyas présente un retard de langage.');

    await auth()
      .post(`${report()}/assist`)
      .send({ action: 'family' })
      .expect(400); // needs a selection
    await auth()
      .post(`${report()}/assist`)
      .send({ action: 'nope' })
      .expect(400);
    await auth(otherToken)
      .post(`${report()}/assist`)
      .send({ action: 'conclusion' })
      .expect(404);
  });

  it('follows scores across assessments and writes the comparison', async () => {
    const norms = {
      higherIsBetter: true,
      bands: [
        { fromMonths: 60, toMonths: 83, mean: 20, sd: 4 },
        { fromMonths: 84, toMonths: 107, mean: 24, sd: 4 },
      ],
    };
    const definition = {
      sections: [
        {
          key: 'langage',
          title: { fr: 'Langage oral' },
          fields: [
            {
              key: 'lexique',
              type: 'score',
              label: { fr: 'Lexique — score' },
              max: 30,
              norms,
            },
            {
              key: 'erreurs',
              type: 'number',
              label: { fr: 'Erreurs de répétition' },
            },
          ],
        },
      ],
      report: { sections: ['langage'] },
    };
    const template = (
      await auth()
        .post('/api/templates')
        .send({
          title: 'Suivi lexique',
          profession: 'speech_therapy',
          definition,
        })
        .expect(201)
    ).body;
    const newSession = async (
      occurredAt: string,
      kind: string,
      answers: Record<string, number>,
    ) => {
      const id = (
        await auth()
          .post('/api/sessions')
          .send({
            patientId,
            templateId: template.id,
            kind,
            occurredAt,
            spokenLanguages: ['fr'],
          })
          .expect(201)
      ).body.id as string;
      await auth()
        .put(`/api/sessions/${id}/answers`)
        .send({ answers })
        .expect(200);
      return id;
    };
    // Ilyas, born 2018-02-10: 6;0 then 7;0.
    const first = await newSession(
      '2024-03-01T10:00:00Z',
      'initial_assessment',
      { lexique: 14 },
    );
    const second = await newSession('2025-03-01T10:00:00Z', 'reassessment', {
      lexique: 26,
      erreurs: 3,
    });

    const measures = (
      await auth()
        .get(`/api/sessions/progress?patientId=${patientId}`)
        .expect(200)
    ).body;
    const lexique = measures.find(
      (m: { label: string }) => m.label === 'Lexique — score',
    );
    expect(
      lexique.points.map(
        (p: {
          sessionId: string;
          z: number;
          level: string;
          ageMonths: number;
        }) => [p.sessionId, p.ageMonths, p.z, p.level],
      ),
    ).toEqual([
      [first, 72, -1.5, 'fragile'],
      [second, 84, 0.5, 'normal'],
    ]);
    expect(
      measures.find(
        (m: { label: string }) => m.label === 'Erreurs de répétition',
      ).points,
    ).toHaveLength(1);
    await auth(otherToken)
      .get(`/api/sessions/progress?patientId=${patientId}`)
      .expect(404);

    await auth()
      .post(`/api/sessions/${second}/report`)
      .send({ source: 'blank' })
      .expect(201);
    const res = await auth()
      .post(`/api/sessions/${second}/report/assist`)
      .send({ action: 'progress' })
      .expect(200);
    const text = res.text
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as { text?: string })
      .flatMap((e) => (typeof e.text === 'string' ? [e.text] : []))
      .join('');
    expect(text).toContain(
      'Lexique — score : 14 / 30 (−1,50 ET, zone de fragilité) le 1 mars 2024 → 26 / 30 (+0,50 ET, dans la norme) ; en progrès.',
    );
    expect(text).not.toContain('Erreurs');

    await auth()
      .post(`/api/sessions/${first}/report`)
      .send({ source: 'blank' })
      .expect(201);
    const none = await auth()
      .post(`/api/sessions/${first}/report/assist`)
      .send({ action: 'progress' })
      .expect(400);
    expect(none.body.code).toBe('nothing_to_compare');
  });

  it('shows AI use per clinic to platform staff only', async () => {
    await http
      .get('/api/admin/ai-usage')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    const me = (await auth().get('/api/auth/me').expect(200)).body as {
      id: string;
    };
    await db
      .update(users)
      .set({ isPlatformAdmin: true })
      .where(eq(users.id, me.id));
    const usage = (
      await http
        .get('/api/admin/ai-usage?days=30')
        .set('Authorization', `Bearer ${token}`)
        .expect(200)
    ).body;
    const clinic = usage.clinics.find(
      (c: { name: string }) => c.name === 'Cabinet reports@example.ma',
    );
    expect(clinic.byPurpose.report_draft).toBe(1);
    expect(usage.prices).toEqual({
      inputPerMTok: 4,
      outputPerMTok: 20,
      currency: 'USD',
    });
    await http
      .get('/api/admin/ai-usage?days=12')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    await db
      .update(users)
      .set({ isPlatformAdmin: false })
      .where(eq(users.id, me.id));
  });

  it('stores the report encrypted and logs the generation without content', async () => {
    const [row] = await db
      .select()
      .from(reports)
      .where(eq(reports.sessionId, sessionId));
    expect(row.content).toMatch(/^v1\./);
    expect(row.content).not.toContain('Ilyas');
    const gens = await db
      .select()
      .from(aiGenerations)
      .where(eq(aiGenerations.sessionId, sessionId));
    expect(gens).toHaveLength(1);
    expect(gens[0]).toMatchObject({
      purpose: 'report_draft',
      status: 'success',
      anonymized: true,
      provider: 'offline',
    });
  });

  it('refuses a second draft unless replacing, and counts versions', async () => {
    const conflict = await auth()
      .post(report())
      .send({ source: 'ai' })
      .expect(409);
    expect(conflict.body.code).toBe('report_exists');
    const replaced = await auth()
      .post(report())
      .send({ source: 'blank', replace: true })
      .expect(201);
    expect(replaced.body.version).toBe(2);
    expect(
      replaced.body.sections.every(
        (s: { content: string }) => s.content === '',
      ),
    ).toBe(true);
  });

  it('saves edited sections and rejects unknown ones', async () => {
    await auth()
      .put(report())
      .send({
        sections: [
          {
            key: 'anamnesis',
            content: 'Ilyas, 7 ans, est adressé par son école.',
          },
        ],
      })
      .expect(200);
    const r = (await auth().get(report()).expect(200)).body as Report;
    expect(r.sections[0].content).toBe(
      'Ilyas, 7 ans, est adressé par son école.',
    );
    await auth()
      .put(report())
      .send({ sections: [{ key: 'nope', content: 'x' }] })
      .expect(400);
  });

  it('finalizes only a completed session with every section written', async () => {
    const early = await auth().post(`${report()}/finalize`).expect(409);
    expect(early.body.code).toBe('session_not_completed');

    await auth()
      .put(`/api/sessions/${sessionId}/answers`)
      .send({ answers: { summary: 'Retard de langage.' } })
      .expect(200);
    await auth()
      .patch(`/api/sessions/${sessionId}`)
      .send({ status: 'completed' })
      .expect(200);

    const missing = await auth().post(`${report()}/finalize`).expect(400);
    expect(missing.body.issues.map((i: { path: string }) => i.path)).toEqual([
      'observation',
      'assessment',
      'conclusion',
      'plan',
    ]);

    await auth()
      .put(report())
      .send({
        sections: [
          { key: 'observation', content: 'Enfant coopérant.' },
          {
            key: 'assessment',
            content: 'Expression limitée. [À compléter : épreuves.]',
          },
          { key: 'conclusion', content: 'Retard de langage oral.' },
          { key: 'plan', content: 'Rééducation hebdomadaire.' },
        ],
      })
      .expect(200);
    const marker = await auth().post(`${report()}/finalize`).expect(400);
    expect(marker.body.issues.map((i: { path: string }) => i.path)).toEqual([
      'assessment',
    ]);

    await auth()
      .put(report())
      .send({
        sections: [{ key: 'assessment', content: 'Expression limitée.' }],
      })
      .expect(200);
    const done = await auth().post(`${report()}/finalize`).expect(200);
    expect(done.body).toMatchObject({
      status: 'finalized',
      finalizedBy: { firstName: 'Test' },
    });
  });

  it('locks a finalized report until reopened', async () => {
    await auth()
      .put(report())
      .send({ sections: [{ key: 'plan', content: 'x' }] })
      .expect(409);
    await auth()
      .post(report())
      .send({ source: 'blank', replace: true })
      .expect(409);
    const reopened = await auth().post(`${report()}/reopen`).expect(200);
    expect(reopened.body.status).toBe('draft');
    await auth()
      .put(report())
      .send({
        sections: [{ key: 'plan', content: 'Deux séances par semaine.' }],
      })
      .expect(200);
  });

  it('hides reports from other clinics', async () => {
    await auth(otherToken).get(report()).expect(404);
    await auth(otherToken).post(report()).send({ source: 'blank' }).expect(404);
  });
});
