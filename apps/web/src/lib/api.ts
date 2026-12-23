import { t } from "@/lib/i18n";
export type Lang = "fr" | "ar" | "ary" | "zgh" | "en";
export type Profession = "speech_therapy" | "psychology";
export type OrgKind = "solo_practice" | "clinic" | "center" | "association";
export type Role = "owner" | "admin" | "practitioner" | "assistant";

export type Organization = {
  id: string;
  name: string;
  kind: OrgKind;
  city: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  country: string;
  defaultReportLanguage: Lang;
  requireTwoFactor: boolean;
  retentionYears: number | null;
  ice: string | null;
  taxId: string | null;
  professionalTaxId: string | null;
  invoiceNote: string | null;
  demoExpiresAt: string | null;
  role: Role;
};

export type User = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  profession: Profession | null;
  professionalTitle: string | null;
  inpe: string | null;
  phone: string | null;
  preferredLanguage: Lang;
  twoFactorMethod: "none" | "totp" | "email" | "sms";
  emailVerifiedAt: string | null;
  phoneVerifiedAt: string | null;
  isPlatformAdmin: boolean;
  access: Access;
  organizations: Organization[];
};

export type AccessStatus =
  "phone_required" | "trial" | "active" | "expired" | "suspended";

export type Access = {
  status: AccessStatus;
  trialEndsAt: string | null;
  paidUntil: string | null;
  daysLeft: number | null;
};

export const ACCESS_ERRORS = [
  "phone_unverified",
  "access_expired",
  "account_suspended",
];

export type Session = { accessToken: string; user: User };

export type MfaChallenge = { mfaRequired: true; mfaToken: string };
export const isChallenge = (r: Session | MfaChallenge): r is MfaChallenge =>
  "mfaRequired" in r;

export type TwoFactorStatus = {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
  requiredBy: { id: string; name: string }[];
};

export type ApiIssue = { path: string; message: string };

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly issues: ApiIssue[] = [],
    public readonly code?: string,
    public readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}

type ApiInit = Omit<RequestInit, "body"> & {
  body?: unknown;
  token?: string | null;
  responseType?: "json" | "blob" | "response";
};

