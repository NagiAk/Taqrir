import {
  HttpException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
  UnauthorizedException,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Hocuspocus, type Document } from '@hocuspocus/server';
import crossws from 'crossws/adapters/node';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { IncomingMessage, Server } from 'node:http';
import * as Y from 'yjs';
import { AccessService } from '../access/access.service.js';
import type { OrgContext } from '../common/types.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import { impersonations, reports, users } from '../db/schema.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import { SessionsService } from '../sessions/sessions.service.js';
import {
  BODY,
  bodyToSections,
  docToText,
  fragmentName,
  fragmentToDoc,
  replaceSectionInBody,
  sectionsToBody,
  textToDoc,
  type RichNode,
} from './rich-text.js';

export const COLLAB_PATH = '/api/collab';
/** How long someone who lost access can keep a report open. */
const RECHECK_MS = 60_000;
/** Largest message accepted: a whole report with its history, sent on reconnection. */
const MAX_MESSAGE_BYTES = 10 * 1024 * 1024;

export type StoredSection = {
  key: string;
  title: string;
  content: string;
  doc?: RichNode;
};

export type CollabContext = {
  userId: string;
  organizationId: string;
  reportId: string;
  name: string;
  impersonation?: string;
};

export const collabDocName = (organizationId: string, reportId: string) =>
  `report:${organizationId}:${reportId}`;
const parseDocName = (name: string) => {
  const m = /^report:([0-9a-f-]{36}):([0-9a-f-]{36})$/.exec(name);
  return m ? { organizationId: m[1]!, reportId: m[2]! } : null;
};

/**
 * Live co-editing of reports (Yjs over WebSocket, served by Hocuspocus at /api/collab on the
 * API's own HTTP server). Everyone who may open a report may edit it while it is a draft; a
 * finalized report is shared read-only. The document is saved encrypted, a couple of seconds
 * after edits, and each save also refreshes the report's sections (rich text + plain text).
 */
