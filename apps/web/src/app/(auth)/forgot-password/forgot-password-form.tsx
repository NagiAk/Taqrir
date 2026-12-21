"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Alert, Button, TextField } from "@/components/ui";
import { ApiError, apiFetch } from "@/lib/api";

import { t } from "@/lib/i18n";
export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiFetch("/auth/forgot-password", {
        method: "POST",
        body: { email: email.trim() },
      });
      setSentTo(email.trim());
    } catch (err) {
      if (err instanceof ApiError && err.status === 429)
        setError(t("Trop de demandes. Patientez une minute."));
      else if (err instanceof ApiError && err.status === 400)
        setError(t("Adresse e-mail invalide."));
      else setError(t("Une erreur est survenue. Réessayez."));
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <>
        <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
          {t("Vérifiez vos e-mails")}
        </h2>
        <p className="mt-3 text-ink/65">
          {t("Si un compte existe pour")}{" "}
          <span className="font-medium text-ink">{sentTo}</span>
          {t(
            ", vous allez recevoir un lien pour choisir un nouveau mot de passe. Il est valable 1 heure.",
          )}
        </p>
        <p className="mt-3 text-sm text-ink/55">
          {t(
            "Rien reçu après quelques minutes ? Regardez dans les courriers indésirables, ou vérifiez l’adresse.",
          )}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => setSentTo(null)}>
            {t("Essayer une autre adresse")}
          </Button>
          <Link
            href="/login"
            className="inline-flex h-11 items-center px-2 text-sm font-medium text-brand-700 hover:underline"
          >
            {t("Retour à la connexion")}
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
        {t("Mot de passe oublié")}
      </h2>
      <p className="mt-2 text-ink/60">
        {t(
          "Indiquez l’e-mail de votre compte : nous vous envoyons un lien pour en choisir un nouveau.",
        )}
      </p>
      <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}
        <TextField
          label={t("E-mail professionnel")}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="vous@cabinet.ma"
        />
        <Button
          type="submit"
          className="w-full"
          loading={busy}
          disabled={!email.trim()}
        >
          {t("Envoyer le lien")}
        </Button>
      </form>
      <p className="mt-8 text-center text-sm text-ink/60">
        <Link
          href="/login"
          className="font-medium text-brand-700 underline-offset-4 hover:underline"
        >
          {t("Retour à la connexion")}
        </Link>
      </p>
    </>
  );
}
