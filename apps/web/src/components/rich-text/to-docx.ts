import {
  AlignmentType,
  BorderStyle,
  Document,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type IRunOptions,
} from "docx";
import type { RichDoc } from "@/lib/api";
import { FONT_FAMILIES, FONT_SIZES } from "./extensions";

/**
 * The report as a Word document, built in the browser from the same rich text that is printed:
 * nothing leaves the practitioner's machine. Same layout as the printed page, plain enough to
 * keep editing in Word.
 */

export type DocxReport = {
  rtl: boolean;
  langTag: string;
  title: string;
  subtitle: string;
  draftLabel: string | null;
  letterhead: { name: string; signer: string | null; lines: string[] };
  facts: [string, string][];
  sections: { title: string; doc: RichDoc }[];
  closing: {
    place: string;
    signer: string | null;
    signerTitle: string | null;
    signatureLabel: string;
  };
  confidential: string;
};

const BRAND = "115A54";
const MUTED = "6B7572";
const BODY_SIZE = 21; // half-points: 10.5 pt, as printed
const FAMILIES = new Set(FONT_FAMILIES.map((f) => f.value).filter(Boolean));
const SIZES = new Set(FONT_SIZES);
const ALIGN: Record<
  string,
  (typeof AlignmentType)[keyof typeof AlignmentType]
> = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
};
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

function hex(color: unknown): string | undefined {
  const m = HEX.exec(String(color ?? ""));
  if (!m) return undefined;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return h.toUpperCase();
}

type Ctx = { rtl: boolean; orderedLists: number; quote: number };

function runOptions(
  node: RichDoc,
  ctx: Ctx,
  base: Partial<IRunOptions> = {},
): IRunOptions {
  const opts: Record<string, unknown> = {
    ...base,
    rightToLeft: ctx.rtl || undefined,
  };
  for (const mark of node.marks ?? []) {
    const a = mark.attrs ?? {};
    switch (mark.type) {
      case "bold":
        opts.bold = true;
        break;
      case "italic":
        opts.italics = true;
        break;
      case "underline":
        opts.underline = {};
        break;
      case "strike":
        opts.strike = true;
        break;
      case "textStyle": {
        const color = hex(a.color);
        if (color) opts.color = color;
        if (FAMILIES.has(String(a.fontFamily ?? "")))
          opts.font = String(a.fontFamily)
            .split(",")[0]
            .replace(/["']/g, "")
            .trim();
        if (SIZES.has(String(a.fontSize ?? "")))
          opts.size = Math.round(parseFloat(String(a.fontSize)) * 1.5);
        break;
      }
      case "highlight":
        opts.shading = {
          type: ShadingType.CLEAR,
          color: "auto",
          fill: hex(a.color) ?? "FFF3A3",
        };
        break;
    }
  }
  return opts as IRunOptions;
}

function runs(node: RichDoc, ctx: Ctx, base?: Partial<IRunOptions>): TextRun[] {
  return (node.content ?? []).flatMap((child) => {
    if (child.type === "text")
      return [
        new TextRun({
          ...runOptions(child, ctx, base),
          text: child.text ?? "",
        }),
      ];
    if (child.type === "hardBreak") return [new TextRun({ break: 1 })];
    return [];
  });
}

const HEADING_SIZE: Record<number, number> = { 1: 32, 2: 27, 3: 23 };

function blocks(
  nodes: RichDoc[] | undefined,
  ctx: Ctx,
  list?: { ordered: number | null; level: number },
): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const node of nodes ?? []) {
    const alignment =
      ALIGN[String(node.attrs?.textAlign ?? "")] ??
      (list ? undefined : AlignmentType.JUSTIFIED);
    switch (node.type) {
      case "paragraph":
        out.push(
          new Paragraph({
            children: runs(node, ctx),
            alignment,
            bidirectional: ctx.rtl || undefined,
            spacing: { after: list ? 40 : 120 },
            ...(ctx.quote
              ? {
                  indent: { start: 360 * ctx.quote },
                  border: {
                    left: {
                      style: BorderStyle.SINGLE,
                      size: 12,
                      color: "A9D8D3",
                      space: 8,
                    },
                  },
                }
              : {}),
            ...(list
              ? list.ordered !== null
                ? {
                    numbering: {
                      reference: "ordered",
                      level: list.level,
                      instance: list.ordered,
                    },
                  }
                : { bullet: { level: list.level } }
              : {}),
          }),
        );
        break;
      case "heading": {
        const level = [1, 2, 3].includes(Number(node.attrs?.level))
          ? Number(node.attrs?.level)
          : 2;
        out.push(
          new Paragraph({
            children: runs(node, ctx, {
              bold: true,
              size: HEADING_SIZE[level],
              color: BRAND,
            }),
            alignment: ALIGN[String(node.attrs?.textAlign ?? "")],
            bidirectional: ctx.rtl || undefined,
            keepNext: true,
            spacing: { before: 200, after: 100 },
          }),
        );
        break;
      }
      case "bulletList":
      case "orderedList": {
        const ordered = node.type === "orderedList" ? ++ctx.orderedLists : null;
        const level = list ? list.level + 1 : 0;
        for (const item of node.content ?? []) {
          out.push(
            ...blocks(item.content, ctx, {
              ordered,
              level: Math.min(level, 8),
            }),
          );
        }
        break;
      }
      case "blockquote":
        ctx.quote++;
        out.push(...blocks(node.content, ctx, list));
        ctx.quote--;
        break;
      case "horizontalRule":
        out.push(
          new Paragraph({
            border: {
              bottom: {
                style: BorderStyle.SINGLE,
                size: 6,
                color: "CCCCCC",
                space: 1,
              },
            },
            spacing: { after: 120 },
          }),
        );
        break;
      case "table":
        out.push(table(node, ctx));
        out.push(new Paragraph({ spacing: { after: 60 } }));
        break;
      case "templateBlock": {
        const lines = Array.isArray(node.attrs?.lines)
          ? (node.attrs.lines as unknown[]).map(String)
          : [];
        for (const line of lines) {
          out.push(
            new Paragraph({
              children: [
                new TextRun({ text: line, rightToLeft: ctx.rtl || undefined }),
              ],
              bullet: { level: 0 },
              bidirectional: ctx.rtl || undefined,
            }),
          );
        }
        break;
      }
      default:
        if (node.content) out.push(...blocks(node.content, ctx, list));
    }
  }
  return out;
}

