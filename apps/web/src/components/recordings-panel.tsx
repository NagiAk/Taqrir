"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Spinner } from "@/components/ui";
import type { Recording, SessionDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime } from "@/lib/labels";

import { t } from "@/lib/i18n";
const cx = (...c: (string | false | null | undefined)[]) =>
  c.filter(Boolean).join(" ");
const message = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function formatDuration(ms: number | null) {
  if (ms === null) return t("durée inconnue");
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min ${sec} s`;
}

/** The first format this browser can record (Chrome/Firefox: webm/ogg, Safari: mp4). */
function pickMimeType() {
  if (typeof MediaRecorder === "undefined") return null;
  return (
    [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
    ].find((t) => MediaRecorder.isTypeSupported(t)) ?? ""
  );
}

const extension = (mime: string) =>
  mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";

function readDuration(file: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = "metadata";
    const done = (v: number | null) => {
      URL.revokeObjectURL(url);
      resolve(v);
    };
    audio.onloadedmetadata = () =>
      done(
        Number.isFinite(audio.duration)
          ? Math.round(audio.duration * 1000)
          : null,
      );
    audio.onerror = () => done(null);
    audio.src = url;
  });
}

type Pending = {
  blob: Blob;
  durationMs: number | null;
  name: string;
  error: string | null;
};

export function RecordingsPanel({
  session,
  locked,
}: {
  session: SessionDetail;
  locked: boolean;
}) {
  const { authFetch } = useAuth();
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [uploading, setUploading] = useState(false);
  const base = `/sessions/${session.id}/recordings`;
  const consented = session.patient.consents.audio_recording;

  const fetchList = useCallback(
    () => authFetch<Recording[]>(base),
    [authFetch, base],
  );
  const reload = useCallback(
    async () => setRecordings(await fetchList()),
    [fetchList],
  );

  useEffect(() => {
    let cancelled = false;
    fetchList()
      .then((list) => !cancelled && setRecordings(list))
      .catch((err) => !cancelled && setError(message(err)));
    return () => {
      cancelled = true;
    };
  }, [fetchList]);

  const transcribing = recordings?.some((r) => r.status === "transcribing");
  useEffect(() => {
    if (!transcribing) return;
    const timer = setInterval(
      () =>
        fetchList()
          .then(setRecordings)
          .catch(() => {}),
      3000,
    );
    return () => clearInterval(timer);
  }, [transcribing, fetchList]);

  async function send(p: Pending) {
    setUploading(true);
    setPending({ ...p, error: null });
    try {
      const form = new FormData();
      if (p.durationMs !== null)
        form.append("durationMs", String(p.durationMs));
      form.append("audio", p.blob, p.name);
      const created = await authFetch<Recording>(base, {
        method: "POST",
        body: form,
      });
      setRecordings((list) => [...(list ?? []), created]);
      setPending(null);
    } catch (err) {
      setPending({ ...p, error: message(err) });
    } finally {
      setUploading(false);
    }
  }

  if (!consented && !recordings?.length && !pending && !error)
    return (
      <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl border border-sand-200 bg-white px-6 py-3 text-sm text-ink/60">
        {t("Audio désactivé : consentement à l’enregistrement non recueilli.")}
        <Link
          href={`/app/patients/${session.patient.id}`}
          className="font-medium text-brand-700 hover:underline"
        >
          {t("Gérer les consentements")}
        </Link>
      </p>
    );

  return (
    <section
      className="rounded-2xl border border-sand-200 bg-white"
      aria-labelledby="audio-title"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-sand-200 px-6 py-4">
        <div>
          <h2
            id="audio-title"
            className="font-display text-xl font-medium text-ink"
          >
            {t("Audio de la séance")}
          </h2>
          <p className="text-sm text-ink/55">
            {t(
              "Enregistrez la séance : la transcription aide à rédiger le compte rendu.",
            )}
          </p>
        </div>
        {consented && !locked && !pending && (
          <Recorder disabled={uploading} onDone={(p) => void send(p)} />
        )}
      </header>

      <div className="space-y-4 px-6 py-5">
        {!consented && (
          <p className="rounded-xl bg-sand-100 px-4 py-3 text-sm text-ink/70">
            {t(
              "Le consentement à l’enregistrement audio n’a pas été recueilli pour ce patient.",
            )}{" "}
            <Link
              href={`/app/patients/${session.patient.id}`}
              className="font-medium text-brand-700 hover:underline"
            >
              {t("Gérer les consentements")}
            </Link>
          </p>
        )}
        {error && <Alert>{error}</Alert>}
        {pending && (
          <PendingUpload
            pending={pending}
            uploading={uploading}
            onRetry={() => void send(pending)}
            onDiscard={() => {
              if (
                confirm(
                  t(
                    "Abandonner cet enregistrement ? Il n’a pas été envoyé et sera perdu.",
                  ),
                )
              )
                setPending(null);
            }}
          />
        )}
        {recordings === null ? (
          !error && <Spinner className="text-brand-700" />
        ) : recordings.length === 0 && !pending ? (
          <p className="text-sm text-ink/50">
            {t("Aucun enregistrement pour cette séance.")}
          </p>
        ) : (
          recordings.map((r, i) => (
            <RecordingItem
              key={r.id}
              index={i}
              recording={r}
              base={base}
              locked={locked}
              onChange={(next) =>
                setRecordings(
                  (list) =>
                    list?.map((x) => (x.id === next.id ? next : x)) ?? null,
                )
              }
              onRemoved={() => void reload()}
            />
          ))
        )}
      </div>
    </section>
  );
}

function Recorder({
  disabled,
  onDone,
}: {
  disabled: boolean;
  onDone: (p: Pending) => void;
}) {
  const [state, setState] = useState<"idle" | "recording" | "paused">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const clock = useRef({ startedAt: 0, banked: 0 });
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state !== "recording") return;
    const timer = setInterval(
      () =>
        setElapsed(clock.current.banked + Date.now() - clock.current.startedAt),
      500,
    );
    return () => clearInterval(timer);
  }, [state]);

  useEffect(() => {
    if (state === "idle") return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  useEffect(
    () => () => recorder.current?.stream.getTracks().forEach((t) => t.stop()),
    [],
  );

  async function start() {
    setError(null);
    const mimeType = pickMimeType();
    if (mimeType === null || !navigator.mediaDevices?.getUserMedia) {
      setError(
        t(
          "Ce navigateur ne permet pas d’enregistrer. Importez plutôt un fichier audio.",
        ),
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      const rec = new MediaRecorder(
        stream,
        mimeType ? { mimeType, audioBitsPerSecond: 48_000 } : undefined,
      );
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = rec.mimeType || mimeType || "audio/webm";
        const durationMs = clock.current.banked;
        const stamp = new Date()
          .toISOString()
          .slice(0, 16)
          .replace(/[:T]/g, "-");
        onDone({
          blob: new Blob(chunks.current, { type }),
          durationMs,
          name: `seance-${stamp}.${extension(type)}`,
          error: null,
        });
        setState("idle");
        setElapsed(0);
      };
      // Chunks every second: little is lost if the tab crashes, and memory stays flat.
      rec.start(1000);
      recorder.current = rec;
      clock.current = { startedAt: Date.now(), banked: 0 };
      setState("recording");
    } catch (err) {
      setError(
        err instanceof DOMException && err.name === "NotAllowedError"
          ? t(
              "Accès au micro refusé. Autorisez-le dans le navigateur, puis réessayez.",
            )
          : t("Impossible d’accéder au micro."),
      );
    }
  }

  function pause() {
    recorder.current?.pause();
    clock.current.banked += Date.now() - clock.current.startedAt;
    setElapsed(clock.current.banked);
    setState("paused");
  }

  function resume() {
    recorder.current?.resume();
    clock.current.startedAt = Date.now();
    setState("recording");
  }

  function stop() {
    if (state === "recording")
      clock.current.banked += Date.now() - clock.current.startedAt;
    recorder.current?.stop();
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    onDone({
      blob: file,
      durationMs: await readDuration(file),
      name: file.name,
      error: null,
    });
  }

  if (state === "idle") {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="flex gap-2">
          <Button
            variant="secondary"
            disabled={disabled}
            onClick={() => fileInput.current?.click()}
          >
            {t("Importer un fichier")}
          </Button>
          <Button disabled={disabled} onClick={() => void start()}>
            <span className="size-2.5 rounded-full bg-red-400" aria-hidden />
            {t("Enregistrer")}
          </Button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={(e) => {
            void importFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        {error && (
          <p className="max-w-xs text-end text-[13px] text-clay-500">{error}</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3" role="status" aria-live="polite">
      <span className="flex items-center gap-2 font-mono text-lg tabular-nums text-ink">
        <span
          className={cx(
            "size-3 rounded-full",
            state === "recording" ? "animate-pulse bg-red-500" : "bg-ink/30",
          )}
          aria-hidden
        />
        {formatClock(elapsed)}
      </span>
      <span className="text-sm text-ink/55">
        {state === "recording" ? t("Enregistrement…") : t("En pause")}
      </span>
      {state === "recording" ? (
        <Button variant="secondary" onClick={pause}>
          {t("Pause")}
        </Button>
      ) : (
        <Button variant="secondary" onClick={resume}>
          {t("Reprendre")}
        </Button>
      )}
      <Button onClick={stop}>{t("Arrêter et envoyer")}</Button>
    </div>
  );
}

const formatClock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

function PendingUpload({
  pending,
  uploading,
  onRetry,
  onDiscard,
}: {
  pending: Pending;
  uploading: boolean;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const [url] = useState(() => URL.createObjectURL(pending.blob));
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <div
      className={cx(
        "rounded-xl border p-4",
        pending.error
          ? "border-clay-500/40 bg-clay-500/5"
          : "border-sand-200 bg-sand-50",
      )}
    >
      {uploading ? (
        <p className="flex items-center gap-2 text-sm text-ink/70">
          <Spinner className="text-brand-700" />{" "}
          {t("Envoi de l’enregistrement (")}
          {(pending.blob.size / 1_048_576).toFixed(1)} {t("Mo)…")}
        </p>
      ) : (
        <>
          <p className="text-sm text-ink">
            {t("L’enregistrement n’a pas pu être envoyé")}
            {pending.error ? ` : ${pending.error}` : "."}{" "}
            {t("Il est conservé dans cette page.")}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button className="h-9" onClick={onRetry}>
              {t("Réessayer l’envoi")}
            </Button>
            <a
              href={url}
              download={pending.name}
              className="inline-flex h-9 items-center rounded-xl border border-sand-200 bg-white px-4 text-sm font-medium text-ink hover:bg-sand-100"
            >
              {t("Télécharger une copie")}
            </a>
            <Button
              variant="ghost"
              className="h-9 text-clay-500"
              onClick={onDiscard}
            >
              {t("Abandonner")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

const ERRORS: Record<string, string> = {
  get interrupted() {
    return t("La transcription a été interrompue (redémarrage du serveur).");
  },
};

function RecordingItem({
  index,
  recording,
  base,
  locked,
  onChange,
  onRemoved,
}: {
  index: number;
  recording: Recording;
  base: string;
  locked: boolean;
  onChange: (r: Recording) => void;
  onRemoved: () => void;
}) {
  const { authFetch } = useAuth();
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const r = recording;
  const edited = Object.keys(texts).length > 0;

  useEffect(
    () => () => void (audioUrl && URL.revokeObjectURL(audioUrl)),
    [audioUrl],
  );

  async function act<T>(key: string, fn: () => Promise<T>) {
    setBusy(key);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
    }
  }

  const listen = () =>
    act("listen", async () => {
      const blob = await authFetch<Blob>(`${base}/${r.id}/audio`, {
        responseType: "blob",
      });
      setAudioUrl(URL.createObjectURL(blob));
    });

  const saveTranscript = () =>
    act("save", async () => {
      const segments = Object.entries(texts).map(([position, text]) => ({
        position: Number(position),
        text,
      }));
      onChange(
        await authFetch<Recording>(`${base}/${r.id}/transcript`, {
          method: "PUT",
          body: { segments },
        }),
      );
      setTexts({});
    });

  return (
    <article className="rounded-xl border border-sand-200">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">
            {t("Enregistrement")} {index + 1} · {formatDuration(r.durationMs)}
          </p>
          <p className="text-sm text-ink/55">
            {formatDateTime(r.createdAt)}
            {r.uploadedBy &&
              ` · ${r.uploadedBy.firstName} ${r.uploadedBy.lastName}`}
            {!r.audioAvailable &&
              t(" · audio supprimé, transcription conservée")}
          </p>
        </div>
        <StatusPill status={r.status} />
        {r.audioAvailable && !audioUrl && (
          <Button
            variant="secondary"
            className="h-9"
            loading={busy === "listen"}
            onClick={listen}
          >
            {t("Écouter")}
          </Button>
        )}
        {r.status === "failed" && r.audioAvailable && !locked && (
          <Button
            variant="secondary"
            className="h-9"
            loading={busy === "retry"}
            onClick={() =>
              act("retry", async () =>
                onChange(
                  await authFetch<Recording>(`${base}/${r.id}/transcribe`, {
                    method: "POST",
                  }),
                ),
              )
            }
          >
            {t("Relancer la transcription")}
          </Button>
        )}
      </div>

      {audioUrl && (
        <div className="px-4 pb-3">
          <audio controls autoPlay src={audioUrl} className="w-full" />
        </div>
      )}
      {r.status === "failed" && (
        <p className="px-4 pb-3 text-sm text-clay-500">
          {ERRORS[r.errorCode ?? ""] ?? t("La transcription a échoué.")}
        </p>
      )}
      {r.status === "transcribing" && (
        <p className="flex items-center gap-2 px-4 pb-3 text-sm text-ink/60">
          <Spinner className="text-brand-700" />{" "}
          {t(
            "Transcription en cours… vous pouvez continuer à remplir le bilan.",
          )}
        </p>
      )}

      {r.status === "transcribed" && (
        <div className="space-y-2 border-t border-sand-200 px-4 py-3">
          <p className="text-sm font-medium text-ink/70">
            {t("Transcription")}
            {r.transcriptEditedAt && (
              <span className="font-normal text-ink/45">
                {" "}
                {t("· corrigée")}
              </span>
            )}
          </p>
          {r.segments.map((s) => (
            <textarea
              key={s.position}
              dir="auto"
              aria-label={t("Transcription, passage {0}", {
                0: s.position + 1,
              })}
              value={texts[s.position] ?? s.text}
              disabled={locked}
              onChange={(e) =>
                setTexts((t) => ({ ...t, [s.position]: e.target.value }))
              }
              rows={Math.min(
                12,
                Math.max(
                  2,
                  Math.ceil((texts[s.position] ?? s.text).length / 90),
                ),
              )}
              className="w-full rounded-lg border border-sand-200 bg-white px-3 py-2 text-sm leading-relaxed text-ink focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15 disabled:bg-sand-50"
            />
          ))}
          {edited && (
            <div className="flex gap-2">
              <Button
                className="h-9"
                loading={busy === "save"}
                onClick={saveTranscript}
              >
                {t("Enregistrer la transcription")}
              </Button>
              <Button
                variant="ghost"
                className="h-9"
                onClick={() => setTexts({})}
              >
                {t("Annuler")}
              </Button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="px-4 pb-3">
          <Alert>{error}</Alert>
        </div>
      )}

      {r.status !== "transcribing" && (
        <div className="flex flex-wrap justify-end gap-1 border-t border-sand-100 px-3 py-2">
          {r.audioAvailable && r.status === "transcribed" && (
            <Button
              variant="ghost"
              className="h-8 text-sm text-ink/60"
              loading={busy === "audio"}
              onClick={() => {
                if (
                  confirm(
                    t(
                      "Supprimer définitivement l’audio ? La transcription est conservée.",
                    ),
                  )
                )
                  void act("audio", async () => {
                    onChange(
                      await authFetch<Recording>(`${base}/${r.id}/audio`, {
                        method: "DELETE",
                      }),
                    );
                    setAudioUrl(null);
                  });
              }}
            >
              {t("Supprimer l’audio")}
            </Button>
          )}
          <Button
            variant="ghost"
            className="h-8 text-sm text-clay-500 hover:bg-clay-500/10"
            loading={busy === "delete"}
            onClick={() => {
              if (
                confirm(
                  t(
                    "Supprimer définitivement l’enregistrement et sa transcription ?",
                  ),
                )
              )
                void act("delete", async () => {
                  await authFetch(`${base}/${r.id}`, { method: "DELETE" });
                  onRemoved();
                });
            }}
          >
            {t("Tout supprimer")}
          </Button>
        </div>
      )}
    </article>
  );
}

function StatusPill({ status }: { status: Recording["status"] }) {
  const map: Record<Recording["status"], [string, string]> = {
    uploaded: [t("Reçu"), "bg-sand-100 text-ink/60"],
    transcribing: ["Transcription…", "bg-amber-100 text-amber-800"],
    transcribed: [t("Transcrit"), "bg-brand-50 text-brand-700"],
    failed: [t("Échec"), "bg-clay-500/10 text-clay-500"],
  };
  const [label, style] = map[status];
  return (
    <span className={cx("rounded-full px-2.5 py-1 text-xs font-medium", style)}>
      {label}
    </span>
  );
}
