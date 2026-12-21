import type { OrgContext } from '../common/types.js';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { v7 as uuidv7 } from 'uuid';
import { CryptoService } from '../crypto/crypto.service.js';
import { DB, type Db } from '../db/db.module.js';
import {
  aiGenerations,
  recordings,
  transcriptSegments,
  users,
} from '../db/schema.js';
import { SessionsService } from '../sessions/sessions.service.js';
import { AudioStorageService } from './audio-storage.service.js';
import {
  AUDIO_TYPES,
  type UpdateTranscriptInput,
} from './recordings.schemas.js';
import {
  TranscriptionError,
  TranscriptionService,
} from './transcription.service.js';

type Session = Awaited<ReturnType<SessionsService['get']>>;
type RecordingRow = typeof recordings.$inferSelect;
export type UploadedAudio = { buffer: Buffer; mimetype: string; size: number };

/** Media types often carry parameters: "audio/webm;codecs=opus" → "audio/webm". */
const baseType = (mime: string) => mime.split(';')[0].trim().toLowerCase();

@Injectable()
export class RecordingsService implements OnApplicationBootstrap {
  private readonly logger = new Logger('Recordings');
  /** Jobs started by this process, so tests (and shutdown) can wait for them. */
  private readonly running = new Map<string, Promise<void>>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly sessions: SessionsService,
    private readonly storage: AudioStorageService,
    private readonly transcription: TranscriptionService,
    private readonly crypto: CryptoService,
  ) {}

  /** A restart interrupts in-flight jobs: mark them failed so the user can retry. */
  async onApplicationBootstrap() {
    await this.db
      .update(recordings)
      .set({ status: 'failed', errorCode: 'interrupted' })
      .where(eq(recordings.status, 'transcribing'));
  }

  async list(org: OrgContext, sessionId: string) {
    const session = await this.sessions.get(org, sessionId);
    const rows = await this.db
      .select({
        rec: recordings,
        uploadedBy: { firstName: users.firstName, lastName: users.lastName },
      })
      .from(recordings)
      .leftJoin(users, eq(users.id, recordings.uploadedById))
      .where(
        and(eq(recordings.sessionId, session.id), isNull(recordings.deletedAt)),
      )
      .orderBy(asc(recordings.createdAt));
    const segments = await this.segmentsFor(rows.map((r) => r.rec.id));
    return rows.map((r) =>
      this.present(r.rec, r.uploadedBy, segments.get(r.rec.id) ?? []),
    );
  }

  async upload(
    org: OrgContext,
    userId: string,
    sessionId: string,
    file: UploadedAudio | undefined,
    durationMs?: number,
  ) {
    const { organizationId } = org;
    const session = await this.sessions.get(org, sessionId);
    this.assertCanRecord(session);
    if (!file?.size) throw new BadRequestException('Aucun fichier audio reçu.');
    const mimeType = baseType(file.mimetype);
    if (!AUDIO_TYPES.includes(mimeType)) {
      throw new BadRequestException({
        message: 'Format audio non pris en charge.',
        code: 'unsupported_audio',
      });
    }

    const storageKey = await this.storage.put(file.buffer);
    const id = uuidv7();
    try {
      await this.db.insert(recordings).values({
        id,
        sessionId: session.id,
        storageKey,
        mimeType,
        durationMs: durationMs ?? null,
        sizeBytes: file.size,
        status: 'transcribing',
        uploadedById: userId,
      });
    } catch (err) {
      await this.storage.remove(storageKey);
      throw err;
    }
    this.start(id, organizationId, userId, session);
    return this.getOne(session.id, id);
  }

  async retranscribe(
    org: OrgContext,
    userId: string,
    sessionId: string,
    recordingId: string,
  ) {
    const { organizationId } = org;
    const session = await this.sessions.get(org, sessionId);
    this.assertCanRecord(session);
    const row = await this.row(session.id, recordingId);
    if (row.audioDeletedAt)
      throw new ConflictException({
        message: 'L’audio a été supprimé : impossible de le retranscrire.',
        code: 'audio_deleted',
      });
    if (row.status === 'transcribing')
      throw new ConflictException('La transcription est déjà en cours.');
    await this.db
      .update(recordings)
      .set({ status: 'transcribing', errorCode: null })
      .where(eq(recordings.id, row.id));
    this.start(row.id, organizationId, userId, session);
    return this.getOne(session.id, row.id);
  }

  async audio(org: OrgContext, sessionId: string, recordingId: string) {
    const session = await this.sessions.get(org, sessionId);
    const row = await this.row(session.id, recordingId);
    if (row.audioDeletedAt)
      throw new NotFoundException({
        message: 'L’audio de cet enregistrement a été supprimé.',
        code: 'audio_deleted',
      });
    return {
      data: await this.storage.get(row.storageKey),
      mimeType: row.mimeType,
    };
  }

  async updateTranscript(
    org: OrgContext,
    sessionId: string,
    recordingId: string,
    input: UpdateTranscriptInput,
  ) {
    const session = await this.sessions.get(org, sessionId);
    if (session.status === 'completed' || session.status === 'cancelled') {
      throw new ConflictException(
        'Cette séance est terminée : rouvrez-la pour modifier la transcription.',
      );
    }
    const row = await this.row(session.id, recordingId);
    if (row.status !== 'transcribed')
      throw new ConflictException(
        'Aucune transcription à modifier pour le moment.',
      );

    const existing = new Set(
      (
        await this.db
          .select({ p: transcriptSegments.position })
          .from(transcriptSegments)
          .where(eq(transcriptSegments.recordingId, row.id))
      ).map((s) => s.p),
    );
    const unknown = input.segments.find((s) => !existing.has(s.position));
    if (unknown)
      throw new BadRequestException(`Unknown segment ${unknown.position}`);

    await this.db.transaction(async (tx) => {
      for (const s of input.segments) {
        await tx
          .update(transcriptSegments)
          .set({
            textEnc: this.crypto.encrypt(s.text.trim()),
            ...(s.speaker ? { speaker: s.speaker } : {}),
          })
          .where(
            and(
              eq(transcriptSegments.recordingId, row.id),
              eq(transcriptSegments.position, s.position),
            ),
          );
      }
      await tx
        .update(recordings)
        .set({ transcriptEditedAt: new Date() })
        .where(eq(recordings.id, row.id));
    });
    return this.getOne(session.id, row.id);
  }

  async deleteAudio(org: OrgContext, sessionId: string, recordingId: string) {
    const session = await this.sessions.get(org, sessionId);
    const row = await this.row(session.id, recordingId);
    if (row.status === 'transcribing')
      throw new ConflictException('Attendez la fin de la transcription.');
    if (!row.audioDeletedAt) {
      await this.storage.remove(row.storageKey);
      await this.db
        .update(recordings)
        .set({ audioDeletedAt: new Date() })
        .where(eq(recordings.id, row.id));
    }
    return this.getOne(session.id, row.id);
  }

  async remove(org: OrgContext, sessionId: string, recordingId: string) {
    const session = await this.sessions.get(org, sessionId);
    const row = await this.row(session.id, recordingId);
    if (row.status === 'transcribing')
      throw new ConflictException('Attendez la fin de la transcription.');
    await this.storage.remove(row.storageKey);
    await this.db.transaction(async (tx) => {
      await tx
        .delete(transcriptSegments)
        .where(eq(transcriptSegments.recordingId, row.id));
      await tx
        .update(recordings)
        .set({
          deletedAt: new Date(),
          audioDeletedAt: row.audioDeletedAt ?? new Date(),
        })
        .where(eq(recordings.id, row.id));
    });
  }

  async transcriptText(sessionId: string): Promise<string> {
    const rows = await this.db
      .select({ id: recordings.id })
      .from(recordings)
      .where(
        and(
          eq(recordings.sessionId, sessionId),
          eq(recordings.status, 'transcribed'),
          isNull(recordings.deletedAt),
        ),
      )
      .orderBy(asc(recordings.createdAt));
    const segments = await this.segmentsFor(rows.map((r) => r.id));
    return rows
      .map((r) =>
        (segments.get(r.id) ?? [])
          .map((s) => s.text)
          .filter(Boolean)
          .join('\n'),
      )
      .filter(Boolean)
      .join('\n\n');
  }

  async settled(recordingId?: string) {
    const jobs = recordingId
      ? [this.running.get(recordingId)]
      : [...this.running.values()];
    await Promise.all(jobs.filter((j): j is Promise<void> => j !== undefined));
  }

  private start(
    recordingId: string,
    organizationId: string,
    userId: string,
    session: Session,
  ) {
    const job = this.run(recordingId, organizationId, userId, session)
      .catch((err: Error) =>
        this.logger.error(`Transcription job crashed: ${err.message}`),
      )
      .finally(() => this.running.delete(recordingId));
    this.running.set(recordingId, job);
  }

  private async run(
    recordingId: string,
    organizationId: string,
    userId: string,
    session: Session,
  ) {
    const [row] = await this.db
      .select()
      .from(recordings)
      .where(eq(recordings.id, recordingId));
    const started = Date.now();
    let outcome: { provider: string; model: string; errorCode?: string } = {
      provider: this.transcription.providerName,
      model: 'unknown',
    };
    try {
      const result = await this.transcription.transcribe({
        audio: await this.storage.get(row.storageKey),
        mimeType: row.mimeType,
        durationMs: row.durationMs,
        languages: session.spokenLanguages,
      });
      outcome = { provider: result.provider, model: result.model };
      await this.db.transaction(async (tx) => {
        await tx
          .delete(transcriptSegments)
          .where(eq(transcriptSegments.recordingId, recordingId));
        if (result.segments.length) {
          await tx.insert(transcriptSegments).values(
            result.segments.map((s, position) => ({
              recordingId,
              position,
              startMs: s.startMs,
              endMs: s.endMs,
              speaker: s.speaker,
              language: s.language,
              textEnc: this.crypto.encrypt(s.text),
            })),
          );
        }
        await tx
          .update(recordings)
          .set({
            status: 'transcribed',
            provider: result.provider,
            model: result.model,
            errorCode: null,
            transcribedAt: new Date(),
            transcriptEditedAt: null,
          })
          .where(eq(recordings.id, recordingId));
      });
    } catch (err) {
      const code =
        err instanceof TranscriptionError ? err.code : 'internal_error';
      outcome.errorCode = code;
      this.logger.warn(`Transcription failed (${code})`);
      await this.db
        .update(recordings)
        .set({ status: 'failed', errorCode: code })
        .where(eq(recordings.id, recordingId));
    }
    await this.db.insert(aiGenerations).values({
      organizationId,
      userId,
      sessionId: session.id,
      purpose: 'transcription',
      provider: outcome.provider,
      model: outcome.model,
      audioSeconds:
        row.durationMs !== null ? Math.round(row.durationMs / 1000) : null,
      latencyMs: Date.now() - started,
      // Audio can't be anonymized: it reaches the provider as recorded.
      anonymized: false,
      status: outcome.errorCode ? 'error' : 'success',
      errorCode: outcome.errorCode ?? null,
    });
  }

  private assertCanRecord(session: Session) {
    if (!session.patient.consents.audio_recording) {
      throw new ConflictException({
        message:
          'Le patient (ou son représentant) n’a pas consenti à l’enregistrement audio.',
        code: 'consent_required',
      });
    }
    if (session.status === 'completed' || session.status === 'cancelled') {
      throw new ConflictException(
        'Cette séance est terminée : rouvrez-la pour ajouter un enregistrement.',
      );
    }
  }

  private async row(
    sessionId: string,
    recordingId: string,
  ): Promise<RecordingRow> {
    const [row] = await this.db
      .select()
      .from(recordings)
      .where(
        and(
          eq(recordings.id, recordingId),
          eq(recordings.sessionId, sessionId),
          isNull(recordings.deletedAt),
        ),
      );
    if (!row) throw new NotFoundException('Recording not found');
    return row;
  }

  private async getOne(sessionId: string, recordingId: string) {
    const [r] = await this.db
      .select({
        rec: recordings,
        uploadedBy: { firstName: users.firstName, lastName: users.lastName },
      })
      .from(recordings)
      .leftJoin(users, eq(users.id, recordings.uploadedById))
      .where(
        and(
          eq(recordings.id, recordingId),
          eq(recordings.sessionId, sessionId),
        ),
      );
    const segments = await this.segmentsFor([recordingId]);
    return this.present(r.rec, r.uploadedBy, segments.get(recordingId) ?? []);
  }

  private async segmentsFor(recordingIds: string[]) {
    const map = new Map<
      string,
      {
        position: number;
        startMs: number;
        endMs: number;
        speaker: string;
        language: string | null;
        text: string;
      }[]
    >();
    if (!recordingIds.length) return map;
    const rows = await this.db
      .select()
      .from(transcriptSegments)
      .where(inArray(transcriptSegments.recordingId, recordingIds))
      .orderBy(
        asc(transcriptSegments.recordingId),
        asc(transcriptSegments.position),
      );
    for (const s of rows) {
      const list = map.get(s.recordingId) ?? [];
      list.push({
        position: s.position,
        startMs: s.startMs,
        endMs: s.endMs,
        speaker: s.speaker,
        language: s.language,
        text: this.crypto.decrypt(s.textEnc),
      });
      map.set(s.recordingId, list);
    }
    return map;
  }

  private present(
    row: RecordingRow,
    uploadedBy: { firstName: string; lastName: string } | null,
    segments: {
      position: number;
      startMs: number;
      endMs: number;
      speaker: string;
      language: string | null;
      text: string;
    }[],
  ) {
    return {
      id: row.id,
      status: row.status,
      mimeType: row.mimeType,
      durationMs: row.durationMs,
      sizeBytes: row.sizeBytes,
      provider: row.provider,
      errorCode: row.errorCode,
      audioAvailable: !row.audioDeletedAt,
      transcribedAt: row.transcribedAt,
      transcriptEditedAt: row.transcriptEditedAt,
      uploadedBy,
      createdAt: row.createdAt,
      segments,
    };
  }
}
