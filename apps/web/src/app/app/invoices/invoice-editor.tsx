"use client";

import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  PageSpinner,
  SelectField,
  TextField,
} from "@/components/ui";
import type { Member, PatientDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  centsToInput,
  dayLabel,
  formatMad,
  KIND_LABELS,
  parseMad,
  today,
  type Act,
  type Invoice,
  type InvoiceLine,
  type Unbilled,
} from "@/lib/invoicing";
import { RELATIONSHIP_LABELS } from "@/lib/labels";

import { t } from "@/lib/i18n";
type Row = {
  key: string;
  actId: string | null;
  appointmentId: string | null;
  performedOn: string;
  label: string;
  code: string;
  quantity: string;
  price: string;
};

let seq = 0;
const key = () => `l${++seq}`;
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

const fromLine = (l: InvoiceLine): Row => ({
  key: key(),
  actId: l.actId,
  appointmentId: l.appointmentId,
  performedOn: l.performedOn,
  label: l.label,
  code: l.code ?? "",
  quantity: String(l.quantity),
  price: centsToInput(l.unitCents),
});

const fromAct = (
  act: Act | null,
  performedOn: string,
  appointmentId: string | null,
  kind?: Unbilled["kind"],
): Row => ({
  key: key(),
  actId: act?.id ?? null,
  appointmentId,
  performedOn,
  label: act?.label ?? (kind ? KIND_LABELS[kind] : ""),
  code: act?.code ?? "",
  quantity: "1",
  price: act ? centsToInput(act.priceCents) : "",
});

