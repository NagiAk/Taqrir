"use client";

import { useState, type FormEvent } from "react";
import { Alert, Button, TextField } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

import { t } from "@/lib/i18n";
export function MfaStep({
  mfaToken,
  onBack,
  onDone,
}: {
  mfaToken: string;
  onBack: () => void;
  onDone?: () => void;
}) {
  const { completeMfa } = useAuth();
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await completeMfa(mfaToken, code.trim());
      onDone?.();
    } catch (err) {
      setBusy(false);
      setCode("");
      if (err instanceof ApiError && err.code === "mfa_expired") {
        onBack();
        return;
      }
      if (err instanceof ApiError && err.code === "invalid_code") {
        setError(
          recovery
            ? t("Code de secours incorrect ou déjà utilisé.")
            : t(
                "Code incorrect. Utilisez le code actuellement affiché dans l’application.",
              ),
        );
      } else if (err instanceof ApiError && err.status === 429) {
        setError(
          err.code === "mfa_locked"
            ? t("Trop de codes incorrects : réessayez dans 15 minutes.")
            : t("Trop de tentatives. Patientez une minute."),
        );
      } else
        setError(
          err instanceof Error ? err.message : t("Une erreur est survenue."),
        );
    }
  }

  const valid = recovery
    ? code.replace(/[^a-z0-9]/gi, "").length === 10
    : /^\d{6}$/.test(code.replace(/\s/g, ""));

  return (
    <>
      <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
        {t("Vérification")}
      </h2>
      <p className="mt-2 text-ink/60">
        {recovery
          ? t(
              "Saisissez un de vos codes de secours (chaque code ne sert qu’une fois).",
            )
          : t(
              "Saisissez le code à 6 chiffres affiché dans votre application d’authentification.",
            )}
      </p>
      <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}
        <TextField
          key={recovery ? "recovery" : "totp"}
          label={recovery ? t("Code de secours") : t("Code de vérification")}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoFocus
          autoComplete="one-time-code"
          inputMode={recovery ? "text" : "numeric"}
          placeholder={recovery ? "xxxxx-xxxxx" : "123 456"}
          maxLength={recovery ? 20 : 7}
          className="[&_input]:font-mono [&_input]:text-lg [&_input]:tracking-widest"
        />
        <Button
          type="submit"
          className="w-full"
          loading={busy}
          disabled={!valid}
        >
          {t("Valider")}
        </Button>
      </form>
      <div className="mt-6 flex flex-wrap justify-between gap-3 text-sm">
        <button
          type="button"
          className="font-medium text-brand-700 underline-offset-4 hover:underline"
          onClick={() => {
            setRecovery((r) => !r);
            setCode("");
            setError(null);
          }}
        >
          {recovery
            ? t("Utiliser l’application")
            : t("Téléphone indisponible ? Code de secours")}
        </button>
        <button
          type="button"
          className="text-ink/55 hover:text-ink"
          onClick={onBack}
        >
          {t("← Retour")}
        </button>
      </div>
    </>
  );
}
