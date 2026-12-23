"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CategoryChips } from "@/components/category-picker";
import {
  Alert,
  Button,
  ButtonLink,
  PageSpinner,
  Spinner,
} from "@/components/ui";
import type { PatientSummary } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCategories } from "@/lib/categories";
import { ageLabel, CONSENTS, initials } from "@/lib/labels";

import { t } from "@/lib/i18n";
/** Drawing thousands of rows at once freezes the page; the search covers everyone. */
const PAGE = 100;

export function PatientsList() {
  const { user, authFetch } = useAuth();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [archived, setArchived] = useState(false);
  const params = useSearchParams();
  const urlCategory = params.get("categoryId") ?? "";
  const erased = params.get("erased") === "1";
  const [categoryId, setCategoryId] = useState(urlCategory);
  // Next keeps this page mounted between visits: follow the URL when a new link changes it.
  const [seenUrlCategory, setSeenUrlCategory] = useState(urlCategory);
  if (seenUrlCategory !== urlCategory) {
    setSeenUrlCategory(urlCategory);
    setCategoryId(urlCategory);
  }
  const { categories } = useCategories();
  const hasCategories = !!categories?.length;
  const [patients, setPatients] = useState<PatientSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        setLoading(true);
        const params = new URLSearchParams();
        if (search.trim()) params.set("search", search.trim());
        if (archived) params.set("archived", "true");
        if (categoryId) params.set("categoryId", categoryId);
        authFetch<PatientSummary[]>(`/patients?${params}`)
          .then((list) => {
            if (cancelled) return;
            setPatients(list);
            setError(null);
          })
          .catch(
            (err) =>
              !cancelled &&
              setError(
                err instanceof Error ? err.message : t("Erreur de chargement."),
              ),
          )
          .finally(() => !cancelled && setLoading(false));
      },
      search ? 250 : 0,
    ); // waits only while someone is typing
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user, authFetch, search, archived, categoryId]);

  if (!user || (patients === null && !error)) return <PageSpinner />;

  const isFirstVisit =
    !search && !archived && !categoryId && patients?.length === 0;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-medium tracking-tight text-ink">
            {t("Patients")}
          </h1>
          <p className="mt-2 text-ink/60">
            {t(
              "Dossiers chiffrés, visibles uniquement par les membres de votre cabinet.",
            )}
          </p>
        </div>
        <ButtonLink href="/app/patients/new">{t("Nouveau patient")}</ButtonLink>
      </div>
      {erased && (
        <p
          role="status"
          className="mt-4 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800"
        >
          {t("Le dossier a été supprimé définitivement.")}
        </p>
      )}

      {isFirstVisit ? (
        <div className="mt-10 rounded-2xl border border-dashed border-sand-200 bg-white px-6 py-16 text-center">
          <p className="font-display text-xl text-ink">
            {t("Aucun patient pour l’instant")}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink/55">
            {t(
              "Créez votre premier dossier patient, puis recueillez les consentements avant la première séance.",
            )}
          </p>
          <ButtonLink href="/app/patients/new" className="mt-6">
            {t("Créer un dossier")}
          </ButtonLink>
        </div>
      ) : (
        <>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <div className="relative min-w-64 flex-1">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("Rechercher par nom ou téléphone")}
                aria-label={t("Rechercher un patient")}
                className="h-11 w-full rounded-xl border border-sand-200 bg-white ps-10 pe-10 text-[15px] text-ink placeholder:text-ink/40 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15"
              />
              <svg
                viewBox="0 0 20 20"
                className="absolute start-3.5 top-3.5 size-4 text-ink/40"
                aria-hidden
              >
                <circle
                  cx="9"
                  cy="9"
                  r="6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M14 14l4 4"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              {loading && (
                <Spinner className="absolute end-3.5 top-3.5 text-brand-600" />
              )}
            </div>
            {hasCategories && (
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                aria-label={t("Filtrer par catégorie")}
                className="h-11 rounded-xl border border-sand-200 bg-white px-3 text-sm text-ink focus:border-brand-500 focus:outline-none"
              >
                <option value="">{t("Toutes les catégories")}</option>
                <option value="none">{t("Sans catégorie")}</option>
                {categories!.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink/70">
              <input
                type="checkbox"
                checked={archived}
                onChange={(e) => setArchived(e.target.checked)}
                className="size-4 accent-brand-600"
              />
              {t("Dossiers archivés")}
            </label>
          </div>

          {error && (
            <div className="mt-6">
              <Alert>{error}</Alert>
            </div>
          )}

          <div className="mt-6 overflow-hidden rounded-2xl border border-sand-200 bg-white">
            <table className="w-full text-start text-sm">
              <thead className="border-b border-sand-200 bg-sand-50 text-xs uppercase tracking-wider text-ink/45">
                <tr>
                  <th className="px-6 py-3 font-semibold">{t("Patient")}</th>
                  <th className="hidden px-4 py-3 font-semibold sm:table-cell">
                    {t("Âge")}
                  </th>
                  <th className="hidden px-4 py-3 font-semibold md:table-cell">
                    {t("Téléphone")}
                  </th>
                  {hasCategories && (
                    <th className="hidden px-4 py-3 font-semibold lg:table-cell">
                      {t("Catégories")}
                    </th>
                  )}
                  <th className="px-6 py-3 font-semibold">
                    {t("Consentements")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand-200">
                {patients?.slice(0, shown).map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => router.push(`/app/patients/${p.id}`)}
                    className="cursor-pointer transition hover:bg-sand-50"
                  >
                    <td className="px-6 py-4">
                      <Link
                        href={`/app/patients/${p.id}`}
                        className="flex items-center gap-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">
                          {initials(p.firstName, p.lastName)}
                        </span>
                        <span className="font-medium text-ink">
                          {p.lastName}{" "}
                          <span className="font-normal text-ink/70">
                            {p.firstName}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="hidden px-4 py-4 text-ink/70 sm:table-cell">
                      {ageLabel(p.age) || "—"}
                    </td>
                    <td className="hidden px-4 py-4 text-ink/70 md:table-cell">
                      {p.phone ?? "—"}
                    </td>
                    {hasCategories && (
                      <td className="hidden px-4 py-4 lg:table-cell">
                        <CategoryChips categories={p.categories} />
                      </td>
                    )}
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap gap-1.5">
                        {CONSENTS.map((c) => {
                          const given = p.consents[c.type];
                          const state = given
                            ? t("recueilli")
                            : t("non recueilli");
                          return (
                            <span
                              key={c.type}
                              title={`${c.title} : ${state}`}
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                                given
                                  ? "bg-brand-50 text-brand-700"
                                  : "bg-sand-100 text-ink/60"
                              }`}
                            >
                              <span aria-hidden>{given ? "✓" : "✕"}</span>
                              {c.short}
                              <span className="sr-only">: {state}</span>
                            </span>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {patients?.length === 0 && (
              <p className="px-6 py-10 text-center text-sm text-ink/55">
                {archived
                  ? t("Aucun dossier archivé.")
                  : t("Aucun patient ne correspond à ces critères.")}
              </p>
            )}
          </div>
          {patients && patients.length > shown && (
            <div className="mt-4 text-center">
              <Button
                variant="secondary"
                onClick={() => setShown((n) => n + PAGE)}
              >
                {t("Afficher plus ({n} restants)", {
                  n: patients.length - shown,
                })}
              </Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
