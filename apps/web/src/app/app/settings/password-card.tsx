"use client";

import { useState, type FormEvent } from "react";
import { Alert, Button, Card, PasswordField } from "@/components/ui";
import { ApiError, type Session } from "@/lib/api";
import { useAuth } from "@/lib/auth";

import { t } from "@/lib/i18n";
export function PasswordCard() {
  const { user, authFetch, startSession } = useAuth();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = useState<
    Partial<Record<keyof typeof form, string>>
  >({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const set =
    (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
      setForm((f) => ({ ...f, [k]: e.target.value }));
      setDone(false);
    };

  async function submit(e: FormEvent) {
    e.preventDefault();
    const local: typeof errors = {};
    if (!form.current) local.current = t("Indiquez votre mot de passe actuel.");
    if (form.next.length < 10) local.next = t("Au moins 10 caractères.");
    else if (form.next === form.current)
      local.next = t("Choisissez un mot de passe différent de l’actuel.");
    else if (form.next !== form.confirm)
      local.confirm = t("Les deux mots de passe ne correspondent pas.");
    setErrors(local);
    setError(null);
    if (Object.keys(local).length) return;

    setBusy(true);
    try {
      const session = await authFetch<Session>("/auth/change-password", {
        method: "POST",
        body: { currentPassword: form.current, newPassword: form.next },
      });
      // Every session was revoked; this one continues with the fresh tokens.
      startSession(session);
      setForm({ current: "", next: "", confirm: "" });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === "wrong_password")
        setErrors({ current: t("Mot de passe actuel incorrect.") });
      else if (err instanceof ApiError && err.issues.length)
        setErrors({ next: t(err.issues[0].message) });
      else if (err instanceof ApiError && err.status === 429)
        setError(t("Trop de tentatives. Patientez une minute."));
      else
        setError(
          err instanceof Error ? err.message : t("Une erreur est survenue."),
        );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("Mot de passe")}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <input
          type="email"
          name="username"
          autoComplete="username"
          value={user?.email ?? ""}
          readOnly
          hidden
        />
        <PasswordField
          label={t("Mot de passe actuel")}
          autoComplete="current-password"
          value={form.current}
          onChange={set("current")}
          error={errors.current}
        />
        <PasswordField
          label={t("Nouveau mot de passe")}
          autoComplete="new-password"
          value={form.next}
          onChange={set("next")}
          error={errors.next}
          hint={t("Au moins 10 caractères.")}
        />
        <PasswordField
          label={t("Confirmez le nouveau mot de passe")}
          autoComplete="new-password"
          value={form.confirm}
          onChange={set("confirm")}
          error={errors.confirm}
        />
        {error && <Alert>{error}</Alert>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" loading={busy}>
            {t("Changer le mot de passe")}
          </Button>
          {done && (
            <span className="text-sm text-brand-700" aria-live="polite">
              {t(
                "Mot de passe changé. Vos autres appareils ont été déconnectés.",
              )}
            </span>
          )}
        </div>
      </form>
    </Card>
  );
}
