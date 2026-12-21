"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  PageSpinner,
  SelectField,
  TextField,
} from "@/components/ui";
import {
  ApiError,
  type Lang,
  type OrgKind,
  type Organization,
  type User,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { LANG_LABELS } from "@/lib/labels";
import { PhoneVerify } from "@/components/phone-verify";
import { formatPhone } from "@/lib/phone";
import { CategoriesCard } from "./categories-card";
import { SubscriptionCard } from "./subscription-card";
import { PasswordCard } from "./password-card";
import { SecurityCard } from "./security-card";
import { TeamCard } from "./team-card";

import { t } from "@/lib/i18n";
const KIND_LABELS: Record<OrgKind, string> = {
  get solo_practice() {
    return t("Cabinet individuel");
  },
  get clinic() {
    return t("Cabinet de groupe");
  },
  get center() {
    return t("Centre");
  },
  get association() {
    return t("Association");
  },
};
const REPORT_LANGS: Lang[] = ["fr", "ar", "en"];

const blank = (v: string) => (v.trim() === "" ? null : v.trim());

function useSave() {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setSaved(false);
    setError(null);
    setFieldErrors({});
    try {
      await action();
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiError && err.issues?.length) {
        setFieldErrors(
          Object.fromEntries(err.issues.map((i) => [i.path, i.message])),
        );
      } else {
        setError(
          err instanceof Error ? err.message : t("Une erreur est survenue."),
        );
      }
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    saved,
    error,
    fieldErrors,
    run,
    clearSaved: () => setSaved(false),
  };
}

export function Settings() {
  const { user, org: currentOrg } = useAuth();
  if (!user) return <PageSpinner />;
  const org = currentOrg;
  return (
    <>
      <h1 className="font-display text-4xl font-medium tracking-tight text-ink">
        {t("Réglages")}
      </h1>
      <p className="mt-2 text-ink/60">
        {t(
          "Le cabinet et votre profil apparaissent en en-tête et en signature des comptes rendus.",
        )}
      </p>
      <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
        {org && <ClinicCard org={org} />}
        <ProfileCard user={user} />
        <SubscriptionCard user={user} />
        <PasswordCard />
        <SecurityCard />
        {org && <TeamCard org={org} />}
        {org && <CategoriesCard />}
        {org && (org.role === "owner" || org.role === "admin") && (
          <Card title={t("Facturation")}>
            <p className="text-sm leading-relaxed text-ink/65">
              {t(
                "ICE, identifiant fiscal, mentions des factures et liste des tarifs.",
              )}
            </p>
            <Link
              href="/app/settings/billing"
              className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline"
            >
              {t("Ouvrir →")}
            </Link>
          </Card>
        )}
        {org && (org.role === "owner" || org.role === "admin") && (
          <Card title={t("Protection des données")}>
            <p className="text-sm leading-relaxed text-ink/65">
              {t(
                "Durée de conservation, dossiers à revoir et brouillon de déclaration CNDP (loi 09-08).",
              )}
            </p>
            <Link
              href="/app/settings/privacy"
              className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline"
            >
              {t("Ouvrir →")}
            </Link>
          </Card>
        )}
      </div>
    </>
  );
}