function table(node: RichDoc, ctx: Ctx): Table {
  const border = { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF" };
  const rows = (node.content ?? []).map(
    (row) =>
      new TableRow({
        children: (row.content ?? []).map((cell) => {
          const header = cell.type === "tableHeader";
          const content = blocks(cell.content, ctx);
          return new TableCell({
            children: content.length ? content : [new Paragraph({})],
            columnSpan:
              Number(cell.attrs?.colspan) > 1
                ? Number(cell.attrs?.colspan)
                : undefined,
            rowSpan:
              Number(cell.attrs?.rowspan) > 1
                ? Number(cell.attrs?.rowspan)
                : undefined,
            shading: header
              ? { type: ShadingType.CLEAR, color: "auto", fill: "F5EFE4" }
              : undefined,
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
          });
        }),
      }),
  );
  return new Table({
    rows,
    width: { size: 100, type: WidthType.PERCENTAGE },
    visuallyRightToLeft: ctx.rtl || undefined,
    borders: {
      top: border,
      bottom: border,
      left: border,
      right: border,
      insideHorizontal: border,
      insideVertical: border,
    },
  });
}

export async function reportToDocx(r: DocxReport): Promise<Blob> {
  const ctx: Ctx = { rtl: r.rtl, orderedLists: 0, quote: 0 };
  const text = (t: string, o: Partial<IRunOptions> = {}) =>
    new TextRun({ text: t, rightToLeft: r.rtl || undefined, ...o });
  const para = (children: TextRun[], o: Record<string, unknown> = {}) =>
    new Paragraph({ children, bidirectional: r.rtl || undefined, ...o });
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };

  const body: (Paragraph | Table)[] = [];
  if (r.draftLabel) {
    body.push(
      para(
        [
          text(r.draftLabel.toUpperCase(), {
            bold: true,
            color: "C0603C",
            size: 18,
          }),
        ],
        { alignment: AlignmentType.CENTER, spacing: { after: 120 } },
      ),
    );
  }
  body.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: r.rtl || undefined,
      borders: {
        top: none,
        left: none,
        right: none,
        insideHorizontal: none,
        insideVertical: none,
        bottom: { style: BorderStyle.SINGLE, size: 12, color: BRAND },
      },
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 60, type: WidthType.PERCENTAGE },
              margins: { bottom: 120 },
              children: [
                para([
                  text(r.letterhead.name, {
                    bold: true,
                    size: 34,
                    color: "0D4440",
                  }),
                ]),
                ...(r.letterhead.signer
                  ? [
                      para([
                        text(r.letterhead.signer, { size: 20, color: MUTED }),
                      ]),
                    ]
                  : []),
              ],
            }),
            new TableCell({
              width: { size: 40, type: WidthType.PERCENTAGE },
              margins: { bottom: 120 },
              children: r.letterhead.lines.length
                ? r.letterhead.lines.map((l) =>
                    para([text(l, { size: 18, color: MUTED })], {
                      alignment: AlignmentType.END,
                    }),
                  )
                : [new Paragraph({})],
            }),
          ],
        }),
      ],
    }),
  );

  body.push(
    para([text(r.title, { bold: true, size: 38 })], {
      spacing: { before: 360, after: 60 },
    }),
  );
  body.push(
    para([text(r.subtitle, { size: 20, color: MUTED })], {
      spacing: { after: 240 },
    }),
  );

  body.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      visuallyRightToLeft: r.rtl || undefined,
      borders: {
        top: none,
        bottom: none,
        left: none,
        right: none,
        insideHorizontal: none,
        insideVertical: none,
      },
      rows: r.facts.map(
        ([label, value]) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 28, type: WidthType.PERCENTAGE },
                shading: {
                  type: ShadingType.CLEAR,
                  color: "auto",
                  fill: "FBF8F3",
                },
                margins: { top: 40, bottom: 40, left: 160, right: 160 },
                children: [para([text(label, { size: 20, color: MUTED })])],
              }),
              new TableCell({
                width: { size: 72, type: WidthType.PERCENTAGE },
                shading: {
                  type: ShadingType.CLEAR,
                  color: "auto",
                  fill: "FBF8F3",
                },
                margins: { top: 40, bottom: 40, left: 160, right: 160 },
                children: [para([text(value, { size: 20 })])],
              }),
            ],
          }),
      ),
    }),
  );

  for (const section of r.sections) {
    body.push(
      para([text(section.title, { bold: true, size: 25, color: BRAND })], {
        keepNext: true,
        spacing: { before: 360, after: 80 },
      }),
    );
    body.push(...blocks(section.doc.content, ctx));
  }

  const end = AlignmentType.END;
  body.push(
    para([text(r.closing.place, { size: 20 })], {
      alignment: end,
      spacing: { before: 600 },
      keepNext: true,
    }),
  );
  if (r.closing.signer) {
    body.push(
      para([text(r.closing.signer, { bold: true, size: 20 })], {
        alignment: end,
        spacing: { before: 160 },
        keepNext: true,
      }),
    );
    if (r.closing.signerTitle)
      body.push(
        para([text(r.closing.signerTitle, { size: 20, color: MUTED })], {
          alignment: end,
          keepNext: true,
        }),
      );
  }
  body.push(
    para([text(r.closing.signatureLabel, { size: 17, color: "9AA3A1" })], {
      alignment: end,
      spacing: { before: 1000 },
    }),
  );
  body.push(
    para([text(r.confidential, { size: 16, color: "9AA3A1" })], {
      alignment: AlignmentType.CENTER,
      spacing: { before: 600 },
      border: {
        top: { style: BorderStyle.SINGLE, size: 4, color: "E9DFCC", space: 6 },
      },
    }),
  );

  const doc = new Document({
    title: r.title,
    styles: {
      default: {
        document: {
          run: {
            font: r.rtl ? "Arial" : "Calibri",
            size: BODY_SIZE,
            language: r.rtl
              ? { value: r.langTag, bidirectional: r.langTag }
              : { value: r.langTag },
          },
          paragraph: { spacing: { line: 276 } },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: "ordered",
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: {
              paragraph: { indent: { left: 360 * (level + 1), hanging: 260 } },
            },
          })),
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1020, right: 907, bottom: 1134, left: 907 },
          },
        },
        children: body,
      },
    ],
  });
  return Packer.toBlob(doc);
}

