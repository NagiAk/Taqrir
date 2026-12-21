"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { TemplateForm, type Answers } from "@/components/template-form";
import { Alert, Button, PageSpinner, TextField } from "@/components/ui";
import { ApiError, lt, type TemplateDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { backArrow, t, tn } from "@/lib/i18n";
import type { LibraryEntryDetail } from "@/lib/library";
import { formatDate } from "@/lib/labels";
import { PROFESSION_LABELS } from "../../templates/templates-list";

export function LibraryDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, org, authFetch } = useAuth();
  const [entry, setEntry] = useState<LibraryEntryDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [preview, setPreview] = useState<Answers>({});
  const [removing, setRemoving] = useState<string | null>(null);
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authFetch<LibraryEntryDetail>(`/library/${id}`)
      .then((e) => !cancelled && setEntry(e))
      .catch(
        (err) =>
          !cancelled &&
          setLoadError(
            err instanceof ApiError && err.status === 404
              ? t("Ce modèle n’est plus dans la bibliothèque.")
              : t("Impossible de charger le modèle."),
          ),
      );
    return () => {
      cancelled = true;
    };
  }, [id, user, authFetch]);

  const back = (
    <Link href="/app/library" className="text-sm text-ink/55 hover:text-ink">
      {backArrow()} {t("Bibliothèque")}
    </Link>
  );

  if (loadError)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-ink/70">{loadError}</p>
        <div className="mt-4">{back}</div>
      </div>
    );
  if (!entry || !user) return <PageSpinner />;

  const copy = async () => {
    setCopying(true);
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
      setCopying(false);
    }
  };

  const remove = async () => {
    setError(null);
    try {
      await authFetch(`/library/${entry.id}/remove`, {
        method: "POST",
        body: { reason: removing?.trim() ?? "" },
      });
      setRemoved(true);
      setRemoving(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("Une erreur est survenue."),
      );
    }
  };

  return (
    <>
      {back}
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <span className="rounded-full bg-sand-100 px-2.5 py-0.5 text-xs text-ink/60">
            {PROFESSION_LABELS[entry.profession]}
          </span>
          <h1 className="mt-3 font-display text-3xl font-medium tracking-tight text-ink">
            {entry.title}
          </h1>
          <p className="mt-1 text-sm text-ink/55">
            {entry.author
              ? [entry.author.name, entry.author.title, entry.author.city]
                  .filter(Boolean)
                  .join(" · ")
              : t("Auteur anonyme")}{" "}
            · {t("mis à jour le {0}", { 0: formatDate(entry.updatedAt) })} ·{" "}
            {tn("copié {n} fois", "copié {n} fois", entry.copyCount)}
          </p>
          {entry.description && (
            <p className="mt-3 max-w-2xl text-ink/70">{entry.description}</p>
          )}
          {entry.basedOn && (
            <p className="mt-2 text-sm text-ink/50">
              {t("Adapté de")}{" "}
              <Link
                href={`/app/library/${entry.basedOn.id}`}
                className="underline-offset-2 hover:underline"
              >
                « {entry.basedOn.title} »
              </Link>
            </p>
          )}
        </div>
        {org?.role !== "assistant" && !removed && (
          <Button onClick={copy} loading={copying}>
            {t("Copier dans mon cabinet")}
          </Button>
        )}
      </div>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}
      {removed && (
        <p className="mt-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t(
            "Retiré de la bibliothèque. Son auteur voit le motif dans son modèle.",
          )}
        </p>
      )}

      <div className="mt-10 grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-6 lg:self-start">
          <p className="text-xs font-semibold tracking-wider text-ink/45 uppercase">
            {t("Rubriques")}
          </p>
          <ol className="mt-3 space-y-1">
            {entry.definition.sections.map((s, i) => (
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
            {tn("{n} question", "{n} questions", entry.fieldCount)}.{" "}
            {t(
              "La copie reste la vôtre : les changements de l’auteur ne la modifient pas.",
            )}
          </p>
        </aside>
        <div>
          <div className="mb-6 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
            {t("Aperçu : essayez le formulaire, rien n’est enregistré.")}
          </div>
          <TemplateForm
            definition={entry.definition}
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

      {user.isPlatformAdmin && !removed && (
        <div className="mt-12 max-w-xl rounded-2xl border border-clay-500/30 p-5">
          <p className="text-sm font-medium text-ink">{t("Équipe Taqrir")}</p>
          {removing === null ? (
            <Button
              variant="ghost"
              className="mt-2 text-clay-500"
              onClick={() => setRemoving("")}
            >
              {t("Retirer de la bibliothèque")}
            </Button>
          ) : (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <TextField
                label={t("Motif (montré à l’auteur)")}
                className="min-w-64 flex-1"
                value={removing}
                onChange={(e) => setRemoving(e.target.value)}
              />
              <Button
                onClick={remove}
                disabled={removing.trim().length < 3}
                className="bg-clay-500 hover:bg-clay-500/90"
              >
                {t("Retirer")}
              </Button>
              <Button variant="ghost" onClick={() => setRemoving(null)}>
                {t("Annuler")}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
