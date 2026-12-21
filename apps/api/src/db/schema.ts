import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  datetime,
  index,
  int,
  json,
  longtext,
  mediumtext,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { v7 as uuidv7 } from 'uuid';

export const LANGS = ['fr', 'ar', 'ary', 'zgh', 'en'] as const;
export type Lang = (typeof LANGS)[number];

export const PROFESSIONS = ['speech_therapy', 'psychology'] as const;
export type Profession = (typeof PROFESSIONS)[number];

const id = () =>
  char('id', { length: 36 })
    .primaryKey()
    .$defaultFn(() => uuidv7());

const fk = (name: string) => char(name, { length: 36 });

const createdAt = () =>
  datetime('created_at', { mode: 'date', fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`);

const updatedAt = () =>
  datetime('updated_at', { mode: 'date', fsp: 3 })
    .notNull()
    .default(sql`CURRENT_TIMESTAMP(3)`)
    .$onUpdate(() => new Date());

const dt = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

export const organizations = mysqlTable('organizations', {
  id: id(),
  name: varchar('name', { length: 160 }).notNull(),
  kind: mysqlEnum('kind', [
    'solo_practice',
    'clinic',
    'center',
    'association',
  ]).notNull(),
  city: varchar('city', { length: 100 }),
  address: varchar('address', { length: 255 }),
  phone: varchar('phone', { length: 30 }),
  email: varchar('email', { length: 190 }),
  country: char('country', { length: 2 }).notNull().default('MA'),
  defaultReportLanguage: mysqlEnum('default_report_language', LANGS)
    .notNull()
    .default('fr'),
  // Members without two-factor sign-in are kept out of the clinic's data until they set it up.
  requireTwoFactor: boolean('require_two_factor').notNull().default(false),
  // How long files are kept after the last visit before the clinic reviews them for deletion
  // (law 09-08: no longer than needed). Null: not set yet.
  retentionYears: int('retention_years'),
  ice: varchar('ice', { length: 15 }),
  taxId: varchar('tax_id', { length: 20 }),
  professionalTaxId: varchar('professional_tax_id', { length: 20 }),
  invoiceNote: varchar('invoice_note', { length: 600 }),
  demoExpiresAt: dt('demo_expires_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: dt('deleted_at'),
});

export const users = mysqlTable('users', {
  id: id(),
  email: varchar('email', { length: 190 }).notNull().unique(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  firstName: varchar('first_name', { length: 100 }).notNull(),
  lastName: varchar('last_name', { length: 100 }).notNull(),
  phone: varchar('phone', { length: 30 }),
  profession: mysqlEnum('profession', PROFESSIONS),
  professionalTitle: varchar('professional_title', { length: 160 }),
  inpe: varchar('inpe', { length: 20 }),
  preferredLanguage: mysqlEnum('preferred_language', LANGS)
    .notNull()
    .default('fr'),
  twoFactorMethod: mysqlEnum('two_factor_method', [
    'none',
    'totp',
    'email',
    'sms',
  ])
    .notNull()
    .default('none'),
  // Encrypted. Set during setup, before two_factor_method switches to 'totp'.
  totpSecretEnc: varchar('totp_secret_enc', { length: 255 }),
  // Last accepted 30-second time step: a code can't be used twice.
  totpLastStep: int('totp_last_step'),
  twoFactorEnabledAt: dt('two_factor_enabled_at'),
  // Wrong second-factor codes in a row; the account's second step locks for a while after 5.
  mfaFailures: int('mfa_failures').notNull().default(0),
  mfaLockedUntil: dt('mfa_locked_until'),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  emailVerifiedAt: dt('email_verified_at'),
  // Access: a verified mobile number starts a free trial; after it, a paid period is needed.
  // `access_status` is kept in step by AccessService (derived from the dates below, except
  // 'suspended', which a platform admin sets).
  phoneVerifiedAt: dt('phone_verified_at'),
  accessStatus: mysqlEnum('access_status', [
    'phone_required',
    'trial',
    'active',
    'expired',
    'suspended',
  ])
    .notNull()
    .default('phone_required'),
  trialEndsAt: dt('trial_ends_at'),
  paidUntil: dt('paid_until'),
  suspendedAt: dt('suspended_at'),
  lastLoginAt: dt('last_login_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  deletedAt: dt('deleted_at'),
});

export const memberships = mysqlTable(
  'memberships',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    role: mysqlEnum('role', [
      'owner',
      'admin',
      'practitioner',
      'assistant',
    ]).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('memberships_org_user_uq').on(t.organizationId, t.userId),
  ],
);

export const categories = mysqlTable(
  'categories',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    name: varchar('name', { length: 80 }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('categories_org_name_uq').on(t.organizationId, t.name)],
);

export const categoryMembers = mysqlTable(
  'category_members',
  {
    categoryId: fk('category_id')
      .notNull()
      .references(() => categories.id),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    isLead: boolean('is_lead').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('category_members_uq').on(t.categoryId, t.userId),
    index('category_members_user_idx').on(t.userId),
  ],
);

/** One-time password reset links. The token is stored hashed (sha256); valid 1 hour. */
export const passwordResetTokens = mysqlTable(
  'password_reset_tokens',
  {
    id: id(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    expiresAt: dt('expires_at').notNull(),
    usedAt: dt('used_at'),
    ip: varchar('ip', { length: 45 }),
    createdAt: createdAt(),
  },
  (t) => [index('password_reset_tokens_user_idx').on(t.userId)],
);

export const emailVerificationTokens = mysqlTable(
  'email_verification_tokens',
  {
    id: id(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    expiresAt: dt('expires_at').notNull(),
    usedAt: dt('used_at'),
    createdAt: createdAt(),
  },
  (t) => [index('email_verification_tokens_user_idx').on(t.userId)],
);

/** SMS codes confirming a mobile number. The number is only saved on the user once confirmed. */
export const phoneVerifications = mysqlTable(
  'phone_verifications',
  {
    id: id(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    phone: varchar('phone', { length: 20 }).notNull(),
    codeHash: char('code_hash', { length: 64 }).notNull(),
    attempts: int('attempts').notNull().default(0),
    expiresAt: dt('expires_at').notNull(),
    usedAt: dt('used_at'),
    createdAt: createdAt(),
  },
  (t) => [
    index('phone_verifications_user_idx').on(t.userId, t.createdAt),
    index('phone_verifications_phone_idx').on(t.phone),
  ],
);

/**
 * Reminder e-mails already sent about the end of a trial or paid period. Keyed by the period's
 * end date, so extending a period (new end) lets its reminders go out again.
 */
export const accessReminders = mysqlTable(
  'access_reminders',
  {
    id: id(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    kind: mysqlEnum('kind', [
      'trial_3d',
      'trial_1d',
      'trial_ended',
      'paid_7d',
      'paid_ended',
    ]).notNull(),
    periodEnd: dt('period_end').notNull(),
    sentAt: createdAt(),
  },
  (t) => [uniqueIndex('access_reminders_uq').on(t.userId, t.kind, t.periodEnd)],
);

export const recoveryCodes = mysqlTable(
  'recovery_codes',
  {
    id: id(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    codeHash: char('code_hash', { length: 64 }).notNull(),
    usedAt: dt('used_at'),
    createdAt: createdAt(),
  },
  (t) => [index('recovery_codes_user_idx').on(t.userId)],
);

export const invitations = mysqlTable(
  'invitations',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    email: varchar('email', { length: 190 }).notNull(),
    role: mysqlEnum('role', ['admin', 'practitioner', 'assistant']).notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    invitedById: fk('invited_by_id')
      .notNull()
      .references(() => users.id),
    expiresAt: dt('expires_at').notNull(),
    acceptedAt: dt('accepted_at'),
    acceptedById: fk('accepted_by_id').references(() => users.id),
    revokedAt: dt('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [index('invitations_org_email_idx').on(t.organizationId, t.email)],
);

export const refreshTokens = mysqlTable(
  'refresh_tokens',
  {
    id: id(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    userAgent: varchar('user_agent', { length: 255 }),
    ip: varchar('ip', { length: 45 }),
    expiresAt: dt('expires_at').notNull(),
    revokedAt: dt('revoked_at'),
    replacedById: fk('replaced_by_id'),
    createdAt: createdAt(),
  },
  (t) => [index('refresh_tokens_user_idx').on(t.userId)],
);

export const INSURANCE_SCHEMES = [
  'none',
  'amo_cnss',
  'amo_cnops',
  'mutual',
  'private',
] as const;

export const patients = mysqlTable(
  'patients',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    createdById: fk('created_by_id').references(() => users.id),
    firstNameEnc: varchar('first_name_enc', { length: 512 }).notNull(),
    lastNameEnc: varchar('last_name_enc', { length: 512 }).notNull(),
    lastNameBidx: char('last_name_bidx', { length: 64 }).notNull(),
    birthDateEnc: varchar('birth_date_enc', { length: 255 }),
    sex: mysqlEnum('sex', ['male', 'female']),
    phoneEnc: varchar('phone_enc', { length: 255 }),
    emailEnc: varchar('email_enc', { length: 512 }),
    notesEnc: text('notes_enc'),
    preferredLanguage: mysqlEnum('preferred_language', LANGS),
    insuranceScheme: mysqlEnum('insurance_scheme', INSURANCE_SCHEMES),
    insurerName: varchar('insurer_name', { length: 120 }),
    insuranceNumberEnc: varchar('insurance_number_enc', { length: 255 }),
    insuredNameEnc: varchar('insured_name_enc', { length: 512 }),
    archivedAt: dt('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('patients_org_lastname_idx').on(t.organizationId, t.lastNameBidx),
  ],
);

export const patientGuardians = mysqlTable(
  'patient_guardians',
  {
    id: id(),
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    relationship: mysqlEnum('relationship', [
      'mother',
      'father',
      'legal_guardian',
      'other',
    ]).notNull(),
    fullNameEnc: varchar('full_name_enc', { length: 512 }).notNull(),
    phoneEnc: varchar('phone_enc', { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [index('patient_guardians_patient_idx').on(t.patientId)],
);

export const consents = mysqlTable(
  'consents',
  {
    id: id(),
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    type: mysqlEnum('type', [
      'data_processing',
      'audio_recording',
      'ai_processing',
    ]).notNull(),
    grantedBy: mysqlEnum('granted_by', ['patient', 'guardian']).notNull(),
    guardianId: fk('guardian_id').references(() => patientGuardians.id),
    method: mysqlEnum('method', [
      'paper_signed',
      'in_app_signature',
      'verbal_recorded',
    ]).notNull(),
    documentKey: varchar('document_key', { length: 255 }),
    recordedById: fk('recorded_by_id')
      .notNull()
      .references(() => users.id),
    grantedAt: dt('granted_at').notNull(),
    revokedAt: dt('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [index('consents_patient_type_idx').on(t.patientId, t.type)],
);

export type LocalizedText = Partial<Record<Lang, string>>;

export type TemplateField = {
  key: string;
  type:
    | 'short_text'
    | 'long_text'
    | 'boolean'
    | 'single_choice'
    | 'multi_choice'
    | 'number'
    | 'score'
    | 'date';
  label: LocalizedText;
  help?: LocalizedText;
  required?: boolean;
  options?: { key: string; label: LocalizedText; sentence?: LocalizedText }[];
  min?: number;
  max?: number;
  /**
   * The practitioner's report wording for this answer, with placeholders ({prénom}, {réponse},
   * {il|elle}…). For yes/no questions it is the "yes" wording and `sentenceNo` the "no" one.
   */
  sentence?: LocalizedText;
  sentenceNo?: LocalizedText;
  norms?: FieldNorms;
};

/** One age band of a test's norms (ages in months, both ends included). */
export type NormBand = {
  fromMonths: number;
  toMonths: number;
  mean: number;
  sd: number;
};

export type FieldNorms = {
  source?: string;
  /** false for errors or times: a higher score is worse. */
  higherIsBetter: boolean;
  /** Standard-deviation limits of the zones (defaults −1 and −2). */
  fragileBelow?: number;
  deficitBelow?: number;
  bands: NormBand[];
};

export type TemplateDefinition = {
  sections: { key: string; title: LocalizedText; fields: TemplateField[] }[];
  report: { sections: string[] };
};

export const templates = mysqlTable(
  'templates',
  {
    id: id(),
    organizationId: fk('organization_id').references(() => organizations.id), // NULL = built-in pack
    profession: mysqlEnum('profession', PROFESSIONS).notNull(),
    slug: varchar('slug', { length: 120 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    reportLanguage: mysqlEnum('report_language', LANGS).notNull().default('fr'),
    status: mysqlEnum('status', ['draft', 'published', 'archived'])
      .notNull()
      .default('draft'),
    // NULL = the whole clinic. Otherwise only that category's members use it and its leads edit it.
    categoryId: fk('category_id').references(() => categories.id),
    createdById: fk('created_by_id').references(() => users.id),
    // Copied from the shared library: that entry's id (no foreign key: the entry may be withdrawn).
    copiedFromLibraryId: char('copied_from_library_id', { length: 36 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('templates_org_slug_uq').on(t.organizationId, t.slug),
    index('templates_profession_idx').on(t.profession, t.status),
  ],
);

export const patientCategories = mysqlTable(
  'patient_categories',
  {
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    categoryId: fk('category_id')
      .notNull()
      .references(() => categories.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('patient_categories_uq').on(t.patientId, t.categoryId),
    index('patient_categories_category_idx').on(t.categoryId),
  ],
);

export const templateVersions = mysqlTable(
  'template_versions',
  {
    id: id(),
    templateId: fk('template_id')
      .notNull()
      .references(() => templates.id),
    version: int('version').notNull(),
    definition: json('definition').$type<TemplateDefinition>().notNull(),
    publishedAt: dt('published_at'),
    createdById: fk('created_by_id').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('template_versions_template_version_uq').on(
      t.templateId,
      t.version,
    ),
  ],
);

/**
 * The shared library: a clinic template made public so other practitioners can copy it. It holds a
 * frozen copy of the questions; the author's later edits reach it only when they update it.
 */
export const libraryTemplates = mysqlTable(
  'library_templates',
  {
    id: id(),
    templateId: fk('template_id')
      .notNull()
      .references(() => templates.id),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    publishedById: fk('published_by_id')
      .notNull()
      .references(() => users.id),
    profession: mysqlEnum('profession', PROFESSIONS).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    reportLanguage: mysqlEnum('report_language', LANGS).notNull().default('fr'),
    definition: json('definition').$type<TemplateDefinition>().notNull(),
    sourceVersion: int('source_version').notNull(),
    authorName: varchar('author_name', { length: 200 }),
    authorTitle: varchar('author_title', { length: 160 }),
    authorCity: varchar('author_city', { length: 100 }),
    basedOnId: char('based_on_id', { length: 36 }),
    copyCount: int('copy_count').notNull().default(0),
    publishedAt: dt('published_at').notNull(),
    // Taken down by its author (they may publish again) or by the platform (they may not).
    withdrawnAt: dt('withdrawn_at'),
    removedAt: dt('removed_at'),
    removedReason: varchar('removed_reason', { length: 300 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('library_templates_template_uq').on(t.templateId),
    index('library_templates_profession_idx').on(t.profession),
  ],
);

export const assessmentSessions = mysqlTable(
  'assessment_sessions',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    practitionerId: fk('practitioner_id')
      .notNull()
      .references(() => users.id),
    templateVersionId: fk('template_version_id')
      .notNull()
      .references(() => templateVersions.id),
    kind: mysqlEnum('kind', [
      'initial_assessment',
      'follow_up',
      'reassessment',
    ]).notNull(),
    status: mysqlEnum('status', [
      'scheduled',
      'in_progress',
      'completed',
      'cancelled',
    ])
      .notNull()
      .default('scheduled'),
    spokenLanguages: json('spoken_languages').$type<Lang[]>().notNull(),
    reportLanguage: mysqlEnum('report_language', LANGS).notNull().default('fr'),
    occurredAt: dt('occurred_at'),
    durationMinutes: int('duration_minutes'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('sessions_org_occurred_idx').on(t.organizationId, t.occurredAt),
    index('sessions_patient_idx').on(t.patientId),
    index('sessions_practitioner_idx').on(t.practitionerId),
  ],
);

export const recordings = mysqlTable(
  'recordings',
  {
    id: id(),
    sessionId: fk('session_id')
      .notNull()
      .references(() => assessmentSessions.id),
    storageKey: varchar('storage_key', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    durationMs: int('duration_ms'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    status: mysqlEnum('status', [
      'uploaded',
      'transcribing',
      'transcribed',
      'failed',
    ])
      .notNull()
      .default('uploaded'),
    uploadedById: fk('uploaded_by_id').references(() => users.id),
    provider: varchar('provider', { length: 50 }),
    model: varchar('model', { length: 100 }),
    errorCode: varchar('error_code', { length: 100 }),
    transcribedAt: dt('transcribed_at'),
    transcriptEditedAt: dt('transcript_edited_at'),
    audioDeletedAt: dt('audio_deleted_at'),
    createdAt: createdAt(),
    deletedAt: dt('deleted_at'),
  },
  (t) => [index('recordings_session_idx').on(t.sessionId)],
);

export const transcriptSegments = mysqlTable(
  'transcript_segments',
  {
    id: id(),
    recordingId: fk('recording_id')
      .notNull()
      .references(() => recordings.id),
    position: int('position').notNull(),
    startMs: int('start_ms').notNull(),
    endMs: int('end_ms').notNull(),
    speaker: mysqlEnum('speaker', [
      'practitioner',
      'patient',
      'guardian',
      'unknown',
    ])
      .notNull()
      .default('unknown'),
    language: mysqlEnum('language', LANGS),
    textEnc: text('text_enc').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('transcript_segments_recording_pos_uq').on(
      t.recordingId,
      t.position,
    ),
  ],
);

export const answers = mysqlTable(
  'answers',
  {
    id: id(),
    sessionId: fk('session_id')
      .notNull()
      .references(() => assessmentSessions.id),
    fieldKey: varchar('field_key', { length: 100 }).notNull(),
    // Encrypted answer (CryptoService payload of the JSON-encoded value), stored as a JSON string.
    value: json('value').$type<string>().notNull(),
    source: mysqlEnum('source', [
      'manual',
      'ai_suggested',
      'ai_accepted',
      'transcript',
    ])
      .notNull()
      .default('manual'),
    updatedById: fk('updated_by_id').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('answers_session_field_uq').on(t.sessionId, t.fieldKey)],
);

export const reports = mysqlTable(
  'reports',
  {
    id: id(),
    sessionId: fk('session_id')
      .notNull()
      .references(() => assessmentSessions.id),
    language: mysqlEnum('language', LANGS).notNull(),
    status: mysqlEnum('status', ['draft', 'finalized', 'sent'])
      .notNull()
      .default('draft'),
    // Encrypted JSON {sections:[{key,title,content}]} (CryptoService payload), stored as a JSON string.
    content: json('content').$type<string>().notNull(),
    version: int('version').notNull().default(1),
    // Live co-editing state (Yjs update, encrypted, base64). Null: rebuilt from `content` on next open.
    ydocEnc: longtext('ydoc_enc'),
    finalizedAt: dt('finalized_at'),
    finalizedById: fk('finalized_by_id').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('reports_session_language_uq').on(t.sessionId, t.language),
  ],
);

export const reportMessages = mysqlTable(
  'report_messages',
  {
    id: id(),
    reportId: fk('report_id')
      .notNull()
      .references(() => reports.id),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    bodyEnc: text('body_enc').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('report_messages_report_idx').on(t.reportId, t.createdAt)],
);

export const aiGenerations = mysqlTable(
  'ai_generations',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    userId: fk('user_id').references(() => users.id),
    sessionId: fk('session_id').references(() => assessmentSessions.id),
    reportId: fk('report_id').references(() => reports.id),
    purpose: mysqlEnum('purpose', [
      'transcription',
      'field_extraction',
      'report_draft',
      'section_rewrite',
      'translation',
      'report_assist',
      'letter',
      'template_builder',
    ]).notNull(),
    provider: varchar('provider', { length: 50 }).notNull(),
    model: varchar('model', { length: 100 }).notNull(),
    inputTokens: int('input_tokens'),
    outputTokens: int('output_tokens'),
    audioSeconds: int('audio_seconds'),
    latencyMs: int('latency_ms'),
    anonymized: boolean('anonymized').notNull(),
    status: mysqlEnum('status', ['success', 'error']).notNull(),
    errorCode: varchar('error_code', { length: 100 }),
    createdAt: createdAt(),
  },
  (t) => [
    index('ai_generations_org_created_idx').on(t.organizationId, t.createdAt),
  ],
);

export const auditLogs = mysqlTable(
  'audit_logs',
  {
    id: bigint('id', { mode: 'number', unsigned: true })
      .autoincrement()
      .primaryKey(),
    organizationId: fk('organization_id'),
    userId: fk('user_id'),
    impersonatorId: fk('impersonator_id'),
    action: varchar('action', { length: 64 }).notNull(),
    entityType: varchar('entity_type', { length: 64 }).notNull(),
    entityId: varchar('entity_id', { length: 36 }),
    ip: varchar('ip', { length: 45 }),
    userAgent: varchar('user_agent', { length: 255 }),
    metadata: json('metadata'),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_org_created_idx').on(t.organizationId, t.createdAt),
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
  ],
);

/**
 * A platform admin accessing someone's account (support). Its access token names this row, so
 * ending it, or reaching expiresAt, cuts the access at once. The reason is shown to the user.
 */
export const impersonations = mysqlTable(
  'impersonations',
  {
    id: id(),
    adminId: fk('admin_id')
      .notNull()
      .references(() => users.id),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    reason: varchar('reason', { length: 300 }).notNull(),
    expiresAt: dt('expires_at').notNull(),
    endedAt: dt('ended_at'),
    ip: varchar('ip', { length: 45 }),
    userAgent: varchar('user_agent', { length: 255 }),
    createdAt: createdAt(),
  },
  (t) => [index('impersonations_user_idx').on(t.userId, t.createdAt)],
);

/**
 * Server and browser errors, grouped by fingerprint, for the admin area. Never patient data:
 * the route pattern (no ids), the error's name, a trimmed message and stack, who and where.
 */
export const errorEvents = mysqlTable(
  'error_events',
  {
    id: id(),
    fingerprint: char('fingerprint', { length: 64 }).notNull(),
    source: mysqlEnum('source', ['api', 'web']).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    message: varchar('message', { length: 500 }).notNull(),
    stack: text('stack'),
    route: varchar('route', { length: 300 }),
    method: varchar('method', { length: 10 }),
    status: int('status'),
    lastUserId: fk('last_user_id'),
    lastOrganizationId: fk('last_organization_id'),
    count: int('count').notNull().default(1),
    firstSeenAt: dt('first_seen_at').notNull(),
    lastSeenAt: dt('last_seen_at').notNull(),
    lastAlertAt: dt('last_alert_at'),
    resolvedAt: dt('resolved_at'),
  },
  (t) => [
    uniqueIndex('error_events_fingerprint_uq').on(t.fingerprint),
    index('error_events_last_seen_idx').on(t.lastSeenAt),
  ],
);

export const plans = mysqlTable('plans', {
  id: id(),
  code: varchar('code', { length: 50 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  priceMadCents: int('price_mad_cents').notNull(),
  billingPeriod: mysqlEnum('billing_period', ['monthly', 'yearly']).notNull(),
  maxPractitioners: int('max_practitioners').notNull(),
  monthlyAiReports: int('monthly_ai_reports').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
});

export const subscriptions = mysqlTable(
  'subscriptions',
  {
    id: id(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    // Optional until plans and prices are settled: a period can be granted without one.
    planId: fk('plan_id').references(() => plans.id),
    status: mysqlEnum('status', [
      'trialing',
      'active',
      'past_due',
      'cancelled',
    ]).notNull(),
    currentPeriodStart: dt('current_period_start').notNull(),
    currentPeriodEnd: dt('current_period_end').notNull(),
    createdById: fk('created_by_id').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('subscriptions_user_idx').on(t.userId)],
);

export const payments = mysqlTable(
  'payments',
  {
    id: id(),
    userId: fk('user_id')
      .notNull()
      .references(() => users.id),
    subscriptionId: fk('subscription_id').references(() => subscriptions.id),
    amountMadCents: int('amount_mad_cents').notNull(),
    method: mysqlEnum('method', [
      'card_cmi',
      'bank_transfer',
      'cash',
      'cheque',
    ]).notNull(),
    status: mysqlEnum('status', ['pending', 'confirmed', 'failed', 'refunded'])
      .notNull()
      .default('pending'),
    reference: varchar('reference', { length: 100 }),
    proofKey: varchar('proof_key', { length: 255 }),
    confirmedById: fk('confirmed_by_id').references(() => users.id),
    paidAt: dt('paid_at'),
    createdAt: createdAt(),
  },
  (t) => [index('payments_user_idx').on(t.userId)],
);

export const GOAL_SCALES = ['percent', 'level'] as const;
export type GoalScale = (typeof GOAL_SCALES)[number];

export const therapyGoals = mysqlTable(
  'therapy_goals',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    titleEnc: text('title_enc').notNull(),
    targetEnc: text('target_enc'),
    // percent: success rate 0–100; level: 0 (not yet) to 4 (acquired).
    scale: mysqlEnum('scale', GOAL_SCALES).notNull(),
    status: mysqlEnum('status', ['active', 'achieved', 'stopped'])
      .notNull()
      .default('active'),
    position: int('position').notNull().default(0),
    createdById: fk('created_by_id')
      .notNull()
      .references(() => users.id),
    closedAt: dt('closed_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('therapy_goals_patient_idx').on(t.patientId)],
);

export const therapySessions = mysqlTable(
  'therapy_sessions',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    practitionerId: fk('practitioner_id')
      .notNull()
      .references(() => users.id),
    occurredAt: dt('occurred_at').notNull(),
    durationMinutes: int('duration_minutes'),
    attendance: mysqlEnum('attendance', ['present', 'excused', 'absent'])
      .notNull()
      .default('present'),
    notesEnc: text('notes_enc'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('therapy_sessions_patient_idx').on(t.patientId, t.occurredAt),
    index('therapy_sessions_org_idx').on(t.organizationId, t.occurredAt),
  ],
);

export const goalScores = mysqlTable(
  'goal_scores',
  {
    id: id(),
    therapySessionId: fk('therapy_session_id')
      .notNull()
      .references(() => therapySessions.id, { onDelete: 'cascade' }),
    goalId: fk('goal_id')
      .notNull()
      .references(() => therapyGoals.id),
    value: int('value').notNull(),
    noteEnc: text('note_enc'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('goal_scores_session_goal_uq').on(t.therapySessionId, t.goalId),
    index('goal_scores_goal_idx').on(t.goalId),
  ],
);

export const APPOINTMENT_KINDS = ['assessment', 'therapy', 'other'] as const;
export const APPOINTMENT_STATUSES = [
  'booked',
  'attended',
  'no_show',
  'cancelled',
] as const;

/** A booked slot. Logistics only (assistants manage the calendar): no clinical content here. */
export const appointments = mysqlTable(
  'appointments',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    practitionerId: fk('practitioner_id')
      .notNull()
      .references(() => users.id),
    startsAt: dt('starts_at').notNull(),
    durationMinutes: int('duration_minutes').notNull(),
    kind: mysqlEnum('kind', APPOINTMENT_KINDS).notNull(),
    status: mysqlEnum('status', APPOINTMENT_STATUSES)
      .notNull()
      .default('booked'),
    noteEnc: text('note_enc'),
    remind: boolean('remind').notNull().default(true),
    reminderSentAt: dt('reminder_sent_at'),
    reminderChannel: mysqlEnum('reminder_channel', ['sms', 'whatsapp']),
    createdById: fk('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('appointments_org_starts_idx').on(t.organizationId, t.startsAt),
    index('appointments_practitioner_idx').on(t.practitionerId, t.startsAt),
    index('appointments_patient_idx').on(t.patientId, t.startsAt),
    index('appointments_reminder_idx').on(t.reminderSentAt, t.startsAt),
  ],
);

export const prescriptions = mysqlTable(
  'prescriptions',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    prescriberName: varchar('prescriber_name', { length: 160 }).notNull(),
    prescriberSpecialty: varchar('prescriber_specialty', { length: 120 }),
    prescribedOn: varchar('prescribed_on', { length: 10 }).notNull(), // YYYY-MM-DD
    // Null: the prescription gives no number.
    sessionsPrescribed: int('sessions_prescribed'),
    indicationEnc: text('indication_enc'),
    closedAt: dt('closed_at'),
    createdById: fk('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('prescriptions_patient_idx').on(t.patientId, t.prescribedOn)],
);

export const homeExercises = mysqlTable(
  'home_exercises',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    goalId: fk('goal_id').references(() => therapyGoals.id),
    titleEnc: text('title_enc').notNull(),
    instructionsEnc: text('instructions_enc'),
    timesPerWeek: int('times_per_week').notNull(),
    status: mysqlEnum('status', ['active', 'archived'])
      .notNull()
      .default('active'),
    position: int('position').notNull().default(0),
    createdById: fk('created_by_id')
      .notNull()
      .references(() => users.id),
    archivedAt: dt('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('home_exercises_patient_idx').on(t.patientId)],
);

export const homeExerciseLogs = mysqlTable(
  'home_exercise_logs',
  {
    id: id(),
    exerciseId: fk('exercise_id')
      .notNull()
      .references(() => homeExercises.id),
    doneOn: varchar('done_on', { length: 10 }).notNull(), // YYYY-MM-DD, Casablanca day
    noteEnc: text('note_enc'),
    // The link it was ticked through (no foreign key: links are deleted with the file).
    shareId: char('share_id', { length: 36 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('home_exercise_logs_day_uq').on(t.exerciseId, t.doneOn)],
);

export const SHARE_KINDS = ['report', 'consent', 'exercises'] as const;

/**
 * A link sent to a patient or a parent: a finalized report to read and download, or consents to
 * sign online. Only the token's hash is stored. The person unlocks it with the patient's birth
 * date; too many wrong tries lock it.
 */
export const shareLinks = mysqlTable(
  'share_links',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    patientId: fk('patient_id')
      .notNull()
      .references(() => patients.id),
    kind: mysqlEnum('kind', SHARE_KINDS).notNull(),
    reportId: fk('report_id').references(() => reports.id),
    consentTypes:
      json('consent_types').$type<
        ('data_processing' | 'audio_recording' | 'ai_processing')[]
      >(),
    guardianId: fk('guardian_id').references(() => patientGuardians.id),
    tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
    expiresAt: dt('expires_at').notNull(),
    revokedAt: dt('revoked_at'),
    openCount: int('open_count').notNull().default(0),
    lastOpenedAt: dt('last_opened_at'),
    failedAttempts: int('failed_attempts').notNull().default(0),
    completedAt: dt('completed_at'),
    signerNameEnc: varchar('signer_name_enc', { length: 512 }),
    signatureEnc: mediumtext('signature_enc'),
    createdById: fk('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [index('share_links_patient_idx').on(t.patientId, t.createdAt)],
);

export const PAYMENT_METHODS = ['cash', 'cheque', 'transfer', 'card'] as const;
export const INVOICE_STATUSES = ['draft', 'issued', 'cancelled'] as const;

/** The clinic's price list. Amounts in centimes of dirham. */
export const billingActs = mysqlTable(
  'billing_acts',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    label: varchar('label', { length: 160 }).notNull(),
    code: varchar('code', { length: 30 }),
    priceCents: int('price_cents').notNull(),
    appointmentKind: mysqlEnum('appointment_kind', APPOINTMENT_KINDS),
    archivedAt: dt('archived_at'),
    createdAt: createdAt(),
  },
  (t) => [index('billing_acts_org_idx').on(t.organizationId)],
);

/** Gapless numbers per clinic, kind and year (F-2026-0001, R-2026-0001). */
export const invoiceCounters = mysqlTable(
  'invoice_counters',
  {
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    kind: mysqlEnum('kind', ['invoice', 'receipt']).notNull(),
    year: int('year').notNull(),
    last: int('last').notNull().default(0),
  },
  (t) => [
    uniqueIndex('invoice_counters_key').on(t.organizationId, t.kind, t.year),
  ],
);

/**
 * A draft can change; an issued invoice can't, only be cancelled (its number stays used).
 * Names are copied at issue, so the invoice stays an accounting record if the file is erased
 * (patient_id is then set to null).
 */
export const invoices = mysqlTable(
  'invoices',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    patientId: fk('patient_id').references(() => patients.id),
    status: mysqlEnum('status', INVOICE_STATUSES).notNull().default('draft'),
    number: varchar('number', { length: 20 }),
    issuedAt: dt('issued_at'),
    payerNameEnc: varchar('payer_name_enc', { length: 512 }),
    patientNameEnc: varchar('patient_name_enc', { length: 512 }),
    practitionerId: fk('practitioner_id').references(() => users.id),
    totalCents: int('total_cents').notNull().default(0),
    cancelledAt: dt('cancelled_at'),
    cancelReason: varchar('cancel_reason', { length: 300 }),
    createdById: fk('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('invoices_org_number').on(t.organizationId, t.number),
    index('invoices_org_issued_idx').on(t.organizationId, t.issuedAt),
    index('invoices_patient_idx').on(t.patientId),
  ],
);

export const invoiceLines = mysqlTable(
  'invoice_lines',
  {
    id: id(),
    invoiceId: fk('invoice_id')
      .notNull()
      .references(() => invoices.id),
    position: int('position').notNull(),
    actId: fk('act_id').references(() => billingActs.id),
    appointmentId: fk('appointment_id').references(() => appointments.id),
    performedOn: varchar('performed_on', { length: 10 }).notNull(),
    // Encrypted: the kind of care is health information.
    labelEnc: varchar('label_enc', { length: 512 }).notNull(),
    code: varchar('code', { length: 30 }),
    quantity: int('quantity').notNull().default(1),
    unitCents: int('unit_cents').notNull(),
  },
  (t) => [
    index('invoice_lines_invoice_idx').on(t.invoiceId),
    index('invoice_lines_appointment_idx').on(t.appointmentId),
  ],
);

export const invoicePayments = mysqlTable(
  'invoice_payments',
  {
    id: id(),
    organizationId: fk('organization_id')
      .notNull()
      .references(() => organizations.id),
    invoiceId: fk('invoice_id')
      .notNull()
      .references(() => invoices.id),
    receiptNumber: varchar('receipt_number', { length: 20 }).notNull(),
    amountCents: int('amount_cents').notNull(),
    method: mysqlEnum('method', PAYMENT_METHODS).notNull(),
    reference: varchar('reference', { length: 80 }),
    paidOn: varchar('paid_on', { length: 10 }).notNull(),
    cancelledAt: dt('cancelled_at'),
    createdById: fk('created_by_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('invoice_payments_org_receipt').on(
      t.organizationId,
      t.receiptNumber,
    ),
    index('invoice_payments_invoice_idx').on(t.invoiceId),
  ],
);
