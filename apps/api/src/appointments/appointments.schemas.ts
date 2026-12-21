import { z } from 'zod';
import { APPOINTMENT_KINDS, APPOINTMENT_STATUSES } from '../db/schema.js';

export const listAppointmentsQuery = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    practitionerId: z.uuid().optional(),
    patientId: z.uuid().optional(),
  })
  .refine((q) => new Date(q.to) > new Date(q.from), 'Période vide')
  .refine(
    (q) =>
      new Date(q.to).getTime() - new Date(q.from).getTime() <= 92 * 86_400_000,
    'Trois mois au plus',
  );
export type ListAppointmentsQuery = z.infer<typeof listAppointmentsQuery>;

const fields = {
  practitionerId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(5).max(480),
  kind: z.enum(APPOINTMENT_KINDS),
  note: z.string().trim().max(500).nullable(),
  remind: z.boolean(),
  allowOverlap: z.boolean(),
};

export const createAppointmentSchema = z
  .object({ patientId: z.uuid(), ...fields })
  .partial({
    practitionerId: true,
    note: true,
    remind: true,
    allowOverlap: true,
  })
  .strict();
export type CreateAppointmentInput = z.infer<typeof createAppointmentSchema>;

export const updateAppointmentSchema = z
  .object({ ...fields, status: z.enum(APPOINTMENT_STATUSES) })
  .partial()
  .strict()
  .refine(
    (v) => Object.keys(v).some((k) => k !== 'allowOverlap'),
    'Rien à modifier',
  );
export type UpdateAppointmentInput = z.infer<typeof updateAppointmentSchema>;
