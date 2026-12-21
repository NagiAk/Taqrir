import { mergeAttributes, Node, type AnyExtension } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyleKit } from "@tiptap/extension-text-style";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";

import { t } from "@/lib/i18n";
export const FONT_FAMILIES = [
  {
    get label() {
      return t("Par défaut");
    },
    value: "",
  },
  {
    get label() {
      return t("Arial");
    },
    value: "Arial, Helvetica, sans-serif",
  },
  {
    get label() {
      return t("Calibri");
    },
    value: "Calibri, Carlito, sans-serif",
  },
  {
    get label() {
      return t("Georgia");
    },
    value: "Georgia, serif",
  },
  {
    get label() {
      return t("Times New Roman");
    },
    value: '"Times New Roman", Times, serif',
  },
  {
    get label() {
      return t("Verdana");
    },
    value: "Verdana, Geneva, sans-serif",
  },
  {
    get label() {
      return t("Courier New");
    },
    value: '"Courier New", Courier, monospace',
  },
];
export const FONT_SIZES = [
  "10px",
  "11px",
  "12px",
  "13px",
  "14px",
  "15px",
  "16px",
  "18px",
  "20px",
  "24px",
  "28px",
  "32px",
];

/**
 * A report section's title in the page. Fixed: it can't be typed into, moved or deleted
 * (the report's structure comes from the template), except by the server or a colleague's edit.
 */
export const SectionHeading = Node.create({
  name: "sectionHeading",
  group: "block",
  atom: true,
  selectable: false,
  draggable: false,
  addAttributes() {
    return {
      key: { default: null, rendered: false },
      title: { default: "", rendered: false },
    };
  },
  parseHTML() {
    return [
      {
        tag: "h2[data-section-key]",
        getAttrs: (el) => ({
          key: el.getAttribute("data-section-key"),
          title: el.textContent,
        }),
      },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "h2",
      mergeAttributes(HTMLAttributes, {
        "data-section-key": node.attrs.key,
        class: "report-section-heading",
        contenteditable: "false",
      }),
      node.attrs.title,
    ];
  },
  addProseMirrorPlugins() {
    const keys = (doc: import("@tiptap/pm/model").Node) => {
      const out: string[] = [];
      doc.forEach((n) => {
        if (n.type.name === "sectionHeading") out.push(String(n.attrs.key));
      });
      return out.join("|");
    };
    return [
      new Plugin({
        key: new PluginKey("keepSectionHeadings"),
        // Local edits may not remove or reorder section titles; synced (remote) changes always apply.
        filterTransaction: (tr, state) =>
          !tr.docChanged ||
          !!tr.getMeta("y-sync$") ||
          keys(tr.doc) === keys(state.doc),
      }),
      new Plugin({
        key: new PluginKey("sectionsHaveALine"),
        // A title followed by another title (or the end) gets an empty paragraph to type on.
        // Only after local steps, so colleagues don't all add one at once.
        appendTransaction: (trs, _old, state) => {
          if (trs.some((tr) => tr.getMeta("y-sync$"))) return null;
          const paragraph = state.schema.nodes.paragraph!;
          const at: number[] = [];
          state.doc.forEach((node, offset, index) => {
            if (node.type.name !== "sectionHeading") return;
            const next =
              index + 1 < state.doc.childCount
                ? state.doc.child(index + 1)
                : null;
            if (!next || next.type.name === "sectionHeading")
              at.push(offset + node.nodeSize);
          });
          if (!at.length) return null;
          const tr = state.tr;
          for (const pos of at.reverse()) tr.insert(pos, paragraph.create());
          return tr;
        },
      }),
    ];
  },
});

/**
 * A template step inserted in the page: its questions are answered in place (they are the
 * session's answers), and `lines` holds the summary of those answers, which is what prints.
 */
export const TemplateBlock = Node.create({
  name: "templateBlock",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      stepKey: { default: null, rendered: false },
      title: { default: "", rendered: false },
      lines: { default: [], rendered: false },
      collapsed: { default: false, rendered: false },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-template-block]" }];
  },
  renderHTML({ node }) {
    const lines = (
      Array.isArray(node.attrs.lines) ? node.attrs.lines : []
    ) as unknown[];
    return [
      "div",
      {
        "data-template-block": String(node.attrs.stepKey ?? ""),
        class: "template-block-print",
      },
      ["ul", {}, ...lines.map((l) => ["li", {}, String(l)] as const)],
    ];
  },
});

export function richTextExtensions({
  collaborative = false,
} = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      code: false,
      codeBlock: false,
      link: false,
      // The shared document has its own per-user undo history.
      ...(collaborative ? { undoRedo: false } : {}),
    }),
    TextStyleKit.configure({ backgroundColor: false, lineHeight: false }),
    TextAlign.configure({
      types: ["heading", "paragraph"],
      alignments: ["left", "center", "right", "justify"],
    }),
    Highlight.configure({ multicolor: true }),
    TableKit.configure({ table: { resizable: false } }),
    SectionHeading,
    TemplateBlock,
  ];
}
