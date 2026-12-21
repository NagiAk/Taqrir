"use client";

import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, Spinner, TextField } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

import { t } from "@/lib/i18n";
export function TwoFactorSetup({
  onDone,
  onCancel,
}: {
  onDone: () => void;
  onCancel?: () => void;
}) {
  const { authFetch, reloadUser } = useAuth();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(
    null,
  );
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    authFetch<{ secret: string; otpauthUrl: string }>("/auth/2fa/setup", {
      method: "POST",
    })
      .then(async (s) => {
        const qr = await QRCode.toDataURL(s.otpauthUrl, {
          margin: 1,
          width: 220,
          color: { dark: "#24312e" },
        });
        if (!cancelled) setSetup({ secret: s.secret, qr });
      })
      .catch(
        (err) =>
          !cancelled &&
          setError(
            err instanceof Error ? err.message : t("Une erreur est survenue."),
          ),
      );
    return () => {
      cancelled = true;
    };
  }, [authFetch]);

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch<{ recoveryCodes: string[] }>(
        "/auth/2fa/enable",
        { method: "POST", body: { code: code.replace(/\s/g, "") } },
      );
      setCodes(res.recoveryCodes);
    } catch (err) {
      setCode("");
      setError(
        err instanceof ApiError && err.code === "invalid_code"
          ? err.message
          : err instanceof Error
            ? err.message
            : t("Une erreur est survenue."),
      );
    } finally {
      setBusy(false);
    }
  }

  if (codes) {
    return (
      <RecoveryCodes
        codes={codes}
        intro={t(
          "La double authentification est activée. Si vous perdez votre téléphone, ces codes de secours sont le seul moyen d’entrer dans votre compte : gardez-les hors de ce téléphone (imprimés, ou dans un gestionnaire de mots de passe).",
        )}
        onDone={() => void reloadUser().then(onDone)}
      />
    );
  }

  if (!setup)
    return error ? (
      <Alert>{error}</Alert>
    ) : (
      <Spinner className="text-brand-700" />
    );

  return (
    <form onSubmit={confirm} className="space-y-4">
      <ol className="list-decimal space-y-1 ps-5 text-sm text-ink/70">
        <li>
          {t(
            "Installez une application d’authentification sur votre téléphone (Google Authenticator, Microsoft Authenticator…).",
          )}
        </li>
        <li>{t("Scannez ce QR code avec l’application.")}</li>
        <li>{t("Saisissez le code à 6 chiffres qu’elle affiche.")}</li>
      </ol>
      <div className="flex flex-wrap items-center gap-5">
        {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
        <img
          src={setup.qr}
          alt={t("QR code à scanner avec l’application d’authentification")}
          width={176}
          height={176}
          className="rounded-xl border border-sand-200"
        />
        <div className="min-w-0 flex-1 text-sm">
          <p className="text-ink/60">
            {t("Impossible de scanner ? Saisissez cette clé :")}
          </p>
          <p className="mt-1 select-all break-all font-mono text-ink">
            {setup.secret.match(/.{1,4}/g)?.join(" ")}
          </p>
        </div>
      </div>
      <TextField
        label={t("Code affiché dans l’application")}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="123 456"
        maxLength={7}
        className="max-w-48 [&_input]:font-mono [&_input]:text-lg [&_input]:tracking-widest"
      />
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <Button
          type="submit"
          loading={busy}
          disabled={!/^\d{6}$/.test(code.replace(/\s/g, ""))}
        >
          {t("Activer")}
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

export function RecoveryCodes({
  codes,
  intro,
  onDone,
}: {
  codes: string[];
  intro: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = t(
    "Codes de secours Taqrir (chacun ne sert qu’une fois)\n\n{0}\n",
    { 0: codes.join("\n") },
  );
  const [url] = useState(() =>
    URL.createObjectURL(new Blob([text], { type: "text/plain" })),
  );
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink/70">{intro}</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-xl bg-sand-50 p-4 font-mono text-[15px] text-ink">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          className="h-9"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(() => setCopied(true))
          }
        >
          {copied ? t("Copié") : t("Copier")}
        </Button>
        <a
          href={url}
          download="taqrir-codes-de-secours.txt"
          className="inline-flex h-9 items-center rounded-xl border border-sand-200 bg-white px-4 text-sm font-medium text-ink hover:bg-sand-100"
        >
          {t("Télécharger")}
        </a>
        <Button type="button" className="h-9" onClick={onDone}>
          {t("J’ai mis mes codes de côté")}
        </Button>
      </div>
    </div>
  );
}
