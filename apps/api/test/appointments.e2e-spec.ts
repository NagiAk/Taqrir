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
const { appointments, memberships } = await import('../src/db/schema.js');
const { SmsService } = await import('../src/sms/sms.service.js');
const { AppointmentRemindersService } =
  await import('../src/appointments/appointment-reminders.service.js');
type Db = import('../src/db/db.module.js').Db;

describe('Appointments (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let otherToken: string;
  let userId: string;
  let orgId: string;
  let patientId: string;

  const auth = (t = token) => ({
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
        firstName: 'Salma',
        lastName: 'Idrissi',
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
    token = await signUp('agenda@example.ma');
    otherToken = await signUp('agenda.other@example.ma');
    const me = (await auth().get('/api/auth/me').expect(200)).body;
    userId = me.id;
    orgId = (await auth().get('/api/organizations/current').expect(200)).body
      .id;
    patientId = (
      await auth()
        .post('/api/patients')
        .send({
          firstName: 'Rayan',
          lastName: 'Alami',
          birthDate: '2018-01-15',
        })
        .expect(201)
    ).body.id;
    await auth()
      .post(`/api/patients/${patientId}/guardians`)
      .send({
        relationship: 'mother',
        fullName: 'Hind Alami',
        phone: '06 61 23 45 67',
      })
      .expect(201);
  });

  afterAll(async () => {
    await app.close();
  });

  const week = {
    from: '2026-12-14T00:00:00+01:00',
    to: '2026-12-21T00:00:00+01:00',
  };
  const book = (body: object, t = token) =>
    auth(t)
      .post('/api/appointments')
      .send({
        patientId,
        startsAt: '2026-12-17T10:00:00+01:00',
        durationMinutes: 45,
        kind: 'therapy',
        ...body,
      });

  it('books, refuses double booking unless asked, and lists the week', async () => {
    const first = (await book({ note: 'Apporter le carnet' }).expect(201)).body;
    expect(first.practitioner.id).toBe(userId);
    expect(first.reminder).toMatchObject({
      enabled: true,
      to: '+212 6•• ••• •67',
      sentAt: null,
    });

    const clash = await book({ startsAt: '2026-12-17T10:30:00+01:00' }).expect(
      409,
    );
    expect(clash.body.code).toBe('overlap');
    await book({ startsAt: '2026-12-17T10:45:00+01:00' }).expect(201); // right after: fine
    await book({
      startsAt: '2026-12-17T10:30:00+01:00',
      allowOverlap: true,
    }).expect(201);

    const list = (
      await auth()
        .get(
          `/api/appointments?from=${encodeURIComponent(week.from)}&to=${encodeURIComponent(week.to)}`,
        )
        .expect(200)
    ).body;
    expect(list.reminderChannel).toBe('sms');
    expect(
      list.appointments.map((a: { startsAt: string }) => a.startsAt),
    ).toEqual([
      '2026-12-17T09:00:00.000Z',
      '2026-12-17T09:30:00.000Z',
      '2026-12-17T09:45:00.000Z',
    ]);
    expect(list.appointments[0].note).toBe('Apporter le carnet');
    const [row] = await db
      .select()
      .from(appointments)
      .where(eq(appointments.id, first.id));
    expect(row.noteEnc).not.toContain('carnet');
  });

  it('sends the reminder once, the day before, and again after a move', async () => {
    const sms = app.get(SmsService);
    const reminders = app.get(AppointmentRemindersService);
    const list = (
      await auth().get(
        `/api/appointments?from=${encodeURIComponent(week.from)}&to=${encodeURIComponent(week.to)}`,
      )
    ).body.appointments;
    for (const a of list.slice(1))
      await auth()
        .patch(`/api/appointments/${a.id}`)
        .send({ remind: false })
        .expect(200);
    const first = list[0];

    const before = sms.outbox.length;
    expect(await reminders.sweep(new Date('2026-12-16T07:00:00Z'))).toBe(0); // 26 h before
    expect(await reminders.sweep(new Date('2026-12-16T10:00:00Z'))).toBe(1);
    expect(await reminders.sweep(new Date('2026-12-16T11:00:00Z'))).toBe(0); // already sent
    const msg = sms.outbox.slice(before);
    expect(msg).toEqual([
      {
        to: '+212661234567',
        text: expect.stringContaining(
          'Rappel : rendez-vous de Rayan au Cabinet agenda@example.ma le jeudi 17 décembre à 10h00.',
        ),
      },
    ]);

    const moved = (
      await auth()
        .patch(`/api/appointments/${first.id}`)
        .send({ startsAt: '2026-12-18T15:00:00+01:00' })
        .expect(200)
    ).body;
    expect(moved.reminder.sentAt).toBeNull();
    expect(await reminders.sweep(new Date('2026-12-17T16:00:00Z'))).toBe(1);

    const later = (
      await book({ startsAt: '2026-12-19T11:00:00+01:00' }).expect(201)
    ).body;
    await auth()
      .patch(`/api/appointments/${later.id}`)
      .send({ status: 'cancelled' })
      .expect(200);
    expect(await reminders.sweep(new Date('2026-12-18T12:00:00Z'))).toBe(0);
  });

  it('lets assistants manage the calendar but not be booked, and keeps other clinics out', async () => {
    const assistant = await signUp('agenda.assistant@example.ma');
    const assistantMe = (await auth(assistant).get('/api/auth/me')).body;
    await db.insert(memberships).values({
      organizationId: orgId,
      userId: assistantMe.id,
      role: 'assistant',
    });
    const asAssistant = (body: object) =>
      http
        .post('/api/appointments')
        .set('Authorization', `Bearer ${assistant}`)
        .set('X-Organization-Id', orgId)
        .send({
          patientId,
          startsAt: '2026-12-21T09:00:00+01:00',
          durationMinutes: 30,
          kind: 'assessment',
          ...body,
        });
    await asAssistant({}).expect(400); // must pick the practitioner
    await asAssistant({ practitionerId: assistantMe.id }).expect(400);
    await asAssistant({ practitionerId: userId }).expect(201);

    await book({}, otherToken).expect(404);
    const list = (
      await auth(otherToken)
        .get(
          `/api/appointments?from=${encodeURIComponent(week.from)}&to=${encodeURIComponent(week.to)}`,
        )
        .expect(200)
    ).body;
    expect(list.appointments).toEqual([]);
  });
});
