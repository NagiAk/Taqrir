import { z } from 'zod';

const name = z.string().trim().min(2, 'Au moins 2 caractères').max(80);

export const createCategorySchema = z.object({ name }).strict();
export const renameCategorySchema = z.object({ name }).strict();
export const setMemberSchema = z
  .object({ isLead: z.boolean().optional() })
  .strict();
export const setPatientCategoriesSchema = z
  .object({ categoryIds: z.array(z.uuid()).max(20) })
  .strict();
