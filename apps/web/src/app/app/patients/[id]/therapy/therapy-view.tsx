"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  PageSpinner,
  TextAreaField,
  TextField,
} from "@/components/ui";
import type { PatientDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/labels";
import {
  ATTENDANCE_LABELS,
  ATTENDANCE_TONES,
  formatScore,
  LEVELS,
  SCALE_LABELS,
  SCALE_MAX,
  STATUS_LABELS,
  STATUS_TONES,
  type Attendance,
  type Goal,
  type GoalScale,
  type HomeExercise,
  type PrescriptionList,
  type GoalStatus,
  type TherapySession,
} from "@/lib/therapy";

import { t, backArrow, forwardArrow, locale } from "@/lib/i18n";
import { ExercisesCard } from "./exercises-card";
import { PrescriptionsCard } from "./prescriptions-card";
type Fetch = ReturnType<typeof useAuth>["authFetch"];
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

const dateTime = (iso: string) =>
  new Intl.DateTimeFormat(locale(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));

function localInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function TherapyView() {
  const { id } = useParams<{ id: string }>();
  const { user, org, authFetch } = useAuth();
  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [sessions, setSessions] = useState<TherapySession[] | null>(null);
  const [exercises, setExercises] = useState<HomeExercise[] | null>(null);
  const [prescriptions, setPrescriptions] = useState<PrescriptionList | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<TherapySession | "new" | null>(null);

  const load = useCallback(
    () =>
      Promise.all([
        authFetch<Goal[]>(`/therapy/goals?patientId=${id}`),
        authFetch<TherapySession[]>(`/therapy/sessions?patientId=${id}`),
        authFetch<HomeExercise[]>(`/therapy/exercises?patientId=${id}`),
        authFetch<PrescriptionList>(`/therapy/prescriptions?patientId=${id}`),
      ]),
    [authFetch, id],
  );
  const reload = useCallback(async () => {
    const [g, s, x, rx] = await load();
    setGoals(g);
    setSessions(s);
    setExercises(x);
    setPrescriptions(rx);
  }, [load]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    Promise.all([authFetch<PatientDetail>(`/patients/${id}`), load()])
      .then(([p, [g, s, x, rx]]) => {
        if (cancelled) return;
        setPatient(p);
        setGoals(g);
        setSessions(s);
        setExercises(x);
        setPrescriptions(rx);
      })
      .catch((err) => !cancelled && setError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [user, authFetch, id, load]);

  if (org?.role === "assistant")
    return (
      <p className="text-ink/60">{t("Le suivi est réservé aux praticiens.")}</p>
    );
  if (error && !patient) return <Alert>{error}</Alert>;
  if (!patient || !goals || !sessions || !exercises || !prescriptions)
    return <PageSpinner />;

  const canWrite = !patient.archived && patient.consents.data_processing;
  const active = goals.filter((g) => g.status === "active");

  return (
    <>
      <Link
        href={`/app/patients/${patient.id}`}
        className="text-sm font-medium text-ink/55 hover:text-ink"
      >
        {backArrow()} {patient.firstName} {patient.lastName}
      </Link>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-tight text-ink">
            {t("Suivi et objectifs")}
          </h1>
          <p className="mt-1 text-ink/60">
            {patient.firstName} {patient.lastName} · {sessions.length}{" "}
            {t("séance")}
            {sessions.length > 1 ? "s" : ""} · {active.length} {t("objectif")}
            {active.length > 1 ? "s" : ""} {t("en cours")}
          </p>
        </div>
        {canWrite && !editing && (
          <Button onClick={() => setEditing("new")}>
            {t("Nouvelle séance")}
          </Button>
        )}
      </div>
      {!canWrite && (
        <p className="mt-4 rounded-xl bg-sand-100 px-4 py-3 text-sm text-ink/65">
          {patient.archived
            ? t("Ce dossier est archivé : le suivi est en lecture seule.")
            : t(
                "Recueillez le consentement au traitement des données pour suivre ce patient.",
              )}
        </p>
      )}
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {editing && (
        <SessionForm
          key={editing === "new" ? "new" : editing.id}
          patientId={patient.id}
          session={editing === "new" ? null : editing}
          goals={goals}
          authFetch={authFetch}
          onDone={async () => {
            setEditing(null);
            await reload();
          }}
          onCancel={() => setEditing(null)}
        />
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <GoalsCard
          patientId={patient.id}
          goals={goals}
          canWrite={canWrite}
          authFetch={authFetch}
          onChange={reload}
          onError={setError}
        />
        <SessionsCard
          sessions={sessions}
          goals={goals}
          canWrite={canWrite}
          onEdit={(s) => {
            setEditing(s);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onDelete={async (s) => {
            if (
              !window.confirm(
                t("Supprimer la séance du {0} et ses scores ?", {
                  0: formatDate(s.occurredAt),
                }),
              )
            )
              return;
            try {
              await authFetch(`/therapy/sessions/${s.id}`, {
                method: "DELETE",
              });
              await reload();
            } catch (err) {
              setError(errorText(err));
            }
          }}
        />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ExercisesCard
          patient={patient}
          goals={goals}
          exercises={exercises}
          canWrite={canWrite}
          authFetch={authFetch}
          onChange={reload}
        />
        <PrescriptionsCard
          patientId={patient.id}
          data={prescriptions}
          canWrite={canWrite}
          authFetch={authFetch}
          onChange={reload}
        />
      </div>
    </>
  );
}

function GoalsCard({
  patientId,
  goals,
  canWrite,
  authFetch,
  onChange,
  onError,
}: {
  patientId: string;
  goals: Goal[];
  canWrite: boolean;
  authFetch: Fetch;
  onChange: () => Promise<void>;
  onError: (e: string | null) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const active = goals.filter((g) => g.status === "active");
  const closed = goals.filter((g) => g.status !== "active");

  async function setStatus(goal: Goal, status: GoalStatus) {
    try {
      await authFetch(`/therapy/goals/${goal.id}`, {
        method: "PATCH",
        body: { status },
      });
      await onChange();
    } catch (err) {
      onError(errorText(err));
    }
  }

  return (
    <Card
      title={t("Objectifs")}
      action={
        canWrite &&
        !adding && (
          <Button
            variant="ghost"
            className="h-9 px-3"
            onClick={() => setAdding(true)}
          >
            {t("+ Objectif")}
          </Button>
        )
      }
    >
      {adding && (
        <NewGoalForm
          patientId={patientId}
          authFetch={authFetch}
          onDone={async () => {
            setAdding(false);
            await onChange();
          }}
          onCancel={() => setAdding(false)}
        />
      )}
      {active.length === 0 && !adding && (
        <p className="text-sm text-ink/55">
          {t(
            "Aucun objectif en cours. Ajoutez les objectifs de la prise en charge (par exemple « Produire /ch/ en mots ») pour les noter à chaque séance.",
          )}
        </p>
      )}
      <ul className="divide-y divide-sand-100">
        {active.map((g) => (
          <GoalRow
            key={g.id}
            goal={g}
            canWrite={canWrite}
            onStatus={(s) => setStatus(g, s)}
          />
        ))}
      </ul>
      {closed.length > 0 && (
        <div className="mt-4 border-t border-sand-100 pt-3">
          <button
            type="button"
            onClick={() => setShowClosed((v) => !v)}
            className="text-[13px] font-medium text-ink/55 hover:text-ink"
          >
            {showClosed ? "▾" : "▸"} {t("Objectifs atteints ou arrêtés (")}
            {closed.length})
          </button>
          {showClosed && (
            <ul className="divide-y divide-sand-100">
              {closed.map((g) => (
                <GoalRow
                  key={g.id}
                  goal={g}
                  canWrite={canWrite}
                  onStatus={(s) => setStatus(g, s)}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

function GoalRow({
  goal: g,
  canWrite,
  onStatus,
}: {
  goal: Goal;
  canWrite: boolean;
  onStatus: (s: GoalStatus) => void;
}) {
  const last = g.points[g.points.length - 1];
  const first = g.points[0];
  return (
    <li className="py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[14px] font-medium text-ink">{g.title}</p>
          {g.target && (
            <p className="text-[12px] text-ink/50">
              {t("Visé :")} {g.target}
            </p>
          )}
        </div>
        <span
          className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${STATUS_TONES[g.status]}`}
        >
          {t(STATUS_LABELS[g.status])}
        </span>
      </div>
      <div className="mt-2 grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_180px]">
        <p className="text-[13px] text-ink/65">
          {last ? (
            <>
              {g.points.length > 1 && (
                <span className="tabular-nums text-ink/50">
                  {formatScore(g.scale, first.value)} {forwardArrow()}{" "}
                </span>
              )}
              <span className="font-medium tabular-nums text-ink">
                {formatScore(g.scale, last.value)}
              </span>
              <span className="text-ink/45">
                {" "}
                · {g.points.length} {t("séance")}
                {g.points.length > 1 ? "s" : ""}
                {t(", dernière le")} {formatDate(last.occurredAt)}
              </span>
            </>
          ) : (
            <span className="text-ink/45">{t("Pas encore noté.")}</span>
          )}
        </p>
        {g.points.length > 1 && <GoalChart goal={g} />}
      </div>
      {canWrite && (
        <div className="mt-2 flex gap-3 text-[12px] font-medium">
          {g.status === "active" ? (
            <>
              <button
                type="button"
                className="text-brand-700 hover:underline"
                onClick={() => onStatus("achieved")}
              >
                {t("Marquer atteint")}
              </button>
              <button
                type="button"
                className="text-ink/50 hover:text-ink hover:underline"
                onClick={() => onStatus("stopped")}
              >
                {t("Arrêter")}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="text-brand-700 hover:underline"
              onClick={() => onStatus("active")}
            >
              {t("Reprendre")}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function GoalChart({ goal: g }: { goal: Goal }) {
  const W = 180;
  const H = 44;
  const pad = 5;
  const max = SCALE_MAX[g.scale];
  const times = g.points.map((p) => new Date(p.occurredAt).getTime());
  const span = times[times.length - 1] - times[0] || 1;
  const x = (t: number) => pad + ((t - times[0]) / span) * (W - 2 * pad);
  const y = (v: number) => pad + (1 - v / max) * (H - 2 * pad);
  const path = g.points
    .map(
      (p, i) =>
        `${i ? "L" : "M"}${x(times[i]).toFixed(1)},${y(p.value).toFixed(1)}`,
    )
    .join(" ");
  const label = g.points
    .map(
      (p) => `${formatDate(p.occurredAt)} : ${formatScore(g.scale, p.value)}`,
    )
    .join(" ; ");
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-11 w-full"
      role="img"
      aria-label={`${g.title} : ${label}`}
    >
      <line
        x1={pad}
        x2={W - pad}
        y1={y(max)}
        y2={y(max)}
        className="stroke-sand-200"
        strokeDasharray="2 3"
      />
      <line
        x1={pad}
        x2={W - pad}
        y1={y(0)}
        y2={y(0)}
        className="stroke-sand-200"
      />
      <path
        d={path}
        fill="none"
        className="stroke-brand-600"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {g.points.map((p, i) => (
        <circle
          key={p.sessionId}
          cx={x(times[i])}
          cy={y(p.value)}
          r={3}
          className="fill-white stroke-brand-700"
          strokeWidth={1.8}
        >
          <title>{`${formatDate(p.occurredAt)} : ${formatScore(g.scale, p.value)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

function NewGoalForm({
  patientId,
  authFetch,
  onDone,
  onCancel,
}: {
  patientId: string;
  authFetch: Fetch;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState("");
  const [scale, setScale] = useState<GoalScale>("percent");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authFetch("/therapy/goals", {
        method: "POST",
        body: { patientId, title, target: target.trim() || null, scale },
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
      className="mb-4 space-y-3 rounded-xl border border-sand-200 bg-sand-50 p-4"
    >
      <TextField
        label={t("Objectif")}
        required
        minLength={2}
        maxLength={300}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t("Produire /ch/ en dénomination de mots")}
        autoFocus
      />
      <TextField
        label={t("Critère de réussite (facultatif)")}
        maxLength={500}
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        placeholder={t("80 % de réussite sur deux séances")}
      />
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-ink">
          {t("Mesure à chaque séance")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {(["percent", "level"] as const).map((s) => (
            <label
              key={s}
              className={`cursor-pointer rounded-lg border px-3 py-2 text-[13px] ${scale === s ? "border-brand-500 bg-brand-50 text-brand-800" : "border-sand-200 bg-white text-ink/70"}`}
            >
              <input
                type="radio"
                name="scale"
                value={s}
                checked={scale === s}
                onChange={() => setScale(s)}
                className="sr-only"
              />
              {t(SCALE_LABELS[s])}
            </label>
          ))}
        </div>
      </fieldset>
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
          {t("Ajouter")}
        </Button>
      </div>
    </form>
  );
}

function SessionsCard({
  sessions,
  goals,
  canWrite,
  onEdit,
  onDelete,
}: {
  sessions: TherapySession[];
  goals: Goal[];
  canWrite: boolean;
  onEdit: (s: TherapySession) => void;
  onDelete: (s: TherapySession) => void;
}) {
  const goalById = new Map(goals.map((g) => [g.id, g]));
  const present = sessions.filter((s) => s.attendance === "present").length;
  return (
    <Card title={t("Séances")}>
      {sessions.length === 0 ? (
        <p className="text-sm text-ink/55">
          {t("Aucune séance de suivi pour l’instant.")}
        </p>
      ) : (
        <>
          <p className="-mt-1 mb-3 text-[13px] text-ink/55">
            {present} {t("présence")}
            {present > 1 ? "s" : ""} {t("sur")} {sessions.length} {t("séance")}
            {sessions.length > 1 ? "s" : ""}.
          </p>
          <ol className="divide-y divide-sand-100">
            {sessions.map((s) => (
              <li key={s.id} className="py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[14px] font-medium text-ink">
                    {dateTime(s.occurredAt)}
                    {s.durationMinutes && (
                      <span className="font-normal text-ink/45">
                        {" "}
                        · {s.durationMinutes} {t("min")}
                      </span>
                    )}
                  </p>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${ATTENDANCE_TONES[s.attendance]}`}
                  >
                    {t(ATTENDANCE_LABELS[s.attendance])}
                  </span>
                </div>
                {s.scores.length > 0 && (
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {s.scores.map((sc) => {
                      const g = goalById.get(sc.goalId);
                      return (
                        <li
                          key={sc.goalId}
                          className="rounded-md bg-sand-100 px-1.5 py-0.5 text-[12px] text-ink/70"
                          title={sc.note ?? undefined}
                        >
                          {g?.title ?? t("Objectif")} :{" "}
                          <span className="font-medium text-ink">
                            {g ? formatScore(g.scale, sc.value) : sc.value}
                          </span>
                          {sc.note && " ✎"}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {s.notes && (
                  <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-[13px] text-ink/70">
                    {s.notes}
                  </p>
                )}
                <div className="mt-1.5 flex items-center gap-3 text-[12px]">
                  <span className="text-ink/40">
                    {s.practitioner.firstName} {s.practitioner.lastName}
                  </span>
                  {canWrite && (
                    <>
                      <button
                        type="button"
                        className="font-medium text-brand-700 hover:underline"
                        onClick={() => onEdit(s)}
                      >
                        {t("Modifier")}
                      </button>
                      <button
                        type="button"
                        className="font-medium text-ink/45 hover:text-clay-500 hover:underline"
                        onClick={() => onDelete(s)}
                      >
                        {t("Supprimer")}
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </Card>
  );
}

type ScoreDraft = { value: number | null; note: string };

function SessionForm({
  patientId,
  session,
  goals,
  authFetch,
  onDone,
  onCancel,
}: {
  patientId: string;
  session: TherapySession | null;
  goals: Goal[];
  authFetch: Fetch;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [when, setWhen] = useState(
    localInput(session ? new Date(session.occurredAt) : new Date()),
  );
  const [duration, setDuration] = useState(
    session ? String(session.durationMinutes ?? "") : "45",
  );
  const [attendance, setAttendance] = useState<Attendance>(
    session?.attendance ?? "present",
  );
  const [notes, setNotes] = useState(session?.notes ?? "");
  const [scores, setScores] = useState<Record<string, ScoreDraft>>(() =>
    Object.fromEntries(
      (session?.scores ?? []).map((s) => [
        s.goalId,
        { value: s.value, note: s.note ?? "" },
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shown = goals.filter((g) => g.status === "active" || scores[g.id]);
  const setScore = (goalId: string, patch: Partial<ScoreDraft>) =>
    setScores((s) => ({
      ...s,
      [goalId]: {
        value: s[goalId]?.value ?? null,
        note: s[goalId]?.note ?? "",
        ...patch,
      },
    }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      occurredAt: new Date(when).toISOString(),
      durationMinutes: duration ? Number(duration) : null,
      attendance,
      notes: notes.trim() || null,
      scores:
        attendance === "present"
          ? Object.entries(scores)
              .filter(([, s]) => s.value !== null)
              .map(([goalId, s]) => ({
                goalId,
                value: s.value!,
                note: s.note.trim() || null,
              }))
          : [],
    };
    try {
      if (session)
        await authFetch(`/therapy/sessions/${session.id}`, {
          method: "PUT",
          body,
        });
      else
        await authFetch("/therapy/sessions", {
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
      className="mt-6 rounded-2xl border border-brand-200 bg-white p-6 shadow-sm"
    >
      <h2 className="font-display text-xl font-medium text-ink">
        {session ? t("Modifier la séance") : t("Nouvelle séance")}
      </h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
        <TextField
          label={t("Date et heure")}
          type="datetime-local"
          required
          value={when}
          onChange={(e) => setWhen(e.target.value)}
        />
        <TextField
          label={t("Durée (min)")}
          type="number"
          min={1}
          max={600}
          value={duration}
          onChange={(e) => setDuration(e.target.value)}
        />
      </div>
      <fieldset className="mt-4">
        <legend className="mb-1.5 text-sm font-medium text-ink">
          {t("Présence")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {(["present", "excused", "absent"] as const).map((a) => (
            <label
              key={a}
              className={`cursor-pointer rounded-lg border px-3 py-1.5 text-[13px] ${attendance === a ? "border-brand-500 bg-brand-50 text-brand-800" : "border-sand-200 text-ink/70"}`}
            >
              <input
                type="radio"
                name="attendance"
                value={a}
                checked={attendance === a}
                onChange={() => setAttendance(a)}
                className="sr-only"
              />
              {t(ATTENDANCE_LABELS[a])}
            </label>
          ))}
        </div>
      </fieldset>

      {attendance === "present" && (
        <div className="mt-5">
          <p className="text-sm font-medium text-ink">
            {t("Objectifs travaillés")}
          </p>
          {shown.length === 0 ? (
            <p className="mt-1 text-[13px] text-ink/55">
              {t(
                "Aucun objectif en cours : ajoutez-en dans la colonne « Objectifs ».",
              )}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-sand-100 rounded-xl border border-sand-200">
              {shown.map((g) => (
                <ScoreInput
                  key={g.id}
                  goal={g}
                  draft={scores[g.id]}
                  onChange={(p) => setScore(g.id, p)}
                />
              ))}
            </ul>
          )}
          <p className="mt-1.5 text-[12px] text-ink/45">
            {t("Laissez vide un objectif non travaillé aujourd’hui.")}
          </p>
        </div>
      )}

      <TextAreaField
        className="mt-5"
        label={t("Notes de séance")}
        rows={4}
        maxLength={10000}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder={t(
          "Activités proposées, attitude, consignes données aux parents…",
        )}
      />
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("Annuler")}
        </Button>
        <Button type="submit" loading={busy}>
          {t("Enregistrer")}
        </Button>
      </div>
    </form>
  );
}

function ScoreInput({
  goal: g,
  draft,
  onChange,
}: {
  goal: Goal;
  draft: ScoreDraft | undefined;
  onChange: (p: Partial<ScoreDraft>) => void;
}) {
  const [noteOpen, setNoteOpen] = useState(!!draft?.note);
  const value = draft?.value ?? null;
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-[14px] text-ink">{g.title}</p>
        {g.scale === "percent" ? (
          <label className="flex items-center gap-1.5 text-[13px] text-ink/60">
            <input
              type="number"
              min={0}
              max={100}
              step={5}
              inputMode="numeric"
              aria-label={t("{0} : taux de réussite", { 0: g.title })}
              value={value ?? ""}
              onChange={(e) =>
                onChange({
                  value:
                    e.target.value === ""
                      ? null
                      : Math.max(
                          0,
                          Math.min(100, Math.round(Number(e.target.value))),
                        ),
                })
              }
              className="h-9 w-20 rounded-lg border border-sand-200 px-2 text-end text-[15px] tabular-nums text-ink focus:border-brand-500 focus:outline-none"
            />
            %
          </label>
        ) : (
          <div
            role="radiogroup"
            aria-label={t("{0} : niveau", { 0: g.title })}
            className="flex gap-1"
          >
            {LEVELS.map((label, level) => (
              <button
                key={level}
                type="button"
                role="radio"
                aria-checked={value === level}
                title={t(label)}
                onClick={() =>
                  onChange({ value: value === level ? null : level })
                }
                className={`h-9 min-w-9 rounded-lg border px-2 text-[13px] tabular-nums ${value === level ? "border-brand-600 bg-brand-700 text-white" : "border-sand-200 text-ink/70 hover:bg-sand-50"}`}
              >
                {level}
              </button>
            ))}
          </div>
        )}
      </div>
      {g.scale === "level" && value !== null && (
        <p className="mt-1 text-end text-[12px] text-brand-700">
          {t(LEVELS[value])}
        </p>
      )}
      {noteOpen ? (
        <input
          type="text"
          maxLength={500}
          aria-label={t("{0} : remarque", { 0: g.title })}
          value={draft?.note ?? ""}
          onChange={(e) => onChange({ note: e.target.value })}
          placeholder={t("Remarque (avec aide, en spontané…)")}
          className="mt-2 h-9 w-full rounded-lg border border-sand-200 px-3 text-[13px] text-ink focus:border-brand-500 focus:outline-none"
        />
      ) : (
        <button
          type="button"
          onClick={() => setNoteOpen(true)}
          className="mt-1 text-[12px] font-medium text-ink/45 hover:text-brand-700"
        >
          {t("+ Remarque")}
        </button>
      )}
    </li>
  );
}
