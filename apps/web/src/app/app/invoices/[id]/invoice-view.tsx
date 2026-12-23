"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { PrintedInvoice, type PrintKind } from "@/components/printed-invoice";
import {
  Alert,
  Button,
  Card,
  PageSpinner,
  SelectField,
  TextField,
} from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  centsToInput,
  dayLabel,
  formatMad,
  parseMad,
  PAYMENT_METHOD_LABELS,
  payState,
  sendPayment,
  STATE_TONES,
  STATUS_LABELS,
  today,
  type Invoice,
  type PaymentMethod,
} from "@/lib/invoicing";
import { InvoiceEditor } from "../invoice-editor";

import { t, backArrow } from "@/lib/i18n";
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function InvoiceView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { org, authFetch } = useAuth();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [doc, setDoc] = useState<PrintKind>({ kind: "invoice" });
  const [busy, setBusy] = useState(false);
  const manager = org?.role === "owner" || org?.role === "admin";

  useEffect(() => {
    let cancelled = false;
    authFetch<Invoice>(`/invoicing/invoices/${id}`)
      .then((i) => !cancelled && setInvoice(i))
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError && (err.status === 404 || err.status === 400)
            ? t(
                "Cette facture n’existe pas ou n’appartient pas à votre cabinet.",
              )
            : errorText(err),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [id, authFetch]);

  if (loadError) return <Alert>{loadError}</Alert>;
  if (!invoice) return <PageSpinner />;
  const i = invoice;
  const state = payState(i);

  async function act(
    path: string,
    init?: Parameters<typeof authFetch>[1],
    confirm?: string,
  ) {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    setError(null);
    try {
      setInvoice(
        await authFetch<Invoice>(`/invoicing/invoices/${i.id}${path}`, {
          method: "POST",
          ...init,
        }),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeDraft() {
    if (!window.confirm(t("Supprimer ce brouillon ?"))) return;
    setBusy(true);
    try {
      await authFetch(`/invoicing/invoices/${i.id}`, {
        method: "DELETE",
        responseType: "response",
      });
      router.push(
        i.patient.id ? `/app/patients/${i.patient.id}` : "/app/invoices",
      );
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  if (editing && i.patient.id) {
    return (
      <>
        <h1 className="mb-8 font-display text-4xl font-medium tracking-tight text-ink">
          {t("Modifier le brouillon")}
        </h1>
        <InvoiceEditor
          patientId={i.patient.id}
          draft={i}
          onSaved={(inv) => {
            setInvoice(inv);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </>
    );
  }

  const tabs: { label: string; doc: PrintKind }[] = [
    { label: t("Facture"), doc: { kind: "invoice" } },
    ...(i.status === "issued"
      ? [
          {
            label: t("Attestation de soins"),
            doc: { kind: "certificate" } as PrintKind,
          },
        ]
      : []),
    ...i.payments.map((p) => ({
      label: t("Reçu {0}", { 0: p.receiptNumber }),
      doc: { kind: "receipt", payment: p } as PrintKind,
    })),
  ];
  const sameDoc = (a: PrintKind, b: PrintKind) =>
    a.kind === b.kind &&
    (a.kind !== "receipt" ||
      (b.kind === "receipt" && a.payment.id === b.payment.id));
  const current = tabs.find((t) => sameDoc(t.doc, doc))?.doc ?? tabs[0].doc;

  return (
    <>
      <div className="print:hidden">
        <Link
          href={
            i.patient.id ? `/app/patients/${i.patient.id}` : "/app/invoices"
          }
          className="text-sm font-medium text-ink/55 hover:text-ink"
        >
          {backArrow()} {i.patient.id ? i.patient.name : t("Factures")}
        </Link>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-4xl font-medium tracking-tight text-ink">
            {i.number ?? t("Brouillon de facture")}
          </h1>
          <span
            className={`rounded-full px-2.5 py-0.5 text-sm font-medium ${STATE_TONES[state]}`}
          >
            {t(STATUS_LABELS[state])}
          </span>
        </div>
        <p className="mt-2 text-ink/60">
          {i.patient.name} · {formatMad(i.totalCents)}
          {i.status === "issued" &&
            i.balanceCents > 0 &&
            t(" · reste {0}", { 0: formatMad(i.balanceCents) })}
        </p>
        {!i.patient.id && (
          <p className="mt-2 text-sm text-ink/55">
            {t(
              "Le dossier de ce patient a été supprimé ; la facture est conservée pour la comptabilité.",
            )}
          </p>
        )}
        {error && (
          <div className="mt-4">
            <Alert>{error}</Alert>
          </div>
        )}

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-2">
          {i.status === "draft" && (
            <Card title={t("Brouillon")}>
              <p className="text-sm text-ink/65">
                {t(
                  "Le numéro est attribué à l’émission. Une facture émise ne se modifie plus : elle s’annule, avec un motif.",
                )}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  loading={busy}
                  onClick={() =>
                    void act(
                      "/issue",
                      undefined,
                      t(
                        "Une fois émise, la facture reçoit son numéro et ne se modifie plus. Émettre ?",
                      ),
                    )
                  }
                >
                  {t("Émettre")}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => setEditing(true)}
                  disabled={!i.patient.id}
                >
                  {t("Modifier")}
                </Button>
                <Button variant="ghost" onClick={() => void removeDraft()}>
                  {t("Supprimer")}
                </Button>
              </div>
            </Card>
          )}
          {i.status === "issued" && i.balanceCents > 0 && (
            <PaymentForm invoice={i} onPaid={setInvoice} />
          )}
          {i.status !== "draft" && (
            <PaymentsCard
              invoice={i}
              manager={manager}
              busy={busy}
              onCancel={(pid) =>
                void act(
                  `/payments/${pid}/cancel`,
                  undefined,
                  t(
                    "Annuler ce paiement ? Le reçu reste numéroté et apparaîtra comme annulé.",
                  ),
                )
              }
            />
          )}
          {i.status === "issued" && manager && (
            <CancelCard invoice={i} onCancelled={setInvoice} />
          )}
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1">
            {tabs.map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={() => setDoc(t.doc)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${sameDoc(t.doc, current) ? "bg-white text-ink shadow-sm" : "text-ink/60 hover:text-ink"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <Button onClick={() => window.print()}>{t("Imprimer / PDF")}</Button>
        </div>
        {current.kind === "certificate" && !i.insurance?.scheme && (
          <p className="mt-3 text-sm text-ink/60">
            {t(
              "La couverture du patient (AMO, mutuelle, n° d’immatriculation) se renseigne dans son dossier, carte « Facturation ».",
            )}
          </p>
        )}
        {current.kind === "certificate" && !i.practitioner?.inpe && (
          <p className="mt-1 text-sm text-ink/60">
            {t("L’INPE du praticien se renseigne dans Réglages → Mon profil.")}
          </p>
        )}
      </div>
      <div className="mt-6 print:mt-0">
        <PrintedInvoice invoice={i} doc={current} />
      </div>
    </>
  );
}

function PaymentForm({
  invoice: i,
  onPaid,
}: {
  invoice: Invoice;
  onPaid: (i: Invoice) => void;
}) {
  const { authFetch } = useAuth();
  const [amount, setAmount] = useState(centsToInput(i.balanceCents));
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [reference, setReference] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const amountCents = parseMad(amount);
    if (!amountCents) return setError(t("Montant invalide."));
    setBusy(true);
    setError(null);
    try {
      const next = await sendPayment((allowDuplicate) =>
        authFetch<Invoice>(`/invoicing/invoices/${i.id}/payments`, {
          method: "POST",
          body: {
            amountCents,
            method,
            reference: reference.trim() || null,
            paidOn,
            allowDuplicate,
          },
        }),
      );
      setReference("");
      setAmount(centsToInput(next.balanceCents));
      onPaid(next);
    } catch (err) {
      setError(errorText(err));
      // The first try did go through: show it.
      if (err instanceof ApiError && err.code === "duplicate_payment")
        await authFetch<Invoice>(`/invoicing/invoices/${i.id}`)
          .then(onPaid)
          .catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("Encaisser")}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label={t("Montant (DH)")}
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <SelectField
            label={t("Mode")}
            value={method}
            onChange={(e) => setMethod(e.target.value as PaymentMethod)}
          >
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map(
              (m) => (
                <option key={m} value={m}>
                  {t(PAYMENT_METHOD_LABELS[m])}
                </option>
              ),
            )}
          </SelectField>
          <TextField
            label={t("Date")}
            type="date"
            required
            value={paidOn}
            max={today()}
            onChange={(e) => setPaidOn(e.target.value)}
          />
          {(method === "cheque" || method === "transfer") && (
            <TextField
              label={
                method === "cheque"
                  ? t("N° de chèque")
                  : t("Référence du virement")
              }
              value={reference}
              maxLength={80}
              onChange={(e) => setReference(e.target.value)}
            />
          )}
        </div>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy}>
          {t("Enregistrer le paiement")}
        </Button>
        <p className="text-[13px] text-ink/55">
          {t(
            "Un reçu numéroté est créé ; il s’imprime depuis l’onglet du reçu, en bas.",
          )}
        </p>
      </form>
    </Card>
  );
}

function PaymentsCard({
  invoice: i,
  manager,
  busy,
  onCancel,
}: {
  invoice: Invoice;
  manager: boolean;
  busy: boolean;
  onCancel: (paymentId: string) => void;
}) {
  return (
    <Card title={t("Paiements")}>
      {i.payments.length === 0 ? (
        <p className="text-sm text-ink/60">{t("Aucun paiement.")}</p>
      ) : (
        <ul className="divide-y divide-sand-200">
          {i.payments.map((p) => (
            <li
              key={p.id}
              className={`flex items-center justify-between gap-3 py-2.5 text-sm ${p.cancelledAt ? "opacity-55" : ""}`}
            >
              <div>
                <p className="font-medium text-ink">
                  {formatMad(p.amountCents)} ·{" "}
                  {t(PAYMENT_METHOD_LABELS[p.method])}
                  {p.cancelledAt && (
                    <span className="ms-2 font-normal text-clay-500">
                      {t("annulé")}
                    </span>
                  )}
                </p>
                <p className="text-ink/55">
                  {p.receiptNumber} · {dayLabel(p.paidOn)}
                  {p.reference && ` · ${p.reference}`}
                </p>
              </div>
              {manager && !p.cancelledAt && i.status === "issued" && (
                <button
                  type="button"
                  disabled={busy}
                  className="shrink-0 font-medium text-clay-500 hover:underline"
                  onClick={() => onCancel(p.id)}
                >
                  {t("Annuler")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-sm text-ink/70">
        {t("Réglé :")} {formatMad(i.paidCents)} {t("sur")}{" "}
        {formatMad(i.totalCents)}
      </p>
    </Card>
  );
}

function CancelCard({
  invoice: i,
  onCancelled,
}: {
  invoice: Invoice;
  onCancelled: (i: Invoice) => void;
}) {
  const { authFetch } = useAuth();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasPayments = i.payments.some((p) => !p.cancelledAt);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCancelled(
        await authFetch<Invoice>(`/invoicing/invoices/${i.id}/cancel`, {
          method: "POST",
          body: { reason },
        }),
      );
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Card title={t("Annuler la facture")}>
      <p className="text-sm text-ink/65">
        {t(
          "Une facture émise n’est jamais supprimée : annulée, elle garde son numéro et figure dans l’export comptable.",
        )}
        {hasPayments && t(" Annulez d’abord ses paiements (remboursement).")}
      </p>
      {open ? (
        <form onSubmit={submit} className="mt-3 space-y-3">
          <TextField
            label={t("Motif")}
            required
            minLength={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          {error && <Alert>{error}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>
              {t("Annuler la facture")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
            >
              {t("Retour")}
            </Button>
          </div>
        </form>
      ) : (
        <Button
          className="mt-3"
          variant="secondary"
          disabled={hasPayments}
          onClick={() => setOpen(true)}
        >
          {t("Annuler…")}
        </Button>
      )}
    </Card>
  );
}
