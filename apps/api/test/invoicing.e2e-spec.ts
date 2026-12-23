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
const { invoices, memberships } = await import('../src/db/schema.js');
type Db = import('../src/db/db.module.js').Db;

describe('Invoicing (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let token: string;
  let otherToken: string;
  let orgId: string;
  let userId: string;
  let patientId: string;
  let actId: string;

  const as = (t = token, org?: string) => {
    const wrap = (r: request.Test) => {
      r.set('Authorization', `Bearer ${t}`);
      if (org) r.set('X-Organization-Id', org);
      return r;
    };
    return {
      get: (url: string) => wrap(http.get(url)),
      post: (url: string) => wrap(http.post(url)),
      patch: (url: string) => wrap(http.patch(url)),
      delete: (url: string) => wrap(http.delete(url)),
    };
  };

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

  async function attended(
    startsAt: string,
    patient = patientId,
    t = token,
    org?: string,
    body: object = {},
  ) {
    const a = (
      await as(t, org)
        .post('/api/appointments')
        .send({
          patientId: patient,
          startsAt,
          durationMinutes: 45,
          kind: 'therapy',
          allowOverlap: true,
          ...body,
        })
        .expect(201)
    ).body;
    await as(t, org)
      .patch(`/api/appointments/${a.id}`)
      .send({ status: 'attended' })
      .expect(200);
    return a.id as string;
  }

  const line = (appointmentId: string | null, performedOn: string) => ({
    actId,
    appointmentId,
    performedOn,
    label: 'Séance de rééducation orthophonique',
    code: 'AMO 12',
    quantity: 1,
    unitCents: 30_000,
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
    token = await signUp('factures@example.ma');
    otherToken = await signUp('factures.other@example.ma');
    userId = (await as().get('/api/auth/me').expect(200)).body.id;
    orgId = (await as().get('/api/organizations/current').expect(200)).body.id;
    patientId = (
      await as()
        .post('/api/patients')
        .send({
          firstName: 'Rayan',
          lastName: 'Alami',
          birthDate: '2018-01-15',
        })
        .expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('keeps the clinic’s tax identifiers, the clinician’s INPE and a price list', async () => {
    await as()
      .patch('/api/organizations/current')
      .send({ ice: '1234' })
      .expect(400);
    const org = (
      await as()
        .patch('/api/organizations/current')
        .send({
          ice: '001234567000089',
          taxId: '12345678',
          professionalTaxId: '25123456',
          invoiceNote: 'Exonéré de TVA.',
        })
        .expect(200)
    ).body;
    expect(org).toMatchObject({ ice: '001234567000089', taxId: '12345678' });
    expect(
      (await as().patch('/api/auth/me').send({ inpe: '091234567' }).expect(200))
        .body.inpe,
    ).toBe('091234567');

    const act = (
      await as()
        .post('/api/invoicing/acts')
        .send({
          label: 'Séance de rééducation',
          code: 'AMO 12',
          priceCents: 30_000,
          appointmentKind: 'therapy',
        })
        .expect(201)
    ).body;
    actId = act.id;
    expect(act).toMatchObject({ priceCents: 30_000, archived: false });
    await as()
      .patch(`/api/invoicing/acts/${actId}`)
      .send({ priceCents: 30_000 })
      .expect(200);
    await as(otherToken)
      .patch(`/api/invoicing/acts/${actId}`)
      .send({ priceCents: 1 })
      .expect(404);

    const cover = (
      await as()
        .patch(`/api/invoicing/patients/${patientId}/insurance`)
        .send({
          scheme: 'amo_cnss',
          number: '123456789',
          insuredName: 'Nadia Alami',
        })
        .expect(200)
    ).body;
    expect(cover).toEqual({
      scheme: 'amo_cnss',
      insurerName: null,
      number: '123456789',
      insuredName: 'Nadia Alami',
    });
  });

  it('bills attended appointments once, numbers invoices and receipts without gaps, and freezes issued invoices', async () => {
    const a1 = await attended('2026-12-08T10:00:00+01:00');
    const a2 = await attended('2026-12-10T10:00:00+01:00');
    const todo = (
      await as()
        .get(`/api/invoicing/patients/${patientId}/unbilled`)
        .expect(200)
    ).body;
    expect(todo.map((t: { appointmentId: string }) => t.appointmentId)).toEqual(
      [a1, a2],
    );
    expect(todo[0]).toMatchObject({
      performedOn: '2026-12-08',
      act: { id: actId },
    });

    const draft = (
      await as()
        .post('/api/invoicing/invoices')
        .send({
          patientId,
          payerName: 'Nadia Alami',
          lines: [line(a1, '2026-12-08')],
        })
        .expect(201)
    ).body;
    expect(draft).toMatchObject({
      status: 'draft',
      number: null,
      totalCents: 30_000,
      practitioner: { id: userId, inpe: '091234567' },
    });
    const both = (
      await as()
        .patch(`/api/invoicing/invoices/${draft.id}`)
        .send({ lines: [line(a1, '2026-12-08'), line(a2, '2026-12-10')] })
        .expect(200)
    ).body;
    expect(both.totalCents).toBe(60_000);
    expect(both.totalInWords).toBe('Six cents dirhams');
    expect(
      (await as().get(`/api/invoicing/patients/${patientId}/unbilled`)).body,
    ).toEqual([]);
    const twice = await as()
      .post('/api/invoicing/invoices')
      .send({ patientId, lines: [line(a2, '2026-12-10')] })
      .expect(409);
    expect(twice.body.code).toBe('already_billed');

    const issued = (
      await as().post(`/api/invoicing/invoices/${draft.id}/issue`).expect(200)
    ).body;
    expect(issued).toMatchObject({
      status: 'issued',
      number: 'F-2026-0001',
      patient: { name: 'Rayan Alami' },
    });
    expect(issued.clinic).toMatchObject({ ice: '001234567000089' });
    await as().post(`/api/invoicing/invoices/${draft.id}/issue`).expect(409);
    await as()
      .patch(`/api/invoicing/invoices/${draft.id}`)
      .send({ payerName: 'X' })
      .expect(409);
    await as().delete(`/api/invoicing/invoices/${draft.id}`).expect(409);
    await as()
      .patch(`/api/patients/${patientId}`)
      .send({ lastName: 'Alamy' })
      .expect(200);
    expect(
      (await as().get(`/api/invoicing/invoices/${draft.id}`)).body.patient.name,
    ).toBe('Rayan Alami');

    const pay = (body: object) =>
      as()
        .post(`/api/invoicing/invoices/${draft.id}/payments`)
        .send({ method: 'cash', paidOn: '2026-12-16', ...body });
    const first = (await pay({ amountCents: 40_000 }).expect(201)).body;
    expect(first.payments[0]).toMatchObject({
      receiptNumber: 'R-2026-0001',
      amountInWords: 'Quatre cents dirhams',
    });
    expect(first.balanceCents).toBe(20_000);
    expect((await pay({ amountCents: 30_000 }).expect(400)).body.code).toBe(
      'over_balance',
    );
    const paid = (
      await pay({
        amountCents: 20_000,
        method: 'cheque',
        reference: 'CHQ 4471',
      }).expect(201)
    ).body;
    expect(paid.balanceCents).toBe(0);
    expect(paid.payments[1].receiptNumber).toBe('R-2026-0002');

    const unpaid = (
      await as().get('/api/invoicing/invoices?status=unpaid').expect(200)
    ).body;
    expect(unpaid.invoices).toEqual([]);
    const all = (
      await as()
        .get(`/api/invoicing/invoices?patientId=${patientId}`)
        .expect(200)
    ).body;
    expect(all.totals).toEqual({
      invoicedCents: 60_000,
      paidCents: 60_000,
      balanceCents: 0,
    });

    // Cancelling: payments first (refund), then the invoice, which keeps its number.
    const blocked = await as()
      .post(`/api/invoicing/invoices/${draft.id}/cancel`)
      .send({ reason: 'Erreur de tarif' })
      .expect(409);
    expect(blocked.body.code).toBe('has_payments');
    for (const p of paid.payments)
      await as()
        .post(`/api/invoicing/invoices/${draft.id}/payments/${p.id}/cancel`)
        .expect(200);
    const cancelled = (
      await as()
        .post(`/api/invoicing/invoices/${draft.id}/cancel`)
        .send({ reason: 'Erreur de tarif' })
        .expect(200)
    ).body;
    expect(cancelled).toMatchObject({
      status: 'cancelled',
      number: 'F-2026-0001',
      balanceCents: 0,
    });
    expect(
      (await as().get(`/api/invoicing/patients/${patientId}/unbilled`)).body,
    ).toHaveLength(2);
    const again = (
      await as()
        .post('/api/invoicing/invoices')
        .send({
          patientId,
          lines: [{ ...line(a1, '2026-12-08'), unitCents: 25_000 }],
        })
        .expect(201)
    ).body;
    expect(
      (await as().post(`/api/invoicing/invoices/${again.id}/issue`).expect(200))
        .body.number,
    ).toBe('F-2026-0002');

    await as()
      .get('/api/invoicing/export?from=2026-99-99&to=2026-12-31')
      .expect(400);
    const csv = await as()
      .get('/api/invoicing/export?from=2026-01-01&to=2026-12-31')
      .expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.charCodeAt(0)).toBe(0xfeff);
    expect(csv.text).toContain('F-2026-0001;');
    expect(csv.text).toContain('Annulée;Erreur de tarif');
    expect(csv.text).toContain('F-2026-0002;');
    const receipts = await as()
      .get('/api/invoicing/export?from=2026-12-01&to=2026-12-31&kind=payments')
      .expect(200);
    expect(receipts.text).toContain(
      'R-2026-0002;2026-12-16;F-2026-0001;Rayan Alami;200,00;Chèque;CHQ 4471;oui',
    );
  });

  it('never leaves a payment on a cancelled invoice, or an issued one without lines', async () => {
    const draft = async () =>
      (
        await as()
          .post('/api/invoicing/invoices')
          .send({
            patientId,
            lines: [
              {
                performedOn: '2026-12-16',
                label: 'Séance',
                quantity: 1,
                unitCents: 10_000,
              },
            ],
          })
          .expect(201)
      ).body.id as string;
    for (let i = 0; i < 5; i++) {
      const id = await draft();
      const url = `/api/invoicing/invoices/${id}`;
      await Promise.all([as().post(`${url}/issue`), as().delete(url)]);
      const kept = await as().get(url);
      if (kept.status === 200) expect(kept.body.lines).toHaveLength(1);
      else expect(kept.status).toBe(404);

      const other = `/api/invoicing/invoices/${await draft()}`;
      await as().post(`${other}/issue`).expect(200);
      const [paid, cancelled] = await Promise.all([
        as().post(`${other}/payments`).send({
          amountCents: 10_000,
          method: 'cash',
          paidOn: '2026-12-16',
        }),
        as().post(`${other}/cancel`).send({ reason: 'Erreur' }),
      ]);
      expect(
        [paid.status, cancelled.status].filter((s) => s < 300),
      ).toHaveLength(1);
    }
  });

  it('lets the front desk bill but not cancel or export, and keeps other clinics out', async () => {
    const assistant = await signUp('factures.assistant@example.ma');
    const assistantId = (await as(assistant).get('/api/auth/me')).body.id;
    await db.insert(memberships).values({
      organizationId: orgId,
      userId: assistantId,
      role: 'assistant',
    });
    const desk = as(assistant, orgId);

    const a3 = await attended(
      '2026-12-11T10:00:00+01:00',
      patientId,
      assistant,
      orgId,
      { practitionerId: userId },
    );
    const i = (
      await desk
        .post('/api/invoicing/invoices')
        .send({ patientId, lines: [line(a3, '2026-12-11')] })
        .expect(201)
    ).body;
    expect(i.practitioner.id).toBe(userId);
    await desk.post(`/api/invoicing/invoices/${i.id}/issue`).expect(200);
    await desk
      .post(`/api/invoicing/invoices/${i.id}/payments`)
      .send({ amountCents: 30_000, method: 'card', paidOn: '2026-12-16' })
      .expect(201);
    await desk
      .post(`/api/invoicing/invoices/${i.id}/cancel`)
      .send({ reason: 'Essai' })
      .expect(403);
    await desk
      .get('/api/invoicing/export?from=2026-01-01&to=2026-12-31')
      .expect(403);
    await desk
      .post('/api/invoicing/acts')
      .send({ label: 'Bilan', priceCents: 50_000 })
      .expect(403);

    await as(otherToken).get(`/api/invoicing/invoices/${i.id}`).expect(404);
    await as(otherToken)
      .post('/api/invoicing/invoices')
      .send({ patientId, lines: [line(null, '2026-12-11')] })
      .expect(404);
    expect(
      (await as(otherToken).get('/api/invoicing/invoices').expect(200)).body
        .invoices,
    ).toEqual([]);
  });

  it('keeps issued invoices as accounting records when the file is erased, and drops drafts', async () => {
    const p = (
      await as()
        .post('/api/patients')
        .send({
          firstName: 'Lina',
          lastName: 'Berrada',
          birthDate: '2016-05-02',
        })
        .expect(201)
    ).body.id;
    const a = await attended('2026-12-09T15:00:00+01:00', p);
    const issued = (
      await as()
        .post('/api/invoicing/invoices')
        .send({ patientId: p, lines: [line(a, '2026-12-09')] })
        .expect(201)
    ).body;
    await as().post(`/api/invoicing/invoices/${issued.id}/issue`).expect(200);
    const draft = (
      await as()
        .post('/api/invoicing/invoices')
        .send({ patientId: p, lines: [line(null, '2026-12-12')] })
        .expect(201)
    ).body;
    const exported = (
      await as().get(`/api/privacy/patients/${p}/export`).expect(200)
    ).body;
    expect(exported.invoices).toHaveLength(2);

    await as().post(`/api/patients/${p}/archive`).expect(200);
    const res = (
      await as()
        .post(`/api/privacy/patients/${p}/erase`)
        .send({ confirmLastName: 'Berrada' })
        .expect(200)
    ).body;
    expect(res.counts.invoicesKept).toBe(1);
    const [kept] = await db
      .select()
      .from(invoices)
      .where(eq(invoices.id, issued.id));
    expect(kept.patientId).toBeNull();
    expect(
      (await as().get(`/api/invoicing/invoices/${issued.id}`).expect(200)).body
        .patient.name,
    ).toBe('Lina Berrada');
    expect(
      await db.select().from(invoices).where(eq(invoices.id, draft.id)),
    ).toEqual([]);
  });

  it('adds up, per patient, what was charged, paid and is still owed', async () => {
    const res = (await as().get('/api/invoicing/balances').expect(200)).body;
    const list = (await as().get('/api/invoicing/invoices').expect(200)).body;
    expect(res.totals.chargedCents).toBe(list.totals.invoicedCents);
    expect(res.totals.paidCents).toBe(list.totals.paidCents);
    expect(res.totals.balanceCents).toBe(list.totals.balanceCents);
    for (const row of res.patients) {
      expect(row.balanceCents).toBe(row.chargedCents - row.paidCents);
      const mine = list.invoices.filter(
        (i: { patientId: string | null; status: string }) =>
          i.patientId === row.patientId && i.status === 'issued',
      );
      expect(row.invoiceCount).toBe(mine.length);
    }
    // Most owed first; the erased file's invoice is grouped without a name.
    const owed = res.patients.map(
      (r: { balanceCents: number }) => r.balanceCents,
    );
    expect(owed).toEqual([...owed].sort((a, b) => b - a));
    expect(
      res.patients.some(
        (r: { patientId: string | null }) => r.patientId === null,
      ),
    ).toBe(true);
    const named = res.patients.find(
      (r: { patientId: string | null }) => r.patientId === patientId,
    );
    expect(named.patientName).toBeTruthy();
    expect(
      (await as(otherToken).get('/api/invoicing/balances').expect(200)).body
        .patients,
    ).toEqual([]);
  });

  it('asks before recording the same payment twice', async () => {
    const invoice = (
      await as()
        .post('/api/invoicing/invoices')
        .send({
          patientId,
          lines: [
            {
              performedOn: '2026-12-16',
              label: 'Séance',
              quantity: 1,
              unitCents: 30_000,
            },
          ],
        })
        .expect(201)
    ).body;
    const url = `/api/invoicing/invoices/${invoice.id}`;
    await as().post(`${url}/issue`).expect(200);
    const pay = (extra: object = {}) =>
      as()
        .post(`${url}/payments`)
        .send({
          amountCents: 10_000,
          method: 'cheque',
          paidOn: '2026-12-16',
          reference: 'A',
          ...extra,
        });
    // A retry sent at the same moment: one goes through.
    const both = await Promise.all([pay(), pay()]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await pay().expect(409)).body.code).toBe('duplicate_payment');
    await pay({ reference: 'B' }).expect(201);
    const last = await pay({ allowDuplicate: true }).expect(201);
    expect(last.body).toMatchObject({ paidCents: 30_000, balanceCents: 0 });
  });
});
