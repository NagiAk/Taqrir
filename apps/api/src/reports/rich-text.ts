import * as Y from 'yjs';

/**
 * A report section's rich text, as the web editor (TipTap / ProseMirror) stores it:
 * `{ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text, marks }] }] }`.
 * The API never renders it; it converts it to and from the shared Yjs document and derives
 * plain text from it (for checks before finalizing and for the AI).
 */
export type RichMark = { type: string; attrs?: Record<string, unknown> };
export type RichNode = {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  text?: string;
  marks?: RichMark[];
};

const BLOCKS = new Set([
  'paragraph',
  'heading',
  'listItem',
  'tableRow',
  'blockquote',
  'codeBlock',
]);

export function textToDoc(text: string): RichNode {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  return {
    type: 'doc',
    content: lines.map((line) =>
      line
        ? { type: 'paragraph', content: [{ type: 'text', text: line }] }
        : { type: 'paragraph' },
    ),
  };
}

export function docToText(node: RichNode): string {
  const out: string[] = [];
  const walk = (n: RichNode, line: string[]): void => {
    if (n.type === 'text') {
      line.push(n.text ?? '');
      return;
    }
    if (n.type === 'templateBlock') {
      const lines = Array.isArray(n.attrs?.lines)
        ? (n.attrs.lines as unknown[]).map(String)
        : [];
      out.push(...lines);
      return;
    }
    if (n.type === 'sectionHeading') return;
    if (n.type === 'hardBreak') {
      line.push('\n');
      return;
    }
    if (n.type === 'tableCell' || n.type === 'tableHeader') {
      const cell: string[] = [];
      for (const c of n.content ?? []) walk(c, cell);
      line.push(cell.join(' ').trim(), '\t');
      return;
    }
    if (
      BLOCKS.has(n.type) &&
      !n.content?.some(
        (c) =>
          BLOCKS.has(c.type) ||
          c.type === 'bulletList' ||
          c.type === 'orderedList',
      )
    ) {
      const own: string[] = [];
      for (const c of n.content ?? []) walk(c, own);
      out.push(own.join('').replace(/\t$/, ''));
      return;
    }
    for (const c of n.content ?? []) walk(c, line);
  };
  walk(node, []);
  return out.join('\n').trim();
}

const escHtml = (s: string) =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  );

const HTML_TAGS: Record<string, string> = {
  paragraph: 'p',
  bulletList: 'ul',
  orderedList: 'ol',
  listItem: 'li',
  blockquote: 'blockquote',
  codeBlock: 'pre',
  table: 'table',
  tableRow: 'tr',
  tableCell: 'td',
  tableHeader: 'th',
};
const MARK_TAGS: Record<string, string> = {
  bold: 'strong',
  italic: 'em',
  underline: 'u',
  strike: 's',
  subscript: 'sub',
  superscript: 'sup',
};

export function docToHtml(node: RichNode): string {
  if (node.type === 'text') {
    let html = escHtml(node.text ?? '');
    for (const m of node.marks ?? []) {
      const tag = MARK_TAGS[m.type];
      if (tag) html = `<${tag}>${html}</${tag}>`;
    }
    return html;
  }
  if (node.type === 'hardBreak') return '<br>';
  if (node.type === 'sectionHeading') return '';
  if (node.type === 'templateBlock') {
    const lines = Array.isArray(node.attrs?.lines)
      ? (node.attrs.lines as unknown[]).map(String)
      : [];
    return lines.map((l) => `<p>${escHtml(l)}</p>`).join('');
  }
  const inner = (node.content ?? []).map(docToHtml).join('');
  if (node.type === 'heading') {
    const level = Math.min(Math.max(Number(node.attrs?.level) || 3, 3), 6);
    return `<h${level}>${inner}</h${level}>`;
  }
  if (node.type === 'table') return `<table><tbody>${inner}</tbody></table>`;
  const tag = HTML_TAGS[node.type];
  if (tag === 'p' && !inner) return '<p>&nbsp;</p>';
  return tag ? `<${tag}>${inner}</${tag}>` : inner;
}

export function docToFragment(doc: RichNode, fragment: Y.XmlFragment) {
  if (fragment.length) fragment.delete(0, fragment.length);
  fragment.insert(0, (doc.content ?? []).map(toY));
}

