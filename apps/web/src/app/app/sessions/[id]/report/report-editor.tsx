"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  readAssistStream,
  type AssistApi,
} from "@/components/rich-text/assist";
import { ReportPageEditor } from "@/components/rich-text/report-page-editor";
import type { Answers, AnswerValue } from "@/components/template-form";
import {
  Alert,
  Button,
  ButtonLink,
  PageSpinner,
  Spinner,
} from "@/components/ui";
import {
  ApiError,
  type Report,
  type ReportMessage,
  type SessionDetail,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  colorFor,
  useReportCollab,
  type CollabStatus,
  type Peer,
} from "@/lib/collab";
import {
  ageLabel,
  formatDate,
  formatDateTime,
  SESSION_KIND_LABELS,
} from "@/lib/labels";
import { ReportChat } from "./report-chat";

import { t, tn } from "@/lib/i18n";
/** Same markers the API refuses to finalize with. */
const TODO = /\[(À compléter|Brouillon sans IA|PRÉNOM|NOM|PROCHE)[^\]]*\]?/;

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export function ReportEditor() {
  const { id } = useParams<{ id: string }>();
  const { user, org, authFetch, getToken } = useAuth();
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [report, setReport] = useState<Report | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [generating, setGenerating] = useState<"ai" | "blank" | null>(null);
  const [busy, setBusy] = useState<"finalize" | "reopen" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [answers, setAnswers] = useState<Answers | null>(null);
  const [answerErrors, setAnswerErrors] = useState<Record<string, string>>({});
  const pendingAnswers = useRef<Answers>({});
  const answerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [messages, setMessages] = useState<ReportMessage[] | null>(null);
  const [unread, setUnread] = useState(0);

  const loadReport = useCallback(
    () =>
      authFetch<Report>(`/sessions/${id}/report`).catch((err) => {
        if (
          err instanceof ApiError &&
          err.status === 404 &&
          err.code === "report_not_found"
        )
          return null;
        throw err;
      }),
    [authFetch, id],
  );

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    Promise.all([authFetch<SessionDetail>(`/sessions/${id}`), loadReport()])
      .then(([s, r]) => {
        if (cancelled) return;
        setSession(s);
        setAnswers(s.answers);
        setReport(r);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError && err.status === 403
            ? t("Les comptes rendus sont réservés aux praticiens du cabinet.")
            : t("Impossible de charger ce compte rendu."),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [id, user, authFetch, loadReport]);

  const reportId = report?.id ?? null;
  useEffect(() => {
    if (!reportId) return;
    let cancelled = false;
    authFetch<ReportMessage[]>(`/sessions/${id}/report/messages`)
      .then((m) => !cancelled && setMessages(m))
      .catch(() => !cancelled && setMessages([]));
    return () => {
      cancelled = true;
    };
  }, [authFetch, id, reportId]);

  const addMessage = useCallback((m: ReportMessage) => {
    setMessages((list) =>
      list === null || list.some((x) => x.id === m.id) ? list : [...list, m],
    );
  }, []);

  const me = useMemo<Peer | null>(
    () =>
      user
        ? {
            id: user.id,
            name: `${user.firstName} ${user.lastName}`,
            color: colorFor(user.id),
          }
        : null,
    [user],
  );
  const collabProvider = useRef<{ sendStateless: (p: string) => void } | null>(
    null,
  );
  const collab = useReportCollab({
    name: org && reportId ? `report:${org.id}:${reportId}` : null,
    getToken,
    user: me,
    onMessage: (msg) => {
      if (msg.type === "chat") {
        const m = msg.message as ReportMessage;
        addMessage(m);
        if (!chatOpen && m.author.id !== user?.id) setUnread((n) => n + 1);
      }
      if (msg.type === "answers") void reloadAnswers();
      if (msg.type === "status") void loadReport().then((r) => setReport(r));
    },
  });

  useEffect(() => {
    collabProvider.current = collab.provider;
  }, [collab.provider]);

  const onText = useCallback(
    (next: Record<string, string>) =>
      setTexts((t) => (JSON.stringify(t) === JSON.stringify(next) ? t : next)),
    [],
  );

  const reloadAnswers = useCallback(async () => {
    const s = await authFetch<SessionDetail>(`/sessions/${id}`).catch(
      () => null,
    );
    // Answers still waiting to be saved here win over the server copy.
    if (s) setAnswers({ ...s.answers, ...pendingAnswers.current });
  }, [authFetch, id]);

  const saveAnswers = useCallback(async () => {
    const batch = pendingAnswers.current;
    pendingAnswers.current = {};
    if (!Object.keys(batch).length) return;
    try {
      await authFetch(`/sessions/${id}/answers`, {
        method: "PUT",
        body: { answers: batch },
      });
      setAnswerErrors((e) =>
        Object.fromEntries(Object.entries(e).filter(([k]) => !(k in batch))),
      );
      collabProvider.current?.sendStateless(
        JSON.stringify({ type: "answers" }),
      );
    } catch (err) {
      if (err instanceof ApiError && err.issues?.length)
        setAnswerErrors((e) => ({
          ...e,
          ...Object.fromEntries(err.issues.map((i) => [i.path, i.message])),
        }));
      else setError(errorText(err));
    }
  }, [authFetch, id]);

  const writeStepText = useCallback(
    async (stepKey: string) => {
      // Answers typed a moment ago must be saved before they are written up.
      if (answerTimer.current) clearTimeout(answerTimer.current);
      await saveAnswers();
      setNotice(null);
      try {
        const r = await authFetch<{
          paragraphs: string[];
          source: "ai" | "plain";
          reason: "no_consent" | "ai_off" | null;
        }>(`/sessions/${id}/report/steps/${encodeURIComponent(stepKey)}/text`, {
          method: "POST",
        });
        if (r.reason === "no_consent")
          setNotice(
            t(
              "Texte simple, sans IA : le patient n’a pas consenti à l’assistance par IA. Reformulez-le si besoin.",
            ),
          );
        if (r.reason === "ai_off")
          setNotice(
            t(
              "Texte simple, sans IA : l’IA n’est pas configurée sur ce serveur. Reformulez-le si besoin.",
            ),
          );
        return r.paragraphs;
      } catch (err) {
        setError(errorText(err));
        return null;
      }
    },
    [authFetch, id, saveAnswers],
  );

  const setAnswer = useCallback(
    (key: string, value: AnswerValue) => {
      setAnswers((a) => ({ ...(a ?? {}), [key]: value }));
      pendingAnswers.current[key] = value;
      if (answerTimer.current) clearTimeout(answerTimer.current);
      answerTimer.current = setTimeout(() => void saveAnswers(), 700);
    },
    [saveAnswers],
  );

  const assist = useMemo<AssistApi | null>(() => {
    if (!session || !user) return null;
    const lang = report?.language ?? session.reportLanguage;
    const signer = session.practitioner;
    return {
      unavailable: session.patient.consents.ai_processing
        ? null
        : t(
            "Le patient (ou son représentant) n’a pas consenti à l’assistance par IA : ajoutez ce consentement dans son dossier.",
          ),
      run: async (action, selection, onText, signal) => {
        const res = await authFetch<Response>(`/sessions/${id}/report/assist`, {
          method: "POST",
          body: { action, selection },
          responseType: "response",
          signal,
        });
        return readAssistStream(res, onText);
      },
      letterhead: {
        name: org?.name ?? "",
        signer: `${signer.firstName} ${signer.lastName}`,
        signerTitle: signer.professionalTitle,
        lines: [
          org?.address,
          org?.city,
          [org?.phone, org?.email].filter(Boolean).join(" · "),
        ].filter((l): l is string => !!l),
        city: org?.city ?? null,
        rtl: lang === "ar" || lang === "ary",
        langTag:
          lang === "ar" || lang === "ary"
            ? "ar-MA"
            : lang === "en"
              ? "en-GB"
              : "fr-FR",
      },
    };
  }, [session, user, org, report?.language, authFetch, id]);

  async function create(source: "ai" | "blank") {
    if (
      report &&
      !window.confirm(
        t(
          "Remplacer le brouillon actuel ? Le texte de toutes les sections sera remplacé, pour tous les collègues.",
        ),
      )
    )
      return;
    setGenerating(source);
    setError(null);
    setIssues({});
    try {
      setReport(
        await authFetch<Report>(`/sessions/${id}/report`, {
          method: "POST",
          body: { source, replace: !!report },
        }),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setGenerating(null);
    }
  }

  async function changeStatus(action: "finalize" | "reopen") {
    if (
      action === "reopen" &&
      report?.status === "sent" &&
      !window.confirm(
        t(
          "Ce compte rendu a été partagé avec la famille. Si vous le rouvrez, le lien envoyé ne marchera plus : il faudra en envoyer un nouveau après vos corrections. Continuer ?",
        ),
      )
    )
      return;
    setBusy(action);
    setError(null);
    try {
      for (
        let i = 0;
        collab.provider && collab.provider.unsyncedChanges > 0 && i < 50;
        i++
      )
        await new Promise((r) => setTimeout(r, 100));
      if (collab.provider && collab.provider.unsyncedChanges > 0)
        throw new Error(
          t(
            "Vos dernières modifications ne sont pas encore envoyées. Vérifiez la connexion et réessayez.",
          ),
        );
      setReport(
        await authFetch<Report>(`/sessions/${id}/report/${action}`, {
          method: "POST",
        }),
      );
      setIssues({});
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && err.issues?.length) {
        setIssues(
          Object.fromEntries(err.issues.map((i) => [i.path, i.message])),
        );
        document
          .getElementById(`report-${err.issues[0].path}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      setError(errorText(err));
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
  if (!session || report === undefined || !user || !me) return <PageSpinner />;

  const { patient } = session;
  const aiAllowed = patient.consents.ai_processing;
  // "sent" (shared with the family) is locked too.
  const finalized = !!report && report.status !== "draft";
  const editable = !finalized && collab.status !== "denied";
  const textOf = (key: string) =>
    texts[key] ?? report?.sections.find((s) => s.key === key)?.content ?? "";
  const toReview =
    report?.sections.filter((s) => TODO.test(textOf(s.key))).length ?? 0;

  return (
    <div className={`mx-auto ${chatOpen ? "max-w-6xl" : "max-w-5xl"}`}>
      <Link
        href={`/app/sessions/${session.id}`}
        className="text-sm font-medium text-ink/55 hover:text-ink print:hidden"
      >
        {t("← Séance du")} {formatDate(session.occurredAt ?? session.createdAt)}
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-6 print:mt-0">
        <div>
          <p className="text-sm font-medium uppercase tracking-wider text-brand-600">
            {t("Compte rendu")}
          </p>
          <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-ink">
            {patient.firstName} {patient.lastName}
          </h1>
          <p className="mt-1.5 text-ink/60">
            {t(SESSION_KIND_LABELS[session.kind])}
            {patient.age !== null && ` · ${ageLabel(patient.age)}`} ·{" "}
            {formatDateTime(session.occurredAt ?? session.createdAt)}
          </p>
        </div>

        {report && (
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              variant="ghost"
              onClick={() => {
                setChatOpen((o) => !o);
                setUnread(0);
              }}
              aria-pressed={chatOpen}
            >
              {t("Discussion")}
              {unread > 0 && (
                <span className="ms-1.5 rounded-full bg-clay-500 px-1.5 text-xs text-white">
                  {unread}
                </span>
              )}
              {!unread && messages && messages.length > 0 && (
                <span className="ms-1.5 text-ink/45">{messages.length}</span>
              )}
            </Button>
            {finalized ? (
              <>
                <Button
                  variant="secondary"
                  onClick={() => changeStatus("reopen")}
                  loading={busy === "reopen"}
                >
                  {t("Rouvrir")}
                </Button>
                <ButtonLink
                  href={`/app/sessions/${session.id}/report/document`}
                >
                  {t("Document PDF")}
                </ButtonLink>
              </>
            ) : (
              <>
                <ButtonLink
                  variant="ghost"
                  href={`/app/sessions/${session.id}/report/document`}
                >
                  {t("Aperçu")}
                </ButtonLink>
                {aiAllowed && (
                  <Button
                    variant="ghost"
                    onClick={() => create("ai")}
                    loading={generating === "ai"}
                    disabled={!!generating}
                  >
                    {t("Régénérer")}
                  </Button>
                )}
                <Button
                  onClick={() => changeStatus("finalize")}
                  loading={busy === "finalize"}
                >
                  {t("Finaliser")}
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {notice && (
        <div className="mt-6 flex items-start justify-between gap-3 rounded-xl border border-sand-200 bg-sand-50 px-4 py-3 text-sm text-ink/70 print:hidden">
          <p>{notice}</p>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-ink/50 hover:text-ink"
            aria-label={t("Fermer")}
          >
            {t("×")}
          </button>
        </div>
      )}
      {error && (
        <div className="mt-6 print:hidden">
          <Alert>{error}</Alert>
        </div>
      )}

      {!report ? (
        <StartPanel
          session={session}
          aiAllowed={aiAllowed}
          generating={generating}
          onCreate={create}
        />
      ) : generating ? (
        <Generating />
      ) : (
        <div
          className={
            chatOpen
              ? "mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
              : "mt-6"
          }
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm print:hidden">
              <LiveIndicator
                status={collab.status}
                synced={collab.synced}
                unsynced={collab.unsynced}
                finalized={finalized}
              />
              {collab.peers.length > 0 && (
                <span className="flex items-center gap-2 text-ink/55">
                  <span className="flex -space-x-1.5">
                    {collab.peers.map((p) => (
                      <span
                        key={p.id}
                        title={p.name}
                        className="grid size-7 place-items-center rounded-full border-2 border-white text-[11px] font-semibold text-white"
                        style={{ backgroundColor: p.color }}
                      >
                        {initials(p.name)}
                      </span>
                    ))}
                  </span>
                  {collab.peers.length === 1
                    ? t("{0} est aussi sur ce compte rendu", {
                        0: collab.peers[0]!.name,
                      })
                    : t("{0} collègues sont aussi ici", {
                        0: collab.peers.length,
                      })}
                </span>
              )}
              {finalized && report.finalizedAt && (
                <span className="text-brand-700">
                  {t("Finalisé le")} {formatDate(report.finalizedAt)}
                  {report.finalizedBy &&
                    t(" par {0} {1}", {
                      0: report.finalizedBy.firstName,
                      1: report.finalizedBy.lastName,
                    })}
                </span>
              )}
              {!finalized && toReview > 0 && (
                <span className="text-amber-800">
                  {tn(
                    "{n} section à compléter (passages entre crochets)",
                    "{n} sections à compléter (passages entre crochets)",
                    toReview,
                  )}
                </span>
              )}
            </div>

            {!collab.provider || !collab.synced ? (
              <div className="mt-4 flex justify-center rounded-2xl border border-sand-200 bg-white py-16 text-brand-600">
                {collab.status === "denied" ? (
                  <p className="text-sm text-ink/60">
                    {t("Accès refusé à ce compte rendu.")}
                  </p>
                ) : (
                  <Spinner className="size-6" />
                )}
              </div>
            ) : (
              <div className="mt-4">
                <ReportPageEditor
                  provider={collab.provider}
                  user={me}
                  rtl={report.language === "ar"}
                  issues={issues}
                  onText={onText}
                  assist={assist ?? undefined}
                  blocks={{
                    definition: session.definition,
                    answers,
                    ageMonths: session.patient.ageMonths,
                    lang: "fr",
                    editable,
                    answersLocked:
                      session.status === "completed" ||
                      session.status === "cancelled"
                        ? t(
                            "Séance terminée : rouvrez-la pour modifier les réponses.",
                          )
                        : null,
                    setAnswer,
                    errors: answerErrors,
                    writeStepText,
                  }}
                />
              </div>
            )}

            {report.lastGeneration &&
              report.lastGeneration.provider !== "offline" && (
                <p className="mt-6 text-xs leading-relaxed text-ink/45 print:hidden">
                  {t("Brouillon rédigé par IA le")}{" "}
                  {formatDateTime(report.lastGeneration.createdAt)}{" "}
                  {t(
                    "à partir des notes de séance anonymisées. Il ne remplace pas votre jugement clinique : relisez chaque section avant de finaliser.",
                  )}
                </p>
              )}
          </div>

          {chatOpen && (
            <div className="sticky top-3 h-[calc(100vh-1.5rem)] max-h-[720px]">
              <ReportChat
                messages={messages}
                meId={user.id}
                onClose={() => setChatOpen(false)}
                onSend={async (body) => {
                  addMessage(
                    await authFetch<ReportMessage>(
                      `/sessions/${id}/report/messages`,
                      { method: "POST", body: { body } },
                    ),
                  );
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StartPanel({
  session,
  aiAllowed,
  generating,
  onCreate,
}: {
  session: SessionDetail;
  aiAllowed: boolean;
  generating: "ai" | "blank" | null;
  onCreate: (source: "ai" | "blank") => void;
}) {
  if (generating === "ai") return <Generating />;
  const noAnswers = session.answeredCount === 0;
  return (
    <div className="mt-8 grid gap-4 sm:grid-cols-2">
      <div className="rounded-2xl border border-brand-200 bg-brand-50/60 p-6">
        <h2 className="font-display text-xl font-medium text-ink">
          {t("Brouillon rédigé par l’IA")}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-ink/65">
          {t("À partir des")} {session.answeredCount}{" "}
          {t(
            "réponses de la séance. Les noms, téléphones et e-mails sont retirés avant l’envoi ; l’IA n’invente pas de résultats et signale ce qu’il manque.",
          )}
        </p>
        {!aiAllowed ? (
          <p className="mt-4 rounded-xl bg-white px-4 py-3 text-sm text-ink/70">
            {t("Consentement à l’assistance par IA non recueilli.")}{" "}
            <Link
              href={`/app/patients/${session.patient.id}`}
              className="font-medium text-brand-700 underline"
            >
              {t("Le recueillir")}
            </Link>
          </p>
        ) : noAnswers ? (
          <p className="mt-4 text-sm text-ink/60">
            {t("Renseignez d’abord quelques réponses dans la séance.")}
          </p>
        ) : (
          <Button className="mt-5" onClick={() => onCreate("ai")}>
            {t("Générer le brouillon")}
          </Button>
        )}
      </div>
      <div className="rounded-2xl border border-sand-200 bg-white p-6">
        <h2 className="font-display text-xl font-medium text-ink">
          {t("Compte rendu vierge")}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-ink/65">
          {t(
            "Les sections du modèle, à rédiger vous-même. Aucune donnée n’est envoyée à un service d’IA.",
          )}
        </p>
        <Button
          variant="secondary"
          className="mt-5"
          onClick={() => onCreate("blank")}
          loading={generating === "blank"}
        >
          {t("Commencer")}
        </Button>
      </div>
    </div>
  );
}

function Generating() {
  return (
    <div
      className="mt-8 flex flex-col items-center rounded-2xl border border-sand-200 bg-white px-6 py-16 text-center"
      aria-busy
    >
      <Spinner className="size-6 text-brand-600" />
      <p className="mt-4 font-medium text-ink">
        {t("Rédaction du brouillon…")}
      </p>
      <p className="mt-1 text-sm text-ink/55">
        {t("Cela prend généralement moins d’une minute.")}
      </p>
    </div>
  );
}

function LiveIndicator({
  status,
  synced,
  unsynced,
  finalized,
}: {
  status: CollabStatus;
  synced: boolean;
  unsynced: number;
  finalized: boolean;
}) {
  const [cls, label] =
    status === "denied"
      ? ["text-clay-500", t("Accès refusé")]
      : status === "disconnected"
        ? [
            "text-clay-500",
            t(
              "Hors ligne : vos modifications partiront au retour de la connexion",
            ),
          ]
        : finalized
          ? ["text-ink/55", t("Verrouillé")]
          : !synced
            ? ["text-ink/45", "Connexion…"]
            : unsynced > 0
              ? ["text-ink/55", "Enregistrement…"]
              : [
                  "text-brand-700",
                  t("Enregistré · modifications partagées en direct"),
                ];
  return (
    <span
      className={`inline-flex items-center gap-1.5 ${cls}`}
      aria-live="polite"
    >
      <span
        className={`size-2 rounded-full ${status === "connected" ? "bg-brand-500" : "bg-current"}`}
        aria-hidden
      />
      {label}
    </span>
  );
}
