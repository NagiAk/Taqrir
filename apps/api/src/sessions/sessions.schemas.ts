import { z } from 'zod';
import { LANGS } from '../db/schema.js';

export const SESSION_KINDS = [
  'initial_assessment',
  'follow_up',
  'reassessment',
] as const;
export const SESSION_STATUSES = [
  'scheduled',
  'in_progress',
  'completed',
  'cancelled',
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

const spokenLanguages = z
  .array(z.enum(LANGS))
  .min(1)
  .max(5)
  .refine((l) => new Set(l).size === l.length, 'Langues en double');

export const createSessionSchema = z
  .object({
    patientId: z.uuid(),
    templateId: z.uuid(),
    kind: z.enum(SESSION_KINDS),
    occurredAt: z.iso.datetime({ offset: true }).optional(),
    durationMinutes: z.number().int().min(1).max(600).optional(),
    spokenLanguages,
    reportLanguage: z.enum(LANGS).optional(),
  })
  .strict();
export type CreateSessionInput = z.infer<typeof createSessionSchema>;

export const updateSessionSchema = z
  .object({
    kind: z.enum(SESSION_KINDS),
    status: z.enum(SESSION_STATUSES),
    occurredAt: z.iso.datetime({ offset: true }).nullable(),
    durationMinutes: z.number().int().min(1).max(600).nullable(),
    spokenLanguages,
    reportLanguage: z.enum(LANGS),
  })
  .partial()
  .strict();
export type UpdateSessionInput = z.infer<typeof updateSessionSchema>;

export const listSessionsQuery = z.object({
  patientId: z.uuid().optional(),
  status: z.enum(SESSION_STATUSES).optional(),
  practitionerId: z.uuid().optional(),
});
export type ListSessionsQuery = z.infer<typeof listSessionsQuery>;

export const progressQuery = z.object({ patientId: z.uuid() });

/** Partial save: only the fields that changed. `null` clears an answer. */
export const saveAnswersSchema = z
  .object({
    answers: z
      .record(
        z.string().max(100),
        z.union([
          z.string(),
          z.number(),
          z.boolean(),
          z.array(z.string()),
          z.null(),
        ]),
      )
      .refine(
        (a) => Object.keys(a).length > 0 && Object.keys(a).length <= 200,
        '1 à 200 réponses par envoi',
      ),
  })
  .strict();
export type SaveAnswersInput = z.infer<typeof saveAnswersSchema>;