export type DocxLetter = {
  rtl: boolean;
  langTag: string;
  letterhead: { name: string; signer: string | null; lines: string[] };
  place: string;
  subject: string;
  paragraphs: string[];
  signer: string | null;
  signerTitle: string | null;
};

export async function letterToDocx(l: DocxLetter): Promise<Blob> {
  const text = (t: string, o: Partial<IRunOptions> = {}) =>
    new TextRun({ text: t, rightToLeft: l.rtl || undefined, ...o });
  const para = (children: TextRun[], o: Record<string, unknown> = {}) =>
    new Paragraph({ children, bidirectional: l.rtl || undefined, ...o });
  const end = AlignmentType.END;
  const body: Paragraph[] = [
    para([text(l.letterhead.name, { bold: true, size: 30, color: "0D4440" })]),
    ...(l.letterhead.signer
      ? [para([text(l.letterhead.signer, { size: 20, color: MUTED })])]
      : []),
    ...l.letterhead.lines.map((line) =>
      para([text(line, { size: 18, color: MUTED })]),
    ),
    para([], {
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 12, color: BRAND, space: 4 },
      },
      spacing: { after: 360 },
    }),
    para([text(l.place, { size: 21 })], {
      alignment: end,
      spacing: { after: 360 },
    }),
    para([text(l.subject, { bold: true, size: 21 })], {
      spacing: { after: 240 },
    }),
    ...l.paragraphs.map((p) =>
      para([text(p)], {
        alignment: AlignmentType.JUSTIFIED,
        spacing: { after: 160 },
      }),
    ),
  ];
  if (l.signer) {
    body.push(
      para([text(l.signer, { bold: true })], {
        alignment: end,
        spacing: { before: 480 },
      }),
    );
    if (l.signerTitle)
      body.push(
        para([text(l.signerTitle, { color: MUTED })], { alignment: end }),
      );
  }
  const doc = new Document({
    title: l.subject,
    styles: {
      default: {
        document: {
          run: {
            font: l.rtl ? "Arial" : "Calibri",
            size: BODY_SIZE,
            language: l.rtl
              ? { value: l.langTag, bidirectional: l.langTag }
              : { value: l.langTag },
          },
          paragraph: { spacing: { line: 276 } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1020, right: 1134, bottom: 1134, left: 1134 },
          },
        },
        children: body,
      },
    ],
  });
  return Packer.toBlob(doc);
}
