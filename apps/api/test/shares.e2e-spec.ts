import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { desc, eq } from 'drizzle-orm';
import request from 'supertest';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DB } = await import('../src/db/db.module.js');
const { SharesService } = await import('../src/shares/shares.service.js');
const { SmsService } = await import('../src/sms/sms.service.js');
const schema = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

// As big as a drawing on a high-resolution screen: more than Express takes by default.
const SIGNATURE = `data:image/png;base64,${Buffer.alloc(150_000, 'fake-png').toString('base64')}`;

describe('Sharing with families (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let otherToken: string;
  let patientId: string;
  let guardianId: string;
  let sessionId: string;

  const as = (t = token) => ({
    get: (url: string) => http.get(url).set('Authorization', `Bearer ${t}`),
    post: (url: string) => http.post(url).set('Authorization', `Bearer ${t}`),
    put: (url: string) => http.put(url).set('Authorization', `Bearer ${t}`),
    patch: (url: string) => http.patch(url).set('Authorization', `Bearer ${t}`),
  });
  const linkToken = (url: string) => url.split('/p/')[1];

  async function signUp(email: string) {
    const res = await http
      .post('/api/auth/register')
      .send({
        email,
        password: 'correct-horse-battery',
        phone: testPhone(),
        firstName: 'Amal',
        lastName: 'Bennis',
        profession: 'speech_therapy',
        organization: { name: 'Cabinet Amal', kind: 'clinic' },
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
    token = await signUp('shares@example.ma');
    otherToken = await signUp('shares.other@example.ma');

    patientId = (
      await as()
        .post('/api/patients')
        .send({ firstName: 'Ines', lastName: 'Tazi', birthDate: '2018-06-20' })
        .expect(201)
    ).body.id;
    await as()
      .post(`/api/patients/${patientId}/guardians`)
      .send({
        relationship: 'mother',
        fullName: 'Leila Tazi',
        phone: '06 70 11 22 33',
      })
      .expect(201);
    guardianId = (await as().get(`/api/patients/${patientId}`)).body
      .guardians[0].id;
    await as()
      .post(`/api/patients/${patientId}/consents`)
      .send({
        type: 'data_processing',
        grantedBy: 'guardian',
        guardianId,
        method: 'paper_signed',
      })
      .expect(201);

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
      .send({ answers: { reason: 'Langage.', summary: 'Retard de langage.' } })
      .expect(200);
    await as()
      .post(`/api/sessions/${sessionId}/report`)
      .send({ source: 'blank' })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  const shareReport = (body: object = {}) =>
    as()
      .post('/api/shares')
      .send({
        kind: 'report',
        patientId,
        sessionId,
        guardianId,
        days: 7,
        ...body,
      });

  it('shares only a finalized report, with a parent for a minor', async () => {
    const draft = await shareReport().expect(409);
    expect(draft.body.code).toBe('report_not_final');

    await as()
      .patch(`/api/sessions/${sessionId}`)
      .send({ status: 'completed' })
      .expect(200);
    await as()
      .put(`/api/sessions/${sessionId}/report`)
      .send({
        sections: [
          'anamnesis',
          'observation',
          'assessment',
          'conclusion',
          'plan',
        ].map((key) => ({ key, content: `Texte ${key}.` })),
      })
      .expect(200);
    await as().post(`/api/sessions/${sessionId}/report/finalize`).expect(200);

    await shareReport({ guardianId: undefined }).expect(400); // minor: a parent must receive it
    await shareReport({ days: 2 }).expect(400);
    await shareReport({})
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);
  });

  it('opens the report with the birth date, and locks after 5 wrong dates', async () => {
    const sms = app.get(SmsService);
    const before = sms.outbox.length;
    const created = (await shareReport({ sendSms: true }).expect(201)).body;
    expect(created.sms).toBe('sent');
    expect(created.share).toMatchObject({
      kind: 'report',
      status: 'active',
      recipient: { fullName: 'Leila Tazi' },
      openCount: 0,
    });
    const [msg] = sms.outbox.slice(before);
    expect(msg.to).toBe('+212670112233');
    expect(msg.text).toContain(created.url);
    expect(msg.text).not.toMatch(/Ines|Tazi|langage/i);
    const t = linkToken(created.url);
    const [row] = await db
      .select()
      .from(schema.shareLinks)
      .where(eq(schema.shareLinks.id, created.share.id));
    expect(row.tokenHash).not.toContain(t);

    const peek = (await http.get(`/api/public/shares/${t}`).expect(200)).body;
    expect(peek).toMatchObject({
      kind: 'report',
      status: 'active',
      clinic: 'Cabinet Amal',
      attemptsLeft: 5,
    });
    expect(JSON.stringify(peek)).not.toContain('Ines');

    const wrong = await http
      .post(`/api/public/shares/${t}/open`)
      .send({ birthDate: '2018-06-21' })
      .expect(400);
    expect(wrong.body).toMatchObject({
      code: 'wrong_birth_date',
      attemptsLeft: 4,
    });

    const doc = (
      await http
        .post(`/api/public/shares/${t}/open`)
        .send({ birthDate: '2018-06-20' })
        .expect(200)
    ).body;
    expect(doc).toMatchObject({
      type: 'report',
      patient: { firstName: 'Ines', lastName: 'Tazi' },
      clinic: { name: 'Cabinet Amal' },
      signer: { firstName: 'Amal' },
    });
    expect(doc.sections).toHaveLength(5);
    expect(doc.sections[0].doc.type).toBe('doc');

    const list = (
      await as().get(`/api/shares?patientId=${patientId}`).expect(200)
    ).body;
    expect(list[0]).toMatchObject({ openCount: 1, status: 'active' });
    const report = (await as().get(`/api/sessions/${sessionId}/report`)).body;
    expect(report.status).toBe('sent');

    for (let i = 0; i < 3; i++)
      await http
        .post(`/api/public/shares/${t}/open`)
        .send({ birthDate: '2000-01-01' })
        .expect(400);
    const locked = await http
      .post(`/api/public/shares/${t}/open`)
      .send({ birthDate: '2000-01-01' })
      .expect(403);
    expect(locked.body.code).toBe('locked');
    await http
      .post(`/api/public/shares/${t}/open`)
      .send({ birthDate: '2018-06-20' })
      .expect(403);
  });

  it('locks after 5 wrong dates sent at the same moment', async () => {
    const { url } = (await shareReport().expect(201)).body;
    const shares = app.get(SharesService);
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () =>
        shares.open(linkToken(url), '2000-01-01'),
      ),
    );
    const { failedAttempts } = (
      await db
        .select()
        .from(schema.shareLinks)
        .orderBy(desc(schema.shareLinks.createdAt))
        .limit(1)
    )[0];
    expect(results.every((r) => r.status === 'rejected')).toBe(true);
    expect(failedAttempts).toBe(5); // the 7 others were refused unread
    await expect(
      shares.open(linkToken(url), '2018-06-20'),
    ).rejects.toMatchObject({ response: { code: 'locked' } });
  });

  it('stops working once revoked or expired', async () => {
    const created = (await shareReport().expect(201)).body;
    const t = linkToken(created.url);
    await as().post(`/api/shares/${created.share.id}/revoke`).expect(200);
    expect(
      (
        await http
          .post(`/api/public/shares/${t}/open`)
          .send({ birthDate: '2018-06-20' })
          .expect(410)
      ).body.code,
    ).toBe('revoked');

    const other = (await shareReport({ days: 1 }).expect(201)).body;
    await db
      .update(schema.shareLinks)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.shareLinks.id, other.share.id));
    expect(
      (
        await http
          .post(`/api/public/shares/${linkToken(other.url)}/open`)
          .send({ birthDate: '2018-06-20' })
          .expect(410)
      ).body.code,
    ).toBe('expired');
    await http.get('/api/public/shares/not-a-real-token-at-all-xx').expect(404);
  });

  it('reopens a shared report for corrections and cancels the link', async () => {
    const report = `/api/sessions/${sessionId}/report`;
    const open = (url: string) =>
      http
        .post(`/api/public/shares/${linkToken(url)}/open`)
        .send({ birthDate: '2018-06-20' });
    const old = (await shareReport().expect(201)).body;
    expect((await as().get(report)).body.status).toBe('sent');

    expect((await as().post(`${report}/reopen`).expect(200)).body.status).toBe(
      'draft',
    );
    await as().post(`${report}/reopen`).expect(409);
    expect((await open(old.url).expect(410)).body.code).toBe('revoked');

    await as()
      .put(report)
      .send({ sections: [{ key: 'plan', content: 'Plan corrigé.' }] })
      .expect(200);
    await as().post(`${report}/finalize`).expect(200);
    await open(old.url).expect(410); // still cancelled once finalized again
    const fresh = (await shareReport().expect(201)).body;
    expect(JSON.stringify((await open(fresh.url).expect(200)).body)).toContain(
      'Plan corrigé.',
    );
  });

  it('records consents signed online by the parent', async () => {
    const created = (
      await as()
        .post('/api/shares')
        .send({
          kind: 'consent',
          patientId,
          guardianId,
          types: ['audio_recording', 'ai_processing'],
          days: 7,
        })
        .expect(201)
    ).body;
    const t = linkToken(created.url);
    const request = (
      await http
        .post(`/api/public/shares/${t}/open`)
        .send({ birthDate: '2018-06-20' })
        .expect(200)
    ).body;
    expect(request).toMatchObject({
      type: 'consent',
      types: ['audio_recording', 'ai_processing'],
      recipient: { fullName: 'Leila Tazi' },
      signedAt: null,
    });

    const body = {
      birthDate: '2018-06-20',
      signerName: 'Leila Tazi',
      accept: true,
      signature: SIGNATURE,
    };
    await http
      .post(`/api/public/shares/${t}/sign`)
      .send({ ...body, accept: false })
      .expect(400);
    const signed = (
      await http.post(`/api/public/shares/${t}/sign`).send(body).expect(200)
    ).body;
    expect(signed).toEqual({
      signed: true,
      granted: ['audio_recording', 'ai_processing'],
    });
    expect(
      (await http.post(`/api/public/shares/${t}/sign`).send(body).expect(409))
        .body.code,
    ).toBe('already_signed');

    const patient = (await as().get(`/api/patients/${patientId}`)).body;
    expect(patient.consents).toMatchObject({
      audio_recording: true,
      ai_processing: true,
    });
    expect(
      patient.consentHistory.find(
        (c: { type: string }) => c.type === 'ai_processing',
      ),
    ).toMatchObject({
      method: 'in_app_signature',
      grantedBy: 'guardian',
      guardianId,
    });
    const [row] = await db
      .select()
      .from(schema.shareLinks)
      .where(eq(schema.shareLinks.id, created.share.id));
    expect(row.signatureEnc).not.toContain('base64');
    const list = (await as().get(`/api/shares?patientId=${patientId}`)).body;
    expect(
      list.find((s: { id: string }) => s.id === created.share.id),
    ).toMatchObject({ status: 'signed', signerName: 'Leila Tazi' });

    await as()
      .post('/api/shares')
      .send({
        kind: 'consent',
        patientId,
        guardianId,
        types: ['ai_processing'],
        days: 7,
      })
      .expect(409);
  });

  it('shows the family’s visits in the access log and is erased with the file', async () => {
    const log = (
      await as().get(`/api/privacy/patients/${patientId}/access-log`)
    ).body as { action: string; user: string | null }[];
    expect(
      log
        .filter((e) => e.action === 'share.open')
        .every((e) => e.user === null),
    ).toBe(true);
    expect(log.some((e) => e.action === 'share.sign')).toBe(true);

    await as().post(`/api/patients/${patientId}/archive`).expect(200);
    await as()
      .post(`/api/privacy/patients/${patientId}/erase`)
      .send({ confirmLastName: 'Tazi' })
      .expect(200);
    expect(
      await db
        .select()
        .from(schema.shareLinks)
        .where(eq(schema.shareLinks.patientId, patientId)),
    ).toEqual([]);
  });
});
