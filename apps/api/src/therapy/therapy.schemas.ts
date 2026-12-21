import { z } from 'zod';
import { GOAL_SCALES } from '../db/schema.js';

export const ATTENDANCE = ['present', 'excused', 'absent'] as const;
export const GOAL_STATUSES = ['active', 'achieved', 'stopped'] as const;

export const SCALE_MAX = { percent: 100, level: 4 } as const;

export const patientQuery = z.object({ patientId: z.uuid() });

export const createGoalSchema = z
  .object({
    patientId: z.uuid(),
    title: z.string().trim().min(2).max(300),
    target: z.string().trim().max(500).nullable().optional(),
    scale: z.enum(GOAL_SCALES),
  })
  .strict();
export type CreateGoalInput = z.infer<typeof createGoalSchema>;

export const updateGoalSchema = z
  .object({
    title: z.string().trim().min(2).max(300),
    target: z.string().trim().max(500).nullable(),
    status: z.enum(GOAL_STATUSES),
    position: z.number().int().min(0).max(1000),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Rien à modifier');
export type UpdateGoalInput = z.infer<typeof updateGoalSchema>;

const sessionFields = {
  occurredAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(1).max(600).nullable().optional(),
  attendance: z.enum(ATTENDANCE),
  notes: z.string().trim().max(10_000).nullable().optional(),
  scores: z
    .array(
      z
        .object({
          goalId: z.uuid(),
          value: z.number().int().min(0).max(100),
          note: z.string().trim().max(500).nullable().optional(),
        })
        .strict(),
    )
    .max(30)
    .refine(
      (s) => new Set(s.map((x) => x.goalId)).size === s.length,
      'Objectif en double',
    )
    .default([]),
};

export const createTherapySessionSchema = z
  .object({ patientId: z.uuid(), ...sessionFields })
  .strict();
export type CreateTherapySessionInput = z.infer<
  typeof createTherapySessionSchema
>;

export const updateTherapySessionSchema = z.object(sessionFields).strict();
export type UpdateTherapySessionInput = z.infer<
  typeof updateTherapySessionSchema
>;

const exerciseFields = {
  title: z.string().trim().min(2).max(200),
  instructions: z.string().trim().max(3000).nullable().optional(),
  timesPerWeek: z.number().int().min(1).max(14),
  goalId: z.uuid().nullable().optional(),
};

export const createExerciseSchema = z
  .object({ patientId: z.uuid(), ...exerciseFields })
  .strict();
export type CreateExerciseInput = z.infer<typeof createExerciseSchema>;

export const updateExerciseSchema = z
  .object({
    ...exerciseFields,
    status: z.enum(['active', 'archived']),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Rien à modifier');
export type UpdateExerciseInput = z.infer<typeof updateExerciseSchema>;

export const logExerciseSchema = z
  .object({
    birthDate: z.iso.date(),
    exerciseId: z.uuid(),
    date: z.iso.date(),
    done: z.boolean(),
    note: z.string().trim().max(500).nullable().optional(),
  })
  .strict();
export type LogExerciseInput = z.infer<typeof logExerciseSchema>;

const prescriptionFields = {
  prescriberName: z.string().trim().min(2).max(160),
  prescriberSpecialty: z.string().trim().max(120).nullable().optional(),
  prescribedOn: z.iso.date(),
  sessionsPrescribed: z.number().int().min(1).max(200).nullable().optional(),
  indication: z.string().trim().max(1000).nullable().optional(),
};

export const createPrescriptionSchema = z
  .object({ patientId: z.uuid(), ...prescriptionFields })
  .strict();
export type CreatePrescriptionInput = z.infer<typeof createPrescriptionSchema>;

export const updatePrescriptionSchema = z
  .object({ ...prescriptionFields, closed: z.boolean() })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Rien à modifier');
export type UpdatePrescriptionInput = z.infer<typeof updatePrescriptionSchema>;