export async function apiFetch<T>(
  path: string,
  init: ApiInit = {},
): Promise<T> {
  const { body, token, responseType = "json", ...rest } = init;
  const headers = new Headers(rest.headers);
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm)
    headers.set("content-type", "application/json");
  if (token) headers.set("authorization", `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...rest,
      headers,
      credentials: "same-origin",
      body:
        body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      0,
      t("Impossible de joindre le serveur. Vérifiez votre connexion."),
    );
  }

  if (res.status === 204) return undefined as T;
  if (responseType === "blob" && res.ok) return (await res.blob()) as T;
  if (responseType === "response" && res.ok) return res as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const message = Array.isArray(data?.message)
      ? data.message.join(", ")
      : data?.message;
    throw new ApiError(
      res.status,
      message ? t(message) : t("Une erreur est survenue."),
      data?.issues ?? [],
      data?.code,
      data ?? undefined,
    );
  }
  return data as T;
}

export type LocalizedText = Partial<Record<Lang, string>>;

export type TemplateField = {
  key: string;
  type:
    | "short_text"
    | "long_text"
    | "boolean"
    | "single_choice"
    | "multi_choice"
    | "number"
    | "score"
    | "date";
  label: LocalizedText;
  help?: LocalizedText;
  required?: boolean;
  options?: { key: string; label: LocalizedText; sentence?: LocalizedText }[];
  min?: number;
  max?: number;
  sentence?: LocalizedText;
  sentenceNo?: LocalizedText;
  norms?: FieldNorms;
};

export type NormBand = {
  fromMonths: number;
  toMonths: number;
  mean: number;
  sd: number;
};
export type FieldNorms = {
  source?: string;
  higherIsBetter: boolean;
  fragileBelow?: number;
  deficitBelow?: number;
  bands: NormBand[];
};

export type TemplateSection = {
  key: string;
  title: LocalizedText;
  fields: TemplateField[];
};
export type TemplateDefinition = {
  sections: TemplateSection[];
  report: { sections: string[] };
};

export type TemplateSummary = {
  id: string;
  title: string;
  description: string | null;
  profession: Profession;
  reportLanguage: Lang;
  builtin: boolean;
  categoryId: string | null;
  version: number;
  sectionCount: number;
  fieldCount: number;
  updatedAt: string;
};

export type TemplateDetail = TemplateSummary & {
  versionId: string;
  definition: TemplateDefinition;
};

export function lt(text: LocalizedText | undefined, lang: Lang = "fr"): string {
  if (!text) return "";
  return text[lang] ?? text.fr ?? Object.values(text)[0] ?? "";
}

export type ConsentType =
  "data_processing" | "audio_recording" | "ai_processing";
export type ConsentMethod =
  "paper_signed" | "in_app_signature" | "verbal_recorded";
export type Relationship = "mother" | "father" | "legal_guardian" | "other";
export type Sex = "male" | "female";

export type PatientSummary = {
  id: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  age: number | null;
  sex: Sex | null;
  phone: string | null;
  preferredLanguage: Lang | null;
  archived: boolean;
  consents: Record<ConsentType, boolean>;
  categories: CategoryRef[];
};

export type Guardian = {
  id: string;
  relationship: Relationship;
  fullName: string;
  phone: string | null;
};

export type ConsentRecord = {
  id: string;
  type: ConsentType;
  grantedBy: "patient" | "guardian";
  guardianId: string | null;
  method: ConsentMethod;
  grantedAt: string;
  revokedAt: string | null;
};

export type PatientDetail = PatientSummary & {
  email: string | null;
  notes: string | null;
  guardians: Guardian[];
  consentHistory: ConsentRecord[];
};

export type PatientInput = {
  firstName: string;
  lastName: string;
  birthDate: string | null;
  sex: Sex | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  preferredLanguage: Lang | null;
};

export type SessionKind = "initial_assessment" | "follow_up" | "reassessment";
export type SessionStatus =
  "scheduled" | "in_progress" | "completed" | "cancelled";
export type AnswerValue = string | number | boolean | string[];

export type SessionSummary = {
  id: string;
  kind: SessionKind;
  status: SessionStatus;
  spokenLanguages: Lang[];
  reportLanguage: Lang;
  occurredAt: string | null;
  durationMinutes: number | null;
  createdAt: string;
  updatedAt: string;
  fieldCount: number;
  answeredCount: number;
  template: {
    id: string;
    title: string;
    version: number;
    profession: Profession;
  };
  practitioner: {
    id: string;
    firstName: string;
    lastName: string;
    professionalTitle: string | null;
  };
  patient: {
    id: string;
    firstName: string;
    lastName: string;
    age: number | null;
    ageMonths: number | null;
    sex: Sex | null;
  };
};

export type SessionDetail = SessionSummary & {
  patient: SessionSummary["patient"] & {
    consents: Record<ConsentType, boolean>;
  };
  definition: TemplateDefinition;
  answers: Record<string, AnswerValue>;
};

export type SaveAnswersResult = {
  savedAt: string;
  answeredCount: number;
  status: SessionStatus;
};

export type RichDoc = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichDoc[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
};

export type ReportSection = {
  key: string;
  title: string;
  content: string;
  doc: RichDoc;
};

export type ReportMessage = {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; firstName: string; lastName: string };
};

export type Report = {
  id: string;
  sessionId: string;
  language: Lang;
  status: "draft" | "finalized" | "sent";
  version: number;
  sections: ReportSection[];
  finalizedAt: string | null;
  finalizedBy: {
    firstName: string;
    lastName: string;
    professionalTitle: string | null;
  } | null;
  lastGeneration: { provider: string; model: string; createdAt: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type Member = {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  professionalTitle: string | null;
  role: Role;
  joinedAt: string;
};

export type InviteRole = Exclude<Role, "owner">;

export type Invitation = {
  id: string;
  email: string;
  role: InviteRole;
  expiresAt: string;
  createdAt: string;
  invitedBy: { firstName: string; lastName: string };
  /** Only in the response that created it: the token is not stored. */
  acceptUrl?: string;
  emailSent?: boolean;
};

export type InvitationLookup = {
  organization: { name: string; city: string | null };
  invitedBy: { firstName: string; lastName: string };
  email: string;
  role: InviteRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  expiresAt: string;
  hasAccount: boolean;
};

export type Speaker = "practitioner" | "patient" | "guardian" | "unknown";
export type TranscriptSegment = {
  position: number;
  startMs: number;
  endMs: number;
  speaker: Speaker;
  language: Lang | null;
  text: string;
};

export type Recording = {
  id: string;
  status: "uploaded" | "transcribing" | "transcribed" | "failed";
  mimeType: string;
  durationMs: number | null;
  sizeBytes: number | null;
  provider: string | null;
  errorCode: string | null;
  audioAvailable: boolean;
  transcribedAt: string | null;
  transcriptEditedAt: string | null;
  uploadedBy: { firstName: string; lastName: string } | null;
  createdAt: string;
  segments: TranscriptSegment[];
};

export type CategoryRef = { id: string; name: string };

export type CategoryMember = {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  role: Role;
  isLead: boolean;
};

export type Category = CategoryRef & {
  patientCount: number;
  templateCount: number;
  members: CategoryMember[];
};

export type CategoryStats = {
  patientCount: number;
  openSessions: number;
  sessionsLast30Days: number;
  draftReports: number;
  lastActivityAt: string | null;
};

export type CategoryOverview = {
  categories: (CategoryRef &
    CategoryStats & {
      isLead: boolean;
      isMember: boolean;
      memberCount: number;
      templateCount: number;
      leads: { userId: string; firstName: string; lastName: string }[];
    })[];
  unassigned: CategoryStats | null;
};

export type PaymentMethod = "card_cmi" | "bank_transfer" | "cash" | "cheque";

export type AdminAccount = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  profession: Profession | null;
  createdAt: string;
  lastLoginAt: string | null;
  isPlatformAdmin: boolean;
  phoneVerifiedAt: string | null;
  suspendedAt: string | null;
  clinics: string | null;
  access: Access;
};

export type AdminHistoryEntry = {
  id: string;
  status: "trialing" | "active" | "past_due" | "cancelled";
  start: string;
  end: string;
  createdAt: string;
  amountMadCents: number | null;
  method: PaymentMethod | null;
  reference: string | null;
  recordedBy: string | null;
};
