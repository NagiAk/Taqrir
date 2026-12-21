"use client";

import { useEffect, useState } from "react";
import { Alert, Button, PageSpinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { t, tn } from "@/lib/i18n";
import { formatDateTime } from "@/lib/labels";

type ErrorGroup = {
  id: string;
  source: "api" | "web";
  name: string;
  message: string;
  stack: string | null;
  route: string | null;
  method: string | null;
  status: number | null;
  count: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  organization: string | null;
};

type Health = {
  status: "ok" | "down";
  database: { ok: boolean; ms: number };
  storage: { ok: boolean };
  uptimeSeconds: number;
  version: string;
};

export function AdminErrors() {
  const { user, authFetch } = useAuth();
  const isAdmin = !!user?.isPlatformAdmin;
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [groups, setGroups] = useState<ErrorGroup[] | null>(null);
  const [health, setHealth] = useState<Health | "down" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    authFetch<ErrorGroup[]>(`/admin/errors?status=${status}`)
      .then((g) => !cancelled && setGroups(g))
      .catch(
        (err) =>
          !cancelled &&
          setError(
            err instanceof Error ? err.message : t("Erreur de chargement."),
          ),
      );
    fetch("/api/health", { cache: "no-store" })
      .then((r) => r.json() as Promise<Health>)
      .then((h) => !cancelled && setHealth(h))
      .catch(() => !cancelled && setHealth("down"));
    return () => {
      cancelled = true;
    };
  }, [isAdmin, authFetch, status, reload]);

  if (!user) return <PageSpinner />;
  if (!isAdmin) return <p className="text-ink/60">{t("Page introuvable.")}</p>;

  async function resolve(id: string) {
    try {
      await authFetch(`/admin/errors/${id}/resolve`, { method: "POST" });
      setGroups((g) => g?.filter((x) => x.id !== id) ?? null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("Une erreur est survenue."),
      );
    }
  }

  return (
    <div className="space-y-6">
      <HealthPanel health={health} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl bg-sand-100 p-1 text-sm">
          {(["open", "resolved"] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={status === s}
              onClick={() => {
                setGroups(null);
                setStatus(s);
              }}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${status === s ? "bg-white text-ink shadow-sm" : "text-ink/55 hover:text-ink"}`}
            >
              {s === "open" ? t("À traiter") : t("Résolues")}
            </button>
          ))}
        </div>
        <Button variant="ghost" onClick={() => setReload((n) => n + 1)}>
          {t("Actualiser")}
        </Button>
      </div>

      {error && <Alert>{error}</Alert>}
      {!groups ? (
        <PageSpinner />
      ) : groups.length === 0 ? (
        <p className="rounded-2xl border border-sand-200 bg-white p-6 text-sm text-ink/60">
          {status === "open"
            ? t("Aucune erreur à traiter.")
            : t("Aucune erreur résolue.")}
        </p>
      ) : (
        <ul className="space-y-3">
          {groups.map((g) => (
            <li
              key={g.id}
              className="rounded-2xl border border-sand-200 bg-white p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-xs text-ink/55">
                    <span className="rounded-full bg-sand-100 px-2 py-0.5 font-medium text-ink/70">
                      {g.source === "api" ? t("Serveur") : t("Navigateur")}
                    </span>
                    {g.route && (
                      <span className="font-mono">
                        {g.method ? `${g.method} ` : ""}
                        {g.route}
                      </span>
                    )}
                    {g.status && <span>· {g.status}</span>}
                  </p>
                  <p className="mt-2 break-words text-sm text-ink">
                    <span className="font-semibold">{g.name}</span> :{" "}
                    {g.message}
                  </p>
                  <p className="mt-1.5 text-xs text-ink/50">
                    {tn("{n} fois", "{n} fois", g.count)} ·{" "}
                    {t("dernière le {0}", { 0: formatDateTime(g.lastSeenAt) })}{" "}
                    ·{" "}
                    {t("première le {0}", { 0: formatDateTime(g.firstSeenAt) })}
                    {g.organization ? ` · ${g.organization}` : ""}
                  </p>
                </div>
                {status === "open" && (
                  <Button variant="secondary" onClick={() => resolve(g.id)}>
                    {t("Marquer comme résolue")}
                  </Button>
                )}
              </div>
              {g.stack && (
                <details className="mt-3 text-xs">
                  <summary className="cursor-pointer text-ink/55 hover:text-ink">
                    {t("Pile d’appels")}
                  </summary>
                  <pre
                    dir="ltr"
                    className="mt-2 overflow-x-auto rounded-xl bg-sand-50 p-3 font-mono text-[11px] leading-relaxed text-ink/75"
                  >
                    {g.stack}
                  </pre>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HealthPanel({ health }: { health: Health | "down" | null }) {
  if (!health) return null;
  const ok = health !== "down" && health.status === "ok";
  return (
    <div
      className={`flex flex-wrap items-center gap-x-6 gap-y-2 rounded-2xl border p-5 text-sm ${ok ? "border-brand-200 bg-brand-50/50" : "border-clay-500/30 bg-clay-500/8"}`}
    >
      <p className="font-medium text-ink">
        <span
          aria-hidden
          className={`me-2 inline-block size-2.5 rounded-full ${ok ? "bg-brand-600" : "bg-clay-500"}`}
        />
        {ok ? t("Serveur en ligne") : t("Serveur en difficulté")}
      </p>
      {health !== "down" && (
        <>
          <p className="text-ink/60">
            {health.database.ok
              ? t("Base de données : {0} ms", { 0: health.database.ms })
              : t("Base de données injoignable")}
          </p>
          <p className="text-ink/60">
            {health.storage.ok
              ? t("Stockage audio : OK")
              : t("Stockage audio inaccessible")}
          </p>
          <p className="text-ink/60">
            {t("Démarré il y a {0}", { 0: since(health.uptimeSeconds) })}
          </p>
        </>
      )}
    </div>
  );
}

function since(seconds: number) {
  if (seconds < 3600)
    return t("{0} min", { 0: Math.max(1, Math.round(seconds / 60)) });
  if (seconds < 86_400) return t("{0} h", { 0: Math.round(seconds / 3600) });
  return t("{0} j", { 0: Math.round(seconds / 86_400) });
}
