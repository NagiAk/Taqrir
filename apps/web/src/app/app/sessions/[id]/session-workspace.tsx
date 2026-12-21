"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { RecordingsPanel } from "@/components/recordings-panel";
import { Progress, StatusBadge } from "@/components/session-list";
import {
  TemplateForm,
  type Answers,
  type AnswerValue,
} from "@/components/template-form";
import { Alert, Button, ButtonLink, PageSpinner } from "@/components/ui";
import {
  ApiError,
  lt,
  type SaveAnswersResult,
  type SessionDetail,
  type SessionStatus,
} from "@/lib/api";
import { outboxKey, readOutbox, writeOutbox } from "@/lib/answer-outbox";
import { useAuth } from "@/lib/auth";
import {
  ageLabel,
  formatDateTime,
  LANG_LABELS,
  SESSION_KIND_LABELS,
} from "@/lib/labels";

import { t, tn, backArrow, locale } from "@/lib/i18n";
const SAVE_DELAY_MS = 900;
const retryDelay = (attempt: number) => Math.min(5000 * 2 ** attempt, 60_000);

type SaveState =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "offline"; count: number; kept: boolean }
  | { kind: "error"; message: string };

const isNetworkError = (err: unknown) =>
  (err instanceof ApiError && (err.status === 0 || err.status >= 502)) ||
  (typeof navigator !== "undefined" && !navigator.onLine);

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function SessionWorkspace() {
  const { id } = useParams<{ id: string }>();
  const { user, authFetch } = useAuth();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<SessionStatus | null>(null);
  const [restored, setRestored] = useState(0);

  // Changes not yet sent, and whether a request is in flight. Refs, so the save loop
  // always sees the latest edits without re-rendering on every keystroke.
  const pending = useRef<Record<string, AnswerValue>>({});
  const inFlight = useRef(false);
  /** The batch being sent: still unconfirmed, so still kept on the device. */
  const sending = useRef<Record<string, AnswerValue>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attempts = useRef(0);
  const kept = useRef(true);
  const storeKey = user ? outboxKey(user.id, id) : null;

  const persist = useCallback(async () => {
    if (!storeKey) return;
    kept.current = await writeOutbox(storeKey, {
      ...sending.current,
      ...pending.current,
    });
  }, [storeKey]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    Promise.all([
      authFetch<SessionDetail>(`/sessions/${id}`),
      readOutbox(outboxKey(user.id, id)),
    ])
      .then(([s, local]) => {
        if (cancelled) return;
        // Answers typed on this device but never confirmed are newer than the server's.
        const unsent = local?.values ?? {};
        const merged = { ...s.answers };
        for (const [key, value] of Object.entries(unsent)) {
          if (value === null) delete merged[key];
          else merged[key] = value;
        }
        pending.current = { ...unsent, ...pending.current };
        setSession(s);
        setAnswers(merged);
        setRestored(Object.keys(unsent).length);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError && err.status === 403
            ? t("Les séances sont réservées aux praticiens du cabinet.")
            : err instanceof ApiError &&
                (err.status === 404 || err.status === 400)
              ? t(
                  "Cette séance n’existe pas ou n’appartient pas à votre cabinet.",
                )
              : t("Impossible de charger la séance."),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [id, user, authFetch]);

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (inFlight.current) return false;
    const batch = pending.current;
    if (Object.keys(batch).length === 0) return true;
    pending.current = {};
    sending.current = batch;
    inFlight.current = true;
    setSave({ kind: "saving" });
    try {
      const result = await authFetch<SaveAnswersResult>(
        `/sessions/${id}/answers`,
        {
          method: "PUT",
          body: { answers: batch },
        },
      );
      setSession((s) =>
        s
          ? { ...s, answeredCount: result.answeredCount, status: result.status }
          : s,
      );
      setFieldErrors((errors) => {
        const next = { ...errors };
        for (const key of Object.keys(batch)) delete next[key];
        return next;
      });
      inFlight.current = false;
      sending.current = {};
      attempts.current = 0;
      setRestored(0);
      await persist();
      if (Object.keys(pending.current).length) return flush();
      setSave({ kind: "saved", at: result.savedAt });
      return true;
    } catch (err) {
      inFlight.current = false;
      sending.current = {};
      if (err instanceof ApiError && err.status === 400 && err.issues?.length) {
        setFieldErrors((errors) => ({
          ...errors,
          ...Object.fromEntries(err.issues!.map((i) => [i.path, i.message])),
        }));
        const refused = new Set(err.issues.map((i) => i.path));
        const rest = Object.fromEntries(
          Object.entries(batch).filter(([key]) => !refused.has(key)),
        );
        pending.current = { ...rest, ...pending.current };
        await persist();
        setSave({
          kind: "error",
          message: t("Certaines réponses n’ont pas été enregistrées."),
        });
        if (Object.keys(pending.current).length)
          timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
        return false;
      }
      // Network or server problem: put the batch back (newer edits win), keep it on the
      // device, and retry; the "online" event also triggers a send.
      pending.current = { ...batch, ...pending.current };
      await persist();
      if (isNetworkError(err)) {
        setSave({
          kind: "offline",
          count: Object.keys(pending.current).length,
          kept: kept.current,
        });
      } else {
        setSave({ kind: "error", message: errorText(err) });
      }
      if (!(err instanceof ApiError && err.status === 409)) {
        timer.current = setTimeout(
          () => void flush(),
          retryDelay(attempts.current++),
        );
      }
      return false;
    }
  }, [authFetch, id, persist]);

  function onChange(key: string, value: AnswerValue) {
    setAnswers((a) => {
      const next = { ...a };
      if (value === null) delete next[key];
      else next[key] = value;
      return next;
    });
    pending.current[key] = value;
    // Kept on the device at once, so a closed tab or a dead battery loses nothing.
    void persist();
    setSave((s) =>
      s.kind === "offline"
        ? { ...s, count: Object.keys(pending.current).length }
        : { kind: "pending" },
    );
    if (timer.current) clearTimeout(timer.current);
    if (save.kind !== "offline")
      timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
  }

  const hasSession = session !== null;
  useEffect(() => {
    if (!hasSession || Object.keys(pending.current).length === 0) return;
    const t0 = setTimeout(() => void flush(), 0);
    return () => clearTimeout(t0);
  }, [hasSession, flush]);

  useEffect(() => {
    const online = () => {
      attempts.current = 0;
      if (Object.keys(pending.current).length) void flush();
    };
    const offline = () =>
      setSave((s) =>
        Object.keys(pending.current).length || s.kind === "offline"
          ? {
              kind: "offline",
              count: Object.keys(pending.current).length,
              kept: kept.current,
            }
          : s,
      );
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, [flush]);

  useEffect(() => {
    // Answers kept on the device survive a reload: warn only when they could not be kept.
    const hasUnsaved = () =>
      !kept.current &&
      (Object.keys(pending.current).length > 0 || inFlight.current);
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsaved()) e.preventDefault();
    };
    const visibility = () => {
      if (document.visibilityState === "hidden" && hasUnsaved()) void flush();
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("visibilitychange", visibility);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [flush]);

  async function setStatus(status: SessionStatus) {
    if (!session) return;
    if (
      status === "cancelled" &&
      !window.confirm(
        t("Annuler cette séance ? Elle ne pourra plus être modifiée."),
      )
    )
      return;
    setBusy(status);
    setActionError(null);
    try {
      for (let i = 0; inFlight.current && i < 50; i++)
        await new Promise((r) => setTimeout(r, 100));
      if (!(await flush()) || Object.keys(pending.current).length) {
        throw new Error(
          t(
            "Des réponses ne sont pas encore enregistrées. Réessayez dans un instant.",
          ),
        );
      }
      const updated = await authFetch<SessionDetail>(
        `/sessions/${session.id}`,
        { method: "PATCH", body: { status } },
      );
      setSession(updated);
      setAnswers((current) =>
        // Reopened with answers still waiting on the device: keep them in view and send them.
        Object.keys(pending.current).length ? current : updated.answers,
      );
      if (status === "in_progress" && Object.keys(pending.current).length)
        void flush();
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && err.issues?.length) {
        setFieldErrors(
          Object.fromEntries(
            err.issues.map((i) => [i.path, t("Champ obligatoire")]),
          ),
        );
        setActionError(
          t("{0} champ(s) obligatoire(s) à compléter avant de terminer.", {
            0: err.issues.length,
          }),
        );
        document
          .getElementById(`field-${err.issues[0].path}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        setActionError(errorText(err));
      }
    } finally {
      setBusy(null);
    }
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-ink/70">{loadError}</p>
        <Link
          href="/app/sessions"
          className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline"
        >
          {t("← Retour aux séances")}
        </Link>
      </div>
    );
  }
  if (!session) return <PageSpinner />;

  const locked =
    session.status === "completed" || session.status === "cancelled";
  const { patient, definition } = session;

  return (
    <>
      <Link
        href={`/app/patients/${patient.id}`}
        className="text-sm font-medium text-ink/55 hover:text-ink"
      >
        {backArrow()} {patient.firstName} {patient.lastName}
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-6">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl font-medium tracking-tight text-ink">
              {t(SESSION_KIND_LABELS[session.kind])}
            </h1>
            <StatusBadge status={session.status} />
          </div>
          <p className="mt-1.5 text-ink/60">
            {patient.firstName} {patient.lastName}
            {patient.age !== null && ` · ${ageLabel(patient.age)}`} ·{" "}
            {formatDateTime(session.occurredAt ?? session.createdAt)} ·{" "}
            {session.spokenLanguages.map((l) => LANG_LABELS[l]).join(", ")}
          </p>
          <p className="mt-0.5 text-sm text-ink/45">
            {session.template.title} {t("· version")} {session.template.version}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {session.status !== "cancelled" && (
            <ButtonLink
              variant="secondary"
              href={`/app/sessions/${session.id}/report`}
            >
              {t("Compte rendu")}
            </ButtonLink>
          )}
          {session.status === "completed" && (
            <Button
              variant="secondary"
              onClick={() => setStatus("in_progress")}
              loading={busy === "in_progress"}
            >
              {t("Rouvrir")}
            </Button>
          )}
          {!locked && (
            <>
              <Button
                variant="ghost"
                className="text-ink/55"
                onClick={() => setStatus("cancelled")}
                loading={busy === "cancelled"}
              >
                {t("Annuler la séance")}
              </Button>
              <Button
                onClick={() => setStatus("completed")}
                loading={busy === "completed"}
              >
                {t("Terminer la séance")}
              </Button>
            </>
          )}
        </div>
      </div>

      {actionError && (
        <div className="mt-6">
          <Alert>{actionError}</Alert>
        </div>
      )}
      {restored > 0 && (
        <p className="mt-6 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {locked
            ? t(
                "{0} réponse(s) saisie(s) sur cet appareil n’ont pas été envoyées avant la fin de la séance. Rouvrez-la pour les envoyer.",
                { 0: restored },
              )
            : t(
                "{0} réponse(s) saisie(s) sans connexion sur cet appareil ont été remises dans le formulaire ; elles partent dès que la connexion le permet.",
                { 0: restored },
              )}
        </p>
      )}
      {session.status === "completed" && (
        <p className="mt-6 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
          {t(
            "Séance terminée : les réponses sont verrouillées. Rouvrez-la pour les modifier.",
          )}
        </p>
      )}

      <div className="mt-8">
        <RecordingsPanel session={session} locked={locked} />
      </div>

      <div className="mt-8 grid gap-8 pb-20 lg:grid-cols-[220px_minmax(0,1fr)] lg:pb-0">
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <SaveIndicator state={save} onRetry={() => void flush()} />
          <div className="mt-4">
            <Progress
              answered={session.answeredCount}
              total={session.fieldCount}
            />
            <p className="mt-1 text-xs text-ink/50">
              {session.answeredCount} / {session.fieldCount}{" "}
              {t("champs renseignés")}
            </p>
          </div>
          <nav
            aria-label={t("Sections du bilan")}
            className="mt-6 hidden lg:block"
          >
            <ol className="space-y-1 text-sm">
              {definition.sections.map((section, i) => {
                const done = section.fields.filter(
                  (f) => answers[f.key] !== undefined,
                ).length;
                const missingRequired = section.fields.some(
                  (f) => fieldErrors[f.key],
                );
                return (
                  <li key={section.key}>
                    <a
                      href={`#section-${section.key}`}
                      className="flex items-baseline gap-2 rounded-lg px-2 py-1.5 text-ink/65 transition hover:bg-sand-100 hover:text-ink"
                    >
                      <span className="font-display text-xs text-brand-500">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span className="min-w-0 flex-1 truncate">
                        {lt(section.title)}
                      </span>
                      <span
                        className={`text-xs tabular-nums ${missingRequired ? "text-clay-500" : "text-ink/40"}`}
                      >
                        {done}/{section.fields.length}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ol>
          </nav>
        </aside>

        <TemplateForm
          definition={definition}
          values={answers}
          onChange={onChange}
          disabled={locked}
          errors={fieldErrors}
          ageMonths={patient.ageMonths}
        />
      </div>

      <MobileBar
        state={save}
        answered={session.answeredCount}
        total={session.fieldCount}
        sections={definition.sections.map((section) => ({
          key: section.key,
          title: lt(section.title),
        }))}
        onRetry={() => void flush()}
      />
    </>
  );
}

function MobileBar({
  state,
  answered,
  total,
  sections,
  onRetry,
}: {
  state: SaveState;
  answered: number;
  total: number;
  sections: { key: string; title: string }[];
  onRetry: () => void;
}) {
  const [label, tone] =
    state.kind === "offline"
      ? [t("Hors ligne · {0} en attente", { 0: state.count }), "bg-amber-500"]
      : state.kind === "error"
        ? [t("Non enregistré"), "bg-clay-500"]
        : state.kind === "pending" || state.kind === "saving"
          ? [t("Enregistrement…"), "bg-amber-500 animate-pulse"]
          : state.kind === "saved"
            ? [t("Enregistré"), "bg-brand-500"]
            : [t("Enregistrement automatique"), "bg-sand-300"];
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-sand-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden print:hidden">
      <div className="flex items-center gap-3 px-4 py-2.5">
        <button
          type="button"
          onClick={
            state.kind === "offline" || state.kind === "error"
              ? onRetry
              : undefined
          }
          className="flex min-w-0 items-center gap-2 text-start text-[13px] text-ink/70"
          aria-live="polite"
        >
          <span
            className={`size-2 shrink-0 rounded-full ${tone}`}
            aria-hidden
          />
          <span className="truncate">{label}</span>
        </button>
        <span className="ms-auto shrink-0 text-xs tabular-nums text-ink/50">
          {answered}/{total}
        </span>
        <select
          aria-label={t("Aller à la section")}
          value=""
          onChange={(e) =>
            document
              .getElementById(`section-${e.target.value}`)
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
          className="h-9 max-w-[42%] shrink-0 rounded-lg border border-sand-200 bg-white px-2 text-sm text-ink/80"
        >
          <option value="" disabled>
            {t("Sections")}
          </option>
          {sections.map((s, i) => (
            <option key={s.key} value={s.key}>
              {i + 1}. {s.title}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function SaveIndicator({
  state,
  onRetry,
}: {
  state: SaveState;
  onRetry: () => void;
}) {
  const base = "flex items-center gap-2 text-sm";
  switch (state.kind) {
    case "idle":
      return (
        <p className={`${base} text-ink/45`}>
          {t("Enregistrement automatique")}
        </p>
      );
    case "pending":
    case "saving":
      return (
        <p className={`${base} text-ink/55`} aria-live="polite">
          <span
            className="size-2 animate-pulse rounded-full bg-amber-500"
            aria-hidden
          />
          {t("Enregistrement…")}
        </p>
      );
    case "saved":
      return (
        <p className={`${base} text-brand-700`} aria-live="polite">
          <span className="size-2 rounded-full bg-brand-500" aria-hidden />
          {t("Enregistré à")}{" "}
          {new Date(state.at).toLocaleTimeString(locale(), {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </p>
      );
    case "offline":
      return (
        <div className="text-sm text-amber-800" role="status">
          <p className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-amber-500" aria-hidden />
            {t("Hors ligne")}
          </p>
          <p className="mt-1 text-xs leading-snug">
            {state.kept
              ? tn(
                  "1 réponse gardée sur cet appareil : elle partira au retour de la connexion.",
                  "{n} réponses gardées sur cet appareil : elles partiront au retour de la connexion.",
                  state.count,
                )
              : t(
                  "Cet appareil ne peut pas garder les réponses : ne fermez pas la page avant le retour de la connexion.",
                )}
          </p>
          <button
            onClick={onRetry}
            className="mt-1 text-xs font-medium underline"
          >
            {t("Réessayer maintenant")}
          </button>
        </div>
      );
    case "error":
      return (
        <div className="text-sm text-clay-500" role="alert">
          <p className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-clay-500" aria-hidden />
            {t("Non enregistré")}
          </p>
          <p className="mt-1 text-xs leading-snug">{state.message}</p>
          <button
            onClick={onRetry}
            className="mt-1 text-xs font-medium underline"
          >
            {t("Réessayer maintenant")}
          </button>
        </div>
      );
  }
}
