"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Card, SelectField, TextField } from "@/components/ui";
import type { PatientDetail } from "@/lib/api";
import type { useAuth } from "@/lib/auth";
import {
  formatMad,
  payState,
  SCHEME_LABELS,
  STATE_TONES,
  STATUS_LABELS,
  type Insurance,
  type InsuranceScheme,
  type InvoiceList,
  type Unbilled,
} from "@/lib/invoicing";
import { formatDate } from "@/lib/labels";

import { t } from "@/lib/i18n";
type Fetch = ReturnType<typeof useAuth>["authFetch"];
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function BillingCard({
  patient,
  authFetch,
}: {
  patient: PatientDetail;
  authFetch: Fetch;
}) {
  const [cover, setCover] = useState<Insurance | null>(null);
  const [todo, setTodo] = useState<Unbilled[] | null>(null);
  const [list, setList] = useState<InvoiceList | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      authFetch<Insurance>(`/invoicing/patients/${patient.id}/insurance`),
      authFetch<Unbilled[]>(`/invoicing/patients/${patient.id}/unbilled`),
      authFetch<InvoiceList>(`/invoicing/invoices?patientId=${patient.id}`),
    ])
      .then(([c, t, l]) => {
        if (cancelled) return;
        setCover(c);
        setTodo(t);
        setList(l);
      })
      .catch((err) => !cancelled && setError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [authFetch, patient.id]);

  return (
    <Card
      title={t("Facturation")}
      action={
        <Link
          href={`/app/invoices/new?patientId=${patient.id}`}
          className="text-sm font-medium text-brand-700 hover:underline"
        >
          {t("Nouvelle facture")}
        </Link>
      }
    >
      {error && <Alert>{error}</Alert>}
      {cover && (
        <div className="rounded-xl bg-sand-50 px-4 py-3 text-sm">
          {editing ? (
            <InsuranceForm
              patient={patient}
              cover={cover}
              authFetch={authFetch}
              onDone={(c) => {
                if (c) setCover(c);
                setEditing(false);
              }}
            />
          ) : (
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium text-ink">
                  {cover.scheme
                    ? SCHEME_LABELS[cover.scheme]
                    : t("Couverture non renseignée")}
                  {cover.insurerName && ` — ${cover.insurerName}`}
                </p>
                {(cover.number || cover.insuredName) && (
                  <p className="mt-0.5 text-ink/60">
                    {cover.insuredName
                      ? t("Assuré(e) : {0}", { 0: cover.insuredName })
                      : t("Assuré(e) : le patient")}
                    {cover.number && ` · N° ${cover.number}`}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="shrink-0 font-medium text-brand-700 hover:underline"
                onClick={() => setEditing(true)}
              >
                {t("Modifier")}
              </button>
            </div>
          )}
        </div>
      )}

      {todo && todo.length > 0 && (
        <p className="mt-4 text-sm text-ink/70">
          {todo.length === 1
            ? t("1 rendez-vous honoré n’est pas facturé.")
            : t("{0} rendez-vous honorés ne sont pas facturés.", {
                0: todo.length,
              })}{" "}
          <Link
            href={`/app/invoices/new?patientId=${patient.id}`}
            className="font-medium text-brand-700 hover:underline"
          >
            {t("Facturer")}
          </Link>
        </p>
      )}

      {list && (
        <>
          {list.invoices.length === 0 ? (
            <p className="mt-4 text-sm text-ink/55">{t("Aucune facture.")}</p>
          ) : (
            <>
              {list.totals.invoicedCents > 0 && (
                <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-sand-50 p-3 text-center">
                  {(
                    [
                      [t("Facturé"), list.totals.invoicedCents, "text-ink"],
                      [t("Payé"), list.totals.paidCents, "text-brand-800"],
                      [
                        t("Reste"),
                        list.totals.balanceCents,
                        list.totals.balanceCents > 0
                          ? "text-amber-800"
                          : "text-ink/45",
                      ],
                    ] as const
                  ).map(([label, cents, tone]) => (
                    <div key={label}>
                      <dt className="text-xs text-ink/55">{label}</dt>
                      <dd
                        className={`mt-0.5 text-[15px] font-semibold whitespace-nowrap ${tone}`}
                      >
                        {formatMad(cents)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              <ul className="mt-3 divide-y divide-sand-200">
                {list.invoices.slice(0, 6).map((i) => {
                  const state = payState(i);
                  return (
                    <li
                      key={i.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm"
                    >
                      <Link
                        href={`/app/invoices/${i.id}`}
                        className="min-w-0 hover:underline"
                      >
                        <span className="font-medium text-ink">
                          {i.number ?? t("Brouillon")}
                        </span>
                        <span className="text-ink/55">
                          {" "}
                          · {formatDate(i.issuedAt ?? i.createdAt)}
                        </span>
                      </Link>
                      <span className="flex shrink-0 items-center gap-2">
                        <span className="text-ink/80">
                          {formatMad(i.totalCents)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATE_TONES[state]}`}
                        >
                          {t(STATUS_LABELS[state])}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
              {list.invoices.length > 6 && (
                <p className="mt-2 text-sm text-ink/55">
                  {t("+ {0} facture(s) plus ancienne(s)", {
                    0: list.invoices.length - 6,
                  })}{" "}
                  ·{" "}
                  <Link
                    href="/app/invoices?view=patients"
                    className="font-medium text-brand-700 hover:underline"
                  >
                    {t("Tous les comptes patients")}
                  </Link>
                </p>
              )}
            </>
          )}
        </>
      )}
    </Card>
  );
}

function InsuranceForm({
  patient,
  cover,
  authFetch,
  onDone,
}: {
  patient: PatientDetail;
  cover: Insurance;
  authFetch: Fetch;
  onDone: (c: Insurance | null) => void;
}) {
  const [form, setForm] = useState({
    scheme: cover.scheme ?? "",
    insurerName: cover.insurerName ?? "",
    number: cover.number ?? "",
    insuredName: cover.insuredName ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(
        await authFetch<Insurance>(
          `/invoicing/patients/${patient.id}/insurance`,
          {
            method: "PATCH",
            body: {
              scheme: form.scheme || null,
              insurerName: form.insurerName.trim() || null,
              number: form.number.trim() || null,
              insuredName: form.insuredName.trim() || null,
            },
          },
        ),
      );
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <SelectField
        label={t("Couverture")}
        value={form.scheme}
        onChange={set("scheme")}
      >
        <option value="">{t("Non renseignée")}</option>
        {(Object.keys(SCHEME_LABELS) as InsuranceScheme[]).map((s) => (
          <option key={s} value={s}>
            {t(SCHEME_LABELS[s])}
          </option>
        ))}
      </SelectField>
      {form.scheme && form.scheme !== "none" && (
        <>
          {(form.scheme === "mutual" || form.scheme === "private") && (
            <TextField
              label={t("Organisme")}
              value={form.insurerName}
              onChange={set("insurerName")}
              maxLength={120}
            />
          )}
          <TextField
            label={t("N° d’immatriculation / d’adhérent")}
            value={form.number}
            onChange={set("number")}
            maxLength={40}
          />
          <SelectField
            label={t("Assuré(e)")}
            value={form.insuredName}
            onChange={set("insuredName")}
          >
            <option value="">{t("Le patient")}</option>
            {patient.guardians.map((g) => (
              <option key={g.id} value={g.fullName}>
                {g.fullName}
              </option>
            ))}
            {form.insuredName &&
              !patient.guardians.some(
                (g) => g.fullName === form.insuredName,
              ) && <option value={form.insuredName}>{form.insuredName}</option>}
          </SelectField>
        </>
      )}
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>
          {t("Enregistrer")}
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDone(null)}>
          {t("Annuler")}
        </Button>
      </div>
    </form>
  );
}
