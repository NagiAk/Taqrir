"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Button, TextAreaField, TextField } from "@/components/ui";
import type { TemplateDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t, tn } from "@/lib/i18n";
import type { LibraryStatus } from "@/lib/library";
import { formatDate } from "@/lib/labels";

export function LibraryCard({ template }: { template: TemplateDetail }) {
  const { org, authFetch } = useAuth();
  const [status, setStatus] = useState<LibraryStatus | undefined>(undefined);
  const [form, setForm] = useState<{
    title: string;
    description: string;
    showAuthor: boolean;
    confirmed: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    authFetch<LibraryStatus>(`/templates/${template.id}/library`)
      .then((s) => !cancelled && setStatus(s ?? null))
      .catch(() => !cancelled && setStatus(null));
    return () => {
      cancelled = true;
    };
  }, [authFetch, template.id, template.version]);

  if (status === undefined) return null;

  const openForm = () =>
    setForm({
      title: status?.title ?? template.title,
      description: status?.description ?? template.description ?? "",
      showAuthor: status?.showAuthor ?? true,
      confirmed: false,
    });

  const send = async (method: "PUT" | "DELETE") => {
    setBusy(true);
    setError(null);
    try {
      const next = await authFetch<LibraryStatus>(
        `/templates/${template.id}/library`,
        {
          method,
          body:
            method === "PUT" && form
              ? {
                  title: form.title.trim(),
                  description: form.description.trim() || null,
                  showAuthor: form.showAuthor,
                  confirmNoPatientData: form.confirmed,
                }
              : undefined,
        },
      );
      setStatus(next);
      setForm(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("Une erreur est survenue."),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-8 rounded-2xl border border-sand-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="font-medium text-ink">{t("Bibliothèque partagée")}</h2>
          {org?.demoExpiresAt ? (
            <p className="mt-1 text-sm text-ink/60">
              {t(
                "La démo ne partage pas de modèles. Créez votre compte pour partager les vôtres.",
              )}
            </p>
          ) : !status ? (
            <p className="mt-1 text-sm text-ink/60">
              {t(
                "Partagez ce modèle avec les autres praticiens de Taqrir : ils pourront le copier dans leur cabinet. Seules les questions sont partagées, jamais vos patients.",
              )}
            </p>
          ) : status.removedReason ? (
            <p className="mt-1 text-sm text-clay-500">
              {t("Retiré de la bibliothèque par l’équipe Taqrir : {0}", {
                0: status.removedReason,
              })}
            </p>
          ) : status.live ? (
            <>
              <p className="mt-1 text-sm text-ink/60">
                {t("Partagé depuis le {0}", {
                  0: formatDate(status.publishedAt),
                })}{" "}
                · {tn("copié {n} fois", "copié {n} fois", status.copyCount)}
              </p>
              {!status.upToDate && (
                <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  {t(
                    "Vous avez modifié ce modèle depuis : la bibliothèque montre encore la version {0}.",
                    { 0: status.sourceVersion },
                  )}
                </p>
              )}
            </>
          ) : (
            <p className="mt-1 text-sm text-ink/60">
              {t(
                "Retiré de la bibliothèque. Les copies déjà faites restent chez leurs cabinets.",
              )}
            </p>
          )}
        </div>
        {!org?.demoExpiresAt && !status?.removedReason && !form && (
          <div className="flex flex-wrap gap-2">
            {status?.live && (
              <Link
                href={`/app/library/${status.id}`}
                className="inline-flex h-10 items-center rounded-xl px-3 text-sm font-medium text-brand-700 hover:bg-sand-100"
              >
                {t("Voir dans la bibliothèque")}
              </Link>
            )}
            <Button
              variant={
                status?.live && status.upToDate ? "secondary" : "primary"
              }
              className="h-10"
              onClick={openForm}
            >
              {!status
                ? t("Partager dans la bibliothèque")
                : !status.live
                  ? t("Partager à nouveau")
                  : status.upToDate
                    ? t("Modifier la présentation")
                    : t("Mettre à jour la version partagée")}
            </Button>
            {status?.live && (
              <Button
                variant="ghost"
                className="h-10 text-clay-500 hover:bg-clay-500/8"
                loading={busy}
                onClick={() => send("DELETE")}
              >
                {t("Retirer")}
              </Button>
            )}
          </div>
        )}
      </div>

      {form && (
        <form
          className="mt-5 max-w-2xl space-y-4 border-t border-sand-200 pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void send("PUT");
          }}
        >
          <TextField
            label={t("Titre dans la bibliothèque")}
            value={form.title}
            maxLength={200}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <TextAreaField
            label={t("Présentation")}
            hint={t(
              "Pour qui, quel âge, quelle situation : aidez vos confrères à choisir.",
            )}
            rows={3}
            maxLength={1000}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <label className="flex items-start gap-3 text-sm text-ink/80">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-brand-700"
              checked={form.showAuthor}
              onChange={(e) =>
                setForm({ ...form, showAuthor: e.target.checked })
              }
            />
            {t("Afficher mon nom, mon titre et la ville du cabinet")}
          </label>
          <label className="flex items-start gap-3 rounded-xl bg-amber-50 px-3 py-3 text-sm text-amber-900">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-brand-700"
              checked={form.confirmed}
              onChange={(e) =>
                setForm({ ...form, confirmed: e.target.checked })
              }
            />
            {t(
              "Je confirme qu’aucune donnée de patient (nom, situation, exemple réel) ne figure dans les questions, les aides ou les phrases du compte rendu.",
            )}
          </label>
          {error && <Alert>{error}</Alert>}
          <div className="flex gap-2">
            <Button
              type="submit"
              loading={busy}
              disabled={!form.confirmed || form.title.trim().length < 2}
            >
              {status?.live ? t("Mettre à jour") : t("Partager")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setForm(null)}>
              {t("Annuler")}
            </Button>
          </div>
        </form>
      )}
      {error && !form && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
    </section>
  );
}
