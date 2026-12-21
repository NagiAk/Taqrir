"use client";

import Link from "next/link";
import { Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { CategoryOverviewSection } from "./category-overview";

import { t, forwardArrow } from "@/lib/i18n";
const PROFESSION_LABELS = {
  get speech_therapy() {
    return t("Orthophoniste");
  },
  get psychology() {
    return t("Psychologue");
  },
};

const sections = [
  {
    get title() {
      return t("Patients");
    },
    href: "/app/patients",
    get text() {
      return t("Dossiers patients chiffrés, consentements et tuteurs légaux.");
    },
  },
  {
    get title() {
      return t("Séances & comptes rendus");
    },
    href: "/app/sessions",
    get text() {
      return t("De la séance au compte rendu rédigé, relu et imprimé en PDF.");
    },
  },
  {
    get title() {
      return t("Modèles de bilan");
    },
    href: "/app/templates",
    get text() {
      return t(
        "Les modèles d'orthophonie et de psychologie, adaptables à votre pratique.",
      );
    },
  },
  {
    get title() {
      return t("Cabinet & équipe");
    },
    href: "/app/settings",
    get text() {
      return t(
        "En-tête des comptes rendus, votre profil, inviter vos collègues.",
      );
    },
  },
];

export function Dashboard() {
  const { user } = useAuth();
  if (!user) {
    return (
      <div className="flex justify-center py-24 text-brand-600" aria-busy>
        <Spinner className="size-6" />
        <span className="sr-only">{t("Chargement…")}</span>
      </div>
    );
  }

  return (
    <>
      <p className="text-sm font-medium text-brand-600">
        {user.profession ? PROFESSION_LABELS[user.profession] : t("Bienvenue")}
      </p>
      <h1 className="mt-1 font-display text-4xl font-medium tracking-tight text-ink">
        {t("Bonjour,")} {user.firstName}
      </h1>
      <p className="mt-2 max-w-xl text-ink/60">
        {t("Que souhaitez-vous faire aujourd’hui ?")}
      </p>

      <div className="mt-10 grid gap-4 md:grid-cols-2">
        {sections.map((s) => (
          <Link
            key={s.title}
            href={s.href}
            className="group rounded-2xl border border-sand-200 bg-white p-6 transition hover:border-brand-300 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-brand-500"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-medium text-ink">{s.title}</h2>
              <span
                aria-hidden
                className="text-brand-700 transition group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5"
              >
                {forwardArrow()}
              </span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-ink/60">{s.text}</p>
          </Link>
        ))}
      </div>

      <CategoryOverviewSection />
    </>
  );
}
