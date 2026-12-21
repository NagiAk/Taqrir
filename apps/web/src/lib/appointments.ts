import { t } from "@/lib/i18n";

export type AppointmentKind = "assessment" | "therapy" | "other";
export type AppointmentStatus = "booked" | "attended" | "no_show" | "cancelled";

export type Appointment = {
  id: string;
  startsAt: string;
  durationMinutes: number;
  kind: AppointmentKind;
  status: AppointmentStatus;
  note: string | null;
  patient: { id: string; firstName: string; lastName: string };
  practitioner: { id: string; firstName: string; lastName: string };
  reminder: {
    enabled: boolean;
    to: string | null;
    sentAt: string | null;
    channel: "sms" | "whatsapp" | null;
  };
};

export type AppointmentList = {
  reminderChannel: "sms" | "whatsapp";
  appointments: Appointment[];
};

export const KIND_LABELS: Record<AppointmentKind, string> = {
  get assessment() {
    return t("Bilan");
  },
  get therapy() {
    return t("Séance de suivi");
  },
  get other() {
    return t("Autre");
  },
};
export const KIND_TONES: Record<AppointmentKind, string> = {
  assessment: "border-brand-600 bg-brand-50 text-brand-900",
  therapy: "border-sky-600 bg-sky-50 text-sky-900",
  other: "border-sand-300 bg-sand-100 text-ink",
};

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  get booked() {
    return t("Prévu");
  },
  get attended() {
    return t("Venu");
  },
  get no_show() {
    return t("Absent");
  },
  get cancelled() {
    return t("Annulé");
  },
};

export const CHANNEL_LABELS = {
  get sms() {
    return t("SMS");
  },
  get whatsapp() {
    return t("WhatsApp");
  },
} as const;

export function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

export const addDays = (d: Date, n: number) =>
  new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + n,
    d.getHours(),
    d.getMinutes(),
  );

export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export const timeLabel = (d: Date) =>
  `${String(d.getHours()).padStart(2, "0")}h${String(d.getMinutes()).padStart(2, "0")}`;

export function layoutDay(
  items: { id: string; start: number; end: number }[],
): Map<string, { col: number; cols: number }> {
  const out = new Map<string, { col: number; cols: number }>();
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  let group: { id: string; col: number }[] = [];
  let groupEnd = -Infinity;
  let colEnds: number[] = [];
  const flush = () => {
    for (const g of group) out.set(g.id, { col: g.col, cols: colEnds.length });
    group = [];
    colEnds = [];
  };
  for (const it of sorted) {
    if (it.start >= groupEnd) {
      flush();
      groupEnd = -Infinity;
    }
    let col = colEnds.findIndex((end) => end <= it.start);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(it.end);
    } else colEnds[col] = it.end;
    group.push({ id: it.id, col });
    groupEnd = Math.max(groupEnd, it.end);
  }
  flush();
  return out;
}
