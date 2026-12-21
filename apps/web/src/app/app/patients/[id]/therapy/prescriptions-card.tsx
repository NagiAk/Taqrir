"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Alert, Button, Card, TextAreaField, TextField } from "@/components/ui";
import type { useAuth } from "@/lib/auth";
import { t, tn } from "@/lib/i18n";
import { formatDate } from "@/lib/labels";
import {
  moroccoDay,
  type Prescription,
  type PrescriptionList,
} from "@/lib/therapy";

type Fetch = ReturnType<typeof useAuth>["authFetch"];
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");
const day = (d: string) => formatDate(`${d}T12:00:00Z`);

export function PrescriptionsCard({
  patientId,
  data,
  canWrite,
  authFetch,
  onChange,
}: {
  patientId: string;
  data: PrescriptionList;
  canWrite: boolean;
  authFetch: Fetch;
  onChange: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<Prescription | "new" | null>(null);
  const [showOld, setShowOld] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = data.prescriptions.filter((p) => !p.closedAt);
  const closed = data.prescriptions.filter((p) => p.closedAt);

  async function setClosed(p: Prescription, value: boolean) {
    setError(null);
    try {
      await authFetch(`/therapy/prescriptions/${p.id}`, {
        method: "PATCH",
        body: { closed: value },
      });
      await onChange();
    } catch (err) {
      setError(errorText(err));
    }
  }

  const row = (p: Prescription) => (
    <PrescriptionRow
      key={p.id}
      p={p}
      patientId={patientId}
      actions={
        canWrite && (
          <>
            <button
              type="button"
              onClick={() => setEditing(p)}
              className="font-medium text-ink/55 hover:text-ink"
            >
              {t("Modifier")}
            </button>
            <button
              type="button"
              onClick={() => setClosed(p, !p.closedAt)}
              className="font-medium text-ink/55 hover:text-ink"
            >
              {p.closedAt ? t("Rouvrir") : t("Clore")}
            </button>
          </>
        )
      }
    />
  );

  return (
    <Card
      title={t("Prescriptions médicales")}
      action={
        canWrite &&
        !editing && (
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="whitespace-nowrap text-sm font-medium text-brand-700 hover:underline"
          >
            {t("+ Prescription")}
          </button>
        )
      }
    >
      <p className="text-[13px] leading-relaxed text-ink/60">
        {t(
          "L’ordonnance du médecin pour les séances, à joindre au dossier AMO ou mutuelle. Chaque séance où le patient était présent compte sur la prescription en cours ce jour-là.",
        )}
      </p>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {data.uncovered.count > 0 && data.prescriptions.length > 0 && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          {tn(
            "{n} séance sans prescription en cours (depuis le {0}).",
            "{n} séances sans prescription en cours (depuis le {0}).",
            data.uncovered.count,
            { 0: data.uncovered.since ? day(data.uncovered.since) : "—" },
          )}
        </p>
      )}
      {editing && (
        <PrescriptionForm
          key={editing === "new" ? "new" : editing.id}
          patientId={patientId}
          prescription={editing === "new" ? null : editing}
          authFetch={authFetch}
          onDone={async () => {
            setEditing(null);
            await onChange();
          }}
          onCancel={() => setEditing(null)}
        />
      )}
      {data.prescriptions.length === 0 && !editing ? (
        <p className="mt-4 text-sm text-ink/50">
          {t("Aucune prescription enregistrée.")}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">{current.map(row)}</ul>
      )}
      {closed.length > 0 && (
        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowOld((v) => !v)}
            className="text-[13px] font-medium text-ink/50 hover:text-ink"
          >
            {showOld
              ? t("Masquer les prescriptions closes")
              : tn(
                  "Voir la prescription close",
                  "Voir les {n} prescriptions closes",
                  closed.length,
                )}
          </button>
          {showOld && (
            <ul className="mt-3 space-y-3 opacity-75">{closed.map(row)}</ul>
          )}
        </div>
      )}
    </Card>
  );
}

