"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ShareDialog } from "@/components/share-dialog";
import { Alert, Button, Card } from "@/components/ui";
import type { PatientDetail } from "@/lib/api";
import type { useAuth } from "@/lib/auth";
import { CONSENTS, formatDate, formatDateTime } from "@/lib/labels";
import { STATUS_LABELS, STATUS_TONES, type Share } from "@/lib/shares";

import { t } from "@/lib/i18n";
type Fetch = ReturnType<typeof useAuth>["authFetch"];
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function SharesCard({
  patient,
  authFetch,
  onSigned,
}: {
  patient: PatientDetail;
  authFetch: Fetch;
  onSigned: () => void;
}) {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const load = useCallback(
    () => authFetch<Share[]>(`/shares?patientId=${patient.id}`),
    [authFetch, patient.id],
  );
  const signedCount = shares?.filter((s) => s.status === "signed").length ?? 0;

  useEffect(() => {
    let cancelled = false;
    load()
      .then((s) => !cancelled && setShares(s))
      .catch((err) => !cancelled && setError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [load]);

  const [seenSigned, setSeenSigned] = useState<number | null>(null);
  if (shares && seenSigned !== signedCount) {
    if (seenSigned !== null && signedCount > seenSigned) onSigned();
    setSeenSigned(signedCount);
  }

  const reload = () =>
    load().then(setShares, (err) => setError(errorText(err)));

  async function revoke(id: string) {
    if (!window.confirm(t("Retirer ce lien ? Il ne s’ouvrira plus."))) return;
    try {
      await authFetch(`/shares/${id}/revoke`, { method: "POST" });
      await reload();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const missing = CONSENTS.some((c) => !patient.consents[c.type]);

  return (
    <Card
      title={t("Partages avec la famille")}
      action={
        <button
          type="button"
          onClick={reload}
          className="text-sm font-medium text-ink/50 hover:text-ink"
        >
          {t("Actualiser")}
        </button>
      }
    >
      <p className="text-[13px] leading-relaxed text-ink/60">
        {t(
          "Liens à durée limitée, ouverts avec la date de naissance du patient. Les comptes rendus se partagent depuis leur page (« Partager avec la famille »).",
        )}
      </p>
      {missing && !patient.archived && (
        <Button
          variant="secondary"
          className="mt-3 h-9 px-3 text-[13px]"
          onClick={() => setAsking(true)}
        >
          {t("Faire signer les consentements en ligne")}
        </Button>
      )}
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {shares && shares.length > 0 && (
        <ul className="mt-4 divide-y divide-sand-100 text-[13px]">
          {shares.map((s) => (
            <li
              key={s.id}
              className="flex flex-wrap items-start justify-between gap-2 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-ink">
                  {s.kind === "report" ? (
                    <Link
                      href={`/app/sessions/${s.sessionId}/report/document`}
                      className="font-medium text-brand-700 hover:underline"
                    >
                      {t("Compte rendu")}
                      {s.sessionDate
                        ? t(" du {0}", { 0: formatDate(s.sessionDate) })
                        : ""}
                    </Link>
                  ) : s.kind === "exercises" ? (
                    <span className="font-medium">
                      {t("Exercices à la maison")}
                    </span>
                  ) : (
                    <span className="font-medium">
                      {t("Consentements :")}{" "}
                      {s.consentTypes
                        ?.map((t) => CONSENTS.find((c) => c.type === t)?.short)
                        .join(", ")}
                    </span>
                  )}
                  {s.recipient && (
                    <span className="text-ink/55">
                      {" "}
                      {t("· pour")} {s.recipient.fullName}
                    </span>
                  )}
                </p>
                <p className="mt-0.5 text-[12px] text-ink/50">
                  {s.status === "signed" && s.completedAt
                    ? t("Signé par {0} le {1}", {
                        0: s.signerName,
                        1: formatDateTime(s.completedAt),
                      })
                    : s.openCount
                      ? t("Ouvert {0} fois, dernière le {1}", {
                          0: s.openCount,
                          1: formatDateTime(s.lastOpenedAt!),
                        })
                      : t("Pas encore ouvert")}
                  {s.status === "active" &&
                    t(" · jusqu’au {0}", { 0: formatDate(s.expiresAt) })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_TONES[s.status]}`}
                >
                  {t(STATUS_LABELS[s.status])}
                </span>
                {s.status === "active" && (
                  <button
                    type="button"
                    onClick={() => revoke(s.id)}
                    className="text-[12px] font-medium text-clay-500 hover:underline"
                  >
                    {t("Retirer")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {asking && (
        <ShareDialog
          patient={patient}
          request={{ kind: "consent" }}
          authFetch={authFetch}
          onClose={() => setAsking(false)}
          onCreated={() => void reload()}
        />
      )}
    </Card>
  );
}
