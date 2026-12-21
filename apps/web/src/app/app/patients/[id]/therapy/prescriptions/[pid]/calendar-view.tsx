"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Alert, Button, PageSpinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { backArrow, t } from "@/lib/i18n";
import { SCHEME_LABELS } from "@/lib/invoicing";
import type { SessionCalendar } from "@/lib/therapy";

const longDay = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Casablanca",
  });
const shortDay = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", {
    weekday: "short",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Africa/Casablanca",
  });
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Casablanca",
  });
const noon = (d: string) => `${d}T12:00:00Z`;

export function CalendarView() {
  const { id, pid } = useParams<{ id: string; pid: string }>();
  const { user, authFetch } = useAuth();
  const [data, setData] = useState<SessionCalendar | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authFetch<SessionCalendar>(`/therapy/prescriptions/${pid}/calendar`)
      .then((d) => !cancelled && setData(d))
      .catch(
        (err) =>
          !cancelled &&
          setError(err instanceof Error ? err.message : t("Erreur.")),
      );
    return () => {
      cancelled = true;
    };
  }, [user, authFetch, pid]);

  if (error) return <Alert>{error}</Alert>;
  if (!data) return <PageSpinner />;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link
          href={`/app/patients/${id}/therapy`}
          className="text-sm font-medium text-ink/55 hover:text-ink"
        >
          {backArrow()} {t("Suivi et objectifs")}
        </Link>
        <Button onClick={() => window.print()}>{t("Imprimer / PDF")}</Button>
      </div>
      {data.sessions.length === 0 && (
        <p className="mb-4 text-sm text-ink/60 print:hidden">
          {t(
            "Aucune séance comptée sur cette prescription pour l’instant : les séances où le patient était présent s’ajoutent ici.",
          )}
        </p>
      )}
      <PrintedCalendar data={data} />
    </>
  );
}

function PrintedCalendar({ data: d }: { data: SessionCalendar }) {
  const p = d.prescription;
  const byId = new Map(d.practitioners.map((u) => [u.id, u]));
  const single = d.practitioners.length === 1 ? d.practitioners[0] : null;
  const contact = [d.clinic.phone, d.clinic.email].filter(Boolean).join(" · ");
  const cover = d.insurance;
  const last = d.sessions.at(-1);
  return (
    <article
      lang="fr"
      dir="ltr"
      className="mx-auto w-full max-w-[210mm] bg-white px-[16mm] py-[18mm] text-[10.5pt] leading-relaxed text-ink shadow-sm ring-1 ring-sand-200 print:max-w-none print:p-0 print:shadow-none print:ring-0"
    >
      <header className="flex items-start justify-between gap-8 border-b-2 border-brand-700 pb-4">
        <div>
          <p className="font-display text-[17pt] font-medium leading-tight text-brand-800">
            {d.clinic.name}
          </p>
          {single && (
            <p className="mt-1 text-[10pt] text-ink/70">
              {single.firstName} {single.lastName}
              {single.professionalTitle && ` — ${single.professionalTitle}`}
              {single.inpe && ` · INPE ${single.inpe}`}
            </p>
          )}
        </div>
        <div className="text-end text-[9pt] leading-snug text-ink/65">
          {d.clinic.address && <p>{d.clinic.address}</p>}
          {d.clinic.city && <p>{d.clinic.city}</p>}
          {contact && <p>{contact}</p>}
        </div>
      </header>

      <h1 className="mt-8 text-center font-display text-[18pt] font-medium">
        Calendrier des séances
      </h1>
      <p className="mt-1 text-center text-[10pt] text-ink/60">
        Prescription du {longDay(noon(p.prescribedOn))} — {p.prescriberName}
        {p.prescriberSpecialty && `, ${p.prescriberSpecialty}`}
      </p>

      <dl className="mt-8 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[10pt]">
        <dt className="text-ink/55">Patient(e)</dt>
        <dd className="font-medium">
          {d.patient.lastName.toUpperCase()} {d.patient.firstName}
          {d.patient.birthDate &&
            `, né(e) le ${longDay(noon(d.patient.birthDate))}`}
        </dd>
        <dt className="text-ink/55">Organisme</dt>
        <dd>
          {cover.scheme
            ? SCHEME_LABELS[cover.scheme] +
              (cover.insurerName ? ` — ${cover.insurerName}` : "")
            : "—"}
        </dd>
        <dt className="text-ink/55">Assuré(e)</dt>
        <dd>
          {cover.insuredName ?? `${d.patient.firstName} ${d.patient.lastName}`}
        </dd>
        <dt className="text-ink/55">N° d’immatriculation</dt>
        <dd>{cover.number ?? "—"}</dd>
        {p.indication && (
          <>
            <dt className="text-ink/55">Indication</dt>
            <dd>{p.indication}</dd>
          </>
        )}
        <dt className="text-ink/55">Séances prescrites</dt>
        <dd>{p.sessionsPrescribed ?? "non précisé"}</dd>
      </dl>

      <table className="mt-8 w-full border-collapse text-[10pt]">
        <thead>
          <tr className="border-b border-ink/30 text-start text-[9pt] uppercase tracking-wide text-ink/55">
            <th className="py-1.5 text-start font-medium">N°</th>
            <th className="py-1.5 text-start font-medium">Date</th>
            <th className="py-1.5 text-start font-medium">Heure</th>
            <th className="py-1.5 text-start font-medium">Durée</th>
            {!single && (
              <th className="py-1.5 text-start font-medium">Praticien</th>
            )}
          </tr>
        </thead>
        <tbody>
          {d.sessions.map((s) => {
            const u = byId.get(s.practitionerId);
            return (
              <tr
                key={s.number}
                className="break-inside-avoid border-b border-sand-200"
              >
                <td className="py-1.5">{s.number}</td>
                <td className="py-1.5 capitalize">{shortDay(s.date)}</td>
                <td className="py-1.5">{time(s.date)}</td>
                <td className="py-1.5">
                  {s.durationMinutes ? `${s.durationMinutes} min` : "—"}
                </td>
                {!single && (
                  <td className="py-1.5">
                    {u
                      ? `${u.firstName} ${u.lastName}${u.inpe ? ` (INPE ${u.inpe})` : ""}`
                      : "—"}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-3 text-[10pt]">
        Total : {d.sessions.length} séance{d.sessions.length > 1 ? "s" : ""}
        {p.sessionsPrescribed !== null &&
          ` sur ${p.sessionsPrescribed} prescrite${p.sessionsPrescribed > 1 ? "s" : ""}`}
        .
      </p>

      <footer className="mt-10 flex break-inside-avoid items-end justify-between gap-8">
        <p className="max-w-[60%] text-[8.5pt] leading-snug text-ink/55">
          À joindre à la feuille de soins, avec l’ordonnance du médecin
          prescripteur.
        </p>
        <div className="w-60 text-[10pt]">
          <p>
            Fait à {d.clinic.city ?? "…"}, le{" "}
            {longDay(last ? last.date : new Date().toISOString())}
          </p>
          <div className="mt-3 h-20 border-b border-dashed border-ink/25" />
          <p className="mt-1 text-[8.5pt] text-ink/45">Signature et cachet</p>
        </div>
      </footer>
    </article>
  );
}