function PrescriptionRow({
  p,
  patientId,
  actions,
}: {
  p: Prescription;
  patientId: string;
  actions: React.ReactNode;
}) {
  const ending = !p.closedAt && p.remaining !== null && p.remaining <= 2;
  return (
    <li className="rounded-xl border border-sand-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">
            {p.prescriberName}
            {p.prescriberSpecialty && (
              <span className="font-normal text-ink/55">
                {" "}
                · {p.prescriberSpecialty}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-[12px] text-ink/50">
            {t("Prescrit le {0}", { 0: day(p.prescribedOn) })}
            {p.closedAt && t(" · close le {0}", { 0: formatDate(p.closedAt) })}
          </p>
        </div>
        <div className="flex gap-3 text-[12px]">{actions}</div>
      </div>
      {p.indication && (
        <p className="mt-2 text-[13px] text-ink/70">{p.indication}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-ink">
          {p.sessionsPrescribed === null
            ? tn("{n} séance faite", "{n} séances faites", p.used)
            : t("{0} séances faites sur {1}", {
                0: p.used,
                1: p.sessionsPrescribed,
              })}
          {p.remaining !== null &&
            p.remaining > 0 &&
            ` · ${tn("reste {n}", "restent {n}", p.remaining)}`}
        </p>
        <Link
          href={`/app/patients/${patientId}/therapy/prescriptions/${p.id}`}
          className="text-[13px] font-medium text-brand-700 hover:underline"
        >
          {t("Calendrier des séances")}
        </Link>
      </div>
      {p.sessionsPrescribed !== null && (
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-sand-100"
          aria-hidden
        >
          <div
            className={`h-full rounded-full ${p.remaining !== null && p.remaining < 0 ? "bg-clay-500" : "bg-brand-600"}`}
            style={{
              width: `${Math.min(100, (p.used / p.sessionsPrescribed) * 100)}%`,
            }}
          />
        </div>
      )}
      {ending && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
          {p.remaining! < 0
            ? tn(
                "{n} séance de plus que prescrit : demandez une nouvelle ordonnance au médecin.",
                "{n} séances de plus que prescrit : demandez une nouvelle ordonnance au médecin.",
                -p.remaining!,
              )
            : p.remaining === 0
              ? t(
                  "Toutes les séances prescrites sont faites : demandez le renouvellement au médecin.",
                )
              : t(
                  "Bientôt la fin de la prescription : pensez à demander le renouvellement au médecin.",
                )}
        </p>
      )}
    </li>
  );
}

function PrescriptionForm({
  patientId,
  prescription: p,
  authFetch,
  onDone,
  onCancel,
}: {
  patientId: string;
  prescription: Prescription | null;
  authFetch: Fetch;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(p?.prescriberName ?? "");
  const [specialty, setSpecialty] = useState(p?.prescriberSpecialty ?? "");
  const [date, setDate] = useState(p?.prescribedOn ?? moroccoDay());
  const [count, setCount] = useState(
    p?.sessionsPrescribed ? String(p.sessionsPrescribed) : "",
  );
  const [indication, setIndication] = useState(p?.indication ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      prescriberName: name,
      prescriberSpecialty: specialty.trim() || null,
      prescribedOn: date,
      sessionsPrescribed: count ? Number(count) : null,
      indication: indication.trim() || null,
    };
    try {
      if (p)
        await authFetch(`/therapy/prescriptions/${p.id}`, {
          method: "PATCH",
          body,
        });
      else
        await authFetch("/therapy/prescriptions", {
          method: "POST",
          body: { patientId, ...body },
        });
      await onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mt-4 space-y-3 rounded-xl border border-sand-200 bg-sand-50 p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          label={t("Médecin prescripteur")}
          required
          minLength={2}
          maxLength={160}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Dr …"
          autoFocus
        />
        <TextField
          label={t("Spécialité (facultatif)")}
          maxLength={120}
          value={specialty}
          onChange={(e) => setSpecialty(e.target.value)}
          placeholder={t("Pédiatre, ORL, neurologue…")}
        />
        <TextField
          label={t("Date de l’ordonnance")}
          type="date"
          required
          max={moroccoDay()}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <TextField
          label={t("Séances prescrites (si indiqué)")}
          type="number"
          min={1}
          max={200}
          value={count}
          onChange={(e) => setCount(e.target.value)}
        />
      </div>
      <TextAreaField
        label={t("Indication (facultatif)")}
        maxLength={1000}
        rows={2}
        value={indication}
        onChange={(e) => setIndication(e.target.value)}
        placeholder={t("Telle qu’écrite sur l’ordonnance")}
      />
      {error && <Alert>{error}</Alert>}
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          className="h-9"
          onClick={onCancel}
        >
          {t("Annuler")}
        </Button>
        <Button type="submit" className="h-9" loading={busy}>
          {p ? t("Enregistrer") : t("Ajouter")}
        </Button>
      </div>
    </form>
  );
}
