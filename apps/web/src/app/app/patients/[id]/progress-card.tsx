"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Card } from "@/components/ui";
import type { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/labels";
import {
  formatAge,
  formatNumber,
  formatPercentile,
  formatZ,
  LEVEL_TEXT,
  type NormLevel,
} from "@/lib/norms";

import { t } from "@/lib/i18n";
type Point = {
  sessionId: string;
  date: string;
  ageMonths: number | null;
  value: number;
  max: number | null;
  z: number | null;
  percentile: number | null;
  level: NormLevel | null;
};
type Measure = {
  key: string;
  label: string;
  section: string;
  higherIsBetter: boolean | null;
  points: Point[];
};
type Change = "better" | "stable" | "worse" | null;

const LEVEL_TONE: Record<NormLevel, string> = {
  normal: "bg-brand-50 text-brand-800",
  fragile: "bg-amber-100 text-amber-800",
  deficit: "bg-clay-500/10 text-clay-500",
};

/** Same rule as the API's report comparison: half an SD, or the raw score when there are no norms. */
function change(m: Measure, before: Point, after: Point): Change {
  const higher = m.higherIsBetter ?? true;
  if (before.z !== null && after.z !== null) {
    const diff = (after.z - before.z) * (higher ? 1 : -1);
    return diff >= 0.5 ? "better" : diff <= -0.5 ? "worse" : "stable";
  }
  if (m.higherIsBetter === null) return null;
  if (after.value === before.value) return "stable";
  return after.value > before.value === higher ? "better" : "worse";
}

const CHANGE: Record<
  Exclude<Change, null>,
  { text: string; tone: string; arrow: string }
> = {
  better: {
    get text() {
      return t("En progrès");
    },
    tone: "text-brand-700",
    arrow: "↗",
  },
  stable: {
    get text() {
      return t("Stable");
    },
    tone: "text-ink/55",
    arrow: "→",
  },
  worse: {
    get text() {
      return t("En baisse");
    },
    tone: "text-clay-500",
    arrow: "↘",
  },
};

const scoreText = (p: Point) =>
  `${formatNumber(p.value)}${p.max !== null ? ` / ${p.max}` : ""}`;

export function ProgressCard({
  patientId,
  authFetch,
}: {
  patientId: string;
  authFetch: ReturnType<typeof useAuth>["authFetch"];
}) {
  const [measures, setMeasures] = useState<Measure[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    authFetch<Measure[]>(`/sessions/progress?patientId=${patientId}`)
      .then((list) => !cancelled && setMeasures(list))
      .catch(() => !cancelled && setMeasures([]));
    return () => {
      cancelled = true;
    };
  }, [patientId, authFetch]);

  if (!measures?.length) return null;
  const compared = measures.filter((m) => m.points.length > 1);
  const sessions = new Set(
    measures.flatMap((m) => m.points.map((p) => p.sessionId)),
  ).size;

  return (
    <Card title={t("Évolution des scores")}>
      <p className="-mt-1 mb-4 text-[13px] text-ink/55">
        {sessions > 1
          ? t(
              "{0} score{1} sur {2} bilans. Les écarts-types viennent des normes saisies dans les modèles ; un écart d’une demi-ET ou plus compte comme un changement.",
              {
                0: measures.length,
                1: measures.length > 1 ? "s" : "",
                2: sessions,
              },
            )
          : t(
              "Un seul bilan avec des scores pour l’instant : l’évolution apparaîtra après le prochain.",
            )}
      </p>
      <ul className="divide-y divide-sand-100">
        {(compared.length ? compared : measures).map((m) => (
          <MeasureRow key={m.key} measure={m} />
        ))}
      </ul>
      {compared.length > 0 && compared.length < measures.length && (
        <p className="mt-3 text-[12px] text-ink/45">
          {measures.length - compared.length} {t("autre")}
          {measures.length - compared.length > 1 ? "s" : ""} {t("score")}
          {measures.length - compared.length > 1 ? "s" : ""} {t("mesuré")}
          {measures.length - compared.length > 1 ? "s" : ""}{" "}
          {t("une seule fois.")}
        </p>
      )}
    </Card>
  );
}

