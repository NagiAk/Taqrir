"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, Button, PageSpinner } from "@/components/ui";
import type { Profession, TemplateDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t, tn } from "@/lib/i18n";
import type { LibraryEntry } from "@/lib/library";
import { PROFESSION_LABELS } from "../templates/templates-list";

type Sort = "popular" | "recent";

export function LibraryList() {
  const { user, org, authFetch } = useAuth();
  const router = useRouter();
  const [profession, setProfession] = useState<Profession | "all" | null>(null);
  const [sort, setSort] = useState<Sort>("popular");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<LibraryEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copying, setCopying] = useState<string | null>(null);

  const active = profession ?? user?.profession ?? "all";
  const canCopy = org?.role !== "assistant";

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const q = new URLSearchParams({ sort });
    if (active !== "all") q.set("profession", active);
    if (query) q.set("search", query);
    authFetch<LibraryEntry[]>(`/library?${q}`)
      .then((list) => !cancelled && setEntries(list))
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
  }, [user, authFetch, active, sort, query]);

  const copy = async (entry: LibraryEntry) => {
    setCopying(entry.id);
    setError(null);
    try {
      const created = await authFetch<TemplateDetail>(
        `/library/${entry.id}/copy`,
        {
          method: "POST",
        },
      );
      router.push(`/app/templates/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Copie impossible."));
      setCopying(null);
    }
  };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-medium tracking-tight text-ink">
            {t("Bibliothèque de modèles")}
          </h1>
          <p className="mt-2 max-w-2xl text-ink/60">
            {t(
              "Des listes de questions partagées par d’autres praticiens. Copiez celles qui vous conviennent : la copie est à vous, adaptez-la librement.",
            )}
          </p>
        </div>
        <Link
          href="/app/templates"
          className="text-sm font-medium text-brand-700 hover:underline"
        >
          {t("Partager un de mes modèles →")}
        </Link>
      </div>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <div
          className="inline-flex rounded-xl border border-sand-200 bg-white p-1"
          role="tablist"
        >
          {(["all", "speech_therapy", "psychology"] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={active === p}
              onClick={() => setProfession(p)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium ${active === p ? "bg-brand-50 text-brand-800" : "text-ink/60 hover:text-ink"}`}
            >
              {p === "all" ? t("Tous") : PROFESSION_LABELS[p]}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("Rechercher : bégaiement, TDAH, voix…")}
          aria-label={t("Rechercher dans la bibliothèque")}
          className="h-10 w-72 max-w-full rounded-xl border border-sand-200 bg-white px-3 text-sm focus:outline-2 focus:outline-brand-500"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as Sort)}
          aria-label={t("Trier")}
          className="h-10 rounded-xl border border-sand-200 bg-white px-3 text-sm"
        >
          <option value="popular">{t("Les plus copiés")}</option>
          <option value="recent">{t("Les plus récents")}</option>
        </select>
      </div>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      {!entries ? (
        <PageSpinner />
      ) : entries.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-sand-200 px-6 py-12 text-center">
          <p className="text-ink/60">
            {query
              ? t("Aucun modèle ne correspond à cette recherche.")
              : t("La bibliothèque est encore vide pour cette discipline.")}
          </p>
          <p className="mt-2 text-sm text-ink/50">
            {t("Soyez le premier : ouvrez un de vos modèles et partagez-le.")}
          </p>
        </div>
      ) : (
        <ul className="mt-6 grid gap-4 md:grid-cols-2">
          {entries.map((e) => (
            <li
              key={e.id}
              className="flex flex-col rounded-2xl bg-white p-5 ring-1 ring-sand-200"
            >
              <div className="flex items-start justify-between gap-3">
                <Link
                  href={`/app/library/${e.id}`}
                  className="font-medium text-ink hover:text-brand-800 hover:underline"
                >
                  {e.title}
                </Link>
                <span className="shrink-0 rounded-full bg-sand-100 px-2 py-0.5 text-xs text-ink/60">
                  {PROFESSION_LABELS[e.profession]}
                </span>
              </div>
              <p className="mt-1 text-sm text-ink/55">
                {e.author
                  ? [e.author.name, e.author.title, e.author.city]
                      .filter(Boolean)
                      .join(" · ")
                  : t("Auteur anonyme")}
                {e.mine && (
                  <span className="ms-2 rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-800">
                    {t("Votre cabinet")}
                  </span>
                )}
              </p>
              {e.description && (
                <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-ink/70">
                  {e.description}
                </p>
              )}
              {e.basedOn && (
                <p className="mt-2 text-xs text-ink/50">
                  {t("Adapté de")}{" "}
                  <Link
                    href={`/app/library/${e.basedOn.id}`}
                    className="underline-offset-2 hover:underline"
                  >
                    « {e.basedOn.title} »
                  </Link>
                </p>
              )}
              <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-4">
                <p className="text-xs text-ink/50">
                  {tn("{n} rubrique", "{n} rubriques", e.sectionCount)} ·{" "}
                  {tn("{n} question", "{n} questions", e.fieldCount)} ·{" "}
                  {tn("copié {n} fois", "copié {n} fois", e.copyCount)}
                </p>
                <div className="flex gap-2">
                  <Link
                    href={`/app/library/${e.id}`}
                    className="inline-flex h-9 items-center rounded-xl px-3 text-sm font-medium text-ink/70 hover:bg-sand-100"
                  >
                    {t("Aperçu")}
                  </Link>
                  {canCopy && (
                    <Button
                      className="h-9"
                      loading={copying === e.id}
                      disabled={copying !== null}
                      onClick={() => copy(e)}
                    >
                      {t("Copier")}
                    </Button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
