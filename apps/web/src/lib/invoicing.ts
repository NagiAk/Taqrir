import { ApiError } from "@/lib/api";
import { t } from "@/lib/i18n";
export type AppointmentKind = "assessment" | "therapy" | "other";
export type PaymentMethod = "cash" | "cheque" | "transfer" | "card";
export type InvoiceStatus = "draft" | "issued" | "cancelled";
export type InsuranceScheme =
  "none" | "amo_cnss" | "amo_cnops" | "mutual" | "private";

export type Act = {
  id: string;
  label: string;
  code: string | null;
  priceCents: number;
  appointmentKind: AppointmentKind | null;
  archived: boolean;
};

export type Insurance = {
  scheme: InsuranceScheme | null;
  insurerName: string | null;
  number: string | null;
  insuredName: string | null;
};

export type Unbilled = {
  appointmentId: string;
  performedOn: string;
  kind: AppointmentKind;
  practitioner: { id: string; firstName: string; lastName: string };
  act: Act | null;
};

export type InvoiceSummary = {
  id: string;
  number: string | null;
  status: InvoiceStatus;
  issuedAt: string | null;
  createdAt: string;
  patientId: string | null;
  patientName: string | null;
  payerName: string | null;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
};

export type PatientBalance = {
  /** Null: invoices of files erased since (kept for the accounts). */
  patientId: string | null;
  patientName: string | null;
  invoiceCount: number;
  chargedCents: number;
  paidCents: number;
  balanceCents: number;
  lastInvoicedAt: string | null;
  lastPaidOn: string | null;
};

export type Balances = {
  patients: PatientBalance[];
  totals: {
    chargedCents: number;
    paidCents: number;
    balanceCents: number;
    owingCount: number;
  };
};

export type InvoiceList = {
  invoices: InvoiceSummary[];
  totals: { invoicedCents: number; paidCents: number; balanceCents: number };
};

export type InvoiceLine = {
  id?: string;
  actId: string | null;
  appointmentId: string | null;
  performedOn: string;
  label: string;
  code: string | null;
  quantity: number;
  unitCents: number;
  totalCents?: number;
};

export type Payment = {
  id: string;
  receiptNumber: string;
  amountCents: number;
  amountInWords: string;
  method: PaymentMethod;
  reference: string | null;
  paidOn: string;
  cancelledAt: string | null;
};

export type Invoice = {
  id: string;
  number: string | null;
  status: InvoiceStatus;
  issuedAt: string | null;
  createdAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  patient: { id: string | null; name: string | null; birthDate: string | null };
  payerName: string | null;
  insurance: Insurance | null;
  practitioner: {
    id: string;
    firstName: string;
    lastName: string;
    professionalTitle: string | null;
    inpe: string | null;
  } | null;
  clinic: {
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
    ice: string | null;
    taxId: string | null;
    professionalTaxId: string | null;
    invoiceNote: string | null;
  };
  lines: (InvoiceLine & { id: string; totalCents: number })[];
  totalCents: number;
  totalInWords: string;
  paidCents: number;
  balanceCents: number;
  payments: Payment[];
};

const MAD = new Intl.NumberFormat("fr-MA", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export const formatMad = (cents: number) =>
  `${MAD.format(cents / 100).replace(/ | /g, " ")} DH`;

export function parseMad(input: string): number | null {
  const s = input.replace(/\s|DH|MAD/gi, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export const centsToInput = (cents: number) =>
  cents % 100 === 0
    ? String(cents / 100)
    : (cents / 100).toFixed(2).replace(".", ",");

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  get cash() {
    return t("Espèces");
  },
  get cheque() {
    return t("Chèque");
  },
  get transfer() {
    return t("Virement");
  },
  get card() {
    return t("Carte bancaire");
  },
};

export const STATUS_LABELS: Record<
  InvoiceStatus | "paid" | "partial" | "unpaid",
  string
> = {
  get draft() {
    return t("Brouillon");
  },
  get issued() {
    return t("Émise");
  },
  get cancelled() {
    return t("Annulée");
  },
  get paid() {
    return t("Payée");
  },
  get partial() {
    return t("Partiellement payée");
  },
  get unpaid() {
    return t("À encaisser");
  },
};

export function payState(
  i: Pick<InvoiceSummary, "status" | "paidCents" | "balanceCents">,
) {
  if (i.status !== "issued") return i.status;
  if (i.balanceCents === 0) return "paid";
  return i.paidCents > 0 ? "partial" : "unpaid";
}

export const STATE_TONES: Record<ReturnType<typeof payState>, string> = {
  draft: "bg-sand-100 text-ink/70",
  cancelled: "bg-clay-500/10 text-clay-500",
  paid: "bg-brand-50 text-brand-700",
  partial: "bg-amber-50 text-amber-800",
  unpaid: "bg-amber-50 text-amber-800",
};

export const SCHEME_LABELS: Record<InsuranceScheme, string> = {
  get none() {
    return t("Aucune couverture");
  },
  get amo_cnss() {
    return t("AMO — CNSS");
  },
  get amo_cnops() {
    return t("AMO — CNOPS");
  },
  get mutual() {
    return t("Mutuelle");
  },
  get private() {
    return t("Assurance privée");
  },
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

export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Casablanca" }).format(
    new Date(),
  );

export const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/** Sends a payment; if the same one was just recorded, asks before recording a second one. */
export const sendPayment = <T>(send: (allowDuplicate: boolean) => Promise<T>) =>
  send(false).catch((err: unknown) => {
    if (
      err instanceof ApiError &&
      err.code === "duplicate_payment" &&
      window.confirm(
        t(
          "Ce paiement vient déjà d’être enregistré (même montant, même moyen). En enregistrer un deuxième ?",
        ),
      )
    )
      return send(true);
    throw err;
  });
