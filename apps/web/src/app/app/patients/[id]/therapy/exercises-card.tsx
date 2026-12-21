"use client";

import { useState, type FormEvent } from "react";
import { ShareDialog } from "@/components/share-dialog";
import {
  Alert,
  Button,
  Card,
  SelectField,
  TextAreaField,
  TextField,
} from "@/components/ui";
import type { PatientDetail } from "@/lib/api";
import type { useAuth } from "@/lib/auth";
import { t, tn } from "@/lib/i18n";
import { formatDate } from "@/lib/labels";
import { moroccoDay, type Goal, type HomeExercise } from "@/lib/therapy";

type Fetch = ReturnType<typeof useAuth>["authFetch"];
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

const WEEKS = [0, 1, 2, 3, 4].map(
  (w) => [moroccoDay(w * 7 + 6), moroccoDay(w * 7)] as const,
);

export function ExercisesCard({
  patient,
  goals,
  exercises,
  canWrite,
  authFetch,
  onChange,
}: {
  patient: PatientDetail;
  goals: Goal[];
  exercises: HomeExercise[];
  canWrite: boolean;
  authFetch: Fetch;
  onChange: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<HomeExercise | "new" | null>(null);
  const [sharing, setSharing] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = exercises.filter((e) => e.status === "active");
  const archived = exercises.filter((e) => e.status === "archived");

  async function setStatus(e: HomeExercise, status: HomeExercise["status"]) {
    setError(null);
    try {
      await authFetch(`/therapy/exercises/${e.id}`, {
        method: "PATCH",
        body: { status },
      });
      await onChange();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <Card
      title={t("Exercices à la maison")}
      action={
        canWrite && (
          <div className="flex gap-3 whitespace-nowrap">
            {active.length > 0 && (
              <button
                type="button"
                onClick={() => setSharing(true)}
                className="text-sm font-medium text-brand-700 hover:underline"
              >
                {t("Envoyer à la famille")}
              </button>
            )}
            {!editing && (
              <button
                type="button"
                onClick={() => setEditing("new")}
                className="text-sm font-medium text-brand-700 hover:underline"
              >
                {t("+ Exercice")}
              </button>
            )}
          </div>
        )
      }
    >
      <p className="text-[13px] leading-relaxed text-ink/60">
        {t(
          "À pratiquer entre les séances. La famille les reçoit par un lien, les voit sur son téléphone et coche les jours où ils sont faits.",
        )}
      </p>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      {editing && (
        <ExerciseForm
          key={editing === "new" ? "new" : editing.id}
          patientId={patient.id}
          exercise={editing === "new" ? null : editing}
          goals={goals.filter(
            (g) =>
              g.status === "active" ||
              (editing !== "new" && g.id === editing.goalId),
          )}
          authFetch={authFetch}
          onDone={async () => {
            setEditing(null);
            await onChange();
          }}
          onCancel={() => setEditing(null)}
        />
      )}

      {active.length === 0 && !editing ? (
        <p className="mt-4 text-sm text-ink/50">
          {t("Aucun exercice en cours.")}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {active.map((e) => (
            <ExerciseRow
              key={e.id}
              exercise={e}
              goal={goals.find((g) => g.id === e.goalId)?.title ?? null}
              actions={
                canWrite && (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditing(e)}
                      className="font-medium text-ink/55 hover:text-ink"
                    >
                      {t("Modifier")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatus(e, "archived")}
                      className="font-medium text-ink/55 hover:text-ink"
                    >
                      {t("Archiver")}
                    </button>
                  </>
                )
              }
            />
          ))}
        </ul>
      )}

      {archived.length > 0 && (
        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="text-[13px] font-medium text-ink/50 hover:text-ink"
          >
            {showArchived
              ? t("Masquer les exercices archivés")
              : tn(
                  "Voir l’exercice archivé",
                  "Voir les {n} exercices archivés",
                  archived.length,
                )}
          </button>
          {showArchived && (
            <ul className="mt-3 space-y-3 opacity-75">
              {archived.map((e) => (
                <ExerciseRow
                  key={e.id}
                  exercise={e}
                  goal={goals.find((g) => g.id === e.goalId)?.title ?? null}
                  actions={
                    canWrite && (
                      <button
                        type="button"
                        onClick={() => setStatus(e, "active")}
                        className="font-medium text-ink/55 hover:text-ink"
                      >
                        {t("Reprendre")}
                      </button>
                    )
                  }
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {sharing && (
        <ShareDialog
          patient={patient}
          request={{ kind: "exercises" }}
          authFetch={authFetch}
          onClose={() => setSharing(false)}
        />
      )}
    </Card>
  );
}

function ExerciseRow({
  exercise: e,
  goal,
  actions,
}: {
  exercise: HomeExercise;
  goal: string | null;
  actions: React.ReactNode;
}) {
  const doneIn = ([from, to]: readonly [string, string]) =>
    e.log.filter((l) => l.date >= from && l.date <= to).length;
  const notes = e.log
    .filter((l) => l.note)
    .slice(-3)
    .reverse();
  const thisWeek = doneIn(WEEKS[0]);
  return (
    <li className="rounded-xl border border-sand-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">{e.title}</p>
          <p className="mt-0.5 text-[12px] text-ink/50">
            {tn("{n} fois par semaine", "{n} fois par semaine", e.timesPerWeek)}
            {goal ? ` · ${goal}` : ""}
          </p>
        </div>
        <div className="flex gap-3 text-[12px]">{actions}</div>
      </div>
      {e.instructions && (
        <p className="mt-2 whitespace-pre-line text-[13px] leading-relaxed text-ink/70">
          {e.instructions}
        </p>
      )}
      {e.status === "active" && (
        <div className="mt-3">
          <p className="text-[12px] text-ink/55">
            {t("7 derniers jours : {0} sur {1}", {
              0: thisWeek,
              1: e.timesPerWeek,
            })}
          </p>
          <div
            className="mt-1.5 flex items-end gap-1.5"
            role="img"
            aria-label={t(
              "Fait à la maison, semaine par semaine, de la plus ancienne à la plus récente : {0}",
              {
                0: [...WEEKS]
                  .reverse()
                  .map((w) => doneIn(w))
                  .join(", "),
              },
            )}
          >
            {[...WEEKS].reverse().map((w, i) => {
              const n = doneIn(w);
              const ratio = Math.min(1, n / e.timesPerWeek);
              return (
                <div
                  key={w[0]}
                  title={`${formatDate(w[0])} – ${formatDate(w[1])} : ${n}`}
                  className="flex w-9 flex-col items-center gap-1"
                >
                  <div className="flex h-8 w-4 items-end overflow-hidden rounded bg-sand-100">
                    <div
                      className={`w-full rounded ${i === WEEKS.length - 1 ? "bg-brand-600" : "bg-brand-200"}`}
                      style={{
                        height: `${Math.max(ratio * 100, n ? 12 : 0)}%`,
                      }}
                    />
                  </div>
                  <span className="text-[10px] text-ink/45">{n}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {notes.length > 0 && (
        <ul className="mt-3 space-y-1 border-t border-sand-100 pt-2 text-[12px] text-ink/65">
          {notes.map((n) => (
            <li key={n.date}>
              <span className="text-ink/45">{formatDate(n.date)} :</span> «{" "}
              {n.note} »
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function ExerciseForm({
  patientId,
  exercise,
  goals,
  authFetch,
  onDone,
  onCancel,
}: {
  patientId: string;
  exercise: HomeExercise | null;
  goals: Goal[];
  authFetch: Fetch;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(exercise?.title ?? "");
  const [instructions, setInstructions] = useState(
    exercise?.instructions ?? "",
  );
  const [times, setTimes] = useState(String(exercise?.timesPerWeek ?? 5));
  const [goalId, setGoalId] = useState(exercise?.goalId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body = {
      title,
      instructions: instructions.trim() || null,
      timesPerWeek: Number(times),
      goalId: goalId || null,
    };
    try {
      if (exercise)
        await authFetch(`/therapy/exercises/${exercise.id}`, {
          method: "PATCH",
          body,
        });
      else
        await authFetch("/therapy/exercises", {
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
      <TextField
        label={t("Exercice")}
        required
        minLength={2}
        maxLength={200}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={t("Souffler dans une paille")}
        autoFocus
      />
      <TextAreaField
        label={t("Consignes pour la famille")}
        maxLength={3000}
        rows={4}
        value={instructions}
        onChange={(e) => setInstructions(e.target.value)}
        placeholder={t(
          "Comment le faire, combien de temps, ce qu’il faut encourager. En mots simples : c’est la famille qui lit.",
        )}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label={t("Fréquence")}
          value={times}
          onChange={(e) => setTimes(e.target.value)}
        >
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <option key={n} value={n}>
              {n === 7
                ? t("Tous les jours")
                : tn("{n} fois par semaine", "{n} fois par semaine", n)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t("Objectif travaillé (facultatif)")}
          value={goalId}
          onChange={(e) => setGoalId(e.target.value)}
        >
          <option value="">{t("Aucun")}</option>
          {goals.map((g) => (
            <option key={g.id} value={g.id}>
              {g.title}
            </option>
          ))}
        </SelectField>
      </div>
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
          {exercise ? t("Enregistrer") : t("Ajouter")}
        </Button>
      </div>
    </form>
  );
}
