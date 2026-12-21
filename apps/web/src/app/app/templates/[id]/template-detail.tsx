"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { TemplateForm, type Answers } from "@/components/template-form";
import { Alert, Button, ButtonLink, Spinner } from "@/components/ui";
import { ApiError, lt, type TemplateDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCategories } from "@/lib/categories";
import { PROFESSION_LABELS } from "../templates-list";
import { LibraryCard } from "./library-card";

import { t } from "@/lib/i18n";
export function TemplateDetailView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, org, authFetch } = useAuth();
  const cats = useCategories();
  const [template, setTemplate] = useState<TemplateDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<
    "duplicate" | "rename" | "archive" | "category" | null
  >(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [preview, setPreview] = useState<Answers>({});

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authFetch<TemplateDetail>(`/templates/${id}`)
      .then((tpl) => !cancelled && setTemplate(tpl))
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError && (err.status === 404 || err.status === 400)
            ? t(
                "Ce modèle n’existe pas ou n’est pas accessible depuis votre cabinet.",
              )
            : t("Impossible de charger le modèle."),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [id, user, authFetch]);

  if (loadError) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-ink/70">{loadError}</p>
        <Link
          href="/app/templates"
          className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline"
        >
          {t("← Retour aux modèles")}
        </Link>
      </div>
    );
  }
  if (!template || !user) {
    return (
      <div className="flex justify-center py-24 text-brand-600" aria-busy>
        <Spinner className="size-6" />
      </div>
    );
  }

  const role = org?.role;
  const canEdit = role !== "assistant";
  const canModify =
    canEdit && (!template.categoryId || cats.canManage(template.categoryId));
  const categoryName = cats.name(template.categoryId);
  const categoryOptions = (cats.categories ?? []).filter(
    (c) => cats.canManage(c.id) || c.id === template.categoryId,
  );
  const canMove =
    canModify &&
    !template.builtin &&
    !!cats.categories?.length &&
    (cats.isClinicAdmin || cats.leadOf.size > 0);

  async function run<T>(
    action: NonNullable<typeof busy>,
    fn: () => Promise<T>,
  ): Promise<T | undefined> {
    setBusy(action);
    setActionError(null);
    try {
      return await fn();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t("Une erreur est survenue."),
      );
    } finally {
      setBusy(null);
    }
  }

  const duplicate = () =>
    run("duplicate", async () => {
      const copy = await authFetch<TemplateDetail>(
        `/templates/${template.id}/duplicate`,
        { method: "POST", body: {} },
      );
      router.push(`/app/templates/${copy.id}`);
    });

  const saveTitle = () =>
    run("rename", async () => {
      const title = renaming?.trim();
      if (!title || title === template.title) return setRenaming(null);
      const updated = await authFetch<TemplateDetail>(
        `/templates/${template.id}`,
        { method: "PATCH", body: { title } },
      );
      setTemplate(updated);
      setRenaming(null);
    });

  const moveTo = (categoryId: string | null) =>
    run("category", async () => {
      setTemplate(
        await authFetch<TemplateDetail>(`/templates/${template.id}`, {
          method: "PATCH",
          body: { categoryId },
        }),
      );
    });

  const archive = () => {
    if (
      !window.confirm(
        t(
          "Archiver « {0} » ? Il ne sera plus proposé pour les nouvelles séances.",
          { 0: template.title },
        ),
      )
    )
      return;
    return run("archive", async () => {
      await authFetch(`/templates/${template.id}`, { method: "DELETE" });
      router.push("/app/templates");
    });
  };

  return (
    <>
      <Link
        href="/app/templates"
        className="text-sm font-medium text-ink/55 hover:text-ink"
      >
        {t("← Modèles")}
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700">
              {t(PROFESSION_LABELS[template.profession])}
            </span>
            <span className="rounded-full bg-sand-100 px-2.5 py-1 text-xs font-medium text-ink/55">
              {template.builtin
                ? t("Modèle Taqrir · ")
                : canMove
                  ? ""
                  : `${categoryName ? t("Catégorie · {0}", { 0: categoryName }) : t("Tout le cabinet")} · `}
              {t("version")} {template.version}
            </span>
            {canMove && (
              <select
                value={template.categoryId ?? ""}
                disabled={busy === "category"}
                onChange={(e) => void moveTo(e.target.value || null)}
                aria-label={t("Catégorie du modèle")}
                className="h-7 rounded-full border border-sand-200 bg-white px-2 text-xs text-ink/70 focus:border-brand-500 focus:outline-none"
              >
                {(cats.isClinicAdmin || !template.categoryId) && (
                  <option value="">{t("Tout le cabinet")}</option>
                )}
                {categoryOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          {renaming !== null ? (
            <form
              className="mt-3 flex max-w-2xl gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void saveTitle();
              }}
            >
              <input
                autoFocus
                value={renaming}
                onChange={(e) => setRenaming(e.target.value)}
                aria-label={t("Titre du modèle")}
                className="h-11 flex-1 rounded-xl border border-brand-500 bg-white px-3.5 text-lg text-ink focus:outline-none focus:ring-4 focus:ring-brand-500/15"
              />
              <Button type="submit" loading={busy === "rename"}>
                {t("Enregistrer")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setRenaming(null)}
              >
                {t("Annuler")}
              </Button>
            </form>
          ) : (
            <h1 className="mt-3 font-display text-3xl font-medium tracking-tight text-ink">
              {template.title}
            </h1>
          )}
          {template.description && (
            <p className="mt-2 max-w-2xl text-ink/60">{template.description}</p>
          )}
        </div>

        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {template.builtin ? (
              <Button onClick={duplicate} loading={busy === "duplicate"}>
                {t("Dupliquer pour personnaliser")}
              </Button>
            ) : !canModify ? (
              <Button
                variant="secondary"
                onClick={duplicate}
                loading={busy === "duplicate"}
              >
                {t("Dupliquer")}
              </Button>
            ) : (
              <>
                <ButtonLink href={`/app/templates/${template.id}/edit`}>
                  {t("Modifier les champs")}
                </ButtonLink>
                <Button
                  variant="secondary"
                  onClick={() => setRenaming(template.title)}
                  disabled={renaming !== null}
                >
                  {t("Renommer")}
                </Button>
                <Button
                  variant="secondary"
                  onClick={duplicate}
                  loading={busy === "duplicate"}
                >
                  {t("Dupliquer")}
                </Button>
                <Button
                  variant="ghost"
                  onClick={archive}
                  loading={busy === "archive"}
                  className="text-clay-500 hover:bg-clay-500/8"
                >
                  {t("Archiver")}
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {actionError && (
        <div className="mt-6">
          <Alert>{actionError}</Alert>
        </div>
      )}

      {!template.builtin && canModify && <LibraryCard template={template} />}

      <div className="mt-10 grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <p className="text-xs font-semibold uppercase tracking-wider text-ink/45">
            {t("Rubriques")}
          </p>
          <ol className="mt-3 space-y-1">
            {template.definition.sections.map((s, i) => (
              <li key={s.key}>
                <a
                  href={`#section-${s.key}`}
                  className="flex gap-2 rounded-lg px-2 py-1.5 text-sm text-ink/70 hover:bg-sand-100 hover:text-ink"
                >
                  <span className="text-ink/35">{i + 1}.</span>
                  {lt(s.title)}
                </a>
              </li>
            ))}
          </ol>
          <p className="mt-6 text-xs leading-relaxed text-ink/45">
            {template.fieldCount}{" "}
            {t("champs. Les rubriques du compte rendu suivent cet ordre.")}
          </p>
        </aside>

        <div>
          <div className="mb-6 flex items-center justify-between gap-4 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
            <span>
              {t("Aperçu : essayez le formulaire, rien n’est enregistré.")}
            </span>
            {Object.keys(preview).length > 0 && (
              <button
                onClick={() => setPreview({})}
                className="shrink-0 font-medium underline-offset-4 hover:underline"
              >
                {t("Effacer")}
              </button>
            )}
          </div>
          <TemplateForm
            definition={template.definition}
            values={preview}
            onChange={(key, value) =>
              setPreview((p) => {
                const next = { ...p };
                if (value === null) delete next[key];
                else next[key] = value;
                return next;
              })
            }
          />
        </div>
      </div>
    </>
  );
}
