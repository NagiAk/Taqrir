"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  PageSpinner,
  SelectField,
  TextAreaField,
  TextField,
} from "@/components/ui";
import { ApiError, type Organization } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  centsToInput,
  formatMad,
  KIND_LABELS,
  parseMad,
  type Act,
  type AppointmentKind,
} from "@/lib/invoicing";

import { t } from "@/lib/i18n";
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");
const blank = (v: string) => (v.trim() === "" ? null : v.trim());

export function BillingSettings() {
  const { org } = useAuth();
  if (!org) return <PageSpinner />;
  const manager = org.role === "owner" || org.role === "admin";
  return (
    <>
      <Link
        href="/app/settings"
        className="text-sm font-medium text-ink/55 hover:text-ink"
      >
        {t("← Réglages")}
      </Link>
      <h1 className="mt-4 font-display text-4xl font-medium tracking-tight text-ink">
        {t("Facturation")}
      </h1>
      <p className="mt-2 max-w-2xl text-ink/60">
        {t(
          "Ce que vos factures et reçus impriment sur le cabinet, et vos tarifs. Faites valider ces mentions par votre comptable.",
        )}
      </p>
      {!manager ? (
        <div className="mt-8">
          <Alert>{t("Réservé aux responsables du cabinet.")}</Alert>
        </div>
      ) : (
        <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
          <IdentifiersCard org={org} />
          <ActsCard />
        </div>
      )}
    </>
  );
}

