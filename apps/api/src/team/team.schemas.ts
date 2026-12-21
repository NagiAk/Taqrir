import { z } from 'zod';

export const createInvitationSchema = z
  .object({
    email: z.preprocess(
      (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
      z.email().max(190),
    ),
    role: z.enum(['admin', 'practitioner', 'assistant']),
  })
  .strict();
export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

export const changeRoleSchema = z
  .object({ role: z.enum(['owner', 'admin', 'practitioner', 'assistant']) })
  .strict();
export type ChangeRoleInput = z.infer<typeof changeRoleSchema>;