function toY(node: RichNode): Y.XmlElement | Y.XmlText {
  if (node.type === 'text') {
    const text = new Y.XmlText();
    text.applyDelta([
      { insert: node.text ?? '', attributes: marksToAttributes(node.marks) },
    ]);
    return text;
  }
  const el = new Y.XmlElement(node.type);
  for (const [k, v] of Object.entries(node.attrs ?? {}))
    if (v !== null && v !== undefined) el.setAttribute(k, v as never);
  // Consecutive text nodes share one Y.XmlText, as y-prosemirror does.
  const children: (Y.XmlElement | Y.XmlText)[] = [];
  let run: RichNode[] = [];
  const flush = () => {
    if (!run.length) return;
    const text = new Y.XmlText();
    text.applyDelta(
      run.map((t) => ({
        insert: t.text ?? '',
        attributes: marksToAttributes(t.marks),
      })),
    );
    children.push(text);
    run = [];
  };
  for (const c of node.content ?? []) {
    if (c.type === 'text') run.push(c);
    else {
      flush();
      children.push(toY(c));
    }
  }
  flush();
  if (children.length) el.insert(0, children);
  return el;
}

const marksToAttributes = (marks?: RichMark[]) =>
  marks?.length
    ? Object.fromEntries(marks.map((m) => [m.type, m.attrs ?? {}]))
    : undefined;

export function fragmentToDoc(fragment: Y.XmlFragment): RichNode {
  return { type: 'doc', content: fragment.toArray().flatMap(fromY) };
}

function fromY(item: Y.XmlElement | Y.XmlText | Y.XmlHook): RichNode[] {
  if (item instanceof Y.XmlText) {
    const delta = item.toDelta() as {
      insert: unknown;
      attributes?: Record<string, Record<string, unknown>>;
    }[];
    return delta
      .filter((d) => typeof d.insert === 'string' && d.insert.length > 0)
      .map((d) => {
        const marks = Object.entries(d.attributes ?? {}).map(([type, attrs]) =>
          attrs && typeof attrs === 'object' && Object.keys(attrs).length
            ? { type: type.split('--')[0], attrs }
            : { type: type.split('--')[0] },
        );
        return marks.length
          ? { type: 'text', text: d.insert as string, marks }
          : { type: 'text', text: d.insert as string };
      });
  }
  if (item instanceof Y.XmlElement) {
    const attrs = item.getAttributes();
    const content = item
      .toArray()
      .flatMap((c) => fromY(c as Y.XmlElement | Y.XmlText));
    return [
      {
        type: item.nodeName,
        ...(Object.keys(attrs).length ? { attrs } : {}),
        ...(content.length ? { content } : {}),
      },
    ];
  }
  return [];
}

export const fragmentName = (sectionKey: string) => `section:${sectionKey}`;

// ─── One continuous document ────────────────────────────────────────────────
//
// The report is edited as one page: the shared fragment `body` holds, in order, a
// `sectionHeading` node (attrs key, title) for each report section followed by that
// section's content. Template step blocks (`templateBlock`, attrs stepKey, lines) can sit
// anywhere; their `lines` hold the summary of the answers shown and printed under them.

export const BODY = 'body';
const HEADING = 'sectionHeading';

/** Rich text of each section, read from the body (content before the first heading joins the first section). */
export function bodyToSections(fragment: Y.XmlFragment): Map<string, RichNode> {
  const out = new Map<string, RichNode>();
  let current: RichNode[] | null = null;
  const leading: RichNode[] = [];
  for (const node of fragmentToDoc(fragment).content ?? []) {
    if (node.type === HEADING) {
      const key = String(node.attrs?.key ?? '');
      current = [];
      if (key && !out.has(key)) out.set(key, { type: 'doc', content: current });
      if (out.size === 1 && leading.length) current.push(...leading.splice(0));
      continue;
    }
    (current ?? leading).push(node);
  }
  return out;
}

export function sectionsToBody(
  sections: { key: string; title: string; doc: RichNode }[],
  fragment: Y.XmlFragment,
) {
  docToFragment(
    {
      type: 'doc',
      // Every section keeps at least one paragraph, so there is always a line to type on.
      content: sections.flatMap((s) => [
        { type: HEADING, attrs: { key: s.key, title: s.title } },
        ...(s.doc.content?.length ? s.doc.content : [{ type: 'paragraph' }]),
      ]),
    },
    fragment,
  );
}

export function replaceSectionInBody(
  fragment: Y.XmlFragment,
  key: string,
  doc: RichNode,
) {
  const items = fragment.toArray();
  const start = items.findIndex(
    (n) =>
      n instanceof Y.XmlElement &&
      n.nodeName === HEADING &&
      n.getAttribute('key') === key,
  );
  if (start < 0) return false;
  let end = start + 1;
  while (
    end < items.length &&
    !(
      items[end] instanceof Y.XmlElement &&
      (items[end] as Y.XmlElement).nodeName === HEADING
    )
  )
    end++;
  if (end > start + 1) fragment.delete(start + 1, end - start - 1);
  const nodes = (
    doc.content?.length ? doc.content : [{ type: 'paragraph' }]
  ).map(toY);
  if (nodes.length) fragment.insert(start + 1, nodes);
  return true;
}
