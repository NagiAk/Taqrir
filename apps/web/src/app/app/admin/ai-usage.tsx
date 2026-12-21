"use client";

import { useEffect, useState } from "react";
import { Alert, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/labels";

import { t } from "@/lib/i18n";
type Usage = {
  days: number;
  prices: { inputPerMTok: number; outputPerMTok: number; currency: string };
  total: {
    calls: number;
    errors: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    clinics: number;
  };
  clinics: {
    organizationId: string;
    name: string;
    calls: number;
    errors: number;
    inputTokens: number;
    outputTokens: number;
    audioMinutes: number;
    costUsd: number;
    lastAt: string | null;
    byPurpose: Record<string, number>;
  }[];
};

const PURPOSES: Record<string, string> = {
  get report_draft() {
    return t("Comptes rendus");
  },
  get section_rewrite() {
    return t("Réécritures");
  },
  get field_extraction() {
    return t("Extraction");
  },
  get translation() {
    return t("Traductions");
  },
  get report_assist() {
    return t("Assistant");
  },
  get letter() {
    return t("Courriers");
  },
  get template_builder() {
    return t("Modèles");
  },
  get transcription() {
    return t("Dictée");
  },
};

const n = new Intl.NumberFormat("fr-FR");
const usd = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});
const tokens = (t: number) =>
  t >= 1_000_000
    ? `${(t / 1_000_000).toFixed(1).replace(".", ",")} M`
    : t >= 1000
      ? `${Math.round(t / 1000)} k`
      : n.format(t);

export function AiUsage() {
  const { authFetch } = useAuth();
  const [days, setDays] = useState(30);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    authFetch<Usage>(`/admin/ai-usage?days=${days}`)
      .then((u) => !cancelled && (setUsage(u), setError(null)))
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
  }, [authFetch, days]);

  return (
    <section className="mt-14" aria-labelledby="ai-usage">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2
            id="ai-usage"
            className="font-display text-2xl font-medium text-ink"
          >
            {t("Utilisation de l’IA")}
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-ink/60">
            {t("Par cabinet. Coût estimé aux tarifs configurés (")}
            {usage
              ? `${usage.prices.inputPerMTok} $ / ${usage.prices.outputPerMTok} $`
              : "…"}{" "}
            {t(
              "par million de jetons en entrée / sortie), sans les remises du cache : l’estimation est haute.",
            )}
          </p>
        </div>
        <div
          className="inline-flex rounded-xl border border-sand-200 bg-white p-1"
          role="tablist"
          aria-label={t("Période")}
        >
          {[7, 30, 90, 365].map((d) => (
            <button
              key={d}
              role="tab"
              aria-selected={days === d}
              onClick={() => setDays(d)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${days === d ? "bg-brand-700 text-white" : "text-ink/60 hover:text-ink"}`}
            >
              {d === 365 ? t("1 an") : `${d} j`}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {!usage ? (
        !error && (
          <div className="flex justify-center py-10 text-brand-600">
            <Spinner className="size-5" />
          </div>
        )
      ) : (
        <>
          <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              [t("Coût estimé"), usd.format(usage.total.costUsd)],
              [t("Appels"), n.format(usage.total.calls)],
              [
                t("Jetons (entrée / sortie)"),
                `${tokens(usage.total.inputTokens)} / ${tokens(usage.total.outputTokens)}`,
              ],
              [t("Cabinets"), n.format(usage.total.clinics)],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-2xl border border-sand-200 bg-white px-5 py-4"
              >
                <dt className="text-[12px] text-ink/55">{label}</dt>
                <dd className="mt-1 font-display text-2xl font-medium tabular-nums text-ink">
                  {value}
                </dd>
              </div>
            ))}
          </dl>

          <div className="mt-4 overflow-x-auto rounded-2xl border border-sand-200 bg-white">
            {usage.clinics.length === 0 ? (
              <p className="px-6 py-10 text-center text-sm text-ink/55">
                {t("Aucune utilisation sur la période.")}
              </p>
            ) : (
              <table className="w-full text-sm">
                <thead className="border-b border-sand-200 text-start text-[12px] text-ink/55">
                  <tr>
                    <th className="px-5 py-3 text-start font-medium">
                      {t("Cabinet")}
                    </th>
                    <th className="px-3 py-3 text-start font-medium">
                      {t("Usages")}
                    </th>
                    <th className="px-3 py-3 text-end font-medium">
                      {t("Appels")}
                    </th>
                    <th className="px-3 py-3 text-end font-medium">
                      {t("Erreurs")}
                    </th>
                    <th className="px-3 py-3 text-end font-medium">
                      {t("Jetons")}
                    </th>
                    <th className="px-3 py-3 text-end font-medium">
                      {t("Coût estimé")}
                    </th>
                    <th className="px-5 py-3 text-end font-medium">
                      {t("Dernier appel")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sand-100">
                  {usage.clinics.map((c) => (
                    <tr key={c.organizationId}>
                      <td className="px-5 py-3 font-medium text-ink">
                        {c.name}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          {Object.entries(c.byPurpose)
                            .sort((a, b) => b[1] - a[1])
                            .map(([p, count]) => (
                              <span
                                key={p}
                                className="rounded-md bg-sand-100 px-1.5 py-0.5 text-[12px] text-ink/70"
                              >
                                {PURPOSES[p] ?? p} {count}
                              </span>
                            ))}
                          {c.audioMinutes > 0 && (
                            <span className="rounded-md bg-sand-100 px-1.5 py-0.5 text-[12px] text-ink/70">
                              {c.audioMinutes} {t("min d’audio")}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-end tabular-nums">
                        {n.format(c.calls)}
                      </td>
                      <td
                        className={`px-3 py-3 text-end tabular-nums ${c.errors ? "text-clay-500" : "text-ink/40"}`}
                      >
                        {n.format(c.errors)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-end tabular-nums text-ink/70">
                        {tokens(c.inputTokens)} / {tokens(c.outputTokens)}
                      </td>
                      <td className="px-3 py-3 text-end font-medium tabular-nums">
                        {usd.format(c.costUsd)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-end text-ink/60">
                        {c.lastAt ? formatDate(c.lastAt) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  );
}
