"use client";

import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ASSIST_LABELS, type AssistAction } from "./assist";
import { FONT_FAMILIES, FONT_SIZES } from "./extensions";

import { t } from "@/lib/i18n";
const I = ({ d }: { d: string }) => (
  <svg
    viewBox="0 0 24 24"
    className="size-[18px]"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.9}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d={d} />
  </svg>
);

const ICONS = {
  undo: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  redo: "m15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13",
  bullet: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  ordered:
    "M10 6h10M10 12h10M10 18h10M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1",
  indent: "M3 8l4 4-4 4M11 6h10M11 12h10M11 18h10",
  outdent: "M7 8l-4 4 4 4M11 6h10M11 12h10M11 18h10",
  quote: "M7 7h4v6c0 2-1 3.5-4 4M14 7h4v6c0 2-1 3.5-4 4",
  left: "M4 6h16M4 12h10M4 18h14",
  center: "M4 6h16M7 12h10M5 18h14",
  right: "M4 6h16M10 12h10M6 18h14",
  justify: "M4 6h16M4 12h16M4 18h16",
  table: "M3 5h18v14H3zM3 10h18M3 15h18M9 5v14M15 5v14",
  rule: "M3 12h18",
  clear: "M4 7V5h16v2M9 19h6M12 5l-3 14M3 3l18 18",
  print: "M7 9V3h10v6M7 18H4v-7h16v7h-3M7 14h10v7H7z",
  assist:
    "M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z",
  step: "M9 4h6v3H9zM6 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-1M8 12l2 2 4-4M8 17h8",
};

const TEXT_COLORS = [
  "#24312e",
  "#57534e",
  "#9ca3af",
  "#b91c1c",
  "#c2410c",
  "#b45309",
  "#15803d",
  "#0f766e",
  "#1d4ed8",
  "#6d28d9",
  "#be185d",
  "#000000",
];
const HIGHLIGHTS = [
  "#fef08a",
  "#fde68a",
  "#bbf7d0",
  "#a5f3fc",
  "#bfdbfe",
  "#ddd6fe",
  "#fbcfe8",
  "#fecaca",
  "#e7e5e4",
];

export type InsertableStep = { key: string; title: string };