function ClinicCard({ org }: { org: Organization }) {
  const { authFetch, reloadUser } = useAuth();
  const canEdit = org.role === "owner" || org.role === "admin";
  const [form, setForm] = useState({
    name: org.name,
    kind: org.kind,
    city: org.city ?? "",
    address: org.address ?? "",
    phone: org.phone ?? "",
    email: org.email ?? "",
    defaultReportLanguage: org.defaultReportLanguage,
    requireTwoFactor: org.requireTwoFactor,
  });
  const save = useSave();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    save.clearSaved();
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    void save.run(async () => {
      await authFetch<Organization>("/organizations/current", {
        method: "PATCH",
        body: {
          name: form.name.trim(),
          kind: form.kind,
          city: blank(form.city),
          address: blank(form.address),
          phone: blank(form.phone),
          email: blank(form.email),
          defaultReportLanguage: form.defaultReportLanguage,
          requireTwoFactor: form.requireTwoFactor,
        },
      });
      await reloadUser();
    });
  }

  return (
    <Card title={t("Cabinet")}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={!canEdit} className="space-y-4">
          <TextField
            label={t("Nom")}
            value={form.name}
            onChange={set("name")}
            error={save.fieldErrors.name}
            required
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField
              label={t("Type")}
              value={form.kind}
              onChange={set("kind")}
            >
              {(Object.keys(KIND_LABELS) as OrgKind[]).map((k) => (
                <option key={k} value={k}>
                  {t(KIND_LABELS[k])}
                </option>
              ))}
            </SelectField>
            <TextField
              label={t("Ville")}
              value={form.city}
              onChange={set("city")}
              error={save.fieldErrors.city}
            />
          </div>
          <TextField
            label={t("Adresse")}
            value={form.address}
            onChange={set("address")}
            error={save.fieldErrors.address}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label={t("Téléphone")}
              type="tel"
              value={form.phone}
              onChange={set("phone")}
              error={save.fieldErrors.phone}
            />
            <TextField
              label={t("E-mail")}
              type="email"
              value={form.email}
              onChange={set("email")}
              error={save.fieldErrors.email}
            />
          </div>
          <SelectField
            label={t("Langue des comptes rendus")}
            value={form.defaultReportLanguage}
            onChange={set("defaultReportLanguage")}
            hint={t("Langue proposée par défaut pour les nouvelles séances.")}
          >
            {REPORT_LANGS.map((l) => (
              <option key={l} value={l}>
                {t(LANG_LABELS[l])}
              </option>
            ))}
          </SelectField>
          <label className="flex items-start gap-3 rounded-xl border border-sand-200 px-4 py-3">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-brand-700"
              checked={form.requireTwoFactor}
              onChange={(e) => {
                save.clearSaved();
                setForm((f) => ({ ...f, requireTwoFactor: e.target.checked }));
              }}
            />
            <span>
              <span className="block text-sm font-medium text-ink">
                {t("Exiger la double authentification")}
              </span>
              <span className="block text-sm text-ink/55">
                {t(
                  "Les membres sans code de connexion sur téléphone n’accèdent plus aux patients du cabinet tant qu’ils ne l’ont pas activée.",
                )}
              </span>
            </span>
          </label>
        </fieldset>
        {save.error && <Alert>{save.error}</Alert>}
        {canEdit ? (
          <SaveRow busy={save.busy} saved={save.saved} />
        ) : (
          <p className="text-sm text-ink/55">
            {t(
              "Seuls le titulaire et les administrateurs peuvent modifier le cabinet.",
            )}
          </p>
        )}
      </form>
    </Card>
  );
}

function ProfileCard({ user }: { user: User }) {
  const { authFetch, reloadUser } = useAuth();
  const [form, setForm] = useState({
    firstName: user.firstName,
    lastName: user.lastName,
    professionalTitle: user.professionalTitle ?? "",
    inpe: user.inpe ?? "",
  });
  const [changingPhone, setChangingPhone] = useState(false);
  const save = useSave();
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => {
    save.clearSaved();
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    void save.run(async () => {
      await authFetch<User>("/auth/me", {
        method: "PATCH",
        body: {
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          professionalTitle: blank(form.professionalTitle),
          inpe: blank(form.inpe),
        },
      });
      await reloadUser();
    });
  }

  return (
    <Card title={t("Mon profil")}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t("Prénom")}
            value={form.firstName}
            onChange={set("firstName")}
            error={save.fieldErrors.firstName}
            required
          />
          <TextField
            label={t("Nom")}
            value={form.lastName}
            onChange={set("lastName")}
            error={save.fieldErrors.lastName}
            required
          />
        </div>
        <TextField
          label={t("Titre professionnel")}
          value={form.professionalTitle}
          onChange={set("professionalTitle")}
          error={save.fieldErrors.professionalTitle}
          placeholder={t("Orthophoniste diplômée")}
          hint={t(
            "Imprimé sous votre nom, dans la signature des comptes rendus.",
          )}
        />
        <TextField
          label={t("INPE (facultatif)")}
          value={form.inpe}
          onChange={set("inpe")}
          error={save.fieldErrors.inpe}
          inputMode="numeric"
          hint={t(
            "Identifiant national des professionnels de santé, imprimé sur les attestations de soins pour l’AMO.",
          )}
        />
        <p className="text-sm text-ink/55">
          {t("E-mail de connexion :")} {user.email}
        </p>
        <div className="rounded-xl border border-sand-200 px-4 py-3">
          {changingPhone ? (
            <PhoneVerify
              initialPhone={null}
              submitLabel={t("Confirmer le nouveau numéro")}
              onCancel={() => setChangingPhone(false)}
              onVerified={() => {
                setChangingPhone(false);
                void reloadUser();
              }}
            />
          ) : (
            <div className="flex items-center justify-between gap-3 text-sm">
              <p className="text-ink/70">
                {t("Mobile :")}{" "}
                <span className="font-medium text-ink">
                  {formatPhone(user.phone) || "—"}
                </span>
                {user.phoneVerifiedAt && (
                  <span className="ms-2 text-xs text-brand-700">
                    {t("✓ confirmé")}
                  </span>
                )}
              </p>
              <button
                type="button"
                className="font-medium text-brand-700 hover:underline"
                onClick={() => setChangingPhone(true)}
              >
                {t("Changer")}
              </button>
            </div>
          )}
        </div>
        {save.error && <Alert>{save.error}</Alert>}
        <SaveRow busy={save.busy} saved={save.saved} />
      </form>
    </Card>
  );
}

function SaveRow({ busy, saved }: { busy: boolean; saved: boolean }) {
  return (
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
  );
}
