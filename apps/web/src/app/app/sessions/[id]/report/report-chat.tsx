"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Spinner } from "@/components/ui";
import type { ReportMessage } from "@/lib/api";
import { colorFor } from "@/lib/collab";
import { formatDateTime } from "@/lib/labels";

import { t, locale } from "@/lib/i18n";
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(locale(), {
    hour: "2-digit",
    minute: "2-digit",
  });
const sameDay = (a: string, b: string) =>
  new Date(a).toDateString() === new Date(b).toDateString();

export function ReportChat({
  messages,
  meId,
  onSend,
  onClose,
}: {
  messages: ReportMessage[] | null;
  meId: string;
  onSend: (body: string) => Promise<void>;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages?.length]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      await onSend(body);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Message non envoyé."));
    } finally {
      setSending(false);
    }
  }

  return (
    <aside
      className="flex h-full flex-col overflow-hidden rounded-2xl border border-sand-200 bg-white print:hidden"
      aria-label={t("Discussion")}
    >
      <div className="flex items-center justify-between border-b border-sand-100 px-4 py-3">
        <div>
          <p className="font-medium text-ink">{t("Discussion")}</p>
          <p className="text-xs text-ink/50">
            {t("Visible par les collègues ayant accès au compte rendu")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="grid size-8 place-items-center rounded-lg text-ink/50 hover:bg-sand-100 hover:text-ink"
          aria-label={t("Fermer la discussion")}
        >
          ✕
        </button>
      </div>

      <div
        ref={list}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-4"
        aria-live="polite"
      >
        {messages === null ? (
          <div className="flex justify-center py-8 text-brand-600">
            <Spinner className="size-5" />
          </div>
        ) : messages.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink/45">
            {t(
              "Aucun message. Posez une question ou laissez une remarque à vos collègues.",
            )}
          </p>
        ) : (
          messages.map((m, i) => {
            const mine = m.author.id === meId;
            const prev = messages[i - 1];
            const grouped =
              prev &&
              prev.author.id === m.author.id &&
              new Date(m.createdAt).getTime() -
                new Date(prev.createdAt).getTime() <
                5 * 60_000;
            return (
              <div key={m.id}>
                {(!prev || !sameDay(prev.createdAt, m.createdAt)) && (
                  <p className="mb-3 text-center text-[11px] uppercase tracking-wider text-ink/35">
                    {formatDateTime(m.createdAt).split(" à ")[0]}
                  </p>
                )}
                <div
                  className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                >
                  {!grouped && (
                    <p className="mb-1 text-xs text-ink/50">
                      {!mine && (
                        <span
                          className="font-medium"
                          style={{ color: colorFor(m.author.id) }}
                        >
                          {m.author.firstName} {m.author.lastName} ·{" "}
                        </span>
                      )}
                      {time(m.createdAt)}
                    </p>
                  )}
                  <p
                    dir="auto"
                    className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${
                      mine
                        ? "rounded-ee-md bg-brand-700 text-white"
                        : "rounded-es-md bg-sand-100 text-ink"
                    }`}
                  >
                    {m.body}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <form onSubmit={send} className="border-t border-sand-100 p-3">
        {error && <p className="mb-2 text-xs text-clay-500">{error}</p>}
        <div className="flex items-end gap-2">
          <textarea
            dir="auto"
            rows={1}
            value={draft}
            maxLength={2000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={t("Écrire un message…")}
            aria-label={t("Message")}
            className="field-sizing-content max-h-32 min-h-10 flex-1 resize-none rounded-xl border border-sand-200 px-3 py-2 text-sm text-ink placeholder:text-ink/40 focus:border-brand-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draft.trim() || sending}
            className="h-10 rounded-xl bg-brand-700 px-4 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-40"
          >
            {sending ? <Spinner className="size-4" /> : t("Envoyer")}
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-ink/40">
          {t("Entrée pour envoyer · Maj+Entrée pour aller à la ligne")}
        </p>
      </form>
    </aside>
  );
}
