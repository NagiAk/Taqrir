import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { eq } from 'drizzle-orm';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import * as Y from 'yjs';
import { confirmPhone, testPhone } from './access.js';
import { loadTestEnv } from './env.js';

loadTestEnv();

const { AppModule } = await import('../src/app.module.js');
const { configureApp } = await import('../src/app.setup.js');
const { DB } = await import('../src/db/db.module.js');
const { reports, users } = await import('../src/db/schema.js');
const { ReportsService } = await import('../src/reports/reports.service.js');
const { ReportCollabService, collabDocName } =
  await import('../src/reports/report-collab.service.js');
const {
  BODY,
  bodyToSections,
  docToFragment,
  docToText,
  fragmentToDoc,
  replaceSectionInBody,
  textToDoc,
} = await import('../src/reports/rich-text.js');
type Db = import('../src/db/db.module.js').Db;

async function waitFor(check: () => boolean | Promise<boolean>, ms = 5000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timed out');
}

describe('Live co-editing and discussion on reports (e2e)', () => {
  let app: INestApplication;
  let db: Db;
  let http: ReturnType<typeof request>;
  let url: string;
  let owner: { token: string; orgId: string };
  let colleague: { token: string };
  let outsider: { token: string };
  let sessionId: string;
  let reportId: string;
  let firstKey: string;
  let sectionCount: number;
  const providers: HocuspocusProvider[] = [];

  const as = (t: string) => ({
    get: (u: string) => http.get(u).set('Authorization', `Bearer ${t}`),
    post: (u: string) => http.post(u).set('Authorization', `Bearer ${t}`),
    put: (u: string) => http.put(u).set('Authorization', `Bearer ${t}`),
  });
  const reportUrl = () => `/api/sessions/${sessionId}/report`;

  function connect(token: string) {
    const events = { failed: false, stateless: [] as string[] };
    const provider = new HocuspocusProvider({
      url,
      name: collabDocName(owner.orgId, reportId),
      token,
      onAuthenticationFailed: () => {
        events.failed = true;
      },
      onStateless: ({ payload }) => events.stateless.push(payload),
    });
    providers.push(provider);
    return {
      provider,
      events,
      section: (key = firstKey) =>
        docToText(
          bodyToSections(provider.document.getXmlFragment(BODY)).get(key) ?? {
            type: 'doc',
          },
        ),
    };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    const port = (app.getHttpServer().address() as AddressInfo).port;
    url = `ws://127.0.0.1:${port}/api/collab`;
    db = app.get(DB);
    http = request(app.getHttpServer());

    const signUp = async (email: string) => {
      const res = await http
        .post('/api/auth/register')
        .send({
          email,
          password: 'correct-horse-battery',
          phone: testPhone(),
          firstName: 'Amal',
          lastName: 'Tazi',
          profession: 'speech_therapy',
          organization: { name: `Cabinet ${email}`, kind: 'clinic' },
        })
        .expect(201);
      await confirmPhone(app, http, res.body.accessToken);
      // Inviting colleagues needs a confirmed e-mail.
      await db
        .update(users)
        .set({ emailVerifiedAt: new Date() })
        .where(eq(users.id, res.body.user.id));
      return {
        token: res.body.accessToken as string,
        orgId: res.body.user.organizations[0].id as string,
      };
    };
    owner = await signUp('collab.owner@example.ma');
    outsider = await signUp('collab.outsider@example.ma');

    const inv = await as(owner.token)
      .post('/api/organizations/current/invitations')
      .send({ email: 'collab.colleague@example.ma', role: 'practitioner' })
      .expect(201);
    const joined = await http
      .post('/api/auth/register-invited')
      .send({
        token: inv.body.acceptUrl.split('/invite/')[1],
        password: 'another-strong-pass',
        phone: testPhone(),
        firstName: 'Omar',
        lastName: 'Kettani',
        profession: 'speech_therapy',
      })
      .expect(201);
    await confirmPhone(app, http, joined.body.accessToken);
    colleague = { token: joined.body.accessToken };

    const patient = await as(owner.token)
      .post('/api/patients')
      .send({ firstName: 'Rim', lastName: 'Alami', birthDate: '1990-05-02' })
      .expect(201);
    await as(owner.token)
      .post(`/api/patients/${patient.body.id}/consents`)
      .send({
        type: 'data_processing',
        grantedBy: 'patient',
        method: 'paper_signed',
      })
      .expect(201);
    const templates = await as(owner.token)
      .get('/api/templates?profession=speech_therapy')
      .expect(200);
    const session = await as(owner.token)
      .post('/api/sessions')
      .send({
        patientId: patient.body.id,
        templateId: templates.body[0].id,
        kind: 'initial_assessment',
        spokenLanguages: ['fr'],
      })
      .expect(201);
    sessionId = session.body.id;
    const created = await as(owner.token)
      .post(reportUrl())
      .send({ source: 'blank' })
      .expect(201);
    reportId = created.body.id;
    firstKey = created.body.sections[0].key;
    sectionCount = created.body.sections.length;
    expect(created.body.sections[0].doc.type).toBe('doc');
  });

  afterAll(async () => {
    for (const p of providers) p.destroy();
    await app.close();
  });

  it('shares edits between colleagues instantly and saves them to the report', async () => {
    const a = connect(owner.token);
    const b = connect(colleague.token);
    await waitFor(() => a.provider.isSynced && b.provider.isSynced);

    a.provider.document.transact(() =>
      replaceSectionInBody(a.provider.document.getXmlFragment(BODY), firstKey, {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { level: 2 },
            content: [{ type: 'text', text: 'Bilan' }],
          },
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Langage ' },
              { type: 'text', text: 'oral', marks: [{ type: 'bold' }] },
              { type: 'text', text: ' fragile.' },
            ],
          },
        ],
      }),
    );
    await waitFor(() => b.section() === 'Bilan\nLangage oral fragile.');

    await app.get(ReportCollabService).flush(owner.orgId, reportId);
    const saved = (await as(colleague.token).get(reportUrl()).expect(200)).body
      .sections[0];
    expect(saved.content).toBe('Bilan\nLangage oral fragile.');
    expect(saved.doc.content[1].content[1]).toEqual({
      type: 'text',
      text: 'oral',
      marks: [{ type: 'bold' }],
    });

    const [row] = await db
      .select({ ydoc: reports.ydocEnc })
      .from(reports)
      .where(eq(reports.id, reportId));
    expect(row!.ydoc).toBeTruthy();
    expect(row!.ydoc).not.toContain('Langage');
  });

  it('reloads the saved document for whoever opens it next', async () => {
    for (const p of providers.splice(0)) p.destroy();
    await new Promise((r) => setTimeout(r, 300)); // let the server unload it
    const c = connect(colleague.token);
    await waitFor(() => c.provider.isSynced);
    expect(c.section()).toBe('Bilan\nLangage oral fragile.');
  });

  it('pushes REST saves and new drafts into the open document', async () => {
    const c = connect(owner.token);
    await waitFor(() => c.provider.isSynced);
    await as(owner.token)
      .put(reportUrl())
      .send({ sections: [{ key: firstKey, content: 'Réécrit via l’API' }] })
      .expect(200);
    await waitFor(() => c.section() === 'Réécrit via l’API');
  });

  it('merges an editor that kept an old copy without duplicating the page', async () => {
    const c = connect(owner.token);
    await waitFor(() => c.provider.isSynced);
    const stale = Y.encodeStateAsUpdate(c.provider.document);
    for (const p of providers.splice(0)) p.destroy();
    await new Promise((r) => setTimeout(r, 300)); // closed and unloaded
    // Changed while nobody had it open, then the old copy comes back.
    await as(owner.token)
      .put(reportUrl())
      .send({ sections: [{ key: firstKey, content: 'Modifié hors éditeur' }] })
      .expect(200);
    const d = connect(owner.token);
    Y.applyUpdate(d.provider.document, stale);
    await waitFor(() => d.provider.isSynced);
    await waitFor(() => d.section() === 'Modifié hors éditeur');
    const headings = d.provider.document
      .getXmlFragment(BODY)
      .toArray()
      .filter(
        (n) => n instanceof Y.XmlElement && n.nodeName === 'sectionHeading',
      );
    expect(headings.length).toBe(sectionCount);
  });

  it('refuses people outside the clinic', async () => {
    const x = connect(outsider.token);
    await waitFor(() => x.events.failed);
    const y = new HocuspocusProvider({
      url,
      name: `report:${owner.orgId}:not-a-report`,
      token: owner.token,
    });
    providers.push(y);
    let failed = false;
    y.on('authenticationFailed', () => (failed = true));
    await waitFor(() => failed);
  });

  it('keeps a discussion on the report and delivers messages live', async () => {
    const a = connect(owner.token);
    await waitFor(() => a.provider.isSynced);

    const posted = await as(colleague.token)
      .post(`${reportUrl()}/messages`)
      .send({ body: 'Je relis la partie langage.' })
      .expect(201);
    expect(posted.body.author).toEqual(
      expect.objectContaining({ firstName: 'Omar', lastName: 'Kettani' }),
    );
    await waitFor(() =>
      a.events.stateless.some((s) => s.includes('Je relis la partie langage.')),
    );

    const list = (
      await as(owner.token).get(`${reportUrl()}/messages`).expect(200)
    ).body;
    expect(list.map((m: { body: string }) => m.body)).toEqual([
      'Je relis la partie langage.',
    ]);
    await as(owner.token)
      .post(`${reportUrl()}/messages`)
      .send({ body: '   ' })
      .expect(400);
    await as(outsider.token).get(`${reportUrl()}/messages`).expect(404);
  });

  it('shares a finalized report read-only', async () => {
    await db
      .update(reports)
      .set({ status: 'finalized' })
      .where(eq(reports.id, reportId));
    app.get(ReportCollabService).statusChanged(owner.orgId, reportId);
    for (const p of providers.splice(0)) p.destroy();
    await new Promise((r) => setTimeout(r, 300));

    const a = connect(owner.token);
    const b = connect(colleague.token);
    await waitFor(() => a.provider.isSynced && b.provider.isSynced);
    const before = b.section();
    a.provider.document.transact(() =>
      replaceSectionInBody(
        a.provider.document.getXmlFragment(BODY),
        firstKey,
        textToDoc('Tentative'),
      ),
    );
    await new Promise((r) => setTimeout(r, 500));
    expect(b.section()).toBe(before);
    await db
      .update(reports)
      .set({ status: 'draft' })
      .where(eq(reports.id, reportId));
  });

  it('keeps a finalized report as it was, even if a save was still waiting', async () => {
    const collab = app.get(ReportCollabService);
    const content = async () =>
      (
        await db
          .select({ content: reports.content })
          .from(reports)
          .where(eq(reports.id, reportId))
      )[0]!.content;
    const before = await content();
    await db
      .update(reports)
      .set({ status: 'finalized' })
      .where(eq(reports.id, reportId));
    await collab.persist(collabDocName(owner.orgId, reportId), new Y.Doc());
    expect(await content()).toBe(before);

    // Same for a save, or a new draft, that began before a colleague finalized the report.
    const service = app.get(ReportsService) as unknown as {
      findRow(s: unknown): Promise<object>;
    };
    const findRow = service.findRow.bind(service);
    const spy = vi.spyOn(service, 'findRow').mockImplementation(async (s) => ({
      ...(await findRow(s)),
      status: 'draft',
    }));
    await as(owner.token)
      .put(reportUrl())
      .send({ sections: [{ key: firstKey, content: 'Trop tard' }] })
      .expect(409);
    await as(owner.token)
      .post(reportUrl())
      .send({ source: 'blank', replace: true })
      .expect(409);
    spy.mockRestore();
    expect(await content()).toBe(before);
    await db
      .update(reports)
      .set({ status: 'draft' })
      .where(eq(reports.id, reportId));
  });

  it('counts a template block summary as text and relays answer updates to colleagues', async () => {
    const a = connect(owner.token);
    const b = connect(colleague.token);
    await waitFor(() => a.provider.isSynced && b.provider.isSynced);
    a.provider.document.transact(() =>
      replaceSectionInBody(a.provider.document.getXmlFragment(BODY), firstKey, {
        type: 'doc',
        content: [
          {
            type: 'templateBlock',
            attrs: {
              stepKey: 'x',
              lines: ['Motif : retard de langage', 'Adressé par : école'],
            },
          },
        ],
      }),
    );
    await waitFor(
      () => b.section() === 'Motif : retard de langage\nAdressé par : école',
    );
    await app.get(ReportCollabService).flush(owner.orgId, reportId);
    const saved = (await as(owner.token).get(reportUrl()).expect(200)).body
      .sections[0];
    expect(saved.content).toBe(
      'Motif : retard de langage\nAdressé par : école',
    );
    expect(saved.doc.content[0].attrs.lines).toHaveLength(2);

    a.provider.sendStateless(JSON.stringify({ type: 'answers' }));
    await waitFor(() => b.events.stateless.some((x) => x.includes('answers')));
    expect(a.events.stateless.some((x) => x.includes('answers'))).toBe(false);
  });

  it('puts out a colleague who lost access while the report was open', async () => {
    const collab = app.get(ReportCollabService);
    for (const p of providers.splice(0)) p.destroy();
    await new Promise((r) => setTimeout(r, 300));
    const a = connect(owner.token);
    const b = connect(colleague.token);
    await waitFor(() => a.provider.isSynced && b.provider.isSynced);
    await collab.recheckAccess();
    expect(collab.connectedCount(owner.orgId, reportId)).toBe(2);

    const me = (await as(colleague.token).get('/api/auth/me').expect(200)).body;
    await http
      .delete(`/api/organizations/current/members/${me.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(204);
    await collab.recheckAccess();
    await waitFor(() => !b.provider.isSynced);
    expect(a.provider.isSynced).toBe(true);
    expect(collab.connectedCount(owner.orgId, reportId)).toBe(1);
  });

  it('converts between plain text and rich text', () => {
    const doc = new Y.Doc();
    const frag = doc.getXmlFragment('x');
    docToFragment(textToDoc('Ligne 1\n\nLigne 3'), frag);
    expect(docToText(fragmentToDoc(frag))).toBe('Ligne 1\n\nLigne 3');
  });
});
