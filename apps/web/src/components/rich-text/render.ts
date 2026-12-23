import { generateHTML } from "@tiptap/core";
import type { RichDoc } from "@/lib/api";
import { FONT_FAMILIES, FONT_SIZES, richTextExtensions } from "./extensions";

const ALIGN = new Set(["left", "center", "right", "justify"]);
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i;
const FAMILIES = new Set(FONT_FAMILIES.map((f) => f.value).filter(Boolean));
const SIZES = new Set(FONT_SIZES);

/** Keeps only values the editor itself can produce, whatever is stored (they end up in style=""). */
function cleanMark(m: { type: string; attrs?: Record<string, unknown> }) {
  if (m.type === "textStyle") {
    const a = m.attrs ?? {};
    return {
      type: m.type,
      attrs: {
        color: COLOR.test(String(a.color ?? "")) ? a.color : null,
        fontFamily: FAMILIES.has(String(a.fontFamily ?? ""))
          ? a.fontFamily
          : null,
        fontSize: SIZES.has(String(a.fontSize ?? "")) ? a.fontSize : null,
      },
    };
  }
  if (m.type === "highlight")
    return {
      type: m.type,
      attrs: {
        color: COLOR.test(String(m.attrs?.color ?? "")) ? m.attrs!.color : null,
      },
    };
  return { type: m.type };
}

function clean(node: RichDoc): RichDoc {
  const attrs = node.attrs ? { ...node.attrs } : undefined;
  if (attrs && "textAlign" in attrs && !ALIGN.has(String(attrs.textAlign)))
    attrs.textAlign = null;
  if (attrs && "level" in attrs && ![1, 2, 3].includes(Number(attrs.level)))
    attrs.level = 2;
  return {
    ...node,
    ...(attrs ? { attrs } : {}),
    ...(node.content ? { content: node.content.map(clean) } : {}),
    ...(node.marks ? { marks: node.marks.map(cleanMark) } : {}),
  };
}

/** The words alone, one paragraph per line, escaped. */
function plainHtml(node: RichDoc): string {
  const children = node.content ?? [];
  if (!children.some((c) => c.text)) {
    const lines = Array.isArray(node.attrs?.lines) ? node.attrs.lines : [];
    return (
      lines.map((l) => paragraph(String(l))).join("") +
      children.map(plainHtml).join("")
    );
  }
  return paragraph(children.map((c) => c.text ?? " ").join(""));
}

const paragraph = (text: string) =>
  `<p>${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</p>`;

/** Rich text → HTML for display (built by the editor's own schema, so text is escaped). */
export function richTextToHtml(doc: RichDoc): string {
  try {
    return generateHTML(
      clean(doc) as Parameters<typeof generateHTML>[0],
      richTextExtensions(),
    );
  } catch {
    // Formatting the schema doesn't know must not make a section vanish from the report.
    return plainHtml(doc);
  }
}
