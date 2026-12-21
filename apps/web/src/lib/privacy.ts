import { t } from "@/lib/i18n";

export type AccessLogEntry = {
  action: string;
  entityType: string;
  at: string;
  ip: string | null;
  userId: string | null;
  user: string | null;
  byTaqrirTeam?: boolean;
};

export type RetentionReview = {
  retentionYears: number | null;
  due: {
    id: string;
    firstName: string;
    lastName: string;
    lastActivityAt: string;
    archived: boolean;
  }[];
};

export type EraseResult = {
  counts: Record<
    | "assessments"
    | "reports"
    | "recordings"
    | "therapyGoals"
    | "therapySessions"
    | "appointments",
    number
  >;
  audioFailed: number;
};

const ACTION_LABELS: Record<string, string> = {
  get "patient.create"() {
    return t("Création du dossier");
  },
  get "patient.view"() {
    return t("Consultation du dossier");
  },
  get "patient.update"() {
    return t("Modification de l’identité");
  },
  get "patient.archive"() {
    return t("Archivage");
  },
  get "patient.restore"() {
    return t("Restauration");
  },
  get "patient.categories_update"() {
    return t("Changement de catégorie");
  },
  get "patient.guardian_add"() {
    return t("Ajout d’un parent");
  },
  get "patient.guardian_remove"() {
    return t("Retrait d’un parent");
  },
  get "patient.progress_view"() {
    return t("Consultation de l’évolution des scores");
  },
  get "patient.export"() {
    return t("Export du dossier");
  },
  get "patient.access_log_view"() {
    return t("Consultation du journal des accès");
  },
  get "consent.grant"() {
    return t("Consentement enregistré");
  },
  get "consent.revoke"() {
    return t("Consentement retiré");
  },
  get "session.create"() {
    return t("Création d’un bilan");
  },
  get "session.view"() {
    return t("Ouverture d’un bilan");
  },
  get "session.update"() {
    return t("Modification d’un bilan");
  },
  get "session.answers_save"() {
    return t("Saisie des réponses");
  },
  get "report.create"() {
    return t("Création du compte rendu");
  },
  get "report.view"() {
    return t("Lecture du compte rendu");
  },
  get "report.save"() {
    return t("Modification du compte rendu");
  },
  get "report.ai_draft"() {
    return t("Brouillon IA du compte rendu");
  },
  get "report.step_text"() {
    return t("Texte généré pour une partie");
  },
  get "report.assist"() {
    return t("Assistant de rédaction");
  },
  get "report.finalize"() {
    return t("Compte rendu finalisé");
  },
  get "report.reopen"() {
    return t("Compte rendu rouvert");
  },
  get "recording.upload"() {
    return t("Enregistrement audio ajouté");
  },
  get "recording.listen"() {
    return t("Écoute de l’enregistrement");
  },
  get "recording.transcribe"() {
    return t("Transcription");
  },
  get "recording.audio_delete"() {
    return t("Audio effacé");
  },
  get "recording.delete"() {
    return t("Enregistrement supprimé");
  },
  get "therapy.view"() {
    return t("Consultation du suivi");
  },
  get "therapy.goal_create"() {
    return t("Objectif ajouté");
  },
  get "therapy.goal_update"() {
    return t("Objectif modifié");
  },
  get "therapy.session_create"() {
    return t("Séance notée");
  },
  get "therapy.session_update"() {
    return t("Séance modifiée");
  },
  get "therapy.session_delete"() {
    return t("Séance supprimée");
  },
  get "appointment.create"() {
    return t("Rendez-vous pris");
  },
  get "appointment.update"() {
    return t("Rendez-vous modifié");
  },
  get "share.create"() {
    return t("Lien envoyé à la famille");
  },
  get "share.revoke"() {
    return t("Lien retiré");
  },
  get "share.open"() {
    return t("Lien ouvert par la famille");
  },
  get "share.sign"() {
    return t("Consentements signés en ligne");
  },
};

export const actionLabel = (action: string) => ACTION_LABELS[action] ?? action;

export const isRead = (action: string) =>
  /\.(view|listen|progress_view|access_log_view|open)$/.test(action) ||
  action === "patient.export";

export const RETENTION_CHOICES = [5, 10, 15, 20, 30];
