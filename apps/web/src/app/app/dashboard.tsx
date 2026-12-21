"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, PageSpinner } from "@/components/ui";
import { Progress } from "@/components/session-list";
import type { SessionSummary } from "@/lib/api";
import {
  KIND_LABELS,
  STATUS_LABELS,
  type AppointmentList,
} from "@/lib/appointments";
import { useAuth } from "@/lib/auth";
import { formatMad, type Balances } from "@/lib/invoicing";
import { CategoryOverviewSection } from "./category-overview";

import { t, locale } from "@/lib/i18n";
const PROFESSION_LABELS = {
  get speech_therapy() {
    return t("Orthophoniste");
  },
  get psychology() {
    return t("Psychologue");
  },
};

type Today = {
  appointments: AppointmentList["appointments"] | null;
  drafts: SessionSummary[] | null;
  balances: Balances["totals"] | null;
};

const linkClass = "text-sm font-medium text-brand-700 hover:underline";

export function Dashboard() {
  const { user, org, authFetch } = useAuth();
  const [today, setToday] = useState<Today | null>(null);
  const isAssistant = org?.role === "assistant";

  useEffect(() => {
    if (!user || !org) return;
    let cancelled = false;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const q = new URLSearchParams({
      from: start.toISOString(),
      to: end.toISOString(),
    });
    if (!isAssistant) q.set("practitionerId", user.id);

    // Each card loads on its own: one failing call leaves the others usable.
    Promise.allSettled([
      authFetch<AppointmentList>(`/appointments?${q}`),
      isAssistant
        ? Promise.resolve([])
        : authFetch<SessionSummary[]>("/sessions?status=in_progress"),
      authFetch<Balances>("/invoicing/balances"),
    ]).then(([a, s, b]) => {
      if (cancelled) return;
      setToday({
        appointments:
          a.status === "fulfilled"
            ? a.value.appointments
                .filter((x) => x.status !== "cancelled")
                .sort((x, y) => x.startsAt.localeCompare(y.startsAt))
            : null,
        drafts:
          s.status === "fulfilled"
            ? s.value.filter((x) => x.practitioner.id === user.id)
            : null,
        balances: b.status === "fulfilled" ? b.value.totals : null,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [user, org, authFetch, isAssistant]);

  if (!user) return <PageSpinner />;

  const greeting = (
    <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-ink">
      {t("Bonjour,")} {user.firstName}
    </h1>
  );
  // An account outside any cabinet (platform admin, removed member) has no day to show.
  if (!org) return greeting;
  if (!today) return <PageSpinner />;

  const time = new Intl.DateTimeFormat(locale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
  const failed = (
    <p className="text-sm text-ink/60">{t("Erreur de chargement.")}</p>
  );

  return (
    <>
      <p className="text-sm font-medium text-brand-700">
        {user.profession ? PROFESSION_LABELS[user.profession] : t("Bienvenue")}
      </p>
      {greeting}
      <p className="mt-1 text-ink/60 first-letter:uppercase">
        {new Intl.DateTimeFormat(locale(), {
          weekday: "long",
          day: "numeric",
          month: "long",
        }).format(new Date())}
      </p>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title={t("Aujourd’hui")}
          action={
            <Link href="/app/calendar" className={linkClass}>
              {t("Agenda")}
            </Link>
          }
        >
          {!today.appointments ? (
            failed
          ) : today.appointments.length === 0 ? (
            <p className="text-sm text-ink/60">
              {t("Aucun rendez-vous aujourd’hui.")}
            </p>
          ) : (
            <ul className="-my-3 divide-y divide-sand-200">
              {today.appointments.map((a) => (
                <li key={a.id} className="flex items-center gap-4 py-3">
                  <span className="w-12 shrink-0 text-sm font-medium tabular-nums text-ink">
                    {time.format(new Date(a.startsAt))}
                  </span>
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/app/patients/${a.patient.id}`}
                      className="block truncate text-sm font-medium text-ink hover:text-brand-700"
                    >
                      {a.patient.firstName} {a.patient.lastName}
                    </Link>
                    <span className="text-xs text-ink/60">
                      {KIND_LABELS[a.kind]} · {a.durationMinutes} min
                      {isAssistant &&
                        ` · ${a.practitioner.firstName} ${a.practitioner.lastName}`}
                    </span>
                  </div>
                  {a.status !== "booked" ? (
                    <span className="rounded-full bg-sand-100 px-2 py-0.5 text-xs font-medium text-ink/60">
                      {STATUS_LABELS[a.status]}
                    </span>
                  ) : (
                    !isAssistant && (
                      <Link
                        href={`/app/sessions/new?patientId=${a.patient.id}`}
                        className={linkClass}
                      >
                        {t("Démarrer")}
                      </Link>
                    )
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <div className="grid gap-6">
          {!isAssistant && (
            <Card
              title={t("Comptes rendus à terminer")}
              action={
                <Link href="/app/sessions" className={linkClass}>
                  {t("Séances")}
                </Link>
              }
            >
              {!today.drafts ? (
                failed
              ) : today.drafts.length === 0 ? (
                <p className="text-sm text-ink/60">
                  {t("Aucune séance en cours.")}
                </p>
              ) : (
                <ul className="-my-3 divide-y divide-sand-200">
                  {today.drafts.slice(0, 5).map((s) => (
                    <li key={s.id}>
                      <Link
                        href={`/app/sessions/${s.id}`}
                        className="-mx-2 block rounded-xl px-2 py-3 transition hover:bg-sand-50"
                      >
                        <span className="block truncate text-sm font-medium text-ink">
                          {s.patient.firstName} {s.patient.lastName}
                        </span>
                        <span className="mb-1.5 block truncate text-xs text-ink/60">
                          {s.template.title}
                        </span>
                        <Progress
                          answered={s.answeredCount}
                          total={s.fieldCount}
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          <Card
            title={t("Reste à encaisser")}
            action={
              <Link href="/app/invoices" className={linkClass}>
                {t("Factures")}
              </Link>
            }
          >
            {!today.balances ? (
              failed
            ) : today.balances.balanceCents === 0 ? (
              <p className="text-sm text-ink/60">{t("Tout est encaissé.")}</p>
            ) : (
              <>
                <p className="text-2xl font-semibold tabular-nums text-ink">
                  {formatMad(today.balances.balanceCents)}
                </p>
                <p className="mt-1 text-sm text-ink/60">
                  {t("{n} patient(s) avec un solde", {
                    n: today.balances.owingCount,
                  })}
                </p>
              </>
            )}
          </Card>
        </div>
      </div>

      <CategoryOverviewSection />
    </>
  );
}