export function InvoiceEditor({
  patientId,
  draft,
  onSaved,
  onCancel,
}: {
  patientId: string;
  draft?: Invoice;
  onSaved: (invoice: Invoice) => void;
  onCancel?: () => void;
}) {
  const { user, org, authFetch } = useAuth();
  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [acts, setActs] = useState<Act[]>([]);
  const [todo, setTodo] = useState<Unbilled[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [rows, setRows] = useState<Row[]>(
    () => draft?.lines.map(fromLine) ?? [],
  );
  const [payer, setPayer] = useState(draft?.payerName ?? "");
  const [otherPayer, setOtherPayer] = useState(false);
  const [practitionerId, setPractitionerId] = useState(
    draft?.practitioner?.id ??
      (org?.role !== "assistant" ? (user?.id ?? "") : ""),
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "issue" | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      authFetch<PatientDetail>(`/patients/${patientId}`),
      authFetch<Act[]>("/invoicing/acts"),
      authFetch<Unbilled[]>(`/invoicing/patients/${patientId}/unbilled`),
      authFetch<Member[]>("/organizations/current/members"),
    ])
      .then(([p, a, t, m]) => {
        if (cancelled) return;
        setPatient(p);
        setActs(a);
        setTodo(t);
        setMembers(m.filter((x) => x.role !== "assistant"));
        if (!draft)
          setRows(
            t.map((u) =>
              fromAct(u.act, u.performedOn, u.appointmentId, u.kind),
            ),
          );
        if (
          draft?.payerName &&
          !p.guardians.some((g) => g.fullName === draft.payerName)
        )
          setOtherPayer(true);
      })
      .catch((err) => !cancelled && setLoadError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [authFetch, patientId, draft]);

  if (loadError) return <Alert>{loadError}</Alert>;
  if (!patient) return <PageSpinner />;

  const update = (k: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === k ? { ...r, ...patch } : r)));
  const amounts = rows.map(
    (r) => (parseMad(r.price) ?? 0) * (Number(r.quantity) || 0),
  );
  const total = amounts.reduce((s, a) => s + a, 0);
  const onInvoice = new Set(rows.map((r) => r.appointmentId).filter(Boolean));
  const leftToAdd = todo.filter((t) => !onInvoice.has(t.appointmentId));

  async function save(e: { preventDefault(): void }, issue: boolean) {
    e.preventDefault();
    setError(null);
    if (!rows.length) return setError(t("Ajoutez au moins une ligne."));
    const lines = [];
    for (const r of rows) {
      const unitCents = parseMad(r.price);
      const quantity = Number(r.quantity);
      if (unitCents === null)
        return setError(
          t("Prix invalide pour « {0} » : écrivez par exemple 300 ou 250,50.", {
            0: r.label || "une ligne",
          }),
        );
      if (!Number.isInteger(quantity) || quantity < 1)
        return setError(t("La quantité doit être un nombre entier."));
      if (r.label.trim().length < 2)
        return setError(t("Chaque ligne a besoin d’un libellé."));
      lines.push({
        actId: r.actId,
        appointmentId: r.appointmentId,
        performedOn: r.performedOn,
        label: r.label.trim(),
        code: r.code.trim() || null,
        quantity,
        unitCents,
      });
    }
    if (
      issue &&
      !window.confirm(
        t(
          "Une fois émise, la facture reçoit son numéro et ne se modifie plus. Émettre ?",
        ),
      )
    )
      return;
    setBusy(issue ? "issue" : "save");
    try {
      const body = {
        payerName: payer.trim() || null,
        practitionerId: practitionerId || null,
        lines,
      };
      let inv = draft
        ? await authFetch<Invoice>(`/invoicing/invoices/${draft.id}`, {
            method: "PATCH",
            body,
          })
        : await authFetch<Invoice>("/invoicing/invoices", {
            method: "POST",
            body: { ...body, patientId },
          });
      if (issue)
        inv = await authFetch<Invoice>(`/invoicing/invoices/${inv.id}/issue`, {
          method: "POST",
        });
      onSaved(inv);
    } catch (err) {
      setError(errorText(err));
      setBusy(null);
    }
  }

  return (
    <form onSubmit={(e) => void save(e, false)} className="space-y-6">
      <Card
        title={t("Patient : {0} {1}", {
          0: patient.firstName,
          1: patient.lastName,
        })}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <SelectField
              label={t("Facturé à")}
              value={otherPayer ? "__other" : payer}
              onChange={(e) => {
                const v = e.target.value;
                setOtherPayer(v === "__other");
                setPayer(v === "__other" ? "" : v);
              }}
            >
              <option value="">{t("Le patient")}</option>
              {patient.guardians.map((g) => (
                <option key={g.id} value={g.fullName}>
                  {g.fullName} (
                  {RELATIONSHIP_LABELS[g.relationship].toLowerCase()})
                </option>
              ))}
              <option value="__other">{t("Autre…")}</option>
            </SelectField>
            {otherPayer && (
              <TextField
                className="mt-2"
                label={t("Nom du payeur")}
                value={payer}
                maxLength={160}
                onChange={(e) => setPayer(e.target.value)}
                required
              />
            )}
          </div>
          <SelectField
            label={t("Praticien")}
            value={practitionerId}
            onChange={(e) => setPractitionerId(e.target.value)}
          >
            <option value="">{t("Celui du rendez-vous")}</option>
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.firstName} {m.lastName}
              </option>
            ))}
          </SelectField>
        </div>
      </Card>

      <Card title={t("Prestations")}>
        {leftToAdd.length > 0 && (
          <div className="mb-4 rounded-xl bg-sand-50 px-4 py-3 text-sm">
            <p className="font-medium text-ink">
              {t("Rendez-vous honorés non facturés")}
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {leftToAdd.map((u) => (
                <li key={u.appointmentId}>
                  <button
                    type="button"
                    className="rounded-full bg-white px-3 py-1 text-[13px] font-medium text-brand-700 ring-1 ring-sand-200 hover:ring-brand-700"
                    onClick={() =>
                      setRows((rs) => [
                        ...rs,
                        fromAct(u.act, u.performedOn, u.appointmentId, u.kind),
                      ])
                    }
                  >
                    + {dayLabel(u.performedOn)} · {t(KIND_LABELS[u.kind])}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {rows.length === 0 ? (
          <p className="text-sm text-ink/60">
            {t("Aucune ligne. Ajoutez un acte ci-dessous.")}
          </p>
        ) : (
          <div className="space-y-3">
            {rows.map((r, idx) => (
              <div
                key={r.key}
                className="grid gap-2 rounded-xl border border-sand-200 p-3 sm:grid-cols-[8.5rem_1fr_6rem_4rem_6.5rem_auto] sm:items-end"
              >
                <TextField
                  label={t("Date")}
                  type="date"
                  required
                  value={r.performedOn}
                  disabled={!!r.appointmentId}
                  onChange={(e) =>
                    update(r.key, { performedOn: e.target.value })
                  }
                />
                <TextField
                  label={t("Libellé")}
                  required
                  value={r.label}
                  maxLength={200}
                  onChange={(e) => update(r.key, { label: e.target.value })}
                />
                <TextField
                  label={t("Code")}
                  value={r.code}
                  maxLength={30}
                  onChange={(e) => update(r.key, { code: e.target.value })}
                />
                <TextField
                  label={t("Qté")}
                  inputMode="numeric"
                  value={r.quantity}
                  onChange={(e) => update(r.key, { quantity: e.target.value })}
                />
                <TextField
                  label={t("Prix (DH)")}
                  inputMode="decimal"
                  required
                  value={r.price}
                  onChange={(e) => update(r.key, { price: e.target.value })}
                />
                <div className="flex h-11 items-center justify-between gap-3 sm:justify-end">
                  <span className="text-sm font-medium text-ink/80 sm:hidden">
                    {formatMad(amounts[idx])}
                  </span>
                  <button
                    type="button"
                    aria-label={t("Retirer la ligne")}
                    className="text-sm font-medium text-clay-500 hover:underline"
                    onClick={() =>
                      setRows((rs) => rs.filter((x) => x.key !== r.key))
                    }
                  >
                    {t("Retirer")}
                  </button>
                </div>
                {r.appointmentId && (
                  <p className="text-[12px] text-ink/50 sm:col-span-6">
                    {t("Rendez-vous du")} {dayLabel(r.performedOn)}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <SelectField
            label={t("Ajouter un acte")}
            className="min-w-64"
            value=""
            onChange={(e) => {
              const act = acts.find((a) => a.id === e.target.value) ?? null;
              setRows((rs) => [...rs, fromAct(act, today(), null)]);
            }}
          >
            <option value="" disabled>
              {t("Choisir…")}
            </option>
            {acts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} — {formatMad(a.priceCents)}
              </option>
            ))}
            <option value="__free">{t("Ligne libre")}</option>
          </SelectField>
          <p className="text-lg font-semibold text-ink">
            {t("Total :")} {formatMad(total)}
          </p>
        </div>
        {acts.length === 0 && (
          <p className="mt-3 text-[13px] text-ink/55">
            {t(
              "Astuce : enregistrez vos tarifs dans Réglages → Facturation pour remplir les lignes en un clic.",
            )}
          </p>
        )}
      </Card>

      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          variant="secondary"
          loading={busy === "save"}
          disabled={busy !== null}
        >
          {t("Enregistrer le brouillon")}
        </Button>
        <Button
          type="button"
          loading={busy === "issue"}
          disabled={busy !== null}
          onClick={(e) => void save(e, true)}
        >
          {t("Enregistrer et émettre")}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {t("Annuler")}
          </Button>
        )}
      </div>
    </form>
  );
}
