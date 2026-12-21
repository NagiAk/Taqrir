"use client";

import type { CategoryRef } from "@/lib/api";

import { t } from "@/lib/i18n";
export function CategoryPicker({
  options,
  value,
  onChange,
  locked = [],
  label = t("Catégories"),
  hint,
}: {
  options: CategoryRef[];
  value: string[];
  onChange: (ids: string[]) => void;
  locked?: string[];
  label?: string;
  hint?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((c) => {
          const on = value.includes(c.id);
          const fixed = locked.includes(c.id);
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={on}
              disabled={fixed}
              onClick={() =>
                onChange(
                  on ? value.filter((id) => id !== c.id) : [...value, c.id],
                )
              }
              className={`rounded-full border px-3 py-1 text-sm transition disabled:cursor-not-allowed disabled:opacity-60 ${
                on
                  ? "border-brand-600 bg-brand-50 font-medium text-brand-800"
                  : "border-sand-200 bg-white text-ink/60 hover:border-sand-300"
              }`}
            >
              {on && <span aria-hidden>✓ </span>}
              {c.name}
            </button>
          );
        })}
      </div>
      {hint && <p className="mt-1.5 text-[13px] text-ink/55">{hint}</p>}
    </fieldset>
  );
}

export function CategoryChips({ categories }: { categories: CategoryRef[] }) {
  if (!categories.length) return <span className="text-ink/35">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {categories.map((c) => (
        <span
          key={c.id}
          className="rounded-full bg-sand-100 px-2 py-0.5 text-xs font-medium text-ink/70"
        >
          {c.name}
        </span>
      ))}
    </div>
  );
}
