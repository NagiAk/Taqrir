import { z } from 'zod';
import { LANGS } from '../db/schema.js';

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    kind: z.enum(['solo_practice', 'clinic', 'center', 'association']),
    city: z.string().trim().max(100).nullable(),
    address: z.string().trim().max(255).nullable(),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^[+\d][\d\s.-]*$/, 'Numéro invalide')
      .nullable(),
    email: z.email().max(190).nullable(),
    defaultReportLanguage: z.enum(LANGS),
    requireTwoFactor: z.boolean(),
    retentionYears: z.number().int().min(1).max(50).nullable(),
    ice: z
      .string()
      .trim()
      .regex(/^\d{15}$/, 'L’ICE compte 15 chiffres.')
      .nullable(),
    taxId: z
      .string()
      .trim()
      .max(20)
      .regex(/^[\dA-Za-z-]*$/, 'Identifiant invalide')
      .nullable(),
    professionalTaxId: z
      .string()
      .trim()
      .max(20)
      .regex(/^[\dA-Za-z-]*$/, 'Identifiant invalide')
      .nullable(),
    invoiceNote: z.string().trim().max(600).nullable(),
  })
  .partial()
  .strict();
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