@Injectable()
export class ReportCollabService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(ReportCollabService.name);
  readonly hocuspocus: Hocuspocus<CollabContext>;
  private detach?: () => void;
  private recheckTimer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly crypto: CryptoService,
    private readonly jwt: JwtService,
    private readonly access: AccessService,
    private readonly orgs: OrganizationsService,
    private readonly sessions: SessionsService,
    private readonly adapterHost: HttpAdapterHost,
  ) {
    this.hocuspocus = new Hocuspocus<CollabContext>({
      quiet: true,
      debounce: 2000,
      maxDebounce: 10_000,
      onAuthenticate: (data) =>
        this.authenticate(data.token, data.documentName, data.connectionConfig),
      onLoadDocument: ({ document, documentName }) =>
        this.load(documentName, document),
      onStoreDocument: ({ document, documentName }) =>
        this.persist(documentName, document),
      onStateless: async ({ payload, document, connection }) => {
        if (connection.readOnly) return;
        let type: unknown;
        try {
          type = (JSON.parse(payload) as { type?: unknown }).type;
        } catch {
          return;
        }
        if (type === 'answers')
          document.broadcastStateless(
            JSON.stringify({ type: 'answers' }),
            (c) => c !== connection,
          );
      },
    });
  }

  onApplicationBootstrap() {
    const server = this.adapterHost.httpAdapter?.getHttpServer() as
      Server | undefined;
    if (!server) return;
    const ws = crossws({
      serverOptions: { maxPayload: MAX_MESSAGE_BYTES },
      hooks: {
        open: (peer) => {
          const conn = this.hocuspocus.handleConnection(
            peer.websocket as never,
            peer.request as Request,
          );
          (peer as unknown as { _hp: typeof conn })._hp = conn;
        },
        message: (peer, message) =>
          (
            peer as unknown as { _hp?: { handleMessage(m: Uint8Array): void } }
          )._hp?.handleMessage(message.uint8Array()),
        close: (peer, event) =>
          (
            peer as unknown as {
              _hp?: {
                handleClose(e: { code?: number; reason?: string }): void;
              };
            }
          )._hp?.handleClose({
            code: event.code,
            reason: event.reason,
          }),
      },
    });
    const onUpgrade = (
      req: IncomingMessage,
      socket: import('node:stream').Duplex,
      head: Buffer,
    ) => {
      if (!req.url?.startsWith(COLLAB_PATH)) {
        socket.destroy();
        return;
      }
      void ws.handleUpgrade(req, socket, head);
    };
    server.on('upgrade', onUpgrade);
    this.detach = () => server.off('upgrade', onUpgrade);
    this.recheckTimer = setInterval(
      () => void this.recheckAccess(),
      RECHECK_MS,
    );
    this.recheckTimer.unref();
  }

  async onApplicationShutdown() {
    clearInterval(this.recheckTimer);
    this.detach?.();
    this.hocuspocus.closeConnections();
    // Pending debounced saves run now rather than being lost.
    this.hocuspocus.flushPendingStores();
  }

  private async authenticate(
    token: string,
    documentName: string,
    config: { readOnly: boolean },
  ): Promise<CollabContext> {
    const target = parseDocName(documentName);
    if (!target) throw new Error('unknown document');
    let userId: string;
    let impersonation: string | undefined;
    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        typ: string;
        imp?: string;
      }>(token);
      if (payload.typ !== 'access') throw new Error('wrong token type');
      userId = payload.sub;
      impersonation = payload.imp;
    } catch {
      throw new Error('unauthorized');
    }
    const { org, row } = await this.authorize(userId, impersonation, target);
    config.readOnly = row.status !== 'draft' || !!impersonation;

    const [u] = await this.db
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, userId));
    return {
      userId,
      organizationId: org.organizationId,
      reportId: row.id,
      name: `${u?.firstName ?? ''} ${u?.lastName ?? ''}`.trim(),
      impersonation,
    };
  }

  /** Refusals are HttpExceptions; anything else is a failure, not a "no". */
  private async authorize(
    userId: string,
    impersonation: string | undefined,
    target: { organizationId: string; reportId: string },
  ) {
    if (impersonation) {
      const [live] = await this.db
        .select({ id: impersonations.id })
        .from(impersonations)
        .where(
          and(
            eq(impersonations.id, impersonation),
            eq(impersonations.userId, userId),
            isNull(impersonations.endedAt),
            gt(impersonations.expiresAt, new Date()),
          ),
        );
      if (!live) throw new UnauthorizedException();
    }
    // Same rules as the REST routes: access status, clinic membership, clinician role, category.
    await this.access.assertAllowed(userId);
    const org = await this.orgs.resolveContext(userId, target.organizationId, [
      'owner',
      'admin',
      'practitioner',
    ]);
    return { org, row: await this.reportRow(org, target.reportId) };
  }

  /**
   * A connection is authorized once, when it opens. This closes those whose user has since been
   * removed, moved to another category, suspended, or whose support access has ended.
   */
  async recheckAccess() {
    for (const [name, document] of this.hocuspocus.documents) {
      const target = parseDocName(name);
      if (!target) continue;
      for (const connection of document.getConnections()) {
        const { userId, impersonation } = connection.context as CollabContext;
        try {
          await this.authorize(userId, impersonation, target);
        } catch (err) {
          // A database hiccup must not throw everyone out.
          if (err instanceof HttpException)
            connection.close({ code: 4403, reason: 'Forbidden' });
          else
            this.logger.warn(
              `Access recheck failed: ${(err as Error).message}`,
            );
        }
      }
    }
  }

  private async load(documentName: string, document: Y.Doc) {
    const target = parseDocName(documentName)!;
    const [row] = await this.db
      .select()
      .from(reports)
      .where(eq(reports.id, target.reportId));
    if (!row) return document;
    if (row.ydocEnc)
      Y.applyUpdate(
        document,
        Buffer.from(this.crypto.decrypt(row.ydocEnc), 'base64'),
      );
    // New, rebuilt, or saved before the single page (one fragment per section then).
    if (document.getXmlFragment(BODY).length === 0) {
      const sections = this.decrypt(row.content).map((sec) => {
        const legacy = document.getXmlFragment(fragmentName(sec.key));
        return {
          ...sec,
          doc: legacy.length
            ? fragmentToDoc(legacy)
            : (sec.doc ?? textToDoc(sec.content)),
        };
      });
      fillDocument(document, sections);
      // Saved right away: a page rebuilt twice (say, after a restart) would show up twice
      // in an editor that kept the first copy and syncs it back.
      await this.storeYdoc(row.id, document);
    }
    return document;
  }

  async persist(documentName: string, document: Y.Doc) {
    const target = parseDocName(documentName);
    if (!target) return;
    const [row] = await this.db
      .select({ content: reports.content })
      .from(reports)
      .where(eq(reports.id, target.reportId));
    if (!row) return;
    const fromBody = bodyToSections(document.getXmlFragment(BODY));
    const sections = this.decrypt(row.content).map((s) => {
      const doc = fromBody.get(s.key) ?? { type: 'doc', content: [] };
      return { ...s, doc, content: docToText(doc) };
    });
    const ydoc = Buffer.from(Y.encodeStateAsUpdate(document)).toString(
      'base64',
    );
    await this.db
      .update(reports)
      .set({
        content: this.crypto.encrypt(JSON.stringify({ sections })),
        ydocEnc: this.crypto.encrypt(ydoc),
      })
      // A save still waiting when the report is finalized must not change the finalized text.
      .where(and(eq(reports.id, target.reportId), eq(reports.status, 'draft')));
  }

  async replaceSections(
    organizationId: string,
    reportId: string,
    sections: StoredSection[],
    keys?: string[],
  ) {
    const name = collabDocName(organizationId, reportId);
    if (!this.hocuspocus.documents.has(name)) {
      // Nobody has it open: change the saved page in place, keeping its history, so an editor
      // that reconnects later with an older copy merges into it instead of duplicating it.
      const doc = new Y.Doc();
      await this.load(name, doc);
      doc.transact(() => applySections(doc, sections, keys));
      await this.storeYdoc(reportId, doc);
      doc.destroy();
      return;
    }
    const conn = await this.hocuspocus.openDirectConnection(name, {
      userId: 'system',
      organizationId,
      reportId,
      name: 'Taqrir',
    });
    try {
      await conn.transact((doc) => applySections(doc, sections, keys));
    } finally {
      await conn.disconnect();
    }
  }

  async flush(organizationId: string, reportId: string) {
    const name = collabDocName(organizationId, reportId);
    const doc = this.hocuspocus.documents.get(name);
    if (doc) await this.persist(name, doc);
  }

  statusChanged(organizationId: string, reportId: string) {
    const name = collabDocName(organizationId, reportId);
    const doc = this.hocuspocus.documents.get(name);
    if (!doc) return;
    doc.broadcastStateless(JSON.stringify({ type: 'status' }));
    this.hocuspocus.closeConnections(name);
  }

  broadcast(organizationId: string, reportId: string, payload: unknown) {
    this.hocuspocus.documents
      .get(collabDocName(organizationId, reportId))
      ?.broadcastStateless(JSON.stringify(payload));
  }

  connectedCount(organizationId: string, reportId: string) {
    return (
      (
        this.hocuspocus.documents.get(
          collabDocName(organizationId, reportId),
        ) as Document | undefined
      )?.getConnectionsCount() ?? 0
    );
  }

  private async reportRow(org: OrgContext, reportId: string) {
    const [row] = await this.db
      .select({
        id: reports.id,
        sessionId: reports.sessionId,
        status: reports.status,
      })
      .from(reports)
      .where(eq(reports.id, reportId));
    if (!row) throw new NotFoundException();
    await this.sessions.get(org, row.sessionId);
    return row;
  }

  private async storeYdoc(reportId: string, document: Y.Doc) {
    const ydoc = Buffer.from(Y.encodeStateAsUpdate(document)).toString(
      'base64',
    );
    await this.db
      .update(reports)
      .set({ ydocEnc: this.crypto.encrypt(ydoc) })
      .where(eq(reports.id, reportId));
  }

  private decrypt(content: string): StoredSection[] {
    return (
      JSON.parse(this.crypto.decrypt(content)) as { sections: StoredSection[] }
    ).sections;
  }
}

/** A fresh shared document from stored sections (older reports have plain text only). */
export function fillDocument(document: Y.Doc, sections: StoredSection[]) {
  document.transact(() => {
    sectionsToBody(
      sections.map((s) => ({ ...s, doc: s.doc ?? textToDoc(s.content) })),
      document.getXmlFragment(BODY),
    );
  });
}

function applySections(doc: Y.Doc, sections: StoredSection[], keys?: string[]) {
  const body = doc.getXmlFragment(BODY);
  for (const s of sections) {
    if (keys && !keys.includes(s.key)) continue;
    if (!replaceSectionInBody(body, s.key, s.doc ?? textToDoc(s.content))) {
      sectionsToBody(
        sections.map((x) => ({ ...x, doc: x.doc ?? textToDoc(x.content) })),
        body,
      );
      return;
    }
  }
}
