import type {
  ConsentType,
  Lang,
  Relationship,
  RichDoc,
  SessionKind,
} from "@/lib/api";

import { t } from "@/lib/i18n";
export type ShareStatus =
  "active" | "expired" | "revoked" | "locked" | "signed";

export type Share = {
  id: string;
  patientId: string;
  kind: "report" | "consent" | "exercises";
  status: ShareStatus;
  sessionId: string | null;
  sessionDate: string | null;
  consentTypes: ConsentType[] | null;
  recipient: { fullName: string; relationship: Relationship } | null;
  expiresAt: string;
  openCount: number;
  lastOpenedAt: string | null;
  completedAt: string | null;
  signerName: string | null;
  createdAt: string;
  createdBy: string;
};

export type CreatedShare = {
  share: Share;
  url: string;
  sms: "sent" | "no_phone" | "failed" | "demo" | null;
};

export const SHARE_DAYS = [1, 3, 7, 14, 30];
export const EXERCISE_SHARE_DAYS = [7, 14, 30, 60, 90];

export const STATUS_LABELS: Record<ShareStatus, string> = {
  get active() {
    return t("Actif");
  },
  get expired() {
    return t("Expiré");
  },
  get revoked() {
    return t("Retiré");
  },
  get locked() {
    return t("Bloqué (trop d’essais)");
  },
  get signed() {
    return t("Signé");
  },
};

export const STATUS_TONES: Record<ShareStatus, string> = {
  active: "bg-brand-50 text-brand-800",
  expired: "bg-sand-100 text-ink/55",
  revoked: "bg-sand-100 text-ink/55",
  locked: "bg-clay-500/10 text-clay-500",
  signed: "bg-brand-50 text-brand-800",
};

export type PublicPeek = {
  kind: "report" | "consent" | "exercises";
  status: ShareStatus;
  clinic: string;
  expiresAt: string;
  attemptsLeft: number;
};

export type PublicReport = {
  type: "report";
  language: Lang;
  finalizedAt: string | null;
  updatedAt: string;
  clinic: {
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
  };
  signer: {
    firstName: string;
    lastName: string;
    professionalTitle: string | null;
  } | null;
  patient: { firstName: string; lastName: string; birthDate: string | null };
  session: {
    kind: SessionKind;
    templateTitle: string;
    date: string;
    spokenLanguages: Lang[];
  };
  sections: { key: string; title: string; doc: RichDoc }[];
};

export type PublicExercises = {
  type: "exercises";
  clinic: { name: string; city: string | null };
  patient: { firstName: string };
  days: string[];
  today: string;
  exercises: {
    id: string;
    title: string;
    instructions: string | null;
    timesPerWeek: number;
    goal: string | null;
    log: { date: string; note: string | null }[];
  }[];
};

export type PublicConsent = {
  type: "consent";
  clinic: { name: string; city: string | null };
  patient: { firstName: string; lastName: string };
  recipient: { fullName: string; relationship: Relationship } | null;
  types: ConsentType[];
  signedAt: string | null;
};

export const FAMILY_CONSENTS: Record<
  ConsentType,
  Record<"fr" | "ar", { title: string; body: string }>
> = {
  data_processing: {
    fr: {
      title: "Dossier et comptes rendus",
      body: "J’accepte que le cabinet conserve le dossier de suivi (identité, bilans, notes de séance, comptes rendus) dans son logiciel, chiffré, et le consulte pour assurer la prise en charge. Ces informations ne sont partagées qu’avec mon accord.",
    },
    ar: {
      title: "الملف والتقارير",
      body: "أوافق على أن يحتفظ المركز بملف المتابعة (الهوية، التقييمات، ملاحظات الحصص، التقارير) في برنامجه بشكل مشفّر، وأن يطّلع عليه من أجل المتابعة. لا تتم مشاركة هذه المعلومات إلا بموافقتي.",
    },
  },
  audio_recording: {
    fr: {
      title: "Enregistrement audio des séances",
      body: "J’accepte que certaines séances soient enregistrées (son uniquement) pour aider le praticien à rédiger. L’enregistrement est chiffré, réservé au cabinet, et peut être effacé après transcription.",
    },
    ar: {
      title: "التسجيل الصوتي للحصص",
      body: "أوافق على تسجيل بعض الحصص (الصوت فقط) لمساعدة المختص في الكتابة. التسجيل مشفّر وخاص بالمركز، ويمكن حذفه بعد تفريغه كتابةً.",
    },
  },
  ai_processing: {
    fr: {
      title: "Aide de l’intelligence artificielle",
      body: "J’accepte qu’un outil d’intelligence artificielle aide à rédiger les comptes rendus. Les noms, téléphones et e-mails sont retirés avant l’envoi au service, situé hors du Maroc, et le praticien relit et valide chaque texte.",
    },
    ar: {
      title: "المساعدة بالذكاء الاصطناعي",
      body: "أوافق على استعمال أداة ذكاء اصطناعي للمساعدة في كتابة التقارير. تُحذف الأسماء وأرقام الهاتف والبريد الإلكتروني قبل الإرسال إلى الخدمة الموجودة خارج المغرب، ويراجع المختص كل نص ويصادق عليه.",
    },
  },
};
