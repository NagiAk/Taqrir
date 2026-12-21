"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  downloadReportWord,
  PrintedReport,
  type ReportDocData,
} from "@/components/printed-report";
import { Button, PageSpinner } from "@/components/ui";
import {
  ApiError,
  type PatientDetail,
  type Report,
  type SessionDetail,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ShareDialog } from "@/components/share-dialog";

import { t } from "@/lib/i18n";
export function ReportDocument() {
  const { id } = useParams<{ id: string }>();
  const { user, org, authFetch } = useAuth();
  const [data, setData] = useState<{
    session: SessionDetail;
    report: Report;
    patient: PatientDetail;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      const [session, report] = await Promise.all([
        authFetch<SessionDetail>(`/sessions/${id}`),
        authFetch<Report>(`/sessions/${id}/report`),
      ]);
      const patient = await authFetch<PatientDetail>(
        `/patients/${session.patient.id}`,
      );
      if (!cancelled) setData({ session, report, patient });
    })().catch((err) => {
      if (cancelled) return;
      setError(
        err instanceof ApiError && err.code === "report_not_found"
          ? t("Cette séance n’a pas encore de compte rendu.")
          : t("Impossible de charger le document."),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [id, user, authFetch]);

  if (error) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-ink/70">{error}</p>
        <Link
          href={`/app/sessions/${id}/report`}
          className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline"
        >
          {t("← Compte rendu")}
        </Link>
      </div>
    );
  }
  if (!data || !user) return <PageSpinner />;

  const { session, report, patient } = data;
  const finalized = report.status !== "draft";
  const doc: ReportDocData = {
    language: report.language,
    finalized,
    madeAt: report.finalizedAt ?? report.updatedAt,
    clinic: {
      name: org?.name ?? "",
      address: org?.address ?? null,
      city: org?.city ?? null,
      phone: org?.phone ?? null,
      email: org?.email ?? null,
    },
    signer: report.finalizedBy ?? session.practitioner,
    patient: {
      firstName: patient.firstName,
      lastName: patient.lastName,
      birthDate: patient.birthDate,
    },
    session: {
      kind: session.kind,
      templateTitle: session.template.title,
      date: session.occurredAt ?? session.createdAt,
      spokenLanguages: session.spokenLanguages,
    },
    sections: report.sections.map((s) => ({
      key: s.key,
      title: s.title,
      doc: s.doc,
    })),
  };

  async function downloadWord() {
    setExporting(true);
    setExportError(null);
    try {
      await downloadReportWord(doc);
    } catch {
      setExportError(t("Le fichier Word n’a pas pu être créé. Réessayez."));
    } finally {
      setExporting(false);
    }
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link
          href={`/app/sessions/${id}/report`}
          className="text-sm font-medium text-ink/55 hover:text-ink"
        >
          {t("← Compte rendu")}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          {!finalized && (
            <span className="text-sm text-amber-800">
              {t("Brouillon : finalisez le compte rendu avant de l’envoyer.")}
            </span>
          )}
          {exportError && (
            <span className="text-sm text-clay-500">{exportError}</span>
          )}
          {finalized && org?.role !== "assistant" && (
            <Button variant="secondary" onClick={() => setSharing(true)}>
              {t("Partager avec la famille")}
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={downloadWord}
            disabled={exporting}
          >
            {exporting ? t("Création…") : t("Télécharger en Word")}
          </Button>
          <Button onClick={() => window.print()}>
            {t("Imprimer / Enregistrer en PDF")}
          </Button>
        </div>
      </div>

      <PrintedReport data={doc} />

      {sharing && (
        <ShareDialog
          patient={patient}
          request={{ kind: "report", sessionId: session.id }}
          authFetch={authFetch}
          onClose={() => setSharing(false)}
        />
      )}
    </>
  );
}
