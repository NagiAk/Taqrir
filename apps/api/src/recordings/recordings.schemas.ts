import { z } from 'zod';

/** Browsers record webm/ogg (Chrome, Firefox) or mp4 (Safari); phones export m4a/mp3/wav. */
export const AUDIO_TYPES = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
];

export const uploadFieldsSchema = z.object({
  durationMs: z.coerce
    .number()
    .int()
    .min(0)
    .max(4 * 60 * 60 * 1000)
    .optional(),
});

export const updateTranscriptSchema = z
  .object({
    segments: z
      .array(
        z
          .object({
            position: z.number().int().min(0),
            text: z.string().max(20000),
            speaker: z
              .enum(['practitioner', 'patient', 'guardian', 'unknown'])
              .optional(),
          })
          .strict(),
      )
      .min(1)
      .max(2000),
  })
  .strict();
export type UpdateTranscriptInput = z.infer<typeof updateTranscriptSchema>;
