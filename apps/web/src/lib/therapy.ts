import { t } from "@/lib/i18n";
import type { InsuranceScheme } from "@/lib/invoicing";

export type GoalScale = "percent" | "level";
export type GoalStatus = "active" | "achieved" | "stopped";
export type Attendance = "present" | "excused" | "absent";

export type GoalPoint = {
  value: number;
  sessionId: string;
  occurredAt: string;
};
export type Goal = {
  id: string;
  title: string;
  target: string | null;
  scale: GoalScale;
  status: GoalStatus;
  position: number;
  closedAt: string | null;
  createdAt: string;
  points: GoalPoint[];
};

export type GoalScore = { goalId: string; value: number; note: string | null };
export type TherapySession = {
  id: string;
  patientId: string;
  occurredAt: string;
  durationMinutes: number | null;
  attendance: Attendance;
  notes: string | null;
  practitioner: { id: string; firstName: string; lastName: string };
  scores: GoalScore[];
};

export const SCALE_MAX: Record<GoalScale, number> = { percent: 100, level: 4 };

export const LEVELS = [
  "Non acquis",
  "Émergent",
  "En cours",
  "Presque acquis",
  "Acquis",
] as const;

export const SCALE_LABELS: Record<GoalScale, string> = {
  get percent() {
    return t("Taux de réussite (%)");
  },
  get level() {
    return t("Niveau d’acquisition (0 à 4)");
  },
};

export const STATUS_LABELS: Record<GoalStatus, string> = {
  get active() {
    return t("En cours");
  },
  get achieved() {
    return t("Atteint");
  },
  get stopped() {
    return t("Arrêté");
  },
};
export const STATUS_TONES: Record<GoalStatus, string> = {
  active: "bg-brand-50 text-brand-800",
  achieved: "bg-brand-100 text-brand-800",
  stopped: "bg-sand-100 text-ink/55",
};

export const ATTENDANCE_LABELS: Record<Attendance, string> = {
  get present() {
    return t("Présent");
  },
  get excused() {
    return t("Absence excusée");
  },
  get absent() {
    return t("Absence");
  },
};
export const ATTENDANCE_TONES: Record<Attendance, string> = {
  present: "bg-brand-50 text-brand-700",
  excused: "bg-sand-100 text-ink/60",
  absent: "bg-clay-500/10 text-clay-500",
};

export const formatScore = (scale: GoalScale, value: number) =>
  scale === "percent"
    ? `${value} %`
    : `${value} · ${LEVELS[value] ? t(LEVELS[value]) : ""}`;

export type HomeExercise = {
  id: string;
  patientId: string;
  goalId: string | null;
  title: string;
  instructions: string | null;
  timesPerWeek: number;
  status: "active" | "archived";
  archivedAt: string | null;
  createdAt: string;
  log: { date: string; note: string | null }[];
};

export function moroccoDay(daysAgo = 0) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Casablanca",
  }).format(new Date(Date.now() - daysAgo * 86_400_000));
}

export type Prescription = {
  id: string;
  patientId: string;
  prescriberName: string;
  prescriberSpecialty: string | null;
  prescribedOn: string;
  sessionsPrescribed: number | null;
  indication: string | null;
  closedAt: string | null;
  used: number;
  remaining: number | null;
  lastSessionAt: string | null;
  createdAt: string;
};

export type PrescriptionList = {
  prescriptions: Prescription[];
  uncovered: { count: number; since: string | null };
};

export type SessionCalendar = {
  clinic: {
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
  };
  patient: { firstName: string; lastName: string; birthDate: string | null };
  insurance: {
    scheme: InsuranceScheme | null;
    insurerName: string | null;
    number: string | null;
    insuredName: string | null;
  };
  prescription: Prescription;
  practitioners: {
    id: string;
    firstName: string;
    lastName: string;
    professionalTitle: string | null;
    inpe: string | null;
  }[];
  sessions: {
    number: number;
    date: string;
    durationMinutes: number | null;
    practitionerId: string;
  }[];
};
