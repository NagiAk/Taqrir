"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, Button, Spinner } from "@/components/ui";
import type { Profession, TemplateDetail, TemplateSummary } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { GenerateTemplateDialog } from "./generate-dialog";
import { useCategories } from "@/lib/categories";

import { t } from "@/lib/i18n";
export const PROFESSION_LABELS: Record<Profession, string> = {
  get speech_therapy() {
    return t("Orthophonie");
  },
  get psychology() {
    return t("Psychologie");
  },
};

type Filter = Profession | "all";

export function TemplatesList() {
  const { user, org, authFetch } = useAuth();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cats = useCategories();

  const activeFilter: Filter = filter ?? user?.profession ?? "all";

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authFetch<TemplateSummary[]>("/templates")
      .then((list) => !cancelled && setTemplates(list))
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
  }, [user, authFetch]);

  if (!user || (!templates && !error)) {
    return (
      <div className="flex justify-center py-24 text-brand-600" aria-busy>
        <Spinner className="size-6" />
        <span className="sr-only">{t("Chargement…")}</span>
      </div>
    );
  }

  const visible = (templates ?? []).filter(
    (t) => activeFilter === "all" || t.profession === activeFilter,
  );
  const builtins = visible.filter((t) => t.builtin);
  const own = visible.filter((t) => !t.builtin);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className="font-display text-4xl font-medium tracking-tight text-ink">
          {t("Modèles de bilan")}
        </h1>
        {org?.role !== "assistant" && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setGenerating(true)}>
              {t("Créer avec l’IA")}
            </Button>
            <Button
              loading={creating}
              onClick={async () => {
                setCreating(true);
                try {
                  const profession: Profession =
                    activeFilter !== "all"
                      ? activeFilter
                      : (user.profession ?? "speech_therapy");
                  const created = await authFetch<TemplateDetail>(
                    "/templates",
                    {
                      method: "POST",
                      body: { title: t("Nouveau modèle"), profession },
                    },
                  );
                  router.push(`/app/templates/${created.id}/edit`);
                } catch (err) {
                  setError(
                    err instanceof Error
                      ? err.message
                      : t("Création impossible."),
                  );
                  setCreating(false);
                }
              }}
            >
              {t("Nouveau modèle")}
            </Button>
          </div>
        )}
        {generating && (
          <GenerateTemplateDialog
            defaultProfession={
              activeFilter !== "all"
                ? activeFilter
                : (user.profession ?? "speech_therapy")
            }
            onClose={() => setGenerating(false)}
          />
        )}
      </div>
      <p className="mt-2 max-w-2xl text-ink/60">
        {t(
          "Un modèle définit les rubriques de votre bilan et la structure du compte rendu. Dupliquez un modèle Taqrir pour l'adapter à votre pratique.",
        )}{" "}
        <Link
          href="/app/library"
          className="font-medium text-brand-700 hover:underline"
        >
          {t("Voir les modèles partagés par d’autres praticiens →")}
        </Link>
      </p>

      <div
        className="mt-8 inline-flex rounded-xl border border-sand-200 bg-white p-1"
        role="tablist"
      >
        {(["speech_therapy", "psychology", "all"] as Filter[]).map((f) => (
          <button
            key={f}
            role="tab"
            aria-selected={activeFilter === f}
            onClick={() => setFilter(f)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              activeFilter === f
                ? "bg-brand-700 text-white"
                : "text-ink/60 hover:text-ink"
            }`}
          >
            {f === "all" ? t("Tous") : PROFESSION_LABELS[f]}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      <TemplateGroup
        title={t("Mon cabinet")}
        templates={own}
        empty={t("Aucun modèle personnalisé pour l’instant.")}
        categoryName={cats.name}
      />
      <TemplateGroup
        title={t("Modèles Taqrir")}
        templates={builtins}
        empty={t("Aucun modèle pour cette profession.")}
        categoryName={cats.name}
      />
    </>
  );
}

function TemplateGroup({
  title,
  templates,
  empty,
  categoryName,
}: {
  title: string;
  templates: TemplateSummary[];
  empty: string;
  categoryName: (id: string | null) => string | null;
}) {
  return (
    <section className="mt-10">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-ink/45">
        {title}
      </h2>
      {templates.length === 0 ? (
        <p className="mt-3 text-sm text-ink/50">{empty}</p>
      ) : (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {templates.map((tpl) => (
            <Link
              key={tpl.id}
              href={`/app/templates/${tpl.id}`}
              className="group rounded-2xl border border-sand-200 bg-white p-6 transition hover:border-brand-200 hover:shadow-sm"
            >
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700">
                  {t(PROFESSION_LABELS[tpl.profession])}
                </span>
                {tpl.builtin && (
                  <span className="rounded-full bg-sand-100 px-2.5 py-1 text-xs font-medium text-ink/55">
                    {t("Taqrir")}
                  </span>
                )}
                {tpl.categoryId && categoryName(tpl.categoryId) && (
                  <span className="rounded-full border border-sand-200 px-2.5 py-0.5 text-xs text-ink/60">
                    {t("Catégorie ·")} {categoryName(tpl.categoryId)}
                  </span>
                )}
              </div>
              <h3 className="mt-3 font-medium leading-snug text-ink group-hover:text-brand-800">
                {tpl.title}
              </h3>
              {tpl.description && (
                <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-ink/55">
                  {tpl.description}
                </p>
              )}
              <p className="mt-4 text-xs text-ink/45">
                {tpl.sectionCount} {t("rubriques ·")} {tpl.fieldCount}{" "}
                {t("champs · version")} {tpl.version}
              </p>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
