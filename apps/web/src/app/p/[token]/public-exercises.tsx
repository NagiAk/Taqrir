"use client";

import { useState } from "react";
import { Alert } from "@/components/ui";
import { apiFetch } from "@/lib/api";
import type { PublicExercises } from "@/lib/shares";

type UiLang = "fr" | "ar";

const UI = {
  fr: {
    title: (name: string) => `Les exercices de ${name}`,
    intro: (clinic: string) =>
      `Proposés par ${clinic}. Touchez un jour pour le cocher quand l’exercice a été fait ; touchez-le encore pour l’enlever.`,
    perWeek: (n: number) =>
      n >= 7 ? "Tous les jours" : `${n} fois par semaine`,
    week: (done: number, goal: number) => `Cette semaine : ${done} sur ${goal}`,
    goal: "Objectif",
    noteLabel: "Un mot pour le cabinet sur aujourd’hui (facultatif)",
    notePlaceholder: "Ce qui a été facile ou difficile…",
    send: "Fait aujourd’hui, envoyer",
    sent: "Merci, c’est noté.",
    today: "Aujourd’hui",
    none: "Aucun exercice en cours pour le moment. Le cabinet vous en proposera à la prochaine séance.",
    keep: "Gardez ce lien : vous pourrez revenir cocher les jours suivants.",
    error: "Pas de connexion ? Réessayez dans un instant.",
  },
  ar: {
    title: (name: string) => `تمارين ${name}`,
    intro: (clinic: string) =>
      `يقترحها ${clinic}. المسوا اليوم لتأشيره عند إنجاز التمرين، والمسوه مرة أخرى لإلغائه.`,
    perWeek: (n: number) => (n >= 7 ? "كل يوم" : `${n} مرات في الأسبوع`),
    week: (done: number, goal: number) => `هذا الأسبوع: ${done} من ${goal}`,
    goal: "الهدف",
    noteLabel: "كلمة للمركز عن اليوم (اختياري)",
    notePlaceholder: "ما كان سهلاً أو صعباً…",
    send: "أُنجز اليوم، إرسال",
    sent: "شكراً، تم التسجيل.",
    today: "اليوم",
    none: "لا توجد تمارين حالياً. سيقترح عليكم المركز تمارين في الحصة القادمة.",
    keep: "احتفظوا بهذا الرابط: يمكنكم العودة لتأشير الأيام القادمة.",
    error: "لا يوجد اتصال؟ حاولوا بعد لحظات.",
  },
};

export function ExercisesView({
  token,
  birthDate,
  initial,
  lang,
}: {
  token: string;
  birthDate: string;
  initial: PublicExercises;
  lang: UiLang;
}) {
  const T = UI[lang];
  const [plan, setPlan] = useState(initial);
  const [pending, setPending] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState(false);

  const dayLabel = (iso: string) => {
    const d = new Date(`${iso}T12:00:00`);
    return {
      weekday: d.toLocaleDateString(lang === "ar" ? "ar-MA" : "fr-FR", {
        weekday: "short",
      }),
      day: d.getDate(),
    };
  };

  async function log(
    exerciseId: string,
    date: string,
    done: boolean,
    note?: string,
  ) {
    const key = `${exerciseId}:${date}`;
    setPending(key);
    setError(false);
    setPlan((p) => ({
      ...p,
      exercises: p.exercises.map((e) =>
        e.id !== exerciseId
          ? e
          : {
              ...e,
              log: done
                ? [
                    ...e.log.filter((l) => l.date !== date),
                    { date, note: note ?? null },
                  ]
                : e.log.filter((l) => l.date !== date),
            },
      ),
    }));
    try {
      setPlan(
        await apiFetch<PublicExercises>(
          `/public/shares/${encodeURIComponent(token)}/exercise-log`,
          {
            method: "POST",
            body: {
              birthDate,
              exerciseId,
              date,
              done,
              ...(note !== undefined ? { note: note || null } : {}),
            },
          },
        ),
      );
      if (note !== undefined) {
        setSent(exerciseId);
        setNotes((n) => ({ ...n, [exerciseId]: "" }));
      }
    } catch {
      setError(true);
      setPlan(initial);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-medium text-ink">
          {T.title(plan.patient.firstName)}
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-ink/65">
          {T.intro(plan.clinic.name)}
        </p>
      </div>
      {error && <Alert>{T.error}</Alert>}
      {plan.exercises.length === 0 && (
        <p className="rounded-2xl bg-white p-5 text-[15px] text-ink/70 shadow-sm ring-1 ring-sand-200">
          {T.none}
        </p>
      )}
      {plan.exercises.map((e) => {
        const done = new Set(e.log.map((l) => l.date));
        const count = plan.days.filter((d) => done.has(d)).length;
        return (
          <section
            key={e.id}
            className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-sand-200"
          >
            <h2 dir="auto" className="text-[17px] font-semibold text-ink">
              {e.title}
            </h2>
            <p className="mt-0.5 text-[13px] text-ink/55">
              {T.perWeek(e.timesPerWeek)}
              {e.goal && (
                <>
                  {" · "}
                  {T.goal} : <bdi>{e.goal}</bdi>
                </>
              )}
            </p>
            {e.instructions && (
              <p
                dir="auto"
                className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-ink/80"
              >
                {e.instructions}
              </p>
            )}
            <p className="mt-4 text-[13px] font-medium text-ink/60">
              {T.week(count, e.timesPerWeek)}
            </p>
            <div className="mt-2 grid grid-cols-7 gap-1.5">
              {plan.days.map((d) => {
                const on = done.has(d);
                const { weekday, day } = dayLabel(d);
                const isToday = d === plan.today;
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    aria-label={`${isToday ? T.today : weekday} ${day}`}
                    disabled={pending === `${e.id}:${d}`}
                    onClick={() => log(e.id, d, !on)}
                    className={`flex flex-col items-center rounded-xl py-2 text-[12px] transition ${on ? "bg-brand-600 text-white" : "bg-sand-100 text-ink/60"} ${isToday ? "ring-2 ring-brand-500/40" : ""}`}
                  >
                    <span className="capitalize">{weekday}</span>
                    <span className="mt-0.5 text-[15px] font-semibold">
                      {on ? "✓" : day}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="mt-4">
              <label
                htmlFor={`note-${e.id}`}
                className="text-[13px] font-medium text-ink/70"
              >
                {T.noteLabel}
              </label>
              <textarea
                id={`note-${e.id}`}
                dir="auto"
                rows={2}
                maxLength={500}
                value={notes[e.id] ?? ""}
                onChange={(ev) => {
                  setSent(null);
                  setNotes((n) => ({ ...n, [e.id]: ev.target.value }));
                }}
                placeholder={T.notePlaceholder}
                className="mt-1.5 w-full rounded-xl border border-sand-200 bg-sand-50 px-3 py-2 text-[15px] text-ink outline-none focus:border-brand-500"
              />
              {(notes[e.id] ?? "").trim() && (
                <button
                  type="button"
                  onClick={() =>
                    log(e.id, plan.today, true, notes[e.id].trim())
                  }
                  className="mt-2 rounded-xl bg-brand-700 px-4 py-2 text-[14px] font-medium text-white"
                >
                  {T.send}
                </button>
              )}
              {sent === e.id && (
                <p className="mt-2 text-[13px] text-brand-700">{T.sent}</p>
              )}
            </div>
          </section>
        );
      })}
      <p className="text-center text-[12px] text-ink/45">{T.keep}</p>
    </div>
  );
}
