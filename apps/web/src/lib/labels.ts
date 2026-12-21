import type {
  ConsentMethod,
  ConsentType,
  Lang,
  Relationship,
  Role,
  SessionKind,
  SessionStatus,
  Sex,
} from "./api";

import { t, locale } from "@/lib/i18n";
export const ROLE_LABELS: Record<Role, string> = {
  get owner() {
    return t("Titulaire");
  },
  get admin() {
    return t("Administrateur");
  },
  get practitioner() {
    return t("Praticien");
  },
  get assistant() {
    return t("Assistant");
  },
};

export const ROLE_HINTS: Record<Role, string> = {
  get owner() {
    return t("Tous les droits, y compris gérer les titulaires.");
  },
  get admin() {
    return t("Gère le cabinet, l’équipe et les invitations.");
  },
  get practitioner() {
    return t("Suit ses patients, mène les séances, rédige les comptes rendus.");
  },
  get assistant() {
    return t("Accueil : patients et rendez-vous, sans contenu clinique.");
  },
};

export const CONSENTS: {
  type: ConsentType;
  title: string;
  short: string;
  description: string;
}[] = [
  {
    type: "data_processing",
    get title() {
      return t("Traitement des données de santé");
    },
    get short() {
      return t("Données");
    },
    get description() {
      return t(
        "Conserver le dossier et rédiger les comptes rendus. Requis pour suivre le patient.",
      );
    },
  },
  {
    type: "audio_recording",
    get title() {
      return t("Enregistrement audio des séances");
    },
    get short() {
      return t("Audio");
    },
    get description() {
      return t(
        "Enregistrer la séance pour la transcrire. L’audio peut être supprimé après transcription.",
      );
    },
  },
  {
    type: "ai_processing",
    get title() {
      return t("Assistance par intelligence artificielle");
    },
    get short() {
      return t("IA");
    },
    get description() {
      return t(
        "Utiliser l’IA pour proposer un brouillon de compte rendu, sur des données anonymisées.",
      );
    },
  },
];

export const METHOD_LABELS: Record<ConsentMethod, string> = {
  get paper_signed() {
    return t("Formulaire papier signé");
  },
  get verbal_recorded() {
    return t("Accord verbal noté au dossier");
  },
  get in_app_signature() {
    return t("Signature électronique");
  },
};

export const RELATIONSHIP_LABELS: Record<Relationship, string> = {
  get mother() {
    return t("Mère");
  },
  get father() {
    return t("Père");
  },
  get legal_guardian() {
    return t("Tuteur légal");
  },
  get other() {
    return t("Autre");
  },
};

export const SEX_LABELS: Record<Sex, string> = {
  get female() {
    return t("Féminin");
  },
  get male() {
    return t("Masculin");
  },
};

export const LANG_LABELS: Record<Lang, string> = {
  get ary() {
    return t("Darija");
  },
  get fr() {
    return t("Français");
  },
  get ar() {
    return t("Arabe");
  },
  get zgh() {
    return t("Amazigh");
  },
  get en() {
    return t("Anglais");
  },
};

/** "2019-03-07" → "07/03/2019" without timezone surprises. */
export function formatBirthDate(iso: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(locale(), {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(iso));
}

export function ageLabel(age: number | null): string {
  if (age === null) return "";
  return t(age < 2 ? "{0} an" : "{0} ans", { 0: age });
}

export function initials(firstName: string, lastName: string): string {
  return `${firstName[0] ?? ""}${lastName[0] ?? ""}`.toUpperCase();
}

export const SESSION_KIND_LABELS: Record<SessionKind, string> = {
  get initial_assessment() {
    return t("Bilan initial");
  },
  get follow_up() {
    return t("Séance de suivi");
  },
  get reassessment() {
    return t("Bilan de renouvellement");
  },
};

export const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  get scheduled() {
    return t("Planifiée");
  },
  get in_progress() {
    return t("En cours");
  },
  get completed() {
    return t("Terminée");
  },
  get cancelled() {
    return t("Annulée");
  },
};

export const SESSION_STATUS_STYLES: Record<SessionStatus, string> = {
  scheduled: "bg-sand-100 text-ink/65",
  in_progress: "bg-amber-50 text-amber-800",
  completed: "bg-brand-50 text-brand-700",
  cancelled: "bg-sand-100 text-ink/40 line-through",
};

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat(locale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}
