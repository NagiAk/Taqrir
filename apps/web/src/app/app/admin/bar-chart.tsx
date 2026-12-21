"use client";

import { useState } from "react";
import { t } from "@/lib/i18n";

/** Validated single-series hue (chroma and contrast on white): the brand teal, a step more saturated. */
const BAR = "#008f80";

export type Bar = {
  label: string;
  full: string;
  value: number;
};

export function BarChart({
  title,
  data,
  format,
  height = 150,
}: {
  title: string;
  data: Bar[];
  format: (n: number) => string;
  height?: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  const peak = max > 0 ? data.findIndex((d) => d.value === max) : -1;
  const shown = new Set([
    0,
    Math.floor((data.length - 1) / 2),
    data.length - 1,
  ]);

  return (
    <figure className="min-w-0">
      <figcaption className="text-sm font-medium text-ink">{title}</figcaption>
      <div
        className="relative mt-6 flex items-end gap-[2px] border-b border-ink/15"
        style={{ height }}
        role="img"
        aria-label={`${title} : ${data.map((d) => `${d.full} ${format(d.value)}`).join(", ")}`}
      >
        <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-ink/8" />
        {data.map((d, i) => {
          const h = max > 0 ? (d.value / max) * 100 : 0;
          return (
            <div
              key={d.full}
              tabIndex={0}
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              className={`relative flex h-full flex-1 items-end rounded-t-[4px] outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${active === i ? "bg-sand-100" : ""}`}
            >
              {d.value > 0 && (
                <div
                  className="w-full rounded-t-[4px]"
                  style={{ height: `max(${h}%, 3px)`, background: BAR }}
                />
              )}
              {i === peak && active === null && (
                <span
                  className="absolute inset-x-0 text-center text-[11px] font-medium text-ink/70 tabular-nums"
                  style={{ bottom: `calc(${h}% + 4px)` }}
                >
                  {format(d.value)}
                </span>
              )}
              {active === i && (
                <span
                  role="tooltip"
                  className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs text-white shadow-lg"
                >
                  <span className="block text-white/70">{d.full}</span>
                  <span className="font-medium tabular-nums">
                    {format(d.value)}
                  </span>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-[2px] text-[11px] text-ink/45">
        {data.map((d, i) => (
          <span key={d.full} className="flex-1 truncate text-center">
            {shown.has(i) ? d.label : ""}
          </span>
        ))}
      </div>
      <details className="mt-2 text-xs text-ink/55">
        <summary className="cursor-pointer hover:text-ink">
          {t("Voir les données")}
        </summary>
        <table className="mt-2 w-full">
          <tbody>
            {data.map((d) => (
              <tr key={d.full} className="border-t border-sand-100">
                <td className="py-1">{d.full}</td>
                <td className="py-1 text-end tabular-nums text-ink/75">
                  {format(d.value)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
