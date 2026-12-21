"use client";

import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  SelectField,
  TextAreaField,
  TextField,
} from "@/components/ui";
import {
  ApiError,
  type Lang,
  type PatientInput,
  type Relationship,
  type Sex,
} from "@/lib/api";
import { LANG_LABELS, RELATIONSHIP_LABELS, SEX_LABELS } from "@/lib/labels";

import { t } from "@/lib/i18n";
export type GuardianDraft = {
  relationship: Relationship;
  fullName: string;
  phone: string;
};

type Props = {
  initial?: Partial<PatientInput>;
  withGuardian?: boolean;
  submitLabel: string;
  onSubmit: (
    input: PatientInput,
    guardian: GuardianDraft | null,
  ) => Promise<void>;
  onCancel?: () => void;
};

const today = () => new Date().toISOString().slice(0, 10);

function ageOf(birthDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return null;
  const [y, m, d] = birthDate.split("-").map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d))
    age -= 1;
  return age;
}

export function PatientForm({
  initial = {},
  withGuardian = false,
  submitLabel,
  onSubmit,
  onCancel,
}: Props) {
  const [f, setF] = useState({
    firstName: initial.firstName ?? "",
    lastName: initial.lastName ?? "",
    birthDate: initial.birthDate ?? "",
    sex: (initial.sex ?? "") as Sex | "",
    phone: initial.phone ?? "",
    email: initial.email ?? "",
    notes: initial.notes ?? "",
    preferredLanguage: (initial.preferredLanguage ?? "") as Lang | "",
  });
  const [guardian, setGuardian] = useState<GuardianDraft>({
    relationship: "mother",
    fullName: "",
    phone: "",
  });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof typeof f>(key: K, value: (typeof f)[K]) => {
    setF((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const age = ageOf(f.birthDate);
  const isMinor = age !== null && age < 18;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (!f.firstName.trim()) found.firstName = t("Indiquez le prénom.");
    if (!f.lastName.trim()) found.lastName = t("Indiquez le nom.");
    if (f.birthDate && (f.birthDate > today() || f.birthDate < "1900-01-01"))
      found.birthDate = t("Date invalide.");
    if (
      withGuardian &&
      guardian.fullName.trim() &&
      guardian.fullName.trim().length < 2
    )
      found.guardianName = t("Nom trop court.");
    setErrors(found);
    if (Object.keys(found).length) return;

    setSaving(true);
    setFormError(null);
    try {
      await onSubmit(
        {
          firstName: f.firstName.trim(),
          lastName: f.lastName.trim(),
          birthDate: f.birthDate || null,
          sex: f.sex || null,
          phone: f.phone.trim() || null,
          email: f.email.trim() || null,
          notes: f.notes.trim() || null,
          preferredLanguage: f.preferredLanguage || null,
        },
        withGuardian && guardian.fullName.trim()
          ? {
              ...guardian,
              fullName: guardian.fullName.trim(),
              phone: guardian.phone.trim(),
            }
          : null,
      );
    } catch (err) {
      setSaving(false);
      if (err instanceof ApiError && err.issues.length) {
        const mapped: Record<string, string> = {};
        for (const i of err.issues) {
          const key = i.path.startsWith("guardians") ? "guardianName" : i.path;
          mapped[key] ??= i.message;
        }
        setErrors(mapped);
      } else {
        setFormError(
          err instanceof Error ? err.message : t("Une erreur est survenue."),
        );
      }
    }
  }

  return (
    <form onSubmit={submit} className="space-y-8" noValidate>
      {formError && <Alert>{formError}</Alert>}

      <fieldset className="space-y-5">
        <legend className="mb-4 text-sm font-semibold uppercase tracking-wider text-ink/45">
          {t("Identité")}
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t("Prénom")}
            value={f.firstName}
            onChange={(e) => set("firstName", e.target.value)}
            error={errors.firstName}
            autoComplete="off"
          />
          <TextField
            label={t("Nom")}
            value={f.lastName}
            onChange={(e) => set("lastName", e.target.value)}
            error={errors.lastName}
            autoComplete="off"
          />
          <TextField
            label={t("Date de naissance")}
            type="date"
            max={today()}
            value={f.birthDate}
            onChange={(e) => set("birthDate", e.target.value)}
            error={errors.birthDate}
            hint={
              age !== null
                ? t("{0} an{1}{2}", {
                    0: age,
                    1: age > 1 ? "s" : "",
                    2: isMinor ? " · mineur" : "",
                  })
                : t("Facultatif")
            }
          />
          <SelectField
            label={t("Sexe")}
            value={f.sex}
            onChange={(e) => set("sex", e.target.value as Sex | "")}
            hint={t("Sert à accorder le compte rendu.")}
          >
            <option value="">{t("Non précisé")}</option>
            {(Object.keys(SEX_LABELS) as Sex[]).map((s) => (
              <option key={s} value={s}>
                {t(SEX_LABELS[s])}
              </option>
            ))}
          </SelectField>
          <SelectField
            label={t("Langue principale")}
            value={f.preferredLanguage}
            onChange={(e) =>
              set("preferredLanguage", e.target.value as Lang | "")
            }
          >
            <option value="">{t("Non précisée")}</option>
            {(Object.keys(LANG_LABELS) as Lang[]).map((l) => (
              <option key={l} value={l}>
                {t(LANG_LABELS[l])}
              </option>
            ))}
          </SelectField>
        </div>
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="mb-4 text-sm font-semibold uppercase tracking-wider text-ink/45">
          {t("Coordonnées")}
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t("Téléphone")}
            type="tel"
            placeholder="06 12 34 56 78"
            value={f.phone}
            onChange={(e) => set("phone", e.target.value)}
            error={errors.phone}
          />
          <TextField
            label={t("E-mail")}
            type="email"
            value={f.email}
            onChange={(e) => set("email", e.target.value)}
            error={errors.email}
          />
        </div>
      </fieldset>

      {withGuardian && (
        <fieldset className="space-y-5">
          <legend className="mb-1 text-sm font-semibold uppercase tracking-wider text-ink/45">
            {t("Parent ou tuteur")}
          </legend>
          <p className="text-sm text-ink/55">
            {isMinor
              ? t(
                  "Patient mineur : les consentements devront être donnés par un parent ou tuteur.",
                )
              : t(
                  "Facultatif. Vous pourrez en ajouter d’autres depuis la fiche.",
                )}
          </p>
          <div className="grid gap-4 sm:grid-cols-[180px_1fr_1fr]">
            <SelectField
              label={t("Lien")}
              value={guardian.relationship}
              onChange={(e) =>
                setGuardian((g) => ({
                  ...g,
                  relationship: e.target.value as Relationship,
                }))
              }
            >
              {(Object.keys(RELATIONSHIP_LABELS) as Relationship[]).map((r) => (
                <option key={r} value={r}>
                  {t(RELATIONSHIP_LABELS[r])}
                </option>
              ))}
            </SelectField>
            <TextField
              label={t("Nom complet")}
              value={guardian.fullName}
              onChange={(e) =>
                setGuardian((g) => ({ ...g, fullName: e.target.value }))
              }
              error={errors.guardianName}
            />
            <TextField
              label={t("Téléphone")}
              type="tel"
              value={guardian.phone}
              onChange={(e) =>
                setGuardian((g) => ({ ...g, phone: e.target.value }))
              }
            />
          </div>
        </fieldset>
      )}

      <TextAreaField
        label={t("Notes")}
        value={f.notes}
        onChange={(e) => set("notes", e.target.value)}
        hint={t(
          "Informations administratives ou de contexte. Chiffrées comme le reste du dossier.",
        )}
      />

      <div className="flex gap-3">
        <Button type="submit" loading={saving}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="secondary"
            onClick={onCancel}
            disabled={saving}
          >
            {t("Annuler")}
          </Button>
        )}
      </div>
    </form>
  );
}
