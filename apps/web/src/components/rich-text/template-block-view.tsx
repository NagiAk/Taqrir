"use client";

import { NodeViewWrapper, type ReactNodeViewProps } from "@tiptap/react";
import { createContext, useContext, useEffect, useState } from "react";
import {
  Field,
  type AnswerValue,
  type Answers,
} from "@/components/template-form";
import { stepSummary } from "@/lib/answers";
import { lt, type Lang, type TemplateDefinition } from "@/lib/api";

import { t } from "@/lib/i18n";
export type ReportBlocksContextValue = {
  definition: TemplateDefinition;
  answers: Answers | null;
  ageMonths: number | null;
  lang: Lang;
  editable: boolean;
  answersLocked: string | null;
  setAnswer: (key: string, value: AnswerValue) => void;
  errors: Record<string, string>;
  writeStepText: (stepKey: string) => Promise<string[] | null>;
};

export const ReportBlocksContext =
  createContext<ReportBlocksContextValue | null>(null);

export function TemplateBlockView({
  node,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
}: ReactNodeViewProps) {
  const ctx = useContext(ReportBlocksContext);
  const stepKey = String(node.attrs.stepKey ?? "");
  const collapsed = !!node.attrs.collapsed;
  const step = ctx?.definition.sections.find((s) => s.key === stepKey) ?? null;
  const lines = (
    Array.isArray(node.attrs.lines) ? node.attrs.lines : []
  ) as string[];
  const linesKey = JSON.stringify(lines);

  // Keep the printed summary in step with the answers (every editor computes the same value).
  const fresh =
    ctx?.answers && step
      ? stepSummary(ctx.definition, stepKey, ctx.answers, ctx.ageMonths)
      : null;
  const freshKey = fresh ? JSON.stringify(fresh) : null;
  useEffect(() => {
    if (!freshKey || !ctx?.editable || freshKey === linesKey) return;
    updateAttributes({ lines: JSON.parse(freshKey) });
  }, [freshKey, ctx?.editable, linesKey, updateAttributes]);

  const [writing, setWriting] = useState(false);

  async function toText() {
    if (!ctx || writing) return;
    setWriting(true);
    const paragraphs = lines.length ? await ctx.writeStepText(stepKey) : [];
    setWriting(false);
    if (paragraphs === null) return;
    // The block may have moved (or gone) while the text was being written.
    const pos = typeof getPos === "function" ? getPos() : null;
    if (
      pos == null ||
      editor.state.doc.nodeAt(pos)?.type.name !== "templateBlock"
    )
      return;
    const content = paragraphs.length
      ? paragraphs.map((text) => ({
          type: "paragraph",
          content: [{ type: "text", text }],
        }))
      : [{ type: "paragraph" }];
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: pos, to: pos + editor.state.doc.nodeAt(pos)!.nodeSize },
        content,
      )
      .run();
  }

  const editable = !!ctx?.editable;
  return (
    <NodeViewWrapper className="template-block my-4" data-drag-handle="">
      {/* The questions are in French, so the block reads left to right even in an Arabic report. */}
      <div
        dir="ltr"
        className="overflow-hidden rounded-xl border border-brand-200 bg-brand-50/40 text-start"
        contentEditable={false}
      >
        <div className="flex items-center gap-2 border-b border-brand-100 bg-brand-50 px-3 py-2">
          <svg
            viewBox="0 0 24 24"
            className="size-4 text-brand-600"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden
          >
            <path d="M9 4h6v3H9zM6 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-1M8 12l2 2 4-4" />
          </svg>
          <p className="flex-1 truncate text-[13px] font-medium text-brand-800">
            {t("Questionnaire ·")}{" "}
            {step
              ? lt(step.title, ctx!.lang)
              : String(node.attrs.title || stepKey)}
            {step && (
              <span className="ms-2 font-normal text-brand-700/70">
                {lines.length}/{step.fields.length} {t("répondu")}
                {lines.length > 1 ? "es" : "e"}
              </span>
            )}
          </p>
          {editable && (
            <>
              <BlockBtn
                onClick={() => updateAttributes({ collapsed: !collapsed })}
              >
                {collapsed
                  ? t("Afficher les questions")
                  : t("Masquer les questions")}
              </BlockBtn>
              <BlockBtn
                onClick={() => void toText()}
                disabled={writing}
                title={t(
                  "Rédige les réponses en texte suivi et remplace le bloc par ce texte, modifiable librement (les réponses restent dans la séance)",
                )}
              >
                {writing ? t("Rédaction…") : t("Convertir en texte")}
              </BlockBtn>
              <BlockBtn
                onClick={() => deleteNode()}
                danger
                title={t(
                  "Retire le bloc du compte rendu (les réponses restent dans la séance)",
                )}
              >
                {t("Retirer")}
              </BlockBtn>
            </>
          )}
        </div>

        {!collapsed && editable && (
          <div className="space-y-5 bg-white px-4 py-4">
            {!step ? (
              <p className="text-sm text-ink/55">
                {t(
                  "Ce questionnaire n’existe plus dans le modèle de la séance.",
                )}
              </p>
            ) : ctx!.answers === null ? (
              <p className="text-sm text-ink/45">
                {t("Chargement des réponses…")}
              </p>
            ) : (
              <>
                {ctx!.answersLocked && (
                  <p className="rounded-lg bg-sand-50 px-3 py-2 text-[13px] text-ink/60">
                    {ctx!.answersLocked}
                  </p>
                )}
                {step.fields.map((f) => (
                  <Field
                    key={f.key}
                    field={f}
                    value={ctx!.answers![f.key] ?? null}
                    onChange={(v) => ctx!.setAnswer(f.key, v)}
                    lang={ctx!.lang}
                    ageMonths={ctx!.ageMonths}
                    disabled={!!ctx!.answersLocked}
                    error={ctx!.errors[f.key]}
                  />
                ))}
              </>
            )}
          </div>
        )}

        <div className="border-t border-brand-100 bg-white px-4 py-3">
          {lines.length ? (
            <ul className="list-disc space-y-0.5 ps-5 text-[15px] leading-relaxed text-ink">
              {lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm italic text-ink/40">
              {t(
                "Le texte du questionnaire apparaîtra ici au fil des réponses.",
              )}
            </p>
          )}
        </div>
      </div>
    </NodeViewWrapper>
  );
}

function BlockBtn({
  onClick,
  danger,
  disabled,
  title,
  children,
}: {
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md px-2 py-1 text-[12px] font-medium transition hover:bg-white disabled:opacity-60 ${danger ? "text-clay-500" : "text-brand-800"}`}
    >
      {children}
    </button>
  );
}
