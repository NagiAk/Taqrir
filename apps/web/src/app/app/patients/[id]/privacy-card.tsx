"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, Spinner, TextField } from "@/components/ui";
import type { PatientDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/labels";
import {
  actionLabel,
  isRead,
  type AccessLogEntry,
  type EraseResult,
} from "@/lib/privacy";

import { t } from "@/lib/i18n";
type Fetch = ReturnType<typeof useAuth>["authFetch"];
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function PrivacyCard({
  patient,
  authFetch,
  canErase,
}: {
  patient: PatientDetail;
  authFetch: Fetch;
  canErase: boolean;
}) {
  const [exporting, setExporting] = useState(false);
  const [log, setLog] = useState<AccessLogEntry[] | "loading" | null>(null);
  const [erasing, setErasing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setExporting(true);
    setError(null);
    try {
      const res = await authFetch<Response>(
        `/privacy/patients/${patient.id}/export`,
        { responseType: "response" },
      );
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const slug = `${patient.lastName}-${patient.firstName}`
        .normalize("NFD")
        .replace(/[^\w-]+/g, "")
        .toLowerCase();
      a.download = `dossier-${slug}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setExporting(false);
    }
  }

  function toggleLog() {
    if (log) return setLog(null);
    setLog("loading");
    authFetch<AccessLogEntry[]>(`/privacy/patients/${patient.id}/access-log`)
      .then(setLog)
      .catch((err) => {
        setLog(null);
        setError(errorText(err));
      });
  }

  return (
    <Card title={t("Données personnelles")}>
      <p className="text-[13px] leading-relaxed text-ink/60">
        {t(
          "Loi 09-08 : le patient (ou ses parents) peut demander une copie de son dossier ou sa suppression.",
        )}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          variant="secondary"
          className="h-9 px-3 text-[13px]"
          loading={exporting}
          onClick={download}
        >
          {t("Exporter le dossier")}
        </Button>
        <Button
          variant="ghost"
          className="h-9 px-3 text-[13px]"
          onClick={toggleLog}
        >
          {log ? t("Masquer le journal") : t("Journal des accès")}
        </Button>
      </div>
      <p className="mt-2 text-[12px] text-ink/45">
        {t(
          "Fichier JSON lisible : identité, consentements, bilans et réponses, comptes rendus, transcriptions, suivi, rendez-vous.",
        )}
      </p>

      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {log === "loading" && (
        <div className="mt-4 flex justify-center">
          <Spinner />
        </div>
      )}
      {Array.isArray(log) && <AccessLog entries={log} />}

      {canErase && (
        <div className="mt-5 border-t border-sand-100 pt-4">
          {!patient.archived ? (
            <p className="text-[12px] text-ink/50">
              {t(
                "Pour supprimer définitivement ce dossier, archivez-le d’abord.",
              )}
            </p>
          ) : erasing ? (
            <EraseForm
              patient={patient}
              authFetch={authFetch}
              onCancel={() => setErasing(false)}
            />
          ) : (
            <button
              type="button"
              onClick={() => setErasing(true)}
              className="text-[13px] font-medium text-clay-500 hover:underline"
            >
              {t("Supprimer définitivement…")}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

function AccessLog({ entries }: { entries: AccessLogEntry[] }) {
  if (!entries.length)
    return (
      <p className="mt-4 text-[13px] text-ink/50">{t("Aucune entrée.")}</p>
    );
  return (
    <ol className="mt-4 max-h-80 space-y-2 overflow-y-auto pe-1 text-[13px]">
      {entries.map((e, i) => (
        <li key={i} className="flex gap-3">
          <span className="w-32 shrink-0 tabular-nums text-ink/45">
            {formatDateTime(e.at)}
          </span>
          <span className={isRead(e.action) ? "text-ink/60" : "text-ink"}>
            {actionLabel(e.action)}
            <span className="text-ink/45">
              {" "}
              · {e.user ?? t("système")}
              {e.byTaqrirTeam && t(" (par l’équipe Taqrir)")}
            </span>
          </span>
        </li>
      ))}
      {entries.length === 500 && (
        <li className="text-ink/45">{t("Les 500 dernières entrées.")}</li>
      )}
    </ol>
  );
}

function EraseForm({
  patient,
  authFetch,
  onCancel,
}: {
  patient: PatientDetail;
  authFetch: Fetch;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authFetch<EraseResult>(`/privacy/patients/${patient.id}/erase`, {
        method: "POST",
        body: { confirmLastName: confirm },
      });
      router.replace("/app/patients?erased=1");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-xl border border-clay-500/30 bg-clay-500/5 p-4"
    >
      <p className="text-[13px] font-medium text-ink">
        {t("Suppression définitive")}
      </p>
      <p className="mt-1 text-[13px] leading-relaxed text-ink/70">
        {t("Tout le dossier de")} {patient.firstName} {patient.lastName}{" "}
        {t(
          "sera effacé : identité, parents, consentements, bilans, comptes rendus, enregistrements audio, suivi et rendez-vous.",
        )}{" "}
        <strong>{t("Impossible à annuler.")}</strong>{" "}
        {t(
          "Exportez-le d’abord si le patient en demande une copie. Le journal d’audit garde la trace de la suppression, sans le contenu.",
        )}
      </p>
      <div className="mt-3">
        <TextField
          label={t("Tapez le nom de famille ({0}) pour confirmer", {
            0: patient.lastName,
          })}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="off"
          required
        />
      </div>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("Annuler")}
        </Button>
        <Button
          type="submit"
          loading={busy}
          disabled={!confirm.trim()}
          className="bg-clay-500 hover:bg-clay-500/90"
        >
          {t("Supprimer définitivement")}
        </Button>
      </div>
    </form>
  );
}
