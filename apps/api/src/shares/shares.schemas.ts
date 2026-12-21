import { z } from 'zod';
import { CONSENT_TYPES } from '../patients/patients.schemas.js';

export const SHARE_DAYS = [1, 3, 7, 14, 30] as const;
export const EXERCISE_SHARE_DAYS = [7, 14, 30, 60, 90] as const;

const days = (allowed: readonly number[]) =>
  z
    .number()
    .int()
    .refine((d) => allowed.includes(d), 'Durée non proposée');

const common = {
  patientId: z.uuid(),
  guardianId: z.uuid().optional(),
  days: days(SHARE_DAYS),
  sendSms: z.boolean().optional(),
};

export const createShareSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('report'), sessionId: z.uuid(), ...common })
    .strict(),
  z
    .object({
      kind: z.literal('consent'),
      types: z.array(z.enum(CONSENT_TYPES)).min(1).max(3),
      ...common,
    })
    .strict()
    .refine(
      (v) => new Set(v.types).size === v.types.length,
      'Consentement en double',
    ),
  z
    .object({
      kind: z.literal('exercises'),
      ...common,
      days: days(EXERCISE_SHARE_DAYS),
    })
    .strict(),
]);
export type CreateShareInput = z.infer<typeof createShareSchema>;

export const listSharesQuery = z.object({ patientId: z.uuid() });

const birthDate = z.iso.date();
export const openShareSchema = z.object({ birthDate }).strict();
export const signShareSchema = z
  .object({
    birthDate,
    signerName: z.string().trim().min(3).max(160),
    accept: z.literal(true),
    signature: z
      .string()
      .max(300_000)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'Signature invalide'),
  })
  .strict();
export type SignShareInput = z.infer<typeof signShareSchema>;
