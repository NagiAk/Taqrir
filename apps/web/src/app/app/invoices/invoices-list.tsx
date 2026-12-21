"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  PageSpinner,
  SelectField,
  TextField,
} from "@/components/ui";
import { useAuth } from "@/lib/auth";
import {
  formatMad,
  payState,
  STATE_TONES,
  STATUS_LABELS,
  today,
  type InvoiceList,
} from "@/lib/invoicing";
import { formatDate } from "@/lib/labels";
import { PatientBalances } from "./patient-balances";

import { t } from "@/lib/i18n";
const FILTERS = [
  {
    value: "",
    get label() {
      return t("Toutes");
    },
  },
  {
    value: "unpaid",
    get label() {
      return t("À encaisser");
    },
  },
  {
    value: "draft",
    get label() {
      return t("Brouillons");
    },
  },
  {
    value: "issued",
    get label() {
      return t("Émises");
    },
  },
  {
    value: "cancelled",
    get label() {
      return t("Annulées");
    },
  },
];

const firstOfMonth = () => `${today().slice(0, 8)}01`;

export function InvoicesList() {
  const { org, authFetch } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const status = params.get("status") ?? "";
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const view = params.get("view") === "patients" ? "patients" : "invoices";
  const [data, setData] = useState<InvoiceList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const manager = org?.role === "owner" || org?.role === "admin";

  useEffect(() => {
    if (view !== "invoices") return;
    let cancelled = false;
    const q = new URLSearchParams();
    if (status) q.set("status", status);
    if (from) q.set("from", from);
    if (to) q.set("to", to);
    authFetch<InvoiceList>(`/invoicing/invoices?${q}`)
      .then((d) => !cancelled && setData(d))
      .catch(
        (err) =>
          !cancelled &&
          setError(err instanceof Error ? err.message : "Erreur."),
      );
    return () => {
      cancelled = true;
    };
  }, [authFetch, status, from, to, view]);

  const setParam = (k: string, v: string) => {
    const q = new URLSearchParams(params);
    if (v) q.set(k, v);
    else q.delete(k);
    router.replace(`/app/invoices?${q}`);
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-medium tracking-tight text-ink">
            {t("Factures")}
          </h1>
          <p className="mt-2 text-ink/60">
            {t("Factures et reçus des patients, en dirhams.")}
          </p>
        </div>
        <ButtonLink href="/app/invoices/new">
          {t("Nouvelle facture")}
        </ButtonLink>
      </div>

      <div
        className="mt-8 flex gap-1 border-b border-sand-200"
        role="tablist"
        aria-label={t("Affichage")}
      >
        {(
          [
            ["invoices", t("Par facture")],
            ["patients", t("Par patient")],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() =>
              router.replace(
                v === "patients"
                  ? "/app/invoices?view=patients"
                  : "/app/invoices",
              )
            }
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${view === v ? "border-brand-700 text-brand-800" : "border-transparent text-ink/55 hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "patients" ? (
        <PatientBalances />
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div className="flex flex-wrap gap-1 rounded-xl bg-sand-100 p-1">
              {FILTERS.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setParam("status", f.value)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium ${status === f.value ? "bg-white text-ink shadow-sm" : "text-ink/60 hover:text-ink"}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <TextField
                label={t("Du")}
                type="date"
                className="w-40"
                value={from}
                onChange={(e) => setParam("from", e.target.value)}
              />
              <TextField
                label={t("Au")}
                type="date"
                className="w-40"
                value={to}
                onChange={(e) => setParam("to", e.target.value)}
              />
              {(from || to) && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    const q = new URLSearchParams(params);
                    q.delete("from");
                    q.delete("to");
                    router.replace(`/app/invoices?${q}`);
                  }}
                >
                  {t("Toutes les dates")}
                </Button>
              )}
            </div>
          </div>

          {error && (
            <div className="mt-6">
              <Alert>{error}</Alert>
            </div>
          )}
          {!data ? (
            <PageSpinner />
          ) : (
            <>
              <dl className="mt-6 grid gap-3 sm:grid-cols-3">
                {[
                  [t("Facturé (émises)"), data.totals.invoicedCents],
                  [t("Encaissé"), data.totals.paidCents],
                  [t("Reste à encaisser"), data.totals.balanceCents],
                ].map(([label, v]) => (
                  <div
                    key={label}
                    className="rounded-2xl bg-white px-5 py-4 ring-1 ring-sand-200"
                  >
                    <dt className="text-sm text-ink/55">{label}</dt>
                    <dd className="mt-1 text-2xl font-semibold text-ink">
                      {formatMad(v as number)}
                    </dd>
                  </div>
                ))}
              </dl>

              <div className="mt-6 overflow-x-auto rounded-2xl bg-white ring-1 ring-sand-200">
                {data.invoices.length === 0 ? (
                  <p className="px-5 py-8 text-center text-ink/55">
                    {t("Aucune facture.")}
                  </p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-sand-200 text-start text-[12px] uppercase tracking-wide text-ink/50">
                        <th className="px-5 py-3 text-start font-medium">
                          {t("N°")}
                        </th>
                        <th className="px-3 py-3 text-start font-medium">
                          {t("Date")}
                        </th>
                        <th className="px-3 py-3 text-start font-medium">
                          {t("Patient")}
                        </th>
                        <th className="px-3 py-3 text-end font-medium">
                          {t("Montant")}
                        </th>
                        <th className="px-3 py-3 text-end font-medium">
                          {t("Reste")}
                        </th>
                        <th className="px-5 py-3 text-end font-medium">
                          {t("État")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.invoices.map((i) => {
                        const state = payState(i);
                        return (
                          <tr
                            key={i.id}
                            className="border-b border-sand-100 last:border-0 hover:bg-sand-50"
                          >
                            <td className="px-5 py-3 font-medium">
                              <Link
                                href={`/app/invoices/${i.id}`}
                                className="text-brand-800 hover:underline"
                              >
                                {i.number ?? t("Brouillon")}
                              </Link>
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap text-ink/70">
                              {formatDate(i.issuedAt ?? i.createdAt)}
                            </td>
                            <td className="px-3 py-3">
                              {i.patientName ?? "—"}
                              {i.payerName && (
                                <span className="text-ink/50">
                                  {" "}
                                  · {i.payerName}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 text-end whitespace-nowrap">
                              {formatMad(i.totalCents)}
                            </td>
                            <td className="px-3 py-3 text-end whitespace-nowrap">
                              {i.balanceCents ? formatMad(i.balanceCents) : "—"}
                            </td>
                            <td className="px-5 py-3 text-end">
                              <span
                                className={`rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${STATE_TONES[state]}`}
                              >
                                {t(STATUS_LABELS[state])}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
              {data.invoices.length === 500 && (
                <p className="mt-2 text-sm text-ink/55">
                  {t("Les 500 plus récentes : précisez les dates.")}
                </p>
              )}
            </>
          )}
        </>
      )}

      {manager && <ExportCard />}
    </>
  );
}

function ExportCard() {
  const { authFetch } = useAuth();
  const [from, setFrom] = useState(firstOfMonth);
  const [to, setTo] = useState(today);
  const [kind, setKind] = useState<"invoices" | "payments">("invoices");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch<Response>(
        `/invoicing/export?${new URLSearchParams({ from, to, kind })}`,
        {
          responseType: "response",
        },
      );
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${kind === "payments" ? "encaissements" : "factures"}-${from}-${to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("Export pour le comptable")} className="mt-8 max-w-3xl">
      <div className="flex flex-wrap items-end gap-3">
        <SelectField
          label={t("Fichier")}
          className="w-52"
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          <option value="invoices">{t("Factures émises")}</option>
          <option value="payments">{t("Encaissements (reçus)")}</option>
        </SelectField>
        <TextField
          label={t("Du")}
          type="date"
          className="w-40"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          label={t("Au")}
          type="date"
          className="w-40"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        <Button
          variant="secondary"
          loading={busy}
          onClick={() => void download()}
        >
          {t("Télécharger (CSV)")}
        </Button>
      </div>
      <p className="mt-3 text-[13px] text-ink/55">
        {t(
          "Séparateur « ; », s’ouvre directement dans Excel. Les factures annulées y figurent avec leur motif.",
        )}
      </p>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
    </Card>
  );
}
