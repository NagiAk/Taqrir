"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  ChoiceCards,
  PasswordField,
  TextField,
} from "@/components/ui";
import { ApiError, type OrgKind, type Profession } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { normalizeMoroccanMobile, phoneHint } from "@/lib/phone";

import { t } from "@/lib/i18n";
const CITIES = [
  "Casablanca",
  "Rabat",
  "Marrakech",
  "Fès",
  "Tanger",
  "Agadir",
  "Meknès",
  "Oujda",
  "Kénitra",
  "Tétouan",
  "Salé",
  "Témara",
  "Mohammedia",
  "El Jadida",
  "Béni Mellal",
  "Nador",
  "Safi",
  "Laâyoune",
];

const PROFESSIONS: { value: Profession; title: string; description: string }[] =
  [
    {
      value: "speech_therapy",
      get title() {
        return t("Orthophoniste");
      },
      get description() {
        return t("Bilans de langage, parole, déglutition");
      },
    },
    {
      value: "psychology",
      get title() {
        return t("Psychologue");
      },
      get description() {
        return t("Évaluations, suivis, bilans psychologiques");
      },
    },
  ];

const ORG_KINDS: { value: OrgKind; title: string; description: string }[] = [
  {
    value: "solo_practice",
    get title() {
      return t("Cabinet individuel");
    },
    get description() {
      return t("Vous exercez seul·e");
    },
  },
  {
    value: "clinic",
    get title() {
      return t("Cabinet de groupe");
    },
    get description() {
      return t("Plusieurs praticiens");
    },
  },
  {
    value: "center",
    get title() {
      return t("Centre");
    },
    get description() {
      return t("Centre de rééducation, autisme…");
    },
  },
  {
    value: "association",
    get title() {
      return t("Association");
    },
    get description() {
      return t("Structure associative");
    },
  },
];

type Errors = Partial<Record<string, string>>;

const STEP1_FIELDS = [
  "firstName",
  "lastName",
  "email",
  "phone",
  "password",
  "profession",
];