function IdentifiersCard({ org }: { org: Organization }) {
  const { authFetch, reloadUser } = useAuth();
  const [form, setForm] = useState({
    ice: org.ice ?? "",
    taxId: org.taxId ?? "",
    professionalTaxId: org.professionalTaxId ?? "",
    invoiceNote: org.invoiceNote ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    setSaved(false);
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setSaved(false);
    setError(null);
    setFieldErrors({});
    try {
      await authFetch("/organizations/current", {
        method: "PATCH",
        body: {
          ice: blank(form.ice.replace(/\s/g, "")),
          taxId: blank(form.taxId),
          professionalTaxId: blank(form.professionalTaxId),
          invoiceNote: blank(form.invoiceNote),
        },
      });
      await reloadUser();
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiError && err.issues?.length)
        setFieldErrors(
          Object.fromEntries(err.issues.map((i) => [i.path, i.message])),
        );
      else setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("Mentions des factures")}>
      <form onSubmit={submit} className="space-y-4">
        <TextField
          label={t("ICE")}
          value={form.ice}
          onChange={set("ice")}
          error={fieldErrors.ice}
          inputMode="numeric"
          placeholder={t("15 chiffres")}
          hint={t(
            "Identifiant Commun de l’Entreprise, obligatoire sur les factures.",
          )}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t("Identifiant fiscal (IF)")}
            value={form.taxId}
            onChange={set("taxId")}
            error={fieldErrors.taxId}
          />
          <TextField
            label={t("Taxe professionnelle (TP)")}
            value={form.professionalTaxId}
            onChange={set("professionalTaxId")}
            error={fieldErrors.professionalTaxId}
          />
        </div>
        <TextAreaField
          label={t("Mention en bas de facture")}
          value={form.invoiceNote}
          onChange={set("invoiceNote")}
          error={fieldErrors.invoiceNote}
          maxLength={600}
          placeholder={t(
            "Ex. : TVA non applicable — à vérifier avec votre comptable. RIB : …",
          )}
          hint={t(
            "Régime de TVA, coordonnées bancaires, conditions de paiement.",
          )}
        />
        {error && <Alert>{error}</Alert>}
        <div className="flex items-center gap-3">
          <Button type="submit" loading={busy}>
            {t("Enregistrer")}
          </Button>
          {saved && (
            <span className="text-sm text-brand-700" aria-live="polite">
              {t("Enregistré")}
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}

type ActForm = {
  label: string;
  code: string;
  price: string;
  appointmentKind: AppointmentKind | "";
};
const emptyAct: ActForm = {
  label: "",
  code: "",
  price: "",
  appointmentKind: "",
};

function ActsCard() {
  const { authFetch } = useAuth();
  const [acts, setActs] = useState<Act[] | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<ActForm>(emptyAct);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      authFetch<Act[]>("/invoicing/acts?all=true")
        .then(setActs)
        .catch((err) => setError(errorText(err))),
    [authFetch],
  );
  useEffect(() => {
    void load();
  }, [load]);

  function open(act: Act | null) {
    setError(null);
    setEditing(act?.id ?? "new");
    setForm(
      act
        ? {
            label: act.label,
            code: act.code ?? "",
            price: centsToInput(act.priceCents),
            appointmentKind: act.appointmentKind ?? "",
          }
        : emptyAct,
    );
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const priceCents = parseMad(form.price);
    if (priceCents === null)
      return setError(
        t("Tarif invalide : écrivez un montant, par exemple 300 ou 250,50."),
      );
    setBusy(true);
    setError(null);
    try {
      const body = {
        label: form.label.trim(),
        code: blank(form.code),
        priceCents,
        appointmentKind: form.appointmentKind || null,
      };
      if (editing === "new")
        await authFetch("/invoicing/acts", { method: "POST", body });
      else
        await authFetch(`/invoicing/acts/${editing}`, {
          method: "PATCH",
          body,
        });
      setEditing(null);
      await load();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchived(act: Act) {
    setError(null);
    try {
      await authFetch(`/invoicing/acts/${act.id}`, {
        method: "PATCH",
        body: { archived: !act.archived },
      });
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Card
      title={t("Tarifs")}
      action={
        editing === null && (
          <button
            type="button"
            className="text-sm font-medium text-brand-700 hover:underline"
            onClick={() => open(null)}
          >
            {t("Ajouter")}
          </button>
        )
      }
    >
      {!acts ? (
        <PageSpinner />
      ) : (
        <>
          {editing !== null && (
            <form
              onSubmit={save}
              className="mb-5 space-y-4 rounded-xl bg-sand-50 p-4"
            >
              <TextField
                label={t("Libellé")}
                required
                minLength={2}
                maxLength={160}
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder={t("Séance de rééducation orthophonique")}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField
                  label={t("Tarif (DH)")}
                  required
                  inputMode="decimal"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  placeholder="300"
                />
                <TextField
                  label={t("Code (facultatif)")}
                  maxLength={30}
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  hint={t(
                    "Lettre clé et coefficient de la nomenclature, si vous les utilisez.",
                  )}
                />
              </div>
              <SelectField
                label={t("Proposé pour les rendez-vous")}
                value={form.appointmentKind}
                onChange={(e) =>
                  setForm({
                    ...form,
                    appointmentKind: e.target
                      .value as ActForm["appointmentKind"],
                  })
                }
              >
                <option value="">—</option>
                {(Object.keys(KIND_LABELS) as AppointmentKind[]).map((k) => (
                  <option key={k} value={k}>
                    {t(KIND_LABELS[k])}
                  </option>
                ))}
              </SelectField>
              {error && <Alert>{error}</Alert>}
              <div className="flex gap-2">
                <Button type="submit" loading={busy}>
                  {t("Enregistrer")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEditing(null)}
                >
                  {t("Annuler")}
                </Button>
              </div>
            </form>
          )}
          {editing === null && error && (
            <div className="mb-4">
              <Alert>{error}</Alert>
            </div>
          )}
          {acts.length === 0 ? (
            <p className="text-sm text-ink/60">
              {t(
                "Aucun tarif. Ajoutez vos actes (bilan, séance…) pour remplir les factures en un clic.",
              )}
            </p>
          ) : (
            <ul className="divide-y divide-sand-200">
              {acts.map((a) => (
                <li
                  key={a.id}
                  className={`flex items-center justify-between gap-3 py-3 ${a.archived ? "opacity-55" : ""}`}
                >
                  <div className="min-w-0">
                    <p className="font-medium text-ink">
                      {a.label}
                      {a.archived && (
                        <span className="ms-2 text-xs font-normal text-ink/55">
                          {t("(retiré)")}
                        </span>
                      )}
                    </p>
                    <p className="text-sm text-ink/60">
                      {formatMad(a.priceCents)}
                      {a.code && ` · ${a.code}`}
                      {a.appointmentKind &&
                        t(" · proposé pour : {0}", {
                          0: KIND_LABELS[a.appointmentKind].toLowerCase(),
                        })}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-3 text-sm font-medium">
                    {!a.archived && (
                      <button
                        type="button"
                        className="text-brand-700 hover:underline"
                        onClick={() => open(a)}
                      >
                        {t("Modifier")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="text-ink/55 hover:text-ink"
                      onClick={() => void toggleArchived(a)}
                    >
                      {a.archived ? t("Remettre") : t("Retirer")}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
