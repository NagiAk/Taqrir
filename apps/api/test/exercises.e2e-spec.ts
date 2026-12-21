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
const { dayOffset } = await import('../src/therapy/exercises.service.js');
const schema = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

describe('Home exercises for families (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let otherToken: string;
  let patientId: string;
  let guardianId: string;

  const as = (t = token) => ({
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${t}`),
    post: (url: string) => http.post(url).set('Authorization', `Bearer ${t}`),
    patch: (url: string) => http.patch(url).set('Authorization', `Bearer ${t}`),
  });

  async function signUp(email: string) {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Nadia',
        lastName: 'Sefrioui',
        profession: 'speech_therapy',
        organization: { name: 'Cabinet Nadia', kind: 'clinic' },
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
    token = await signUp('exercises@example.ma');
    otherToken = await signUp('exercises.other@example.ma');

    patientId = (
      await as()
        .post('/api/patients')
        .send({
          firstName: 'Rayan',
          lastName: 'Kettani',
          birthDate: '2019-02-11',
        })
        .expect(201)
    ).body.id;
    await as()
      .post(`/api/patients/${patientId}/guardians`)
      .send({ relationship: 'father', fullName: 'Karim Kettani' })
      .expect(201);
    guardianId = (await as().get(`/api/patients/${patientId}`)).body
      .guardians[0].id;
  });

  afterAll(async () => {
    await app.close();
  });

  const exercise = (body: object = {}) =>
    as()
      .post('/api/therapy/exercises')
      .send({
        patientId,
        title: 'Souffler dans une paille',
        instructions: 'Dix fois, en faisant des bulles dans un verre d’eau.',
        timesPerWeek: 5,
        ...body,
      });

  let exerciseId: string;
  let link: string;

  it('needs the data-processing consent, and a goal of this patient', async () => {
    const blocked = await exercise().expect(409);
    expect(blocked.body.code).toBe('consent_required');
    await as()
      .post(`/api/patients/${patientId}/consents`)
      .send({
        type: 'data_processing',
        grantedBy: 'guardian',
        guardianId,
        method: 'paper_signed',
      })
      .expect(201);

    const other = (
      await as()
        .post('/api/patients')
        .send({ firstName: 'Sara', lastName: 'Alami', birthDate: '1990-01-01' })
        .expect(201)
    ).body.id;
    await as()
      .post(`/api/patients/${other}/consents`)
      .send({
        type: 'data_processing',
        grantedBy: 'patient',
        method: 'paper_signed',
      })
      .expect(201);
    const foreignGoal = (
      await as()
        .post('/api/therapy/goals')
        .send({ patientId: other, title: 'Autre objectif', scale: 'level' })
        .expect(201)
    ).body.id;
    await exercise({ goalId: foreignGoal }).expect(400);

    const goal = (
      await as()
        .post('/api/therapy/goals')
        .send({ patientId, title: 'Souffle buccal dirigé', scale: 'level' })
        .expect(201)
    ).body.id;
    const res = await exercise({ goalId: goal }).expect(201);
    exerciseId = res.body.id;
    expect(res.body).toMatchObject({
      title: 'Souffler dans une paille',
      timesPerWeek: 5,
      status: 'active',
      goalId: goal,
      log: [],
    });

    const [row] = await db
      .select()
      .from(schema.homeExercises)
      .where(eq(schema.homeExercises.id, exerciseId));
    expect(row.titleEnc).not.toContain('paille');

    await as(otherToken)
      .patch(`/api/therapy/exercises/${exerciseId}`)
      .send({ timesPerWeek: 2 })
      .expect(404);
  });

  it('shares the exercises with the family, who tick the days done', async () => {
    const created = await as()
      .post('/api/shares')
      .send({ kind: 'exercises', patientId, guardianId, days: 30 })
      .expect(201);
    link = created.body.url.split('/p/')[1];
    await as()
      .post('/api/shares')
      .send({ kind: 'exercises', patientId, guardianId, days: 3 })
      .expect(400);

    const peek = await http.get(`/api/public/shares/${link}`).expect(200);
    expect(peek.body).toMatchObject({ kind: 'exercises', status: 'active' });
    expect(JSON.stringify(peek.body)).not.toContain('Rayan');

    const open = await http
      .post(`/api/public/shares/${link}/open`)
      .send({ birthDate: '2019-02-11' })
      .expect(200);
    expect(open.body).toMatchObject({
      type: 'exercises',
      patient: { firstName: 'Rayan' },
      clinic: { name: 'Cabinet Nadia' },
      exercises: [
        {
          id: exerciseId,
          title: 'Souffler dans une paille',
          goal: 'Souffle buccal dirigé',
          log: [],
        },
      ],
    });
    expect(open.body.days).toHaveLength(7);
    expect(open.body.days[6]).toBe(open.body.today);
    // Only the first name: the link is in a parent's phone.
    expect(open.body.patient.lastName).toBeUndefined();

    const tick = (body: object) =>
      http.post(`/api/public/shares/${link}/exercise-log`).send({
        birthDate: '2019-02-11',
        exerciseId,
        date: dayOffset(0),
        done: true,
        ...body,
      });
    await tick({}).expect(200);
    // Twice the same day: still one tick, the note is added.
    const again = await tick({ note: 'Il a adoré les bulles.' }).expect(200);
    expect(again.body.exercises[0].log).toEqual([
      { date: dayOffset(0), note: 'Il a adoré les bulles.' },
    ]);
    await tick({ date: dayOffset(2) }).expect(200);
    // Not tomorrow, not two weeks ago.
    expect((await tick({ date: dayOffset(-1) }).expect(400)).body.code).toBe(
      'date_out_of_range',
    );
    await tick({ date: dayOffset(14) }).expect(400);
    // The birth date is checked on every tick.
    await tick({ birthDate: '2019-02-12' }).expect(400);
    const undone = await tick({ date: dayOffset(2), done: false }).expect(200);
    expect(undone.body.exercises[0].log).toHaveLength(1);

    const list = await as()
      .get(`/api/therapy/exercises?patientId=${patientId}`)
      .expect(200);
    expect(list.body[0].log).toEqual([
      { date: dayOffset(0), note: 'Il a adoré les bulles.' },
    ]);

    // Audited without the note.
    const audits = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'share.exercise_log'));
    expect(audits.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(audits.map((a) => a.metadata))).not.toContain(
      'bulles',
    );
  });

  it('archived exercises leave the family page and cannot be ticked', async () => {
    const archived = await as()
      .patch(`/api/therapy/exercises/${exerciseId}`)
      .send({ status: 'archived' })
      .expect(200);
    expect(archived.body.status).toBe('archived');
    expect(archived.body.archivedAt).toBeTruthy();

    const open = await http
      .post(`/api/public/shares/${link}/open`)
      .send({ birthDate: '2019-02-11' })
      .expect(200);
    expect(open.body.exercises).toEqual([]);
    await http
      .post(`/api/public/shares/${link}/exercise-log`)
      .send({
        birthDate: '2019-02-11',
        exerciseId,
        date: dayOffset(0),
        done: true,
      })
      .expect(404);

    const none = await as()
      .post('/api/shares')
      .send({ kind: 'exercises', patientId, guardianId, days: 14 })
      .expect(400);
    expect(none.body.code).toBe('no_exercise');
  });

  it('is in the patient export and goes with the erased file', async () => {
    const exported = await as()
      .get(`/api/privacy/patients/${patientId}/export`)
      .expect(200);
    const data = exported.body;
    expect(data.therapy.homeExercises[0]).toMatchObject({
      title: 'Souffler dans une paille',
      status: 'archived',
      doneOn: [{ date: dayOffset(0), note: 'Il a adoré les bulles.' }],
    });

    await as().post(`/api/patients/${patientId}/archive`).expect(200);
    await as()
      .post(`/api/privacy/patients/${patientId}/erase`)
      .send({ confirmLastName: 'Kettani' })
      .expect(200);
    const left = await db
      .select()
      .from(schema.homeExercises)
      .where(eq(schema.homeExercises.patientId, patientId));
    expect(left).toEqual([]);
    const logs = await db
      .select()
      .from(schema.homeExerciseLogs)
      .where(eq(schema.homeExerciseLogs.exerciseId, exerciseId));
    expect(logs).toEqual([]);
  });
});
