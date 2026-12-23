"use client";

import { useEffect, useState } from "react";
import { TextField } from "@/components/ui";
import type { PatientSummary } from "@/lib/api";
import type { useAuth } from "@/lib/auth";

import { t } from "@/lib/i18n";
type Fetch = ReturnType<typeof useAuth>["authFetch"];

export function PatientPicker({
  value,
  onChange,
  authFetch,
}: {
  value: { id: string; name: string } | null;
  onChange: (p: { id: string; name: string } | null) => void;
  authFetch: Fetch;
}) {
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<PatientSummary[]>([]);

  useEffect(() => {
    if (value) return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        const params = new URLSearchParams();
        if (term.trim()) params.set("search", term.trim());
        authFetch<PatientSummary[]>(`/patients?${params}`)
          .then((list) => !cancelled && setResults(list.slice(0, 8)))
          .catch(() => !cancelled && setResults([]));
      },
      term ? 200 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, value, authFetch]);

  if (value) {
    return (
      <div>
        <p className="mb-1.5 text-sm font-medium text-ink">{t("Patient")}</p>
        <div className="flex h-11 items-center justify-between rounded-xl border border-sand-200 px-3.5">
          <span className="text-[15px] text-ink">{value.name}</span>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-[13px] font-medium text-brand-700 hover:underline"
          >
            {t("Changer")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <TextField
        label={t("Patient")}
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder={t("Nom ou prénom")}
        autoFocus
        autoComplete="off"
      />
      <ul className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-sand-200 empty:hidden">
        {results.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() =>
                onChange({ id: p.id, name: `${p.firstName} ${p.lastName}` })
              }
              className="block w-full px-3.5 py-2 text-start text-[14px] text-ink hover:bg-sand-50"
            >
              {p.firstName} {p.lastName}
              {p.age !== null && (
                <span className="text-ink/45">
                  {" "}
                  · {p.age} {t("ans")}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