export function RichTextToolbar({
  editor,
  disabled,
  steps,
  onInsertStep,
  onPrint,
  assist,
}: {
  editor: Editor | null;
  disabled?: boolean;
  steps?: InsertableStep[];
  onInsertStep?: (key: string | "all") => void;
  onPrint?: () => void;
  assist?: {
    unavailable: string | null;
    onPick: (action: AssistAction) => void;
  };
}) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return null;
      const ts = e.getAttributes("textStyle") as {
        fontFamily?: string;
        fontSize?: string;
        color?: string;
      };
      return {
        hasSelection: !e.state.selection.empty,
        bold: e.isActive("bold"),
        italic: e.isActive("italic"),
        underline: e.isActive("underline"),
        strike: e.isActive("strike"),
        bullet: e.isActive("bulletList"),
        ordered: e.isActive("orderedList"),
        quote: e.isActive("blockquote"),
        inList: e.isActive("listItem"),
        style: e.isActive("heading", { level: 1 })
          ? "h1"
          : e.isActive("heading", { level: 2 })
            ? "h2"
            : e.isActive("heading", { level: 3 })
              ? "h3"
              : "p",
        table: e.isActive("table"),
        align:
          (["center", "right", "justify"] as const).find((a) =>
            e.isActive({ textAlign: a }),
          ) ?? "left",
        fontFamily: ts.fontFamily ?? "",
        fontSize: ts.fontSize ?? "",
        color: ts.color ?? "",
        highlight:
          (e.getAttributes("highlight") as { color?: string }).color ?? "",
        canUndo: e.can().undo?.() ?? false,
        canRedo: e.can().redo?.() ?? false,
      };
    },
  });
  const off = disabled || !editor || !s;
  const run = (
    fn: (c: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>,
  ) => editor && fn(editor.chain().focus()).run();

  return (
    <div
      role="toolbar"
      aria-label={t("Mise en forme")}
      className="flex flex-wrap items-center gap-y-1 border-b border-sand-200 bg-white px-2 py-1.5 print:hidden"
    >
      <Group>
        <Btn
          label={t("Annuler (Ctrl+Z)")}
          disabled={off || !s?.canUndo}
          onClick={() => run((c) => c.undo())}
        >
          <I d={ICONS.undo} />
        </Btn>
        <Btn
          label={t("Rétablir (Ctrl+Y)")}
          disabled={off || !s?.canRedo}
          onClick={() => run((c) => c.redo())}
        >
          <I d={ICONS.redo} />
        </Btn>
        {onPrint && (
          <Btn label={t("Imprimer")} onClick={onPrint}>
            <I d={ICONS.print} />
          </Btn>
        )}
      </Group>

      <Group>
        <Select
          label={t("Style")}
          width="w-32"
          disabled={off}
          value={s?.style ?? "p"}
          onChange={(v) =>
            run((c) =>
              v === "p"
                ? c.setParagraph()
                : c.setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 }),
            )
          }
          options={[
            ["p", t("Normal")],
            ["h1", t("Titre 1")],
            ["h2", t("Titre 2")],
            ["h3", t("Titre 3")],
          ]}
        />
        <Select
          label={t("Police")}
          width="w-36"
          disabled={off}
          value={s?.fontFamily ?? ""}
          onChange={(v) =>
            run((c) => (v ? c.setFontFamily(v) : c.unsetFontFamily()))
          }
          options={FONT_FAMILIES.map((f) => [f.value, f.label])}
        />
        <Select
          label={t("Taille")}
          width="w-[72px]"
          disabled={off}
          value={s?.fontSize ?? ""}
          onChange={(v) =>
            run((c) => (v ? c.setFontSize(v) : c.unsetFontSize()))
          }
          options={[
            ["", "—"],
            ...FONT_SIZES.map(
              (z) => [z, z.replace("px", "")] as [string, string],
            ),
          ]}
        />
      </Group>

      <Group>
        <Btn
          label={t("Gras (Ctrl+B)")}
          active={s?.bold}
          disabled={off}
          onClick={() => run((c) => c.toggleBold())}
        >
          <span className="text-[15px] font-bold">{t("B")}</span>
        </Btn>
        <Btn
          label={t("Italique (Ctrl+I)")}
          active={s?.italic}
          disabled={off}
          onClick={() => run((c) => c.toggleItalic())}
        >
          <span className="font-serif text-[16px] italic">{t("I")}</span>
        </Btn>
        <Btn
          label={t("Souligné (Ctrl+U)")}
          active={s?.underline}
          disabled={off}
          onClick={() => run((c) => c.toggleUnderline())}
        >
          <span className="text-[15px] underline underline-offset-2">
            {t("U")}
          </span>
        </Btn>
        <Btn
          label={t("Barré")}
          active={s?.strike}
          disabled={off}
          onClick={() => run((c) => c.toggleStrike())}
        >
          <span className="text-[15px] line-through">{t("S")}</span>
        </Btn>
        <Palette
          label={t("Couleur du texte")}
          disabled={off}
          colors={TEXT_COLORS}
          current={s?.color}
          onPick={(c) => run((ch) => (c ? ch.setColor(c) : ch.unsetColor()))}
          icon={
            <span className="flex flex-col items-center leading-none">
              <span className="text-[15px] font-semibold">{t("A")}</span>
              <span
                className="mt-0.5 h-[3px] w-4 rounded"
                style={{ backgroundColor: s?.color || "#24312e" }}
              />
            </span>
          }
        />
        <Palette
          label={t("Surligner")}
          disabled={off}
          colors={HIGHLIGHTS}
          current={s?.highlight}
          onPick={(c) =>
            run((ch) =>
              c ? ch.setHighlight({ color: c }) : ch.unsetHighlight(),
            )
          }
          icon={
            <span className="flex flex-col items-center leading-none">
              <span
                className="rounded-sm px-0.5 text-[13px] font-semibold"
                style={{ backgroundColor: s?.highlight || "#fef08a" }}
              >
                {t("ab")}
              </span>
            </span>
          }
        />
      </Group>

      <Group>
        {(["left", "center", "right", "justify"] as const).map((a) => (
          <Btn
            key={a}
            label={
              {
                left: t("Aligner à gauche"),
                center: t("Centrer"),
                right: t("Aligner à droite"),
                justify: t("Justifier"),
              }[a]
            }
            active={s?.align === a}
            disabled={off}
            onClick={() => run((c) => c.setTextAlign(a))}
          >
            <I d={ICONS[a]} />
          </Btn>
        ))}
      </Group>

      <Group>
        <Btn
          label={t("Liste à puces")}
          active={s?.bullet}
          disabled={off}
          onClick={() => run((c) => c.toggleBulletList())}
        >
          <I d={ICONS.bullet} />
        </Btn>
        <Btn
          label={t("Liste numérotée")}
          active={s?.ordered}
          disabled={off}
          onClick={() => run((c) => c.toggleOrderedList())}
        >
          <I d={ICONS.ordered} />
        </Btn>
        <Btn
          label={t("Diminuer le retrait")}
          disabled={off || !s?.inList}
          onClick={() => run((c) => c.liftListItem("listItem"))}
        >
          <I d={ICONS.outdent} />
        </Btn>
        <Btn
          label={t("Augmenter le retrait")}
          disabled={off || !s?.inList}
          onClick={() => run((c) => c.sinkListItem("listItem"))}
        >
          <I d={ICONS.indent} />
        </Btn>
        <Btn
          label={t("Citation")}
          active={s?.quote}
          disabled={off}
          onClick={() => run((c) => c.toggleBlockquote())}
        >
          <I d={ICONS.quote} />
        </Btn>
      </Group>

      <Group>
        <Menu label={t("Tableau")} disabled={off} icon={<I d={ICONS.table} />}>
          {(close) =>
            s?.table ? (
              <>
                <MenuItem
                  onClick={() => (run((c) => c.addRowBefore()), close())}
                >
                  {t("Insérer une ligne au-dessus")}
                </MenuItem>
                <MenuItem
                  onClick={() => (run((c) => c.addRowAfter()), close())}
                >
                  {t("Insérer une ligne en dessous")}
                </MenuItem>
                <MenuItem
                  onClick={() => (run((c) => c.addColumnBefore()), close())}
                >
                  {t("Insérer une colonne à gauche")}
                </MenuItem>
                <MenuItem
                  onClick={() => (run((c) => c.addColumnAfter()), close())}
                >
                  {t("Insérer une colonne à droite")}
                </MenuItem>
                <MenuItem
                  onClick={() => (run((c) => c.mergeOrSplit()), close())}
                >
                  {t("Fusionner / scinder les cellules")}
                </MenuItem>
                <MenuItem
                  onClick={() => (run((c) => c.toggleHeaderRow()), close())}
                >
                  {t("Ligne d’en-tête")}
                </MenuItem>
                <MenuItem onClick={() => (run((c) => c.deleteRow()), close())}>
                  {t("Supprimer la ligne")}
                </MenuItem>
                <MenuItem
                  onClick={() => (run((c) => c.deleteColumn()), close())}
                >
                  {t("Supprimer la colonne")}
                </MenuItem>
                <MenuItem
                  danger
                  onClick={() => (run((c) => c.deleteTable()), close())}
                >
                  {t("Supprimer le tableau")}
                </MenuItem>
              </>
            ) : (
              <TableGrid
                onPick={(rows, cols) => {
                  run((c) =>
                    c.insertTable({ rows, cols, withHeaderRow: true }),
                  );
                  close();
                }}
              />
            )
          }
        </Menu>
        <Btn
          label={t("Ligne de séparation")}
          disabled={off}
          onClick={() => run((c) => c.setHorizontalRule())}
        >
          <I d={ICONS.rule} />
        </Btn>
        <Btn
          label={t("Effacer la mise en forme")}
          disabled={off}
          onClick={() => run((c) => c.unsetAllMarks().clearNodes())}
        >
          <I d={ICONS.clear} />
        </Btn>
      </Group>

      {steps && steps.length > 0 && onInsertStep && (
        <Menu
          label={t("Insérer un questionnaire")}
          disabled={off}
          icon={<I d={ICONS.step} />}
          text={t("Questionnaire")}
        >
          {(close) => (
            <>
              <p className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-ink/45">
                {t("Questionnaires du modèle")}
              </p>
              {steps.map((st) => (
                <MenuItem
                  key={st.key}
                  onClick={() => (onInsertStep(st.key), close())}
                >
                  {st.title}
                </MenuItem>
              ))}
              <div className="my-1 border-t border-sand-100" />
              <MenuItem onClick={() => (onInsertStep("all"), close())}>
                {t("Tous les questionnaires")}
              </MenuItem>
            </>
          )}
        </Menu>
      )}

      {assist && (
        <Menu
          label={t("Assistant de rédaction")}
          align="end"
          disabled={off}
          icon={<I d={ICONS.assist} />}
          text={t("Assistant")}
        >
          {(close) => {
            const pick = (a: AssistAction) => (assist.onPick(a), close());
            const blocked = !!assist.unavailable;
            return (
              <div className="w-72">
                {assist.unavailable && (
                  <p className="mx-3 my-2 rounded-lg bg-sand-100 px-3 py-2 text-[12px] leading-snug text-ink/65">
                    {assist.unavailable}
                  </p>
                )}
                <MenuHeading>{t("Sur le passage sélectionné")}</MenuHeading>
                {(["family", "polish"] as const).map((a) => (
                  <MenuItem
                    key={a}
                    disabled={blocked || !s?.hasSelection}
                    onClick={() => pick(a)}
                  >
                    {t(ASSIST_LABELS[a])}
                  </MenuItem>
                ))}
                {!s?.hasSelection && !blocked && (
                  <p className="px-3 pb-1 text-[11px] text-ink/45">
                    {t("Sélectionnez d’abord un passage du compte rendu.")}
                  </p>
                )}
                <MenuHeading>{t("Au curseur")}</MenuHeading>
                {(["conclusion", "recommendations", "progress"] as const).map(
                  (a) => (
                    <MenuItem
                      key={a}
                      disabled={blocked && a !== "progress"}
                      onClick={() => pick(a)}
                    >
                      {t(ASSIST_LABELS[a])}
                    </MenuItem>
                  ),
                )}
                <MenuHeading>{t("Courriers")}</MenuHeading>
                {(["school_letter", "insurer_report"] as const).map((a) => (
                  <MenuItem key={a} disabled={blocked} onClick={() => pick(a)}>
                    {t(ASSIST_LABELS[a])}
                  </MenuItem>
                ))}
              </div>
            );
          }}
        </Menu>
      )}
    </div>
  );
}

