"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { MfaStep } from "@/components/mfa-step";
import { Alert, Button, PasswordField, TextField } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

import { t } from "@/lib/i18n";
export function LoginForm() {
  const { status, login } = useAuth();
  const router = useRouter();
  // Where to go after signing in, e.g. back to an invitation. Same-site paths only.
  const nextParam = useSearchParams().get("next");
  const next =
    nextParam?.startsWith("/") && !nextParam.startsWith("//")
      ? nextParam
      : "/app";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);

  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, router, next]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const challenge = await login(email, password);
      if (challenge) {
        setMfaToken(challenge.mfaToken);
        setSubmitting(false);
      }
    } catch (err) {
      setSubmitting(false);
      if (err instanceof ApiError && err.status === 401)
        setError(t("E-mail ou mot de passe incorrect."));
      else if (err instanceof ApiError && err.status === 429)
        setError(
          t("Trop de tentatives. Patientez une minute avant de réessayer."),
        );
      else
        setError(
          err instanceof Error ? err.message : t("Une erreur est survenue."),
        );
    }
  }

  if (mfaToken) {
    return (
      <MfaStep
        mfaToken={mfaToken}
        onBack={() => {
          setMfaToken(null);
          setPassword("");
        }}
      />
    );
  }

  return (
    <>
      <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
        {t("Bon retour")}
      </h2>
      <p className="mt-2 text-ink/60">
        {t("Connectez-vous pour retrouver vos patients et vos comptes rendus.")}
      </p>

      <form onSubmit={onSubmit} className="mt-8 space-y-5" noValidate>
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
        <PasswordField
          label={t("Mot de passe")}
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="-mt-2 text-end">
          <Link
            href="/forgot-password"
            className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline"
          >
            {t("Mot de passe oublié ?")}
          </Link>
        </div>
        <Button
          type="submit"
          className="w-full"
          loading={submitting}
          disabled={!email || !password}
        >
          {t("Se connecter")}
        </Button>
      </form>

      <p className="mt-8 text-center text-sm text-ink/60">
        {t("Pas encore de compte ?")}{" "}
        <Link
          href="/register"
          className="font-medium text-brand-700 underline-offset-4 hover:underline"
        >
          {t("Créer un compte")}
        </Link>
      </p>
    </>
  );
}
