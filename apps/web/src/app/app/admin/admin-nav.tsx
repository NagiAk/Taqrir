"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";

const TABS = [
  {
    href: "/app/admin",
    get label() {
      return t("Statistiques");
    },
  },
  {
    href: "/app/admin/accounts",
    get label() {
      return t("Comptes");
    },
  },
  {
    href: "/app/admin/errors",
    get label() {
      return t("Erreurs");
    },
  },
];

export function AdminNav({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  // The page is always rendered (Next.js drops a segment its layout hides);
  // each admin page shows "Page introuvable" itself to everyone but staff.
  if (!user?.isPlatformAdmin) return children;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-sand-200">
        <div className="pb-4">
          <p className="text-xs font-semibold tracking-wider text-ink/45 uppercase">
            {t("Équipe Taqrir")}
          </p>
          <h1 className="mt-1 font-display text-4xl font-medium tracking-tight text-ink">
            {t("Administration")}
          </h1>
        </div>
        <nav className="flex gap-1" aria-label={t("Administration")}>
          {TABS.map((tab) => {
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition ${active ? "border-brand-700 text-brand-800" : "border-transparent text-ink/55 hover:text-ink"}`}
              >
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <div className="mt-8">{children}</div>
    </>
  );
}
