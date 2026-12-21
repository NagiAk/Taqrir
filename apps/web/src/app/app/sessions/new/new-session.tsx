"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  ChoiceCards,
  PageSpinner,
  SelectField,
  TextField,
} from "@/components/ui";
import {
  ApiError,
  type Lang,
  type PatientSummary,
  type SessionDetail,
  type SessionKind,
  type TemplateSummary,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ageLabel, LANG_LABELS, SESSION_KIND_LABELS } from "@/lib/labels";
import { PROFESSION_LABELS } from "../../templates/templates-list";

import { t, backArrow } from "@/lib/i18n";
const LANG_ORDER: Lang[] = ["ary", "fr", "ar", "zgh", "en"];

function localNow(): string {
  const d = new Date();
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function NewSession() {
  const { user, org, authFetch } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [patients, setPatients] = useState<PatientSummary[] | null>(null);
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [patientId, setPatientId] = useState(params.get("patientId") ?? "");
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [kind, setKind] = useState<SessionKind>("initial_assessment");
  const [languages, setLanguages] = useState<Lang[] | null>(null);
  const [occurredAt, setOccurredAt] = useState(localNow);
  const [reportLanguage, setReportLanguage] = useState<Lang | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      authFetch<PatientSummary[]>("/patients"),
      authFetch<TemplateSummary[]>("/templates"),
    ])
      .then(([p, t]) => {
        setPatients(p);
        setTemplates(
          [...t].sort(
            (a, b) =>
              Number(b.profession === user.profession) -
              Number(a.profession === user.profession),
          ),
        );
      })
      .catch(() =>
        setLoadError(t("Impossible de charger les patients et les modèles.")),
      );
  }, [user, authFetch]);

  if (loadError) return <Alert>{loadError}</Alert>;
  if (!user || !patients || !templates) return <PageSpinner />;

  const patient = patients.find((p) => p.id === patientId) ?? null;
  const chosenTemplate = templateId ?? templates[0]?.id ?? null;
  const spoken = languages ?? [
    ...new Set<Lang>([patient?.preferredLanguage ?? "ary", "fr"]),
  ];
  const reportLang: Lang = reportLanguage ?? org?.defaultReportLanguage ?? "fr";
  const missingConsent = patient !== null && !patient.consents.data_processing;

  function toggleLanguage(lang: Lang) {
    setLanguages(
      spoken.includes(lang)
        ? spoken.filter((l) => l !== lang)
        : [...spoken, lang],
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!patient || !chosenTemplate)
      return setError(t("Choisissez un patient et un modèle."));
    if (spoken.length === 0)
      return setError(
        t("Indiquez au moins une langue parlée pendant la séance."),
      );
    setSubmitting(true);
    setError(null);
    try {
      const session = await authFetch<SessionDetail>("/sessions", {
        method: "POST",
        body: {
          patientId: patient.id,
          templateId: chosenTemplate,
          kind,
          spokenLanguages: LANG_ORDER.filter((l) => spoken.includes(l)),
          occurredAt: new Date(occurredAt).toISOString(),
          reportLanguage: reportLang,
        },
      });
      router.push(`/app/sessions/${session.id}`);
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : t("Une erreur est survenue."),
      );
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href={patient ? `/app/patients/${patient.id}` : "/app/sessions"}
        className="text-sm font-medium text-ink/55 hover:text-ink"
      >
        {backArrow()}{" "}
        {patient ? `${patient.firstName} ${patient.lastName}` : t("Séances")}
      </Link>
      <h1 className="mt-4 font-display text-4xl font-medium tracking-tight text-ink">
        {t("Nouvelle séance")}
      </h1>

      <form onSubmit={submit} className="mt-8 space-y-6">
        <Card title={t("Patient")}>
          {patients.length === 0 ? (
            <p className="text-sm text-ink/60">
              {t("Aucun dossier actif.")}{" "}
              <Link
                href="/app/patients/new"
                className="font-medium text-brand-700 hover:underline"
              >
                {t("Créer un dossier patient")}
              </Link>
            </p>
          ) : (
            <SelectField
              label={t("Dossier")}
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
            >
              <option value="" disabled>
                {t("Choisir un patient…")}
              </option>
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.lastName} {p.firstName}
                  {p.age !== null ? ` · ${ageLabel(p.age)}` : ""}
                </option>
              ))}
            </SelectField>
          )}
          {missingConsent && (
            <div className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {t(
                "Le consentement au traitement des données n’a pas été recueilli pour ce patient.",
              )}{" "}
              <Link
                href={`/app/patients/${patient.id}`}
                className="font-medium underline"
              >
                {t("Le recueillir dans son dossier")}
              </Link>
            </div>
          )}
        </Card>

        <Card title={t("Séance")}>
          <div className="space-y-6">
            <ChoiceCards
              label={t("Type")}
              name="kind"
              value={kind}
              onChange={setKind}
              options={(Object.keys(SESSION_KIND_LABELS) as SessionKind[]).map(
                (k) => ({
                  value: k,
                  title: SESSION_KIND_LABELS[k],
                }),
              )}
            />
            <TextField
              label={t("Date et heure")}
              type="datetime-local"
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
              className="max-w-xs"
              hint={t(
                "Une séance dans le futur est enregistrée comme planifiée.",
              )}
            />
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-ink">
                {t("Langues parlées pendant la séance")}
              </legend>
              <div className="flex flex-wrap gap-2">
                {LANG_ORDER.map((l) => {
                  const on = spoken.includes(l);
                  return (
                    <button
                      key={l}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleLanguage(l)}
                      className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
                        on
                          ? "bg-brand-700 text-white"
                          : "bg-white text-ink/65 ring-1 ring-sand-200 hover:bg-sand-100"
                      }`}
                    >
                      {t(LANG_LABELS[l])}
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[13px] text-ink/55">
                {t("Servira à la transcription audio et au compte rendu.")}
              </p>
            </fieldset>
            <SelectField
              label={t("Langue du compte rendu")}
              value={reportLang}
              onChange={(e) => setReportLanguage(e.target.value as Lang)}
              className="max-w-xs"
            >
              {(["fr", "ar", "en"] as Lang[]).map((l) => (
                <option key={l} value={l}>
                  {t(LANG_LABELS[l])}
                </option>
              ))}
            </SelectField>
          </div>
        </Card>

        <Card title={t("Modèle de bilan")}>
          <div
            className="grid gap-2.5 sm:grid-cols-2"
            role="radiogroup"
            aria-label={t("Modèle de bilan")}
          >
            {templates.map((tpl) => {
              const checked = chosenTemplate === tpl.id;
              return (
                <label
                  key={tpl.id}
                  className={`cursor-pointer rounded-xl border p-4 transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand-500/20 ${
                    checked
                      ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500"
                      : "border-sand-200 hover:border-brand-200"
                  }`}
                >
                  <input
                    type="radio"
                    name="template"
                    className="sr-only"
                    checked={checked}
                    onChange={() => setTemplateId(tpl.id)}
                  />
                  <span className="block font-medium text-ink">
                    {tpl.title}
                  </span>
                  <span className="mt-1 block text-[13px] text-ink/55">
                    {t(PROFESSION_LABELS[tpl.profession])} · {tpl.fieldCount}{" "}
                    {t("champs ·")}{" "}
                    {tpl.builtin ? t("Taqrir") : t("Mon cabinet")}
                  </span>
                </label>
              );
            })}
          </div>
        </Card>

        {error && <Alert>{error}</Alert>}
        <div className="flex gap-3">
          <Button
            type="submit"
            loading={submitting}
            disabled={!patient || missingConsent}
          >
            {t("Commencer la séance")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => router.back()}
          >
            {t("Annuler")}
          </Button>
        </div>
      </form>
    </div>
  );
}
