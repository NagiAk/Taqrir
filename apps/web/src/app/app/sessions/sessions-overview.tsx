"use client";

import { useEffect, useState } from "react";
import { SessionList } from "@/components/session-list";
import { Alert, ButtonLink, Card, PageSpinner } from "@/components/ui";
import type { SessionStatus, SessionSummary } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { SESSION_STATUS_LABELS } from "@/lib/labels";

import { t } from "@/lib/i18n";
const FILTERS: (SessionStatus | "all")[] = [
  "all",
  "in_progress",
  "scheduled",
  "completed",
  "cancelled",
];

export function SessionsOverview() {
  const { user, org, authFetch } = useAuth();
  const [status, setStatus] = useState<SessionStatus | "all">("all");
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isAssistant = org?.role === "assistant";

  useEffect(() => {
    if (!user || isAssistant) return;
    let cancelled = false;
    authFetch<SessionSummary[]>(
      status === "all" ? "/sessions" : `/sessions?status=${status}`,
    )
      .then((list) => {
        if (cancelled) return;
        setSessions(list);
        setError(null);
      })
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
  }, [user, authFetch, status, isAssistant]);

  if (isAssistant) {
    return (
      <p className="py-16 text-center text-ink/60">
        {t("Les séances sont réservées aux praticiens du cabinet.")}
      </p>
    );
  }
  if (!user || (sessions === null && !error)) return <PageSpinner />;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-medium tracking-tight text-ink">
            {t("Séances")}
          </h1>
          <p className="mt-2 text-ink/60">
            {t(
              "Bilans et séances de suivi du cabinet, les plus récents d’abord.",
            )}
          </p>
        </div>
        <ButtonLink href="/app/sessions/new">{t("Nouvelle séance")}</ButtonLink>
      </div>

      <div
        className="mt-8 flex flex-wrap gap-2"
        role="group"
        aria-label={t("Filtrer par statut")}
      >
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setStatus(f)}
            aria-pressed={status === f}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${
              status === f
                ? "bg-brand-700 text-white"
                : "bg-white text-ink/65 ring-1 ring-sand-200 hover:bg-sand-100"
            }`}
          >
            {f === "all" ? t("Toutes") : SESSION_STATUS_LABELS[f]}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      <Card className="mt-6">
        {sessions?.length ? (
          <SessionList sessions={sessions} showPatient />
        ) : (
          <p className="py-10 text-center text-ink/55">
            {status === "all"
              ? t(
                  "Aucune séance pour l’instant. Commencez depuis le dossier d’un patient.",
                )
              : t("Aucune séance avec ce statut.")}
          </p>
        )}
      </Card>
    </>
  );
}
