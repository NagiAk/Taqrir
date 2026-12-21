"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { Button, Logo } from "@/components/ui";
import { TwoFactorSetup } from "@/components/two-factor-setup";
import { useAuth } from "@/lib/auth";
import { EmailStatus } from "./settings/security-card";
import { ROLE_LABELS } from "@/lib/labels";
import { AccessBanner, Paywall, PhoneGate } from "./access-screens";

import { countOutbox } from "@/lib/answer-outbox";
import { LangSwitch } from "@/components/lang-provider";
import { locale, t } from "@/lib/i18n";
const NAV: {
  href: string;
  label: string;
  icon: React.ReactNode;
  admin?: boolean;
}[] = [
  {
    href: "/app",
    icon: <path d="M4 11l8-6.5 8 6.5M6 9.5V20h12V9.5" />,
    get label() {
      return t("Accueil");
    },
  },
  {
    href: "/app/patients",
    icon: (
      <>
        <circle cx="9" cy="8" r="3.2" />
        <path d="M3.5 19.5v-.5a4.5 4.5 0 014.5-4.5h2a4.5 4.5 0 014.5 4.5v.5M16 4.8a3.2 3.2 0 010 6.4M20.5 19.5v-.5a4.5 4.5 0 00-3-4.2" />
      </>
    ),
    get label() {
      return t("Patients");
    },
  },
  {
    href: "/app/calendar",
    icon: (
      <>
        <rect x="4" y="5.5" width="16" height="14.5" rx="2" />
        <path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" />
      </>
    ),
    get label() {
      return t("Agenda");
    },
  },
  {
    href: "/app/invoices",
    icon: (
      <path d="M6.5 3.5h11v17l-2.75-1.6L12 20.5l-2.75-1.6L6.5 20.5zM9.5 8.5h5M9.5 12h5M9.5 15.5h3" />
    ),
    get label() {
      return t("Factures");
    },
  },
  {
    href: "/app/sessions",
    icon: (
      <>
        <rect x="5" y="4.5" width="14" height="16" rx="2" />
        <path d="M9 3.5h6v3H9zM8.5 11h7M8.5 14.5h7M8.5 18h4" />
      </>
    ),
    get label() {
      return t("Séances");
    },
  },
  {
    href: "/app/templates",
    icon: (
      <path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8zM3.5 12.5l8.5 4.5 8.5-4.5M3.5 16.5l8.5 4.5 8.5-4.5" />
    ),
    get label() {
      return t("Modèles");
    },
  },
  {
    href: "/app/library",
    get label() {
      return t("Bibliothèque");
    },
    icon: (
      <path d="M4.5 4.5h4v15h-4zM9.5 4.5h4v15h-4zM14.5 5.8l3.6-.9 2.9 13.9-3.6.9z" />
    ),
  },
  {
    href: "/app/settings",
    icon: (
      <>
        <path d="M4 7.5h9M17 7.5h3M4 16.5h3M11 16.5h9" />
        <circle cx="15" cy="7.5" r="2" />
        <circle cx="9" cy="16.5" r="2" />
      </>
    ),
    get label() {
      return t("Réglages");
    },
  },
  {
    href: "/app/admin",
    icon: (
      <path d="M12 3.5l7.5 3v5.5c0 4.5-3.2 7.6-7.5 8.5-4.3-.9-7.5-4-7.5-8.5V6.5z" />
    ),
    get label() {
      return t("Admin");
    },
    admin: true,
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { status, user, org, switchOrg, logout } = useAuth();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const exitTo = useRef("/login");

  useEffect(() => {
    if (status === "anonymous") router.replace(exitTo.current);
  }, [status, router]);

  // Always render {children}: pages handle the loading state themselves, so Next.js
  // can validate every segment. The redirect above handles logged-out visitors.
  const initials = user
    ? `${user.firstName[0] ?? ""}${user.lastName[0] ?? ""}`.toUpperCase()
    : "";

  const signOut = async () => {
    if (!user) return;
    if (
      (await countOutbox(user.id)) > 0 &&
      !window.confirm(
        t(
          "Des réponses de séance n’ont pas encore été envoyées (pas de connexion). Elles seront effacées de cet appareil. Se déconnecter quand même ?",
        ),
      )
    )
      return;
    setLeaving(true);
    // The layout stays mounted (hidden) after leaving: reset for the next sign-in.
    await logout()
      .catch(() => undefined)
      .finally(() => setLeaving(false));
  };

  const sidebar = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center px-5">
        <Logo />
      </div>
      {org && (
        <div className="mx-3 rounded-xl bg-sand-50 px-3 py-2.5">
          {user && user.organizations.length > 1 ? (
            <select
              aria-label={t("Cabinet")}
              value={org.id}
              onChange={(e) => {
                switchOrg(e.target.value);
                onNavigate?.();
                router.push("/app");
              }}
              className="-ms-1 w-full cursor-pointer truncate rounded-md bg-transparent py-0.5 pe-6 text-sm leading-tight font-medium text-ink hover:bg-sand-100 focus:outline-2 focus:outline-brand-500"
            >
              {user.organizations.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="truncate text-sm leading-tight font-medium text-ink">
              {org.name}
            </p>
          )}
          <p className="mt-0.5 truncate text-xs text-ink/55">
            {[org.city, ROLE_LABELS[org.role]].filter(Boolean).join(" · ")}
          </p>
        </div>
      )}
      {/* usePathname() needs a Suspense boundary on dynamic routes; the fallback has no highlight. */}
      <Suspense fallback={<MainNav pathname={null} />}>
        <MainNavWithPath onNavigate={onNavigate} />
      </Suspense>
      {user && (
        <div className="mt-auto border-t border-sand-200 p-3">
          <div className="flex items-center gap-3 px-2 py-2">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-ink">
                {user.firstName} {user.lastName}
              </p>
              <p className="truncate text-xs text-ink/50">{user.email}</p>
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <LangSwitch />
            <Button
              variant="ghost"
              className="h-9 px-3"
              loading={leaving}
              onClick={signOut}
            >
              {t("Déconnexion")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-sand-200 bg-white lg:block print:hidden">
        {sidebar()}
      </aside>

      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-sand-200 bg-white/90 px-4 backdrop-blur lg:hidden print:hidden">
        <button
          type="button"
          onClick={() => setMenuOpen(true)}
          aria-label={t("Ouvrir le menu")}
          aria-expanded={menuOpen}
          className="-ms-2 flex size-10 items-center justify-center rounded-lg text-ink/70 hover:bg-sand-100"
        >
          <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
            <path
              d="M4 7h16M4 12h16M4 17h16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>
        <Logo />
        {org && (
          <p className="ms-auto min-w-0 truncate text-sm text-ink/60">
            {org.name}
          </p>
        )}
      </header>
      {menuOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden print:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t("Navigation principale")}
          onKeyDown={(e) => e.key === "Escape" && setMenuOpen(false)}
        >
          <div
            className="absolute inset-0 bg-ink/30"
            onClick={() => setMenuOpen(false)}
            aria-hidden
          />
          <div className="absolute inset-y-0 start-0 w-72 max-w-[85vw] bg-white shadow-xl">
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              aria-label={t("Fermer")}
              className="absolute end-3 top-3 flex size-10 items-center justify-center rounded-lg text-ink/60 hover:bg-sand-100"
            >
              <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
                <path
                  d="M6 6l12 12M18 6L6 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            {sidebar(() => setMenuOpen(false))}
          </div>
        </div>
      )}

      <div className="lg:ps-64 print:ps-0">
        {/* Keyed by clinic: switching remounts the page, so it reloads that clinic's data. */}
        <SupportBanner />
        {user && !user.emailVerifiedAt && <VerifyBanner email={user.email} />}
        {org?.demoExpiresAt ? (
          <DemoBanner
            expiresAt={org.demoExpiresAt}
            onCreateAccount={() => {
              exitTo.current = "/register";
            }}
          />
        ) : (
          user && <AccessBanner access={user.access} />
        )}
        <main
          key={org?.id ?? "none"}
          className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10 print:max-w-none print:p-0"
        >
          {user?.access.status === "phone_required" ? (
            <PhoneGate user={user} />
          ) : user &&
            (user.access.status === "expired" ||
              user.access.status === "suspended") ? (
            <Paywall access={user.access} />
          ) : org?.requireTwoFactor && user?.twoFactorMethod !== "totp" ? (
            <TwoFactorGate clinic={org.name} />
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}

function SupportBanner() {
  const { user, impersonation, stopImpersonation } = useAuth();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  if (!impersonation || !user) return null;
  const until = new Date(impersonation.expiresAt).toLocaleTimeString(locale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div
      role="status"
      className="sticky top-14 z-30 border-b border-clay-500/30 bg-clay-500 text-white lg:top-0 print:hidden"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm sm:px-6">
        <p className="min-w-0 flex-1">
          <span className="font-semibold">
            {t("Accès équipe Taqrir : compte de {0} {1}.", {
              0: user.firstName,
              1: user.lastName,
            })}
          </span>{" "}
          <span className="text-white/85">
            {t(
              "Motif : {0} · se termine à {1} · tout est enregistré à votre nom.",
              {
                0: impersonation.reason,
                1: until,
              },
            )}
          </span>
        </p>
        <button
          type="button"
          disabled={leaving}
          onClick={async () => {
            setLeaving(true);
            await stopImpersonation();
            router.push("/app/admin/accounts");
          }}
          className="h-9 shrink-0 rounded-xl bg-white px-4 text-sm font-medium text-clay-500 transition hover:bg-white/90 disabled:opacity-60"
        >
          {t("Revenir à mon compte")}
        </button>
      </div>
    </div>
  );
}

function DemoBanner({
  expiresAt,
  onCreateAccount,
}: {
  expiresAt: string;
  onCreateAccount: () => void;
}) {
  const { logout } = useAuth();
  const [leaving, setLeaving] = useState(false);
  const until = new Date(expiresAt).toLocaleString(locale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <div className="border-b border-amber-200 bg-amber-50 print:hidden">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm text-amber-900 sm:px-6">
        <p className="min-w-0 flex-1">
          <span className="font-medium">{t("Cabinet de démonstration.")}</span>{" "}
          {t(
            "Patients fictifs, effacés {0}. N’y saisissez pas de données de vrais patients.",
            { 0: until },
          )}
        </p>
        <Button
          variant="secondary"
          className="h-9 shrink-0"
          loading={leaving}
          onClick={async () => {
            setLeaving(true);
            onCreateAccount();
            await logout().catch(() => undefined);
          }}
        >
          {t("Créer mon compte")}
        </Button>
      </div>
    </div>
  );
}

function MainNavWithPath({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth();
  return (
    <MainNav
      pathname={usePathname()}
      isAdmin={!!user?.isPlatformAdmin}
      onNavigate={onNavigate}
    />
  );
}

function MainNav({
  pathname,
  isAdmin = false,
  onNavigate,
}: {
  pathname: string | null;
  isAdmin?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav
      className="mt-4 flex flex-col gap-0.5 overflow-y-auto px-3"
      aria-label={t("Navigation principale")}
    >
      {NAV.filter((item) => !item.admin || isAdmin).map((item) => {
        const active =
          pathname !== null &&
          (item.href === "/app"
            ? pathname === "/app"
            : pathname.startsWith(item.href));
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
              active
                ? "bg-brand-50 text-brand-800"
                : "text-ink/65 hover:bg-sand-100 hover:text-ink"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className={`size-5 shrink-0 ${active ? "text-brand-700" : "text-ink/40"}`}
              aria-hidden
            >
              <g
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {item.icon}
              </g>
            </svg>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function VerifyBanner({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-amber-200 bg-amber-50 print:hidden">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-2.5 text-sm text-amber-900">
        <p>
          {t("Confirmez votre adresse e-mail : un lien a été envoyé à")}{" "}
          <span className="font-medium">{email}</span>.
        </p>
        <button
          type="button"
          className="font-medium underline-offset-4 hover:underline"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? t("Fermer") : t("Pas reçu ?")}
        </button>
      </div>
      {open && (
        <div className="mx-auto max-w-6xl px-6 pb-4">
          <div className="max-w-md rounded-xl bg-white p-4">
            <EmailStatus verified={false} email={email} />
            <p className="mt-2 text-xs text-ink/50">
              {t("Pensez à regarder dans les courriers indésirables.")}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function TwoFactorGate({ clinic }: { clinic: string }) {
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-sand-200 bg-white p-8">
      <h1 className="font-display text-2xl font-medium text-ink">
        {t("Activez la double authentification")}
      </h1>
      <p className="mt-2 text-ink/65">
        <span className="font-medium text-ink">{clinic}</span>{" "}
        {t(
          "l’exige pour accéder aux dossiers des patients. Cela prend une minute avec votre téléphone.",
        )}
      </p>
      <div className="mt-6">
        <TwoFactorSetup onDone={() => {}} />
      </div>
    </div>
  );
}
