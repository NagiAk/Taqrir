import { z } from 'zod';
import { ASSIST_ACTIONS } from './assist-prompt.js';

export const createReportSchema = z
  .object({
    /** 'ai': draft from the session's answers (needs AI consent). 'blank': empty sections. */
    source: z.enum(['ai', 'blank']),
    replace: z.boolean().default(false),
  })
  .strict();
export type CreateReportInput = z.infer<typeof createReportSchema>;

export const saveReportSchema = z
  .object({
    sections: z
      .array(
        z
          .object({ key: z.string().max(100), content: z.string().max(50_000) })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();
export type SaveReportInput = z.infer<typeof saveReportSchema>;

export const postMessageSchema = z
  .object({ body: z.string().trim().min(1).max(2000) })
  .strict();
export type PostMessageInput = z.infer<typeof postMessageSchema>;

export const assistSchema = z
  .object({
    action: z.enum(ASSIST_ACTIONS),
    selection: z.string().trim().min(1).max(10_000).optional(),
  })
  .strict();
export type AssistBody = z.infer<typeof assistSchema>;
