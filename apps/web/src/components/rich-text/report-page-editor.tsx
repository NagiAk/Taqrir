"use client";

import type { HocuspocusProvider } from "@hocuspocus/provider";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Placeholder } from "@tiptap/extensions";
import type { Node as PmNode } from "@tiptap/pm/model";
import { EditorContent, ReactNodeViewRenderer, useEditor } from "@tiptap/react";
import { useEffect, useState } from "react";
import { stepSummary } from "@/lib/answers";
import { lt } from "@/lib/api";
import type { Peer } from "@/lib/collab";
import type { AssistAction, AssistApi } from "./assist";
import { AssistPanel, type AssistTarget } from "./assist-panel";
import { richTextExtensions, TemplateBlock } from "./extensions";
import {
  ReportBlocksContext,
  TemplateBlockView,
  type ReportBlocksContextValue,
} from "./template-block-view";
import { RichTextToolbar } from "./toolbar";

import { t } from "@/lib/i18n";
function caret(user: Record<string, unknown>) {
  const el = document.createElement("span");
  el.className = "collab-caret";
  el.style.borderColor = String(user.color ?? "#0f766e");
  const label = document.createElement("span");
  label.className = "collab-caret-label";
  label.style.backgroundColor = String(user.color ?? "#0f766e");
  label.textContent = String(user.name ?? "");
  el.append(label);
  return el;
}

export function sectionTexts(doc: PmNode): Record<string, string> {
  const out: Record<string, string[]> = {};
  let key: string | null = null;
  doc.forEach((n) => {
    if (n.type.name === "sectionHeading") {
      key = String(n.attrs.key);
      out[key] ??= [];
    } else if (key) {
      out[key]!.push(
        n.type.name === "templateBlock"
          ? ((n.attrs.lines as string[]) ?? []).join("\n")
          : n.textContent,
      );
    }
  });
  return Object.fromEntries(
    Object.entries(out).map(([k, v]) => [k, v.join("\n").trim()]),
  );
}

const TemplateBlockEditor = TemplateBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(TemplateBlockView);
  },
});

export function ReportPageEditor({
  provider,
  user,
  rtl,
  blocks,
  issues,
  onText,
  assist,
}: {
  assist?: AssistApi;
  provider: HocuspocusProvider;
  user: Peer;
  rtl: boolean;
  blocks: ReportBlocksContextValue;
  issues: Record<string, string>;
  onText: (texts: Record<string, string>) => void;
}) {
  const editor = useEditor(
    {
      immediatelyRender: false,
      editable: blocks.editable,
      extensions: [
        ...richTextExtensions({ collaborative: true }).map((e) =>
          e.name === "templateBlock" ? TemplateBlockEditor : e,
        ),
        Placeholder.configure({
          placeholder: t("Rédigez ici…"),
          showOnlyCurrent: true,
        }),
        Collaboration.configure({ document: provider.document, field: "body" }),
        CollaborationCaret.configure({ provider, user, render: caret }),
      ],
      editorProps: {
        attributes: {
          "aria-label": t("Compte rendu"),
          dir: rtl ? "rtl" : "ltr",
          class: "rich-text report-page focus:outline-none",
        },
      },
      onCreate: ({ editor: e }) => onText(sectionTexts(e.state.doc)),
      onUpdate: ({ editor: e }) => onText(sectionTexts(e.state.doc)),
    },
    [provider],
  );

  useEffect(() => {
    if (editor && editor.isEditable !== blocks.editable)
      editor.setEditable(blocks.editable);
  }, [editor, blocks.editable]);

  useEffect(() => {
    if (!editor) return;
    editor.view.dom
      .querySelectorAll<HTMLElement>("[data-section-key]")
      .forEach((el) => {
        el.classList.toggle(
          "section-invalid",
          !!issues[el.dataset.sectionKey ?? ""],
        );
        el.title = issues[el.dataset.sectionKey ?? ""] ?? "";
      });
  }, [editor, issues]);

  const [assistTarget, setAssistTarget] = useState<AssistTarget | null>(null);
  function startAssist(action: AssistAction) {
    if (!editor) return;
    const { from, to, empty } = editor.state.selection;
    const selection = empty
      ? undefined
      : editor.state.doc.textBetween(from, to, "\n\n").trim();
    setAssistTarget({ action, from, to, selection });
  }

  function insertStep(key: string | "all") {
    if (!editor) return;
    const steps =
      key === "all"
        ? blocks.definition.sections
        : blocks.definition.sections.filter((s) => s.key === key);
    editor
      .chain()
      .focus()
      .insertContent(
        steps.map((s) => ({
          type: "templateBlock",
          attrs: {
            stepKey: s.key,
            title: lt(s.title, "fr"),
            lines: blocks.answers
              ? stepSummary(
                  blocks.definition,
                  s.key,
                  blocks.answers,
                  blocks.ageMonths,
                )
              : [],
          },
        })),
      )
      .run();
  }

  return (
    <ReportBlocksContext.Provider value={blocks}>
      <div className="rounded-2xl border border-sand-200 bg-sand-100/70 print:border-0 print:bg-transparent">
        {blocks.editable && (
          <div className="sticky top-0 z-20 overflow-visible rounded-t-2xl">
            <RichTextToolbar
              editor={editor}
              steps={blocks.definition.sections.map((s) => ({
                key: s.key,
                title: lt(s.title, blocks.lang),
              }))}
              onInsertStep={insertStep}
              onPrint={() => window.print()}
              assist={
                assist
                  ? { unavailable: assist.unavailable, onPick: startAssist }
                  : undefined
              }
            />
          </div>
        )}
        <div className="px-3 py-6 sm:px-8 sm:py-10 print:p-0">
          <div className="mx-auto min-h-[1000px] max-w-[816px] bg-white px-8 py-10 shadow-[0_1px_3px_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.06)] sm:px-16 sm:py-14 print:min-h-0 print:p-0 print:shadow-none">
            <EditorContent editor={editor} />
          </div>
        </div>
      </div>
      {editor && assist && assistTarget && (
        <AssistPanel
          editor={editor}
          api={assist}
          target={assistTarget}
          onClose={() => setAssistTarget(null)}
        />
      )}
    </ReportBlocksContext.Provider>
  );
}
