import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, inArray } from 'drizzle-orm';
import { readdir } from 'node:fs/promises';
import request from 'supertest';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DB } = await import('../src/db/db.module.js');
const { RecordingsService } =
  await import('../src/recordings/recordings.service.js');
const schema = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

const AUDIO = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(2048, 3)]);

describe('Privacy: export, access log, erasure, retention (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let otherToken: string;
  let orgId: string;
  let patientId: string;
  let sessionId: string;
  let recordingId: string;
  let storageKey: string;

  const as = (t = token) => ({
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${t}`),
    post: (url: string) => http.post(url).set('Authorization', `Bearer ${t}`),
    put: (url: string) => http.put(url).set('Authorization', `Bearer ${t}`),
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
        lastName: 'Chraibi',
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
    token = await signUp('privacy@example.ma');
    otherToken = await signUp('privacy.other@example.ma');
    orgId = (await as().get('/api/organizations/current').expect(200)).body.id;

    patientId = (
      await as()
        .post('/api/patients')
        .send({
          firstName: 'Rayan',
          lastName: 'Ālami',
          birthDate: '2017-05-02',
          notes: 'Suivi ORL',
        })
        .expect(201)
    ).body.id;
    await as()
      .post(`/api/patients/${patientId}/guardians`)
      .send({
        relationship: 'mother',
        fullName: 'Hind Alami',
        phone: '06 61 00 00 01',
      })
      .expect(201);
    const guardianId = (await as().get(`/api/patients/${patientId}`)).body
      .guardians[0].id;
    for (const type of ['data_processing', 'audio_recording']) {
      await as()
        .post(`/api/patients/${patientId}/consents`)
        .send({
          type,
          grantedBy: 'guardian',
          guardianId,
          method: 'paper_signed',
        })
        .expect(201);
    }

    const templates = await as()
      .get('/api/templates?profession=speech_therapy')
      .expect(200);
    sessionId = (
      await as()
        .post('/api/sessions')
        .send({
          patientId,
          templateId: templates.body[0].id,
          kind: 'initial_assessment',
          spokenLanguages: ['fr'],
        })
        .expect(201)
    ).body.id;
    await as()
      .put(`/api/sessions/${sessionId}/answers`)
      .send({
        answers: { reason: 'Difficultés de langage signalées par l’école.' },
      })
      .expect(200);
    await as()
      .post(`/api/sessions/${sessionId}/report`)
      .send({ source: 'blank' })
      .expect(201);
    recordingId = (
      await as()
        .post(`/api/sessions/${sessionId}/recordings`)
        .field('durationMs', '60000')
        .attach('audio', AUDIO, {
          filename: 'a.webm',
          contentType: 'audio/webm',
        })
        .expect(201)
    ).body.id;
    await app.get(RecordingsService).settled(recordingId);
    [{ storageKey }] = await db
      .select({ storageKey: schema.recordings.storageKey })
      .from(schema.recordings)
      .where(eq(schema.recordings.id, recordingId));

    const goal = (
      await as()
        .post('/api/therapy/goals')
        .send({ patientId, title: 'Produire /ch/ en mots', scale: 'percent' })
        .expect(201)
    ).body;
    await as()
      .post('/api/therapy/sessions')
      .send({
        patientId,
        occurredAt: '2026-12-01T10:00:00+01:00',
        attendance: 'present',
        notes: 'Bonne séance',
        scores: [{ goalId: goal.id, value: 60 }],
      })
      .expect(201);
    await as()
      .post('/api/appointments')
      .send({
        patientId,
        startsAt: '2027-01-05T10:00:00+01:00',
        durationMinutes: 45,
        kind: 'therapy',
      })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  it('exports the whole file, readable, as a download', async () => {
    const res = await as()
      .get(`/api/privacy/patients/${patientId}/export`)
      .expect(200);
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="dossier-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    const data = res.body;
    expect(data).toMatchObject({
      format: 'taqrir.patient-export',
      patient: {
        firstName: 'Rayan',
        lastName: 'Ālami',
        birthDate: '2017-05-02',
        notes: 'Suivi ORL',
      },
      guardians: [
        {
          fullName: 'Hind Alami',
          phone: '06 61 00 00 01',
          relationship: 'mother',
        },
      ],
    });
    expect(data.consents.map((c: { type: string }) => c.type).sort()).toEqual([
      'audio_recording',
      'data_processing',
    ]);
    const [assessment] = data.assessments;
    expect(assessment.answers).toContainEqual(
      expect.objectContaining({
        answer: 'Difficultés de langage signalées par l’école.',
      }),
    );
    expect(assessment.reports).toHaveLength(1);
    expect(assessment.recordings[0].transcript[0].text).toContain(
      'Transcription hors ligne',
    );
    expect(data.therapy.goals[0]).toMatchObject({
      title: 'Produire /ch/ en mots',
      scores: [{ value: 60 }],
    });
    expect(data.therapy.sessions[0].notes).toBe('Bonne séance');
    expect(data.appointments).toHaveLength(1);

    await as(otherToken)
      .get(`/api/privacy/patients/${patientId}/export`)
      .expect(404);
  });

  it('shows who opened the file and its parts', async () => {
    const log = (
      await as()
        .get(`/api/privacy/patients/${patientId}/access-log`)
        .expect(200)
    ).body as { action: string; user: string }[];
    const actions = log.map((e) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'patient.create',
        'patient.export',
        'appointment.create',
      ]),
    );
    expect(actions.some((a) => a.startsWith('session.'))).toBe(true);
    expect(log[0].user).toBe('Nadia Chraibi');
  });

  it('erases the file for good, for managers only, archived and confirmed', async () => {
    const assistant = await signUp('privacy.assistant@example.ma');
    const assistantId = (await as(assistant).get('/api/auth/me')).body.id;
    await db.insert(schema.memberships).values({
      organizationId: orgId,
      userId: assistantId,
      role: 'assistant',
    });
    await http
      .post(`/api/privacy/patients/${patientId}/erase`)
      .set('Authorization', `Bearer ${assistant}`)
      .set('X-Organization-Id', orgId)
      .send({ confirmLastName: 'Ālami' })
      .expect(403);

    await as()
      .post(`/api/privacy/patients/${patientId}/erase`)
      .send({ confirmLastName: 'Ālami' })
      .expect(400); // not archived
    await as().post(`/api/patients/${patientId}/archive`).expect(200);
    const wrong = await as()
      .post(`/api/privacy/patients/${patientId}/erase`)
      .send({ confirmLastName: 'Alaoui' })
      .expect(400);
    expect(wrong.body.code).toBe('confirmation_mismatch');

    const res = await as()
      .post(`/api/privacy/patients/${patientId}/erase`)
      .send({ confirmLastName: ' alami ' })
      .expect(200);
    expect(res.body.counts).toEqual({
      assessments: 1,
      reports: 1,
      recordings: 1,
      therapyGoals: 1,
      therapySessions: 1,
      homeExercises: 0,
      appointments: 1,
      invoicesKept: 0,
    });

    await as().get(`/api/patients/${patientId}`).expect(404);
    const left = await Promise.all([
      db
        .select()
        .from(schema.patients)
        .where(eq(schema.patients.id, patientId)),
      db
        .select()
        .from(schema.patientGuardians)
        .where(eq(schema.patientGuardians.patientId, patientId)),
      db
        .select()
        .from(schema.consents)
        .where(eq(schema.consents.patientId, patientId)),
      db
        .select()
        .from(schema.assessmentSessions)
        .where(eq(schema.assessmentSessions.id, sessionId)),
      db
        .select()
        .from(schema.answers)
        .where(eq(schema.answers.sessionId, sessionId)),
      db
        .select()
        .from(schema.reports)
        .where(eq(schema.reports.sessionId, sessionId)),
      db
        .select()
        .from(schema.recordings)
        .where(eq(schema.recordings.id, recordingId)),
      db
        .select()
        .from(schema.transcriptSegments)
        .where(eq(schema.transcriptSegments.recordingId, recordingId)),
      db
        .select()
        .from(schema.therapyGoals)
        .where(eq(schema.therapyGoals.patientId, patientId)),
      db
        .select()
        .from(schema.therapySessions)
        .where(eq(schema.therapySessions.patientId, patientId)),
      db
        .select()
        .from(schema.appointments)
        .where(eq(schema.appointments.patientId, patientId)),
    ]);
    expect(left.map((rows) => rows.length)).toEqual(Array(left.length).fill(0));
    expect(await readdir(process.env.AUDIO_STORAGE_DIR!)).not.toContain(
      storageKey,
    );

    // The audit trail stays, with counts and no names.
    const audit = await db
      .select()
      .from(schema.auditLogs)
      .where(inArray(schema.auditLogs.entityId, [patientId]));
    const erase = audit.find((a) => a.action === 'patient.erase');
    expect(erase?.metadata).toEqual(res.body.counts);
    expect(JSON.stringify(audit)).not.toMatch(/Rayan|lami/);
  });

  it('lists files past the retention period', async () => {
    const empty = (await as().get('/api/privacy/retention').expect(200)).body;
    expect(empty).toEqual({ retentionYears: null, due: [] });
    await as()
      .patch('/api/organizations/current')
      .send({ retentionYears: 10 })
      .expect(200);

    const old = (
      await as()
        .post('/api/patients')
        .send({ firstName: 'Omar', lastName: 'Ancien' })
        .expect(201)
    ).body.id;
    const recent = (
      await as()
        .post('/api/patients')
        .send({ firstName: 'Sara', lastName: 'Récente' })
        .expect(201)
    ).body.id;
    const longAgo = new Date('2014-03-01T10:00:00Z');
    await db
      .update(schema.patients)
      .set({ updatedAt: longAgo })
      .where(inArray(schema.patients.id, [old, recent]));
    await as()
      .post('/api/appointments')
      .send({
        patientId: recent,
        startsAt: '2026-11-03T10:00:00+01:00',
        durationMinutes: 30,
        kind: 'other',
      })
      .expect(201);
    await db
      .update(schema.patients)
      .set({ updatedAt: longAgo })
      .where(eq(schema.patients.id, recent));

    const review = (await as().get('/api/privacy/retention').expect(200)).body;
    expect(review.retentionYears).toBe(10);
    expect(review.due).toEqual([
      {
        id: old,
        firstName: 'Omar',
        lastName: 'Ancien',
        lastActivityAt: longAgo.toISOString(),
        archived: false,
      },
    ]);
  });
});
