"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, PageSpinner } from "@/components/ui";
import type { AccessStatus, OrgKind } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { locale, t, tn } from "@/lib/i18n";
import { formatMad } from "@/lib/invoicing";
import { formatDate } from "@/lib/labels";
import { AiUsage } from "./ai-usage";
import { BarChart } from "./bar-chart";

type Due = {
  id: string;
  name: string;
  email: string;
  until: string;
  daysLeft: number;
};
type Point = { period: string; count: number };

type Stats = {
  generatedAt: string;
  accounts: {
    total: number;
    byStatus: Record<AccessStatus, number>;
    newThisMonth: number;
    newLastMonth: number;
    active7d: number;
    active30d: number;
    neverSignedIn: number;
    conversion: { trialsOver: number; paid: number };
  };
  signupsByWeek: Point[];
  trialsEnding: Due[];
  renewalsDue: Due[];
  revenue: {
    byMonth: { period: string; amountMadCents: number; payments: number }[];
    thisMonthCents: number;
    lastMonthCents: number;
    last12mCents: number;
  };
  organizations: { total: number; byKind: Partial<Record<OrgKind, number>> };
  usage: {
    patients: number;
    appointments30d: number;
    assessmentsByMonth: Point[];
    therapySessionsByMonth: Point[];
    reportsFinalizedByMonth: Point[];
    library: { entries: number; copies: number };
  };
};

const STATUS_ORDER: AccessStatus[] = [
  "active",
  "trial",
  "phone_required",
  "expired",
  "suspended",
];
const STATUS_LABELS: Record<AccessStatus, string> = {
  get active() {
    return t("Abonnés");
  },
  get trial() {
    return t("En essai");
  },
  get phone_required() {
    return t("Mobile à confirmer");
  },
  get expired() {
    return t("Expirés");
  },
  get suspended() {
    return t("Suspendus");
  },
};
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

const num = (n: number) => n.toLocaleString(locale());
const month = (period: string, style: "short" | "long") =>
  new Date(`${period}-01T12:00:00Z`).toLocaleDateString(locale(), {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
  });
const months = (rows: Point[]) =>
  rows.map((r) => ({
    label: month(r.period, "short"),
    full: month(r.period, "long"),
    value: r.count,
  }));

