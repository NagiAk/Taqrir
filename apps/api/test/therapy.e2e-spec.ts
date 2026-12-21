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
const { auditLogs, therapyGoals, therapySessions } =
  await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

type Goal = {
  id: string;
  title: string;
  status: string;
  scale: string;
  points: { value: number; sessionId: string }[];
};

describe('Therapy (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let otherToken: string;
  let patientId: string;

  const auth = (t = token) => ({
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${t}`),
    post: (url: string) => http.post(url).set('Authorization', `Bearer ${t}`),
    put: (url: string) => http.put(url).set('Authorization', `Bearer ${t}`),
    patch: (url: string) => http.patch(url).set('Authorization', `Bearer ${t}`),
    delete: (url: string) =>
      http.delete(url).set('Authorization', `Bearer ${t}`),
  });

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
    token = await signUp('therapy@example.ma');
    otherToken = await signUp('therapy.other@example.ma');
    patientId = (
      await auth()
        .post('/api/patients')
        .send({ firstName: 'Nour', lastName: 'Tazi', birthDate: '2019-05-02' })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('needs the data consent before following a patient', async () => {
    const res = await auth()
      .post('/api/therapy/goals')
      .send({ patientId, title: 'Produire /ch/ en mots', scale: 'percent' })
      .expect(409);
    expect(res.body.code).toBe('consent_required');
    await auth()
      .post(`/api/patients/${patientId}/guardians`)
      .send({ relationship: 'father', fullName: 'Omar Tazi' })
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
  });

  it('keeps goals encrypted and scores them session after session', async () => {
    const ch = (
      await auth()
        .post('/api/therapy/goals')
        .send({
          patientId,
          title: 'Produire /ch/ en mots',
          target: '80 % en dénomination',
          scale: 'percent',
        })
        .expect(201)
    ).body as Goal;
    const tour = (
      await auth()
        .post('/api/therapy/goals')
        .send({
          patientId,
          title: 'Respecter le tour de parole',
          scale: 'level',
        })
        .expect(201)
    ).body as Goal;
    const [stored] = await db
      .select()
      .from(therapyGoals)
      .where(eq(therapyGoals.id, ch.id));
    expect(stored.titleEnc).not.toContain('/ch/');

    const first = (
      await auth()
        .post('/api/therapy/sessions')
        .send({
          patientId,
          occurredAt: '2026-10-05T09:00:00Z',
          durationMinutes: 45,
          attendance: 'present',
          notes: 'Bonne attention.',
          scores: [
            { goalId: ch.id, value: 40 },
            { goalId: tour.id, value: 1, note: 'Avec rappels' },
          ],
        })
        .expect(201)
    ).body;
    expect(first.scores).toHaveLength(2);
    expect(first.notes).toBe('Bonne attention.');
    const [row] = await db
      .select()
      .from(therapySessions)
      .where(eq(therapySessions.id, first.id));
    expect(row.notesEnc).not.toContain('attention');

    await auth()
      .post('/api/therapy/sessions')
      .send({
        patientId,
        occurredAt: '2026-10-12T09:00:00Z',
        attendance: 'excused',
      })
      .expect(201);
    const third = (
      await auth()
        .post('/api/therapy/sessions')
        .send({
          patientId,
          occurredAt: '2026-10-19T09:00:00Z',
          attendance: 'present',
          scores: [{ goalId: ch.id, value: 65 }],
        })
        .expect(201)
    ).body;

    let goals = (
      await auth().get(`/api/therapy/goals?patientId=${patientId}`).expect(200)
    ).body as Goal[];
    expect(
      goals.find((g) => g.id === ch.id)!.points.map((p) => p.value),
    ).toEqual([40, 65]);
    expect(
      goals.find((g) => g.id === tour.id)!.points.map((p) => p.value),
    ).toEqual([1]);

    await auth()
      .put(`/api/therapy/sessions/${third.id}`)
      .send({
        occurredAt: '2026-10-19T09:00:00Z',
        attendance: 'present',
        scores: [{ goalId: ch.id, value: 85 }],
      })
      .expect(200);
    await auth()
      .patch(`/api/therapy/goals/${ch.id}`)
      .send({ status: 'achieved' })
      .expect(200);
    goals = (
      await auth().get(`/api/therapy/goals?patientId=${patientId}`).expect(200)
    ).body as Goal[];
    expect(goals.map((g) => [g.title, g.status])).toEqual([
      ['Respecter le tour de parole', 'active'],
      ['Produire /ch/ en mots', 'achieved'],
    ]);
    expect(goals[1].points.map((p) => p.value)).toEqual([40, 85]);

    const sessions = (
      await auth()
        .get(`/api/therapy/sessions?patientId=${patientId}`)
        .expect(200)
    ).body;
    expect(sessions.map((s: { attendance: string }) => s.attendance)).toEqual([
      'present',
      'excused',
      'present',
    ]); // newest first

    await auth().delete(`/api/therapy/sessions/${third.id}`).expect(204);
    goals = (
      await auth().get(`/api/therapy/goals?patientId=${patientId}`).expect(200)
    ).body as Goal[];
    expect(goals[1].points.map((p) => p.value)).toEqual([40]);
  });

  it('refuses scores that make no sense', async () => {
    const goals = (
      await auth().get(`/api/therapy/goals?patientId=${patientId}`).expect(200)
    ).body as Goal[];
    const level = goals.find((g) => g.scale === 'level')!;
    const send = (body: object) =>
      auth()
        .post('/api/therapy/sessions')
        .send({
          patientId,
          occurredAt: '2026-11-02T09:00:00Z',
          attendance: 'present',
          ...body,
        });
    await send({ scores: [{ goalId: level.id, value: 5 }] }).expect(400); // level is 0–4
    await send({
      attendance: 'absent',
      scores: [{ goalId: level.id, value: 2 }],
    }).expect(400);
    await send({
      scores: [{ goalId: '01a27994-2609-7231-af19-91d0c0abeb81', value: 2 }],
    }).expect(400);
    await send({
      scores: [
        { goalId: level.id, value: 1 },
        { goalId: level.id, value: 2 },
      ],
    }).expect(400);
  });

  it('keeps other clinics out and audits without the content', async () => {
    await auth(otherToken)
      .get(`/api/therapy/goals?patientId=${patientId}`)
      .expect(404);
    await auth(otherToken)
      .post('/api/therapy/sessions')
      .send({
        patientId,
        occurredAt: '2026-11-02T09:00:00Z',
        attendance: 'present',
      })
      .expect(404);
    const goals = (
      await auth().get(`/api/therapy/goals?patientId=${patientId}`).expect(200)
    ).body as Goal[];
    await auth(otherToken)
      .patch(`/api/therapy/goals/${goals[0].id}`)
      .send({ status: 'stopped' })
      .expect(404);

    const logs = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.entityType, 'therapy_session')));
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining([
        'therapy.session_create',
        'therapy.session_update',
        'therapy.session_delete',
      ]),
    );
    expect(JSON.stringify(logs)).not.toContain('attention');
  });
});
