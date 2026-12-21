import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config.js';
import type { Lang } from '../db/schema.js';

export type Speaker = 'practitioner' | 'patient' | 'guardian' | 'unknown';
export type TranscriptSegment = {
  startMs: number;
  endMs: number;
  speaker: Speaker;
  language: Lang | null;
  text: string;
};

export type TranscriptionInput = {
  audio: Buffer;
  mimeType: string;
  durationMs: number | null;
  languages: Lang[];
};

export type TranscriptionResult = {
  segments: TranscriptSegment[];
  provider: string;
  model: string;
};

/** A speech-to-text service. Implementations must not log audio or text. */
export interface TranscriptionProvider {
  readonly name: string;
  transcribe(input: TranscriptionInput): Promise<TranscriptionResult>;
}

export class TranscriptionError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Marker the offline transcript starts with (the report checks look for "[" markers too). */
export const OFFLINE_MARKER = '[Transcription hors ligne';

class OfflineProvider implements TranscriptionProvider {
  readonly name = 'offline';

  transcribe(input: TranscriptionInput): Promise<TranscriptionResult> {
    const seconds = Math.round((input.durationMs ?? 0) / 1000);
    const length = seconds
      ? ` de ${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`
      : '';
    return Promise.resolve({
      provider: 'offline',
      model: 'offline',
      segments: [
        {
          startMs: 0,
          endMs: input.durationMs ?? 0,
          speaker: 'unknown',
          language: null,
          text: `${OFFLINE_MARKER} : aucun service de transcription n’est configuré. Enregistrement${length} reçu ; saisissez ici ce qui a été dit si besoin.]`,
        },
      ],
    });
  }
}

@Injectable()
export class TranscriptionService {
  private readonly logger = new Logger('Transcription');
  private readonly provider: TranscriptionProvider;

  constructor(config: ConfigService<Env, true>) {
    switch (config.get('TRANSCRIPTION_PROVIDER', { infer: true })) {
      default:
        this.provider = new OfflineProvider();
    }
    this.logger.log(`Transcription provider: ${this.provider.name}`);
  }

  get providerName() {
    return this.provider.name;
  }

  transcribe(input: TranscriptionInput) {
    return this.provider.transcribe(input);
  }
}