export function AdminStats() {
  const { user, authFetch } = useAuth();
  const isAdmin = !!user?.isPlatformAdmin;
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    authFetch<Stats>("/admin/stats")
      .then((s) => !cancelled && setStats(s))
      .catch(
        (err) =>
          !cancelled &&
          setError(
            err instanceof Error ? err.message : t("Erreur de chargement."),
          ),
      );
    return () => {
      cancelled = true;
    };
  }, [isAdmin, authFetch]);

  if (!user) return <PageSpinner />;
  if (!isAdmin) return <p className="text-ink/60">{t("Page introuvable.")}</p>;
  if (error) return <Alert>{error}</Alert>;
  if (!stats) return <PageSpinner />;
  const a = stats.accounts;
  const conversion =
    a.conversion.trialsOver > 0
      ? Math.round((a.conversion.paid / a.conversion.trialsOver) * 100)
      : null;
  const delta = (now: number, before: number) =>
    now === before
      ? t("comme le mois dernier")
      : now > before
        ? t("+{0} par rapport au mois dernier", { 0: num(now - before) })
        : t("−{0} par rapport au mois dernier", { 0: num(before - now) });

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label={t("Comptes clients")}
          value={num(a.total)}
          note={`${tn("{n} nouveau ce mois", "{n} nouveaux ce mois", a.newThisMonth)} · ${delta(a.newThisMonth, a.newLastMonth)}`}
        />
        <Tile
          label={t("Actifs sur 30 jours")}
          value={num(a.active30d)}
          note={`${t("{0} sur 7 jours", { 0: num(a.active7d) })} · ${tn("{n} jamais connecté", "{n} jamais connectés", a.neverSignedIn)}`}
        />
        <Tile
          label={t("Encaissé ce mois")}
          value={formatMad(stats.revenue.thisMonthCents)}
          note={t("{0} le mois dernier · {1} sur 12 mois", {
            0: formatMad(stats.revenue.lastMonthCents),
            1: formatMad(stats.revenue.last12mCents),
          })}
        />
        <Tile
          label={t("Passage à l’abonnement")}
          value={conversion === null ? "—" : `${conversion} %`}
          note={t("Abonnés après l’essai : {0} sur {1}", {
            0: num(a.conversion.paid),
            1: num(a.conversion.trialsOver),
          })}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title={t("Inscriptions")}>
          <BarChart
            title={t("Nouveaux comptes par semaine (12 semaines)")}
            format={num}
            data={stats.signupsByWeek.map((w) => {
              const d = new Date(`${w.period}T12:00:00Z`);
              return {
                label: d.toLocaleDateString(locale(), {
                  day: "numeric",
                  month: "short",
                }),
                full: t("Semaine du {0}", { 0: formatDate(w.period) }),
                value: w.count,
              };
            })}
          />
        </Panel>
        <Panel title={t("Revenus")}>
          <BarChart
            title={t("Paiements encaissés par mois (MAD)")}
            format={formatMad}
            data={stats.revenue.byMonth.map((m) => ({
              label: month(m.period, "short"),
              full: month(m.period, "long"),
              value: m.amountMadCents,
            }))}
          />
        </Panel>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel title={t("Où en sont les comptes")}>
          <ul className="space-y-3">
            {STATUS_ORDER.map((s) => {
              const n = a.byStatus[s];
              const share = a.total ? (n / a.total) * 100 : 0;
              return (
                <li key={s}>
                  <div className="flex justify-between text-sm">
                    <span className="text-ink/75">{STATUS_LABELS[s]}</span>
                    <span className="font-medium tabular-nums text-ink">
                      {num(n)}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-sand-100">
                    {n > 0 && (
                      <div
                        className="h-full rounded-full bg-ink/35"
                        style={{ width: `max(${share}%, 4px)` }}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
        <Panel title={t("Essais qui finissent (7 jours)")}>
          <DueList
            rows={stats.trialsEnding}
            empty={t("Aucun essai ne se termine cette semaine.")}
          />
        </Panel>
        <Panel title={t("Abonnements à renouveler (14 jours)")}>
          <DueList
            rows={stats.renewalsDue}
            empty={t("Aucun renouvellement proche.")}
          />
        </Panel>
      </div>

      <h2 className="mt-12 font-display text-2xl font-medium text-ink">
        {t("Utilisation")}
      </h2>
      <p className="mt-1 text-sm text-ink/60">
        {t(
          "Toutes les structures clientes, hors démos. Des nombres seulement : aucune donnée de patient.",
        )}
      </p>
      <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label={t("Structures")}
          value={num(stats.organizations.total)}
          note={kindsNote(stats.organizations.byKind)}
        />
        <Tile
          label={t("Dossiers patients actifs")}
          value={num(stats.usage.patients)}
        />
        <Tile
          label={t("Rendez-vous (30 derniers jours)")}
          value={num(stats.usage.appointments30d)}
        />
        <Tile
          label={t("Bibliothèque partagée")}
          value={num(stats.usage.library.entries)}
          note={`${tn("modèle partagé", "modèles partagés", stats.usage.library.entries)} · ${tn("copié {n} fois", "copiés {n} fois", stats.usage.library.copies)}`}
        />
      </div>
      <div className="mt-6 grid gap-6 rounded-2xl border border-sand-200 bg-white p-5 md:grid-cols-3">
        <BarChart
          title={t("Bilans commencés")}
          format={num}
          height={110}
          data={months(stats.usage.assessmentsByMonth)}
        />
        <BarChart
          title={t("Séances de suivi notées")}
          format={num}
          height={110}
          data={months(stats.usage.therapySessionsByMonth)}
        />
        <BarChart
          title={t("Comptes rendus finalisés")}
          format={num}
          height={110}
          data={months(stats.usage.reportsFinalizedByMonth)}
        />
      </div>

      <AiUsage />
    </>
  );
}

function kindsNote(byKind: Partial<Record<OrgKind, number>>) {
  return (Object.keys(KIND_LABELS) as OrgKind[])
    .filter((k) => byKind[k])
    .map((k) => `${KIND_LABELS[k]} : ${byKind[k]}`)
    .join(" · ");
}

function Tile({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="rounded-2xl border border-sand-200 bg-white p-5">
      <p className="text-sm text-ink/60">{label}</p>
      <p className="mt-1 font-display text-3xl font-medium tabular-nums text-ink">
        {value}
      </p>
      {note && (
        <p className="mt-1 text-xs leading-relaxed text-ink/50">{note}</p>
      )}
    </div>
  );
}

function Panel({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-sand-200 bg-white p-5">
      <h3 className="mb-4 font-medium text-ink">{title}</h3>
      {children}
    </section>
  );
}

function DueList({ rows, empty }: { rows: Due[]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-ink/50">{empty}</p>;
  return (
    <ul className="divide-y divide-sand-100">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center justify-between gap-3 py-2">
          <Link
            href={`/app/admin/accounts?search=${encodeURIComponent(r.email)}`}
            className="min-w-0 truncate text-sm text-ink hover:text-brand-800 hover:underline"
          >
            {r.name}
          </Link>
          <span className="shrink-0 text-xs text-ink/55">
            {r.daysLeft <= 1
              ? t("demain ou aujourd’hui")
              : t("dans {0} j · {1}", {
                  0: r.daysLeft,
                  1: formatDate(r.until),
                })}
          </span>
        </li>
      ))}
    </ul>
  );
}
