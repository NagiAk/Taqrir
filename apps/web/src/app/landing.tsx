"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LangSwitch } from "@/components/lang-provider";
import { Alert, Button, ButtonLink, Logo } from "@/components/ui";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";

const FEATURES = [
  {
    get title() {
      return t("Le bilan, pendant la séance");
    },
    get text() {
      return t(
        "Des modèles de bilan d’orthophonie et de psychologie, à remplir sur ordinateur ou sur téléphone. Les réponses ne se perdent pas, même sans réseau.",
      );
    },
  },
  {
    get title() {
      return t("Le compte rendu, rédigé avec vous");
    },
    get text() {
      return t(
        "Un premier jet à partir de vos réponses, que vous relisez, corrigez et finalisez. Le nom du patient n’est jamais envoyé à l’IA.",
      );
    },
  },
  {
    get title() {
      return t("Les progrès, séance après séance");
    },
    get text() {
      return t(
        "Objectifs thérapeutiques, scores à chaque séance, évolution d’un bilan à l’autre : de quoi montrer le chemin parcouru aux familles.",
      );
    },
  },
  {
    get title() {
      return t("L’agenda, avec rappels");
    },
    get text() {
      return t(
        "Rendez-vous du cabinet et rappel envoyé la veille aux familles par SMS ou WhatsApp, pour moins de séances manquées.",
      );
    },
  },
  {
    get title() {
      return t("Factures et reçus en dirhams");
    },
    get text() {
      return t(
        "Tarifs du cabinet, factures numérotées avec ICE et IF, paiements en espèces, chèque ou virement, export pour le comptable.",
      );
    },
  },
  {
    get title() {
      return t("Le partage avec les familles");
    },
    get text() {
      return t(
        "Un lien sécurisé pour lire le compte rendu ou signer un consentement, protégé par la date de naissance de l’enfant.",
      );
    },
  },
];

const MOROCCO = [
  {
    get title() {
      return t("Darija, français, arabe, amazigh");
    },
    get text() {
      return t(
        "Notez les langues parlées à la maison et celle de la séance ; rédigez le compte rendu dans la langue attendue.",
      );
    },
  },
  {
    get title() {
      return t("Une interface en arabe");
    },
    get text() {
      return t(
        "Passez du français à l’arabe d’un clic, pour vous et pour votre secrétariat.",
      );
    },
  },
  {
    get title() {
      return t("Loi 09-08 et CNDP");
    },
    get text() {
      return t(
        "Consentements datés, durée de conservation, droits d’accès des familles et éléments de déclaration à la CNDP préparés pour vous.",
      );
    },
  },
];

const SECURITY = [
  () => t("Identités et notes des patients chiffrées en base"),
  () => t("Accès par cabinet, par équipe et par rôle"),
  () => t("Chaque consultation de dossier tracée"),
  () => t("Double authentification pour tout le cabinet"),
];

