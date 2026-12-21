"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui";
import { t } from "@/lib/i18n";
import { reportError } from "@/lib/report-error";

export function ErrorScreen({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => reportError(error), [error]);
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="font-display text-3xl font-medium tracking-tight text-ink">
        {t("Cette page a rencontré un problème.")}
      </h1>
      <p className="mt-3 text-ink/60">
        {t(
          "L’équipe Taqrir en est prévenue. Ce que vous aviez enregistré est conservé.",
        )}
      </p>
      <Button className="mt-6" onClick={() => retry()}>
        {t("Réessayer")}
      </Button>
    </div>
  );
}
