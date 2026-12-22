"use client";

import { useEffect, useState } from "react";
import { ButtonLink, Card } from "@/components/ui";
import type { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/labels";
import { formatScore, type Goal, type TherapySession } from "@/lib/therapy";

import { t, tn } from "@/lib/i18n";
export function TherapyCard({
  patientId,
  authFetch,
}: {
  patientId: string;
  authFetch: ReturnType<typeof useAuth>["authFetch"];
}) {
  const [data, setData] = useState<{
    goals: Goal[];
    sessions: TherapySession[];
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      authFetch<Goal[]>(`/therapy/goals?patientId=${patientId}`),
      authFetch<TherapySession[]>(`/therapy/sessions?patientId=${patientId}`),
    ])
      .then(([goals, sessions]) => !cancelled && setData({ goals, sessions }))
      .catch(() => !cancelled && setData({ goals: [], sessions: [] }));
    return () => {
      cancelled = true;
    };
  }, [patientId, authFetch]);

  const active = data?.goals.filter((g) => g.status === "active") ?? [];
  const last = data?.sessions.find((s) => s.attendance === "present");
  return (
    <Card
      title={t("Suivi et objectifs")}
      action={
        <ButtonLink
          href={`/app/patients/${patientId}/therapy`}
          variant="secondary"
          className="h-9 px-4"
        >
          {t("Ouvrir le suivi")}
        </ButtonLink>
      }
    >
      {!data ? (
        <p className="text-sm text-ink/45">{t("Chargement…")}</p>
      ) : !data.sessions.length && !data.goals.length ? (
        <p className="text-sm text-ink/55">
          {t(
            "Après le bilan, notez ici les séances de rééducation et les objectifs travaillés.",
          )}
        </p>
      ) : (
        <>
          <p className="text-[13px] text-ink/55">
            {tn("{n} séance", "{n} séances", data.sessions.length)}
            {last &&
              t(" · dernière le {0}", { 0: formatDate(last.occurredAt) })}{" "}
            ·{" "}
            {tn(
              "{n} objectif en cours",
              "{n} objectifs en cours",
              active.length,
            )}
          </p>
          {active.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {active.slice(0, 4).map((g) => {
                const p = g.points[g.points.length - 1];
                return (
                  <li
                    key={g.id}
                    className="flex items-baseline justify-between gap-3 text-[13px]"
                  >
                    <span className="min-w-0 truncate text-ink">{g.title}</span>
                    <span className="shrink-0 tabular-nums text-ink/60">
                      {p ? formatScore(g.scale, p.value) : "—"}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
