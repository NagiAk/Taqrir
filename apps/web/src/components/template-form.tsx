"use client";

import { useId } from "react";
import {
  lt,
  type Lang,
  type TemplateDefinition,
  type TemplateField,
} from "@/lib/api";
import {
  applyNorms,
  formatAge,
  formatNumber,
  formatPercentile,
  formatZ,
  LEVEL_TEXT,
  type NormLevel,
} from "@/lib/norms";

import { t } from "@/lib/i18n";
export type AnswerValue = string | number | boolean | string[] | null;
export type Answers = Record<string, AnswerValue>;

const cx = (...c: (string | false | null | undefined)[]) =>
  c.filter(Boolean).join(" ");

export function TemplateForm({
  definition,
  values,
  onChange,
  lang = "fr",
  disabled = false,
  errors,
  ageMonths,
}: {
  definition: TemplateDefinition;
  values: Answers;
  onChange: (key: string, value: AnswerValue) => void;
  lang?: Lang;
  disabled?: boolean;
  errors?: Record<string, string>;
  ageMonths?: number | null;
}) {
  return (
    <div className="space-y-6">
      {definition.sections.map((section, i) => (
        <section
          key={section.key}
          id={`section-${section.key}`}
          className="scroll-mt-24 rounded-2xl border border-sand-200 bg-white"
        >
          <header className="flex items-baseline gap-3 border-b border-sand-200 px-6 py-4">
            <span className="font-display text-sm text-brand-500">
              {String(i + 1).padStart(2, "0")}
            </span>
            <h2 className="font-display text-xl font-medium text-ink">
              {lt(section.title, lang)}
            </h2>
          </header>
          <div className="space-y-6 px-6 py-6">
            {section.fields.map((field) => (
              <Field
                key={field.key}
                field={field}
                value={values[field.key] ?? null}
                onChange={(v) => onChange(field.key, v)}
                lang={lang}
                disabled={disabled}
                error={errors?.[field.key]}
                ageMonths={ageMonths}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function Field({
  field,
  value,
  onChange,
  lang,
  disabled,
  error,
  ageMonths,
}: {
  field: TemplateField;
  value: AnswerValue;
  onChange: (value: AnswerValue) => void;
  lang: Lang;
  disabled: boolean;
  error?: string;
  ageMonths?: number | null;
}) {
  const id = useId();
  const label = lt(field.label, lang);
  const help = lt(field.help, lang);
  const isGroup =
    field.type === "boolean" ||
    field.type === "single_choice" ||
    field.type === "multi_choice";

  const inputClass = cx(
    "w-full rounded-xl border border-sand-200 bg-sand-50/60 px-3.5 text-[15px] text-ink transition",
    "placeholder:text-ink/35 hover:border-brand-200 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/15",
    "disabled:cursor-not-allowed disabled:opacity-60",
  );

  const heading = (
    <div className="mb-2">
      {isGroup ? (
        <p id={`${id}-label`} className="text-sm font-medium text-ink">
          {label}
          {field.required && <Required />}
        </p>
      ) : (
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
          {field.required && <Required />}
        </label>
      )}
      {help && (
        <p
          id={`${id}-help`}
          className="mt-0.5 text-[13px] leading-snug text-ink/50"
        >
          {help}
        </p>
      )}
    </div>
  );

  let control: React.ReactNode;
  switch (field.type) {
    case "long_text":
      control = (
        <textarea
          id={id}
          aria-describedby={help ? `${id}-help` : undefined}
          disabled={disabled}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
          rows={3}
          className={cx(
            inputClass,
            "field-sizing-content min-h-24 py-3 leading-relaxed",
          )}
        />
      );
      break;
    case "short_text":
      control = (
        <input
          id={id}
          aria-describedby={help ? `${id}-help` : undefined}
          disabled={disabled}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
          className={cx(inputClass, "h-11")}
        />
      );
      break;
    case "date":
      control = (
        <input
          id={id}
          type="date"
          disabled={disabled}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
          className={cx(inputClass, "h-11 max-w-56")}
        />
      );
      break;
    case "number":
    case "score":
      control = (
        <div className="flex items-center gap-2">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            disabled={disabled}
            min={field.min}
            max={field.max}
            value={typeof value === "number" ? value : ""}
            onChange={(e) =>
              onChange(e.target.value === "" ? null : Number(e.target.value))
            }
            className={cx(inputClass, "h-11 max-w-36")}
          />
          {field.max !== undefined && (
            <span className="text-sm text-ink/50">/ {field.max}</span>
          )}
          {field.norms && (
            <NormReadout
              field={field}
              value={typeof value === "number" ? value : null}
              ageMonths={ageMonths}
            />
          )}
        </div>
      );
      break;
    case "boolean":
      control = (
        <Pills
          labelledBy={`${id}-label`}
          disabled={disabled}
          options={[
            { key: "yes", label: t("Oui") },
            { key: "no", label: t("Non") },
          ]}
          selected={value === true ? ["yes"] : value === false ? ["no"] : []}
          onToggle={(k) => {
            const next = k === "yes";
            onChange(value === next ? null : next);
          }}
        />
      );
      break;
    case "single_choice":
      control = (
        <Pills
          labelledBy={`${id}-label`}
          disabled={disabled}
          options={(field.options ?? []).map((o) => ({
            key: o.key,
            label: lt(o.label, lang),
          }))}
          selected={typeof value === "string" ? [value] : []}
          onToggle={(k) => onChange(value === k ? null : k)}
        />
      );
      break;
    case "multi_choice": {
      const current = Array.isArray(value) ? value : [];
      control = (
        <Pills
          multi
          labelledBy={`${id}-label`}
          disabled={disabled}
          options={(field.options ?? []).map((o) => ({
            key: o.key,
            label: lt(o.label, lang),
          }))}
          selected={current}
          onToggle={(k) => {
            const next = current.includes(k)
              ? current.filter((x) => x !== k)
              : [...current, k];
            onChange(next.length ? next : null);
          }}
        />
      );
      break;
    }
  }

  return (
    <div id={`field-${field.key}`} className="scroll-mt-28">
      {heading}
      {control}
      {error && (
        <p role="alert" className="mt-1.5 text-[13px] text-clay-500">
          {error}
        </p>
      )}
    </div>
  );
}

function Required() {
  return (
    <span className="ms-1 text-clay-500" aria-label="obligatoire">
      *
    </span>
  );
}

function Pills({
  options,
  selected,
  onToggle,
  multi = false,
  labelledBy,
  disabled,
}: {
  options: { key: string; label: string }[];
  selected: string[];
  onToggle: (key: string) => void;
  multi?: boolean;
  labelledBy: string;
  disabled: boolean;
}) {
  return (
    <div
      role={multi ? "group" : "radiogroup"}
      aria-labelledby={labelledBy}
      className="flex flex-wrap gap-2"
    >
      {options.map((o) => {
        const on = selected.includes(o.key);
        return (
          <button
            key={o.key}
            type="button"
            role={multi ? "checkbox" : "radio"}
            aria-checked={on}
            disabled={disabled}
            onClick={() => onToggle(o.key)}
            className={cx(
              "inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-sm transition sm:h-9",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500",
              "disabled:cursor-not-allowed disabled:opacity-60",
              on
                ? "border-brand-600 bg-brand-600 text-white"
                : "border-sand-200 bg-white text-ink/75 hover:border-brand-200 hover:text-ink",
            )}
          >
            {multi && on && (
              <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
                <path
                  d="M3.5 8.5l3 3 6-7"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const LEVEL_STYLE: Record<NormLevel, string> = {
  normal: "bg-brand-50 text-brand-700",
  fragile: "bg-amber-100 text-amber-800",
  deficit: "bg-clay-500/10 text-clay-500",
};

function NormReadout({
  field,
  value,
  ageMonths,
}: {
  field: TemplateField;
  value: number | null;
  ageMonths?: number | null;
}) {
  const norms = field.norms!;
  let text: React.ReactNode;
  if (ageMonths === undefined)
    text = (
      <span className="text-ink/45">
        {t("Normes par âge · calculées en séance")}
      </span>
    );
  else if (ageMonths === null)
    text = (
      <span className="text-ink/45">
        {t("Normes : date de naissance du patient manquante")}
      </span>
    );
  else if (value === null)
    text = (
      <span className="text-ink/45">
        {t("Normes")} {formatAge(ageMonths)} {t("prêtes")}
      </span>
    );
  else {
    const r = applyNorms(norms, value, ageMonths);
    if (!r)
      text = (
        <span className="text-ink/45">
          {t("Pas de norme pour")} {formatAge(ageMonths)}
        </span>
      );
    else
      text = (
        <span
          className="flex flex-wrap items-center gap-2"
          title={
            t("Âge {0}–{1} : moyenne {2}, ET {3}", {
              0: formatAge(r.band.fromMonths),
              1: formatAge(r.band.toMonths),
              2: formatNumber(r.band.mean),
              3: formatNumber(r.band.sd),
            }) + (norms.source ? ` · ${norms.source}` : "")
          }
        >
          <span className="tabular-nums text-ink/70">
            {formatZ(r.z)} {t("· percentile")} {formatPercentile(r.percentile)}
          </span>
          <span
            className={cx(
              "rounded-full px-2 py-0.5 text-xs font-medium",
              LEVEL_STYLE[r.level],
            )}
          >
            {LEVEL_TEXT[r.level]}
          </span>
        </span>
      );
  }
  return <span className="ms-2 text-[13px]">{text}</span>;
}
