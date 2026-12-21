"use client";

import { useState, type FormEvent } from "react";
import { Alert, Button, Card, PasswordField } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";

export function ExportCard() {
  const { org, authFetch } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [audio, setAudio] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const owner = org?.role === "owner";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password) return setError(t("Indiquez votre mot de passe."));
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const res = await authFetch<Response>("/privacy/clinic-export", {
        method: "POST",
        body: { password, includeAudio: audio },
        responseType: "response",
      });
      const name =
        /filename="([^"]+)"/.exec(
          res.headers.get("content-disposition") ?? "",
        )?.[1] ?? "taqrir-export.zip";
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      setPassword("");
      setOpen(false);
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === "wrong_password")
        setError(t("Mot de passe incorrect."));
      else if (err instanceof ApiError && err.status === 429)
        setError(t("Trop d’exports en une heure. Réessayez plus tard."));
      else
        setError(
          err instanceof Error ? err.message : t("Une erreur est survenue."),
        );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("Exporter toutes les données du cabinet")}>
      <p className="text-sm leading-relaxed text-ink/65">
        {t(
          "Un fichier ZIP avec chaque dossier patient, les comptes rendus à imprimer, les rendez-vous, les factures, l’équipe et vos modèles. Pour garder une copie ou quitter Taqrir : vos données restent les vôtres.",
        )}
      </p>
      {!owner ? (
        <p className="mt-3 text-sm text-ink/50">
          {t("Réservé au titulaire du cabinet.")}
        </p>
      ) : !open ? (
        <>
          {done && (
            <p className="mt-3 text-sm text-brand-800">
              {t(
                "Export téléchargé. Un e-mail le signale aux titulaires du cabinet.",
              )}
            </p>
          )}
          <Button
            variant="secondary"
            className="mt-4"
            onClick={() => setOpen(true)}
          >
            {t("Préparer l’export")}
          </Button>
        </>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-4">
          <label className="flex items-start gap-2.5 text-[14px] text-ink">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-brand-700"
              checked={audio}
              onChange={(e) => setAudio(e.target.checked)}
            />
            <span>
              {t("Inclure les enregistrements audio")}
              <span className="block text-[12px] text-ink/50">
                {t("Le fichier peut devenir beaucoup plus lourd.")}
              </span>
            </span>
          </label>
          <PasswordField
            label={t("Votre mot de passe, pour confirmer")}
            value={password}
            autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)}
          />
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {t(
              "Ce fichier contient des données de santé. Gardez-le sur un disque chiffré, ne l’envoyez pas par e-mail et supprimez-le dès qu’il n’est plus utile.",
            )}
          </p>
          {error && <Alert>{error}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>
              {t("Télécharger le ZIP")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setError(null);
              }}
            >
              {t("Annuler")}
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
