import { z } from 'zod';
import {
  APPOINTMENT_KINDS,
  INSURANCE_SCHEMES,
  PAYMENT_METHODS,
} from '../db/schema.js';

/** Centimes of dirham, up to one million dirhams. */
const cents = z.number().int().min(0).max(100_000_000);
const day = z.iso.date('Date AAAA-MM-JJ');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);

export const createActSchema = z
  .object({
    label: z.string().trim().min(2).max(160),
    code: optionalText(30),
    priceCents: cents,
    appointmentKind: z.enum(APPOINTMENT_KINDS).nullable().optional(),
  })
  .strict();
export type CreateActInput = z.infer<typeof createActSchema>;

export const updateActSchema = z
  .object({
    label: z.string().trim().min(2).max(160),
    code: optionalText(30),
    priceCents: cents,
    appointmentKind: z.enum(APPOINTMENT_KINDS).nullable(),
    archived: z.boolean(),
  })
  .partial()
  .strict();
export type UpdateActInput = z.infer<typeof updateActSchema>;

const lineSchema = z
  .object({
    actId: z.uuid().nullable().optional(),
    appointmentId: z.uuid().nullable().optional(),
    performedOn: day,
    label: z.string().trim().min(2).max(200),
    code: optionalText(30),
    quantity: z.number().int().min(1).max(100),
    unitCents: cents,
  })
  .strict();
export type InvoiceLineInput = z.infer<typeof lineSchema>;

export const createInvoiceSchema = z
  .object({
    patientId: z.uuid(),
    payerName: optionalText(160),
    practitionerId: z.uuid().nullable().optional(),
    lines: z.array(lineSchema).min(1).max(60),
  })
  .strict();
export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

export const updateInvoiceSchema = createInvoiceSchema
  .omit({ patientId: true })
  .partial()
  .strict();
export type UpdateInvoiceInput = z.infer<typeof updateInvoiceSchema>;

export const cancelInvoiceSchema = z
  .object({ reason: z.string().trim().min(3).max(300) })
  .strict();

export const paymentSchema = z
  .object({
    amountCents: cents.min(1),
    method: z.enum(PAYMENT_METHODS),
    reference: optionalText(80),
    paidOn: day,
    allowDuplicate: z.boolean().optional(),
  })
  .strict();
export type PaymentInput = z.infer<typeof paymentSchema>;

export const listInvoicesQuery = z.object({
  patientId: z.uuid().optional(),
  status: z.enum(['draft', 'issued', 'cancelled', 'unpaid']).optional(),
  from: day.optional(),
  to: day.optional(),
});
export type ListInvoicesQuery = z.infer<typeof listInvoicesQuery>;

export const exportQuery = z.object({
  from: day,
  to: day,
  kind: z.enum(['invoices', 'payments']).default('invoices'),
});
export type ExportQuery = z.infer<typeof exportQuery>;

export const insuranceSchema = z
  .object({
    scheme: z.enum(INSURANCE_SCHEMES).nullable(),
    insurerName: optionalText(120),
    number: optionalText(40),
    insuredName: optionalText(160),
  })
  .partial()
  .strict();
export type InsuranceInput = z.infer<typeof insuranceSchema>;
