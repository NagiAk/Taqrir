"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import {
  Alert,
  Button,
  PageSpinner,
  SelectField,
  TextField,
} from "@/components/ui";
import { ApiError, type Member, type PatientSummary } from "@/lib/api";
import {
  addDays,
  CHANNEL_LABELS,
  KIND_LABELS,
  KIND_TONES,
  layoutDay,
  sameDay,
  STATUS_LABELS,
  timeLabel,
  weekStart,
  type Appointment,
  type AppointmentKind,
  type AppointmentList,
  type AppointmentStatus,
} from "@/lib/appointments";
import { useAuth } from "@/lib/auth";
import { PatientPicker } from "@/components/patient-picker";

import { t, backArrow, locale } from "@/lib/i18n";
type Fetch = ReturnType<typeof useAuth>["authFetch"];
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

const FIRST_HOUR = 8;
const LAST_HOUR = 20;
const HOUR_PX = 56;
const DAY_NAMES = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];

function localInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Editing =
  { mode: "new"; startsAt: Date } | { mode: "edit"; appointment: Appointment };

export function CalendarView() {
  const { user, org, authFetch } = useAuth();
  const [monday, setMonday] = useState(() => weekStart(new Date()));
  const [members, setMembers] = useState<Member[] | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [data, setData] = useState<AppointmentList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);

  const clinicians = useMemo(
    () => (members ?? []).filter((m) => m.role !== "assistant"),
    [members],
  );
  const shownWho =
    who ?? (org?.role === "assistant" ? "all" : (user?.id ?? "all"));

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authFetch<Member[]>("/organizations/current/members")
      .then((m) => !cancelled && setMembers(m))
      .catch(() => !cancelled && setMembers([]));
    return () => {
      cancelled = true;
    };
  }, [user, authFetch]);

  const load = useCallback(() => {
    const params = new URLSearchParams({
      from: monday.toISOString(),
      to: addDays(monday, 7).toISOString(),
    });
    if (shownWho !== "all") params.set("practitionerId", shownWho);
    return authFetch<AppointmentList>(`/appointments?${params}`);
  }, [authFetch, monday, shownWho]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    load()
      .then((d) => !cancelled && (setData(d), setError(null)))
      .catch((err) => !cancelled && setError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [user, load]);

  const reload = async () => setData(await load());

  if (!user || !members) return <PageSpinner />;

  const list = data?.appointments ?? [];
  const showSunday = list.some((a) => new Date(a.startsAt).getDay() === 0);
  const days = Array.from({ length: showSunday ? 7 : 6 }, (_, i) =>
    addDays(monday, i),
  );
  const today = new Date();
  const sunday = addDays(monday, 6);
  const range = `${monday.getDate()} ${monday.getMonth() !== sunday.getMonth() ? monday.toLocaleDateString(locale(), { month: "short" }) : ""} – ${sunday.toLocaleDateString(locale(), { day: "numeric", month: "long", year: "numeric" })}`;
  const booked = list.filter((a) => a.status !== "cancelled");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-4xl font-medium tracking-tight text-ink">
            {t("Agenda")}
          </h1>
          <p className="mt-1 text-ink/60">
            {range.replace(/\s+/g, " ")} · {booked.length} {t("rendez-vous")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t("Praticien")}
            value={shownWho}
            onChange={(e) => setWho(e.target.value)}
            className="h-10 rounded-xl border border-sand-200 bg-white px-3 text-sm text-ink focus:border-brand-500 focus:outline-none"
          >
            <option value="all">{t("Tout le cabinet")}</option>
            {clinicians.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.userId === user.id
                  ? t("Mon agenda")
                  : `${m.firstName} ${m.lastName}`}
              </option>
            ))}
          </select>
          <div className="flex rounded-xl border border-sand-200 bg-white p-0.5">
            <button
              type="button"
              aria-label={t("Semaine précédente")}
              onClick={() => setMonday((m) => addDays(m, -7))}
              className="rounded-lg px-3 py-1.5 text-ink/70 hover:bg-sand-100"
            >
              {backArrow() === "←" ? "‹" : "›"}
            </button>
            <button
              type="button"
              onClick={() => setMonday(weekStart(new Date()))}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-ink/80 hover:bg-sand-100"
            >
              {t("Aujourd’hui")}
            </button>
            <button
              type="button"
              aria-label={t("Semaine suivante")}
              onClick={() => setMonday((m) => addDays(m, 7))}
              className="rounded-lg px-3 py-1.5 text-ink/70 hover:bg-sand-100"
            >
              {backArrow() === "←" ? "›" : "‹"}
            </button>
          </div>
          <Button
            className="h-10"
            onClick={() => setEditing({ mode: "new", startsAt: nextSlot() })}
          >
            {t("Nouveau rendez-vous")}
          </Button>
        </div>
      </div>
      {data && (
        <p className="mt-2 text-[13px] text-ink/50">
          {t("Rappel par")} {t(CHANNEL_LABELS[data.reminderChannel])}{" "}
          {t(
            "la veille (entre 8h et 21h), au mobile du patient ou à défaut d’un parent.",
          )}
        </p>
      )}
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}

      <div className="mt-6 overflow-x-auto rounded-2xl border border-sand-200 bg-white">
        <div className="min-w-[760px]">
          <div
            className="grid border-b border-sand-200"
            style={{
              gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))`,
            }}
          >
            <div />
            {days.map((d) => (
              <div
                key={d.toISOString()}
                className={`border-s border-sand-100 px-2 py-2.5 text-center text-[13px] ${sameDay(d, today) ? "font-semibold text-brand-800" : "text-ink/65"}`}
              >
                {DAY_NAMES[(d.getDay() + 6) % 7]}{" "}
                <span
                  className={
                    sameDay(d, today)
                      ? "rounded-md bg-brand-700 px-1.5 py-0.5 text-white"
                      : ""
                  }
                >
                  {d.getDate()}
                </span>
              </div>
            ))}
          </div>
          <div
            className="relative grid"
            style={{
              gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))`,
            }}
          >
            <div>
              {Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => (
                <div
                  key={i}
                  style={{ height: HOUR_PX }}
                  className="-translate-y-2 pe-2 text-end text-[11px] tabular-nums text-ink/40"
                >
                  {i ? `${FIRST_HOUR + i}h` : ""}
                </div>
              ))}
            </div>
            {days.map((d) => (
              <DayColumn
                key={d.toISOString()}
                day={d}
                appointments={list.filter((a) =>
                  sameDay(new Date(a.startsAt), d),
                )}
                showPractitioner={shownWho === "all" && clinicians.length > 1}
                onSlot={(startsAt) => setEditing({ mode: "new", startsAt })}
                onOpen={(a) => setEditing({ mode: "edit", appointment: a })}
              />
            ))}
          </div>
        </div>
      </div>
      <Legend />

      {editing && (
        <AppointmentDialog
          editing={editing}
          clinicians={clinicians}
          defaultPractitioner={
            shownWho !== "all"
              ? shownWho
              : org?.role !== "assistant"
                ? user.id
                : (clinicians[0]?.userId ?? "")
          }
          authFetch={authFetch}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}
    </>
  );
}

