"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { CategoryOverview, CategoryStats } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/labels";

import { t, forwardArrow, tn } from "@/lib/i18n";
export function CategoryOverviewSection() {
  const { org, authFetch } = useAuth();
  const [data, setData] = useState<CategoryOverview | null>(null);
  const isClinicAdmin = org?.role === "owner" || org?.role === "admin";

  useEffect(() => {
    let cancelled = false;
    authFetch<CategoryOverview>("/organizations/current/categories/overview")
      .then((d) => !cancelled && setData(d))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authFetch, org?.id]);

  if (!data) return null;

  if (data.unassigned === null) {
    if (!isClinicAdmin) return null;
    return (
      <Link
        href="/app/settings"
        className="mt-10 block rounded-2xl border border-dashed border-sand-200 px-6 py-5 text-sm text-ink/60 transition hover:border-brand-300"
      >
        <span className="font-medium text-ink">
          {t("Organisez votre équipe en catégories")}
        </span>{" "}
        {t(
          ": chaque catégorie a ses membres, ses responsables, ses patients et ses modèles.",
        )}{" "}
        <span className="text-brand-700">{t("Réglages →")}</span>
      </Link>
    );
  }

  const showUnassigned = data.unassigned.patientCount > 0;
  return (
    <section className="mt-10">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-ink/45">
          {isClinicAdmin
            ? t("Catégories du cabinet")
            : data.categories.length > 1
              ? t("Mes catégories")
              : t("Ma catégorie")}
        </h2>
        {isClinicAdmin && (
          <Link
            href="/app/settings"
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            {t("Gérer")}
          </Link>
        )}
      </div>

      {data.categories.length === 0 && !showUnassigned ? (
        <p className="mt-3 text-sm text-ink/55">
          {t(
            "Vous ne faites partie d’aucune catégorie : vous voyez les patients sans catégorie.",
          )}
        </p>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.categories.map((c) => (
            <CategoryTile
              key={c.id}
              href={`/app/patients?categoryId=${c.id}`}
              title={c.name}
              badge={c.isLead ? t("Responsable") : null}
              subtitle={[
                tn("{n} membre", "{n} membres", c.memberCount),
                c.leads.length
                  ? t("resp. {0}", {
                      0: c.leads
                        .map((l) => `${l.firstName} ${l.lastName}`)
                        .join(", "),
                    })
                  : t("sans responsable"),
              ].join(" · ")}
              stats={c}
            />
          ))}
          {showUnassigned && (
            <CategoryTile
              href="/app/patients?categoryId=none"
              title={t("Sans catégorie")}
              subtitle={t("Dossiers visibles par tout le cabinet")}
              stats={data.unassigned}
              muted
            />
          )}
        </div>
      )}
    </section>
  );
}

function CategoryTile({
  href,
  title,
  subtitle,
  badge = null,
  stats,
  muted = false,
}: {
  href: string;
  title: string;
  subtitle: string;
  badge?: string | null;
  stats: CategoryStats;
  muted?: boolean;
}) {
  const figures = [
    { label: t("patients"), value: stats.patientCount },
    { label: t("séances (30 j)"), value: stats.sessionsLast30Days },
    { label: t("en cours"), value: stats.openSessions },
    {
      label: t("CR à finaliser"),
      value: stats.draftReports,
      alert: stats.draftReports > 0,
    },
  ];
  return (
    <Link
      href={href}
      className={`group rounded-2xl border p-5 transition hover:border-brand-300 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-brand-500 ${
        muted
          ? "border-dashed border-sand-200 bg-sand-50/60"
          : "border-sand-200 bg-white"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-medium text-ink">
            <span className="truncate">{title}</span>
            {badge && (
              <span className="shrink-0 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
                {badge}
              </span>
            )}
          </h3>
          <p className="mt-0.5 truncate text-xs text-ink/50">{subtitle}</p>
        </div>
        <span
          aria-hidden
          className="text-brand-700 transition group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5"
        >
          {forwardArrow()}
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-4 gap-2">
        {figures.map((f) => (
          <div key={f.label}>
            <dd
              className={`font-display text-2xl font-medium ${f.alert ? "text-clay-500" : "text-ink"}`}
            >
              {f.value}
            </dd>
            <dt className="text-[11px] leading-tight text-ink/50">{f.label}</dt>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-ink/45">
        {stats.lastActivityAt
          ? t("Dernière séance modifiée le {0}", {
              0: formatDate(stats.lastActivityAt),
            })
          : t("Aucune séance pour l’instant")}
      </p>
    </Link>
  );
}
