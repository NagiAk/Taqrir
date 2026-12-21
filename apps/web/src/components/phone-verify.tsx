"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, TextField } from "@/components/ui";
import { ApiError, type User } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatPhone, normalizeMoroccanMobile, phoneHint } from "@/lib/phone";

import { t } from "@/lib/i18n";
type Sent = { sentTo: string; phone: string; resendInSeconds: number };

export function PhoneVerify({
  initialPhone,
  codeAlreadySent = false,
  submitLabel = t("Confirmer"),
  onVerified,
  onCancel,
}: {
  initialPhone: string | null;
  codeAlreadySent?: boolean;
  submitLabel?: string;
  onVerified: (user: User, startedTrial: boolean) => void;
  onCancel?: () => void;
}) {
  const { authFetch } = useAuth();
  const [phone, setPhone] = useState(formatPhone(initialPhone));
  const [sent, setSent] = useState<Sent | null>(
    codeAlreadySent && initialPhone
      ? {
          phone: initialPhone,
          sentTo: formatPhone(initialPhone),
          resendInSeconds: 60,
        }
      : null,
  );
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(codeAlreadySent ? 60 : 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  async function send(target: string | null) {
    setError(null);
    setPhoneError(null);
    if (target !== null && !normalizeMoroccanMobile(target)) {
      setPhoneError(phoneHint());
      return;
    }
    setBusy(true);
    try {
      const res = await authFetch<Sent>("/auth/phone", {
        method: "POST",
        body: target === null ? {} : { phone: target },
      });
      setSent(res);
      setCode("");
      setWait(res.resendInSeconds);
    } catch (err) {
      if (err instanceof ApiError && err.code === "too_soon") {
        const retry = Number(err.data?.retryAfter) || 30;
        setWait(retry);
      }
      if (
        err instanceof ApiError &&
        (err.code === "invalid_phone" ||
          err.code === "phone_in_use" ||
          err.issues.length)
      ) {
        setPhoneError(err.issues[0]?.message ?? err.message);
        setSent(null);
      } else {
        setError(err instanceof Error ? err.message : t("Envoi impossible."));
      }
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch<{ user: User; startedTrial: boolean }>(
        "/auth/phone/verify",
        { method: "POST", body: { code: code.trim() } },
      );
      onVerified(res.user, res.startedTrial);
    } catch (err) {
      setError(
        err instanceof ApiError && err.issues.length
          ? err.issues[0].message
          : err instanceof Error
            ? err.message
            : t("Vérification impossible."),
      );
      setBusy(false);
    }
  }

  if (!sent) {
    return (
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send(phone);
        }}
      >
        <TextField
          label={t("Numéro de mobile")}
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          placeholder="06 12 34 56 78"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            setPhoneError(null);
          }}
          error={phoneError ?? undefined}
          hint={phoneHint()}
        />
        {error && <Alert>{error}</Alert>}
        <div className="flex gap-2">
          <Button type="submit" loading={busy} disabled={wait > 0}>
            {wait > 0
              ? t("Recevoir le code ({0} s)", { 0: wait })
              : t("Recevoir le code")}
          </Button>
          {onCancel && (
            <Button type="button" variant="ghost" onClick={onCancel}>
              {t("Annuler")}
            </Button>
          )}
        </div>
      </form>
    );
  }

  return (
    <form className="space-y-4" onSubmit={verify}>
      <p className="text-sm text-ink/65">
        {t("Code envoyé par SMS au")}{" "}
        <span className="font-medium text-ink">{formatPhone(sent.phone)}</span>
        {t(". Il expire dans 10 minutes.")}
      </p>
      <TextField
        label={t("Code à 6 chiffres")}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        className="max-w-48 [&_input]:font-mono [&_input]:text-lg [&_input]:tracking-[0.3em]"
        autoFocus
      />
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button type="submit" loading={busy} disabled={code.length !== 6}>
          {submitLabel}
        </Button>
        <button
          type="button"
          className="text-sm font-medium text-brand-700 hover:underline disabled:text-ink/40 disabled:no-underline"
          disabled={wait > 0 || busy}
          onClick={() => void send(sent.phone)}
        >
          {wait > 0
            ? t("Renvoyer le code ({0} s)", { 0: wait })
            : t("Renvoyer le code")}
        </button>
        <button
          type="button"
          className="text-sm font-medium text-ink/55 hover:text-ink"
          onClick={() => {
            setSent(null);
            setError(null);
          }}
        >
          {t("Changer de numéro")}
        </button>
        {onCancel && (
          <button
            type="button"
            className="text-sm font-medium text-ink/55 hover:text-ink"
            onClick={onCancel}
          >
            {t("Annuler")}
          </button>
        )}
      </div>
    </form>
  );
}