export function RegisterForm() {
  const { status, register } = useAuth();
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    password: "",
    profession: null as Profession | null,
    orgName: "",
    orgKind: "solo_practice" as OrgKind,
    city: "",
  });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (status === "authenticated") router.replace("/app");
  }, [status, router]);

  const set = <K extends keyof typeof form>(
    key: K,
    value: (typeof form)[K],
  ) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  function validateStep1(): Errors {
    const e: Errors = {};
    if (!form.firstName.trim()) e.firstName = t("Indiquez votre prénom.");
    if (!form.lastName.trim()) e.lastName = t("Indiquez votre nom.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()))
      e.email = t("Adresse e-mail invalide.");
    if (!normalizeMoroccanMobile(form.phone)) e.phone = phoneHint();
    if (form.password.length < 10) e.password = t("10 caractères minimum.");
    if (!form.profession) e.profession = t("Choisissez votre profession.");
    return e;
  }

  function next(e: FormEvent) {
    e.preventDefault();
    const found = validateStep1();
    setErrors(found);
    if (Object.keys(found).length === 0) setStep(2);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (form.orgName.trim().length < 2) {
      setErrors({
        orgName: t("Indiquez le nom de votre cabinet (2 caractères minimum)."),
      });
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      await register({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password,
        profession: form.profession!,
        organization: {
          name: form.orgName.trim(),
          kind: form.orgKind,
          city: form.city.trim() || undefined,
        },
      });
    } catch (err) {
      setSubmitting(false);
      if (err instanceof ApiError && err.code === "phone_in_use") {
        setErrors({ phone: err.message });
        setStep(1);
        return;
      }
      if (err instanceof ApiError && err.status === 409) {
        setErrors({ email: t("Un compte existe déjà avec cet e-mail.") });
        setStep(1);
        return;
      }
      if (err instanceof ApiError && err.issues.length) {
        const mapped: Errors = {};
        for (const issue of err.issues) {
          const key =
            { "organization.name": "orgName", "organization.city": "city" }[
              issue.path
            ] ?? issue.path;
          mapped[key] ??= t(issue.message);
        }
        setErrors(mapped);
        if (Object.keys(mapped).some((k) => STEP1_FIELDS.includes(k)))
          setStep(1);
        return;
      }
      setFormError(
        err instanceof Error ? err.message : t("Une erreur est survenue."),
      );
    }
  }

  const orgPlaceholder =
    form.orgKind === "solo_practice" && form.lastName
      ? t("Cabinet {0} {1}", { 0: form.firstName, 1: form.lastName }).trim()
      : t("Cabinet Al Amal");

  return (
    <>
      <p className="text-sm font-medium text-brand-600">
        {t("Étape")} {step} {t("sur 2")}
      </p>
      <h2 className="mt-1 font-display text-3xl font-medium tracking-tight text-ink">
        {step === 1 ? t("Créez votre compte") : t("Votre lieu d'exercice")}
      </h2>
      <p className="mt-2 text-ink/60">
        {step === 1
          ? t(
              "Quelques informations pour commencer. Cela prend moins d'une minute.",
            )
          : t("Vos patients et comptes rendus seront rattachés à ce cabinet.")}
      </p>

      <div className="mt-6 flex gap-1.5" aria-hidden>
        <span className="h-1 flex-1 rounded-full bg-brand-600" />
        <span
          className={`h-1 flex-1 rounded-full transition ${step === 2 ? "bg-brand-600" : "bg-sand-200"}`}
        />
      </div>

      {step === 1 ? (
        <form onSubmit={next} className="mt-8 space-y-5" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <TextField
              label={t("Prénom")}
              autoComplete="given-name"
              value={form.firstName}
              onChange={(e) => set("firstName", e.target.value)}
              error={errors.firstName}
            />
            <TextField
              label={t("Nom")}
              autoComplete="family-name"
              value={form.lastName}
              onChange={(e) => set("lastName", e.target.value)}
              error={errors.lastName}
            />
          </div>
          <ChoiceCards
            label={t("Profession")}
            name="profession"
            value={form.profession}
            onChange={(v) => set("profession", v)}
            options={PROFESSIONS}
            error={errors.profession}
          />
          <TextField
            label={t("E-mail professionnel")}
            type="email"
            autoComplete="email"
            placeholder="vous@cabinet.ma"
            value={form.email}
            onChange={(e) => set("email", e.target.value)}
            error={errors.email}
          />
          <TextField
            label={t("Mobile")}
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder="06 12 34 56 78"
            value={form.phone}
            onChange={(e) => set("phone", e.target.value)}
            error={errors.phone}
            hint={t(
              "Un code par SMS le confirmera ; votre essai gratuit de 14 jours démarre alors.",
            )}
          />
          <PasswordField
            label={t("Mot de passe")}
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => set("password", e.target.value)}
            error={errors.password}
            hint={t(
              "10 caractères minimum. Une phrase facile à retenir fonctionne bien.",
            )}
          />
          <Button type="submit" className="w-full">
            {t("Continuer")}
          </Button>
        </form>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
          {formError && <Alert>{formError}</Alert>}
          <ChoiceCards
            label={t("Type de structure")}
            name="orgKind"
            value={form.orgKind}
            onChange={(v) => set("orgKind", v)}
            options={ORG_KINDS}
          />
          <TextField
            label={t("Nom du cabinet ou de la structure")}
            placeholder={orgPlaceholder}
            value={form.orgName}
            onChange={(e) => set("orgName", e.target.value)}
            error={errors.orgName}
          />
          <TextField
            label={t("Ville")}
            list="moroccan-cities"
            placeholder={t("Casablanca")}
            autoComplete="address-level2"
            value={form.city}
            onChange={(e) => set("city", e.target.value)}
            error={errors.city}
            hint={t("Facultatif")}
          />
          <datalist id="moroccan-cities">
            {CITIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="flex gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setStep(1)}
              disabled={submitting}
            >
              {t("Retour")}
            </Button>
            <Button type="submit" className="flex-1" loading={submitting}>
              {t("Créer mon compte")}
            </Button>
          </div>
        </form>
      )}

      <p className="mt-8 text-center text-sm text-ink/60">
        {t("Déjà inscrit·e ?")}{" "}
        <Link
          href="/login"
          className="font-medium text-brand-700 underline-offset-4 hover:underline"
        >
          {t("Se connecter")}
        </Link>
      </p>
    </>
  );
}
