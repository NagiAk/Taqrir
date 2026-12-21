"use client";

import Link from "next/link";
import type { SessionSummary } from "@/lib/api";
import {
  formatDateTime,
  SESSION_KIND_LABELS,
  SESSION_STATUS_LABELS,
  SESSION_STATUS_STYLES,
} from "@/lib/labels";

import { t } from "@/lib/i18n";
export function StatusBadge({ status }: { status: SessionSummary["status"] }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${SESSION_STATUS_STYLES[status]}`}
    >
      {t(SESSION_STATUS_LABELS[status])}
    </span>
  );
}

export function Progress({
  answered,
  total,
}: {
  answered: number;
  total: number;
}) {
  const pct = total ? Math.round((answered / total) * 100) : 0;
  return (
    <div
      className="flex items-center gap-2"
      title={t("{0} / {1} champs renseignés", { 0: answered, 1: total })}
    >
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-sand-100">
        <div
          className="h-full rounded-full bg-brand-500 transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-ink/50">{pct} %</span>
    </div>
  );
}

export function SessionList({
  sessions,
  showPatient,
}: {
  sessions: SessionSummary[];
  showPatient: boolean;
}) {
  return (
    <ul className="divide-y divide-sand-200">
      {sessions.map((s) => (
        <li key={s.id}>
          <Link
            href={`/app/sessions/${s.id}`}
            className="-mx-2 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl px-2 py-3 transition hover:bg-sand-50"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium text-ink">
                {showPatient
                  ? `${s.patient.firstName} ${s.patient.lastName}`
                  : SESSION_KIND_LABELS[s.kind]}
              </p>
              <p className="truncate text-sm text-ink/55">
                {showPatient && `${SESSION_KIND_LABELS[s.kind]} · `}
                {s.template.title}
              </p>
            </div>
            <span className="text-sm text-ink/55">
              {formatDateTime(s.occurredAt ?? s.createdAt)}
            </span>
            <Progress answered={s.answeredCount} total={s.fieldCount} />
            <StatusBadge status={s.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
