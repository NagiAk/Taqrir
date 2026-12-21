"use client";

import { LangSwitch } from "@/components/lang-provider";
import { Logo } from "@/components/ui";

import { t } from "@/lib/i18n";
const points = [
  {
    get title() {
      return t("Darija, français, arabe");
    },
    get text() {
      return t(
        "Menez la séance dans la langue du patient, rédigez le compte rendu en français.",
      );
    },
  },
  {
    get title() {
      return t("Orthophonie & psychologie");
    },
    get text() {
      return t(
        "Des modèles de bilan pensés pour votre pratique, que vous pouvez adapter.",
      );
    },
  },
  {
    get title() {
      return t("Données patients protégées");
    },
    get text() {
      return t(
        "Identités chiffrées, accès par cabinet, chaque consultation tracée.",
      );
    },
  },
];

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden bg-brand-900 px-12 py-12 text-white lg:flex lg:flex-col">
        <svg
          className="pointer-events-none absolute inset-0 size-full opacity-[0.07]"
          aria-hidden
        >
          <defs>
            <pattern
              id="zellige"
              width="56"
              height="56"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M28 0 L36 20 L56 28 L36 36 L28 56 L20 36 L0 28 L20 20 Z"
                fill="none"
                stroke="white"
                strokeWidth="1"
              />
              <circle
                cx="28"
                cy="28"
                r="5"
                fill="none"
                stroke="white"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#zellige)" />
        </svg>

        <div className="relative">
          <Logo light />
        </div>

        <div className="relative mt-auto max-w-md">
          <h1 className="font-display text-4xl leading-[1.15] font-medium tracking-tight">
            {t("Vos comptes rendus cliniques, sans y passer vos soirées.")}
          </h1>
          <ul className="mt-10 space-y-6">
            {points.map((p) => (
              <li key={p.title} className="flex gap-4">
                <span
                  className="mt-1.5 size-2 shrink-0 rotate-45 bg-clay-500"
                  aria-hidden
                />
                <div>
                  <p className="font-medium">{p.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-brand-100/80">
                    {p.text}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative mt-16 text-xs text-brand-200/60">
          {t("Conçu au Maroc, pour les praticiens marocains.")}
        </p>
      </aside>

      <main className="flex flex-col px-6 py-10 sm:px-12">
        <div className="flex items-center justify-between gap-3">
          <div className="lg:hidden">
            <Logo />
          </div>
          <LangSwitch className="ms-auto" />
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-10">
          {children}
        </div>
      </main>
    </div>
  );
}
