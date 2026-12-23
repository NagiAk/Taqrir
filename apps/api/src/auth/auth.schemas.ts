import { z } from 'zod';
import { normalizeMoroccanMobile, PHONE_HINT } from '../access/phone.js';
import { isCommonPassword } from './common-password.js';

export const mobilePhone = z
  .string()
  .trim()
  .max(30)
  .transform((v, ctx) => {
    const phone = normalizeMoroccanMobile(v);
    if (!phone) {
      ctx.addIssue({ code: 'custom', message: PHONE_HINT });
      return z.NEVER;
    }
    return phone;
  });
import { LANGS, PROFESSIONS } from '../db/schema.js';

const email = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
  z.email().max(190),
);

const name = z.string().trim().min(1).max(100);

/** Every password being chosen: sign-up, invitation, reset, change. */
const newPassword = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128)
  .refine(
    (p) => !isCommonPassword(p),
    'Mot de passe trop courant, donc facile à deviner. Essayez une phrase de quatre mots.',
  );

export const registerSchema = z.object({
  email,
  password: newPassword,
  firstName: name,
  lastName: name,
  phone: mobilePhone,
  profession: z.enum(PROFESSIONS),
  preferredLanguage: z.enum(LANGS).optional(),
  organization: z.object({
    name: z.string().trim().min(2).max(160),
    kind: z.enum(['solo_practice', 'clinic', 'center', 'association']),
    city: z.string().trim().max(100).optional(),
  }),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const updateProfileSchema = z
  .object({
    firstName: name,
    lastName: name,
    professionalTitle: z.string().trim().max(160).nullable(),
    inpe: z
      .string()
      .trim()
      .regex(/^\d{1,20}$/, 'L’INPE ne contient que des chiffres.')
      .nullable(),
    preferredLanguage: z.enum(LANGS),
  })
  .partial()
  .strict();
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const registerInvitedSchema = z
  .object({
    token: z.string().min(20).max(100),
    password: newPassword,
    firstName: name,
    lastName: name,
    phone: mobilePhone,
    profession: z.enum(PROFESSIONS).nullable().optional(),
  })
  .strict();
export type RegisterInvitedInput = z.infer<typeof registerInvitedSchema>;

export const forgotPasswordSchema = z.object({ email }).strict();
export const resetPasswordSchema = z
  .object({ token: z.string().min(20).max(100), password: newPassword })
  .strict();
export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword })
  .strict()
  .refine((v) => v.currentPassword !== v.newPassword, {
    path: ['newPassword'],
    message: 'Choisissez un mot de passe différent de l’actuel.',
  });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

const totpCode = z.string().trim().min(6).max(20);

export const loginTwoFactorSchema = z
  .object({ mfaToken: z.string().min(20).max(2000), code: totpCode })
  .strict();
export const verifyEmailSchema = z
  .object({ token: z.string().min(20).max(100) })
  .strict();
export const enableTwoFactorSchema = z.object({ code: totpCode }).strict();
export const disableTwoFactorSchema = z
  .object({ password: z.string().min(1).max(128), code: totpCode })
  .strict();
export const passwordOnlySchema = z
  .object({ password: z.string().min(1).max(128) })
  .strict();

export const sendPhoneCodeSchema = z
  .object({ phone: z.string().trim().max(30).optional() })
  .strict();
export const verifyPhoneSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Le code compte 6 chiffres'),
  })
  .strict();
