import { z } from 'zod';

const key32 = (name: string) =>
  z
    .string()
    .refine(
      (v) => Buffer.from(v, 'base64').length === 32,
      `${name} must be 32 random bytes, base64-encoded`,
    );

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().default(3001),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().startsWith('mysql://'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  DATA_ENCRYPTION_KEY: key32('DATA_ENCRYPTION_KEY'),
  BLIND_INDEX_KEY: key32('BLIND_INDEX_KEY'),
  TRUST_PROXY: z.string().optional(),
  COOKIE_SECURE: z.enum(['true', 'false']).optional(),
  // AI drafting. 'offline' writes a plain draft from the answers without calling any
  // provider (development, tests, or clinics that don't want AI). Default: anthropic
  // when a key is configured, offline otherwise.
  AI_PROVIDER: z.enum(['anthropic', 'offline']).optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-opus-5-5'),
  AI_EFFORT: z
    .enum(['low', 'medium', 'high', 'xhigh', 'max'])
    .default('medium'),
  // For the admin's cost estimate only (USD per million tokens; defaults: Claude Opus 5.5).
  AI_PRICE_INPUT_PER_MTOK: z.coerce.number().nonnegative().default(4),
  AI_PRICE_OUTPUT_PER_MTOK: z.coerce.number().nonnegative().default(20),
  // E-mail. Without SMTP_HOST nothing is sent (a notice is logged); tests use 'memory'.
  MAIL_TRANSPORT: z.enum(['smtp', 'log', 'memory']).optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_SECURE: z.enum(['true', 'false']).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('Taqrir <no-reply@taqrir.ma>'),
  // Text messages (phone confirmation codes). No provider is wired yet: 'mail' delivers them
  // as e-mails (Mailpit locally); default 'mail' when SMTP is configured, 'log' otherwise.
  SMS_TRANSPORT: z.enum(['mail', 'log', 'memory']).optional(),
  // Free trial, counted from the first confirmed mobile number.
  TRIAL_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  // E-mails before and when a trial or paid period ends: how often to look, in minutes (0 = off).
  REMINDERS_INTERVAL_MINUTES: z.coerce.number().int().min(0).default(60),
  // Appointment reminders (the day before). 0 turns the sweep off.
  APPOINTMENT_REMINDERS_INTERVAL_MINUTES: z.coerce
    .number()
    .int()
    .min(0)
    .default(10),
  // WhatsApp Cloud API (Meta). Without a token, reminders go by SMS.
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_TEMPLATE: z.string().default('rappel_rendez_vous'),
  WHATSAPP_API_VERSION: z.string().default('v21.0'),
  // Where users write to subscribe; shown in reminder e-mails (placeholder until the real one is set).
  SUPPORT_EMAIL: z.string().default('contact@taqrir.ma'),
  // Session audio. Files are encrypted with DATA_ENCRYPTION_KEY before being written here.
  AUDIO_STORAGE_DIR: z.string().default('storage/audio'),
  AUDIO_MAX_MB: z.coerce.number().default(150),
  // Speech-to-text. Only 'offline' (a placeholder transcript, no external call) for now.
  TRANSCRIPTION_PROVIDER: z.enum(['offline']).default('offline'),
  // Demo clinics opened from the landing page ('false' hides the button and refuses new ones),
  // how long each lives, and how many one address may open per hour.
  DEMO_ENABLED: z.enum(['true', 'false']).default('true'),
  DEMO_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  DEMO_RATE_LIMIT: z.coerce.number().int().min(1).default(5),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>) {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const lines = result.error.issues.map(
      (i) => `  ${i.path.join('.')}: ${i.message}`,
    );
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  return result.data;
}
