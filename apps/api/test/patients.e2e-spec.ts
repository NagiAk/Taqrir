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
const { auditLogs, memberships, patients, patientGuardians } =
  await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

type Patient = {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  age: number | null;
  phone: string | null;
  archived: boolean;
  consents: Record<
    'data_processing' | 'audio_recording' | 'ai_processing',
    boolean
  >;
  guardians: { id: string; fullName: string; relationship: string }[];
  consentHistory: { id: string; type: string; revokedAt: string | null }[];
};

/** A date of birth `years` years ago (minus one day, so the birthday has passed). */
const bornYearsAgo = (years: number) => {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
};

describe('Patients & consent (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let clinicA: { token: string; orgId: string; userId: string };
  let clinicB: { token: string; orgId: string; userId: string };
  let child: Patient;
  let adult: Patient;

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

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DB);
    http = request(app.getHttpServer());
    clinicA = await signUp('clinic.a.patients@example.ma', 'Cabinet A');
    clinicB = await signUp('clinic.b.patients@example.ma', 'Cabinet B');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('records', () => {
    it('creates a child with a guardian', async () => {
      const res = await as(clinicA)
        .post('/api/patients')
        .send({
          firstName: 'Yassine',
          lastName: 'El Amrani',
          birthDate: bornYearsAgo(6),
          sex: 'male',
          phone: '+212 6 12 34 56 78',
          notes: 'Retard de langage signalé par l’école.',
          guardians: [
            {
              relationship: 'mother',
              fullName: 'Nadia El Amrani',
              phone: '0612345678',
            },
          ],
        })
        .expect(201);
      child = res.body;
      expect(child).toMatchObject({
        firstName: 'Yassine',
        lastName: 'El Amrani',
        age: 6,
        archived: false,
      });
      expect(child.guardians).toEqual([
        expect.objectContaining({
          fullName: 'Nadia El Amrani',
          relationship: 'mother',
        }),
      ]);
      expect(child.consents).toEqual({
        data_processing: false,
        audio_recording: false,
        ai_processing: false,
      });
    });

    it('stores identity encrypted, never in plain text', async () => {
      const [row] = await db
        .select()
        .from(patients)
        .where(eq(patients.id, child.id));
      const stored = JSON.stringify(row);
      for (const plain of [
        'Yassine',
        'Amrani',
        '12345678',
        '12 34 56 78',
        'Retard',
        child.birthDate!,
      ]) {
        expect(stored).not.toContain(plain);
      }
      expect(row.lastNameBidx).toMatch(/^[0-9a-f]{64}$/);

      const [guardian] = await db
        .select()
        .from(patientGuardians)
        .where(eq(patientGuardians.patientId, child.id));
      expect(JSON.stringify(guardian)).not.toContain('Nadia');
    });

    it('validates input', async () => {
      const res = await as(clinicA)
        .post('/api/patients')
        .send({
          firstName: '',
          lastName: 'X',
          birthDate: '2999-01-01',
          phone: 'abc',
          email: 'nope',
        })
        .expect(400);
      const paths = res.body.issues.map((i: { path: string }) => i.path);
      expect(paths).toEqual(
        expect.arrayContaining(['firstName', 'birthDate', 'phone', 'email']),
      );
    });

    it('searches names without accents or case, and by phone', async () => {
      adult = (
        await as(clinicA)
          .post('/api/patients')
          .send({
            firstName: 'Élodie',
            lastName: 'Benjelloun',
            birthDate: bornYearsAgo(34),
            phone: '0661 00 11 22',
          })
          .expect(201)
      ).body;

      const search = async (q: string) =>
        (
          await as(clinicA)
            .get(`/api/patients?search=${encodeURIComponent(q)}`)
            .expect(200)
        ).body.map((p: Patient) => p.firstName);
      expect(await search('elodie')).toEqual(['Élodie']);
      expect(await search('AMRANI yas')).toEqual(['Yassine']); // "last name first name" order works
      expect(await search('yassine benjelloun')).toEqual([]);
      expect(await search('yassine el')).toEqual(['Yassine']);
      expect(await search('el amrani yassine')).toEqual(['Yassine']);
      expect(await search('0011')).toEqual(['Élodie']);
      expect(
        (await as(clinicA).get('/api/patients').expect(200)).body,
      ).toHaveLength(2);
    });

    it('sorts the list by last name', async () => {
      const res = await as(clinicA).get('/api/patients').expect(200);
      expect(res.body.map((p: Patient) => p.lastName)).toEqual([
        'Benjelloun',
        'El Amrani',
      ]);
    });

    it('keeps patients invisible to other clinics', async () => {
      await as(clinicB).get(`/api/patients/${child.id}`).expect(404);
      await as(clinicB)
        .patch(`/api/patients/${child.id}`)
        .send({ notes: 'x' })
        .expect(404);
      await as(clinicB)
        .post(`/api/patients/${child.id}/consents`)
        .send({
          type: 'data_processing',
          grantedBy: 'patient',
          method: 'paper_signed',
        })
        .expect(404);
      expect((await as(clinicB).get('/api/patients').expect(200)).body).toEqual(
        [],
      );
    });

    it('updates fields and keeps the others', async () => {
      const res = await as(clinicA)
        .patch(`/api/patients/${adult.id}`)
        .send({ phone: null, lastName: 'Benjelloun-Alaoui' })
        .expect(200);
      expect(res.body).toMatchObject({
        phone: null,
        lastName: 'Benjelloun-Alaoui',
        firstName: 'Élodie',
      });
    });

    it('logs every view of a patient record', async () => {
      await as(clinicA).get(`/api/patients/${child.id}`).expect(200);
      const views = await db
        .select({ id: auditLogs.id })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.action, 'patient.view'),
            eq(auditLogs.entityId, child.id),
          ),
        );
      expect(views.length).toBeGreaterThan(0);
    });
  });

  describe('consent', () => {
    it('refuses consent from a minor', async () => {
      const res = await as(clinicA)
        .post(`/api/patients/${child.id}/consents`)
        .send({
          type: 'data_processing',
          grantedBy: 'patient',
          method: 'paper_signed',
        })
        .expect(400);
      expect(res.body.message).toContain('mineur');
    });

    it('requires a guardian of this patient', async () => {
      await as(clinicA)
        .post(`/api/patients/${child.id}/consents`)
        .send({
          type: 'data_processing',
          grantedBy: 'guardian',
          method: 'paper_signed',
        })
        .expect(400);
      const other = await as(clinicA)
        .post(`/api/patients/${adult.id}/guardians`)
        .send({ relationship: 'other', fullName: 'Karim Benjelloun' })
        .expect(201);
      await as(clinicA)
        .post(`/api/patients/${child.id}/consents`)
        .send({
          type: 'data_processing',
          grantedBy: 'guardian',
          guardianId: other.body.guardians[0].id,
          method: 'paper_signed',
        })
        .expect(400);
    });

    it('records consent given by a parent, once', async () => {
      const guardianId = child.guardians[0].id;
      const body = {
        type: 'data_processing',
        grantedBy: 'guardian',
        guardianId,
        method: 'paper_signed',
      };
      const res = await as(clinicA)
        .post(`/api/patients/${child.id}/consents`)
        .send(body)
        .expect(201);
      expect(res.body.consents).toEqual({
        data_processing: true,
        audio_recording: false,
        ai_processing: false,
      });
      await as(clinicA)
        .post(`/api/patients/${child.id}/consents`)
        .send(body)
        .expect(409);

      await as(clinicA)
        .post(`/api/patients/${child.id}/consents`)
        .send({
          type: 'audio_recording',
          grantedBy: 'guardian',
          guardianId,
          method: 'verbal_recorded',
        })
        .expect(201);
      const list = await as(clinicA)
        .get('/api/patients?search=yassine')
        .expect(200);
      expect(list.body[0].consents).toEqual({
        data_processing: true,
        audio_recording: true,
        ai_processing: false,
      });
    });

    it('lets an adult consent for themselves', async () => {
      const res = await as(clinicA)
        .post(`/api/patients/${adult.id}/consents`)
        .send({
          type: 'ai_processing',
          grantedBy: 'patient',
          method: 'in_app_signature',
        })
        .expect(201);
      expect(res.body.consents.ai_processing).toBe(true);
    });

    it('withdraws consent and keeps the history', async () => {
      const before = (
        await as(clinicA).get(`/api/patients/${child.id}`).expect(200)
      ).body as Patient;
      const audio = before.consentHistory.find(
        (c) => c.type === 'audio_recording',
      )!;

      const res = await as(clinicA)
        .post(`/api/patients/${child.id}/consents/${audio.id}/revoke`)
        .expect(200);
      expect(res.body.consents.audio_recording).toBe(false);
      expect(
        res.body.consentHistory.find((c: { id: string }) => c.id === audio.id)
          .revokedAt,
      ).not.toBeNull();

      await as(clinicA)
        .post(`/api/patients/${child.id}/consents`)
        .send({
          type: 'audio_recording',
          grantedBy: 'guardian',
          guardianId: before.guardians[0].id,
          method: 'paper_signed',
        })
        .expect(201);
    });

    it('protects a guardian who gave consent from deletion', async () => {
      await as(clinicA)
        .delete(`/api/patients/${child.id}/guardians/${child.guardians[0].id}`)
        .expect(409);
      const removable = (
        await as(clinicA).get(`/api/patients/${adult.id}`).expect(200)
      ).body.guardians[0].id;
      const res = await as(clinicA)
        .delete(`/api/patients/${adult.id}/guardians/${removable}`)
        .expect(200);
      expect(res.body.guardians).toEqual([]);
    });
  });

  describe('archiving', () => {
    it('hides archived patients from the list and can restore them', async () => {
      await as(clinicA).post(`/api/patients/${adult.id}/archive`).expect(200);
      const active = await as(clinicA).get('/api/patients').expect(200);
      expect(active.body.map((p: Patient) => p.id)).not.toContain(adult.id);
      const archived = await as(clinicA)
        .get('/api/patients?archived=true')
        .expect(200);
      expect(archived.body.map((p: Patient) => p.id)).toEqual([adult.id]);

      await as(clinicA).post(`/api/patients/${adult.id}/restore`).expect(200);
      expect(
        (await as(clinicA).get('/api/patients').expect(200)).body,
      ).toHaveLength(2);
    });

    it('does not let an assistant archive, but lets them manage records', async () => {
      await db.insert(memberships).values({
        organizationId: clinicA.orgId,
        userId: clinicB.userId,
        role: 'assistant',
      });
      const assistant = (url: string) =>
        as(clinicB).post(url).set('X-Organization-Id', clinicA.orgId);
      await assistant(`/api/patients/${child.id}/archive`).expect(403);
      await assistant('/api/patients')
        .send({ firstName: 'Sara', lastName: 'Idrissi' })
        .expect(201);
    });
  });
});
