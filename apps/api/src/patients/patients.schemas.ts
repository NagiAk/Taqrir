import { z } from 'zod';
import { LANGS } from '../db/schema.js';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v));

const name = z.string().trim().min(1).max(100);

const phone = z
  .string()
  .trim()
  .regex(/^[+0-9 ().-]{6,30}$/, 'Numéro de téléphone invalide')
  .nullable()
  .optional()
  .or(z.literal('').transform(() => null));

const birthDate = z.iso
  .date()
  .refine(
    (d) => d >= '1900-01-01' && d <= new Date().toISOString().slice(0, 10),
    'Date de naissance invalide',
  )
  .nullable()
  .optional();

export const guardianSchema = z.object({
  relationship: z.enum(['mother', 'father', 'legal_guardian', 'other']),
  fullName: z.string().trim().min(2).max(160),
  phone,
});
export type GuardianInput = z.infer<typeof guardianSchema>;

const patientFields = {
  firstName: name,
  lastName: name,
  birthDate,
  sex: z.enum(['male', 'female']).nullable().optional(),
  phone,
  email: z
    .email()
    .max(190)
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  notes: optionalText(5000),
  preferredLanguage: z.enum(LANGS).nullable().optional(),
};

export const createPatientSchema = z
  .object({
    ...patientFields,
    guardians: z.array(guardianSchema).max(4).optional(),
    /** Defaults to the creator's own categories (none for owners/admins). */
    categoryIds: z.array(z.uuid()).max(20).optional(),
  })
  .strict();
export type CreatePatientInput = z.infer<typeof createPatientSchema>;

export const updatePatientSchema = z.object(patientFields).partial().strict();
export type UpdatePatientInput = z.infer<typeof updatePatientSchema>;

export const listPatientsQuery = z.object({
  search: z.string().trim().max(100).optional(),
  archived: z.enum(['true', 'false']).optional(),
  categoryId: z.union([z.uuid(), z.literal('none')]).optional(),
});
export type ListPatientsQuery = z.infer<typeof listPatientsQuery>;

export const CONSENT_TYPES = [
  'data_processing',
  'audio_recording',
  'ai_processing',
] as const;
export type ConsentType = (typeof CONSENT_TYPES)[number];

export const grantConsentSchema = z
  .object({
    type: z.enum(CONSENT_TYPES),
    grantedBy: z.enum(['patient', 'guardian']),
    guardianId: z.uuid().optional(),
    method: z.enum(['paper_signed', 'in_app_signature', 'verbal_recorded']),
  })
  .strict()
  .refine((c) => c.grantedBy === 'patient' || c.guardianId, {
    path: ['guardianId'],
    message: 'Choisissez le parent ou tuteur qui consent',
  });
export type GrantConsentInput = z.infer<typeof grantConsentSchema>;
