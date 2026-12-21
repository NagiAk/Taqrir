import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { and, eq } from 'drizzle-orm';
import { crc32, inflateRawSync } from 'node:zlib';
import request from 'supertest';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DB } = await import('../src/db/db.module.js');
const { MailService } = await import('../src/mail/mail.service.js');
const { RecordingsService } =
  await import('../src/recordings/recordings.service.js');
const schema = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

const AUDIO = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(4096, 7)]);
const PASSWORD = 'correct-horse-battery';

/** Reads a ZIP through its central directory and checks each entry's CRC. */
function unzip(buf: Buffer) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(end).toBeGreaterThan(0);
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const localName = buf.readUInt16LE(offset + 26);
    const start = offset + 30 + localName;
    const packed = buf.subarray(start, start + size);
    const data = method === 8 ? inflateRawSync(packed) : packed;
    expect(crc32(data) >>> 0).toBe(crc);
    files.set(name, data);
    p += 46 + nameLen;
  }
  return files;
}

describe('Clinic export (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let orgId: string;
  let userId: string;
  let patientId: string;

  const as = () => ({
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${token}`),
    post: (url: string) =>
      http.post(url).set('Authorization', `Bearer ${token}`),
    put: (url: string) => http.put(url).set('Authorization', `Bearer ${token}`),
  });
  const download = (body: object) =>
    as()
      .post('/api/privacy/clinic-export')
      .send(body)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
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

    const res = await http
      .post('/api/auth/register')
      .send({
        email: 'export.owner@example.ma',
        password: PASSWORD,
        phone: testPhone(),
        firstName: 'Samira',
        lastName: 'Bennis',
        profession: 'speech_therapy',
        organization: { name: 'Cabinet Bennis', kind: 'clinic' },
      })
      .expect(201);
    token = res.body.accessToken;
    await confirmPhone(app, http, token);
    orgId = (await as().get('/api/organizations/current').expect(200)).body.id;
    userId = (await as().get('/api/auth/me').expect(200)).body.id;

    patientId = (
      await as()
        .post('/api/patients')
        .send({
          firstName: 'Yassine',
          lastName: 'El Fassi',
          birthDate: '2016-03-04',
        })
        .expect(201)
    ).body.id;
    for (let i = 0; i < 2; i++)
      await as()
        .post('/api/patients')
        .send({ firstName: 'Lina', lastName: 'Amrani' })
        .expect(201);

    await as()
      .post(`/api/patients/${patientId}/guardians`)
      .send({ relationship: 'mother', fullName: 'Hind El Fassi' })
      .expect(201);
    const guardianId = (await as().get(`/api/patients/${patientId}`)).body
      .guardians[0].id;
    for (const type of ['data_processing', 'audio_recording'])
      await as()
        .post(`/api/patients/${patientId}/consents`)
        .send({
          type,
          grantedBy: 'guardian',
          guardianId,
          method: 'paper_signed',
        })
        .expect(201);

    const templates = await as()
      .get('/api/templates?profession=speech_therapy')
      .expect(200);
    const sessionId = (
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
      .send({ answers: { reason: 'Retard de parole <signalé> par l’école.' } })
      .expect(200);
    await as()
      .post(`/api/sessions/${sessionId}/report`)
      .send({ source: 'blank' })
      .expect(201);
    const recordingId = (
      await as()
        .post(`/api/sessions/${sessionId}/recordings`)
        .field('durationMs', '30000')
        .attach('audio', AUDIO, {
          filename: 'a.webm',
          contentType: 'audio/webm',
        })
        .expect(201)
    ).body.id;
    await app.get(RecordingsService).settled(recordingId);
  });

  afterAll(async () => {
    await app.close();
  });

  it('asks for the password again, and only the owner may export', async () => {
    const outbox = app.get(MailService).outbox;
    const before = outbox.length;
    const wrong = await download({ password: 'not-my-password' });
    expect(wrong.status).toBe(401);
    expect(outbox.length).toBe(before);

    await db
      .update(schema.memberships)
      .set({ role: 'admin' })
      .where(
        and(
          eq(schema.memberships.organizationId, orgId),
          eq(schema.memberships.userId, userId),
        ),
      );
    try {
      expect((await download({ password: PASSWORD })).status).toBe(403);
    } finally {
      await db
        .update(schema.memberships)
        .set({ role: 'owner' })
        .where(
          and(
            eq(schema.memberships.organizationId, orgId),
            eq(schema.memberships.userId, userId),
          ),
        );
    }
  });

  it('downloads every file, reports as pages and the clinic tables', async () => {
    const res = await download({ password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.headers['content-disposition']).toMatch(
      /^attachment; filename="taqrir-Cabinet-Bennis-\d{4}-\d{2}-\d{2}\.zip"$/,
    );
    const files = unzip(res.body as Buffer);
    const names = [...files.keys()];

    for (const n of [
      'LISEZ-MOI.txt',
      'patients.csv',
      'rendez-vous.csv',
      'factures.csv',
      'encaissements.csv',
      'equipe.csv',
    ])
      expect(names).toContain(n);

    const folder = `patients/El Fassi Yassine (${patientId.slice(-8)})`;
    const dossier = JSON.parse(files.get(`${folder}/dossier.json`)!.toString());
    expect(dossier).toMatchObject({
      format: 'taqrir.patient-export',
      patient: { firstName: 'Yassine', lastName: 'El Fassi' },
    });
    expect(
      names.filter((n) =>
        /^patients\/Amrani Lina \([0-9a-f]{8}\)\/dossier\.json$/.test(n),
      ),
    ).toHaveLength(2);

    const report = names.find((n) =>
      n.startsWith(`${folder}/comptes-rendus/`),
    )!;
    expect(report).toMatch(/ - brouillon\.html$/);
    const html = files.get(report)!.toString();
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Yassine El Fassi');
    expect(html).toContain('Cabinet Bennis');

    expect(names.some((n) => n.includes('/audio/'))).toBe(false);

    const csv = files.get('patients.csv')!.toString();
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('El Fassi;Yassine;2016-03-04');
    expect(files.get('equipe.csv')!.toString()).toContain(
      'export.owner@example.ma',
    );
  });

  it('adds the audio on request, logs each file and tells the owners', async () => {
    const outbox = app.get(MailService).outbox;
    const before = outbox.length;
    const res = await download({ password: PASSWORD, includeAudio: true });
    expect(res.status).toBe(200);
    const files = unzip(res.body as Buffer);
    const audio = [...files.entries()].find(([n]) => n.includes('/audio/'));
    expect(audio?.[0]).toMatch(/\.webm$/);
    expect(audio?.[1].equals(AUDIO)).toBe(true);

    const mails = outbox.slice(before);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      to: 'export.owner@example.ma',
      subject: 'Export complet du cabinet Cabinet Bennis',
    });

    const log = await db
      .select()
      .from(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.action, 'patient.export'),
          eq(schema.auditLogs.entityId, patientId),
        ),
      );
    expect(log.length).toBeGreaterThanOrEqual(2);
    expect(log[0].metadata).toEqual({ scope: 'clinic' });
    const [whole] = await db
      .select()
      .from(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.action, 'organization.export'),
          eq(schema.auditLogs.entityId, orgId),
        ),
      )
      .limit(1);
    expect(whole.metadata).toMatchObject({ patients: 3 });
  });
});