function nextSlot() {
  const d = new Date();
  d.setMinutes(Math.ceil((d.getMinutes() + 1) / 15) * 15, 0, 0);
  if (d.getHours() < FIRST_HOUR) d.setHours(FIRST_HOUR, 0);
  return d;
}

function DayColumn({
  day,
  appointments,
  showPractitioner,
  onSlot,
  onOpen,
}: {
  day: Date;
  appointments: Appointment[];
  showPractitioner: boolean;
  onSlot: (d: Date) => void;
  onOpen: (a: Appointment) => void;
}) {
  const minutes = (d: Date) => d.getHours() * 60 + d.getMinutes();
  const layout = layoutDay(
    appointments
      .filter((a) => a.status !== "cancelled")
      .map((a) => {
        const start = minutes(new Date(a.startsAt));
        return { id: a.id, start, end: start + a.durationMinutes };
      }),
  );
  const now = new Date();
  const nowTop = sameDay(day, now)
    ? ((minutes(now) - FIRST_HOUR * 60) / 60) * HOUR_PX
    : null;
  const height = (LAST_HOUR - FIRST_HOUR) * HOUR_PX;

  return (
    <div
      className="relative cursor-pointer border-s border-sand-100"
      style={{
        height,
        backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${HOUR_PX - 1}px, var(--color-sand-100) ${HOUR_PX - 1}px, var(--color-sand-100) ${HOUR_PX}px)`,
      }}
      onClick={(e) => {
        const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
        const quarter = Math.floor((y / HOUR_PX) * 4);
        const d = new Date(day);
        d.setHours(FIRST_HOUR, quarter * 15, 0, 0);
        onSlot(d);
      }}
    >
      {nowTop !== null && nowTop >= 0 && nowTop <= height && (
        <div
          className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-clay-500/70"
          style={{ top: nowTop }}
        />
      )}
      {appointments.map((a) => {
        const start = new Date(a.startsAt);
        const top = ((minutes(start) - FIRST_HOUR * 60) / 60) * HOUR_PX;
        const h = Math.max(20, (a.durationMinutes / 60) * HOUR_PX - 2);
        const place = layout.get(a.id) ?? { col: 0, cols: 1 };
        const cancelled = a.status === "cancelled";
        const clampedTop = Math.min(Math.max(top, 0), height - h);
        return (
          <button
            key={a.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpen(a);
            }}
            title={`${timeLabel(start)} · ${a.patient.firstName} ${a.patient.lastName} · ${KIND_LABELS[a.kind]} · ${STATUS_LABELS[a.status]}`}
            className={`absolute overflow-hidden rounded-md border-s-[3px] px-1.5 py-0.5 text-start text-[12px] leading-tight shadow-sm transition hover:z-20 hover:shadow-md ${KIND_TONES[a.kind]} ${
              cancelled ? "opacity-45 line-through" : ""
            } ${a.status === "no_show" ? "ring-1 ring-clay-500/60" : ""}`}
            style={{
              top: clampedTop + 1,
              height: h,
              insetInlineStart: cancelled
                ? "60%"
                : `calc(${(place.col / place.cols) * 100}% + 2px)`,
              width: cancelled ? "38%" : `calc(${100 / place.cols}% - 4px)`,
            }}
          >
            <span className="block truncate font-medium">
              {a.status === "attended" && <span aria-label="venu">✓ </span>}
              {a.status === "no_show" && (
                <span className="text-clay-500" aria-label="absent">
                  ✗{" "}
                </span>
              )}
              <span className="tabular-nums">{timeLabel(start)}</span>{" "}
              {a.patient.firstName} {a.patient.lastName}
            </span>
            {h > 34 && (
              <span className="block truncate text-[11px] opacity-70">
                {t(KIND_LABELS[a.kind])}
                {showPractitioner && ` · ${a.practitioner.firstName}`}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function Legend() {
  return (
    <div className="mt-3 flex flex-wrap gap-4 text-[12px] text-ink/55">
      {(Object.keys(KIND_LABELS) as AppointmentKind[]).map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <span
            className={`inline-block size-3 rounded-sm border-s-[3px] ${KIND_TONES[k]}`}
          />
          {t(KIND_LABELS[k])}
        </span>
      ))}
      <span>{t("✓ venu")}</span>
      <span className="text-clay-500">{t("✗ absent")}</span>
      <span className="line-through">{t("annulé")}</span>
    </div>
  );
}

function AppointmentDialog({
  editing,
  clinicians,
  defaultPractitioner,
  authFetch,
  onClose,
  onSaved,
}: {
  editing: Editing;
  clinicians: Member[];
  defaultPractitioner: string;
  authFetch: Fetch;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const existing = editing.mode === "edit" ? editing.appointment : null;
  const [patient, setPatient] = useState<{ id: string; name: string } | null>(
    existing
      ? {
          id: existing.patient.id,
          name: `${existing.patient.firstName} ${existing.patient.lastName}`,
        }
      : null,
  );
  const [practitionerId, setPractitionerId] = useState(
    existing?.practitioner.id ?? defaultPractitioner,
  );
  const [when, setWhen] = useState(
    localInput(
      existing
        ? new Date(existing.startsAt)
        : (editing as { startsAt: Date }).startsAt,
    ),
  );
  const [duration, setDuration] = useState(
    String(existing?.durationMinutes ?? 45),
  );
  const [kind, setKind] = useState<AppointmentKind>(
    existing?.kind ?? "therapy",
  );
  const [note, setNote] = useState(existing?.note ?? "");
  const [remind, setRemind] = useState(existing?.reminder.enabled ?? true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [overlap, setOverlap] = useState(false);
  const [openedAt] = useState(() => Date.now());

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  async function send(action: string, body: Record<string, unknown>) {
    setBusy(action);
    setError(null);
    try {
      if (existing)
        await authFetch(`/appointments/${existing.id}`, {
          method: "PATCH",
          body,
        });
      else await authFetch("/appointments", { method: "POST", body });
      await onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.code === "overlap") setOverlap(true);
      setError(errorText(err));
      setBusy(null);
    }
  }

  function submit(e: FormEvent, allowOverlap = false) {
    e.preventDefault();
    if (!patient) return setError(t("Choisissez le patient."));
    void send("save", {
      ...(existing ? {} : { patientId: patient.id }),
      practitionerId,
      startsAt: new Date(when).toISOString(),
      durationMinutes: Number(duration),
      kind,
      note: note.trim() || null,
      remind,
      ...(allowOverlap && { allowOverlap: true }),
    });
  }

  const status = (s: AppointmentStatus) => send(s, { status: s });
  const past = existing && new Date(existing.startsAt).getTime() < openedAt;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/30 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={(e) => submit(e)}
        role="dialog"
        aria-labelledby="appointment-title"
        className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="appointment-title"
              className="font-display text-2xl font-medium text-ink"
            >
              {existing ? t("Rendez-vous") : t("Nouveau rendez-vous")}
            </h2>
            {existing && (
              <p className="mt-0.5 text-[13px] text-ink/55">
                {t(STATUS_LABELS[existing.status])}
                {existing.reminder.sentAt
                  ? existing.reminder.channel
                    ? t(" · rappel envoyé par {0}", {
                        0: CHANNEL_LABELS[existing.reminder.channel],
                      })
                    : t(" · rappel non envoyé (échec)")
                  : ""}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Fermer")}
            className="grid size-8 place-items-center rounded-lg text-ink/50 hover:bg-sand-100"
          >
            ✕
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {existing ? (
            <p className="text-[15px]">
              <Link
                href={`/app/patients/${existing.patient.id}`}
                className="font-medium text-brand-700 hover:underline"
              >
                {patient?.name}
              </Link>
            </p>
          ) : (
            <PatientPicker
              value={patient}
              onChange={setPatient}
              authFetch={authFetch}
            />
          )}
          <SelectField
            label={t("Praticien")}
            value={practitionerId}
            onChange={(e) => setPractitionerId(e.target.value)}
            required
          >
            {!practitionerId && <option value="">{t("Choisir…")}</option>}
            {clinicians.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.firstName} {m.lastName}
              </option>
            ))}
          </SelectField>
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_120px]">
            <TextField
              label={t("Date et heure")}
              type="datetime-local"
              step={900}
              required
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
            <TextField
              label={t("Durée (min)")}
              type="number"
              min={5}
              max={480}
              step={5}
              required
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            />
          </div>
          <fieldset>
            <legend className="mb-1.5 text-sm font-medium text-ink">
              {t("Type")}
            </legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(KIND_LABELS) as AppointmentKind[]).map((k) => (
                <label
                  key={k}
                  className={`cursor-pointer rounded-lg border px-3 py-1.5 text-[13px] ${kind === k ? "border-brand-500 bg-brand-50 text-brand-800" : "border-sand-200 text-ink/70"}`}
                >
                  <input
                    type="radio"
                    name="kind"
                    value={k}
                    checked={kind === k}
                    onChange={() => setKind(k)}
                    className="sr-only"
                  />
                  {t(KIND_LABELS[k])}
                </label>
              ))}
            </div>
          </fieldset>
          <TextField
            label={t("Note (facultatif)")}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("Apporter le carnet de santé")}
          />
          <label className="flex items-start gap-2.5 text-[14px] text-ink">
            <input
              type="checkbox"
              checked={remind}
              onChange={(e) => setRemind(e.target.checked)}
              className="mt-1 size-4 accent-brand-700"
            />
            <span>
              {t("Envoyer un rappel la veille")}
              <span className="block text-[12px] text-ink/50">
                {existing
                  ? existing.reminder.to
                    ? t(
                        "Au {0}. Le message donne le prénom, le cabinet, le jour et l’heure, sans le motif.",
                        { 0: existing.reminder.to },
                      )
                    : t(
                        "Aucun mobile dans le dossier (patient ou parent) : ajoutez-en un pour le rappel.",
                      )
                  : t(
                      "Au mobile du patient, ou à défaut d’un parent. Le message ne donne pas le motif du rendez-vous.",
                    )}
              </span>
            </span>
          </label>
        </div>

        {error && (
          <div className="mt-4">
            <Alert>
              {error}
              {overlap && (
                <button
                  type="button"
                  onClick={(e) => submit(e, true)}
                  className="ms-2 font-medium underline"
                >
                  {t("Réserver quand même")}
                </button>
              )}
            </Alert>
          </div>
        )}

        {existing && (
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-sand-100 pt-4 text-[13px]">
            {existing.status === "booked" ? (
              <>
                {past && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      className="h-9 px-3"
                      loading={busy === "attended"}
                      onClick={() => status("attended")}
                    >
                      {t("✓ Venu")}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      className="h-9 px-3"
                      loading={busy === "no_show"}
                      onClick={() => status("no_show")}
                    >
                      {t("Absent")}
                    </Button>
                  </>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9 px-3 text-clay-500 hover:bg-clay-500/10"
                  loading={busy === "cancelled"}
                  onClick={() => status("cancelled")}
                >
                  {t("Annuler le rendez-vous")}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className="h-9 px-3"
                loading={busy === "booked"}
                onClick={() => status("booked")}
              >
                {t("Remettre en « prévu »")}
              </Button>
            )}
            {existing.status === "attended" && (
              <Link
                href={
                  existing.kind === "assessment"
                    ? `/app/sessions/new?patientId=${existing.patient.id}`
                    : `/app/patients/${existing.patient.id}/therapy`
                }
                className="ms-auto font-medium text-brand-700 hover:underline"
              >
                {existing.kind === "assessment"
                  ? t("Commencer le bilan →")
                  : t("Noter la séance →")}
              </Link>
            )}
          </div>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            {t("Fermer")}
          </Button>
          <Button type="submit" loading={busy === "save"}>
            {existing ? t("Enregistrer") : t("Réserver")}
          </Button>
        </div>
      </form>
    </div>
  );
}
