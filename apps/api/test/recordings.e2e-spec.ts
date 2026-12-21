import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { readFile, readdir } from 'node:fs/promises';
import request from 'supertest';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DB } = await import('../src/db/db.module.js');
const { RecordingsService } =
  await import('../src/recordings/recordings.service.js');
const {
  aiGenerations,
  auditLogs,
  memberships,
  recordings,
  transcriptSegments,
} = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

type Recording = {
  id: string;
  status: string;
  mimeType: string;
  durationMs: number | null;
  audioAvailable: boolean;
  segments: { position: number; text: string; speaker: string }[];
};

// Not real audio: the API stores bytes as they come and doesn't decode them.
const AUDIO = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(4096, 7)]);

describe('Recordings & transcription (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let recs: InstanceType<typeof RecordingsService>;
  let token: string;
  let otherToken: string;
  let orgId: string;
  let patientId: string;
  let guardianId: string;
  let sessionId: string;

  const as = (t: string) => ({
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${t}`),
    post: (url: string) => http.post(url).set('Authorization', `Bearer ${t}`),
    put: (url: string) => http.put(url).set('Authorization', `Bearer ${t}`),
    patch: (url: string) => http.patch(url).set('Authorization', `Bearer ${t}`),
    delete: (url: string) =>
      http.delete(url).set('Authorization', `Bearer ${t}`),
  });
  const base = () => `/api/sessions/${sessionId}/recordings`;
  const upload = (t = token, buffer = AUDIO, type = 'audio/webm;codecs=opus') =>
    as(t)
      .post(base())
      .field('durationMs', '125000')
      .attach('audio', buffer, { filename: 'seance.webm', contentType: type });
  const consent = (type: string) =>
    as(token)
      .post(`/api/patients/${patientId}/consents`)
      .send({ type, grantedBy: 'guardian', guardianId, method: 'paper_signed' })
      .expect(201);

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
    return {
      token: res.body.accessToken as string,
      orgId: res.body.user.organizations[0].id as string,
      userId: res.body.user.id as string,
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
    recs = app.get(RecordingsService);
    http = request(app.getHttpServer());

    const me = await signUp('recordings@example.ma');
    token = me.token;
    orgId = me.orgId;
    otherToken = (await signUp('recordings.other@example.ma')).token;

    patientId = (
      await as(token)
        .post('/api/patients')
        .send({ firstName: 'Nora', lastName: 'Fassi', birthDate: '2019-05-02' })
        .expect(201)
    ).body.id;
    await as(token)
      .post(`/api/patients/${patientId}/guardians`)
      .send({ relationship: 'father', fullName: 'Omar Fassi' })
      .expect(201);
    guardianId = (await as(token).get(`/api/patients/${patientId}`)).body
      .guardians[0].id;
    await consent('data_processing');
    const templates = await as(token)
      .get('/api/templates?profession=speech_therapy')
      .expect(200);
    sessionId = (
      await as(token)
        .post('/api/sessions')
        .send({
          patientId,
          templateId: templates.body[0].id,
          kind: 'initial_assessment',
          spokenLanguages: ['ary', 'fr'],
        })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('requires the audio recording consent', async () => {
    const res = await upload().expect(409);
    expect(res.body.code).toBe('consent_required');
  });

  let rec: Recording;

  it('stores the audio encrypted and transcribes it in the background', async () => {
    await consent('audio_recording');
    const res = await upload().expect(201);
    rec = res.body;
    expect(rec).toMatchObject({
      status: 'transcribing',
      mimeType: 'audio/webm',
      durationMs: 125000,
      audioAvailable: true,
    });

    const [row] = await db
      .select()
      .from(recordings)
      .where(eq(recordings.id, rec.id));
    const dir = process.env.AUDIO_STORAGE_DIR!;
    expect(await readdir(dir)).toContain(row.storageKey);
    const stored = await readFile(`${dir}/${row.storageKey}`);
    expect(stored.includes(AUDIO.subarray(0, 64))).toBe(false);

    await recs.settled(rec.id);
    const list = (await as(token).get(base()).expect(200)).body as Recording[];
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('transcribed');
    expect(list[0].segments[0].text).toContain('Transcription hors ligne');
    expect(list[0].segments[0].text).toContain('2 min 05 s');

    const [segment] = await db
      .select()
      .from(transcriptSegments)
      .where(eq(transcriptSegments.recordingId, rec.id));
    expect(segment.textEnc).toMatch(/^v1\./);
    const [gen] = await db
      .select()
      .from(aiGenerations)
      .where(eq(aiGenerations.sessionId, sessionId));
    expect(gen).toMatchObject({
      purpose: 'transcription',
      provider: 'offline',
      status: 'success',
      audioSeconds: 125,
      anonymized: false,
    });
  });

  it('plays the audio back decrypted, and traces each listen', async () => {
    const res = await as(token)
      .get(`${base()}/${rec.id}/audio`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('audio/webm');
    expect(Buffer.compare(res.body as Buffer, AUDIO)).toBe(0);
    const actions = (
      await db
        .select({ a: auditLogs.action })
        .from(auditLogs)
        .where(eq(auditLogs.entityId, rec.id))
    ).map((r) => r.a);
    expect(actions).toEqual(
      expect.arrayContaining(['recording.upload', 'recording.listen']),
    );
  });

  it('rejects unsupported files and other clinics', async () => {
    const bad = await upload(
      token,
      Buffer.from('%PDF-1.7'),
      'application/pdf',
    ).expect(400);
    expect(bad.body.code).toBe('unsupported_audio');
    await as(token).post(base()).expect(400);
    await upload(otherToken).expect(404);
    await as(otherToken).get(base()).expect(404);
    await as(otherToken).get(`${base()}/${rec.id}/audio`).expect(404);
  });

  it('lets the practitioner correct the transcript', async () => {
    const res = await as(token)
      .put(`${base()}/${rec.id}/transcript`)
      .send({
        segments: [
          {
            position: 0,
            text: '  Nora dit « bghit nl3eb » et montre la balle.  ',
            speaker: 'patient',
          },
        ],
      })
      .expect(200);
    expect(res.body.segments[0]).toMatchObject({
      text: 'Nora dit « bghit nl3eb » et montre la balle.',
      speaker: 'patient',
    });
    expect(res.body.transcriptEditedAt).toBeTruthy();
    await as(token)
      .put(`${base()}/${rec.id}/transcript`)
      .send({ segments: [{ position: 9, text: 'x' }] })
      .expect(400);
  });

  it('feeds the transcript into the AI draft when there are no answers yet', async () => {
    await consent('ai_processing');
    // No answers at all: the transcript alone is enough to start a draft.
    await as(token)
      .post(`/api/sessions/${sessionId}/report`)
      .send({ source: 'ai' })
      .expect(201);
  });

  it('keeps assistants away from recordings', async () => {
    const assistant = await signUp('recordings.assistant@example.ma');
    await db.insert(memberships).values({
      organizationId: orgId,
      userId: assistant.userId,
      role: 'assistant',
    });
    await as(assistant.token)
      .get(base())
      .set('X-Organization-Id', orgId)
      .expect(403);
  });

  it('retries a failed transcription, and recovers jobs cut by a restart', async () => {
    await db
      .update(recordings)
      .set({ status: 'transcribing' })
      .where(eq(recordings.id, rec.id));
    await recs.onApplicationBootstrap();
    let [row] = await db
      .select()
      .from(recordings)
      .where(eq(recordings.id, rec.id));
    expect(row).toMatchObject({ status: 'failed', errorCode: 'interrupted' });

    await as(token).post(`${base()}/${rec.id}/transcribe`).expect(201);
    await recs.settled(rec.id);
    [row] = await db.select().from(recordings).where(eq(recordings.id, rec.id));
    expect(row.status).toBe('transcribed');
  });

  it('deletes the audio but keeps the transcript, then deletes everything', async () => {
    const [row] = await db
      .select()
      .from(recordings)
      .where(eq(recordings.id, rec.id));
    const dir = process.env.AUDIO_STORAGE_DIR!;

    const res = await as(token).delete(`${base()}/${rec.id}/audio`).expect(200);
    expect(res.body.audioAvailable).toBe(false);
    expect(res.body.segments).toHaveLength(1);
    expect(await readdir(dir)).not.toContain(row.storageKey);
    await as(token).get(`${base()}/${rec.id}/audio`).expect(404);
    expect(
      (await as(token).post(`${base()}/${rec.id}/transcribe`).expect(409)).body
        .code,
    ).toBe('audio_deleted');

    await as(token).delete(`${base()}/${rec.id}`).expect(204);
    expect((await as(token).get(base()).expect(200)).body).toEqual([]);
    expect(
      await db
        .select()
        .from(transcriptSegments)
        .where(eq(transcriptSegments.recordingId, rec.id)),
    ).toEqual([]);
  });

  it('refuses new recordings once the session is completed', async () => {
    await db.execute(
      `UPDATE assessment_sessions SET status = 'completed' WHERE id = '${sessionId}'`,
    );
    await upload().expect(409);
  });
});
