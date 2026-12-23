import { z } from 'zod';

export const PAYMENT_METHODS = [
  'card_cmi',
  'bank_transfer',
  'cash',
  'cheque',
] as const;

export const listAccountsQuery = z.object({
  search: z.string().trim().max(100).optional(),
  status: z
    .enum(['phone_required', 'trial', 'active', 'expired', 'suspended'])
    .optional(),
});
export type ListAccountsQuery = z.infer<typeof listAccountsQuery>;

export const activateSchema = z
  .object({
    months: z.number().int().min(1).max(36),
    amountMad: z.number().min(0).max(1_000_000),
    method: z.enum(PAYMENT_METHODS),
    reference: z.string().trim().max(100).nullable().optional(),
    allowDuplicate: z.boolean().optional(),
  })
  .strict();
export type ActivateInput = z.infer<typeof activateSchema>;

export const extendTrialSchema = z
  .object({ days: z.number().int().min(1).max(90) })
  .strict();
export const suspendSchema = z.object({ suspended: z.boolean() }).strict();

const email = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
  z.email().max(190),
);
const optionalName = z.string().trim().min(1).max(100).optional();

const person = z.object({
  email,
  firstName: optionalName,
  lastName: optionalName,
  profession: z.enum(['speech_therapy', 'psychology']).nullable().optional(),
  professionalTitle: z.string().trim().max(160).nullable().optional(),
  preferredLanguage: z.enum(['fr', 'ar']).optional(),
});

export const createAccountSchema = z.discriminatedUnion('mode', [
  z
    .object({
      mode: z.literal('organization'),
      organization: z.object({
        name: z.string().trim().min(2).max(160),
        kind: z.enum(['solo_practice', 'clinic', 'center', 'association']),
        city: z.string().trim().max(100).nullable().optional(),
      }),
      person,
    })
    .strict(),
  z
    .object({
      mode: z.literal('member'),
      organizationId: z.uuid(),
      role: z.enum(['owner', 'admin', 'practitioner', 'assistant']),
      categories: z
        .array(z.object({ id: z.uuid(), lead: z.boolean() }))
        .max(30)
        .default([]),
      person,
    })
    .strict(),
]);
export type CreateAccountInput = z.infer<typeof createAccountSchema>;

export const listOrganizationsQuery = z.object({
  search: z.string().trim().max(100).optional(),
});

export const impersonateSchema = z
  .object({ reason: z.string().trim().min(5).max(300) })
  .strict();
