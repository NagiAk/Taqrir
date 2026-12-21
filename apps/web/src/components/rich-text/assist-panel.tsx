"use client";

import type { Editor } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import {
  ASSIST_LABELS,
  LETTER_ACTIONS,
  paragraphsOf,
  SELECTION_ACTIONS,
  type AssistAction,
  type AssistApi,
} from "./assist";

import { t } from "@/lib/i18n";
export type AssistTarget = {
  action: AssistAction;
  from: number;
  to: number;
  selection?: string;
};

const SUBJECTS: Partial<Record<AssistAction, string>> = {
  school_letter: "Objet : bilan et aménagements en classe",
  insurer_report: "Objet : demande de prise en charge",
};

/**
 * The assistant's answer, shown while it is written, for the practitioner to accept or not:
 * nothing enters the shared report until they click Insert or Replace. Letters stay out of the
 * report: copy them or download them as Word.
 */
export function AssistPanel({
  editor,
  api,
  target,
  onClose,
}: {
  editor: Editor;
  api: AssistApi;
  target: AssistTarget;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"writing" | "done" | "error">("writing");
  const [source, setSource] = useState<"ai" | "plain" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const textRef = useRef<HTMLDivElement>(null);
  const letter = LETTER_ACTIONS.includes(target.action);
  const onSelection = SELECTION_ACTIONS.includes(target.action);

  useEffect(() => {
    const abort = new AbortController();
    api
      .run(
        target.action,
        target.selection,
        (t) => setText((x) => x + t),
        abort.signal,
      )
      .then((src) => {
        setSource(src);
        setState("done");
      })
      .catch((err: unknown) => {
        if (abort.signal.aborted) return;
        // A text cut off by an error is never kept: it could be incomplete or wrong.
        setText("");
        setError(
          err instanceof Error ? err.message : t("Une erreur est survenue."),
        );
        setState("error");
      });
    return () => abort.abort();
  }, [api, target, attempt]);

  useEffect(() => {
    if (state === "writing")
      textRef.current?.scrollTo({ top: textRef.current.scrollHeight });
  }, [text, state]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const paragraphs = paragraphsOf(text);
  const content =
    target.action === "recommendations"
      ? [
          {
            type: "bulletList",
            content: paragraphs.map((p) => ({
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: p }] },
              ],
            })),
          },
        ]
      : paragraphs.map((p) => ({
          type: "paragraph",
          content: [{ type: "text", text: p }],
        }));

  function insert(replace: boolean) {
    const doc = editor.state.doc;
    const stillThere =
      target.to <= doc.content.size &&
      (!replace ||
        doc.textBetween(target.from, target.to, "\n\n").trim() ===
          target.selection?.trim());
    // A colleague may have changed the passage meanwhile: then the text goes in at the cursor.
    if (!stillThere) editor.chain().focus().insertContent(content).run();
    else {
      editor
        .chain()
        .focus()
        .insertContentAt(
          replace ? { from: target.from, to: target.to } : target.to,
          content,
        )
        .run();
    }
    onClose();
  }

  async function copy() {
    await navigator.clipboard.writeText(paragraphs.join("\n\n"));
    setNotice(t("Copié dans le presse-papiers."));
  }

  async function downloadWord() {
    const { letterToDocx } = await import("./to-docx");
    const lh = api.letterhead;
    const date = new Intl.DateTimeFormat("fr-MA", {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date());
    const blob = await letterToDocx({
      rtl: lh.rtl,
      langTag: lh.langTag,
      letterhead: { name: lh.name, signer: lh.signer, lines: lh.lines },
      place: lh.city ? `Fait à ${lh.city}, le ${date}` : `Le ${date}`,
      subject: SUBJECTS[target.action] ?? ASSIST_LABELS[target.action],
      paragraphs,
      signer: lh.signer,
      signerTitle: lh.signerTitle,
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${ASSIST_LABELS[target.action].replace(/[\\/:*?"<>|()]+/g, "").trim()} ${new Date().toISOString().slice(0, 10)}.docx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const done = state === "done" && paragraphs.length > 0;
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/20 print:hidden"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside
        role="dialog"
        aria-label={t(ASSIST_LABELS[target.action])}
        className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-sand-200 px-6 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-brand-600">
              {t("Assistant")}
            </p>
            <h2 className="font-display text-xl font-medium text-ink">
              {t(ASSIST_LABELS[target.action])}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Fermer")}
            className="grid size-8 place-items-center rounded-lg text-ink/50 hover:bg-sand-100 hover:text-ink"
          >
            ✕
          </button>
        </header>

        {onSelection && target.selection && (
          <details className="border-b border-sand-100 px-6 py-3 text-[13px] text-ink/60">
            <summary className="cursor-pointer">
              {t("Passage sélectionné")}
            </summary>
            <p className="mt-2 whitespace-pre-wrap">{target.selection}</p>
          </details>
        )}

        <div ref={textRef} className="flex-1 overflow-y-auto px-6 py-5">
          {state === "error" ? (
            <div className="rounded-xl bg-clay-500/10 px-4 py-3 text-sm text-clay-500">
              {error}
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setState("writing");
                  setAttempt((n) => n + 1);
                }}
                className="ms-2 font-medium underline"
              >
                {t("Réessayer")}
              </button>
            </div>
          ) : letter && state === "done" ? (
            <textarea
              aria-label={t("Texte du courrier")}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="field-sizing-content min-h-96 w-full resize-none rounded-xl border border-sand-200 px-4 py-3 text-[15px] leading-relaxed text-ink focus:border-brand-500 focus:outline-none"
            />
          ) : (
            <div
              className="space-y-3 text-[15px] leading-relaxed text-ink"
              dir="auto"
            >
              {target.action === "recommendations" ? (
                <ul className="list-disc space-y-1.5 ps-5">
                  {paragraphs.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              ) : (
                paragraphs.map((p, i) => <p key={i}>{p}</p>)
              )}
              {state === "writing" && (
                <span
                  className="inline-block h-4 w-1.5 animate-pulse bg-brand-500 align-middle"
                  aria-label={t("Rédaction en cours")}
                />
              )}
            </div>
          )}
          {source === "plain" && (
            <p className="mt-4 rounded-xl bg-sand-100 px-4 py-3 text-[13px] text-ink/65">
              {target.action === "progress"
                ? t(
                    "Comparaison écrite sans IA, à partir des scores : reformulez-la si besoin.",
                  )
                : t(
                    "L’IA n’est pas configurée sur ce serveur : voici un canevas à compléter, sans IA.",
                  )}
            </p>
          )}
        </div>

        <footer className="flex flex-wrap items-center gap-2 border-t border-sand-200 px-6 py-4">
          {notice && (
            <p className="me-auto text-[13px] text-ink/60">{notice}</p>
          )}
          {state === "writing" && (
            <p className="me-auto text-[13px] text-ink/55">
              {t(
                "Rédaction… Rien n’est ajouté au compte rendu sans votre accord.",
              )}
            </p>
          )}
          {!letter && onSelection && (
            <button
              type="button"
              disabled={!done}
              onClick={() => insert(true)}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-40"
            >
              {t("Remplacer la sélection")}
            </button>
          )}
          {!letter && (
            <button
              type="button"
              disabled={!done}
              onClick={() => insert(false)}
              className={`rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-40 ${onSelection ? "border border-sand-200 text-ink hover:bg-sand-50" : "bg-brand-700 text-white hover:bg-brand-800"}`}
            >
              {onSelection
                ? t("Insérer après")
                : t("Insérer dans le compte rendu")}
            </button>
          )}
          {letter && (
            <button
              type="button"
              disabled={!done}
              onClick={downloadWord}
              className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white hover:bg-brand-800 disabled:opacity-40"
            >
              {t("Télécharger en Word")}
            </button>
          )}
          <button
            type="button"
            disabled={!done}
            onClick={copy}
            className="rounded-lg border border-sand-200 px-4 py-2 text-sm font-medium text-ink hover:bg-sand-50 disabled:opacity-40"
          >
            {t("Copier")}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-2 text-sm text-ink/60 hover:text-ink"
          >
            {state === "writing" ? t("Annuler") : t("Fermer")}
          </button>
        </footer>
      </aside>
    </div>
  );
}
