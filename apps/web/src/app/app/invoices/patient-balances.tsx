"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, PageSpinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { formatMad, type Balances } from "@/lib/invoicing";
import { formatDate } from "@/lib/labels";

export function PatientBalances() {
  const { authFetch } = useAuth();
  const [data, setData] = useState<Balances | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [owingOnly, setOwingOnly] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    authFetch<Balances>("/invoicing/balances")
      .then((d) => !cancelled && setData(d))
      .catch(
        (err) =>
          !cancelled &&
          setError(err instanceof Error ? err.message : "Erreur."),
      );
    return () => {
      cancelled = true;
    };
  }, [authFetch]);

  if (error)
    return (
      <div className="mt-6">
        <Alert>{error}</Alert>
      </div>
    );
  if (!data) return <PageSpinner />;

  const needle = search.trim().toLowerCase();
  const rows = data.patients.filter(
    (r) =>
      (!owingOnly || r.balanceCents > 0) &&
      (!needle ||
        (r.patientName ?? t("Dossiers effacés"))
          .toLowerCase()
          .includes(needle)),
  );

  return (
    <>
      <dl className="mt-6 grid gap-3 sm:grid-cols-3">
        {(
          [
            [t("Facturé (émises)"), formatMad(data.totals.chargedCents)],
            [t("Payé par les patients"), formatMad(data.totals.paidCents)],
            [
              t("Reste à encaisser"),
              formatMad(data.totals.balanceCents),
              data.totals.owingCount > 0
                ? t("{0} patient(s) doivent encore", {
                    0: data.totals.owingCount,
                  })
                : t("Tout est réglé"),
            ],
          ] as const
        ).map(([label, value, note]) => (
          <div
            key={label}
            className="rounded-2xl bg-white px-5 py-4 ring-1 ring-sand-200"
          >
            <dt className="text-sm text-ink/55">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold text-ink">{value}</dd>
            {note && <dd className="mt-0.5 text-xs text-ink/50">{note}</dd>}
          </div>
        ))}
      </dl>

      <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("Rechercher un patient")}
          aria-label={t("Rechercher un patient")}
          className="h-10 w-64 max-w-full rounded-xl border border-sand-200 bg-white px-3 text-sm focus:outline-2 focus:outline-brand-500"
        />
        <label className="flex items-center gap-2 text-sm text-ink/70">
          <input
            type="checkbox"
            checked={owingOnly}
            onChange={(e) => setOwingOnly(e.target.checked)}
            className="size-4 accent-brand-700"
          />
          {t("Seulement ceux qui doivent encore")}
        </label>
      </div>

      <div className="mt-4 overflow-x-auto rounded-2xl bg-white ring-1 ring-sand-200">
        {rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-ink/55">
            {data.patients.length === 0
              ? t("Aucune facture émise pour l’instant.")
              : t("Aucun patient ne correspond.")}
          </p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-sand-200 text-[12px] tracking-wide text-ink/50 uppercase">
                <th className="px-5 py-3 text-start font-medium">
                  {t("Patient")}
                </th>
                <th className="px-3 py-3 text-end font-medium">
                  {t("Factures")}
                </th>
                <th className="px-3 py-3 text-end font-medium">
                  {t("Facturé")}
                </th>
                <th className="px-3 py-3 text-end font-medium">{t("Payé")}</th>
                <th className="px-3 py-3 text-end font-medium">{t("Reste")}</th>
                <th className="px-5 py-3 text-end font-medium">
                  {t("Dernier paiement")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.patientId ?? "erased"}
                  className="border-b border-sand-100 last:border-0 hover:bg-sand-50"
                >
                  <td className="px-5 py-3 font-medium">
                    {r.patientId ? (
                      <Link
                        href={`/app/patients/${r.patientId}`}
                        className="text-brand-800 hover:underline"
                      >
                        {r.patientName}
                      </Link>
                    ) : (
                      <span className="text-ink/55">
                        {t("Dossiers effacés")}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-end text-ink/70">
                    {r.invoiceCount}
                  </td>
                  <td className="px-3 py-3 text-end whitespace-nowrap">
                    {formatMad(r.chargedCents)}
                  </td>
                  <td className="px-3 py-3 text-end whitespace-nowrap">
                    {formatMad(r.paidCents)}
                  </td>
                  <td className="px-3 py-3 text-end whitespace-nowrap">
                    {r.balanceCents > 0 ? (
                      <span className="font-semibold text-amber-800">
                        {formatMad(r.balanceCents)}
                      </span>
                    ) : (
                      <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-800">
                        {t("Soldé")}
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-end whitespace-nowrap text-ink/60">
                    {r.lastPaidOn ? formatDate(r.lastPaidOn) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-ink/45">
        {t(
          "Comptées : les factures émises et les paiements enregistrés, depuis le début. Les brouillons et les factures annulées n’entrent pas dans les totaux.",
        )}
      </p>
    </>
  );
}
