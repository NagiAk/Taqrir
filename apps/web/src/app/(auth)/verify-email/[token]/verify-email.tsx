"use client";

import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ButtonLink, PageSpinner } from "@/components/ui";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";

import { t } from "@/lib/i18n";
type Result =
  | { kind: "ok"; email: string; already: boolean }
  | { kind: "error"; message: string };

export function VerifyEmail() {
  const { token } = useParams<{ token: string }>();
  const { status, reloadUser } = useAuth();
  const [result, setResult] = useState<Result | null>(null);
  // The link is used once even with React's double effects in development.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    apiFetch<{ email: string; alreadyVerified: boolean }>(
      "/auth/verify-email",
      { method: "POST", body: { token } },
    )
      .then((r) =>
        setResult({ kind: "ok", email: r.email, already: r.alreadyVerified }),
      )
      .catch((err) =>
        setResult({
          kind: "error",
          message:
            err instanceof ApiError && err.status === 404
              ? t(
                  "Ce lien n’est pas valide. Vérifiez qu’il a été copié en entier.",
                )
              : err instanceof Error
                ? err.message
                : t("Une erreur est survenue."),
        }),
      );
  }, [token]);

  useEffect(() => {
    if (result?.kind === "ok" && status === "authenticated")
      void reloadUser().catch(() => {});
  }, [result, status, reloadUser]);

  if (!result) return <PageSpinner />;
  const next = status === "authenticated" ? "/app" : "/login";

  if (result.kind === "error") {
    return (
      <>
        <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
          {t("Lien indisponible")}
        </h2>
        <p className="mt-3 text-ink/65">{result.message}</p>
        <p className="mt-2 text-sm text-ink/55">
          {t(
            "Vous pouvez demander un nouveau lien depuis le bandeau affiché dans votre compte.",
          )}
        </p>
        <ButtonLink href={next} className="mt-8">
          {status === "authenticated"
            ? t("Retour à l’accueil")
            : t("Se connecter")}
        </ButtonLink>
      </>
    );
  }
  return (
    <>
      <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
        {t("Adresse confirmée")}
      </h2>
      <p className="mt-3 text-ink/65">
        {result.already
          ? t("Cette adresse était déjà confirmée : ")
          : t("Merci ! ")}
        <span className="font-medium text-ink">{result.email}</span>{" "}
        {t("est bien la vôtre.")}
      </p>
      <ButtonLink href={next} className="mt-8">
        {status === "authenticated" ? t("Continuer") : t("Se connecter")}
      </ButtonLink>
    </>
  );
}