function MeasureRow({ measure: m }: { measure: Measure }) {
  const last = m.points[m.points.length - 1];
  const prev = m.points.length > 1 ? m.points[m.points.length - 2] : null;
  const c = prev ? change(m, prev, last) : null;
  return (
    <li className="grid gap-x-5 gap-y-2 py-3.5 sm:grid-cols-[minmax(0,1fr)_200px]">
      <div className="min-w-0">
        <p
          className="truncate text-[14px] font-medium text-ink"
          title={m.label}
        >
          {m.label}
        </p>
        <p className="truncate text-[12px] text-ink/45">{m.section}</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          {prev && (
            <>
              <span className="tabular-nums text-ink/55">
                {scoreText(prev)}
              </span>
              <span className="text-ink/35">→</span>
            </>
          )}
          <span className="font-medium tabular-nums text-ink">
            {scoreText(last)}
          </span>
          {last.level && (
            <span
              className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${LEVEL_TONE[last.level]}`}
            >
              {LEVEL_TEXT[last.level]}
            </span>
          )}
          {c && (
            <span className={`text-[12px] font-medium ${CHANGE[c].tone}`}>
              {CHANGE[c].arrow} {CHANGE[c].text}
            </span>
          )}
        </div>
      </div>
      {m.points.length > 1 && <Sparkline measure={m} />}
    </li>
  );
}

/**
 * The scores over time. With norms the line is drawn in SD, flipped for errors and times so that
 * up is always better, over the fragile and deficit zones; without norms, the raw score.
 */
function Sparkline({ measure: m }: { measure: Measure }) {
  const W = 200;
  const H = 64;
  const pad = { x: 6, top: 6, bottom: 6 };
  const normed = m.points.every((p) => p.z !== null);
  const sign = m.higherIsBetter === false ? -1 : 1;
  const ys = m.points.map((p) => (normed ? p.z! * sign : p.value));
  let lo = Math.min(...ys);
  let hi = Math.max(...ys);
  if (normed) {
    lo = Math.min(lo, -2.5);
    hi = Math.max(hi, 0.5);
  } else if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const times = m.points.map((p) => new Date(p.date).getTime());
  const t0 = times[0];
  const span = times[times.length - 1] - t0 || 1;
  const x = (t: number) => pad.x + ((t - t0) / span) * (W - 2 * pad.x);
  const y = (v: number) =>
    pad.top + (1 - (v - lo) / (hi - lo)) * (H - pad.top - pad.bottom);
  const line = m.points
    .map(
      (_, i) =>
        `${i ? "L" : "M"}${x(times[i]).toFixed(1)},${y(ys[i]).toFixed(1)}`,
    )
    .join(" ");

  const describe = (p: Point) =>
    `${formatDate(p.date)}${p.ageMonths !== null ? ` (${formatAge(p.ageMonths)})` : ""}${t(" : ")}${scoreText(p)}${
      p.z !== null && p.percentile !== null
        ? t(", {0}, percentile {1}", {
            0: formatZ(p.z),
            1: formatPercentile(p.percentile),
          })
        : ""
    }`;

  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-16 w-full"
        role="img"
        aria-label={`${m.label} : ${m.points.map(describe).join(" ; ")}`}
      >
        {normed && (
          <>
            <rect
              x={0}
              width={W}
              y={y(-1)}
              height={Math.max(0, y(-2) - y(-1))}
              className="fill-amber-100/70"
            />
            <rect
              x={0}
              width={W}
              y={y(-2)}
              height={Math.max(0, y(lo) - y(-2))}
              className="fill-clay-500/15"
            />
            <line
              x1={0}
              x2={W}
              y1={y(0)}
              y2={y(0)}
              className="stroke-sand-300"
              strokeDasharray="2 3"
              strokeWidth={1}
            />
          </>
        )}
        <path
          d={line}
          fill="none"
          className="stroke-brand-600"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {m.points.map((p, i) => (
          <circle
            key={p.sessionId}
            cx={x(times[i])}
            cy={y(ys[i])}
            r={3.5}
            className="fill-white stroke-brand-700"
            strokeWidth={2}
          >
            <title>{describe(p)}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="sr-only">
        {normed
          ? t("En écarts-types ; plus haut = meilleur.")
          : t("Score brut.")}
      </figcaption>
      <p className="mt-0.5 flex justify-between gap-2 text-[11px] text-ink/45">
        {m.points.map((p) => (
          <Link
            key={p.sessionId}
            href={`/app/sessions/${p.sessionId}`}
            className="hover:text-brand-700 hover:underline"
            title={describe(p)}
          >
            {p.ageMonths !== null ? formatAge(p.ageMonths) : formatDate(p.date)}
          </Link>
        ))}
      </p>
    </figure>
  );
}
