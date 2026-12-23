"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  ButtonLink,
  PageSpinner,
  PasswordField,
} from "@/components/ui";
import { MfaStep } from "@/components/mfa-step";
import {
  ApiError,
  apiFetch,
  isChallenge,
  type MfaChallenge,
  type Session,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";

import { t } from "@/lib/i18n";
export function ResetPasswordForm() {
  const { token } = useParams<{ token: string }>();
  const welcome = useSearchParams().get("welcome") === "1";
  const { startSession } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState<string | null>(null);
  const [unusable, setUnusable] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>(
    {},
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ email: string }>(
      `/auth/reset-password/${encodeURIComponent(token)}`,
    )
      .then((r) => setEmail(r.email))
      .catch((err) =>
        setUnusable(
          err instanceof ApiError && err.status === 410
            ? err.message
            : t(
                "Ce lien n’est pas valide. Vérifiez qu’il a été copié en entier, ou demandez-en un nouveau.",
              ),
        ),
      );
  }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const local: typeof errors = {};
    if (password.length < 10) local.password = t("Au moins 10 caractères.");
    else if (password !== confirm)
      local.confirm = t("Les deux mots de passe ne correspondent pas.");
    setErrors(local);
    if (local.password || local.confirm) return;

    setBusy(true);
    setError(null);
    try {
      const result = await apiFetch<Session | MfaChallenge>(
        "/auth/reset-password",
        { method: "POST", body: { token, password } },
      );
      if (isChallenge(result)) {
        setMfaToken(result.mfaToken);
        setBusy(false);
        return;
      }
      startSession(result);
      router.replace("/app");
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && (err.status === 410 || err.status === 409))
        setUnusable(err.message);
      else if (err instanceof ApiError && err.issues.length)
        setErrors({ password: t(err.issues[0].message) });
      else
        setError(
          err instanceof Error ? err.message : t("Une erreur est survenue."),
        );
    }
  }

  if (mfaToken) {
    return (
      <>
        <p className="mb-6 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
          {t("Mot de passe modifié.")}
        </p>
        <MfaStep
          mfaToken={mfaToken}
          onBack={() => router.replace("/login")}
          onDone={() => router.replace("/app")}
        />
      </>
    );
  }

  if (unusable) {
    return (
      <>
        <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
          {t("Lien indisponible")}
        </h2>
        <p className="mt-3 text-ink/65">{unusable}</p>
        <ButtonLink href="/forgot-password" className="mt-8">
          {t("Demander un nouveau lien")}
        </ButtonLink>
      </>
    );
  }
  if (!email) return <PageSpinner />;

  return (
    <>
      <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
        {welcome ? t("Bienvenue sur Taqrir") : t("Nouveau mot de passe")}
      </h2>
      <p className="mt-2 text-ink/60">
        {welcome
          ? t("Choisissez le mot de passe du compte")
          : t("Pour le compte")}{" "}
        <span className="font-medium text-ink">{email}</span>
        {welcome
          ? t(". Ensuite, confirmez votre numéro de mobile pour démarrer.")
          : t(". Vos autres sessions seront déconnectées.")}
      </p>
      <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}
        {/* Lets password managers save the new password under the right account. */}
        <input
          type="email"
          name="username"
          autoComplete="username"
          value={email}
          readOnly
          hidden
        />
        <PasswordField
          label={welcome ? t("Mot de passe") : t("Nouveau mot de passe")}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          hint={t("Au moins 10 caractères.")}
          required
        />
        <PasswordField
          label={t("Confirmez le mot de passe")}
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={errors.confirm}
          required
        />
        <Button type="submit" className="w-full" loading={busy}>
          {t("Enregistrer et me connecter")}
        </Button>
      </form>
    </>
  );
}