const MenuHeading = ({ children }: { children: ReactNode }) => (
  <p className="border-t border-sand-100 px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-ink/45 first:border-t-0">
    {children}
  </p>
);

const Group = ({ children }: { children: ReactNode }) => (
  <div className="flex items-center gap-0.5 border-e border-sand-200 px-1.5 last:border-e-0">
    {children}
  </div>
);

function Btn({
  label,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      // Keep the focus (and selection) in the page.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`grid h-8 min-w-8 place-items-center rounded-md px-1 text-ink/75 transition hover:bg-sand-100 hover:text-ink disabled:pointer-events-none disabled:opacity-35 ${
        active ? "bg-brand-50 text-brand-800 ring-1 ring-brand-200" : ""
      }`}
    >
      {children}
    </button>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
  disabled,
  width,
}: {
  label: string;
  value: string;
  options: (readonly [string, string])[] | [string, string][];
  onChange: (v: string) => void;
  disabled?: boolean;
  width: string;
}) {
  return (
    <select
      aria-label={label}
      title={label}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={`${width} h-8 truncate rounded-md border border-sand-200 bg-white pe-6 ps-2 text-[13px] text-ink hover:border-sand-300 focus:border-brand-500 focus:outline-none disabled:opacity-40`}
    >
      {options.map(([v, l]) => (
        <option key={v || "none"} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function Menu({
  label,
  icon,
  text,
  disabled,
  align = "start",
  children,
}: {
  label: string;
  icon: ReactNode;
  text?: string;
  disabled?: boolean;
  align?: "start" | "end";
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) =>
      !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
        className={`flex h-8 items-center gap-1 rounded-md px-1.5 text-ink/75 transition hover:bg-sand-100 hover:text-ink disabled:pointer-events-none disabled:opacity-35 ${
          open ? "bg-sand-100" : ""
        } ${text ? "border border-brand-200 bg-brand-50/60 text-brand-800" : ""}`}
      >
        {icon}
        {text && <span className="text-[13px] font-medium">{text}</span>}
        <svg
          viewBox="0 0 24 24"
          className="size-3 opacity-60"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          aria-hidden
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div
          className={`absolute ${align === "end" ? "end-0" : "start-0"} top-full z-30 mt-1 min-w-56 rounded-xl border border-sand-200 bg-white py-1 shadow-lg`}
          onMouseDown={(e) => e.preventDefault()}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

function MenuItem({
  onClick,
  danger,
  disabled,
  children,
}: {
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`block w-full px-3 py-1.5 text-start text-[13px] hover:bg-sand-50 disabled:pointer-events-none disabled:opacity-40 ${danger ? "text-clay-500" : "text-ink"}`}
    >
      {children}
    </button>
  );
}

function Palette({
  label,
  icon,
  colors,
  current,
  onPick,
  disabled,
}: {
  label: string;
  icon: ReactNode;
  colors: string[];
  current?: string;
  onPick: (c: string | null) => void;
  disabled?: boolean;
}) {
  return (
    <Menu label={label} icon={icon} disabled={disabled}>
      {(close) => (
        <div className="p-2">
          <div className="grid grid-cols-6 gap-1.5">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                title={c}
                aria-label={c}
                onClick={() => (onPick(c), close())}
                className={`size-7 rounded-md border border-black/10 ${current === c ? "ring-2 ring-brand-500 ring-offset-1" : ""}`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => (onPick(null), close())}
            className="mt-2 w-full rounded-md px-2 py-1 text-start text-[13px] text-ink/70 hover:bg-sand-50"
          >
            {t("Aucune couleur")}
          </button>
        </div>
      )}
    </Menu>
  );
}

function TableGrid({
  onPick,
}: {
  onPick: (rows: number, cols: number) => void;
}) {
  const [hover, setHover] = useState<[number, number]>([0, 0]);
  return (
    <div className="p-3">
      <div
        className="grid grid-cols-8 gap-1"
        onMouseLeave={() => setHover([0, 0])}
      >
        {Array.from({ length: 48 }, (_, i) => {
          const r = Math.floor(i / 8) + 1;
          const c = (i % 8) + 1;
          const on = r <= hover[0] && c <= hover[1];
          return (
            <button
              key={i}
              type="button"
              aria-label={`${r} × ${c}`}
              onMouseEnter={() => setHover([r, c])}
              onClick={() => onPick(r, c)}
              className={`size-5 rounded-[3px] border ${on ? "border-brand-500 bg-brand-100" : "border-sand-200 bg-white"}`}
            />
          );
        })}
      </div>
      <p className="mt-2 text-center text-[12px] text-ink/60">
        {hover[0] ? `${hover[0]} × ${hover[1]}` : t("Taille du tableau")}
      </p>
    </div>
  );
}
