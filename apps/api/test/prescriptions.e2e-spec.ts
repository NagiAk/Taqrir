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
const schema = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

const day = (offset: number, hour = 10) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset);
  d.setUTCHours(hour, 0, 0, 0);
  return d;
};
const iso = (offset: number) => day(offset).toISOString().slice(0, 10);

describe('Medical prescriptions and the session calendar (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let otherToken: string;
  let patientId: string;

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
        firstName: 'Hanane',
        lastName: 'Ouazzani',
        profession: 'speech_therapy',
        organization: { name: 'Cabinet Hanane', kind: 'clinic' },
      })
      .expect(201);
    await confirmPhone(app, http, res.body.accessToken);
    return res.body.accessToken as string;
  }

  const session = (offset: number, attendance = 'present') =>
    as()
      .post('/api/therapy/sessions')
      .send({
        patientId,
        occurredAt: day(offset).toISOString(),
        durationMinutes: 30,
        attendance,
      })
      .expect(201);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DB);
    http = request(app.getHttpServer());
    token = await signUp('prescriptions@example.ma');
    otherToken = await signUp('prescriptions.other@example.ma');
    patientId = (
      await as()
        .post('/api/patients')
        .send({
          firstName: 'Mehdi',
          lastName: 'Lahlou',
          birthDate: '1985-05-05',
        })
        .expect(201)
    ).body.id;
    await as()
      .post(`/api/patients/${patientId}/consents`)
      .send({
        type: 'data_processing',
        grantedBy: 'patient',
        method: 'paper_signed',
      })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  it('counts attended sessions against the prescription open that day', async () => {
    await session(-40); // before any prescription
    const first = await as()
      .post('/api/therapy/prescriptions')
      .send({
        patientId,
        prescriberName: 'Dr Amine Chraibi',
        prescriberSpecialty: 'Neurologue',
        prescribedOn: iso(-30),
        sessionsPrescribed: 3,
        indication: 'Rééducation de la parole après AVC.',
      })
      .expect(201);
    expect(first.body).toMatchObject({ used: 0, remaining: 3 });
    await session(-28);
    await session(-21, 'absent'); // not counted
    await session(-14);
    await session(-7);
    await session(-6); // one more than prescribed

    let list = await as()
      .get(`/api/therapy/prescriptions?patientId=${patientId}`)
      .expect(200);
    expect(list.body.prescriptions[0]).toMatchObject({
      id: first.body.id,
      used: 4,
      remaining: -1,
      indication: 'Rééducation de la parole après AVC.',
    });
    expect(list.body.uncovered).toEqual({ count: 1, since: iso(-40) });

    const renewal = await as()
      .post('/api/therapy/prescriptions')
      .send({
        patientId,
        prescriberName: 'Dr Amine Chraibi',
        prescribedOn: iso(-6),
        sessionsPrescribed: 10,
      })
      .expect(201);
    expect(renewal.body).toMatchObject({ used: 1, remaining: 9 });
    list = await as()
      .get(`/api/therapy/prescriptions?patientId=${patientId}`)
      .expect(200);
    expect(
      list.body.prescriptions.map((p: { used: number }) => p.used),
    ).toEqual([1, 3]);

    const open = await as()
      .patch(`/api/therapy/prescriptions/${renewal.body.id}`)
      .send({ sessionsPrescribed: null })
      .expect(200);
    expect(open.body.remaining).toBeNull();

    const [row] = await db
      .select()
      .from(schema.prescriptions)
      .where(eq(schema.prescriptions.id, first.body.id));
    expect(row.indicationEnc).not.toContain('AVC');

    await as(otherToken)
      .get(`/api/therapy/prescriptions/${first.body.id}/calendar`)
      .expect(404);
    await as(otherToken)
      .get(`/api/therapy/prescriptions?patientId=${patientId}`)
      .expect(404);
  });

  it('prints the session calendar with the cover and the practitioner', async () => {
    const list = await as()
      .get(`/api/therapy/prescriptions?patientId=${patientId}`)
      .expect(200);
    const first = list.body.prescriptions[1];
    const cal = await as()
      .get(`/api/therapy/prescriptions/${first.id}/calendar`)
      .expect(200);
    expect(cal.body.patient).toEqual({
      firstName: 'Mehdi',
      lastName: 'Lahlou',
      birthDate: '1985-05-05',
    });
    expect(cal.body.clinic.name).toBe('Cabinet Hanane');
    expect(cal.body.prescription).toMatchObject({
      prescriberName: 'Dr Amine Chraibi',
      used: 3,
    });
    expect(cal.body.sessions.map((s: { number: number }) => s.number)).toEqual([
      1, 2, 3,
    ]);
    expect(cal.body.practitioners).toHaveLength(1);
    expect(cal.body.practitioners[0]).toMatchObject({
      firstName: 'Hanane',
      lastName: 'Ouazzani',
    });

    const closed = await as()
      .patch(`/api/therapy/prescriptions/${first.id}`)
      .send({ closed: true })
      .expect(200);
    expect(closed.body.closedAt).toBeTruthy();

    const audits = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'therapy.prescription_calendar'));
    expect(audits).toHaveLength(1);
  });

  it('goes with the patient export and erasure', async () => {
    const data = (
      await as().get(`/api/privacy/patients/${patientId}/export`).expect(200)
    ).body;
    expect(data.therapy.prescriptions).toHaveLength(2);
    expect(data.therapy.prescriptions[0]).toMatchObject({
      prescriber: 'Dr Amine Chraibi',
      indication: 'Rééducation de la parole après AVC.',
    });
    await as().post(`/api/patients/${patientId}/archive`).expect(200);
    await as()
      .post(`/api/privacy/patients/${patientId}/erase`)
      .send({ confirmLastName: 'Lahlou' })
      .expect(200);
    const left = await db
      .select()
      .from(schema.prescriptions)
      .where(eq(schema.prescriptions.patientId, patientId));
    expect(left).toEqual([]);
  });
});
