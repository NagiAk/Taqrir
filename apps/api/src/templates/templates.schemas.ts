import { z } from 'zod';
import { LANGS, PROFESSIONS } from '../db/schema.js';
import { templateDefinitionSchema } from './template-definition.js';

export const listTemplatesQuery = z.object({
  profession: z.enum(PROFESSIONS).optional(),
});

export const duplicateTemplateSchema = z
  .object({ title: z.string().trim().min(2).max(200).optional() })
  .strict();

export const updateTemplateSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    description: z.string().trim().max(2000).nullable(),
    definition: templateDefinitionSchema,
    categoryId: z.uuid().nullable(),
  })
  .partial()
  .extend({
    /** The version the editor started from: saving over a newer one is refused (409). */
    baseVersion: z.number().int().positive().optional(),
  })
  .strict();
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;

export const createTemplateSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    profession: z.enum(PROFESSIONS),
    description: z.string().trim().max(2000).nullable().optional(),
    reportLanguage: z.enum(LANGS).optional(),
    definition: templateDefinitionSchema.optional(),
    categoryId: z.uuid().nullable().optional(),
  })
  .strict();
export type CreateTemplateInput = z.infer<typeof createTemplateSchema>;

export const publishTemplateSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    description: z.string().trim().max(1000).nullable().optional(),
    showAuthor: z.boolean(),
    confirmNoPatientData: z.literal(true),
  })
  .strict();
export type PublishTemplateInput = z.infer<typeof publishTemplateSchema>;

export const listLibraryQuery = z.object({
  profession: z.enum(['speech_therapy', 'psychology']).optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.enum(['popular', 'recent']).default('popular'),
});
export type ListLibraryQuery = z.infer<typeof listLibraryQuery>;

export const removeLibrarySchema = z
  .object({ reason: z.string().trim().min(3).max(300) })
  .strict();
