"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { RecoveryCodes, TwoFactorSetup } from "@/components/two-factor-setup";
import {
  Alert,
  Button,
  Card,
  PasswordField,
  Spinner,
  TextField,
} from "@/components/ui";
import { ApiError, type TwoFactorStatus } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/labels";

import { t } from "@/lib/i18n";
type Mode = "idle" | "setup" | "codes" | "disable";

export function SecurityCard() {
  const { user, authFetch, reloadUser } = useAuth();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [mode, setMode] = useState<Mode>("idle");
  const [fresh, setFresh] = useState<string[] | null>(null);

  const fetchStatus = useCallback(
    () => authFetch<TwoFactorStatus>("/auth/2fa"),
    [authFetch],
  );
  const refresh = useCallback(
    () => fetchStatus().then(setStatus),
    [fetchStatus],
  );

  useEffect(() => {
    let cancelled = false;
    fetchStatus()
      .then((s) => !cancelled && setStatus(s))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [fetchStatus]);

  const done = () => {
    setMode("idle");
    setFresh(null);
    void refresh();
  };

  return (
    <Card
      title={
        <span id="securite" className="scroll-mt-28">
          {t("Sécurité du compte")}
        </span>
      }
    >
      <div className="space-y-5">
        {user && (
          <EmailStatus verified={!!user.emailVerifiedAt} email={user.email} />
        )}

        <div className="border-t border-sand-200 pt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-medium text-ink">
              {t("Double authentification")}
            </h3>
            {status && mode === "idle" && !fresh && (
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-medium ${status.enabled ? "bg-brand-50 text-brand-700" : "bg-sand-100 text-ink/60"}`}
              >
                {status.enabled ? t("Activée") : t("Désactivée")}
              </span>
            )}
          </div>
          {!status ? (
            <Spinner className="mt-3 text-brand-700" />
          ) : mode === "setup" ? (
            <div className="mt-4">
              <TwoFactorSetup onDone={done} onCancel={() => setMode("idle")} />
            </div>
          ) : fresh ? (
            <div className="mt-4">
              <RecoveryCodes
                codes={fresh}
                intro={t(
                  "Vos nouveaux codes de secours. Les anciens ne fonctionnent plus.",
                )}
                onDone={done}
              />
            </div>
          ) : mode === "codes" ? (
            <PasswordConfirm
              label={t("Créer de nouveaux codes")}
              onCancel={() => setMode("idle")}
              onSubmit={async (password) =>
                setFresh(
                  (
                    await authFetch<{ recoveryCodes: string[] }>(
                      "/auth/2fa/recovery-codes",
                      { method: "POST", body: { password } },
                    )
                  ).recoveryCodes,
                )
              }
            />
          ) : mode === "disable" ? (
            <DisableForm
              onCancel={() => setMode("idle")}
              onSubmit={async (password, code) => {
                await authFetch("/auth/2fa/disable", {
                  method: "POST",
                  body: { password, code },
                });
                await reloadUser();
                done();
              }}
            />
          ) : status.enabled ? (
            <>
              <p className="mt-2 text-sm text-ink/65">
                {t(
                  "Un code de votre application est demandé à chaque connexion",
                )}
                {status.enabledAt &&
                  t(" (activée le {0})", {
                    0: formatDateTime(status.enabledAt),
                  })}
                .
              </p>
              <p
                className={`mt-1 text-sm ${status.recoveryCodesLeft <= 3 ? "text-clay-500" : "text-ink/55"}`}
              >
                {status.recoveryCodesLeft} {t("code")}
                {status.recoveryCodesLeft > 1 ? "s" : ""}{" "}
                {t("de secours restant")}
                {status.recoveryCodesLeft > 1 ? "s" : ""}.
              </p>
              {status.requiredBy.length > 0 && (
                <p className="mt-1 text-sm text-ink/55">
                  {t("Obligatoire dans :")}{" "}
                  {status.requiredBy.map((o) => o.name).join(", ")}.
                </p>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  className="h-9"
                  onClick={() => setMode("codes")}
                >
                  {t("Nouveaux codes de secours")}
                </Button>
                {status.requiredBy.length === 0 && (
                  <Button
                    variant="ghost"
                    className="h-9 text-clay-500 hover:bg-clay-500/10"
                    onClick={() => setMode("disable")}
                  >
                    {t("Désactiver")}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="mt-2 text-sm text-ink/65">
                {t(
                  "En plus du mot de passe, un code à 6 chiffres affiché sur votre téléphone est demandé à la connexion. Recommandé : vos comptes donnent accès à des données de santé.",
                )}
              </p>
              <Button className="mt-4 h-9" onClick={() => setMode("setup")}>
                {t("Activer")}
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

export function EmailStatus({
  verified,
  email,
}: {
  verified: boolean;
  email: string;
}) {
  const { authFetch } = useAuth();
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function resend() {
    setBusy(true);
    try {
      const { result } = await authFetch<{ result: string }>(
        "/auth/verify-email/resend",
        { method: "POST" },
      );
      setSent(
        result === "sent"
          ? t("Lien envoyé à {0}.", { 0: email })
          : result === "too_soon"
            ? t(
                "Un lien vient d’être envoyé : patientez une minute avant d’en redemander un.",
              )
            : result === "already_verified"
              ? t("Adresse déjà confirmée : rechargez la page.")
              : t("L’e-mail n’a pas pu être envoyé. Réessayez plus tard."),
      );
    } catch (err) {
      setSent(
        err instanceof ApiError && err.status === 429
          ? t("Trop de demandes : patientez une minute.")
          : t("Une erreur est survenue."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium text-ink">{t("Adresse e-mail")}</h3>
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-medium ${verified ? "bg-brand-50 text-brand-700" : "bg-amber-100 text-amber-800"}`}
        >
          {verified ? t("Confirmée") : t("À confirmer")}
        </span>
      </div>
      <p className="mt-2 text-sm text-ink/65">{email}</p>
      {!verified && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            variant="secondary"
            className="h-9"
            loading={busy}
            onClick={() => void resend()}
          >
            {t("Renvoyer le lien")}
          </Button>
          {sent && <p className="text-sm text-ink/60">{sent}</p>}
        </div>
      )}
    </div>
  );
}

function PasswordConfirm({
  label,
  onSubmit,
  onCancel,
}: {
  label: string;
  onSubmit: (password: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(password);
    } catch (err) {
      setError(
        err instanceof ApiError && err.code === "wrong_password"
          ? t("Mot de passe incorrect.")
          : err instanceof Error
            ? err.message
            : t("Une erreur est survenue."),
      );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <PasswordField
        label={t("Votre mot de passe")}
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoFocus
      />
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button
          type="submit"
          className="h-9"
          loading={busy}
          disabled={!password}
        >
          {label}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-9"
          onClick={onCancel}
        >
          {t("Annuler")}
        </Button>
      </div>
    </form>
  );
}

function DisableForm({
  onSubmit,
  onCancel,
}: {
  onSubmit: (password: string, code: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(password, code.trim());
    } catch (err) {
      const c = err instanceof ApiError ? err.code : undefined;
      setError(
        c === "wrong_password"
          ? t("Mot de passe incorrect.")
          : c === "invalid_code"
            ? t("Code incorrect.")
            : err instanceof Error
              ? err.message
              : t("Une erreur est survenue."),
      );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <p className="text-sm text-ink/65">
        {t("Votre compte ne sera plus protégé que par le mot de passe.")}
      </p>
      <PasswordField
        label={t("Votre mot de passe")}
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        autoFocus
      />
      <TextField
        label={t("Code de l’application (ou code de secours)")}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        autoComplete="one-time-code"
        className="max-w-56 [&_input]:font-mono"
      />
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button
          type="submit"
          className="h-9 bg-clay-500 hover:bg-clay-500/90"
          loading={busy}
          disabled={!password || code.trim().length < 6}
        >
          {t("Désactiver")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-9"
          onClick={onCancel}
        >
          {t("Annuler")}
        </Button>
      </div>
    </form>
  );
}