export function Landing() {
  const { status, startDemo } = useAuth();
  const router = useRouter();
  const [demoOpen, setDemoOpen] = useState<boolean | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ enabled: boolean }>("/demo")
      .then((r) => setDemoOpen(r.enabled))
      .catch(() => setDemoOpen(false));
  }, []);

  const tryDemo = async () => {
    setOpening(true);
    setError(null);
    try {
      await startDemo();
      router.push("/app");
    } catch (err) {
      setOpening(false);
      setError(
        err instanceof ApiError && err.status === 429
          ? t(
              "Plusieurs démos ont déjà été ouvertes depuis cette connexion. Réessayez dans une heure.",
            )
          : t("La démo n’a pas pu s’ouvrir. Réessayez dans un instant."),
      );
    }
  };

  const signedIn = status === "authenticated";
  const demoButton = (light: boolean) =>
    signedIn ? (
      <ButtonLink
        href="/app"
        className={light ? "bg-white !text-brand-900 hover:bg-brand-50" : ""}
      >
        {t("Ouvrir mon espace")}
      </ButtonLink>
    ) : demoOpen ? (
      <Button
        onClick={tryDemo}
        loading={opening}
        className={light ? "bg-white !text-brand-900 hover:bg-brand-50" : ""}
      >
        {t("Essayer la démo")}
      </Button>
    ) : (
      <ButtonLink
        href="/register"
        className={light ? "bg-white !text-brand-900 hover:bg-brand-50" : ""}
      >
        {t("Créer mon compte")}
      </ButtonLink>
    );

  return (
    <div className="min-h-screen bg-sand-50">
      <header className="absolute inset-x-0 top-0 z-10">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-4 sm:px-6">
          <Logo light />
          <nav className="ms-6 hidden items-center gap-1 text-sm whitespace-nowrap text-brand-100/80 lg:flex">
            <a
              href="#fonctionnalites"
              className="rounded-lg px-3 py-2 hover:text-white"
            >
              {t("Fonctionnalités")}
            </a>
            <a href="#maroc" className="rounded-lg px-3 py-2 hover:text-white">
              {t("Pour le Maroc")}
            </a>
            <a
              href="#donnees"
              className="rounded-lg px-3 py-2 hover:text-white"
            >
              {t("Données des patients")}
            </a>
          </nav>
          <LangSwitch className="ms-auto !text-white" />
          {!signedIn && (
            <ButtonLink
              href="/login"
              variant="ghost"
              className="!text-white hover:!bg-white/10"
            >
              {t("Se connecter")}
            </ButtonLink>
          )}
        </div>
      </header>

      <section className="relative overflow-hidden bg-brand-900 text-white">
        <Zellige />
        <div className="relative mx-auto grid max-w-6xl gap-12 px-4 pt-32 pb-20 sm:px-6 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:pt-40 lg:pb-28">
          <div>
            <p className="text-sm font-medium tracking-wide text-clay-500 uppercase">
              {t("Orthophonistes et psychologues")}
            </p>
            <h1 className="mt-4 font-display text-4xl leading-[1.12] font-medium tracking-tight sm:text-5xl">
              {t("Vos comptes rendus cliniques, sans y passer vos soirées.")}
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-brand-100/85">
              {t(
                "Taqrir accompagne votre cabinet du premier rendez-vous à la facture : bilan, compte rendu, suivi des séances, agenda et partage avec les familles.",
              )}
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              {demoButton(true)}
              {!signedIn && demoOpen && (
                <ButtonLink
                  href="/register"
                  variant="ghost"
                  className="!text-white hover:!bg-white/10"
                >
                  {t("Créer mon compte")}
                </ButtonLink>
              )}
            </div>
            {!signedIn && demoOpen && (
              <p className="mt-4 max-w-md text-sm text-brand-100/70">
                {t(
                  "Sans inscription : un cabinet fictif, avec trois patients, effacé au bout de 24 heures.",
                )}
              </p>
            )}
            {error && (
              <div className="mt-4 max-w-md">
                <Alert>{error}</Alert>
              </div>
            )}
          </div>
          <ReportPreview />
        </div>
      </section>

      <section
        id="fonctionnalites"
        className="mx-auto max-w-6xl scroll-mt-8 px-4 py-20 sm:px-6"
      >
        <h2 className="max-w-2xl font-display text-3xl font-medium tracking-tight text-ink">
          {t("Tout le parcours du patient, au même endroit")}
        </h2>
        <div className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title}>
              <span
                className="block size-2 rotate-45 bg-clay-500"
                aria-hidden
              />
              <h3 className="mt-4 font-medium text-ink">{f.title}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-ink/65">
                {f.text}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section
        id="maroc"
        className="scroll-mt-8 border-y border-sand-200 bg-white"
      >
        <div className="mx-auto grid max-w-6xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
          <div>
            <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
              {t("Pensé pour les cabinets marocains")}
            </h2>
            <p className="mt-4 leading-relaxed text-ink/65">
              {t(
                "Les familles parlent plusieurs langues, les tarifs sont en dirhams, les données de santé relèvent de la loi 09-08 : Taqrir part de là.",
              )}
            </p>
          </div>
          <div className="grid gap-8 sm:grid-cols-3">
            {MOROCCO.map((m) => (
              <div key={m.title} className="border-s-2 border-brand-200 ps-4">
                <h3 className="font-medium text-ink">{m.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-ink/65">
                  {m.text}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        id="donnees"
        className="mx-auto max-w-6xl scroll-mt-8 px-4 py-20 sm:px-6"
      >
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
              {t("Les données de vos patients restent les vôtres")}
            </h2>
            <p className="mt-4 leading-relaxed text-ink/65">
              {t(
                "Seul votre cabinet y a accès. Quand l’IA vous aide à rédiger, elle reçoit un texte sans nom ni coordonnées, et rien ne sert à l’entraîner.",
              )}
            </p>
          </div>
          <ul className="grid gap-3 sm:grid-cols-2">
            {SECURITY.map((label) => (
              <li
                key={label()}
                className="flex items-start gap-3 rounded-2xl border border-sand-200 bg-white px-4 py-4 text-[15px] text-ink/80"
              >
                <svg
                  viewBox="0 0 20 20"
                  className="mt-0.5 size-5 shrink-0 text-brand-600"
                  aria-hidden
                >
                  <path
                    d="M5 10.5l3 3 7-7"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {label()}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="relative overflow-hidden bg-brand-900 text-white">
        <Zellige />
        <div className="relative mx-auto flex max-w-6xl flex-col items-start gap-6 px-4 py-16 sm:px-6 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="font-display text-2xl font-medium tracking-tight sm:text-3xl">
              {t("Voyez par vous-même, en cinq minutes.")}
            </h2>
            <p className="mt-2 text-brand-100/80">
              {t(
                "Ouvrez un bilan, générez le compte rendu, regardez la courbe de progrès.",
              )}
            </p>
          </div>
          {demoButton(true)}
        </div>
      </section>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-ink/50 sm:px-6">
        <Logo />
        <p>{t("Conçu au Maroc, pour les praticiens marocains.")}</p>
      </footer>
    </div>
  );
}

function Zellige() {
  return (
    <svg
      className="pointer-events-none absolute inset-0 size-full opacity-[0.07]"
      aria-hidden
    >
      <defs>
        <pattern
          id="zellige-landing"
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
      <rect width="100%" height="100%" fill="url(#zellige-landing)" />
    </svg>
  );
}

function ReportPreview() {
  const points = [20, 30, 45, 55, 65];
  return (
    <div className="relative hidden lg:block" aria-hidden>
      <div className="rounded-2xl bg-white p-6 text-ink shadow-2xl shadow-black/30">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-xs text-ink/50">{t("Compte rendu de bilan")}</p>
            <p className="mt-0.5 font-display text-lg font-medium">
              Adam A. · {t("{0} ans", { 0: 6 })}
            </p>
          </div>
          <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-800">
            {t("Finalisé")}
          </span>
        </div>
        <div className="mt-5 space-y-4">
          {[
            t("Anamnèse"),
            t("Évaluation du langage oral"),
            t("Conclusion"),
          ].map((title, i) => (
            <div key={title}>
              <p className="text-sm font-medium">{title}</p>
              <div className="mt-2 space-y-1.5">
                <div className="h-2 rounded bg-sand-100" />
                <div className="h-2 w-11/12 rounded bg-sand-100" />
                {i !== 2 && <div className="h-2 w-2/3 rounded bg-sand-100" />}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="absolute -bottom-10 -start-10 w-64 rounded-2xl bg-white p-4 text-ink shadow-xl shadow-black/25">
        <p className="text-xs font-medium">
          {t("Produire le son /s/ en début de mot")}
        </p>
        <svg
          viewBox="0 0 220 70"
          className="mt-3 w-full"
          style={{ direction: "ltr" }}
        >
          <polyline
            points={points
              .map((v, i) => `${10 + i * 50},${64 - v * 0.8}`)
              .join(" ")}
            fill="none"
            stroke="var(--color-brand-500)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {points.map((v, i) => (
            <circle
              key={i}
              cx={10 + i * 50}
              cy={64 - v * 0.8}
              r="3.5"
              fill="var(--color-brand-700)"
            />
          ))}
        </svg>
        <p className="mt-1 text-xs text-ink/50">
          {t("20 % → 65 % en cinq séances")}
        </p>
      </div>
    </div>
  );
}
