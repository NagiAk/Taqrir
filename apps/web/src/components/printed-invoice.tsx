"use client";

import type { ReactNode } from "react";
import {
  dayLabel,
  formatMad,
  PAYMENT_METHOD_LABELS,
  SCHEME_LABELS,
  type Invoice,
  type Payment,
} from "@/lib/invoicing";

export type PrintKind =
  | { kind: "invoice" }
  | { kind: "certificate" }
  | { kind: "receipt"; payment: Payment };

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Africa/Casablanca",
  });
const longDay = (d: string) => longDate(`${d}T12:00:00Z`);

export function PrintedInvoice({
  invoice: i,
  doc,
}: {
  invoice: Invoice;
  doc: PrintKind;
}) {
  const practitioner = i.practitioner;
  const contact = [i.clinic.phone, i.clinic.email].filter(Boolean).join(" · ");
  const legal = [
    i.clinic.ice && `ICE : ${i.clinic.ice}`,
    i.clinic.taxId && `IF : ${i.clinic.taxId}`,
    i.clinic.professionalTaxId && `TP : ${i.clinic.professionalTaxId}`,
  ].filter(Boolean);
  const watermark =
    i.status === "draft"
      ? "Brouillon"
      : i.status === "cancelled"
        ? "Annulée"
        : null;
  const madeAt = (date: string) => `Fait à ${i.clinic.city ?? "…"}, le ${date}`;

  return (
    <article
      lang="fr"
      dir="ltr"
      className="relative mx-auto w-full max-w-[210mm] bg-white px-[16mm] py-[18mm] text-[10.5pt] leading-relaxed text-ink shadow-sm ring-1 ring-sand-200 print:max-w-none print:p-0 print:shadow-none print:ring-0"
    >
      {watermark && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden print:fixed"
        >
          <span className="-rotate-30 font-display text-[90pt] font-medium uppercase tracking-widest text-clay-500/10">
            {watermark}
          </span>
        </div>
      )}

      <header className="flex items-start justify-between gap-8 border-b-2 border-brand-700 pb-4">
        <div>
          <p className="font-display text-[17pt] font-medium leading-tight text-brand-800">
            {i.clinic.name}
          </p>
          {practitioner && (
            <p className="mt-1 text-[10pt] text-ink/70">
              {practitioner.firstName} {practitioner.lastName}
              {practitioner.professionalTitle &&
                ` — ${practitioner.professionalTitle}`}
            </p>
          )}
        </div>
        <div className="text-end text-[9pt] leading-snug text-ink/65">
          {i.clinic.address && <p>{i.clinic.address}</p>}
          {i.clinic.city && <p>{i.clinic.city}</p>}
          {contact && <p>{contact}</p>}
        </div>
      </header>

      {doc.kind === "invoice" && <InvoiceBody i={i} />}
      {doc.kind === "receipt" && <ReceiptBody i={i} p={doc.payment} />}
      {doc.kind === "certificate" && <CertificateBody i={i} />}

      <footer className="mt-10 flex break-inside-avoid items-end justify-between gap-8">
        <div className="max-w-[60%] text-[8.5pt] leading-snug text-ink/55">
          {doc.kind === "invoice" && i.clinic.invoiceNote && (
            <p className="whitespace-pre-line">{i.clinic.invoiceNote}</p>
          )}
          {doc.kind === "certificate" && (
            <p>
              À joindre à la feuille de soins de votre organisme d’assurance
              maladie.
            </p>
          )}
          {legal.length > 0 && <p className="mt-1">{legal.join(" · ")}</p>}
        </div>
        <div className="w-60 text-[10pt]">
          <p>
            {madeAt(
              doc.kind === "receipt"
                ? longDay(doc.payment.paidOn)
                : longDate(i.issuedAt ?? i.createdAt),
            )}
          </p>
          <div className="mt-3 h-20 border-b border-dashed border-ink/25" />
          <p className="mt-1 text-[8.5pt] text-ink/45">Signature et cachet</p>
        </div>
      </footer>
    </article>
  );
}

function Title({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mt-8">
      <h1 className="font-display text-[19pt] font-medium leading-tight text-ink">
        {children}
      </h1>
      {sub && <p className="mt-1 text-[10pt] text-ink/60">{sub}</p>}
    </div>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg bg-sand-50 px-5 py-4 text-[10pt] print:[print-color-adjust:exact]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-ink/55">{k}</dt>
          <dd className="font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Lines({ i, withPrices = true }: { i: Invoice; withPrices?: boolean }) {
  return (
    <table className="mt-6 w-full border-collapse text-[10pt]">
      <thead>
        <tr className="border-b border-ink/20 text-start text-[9pt] uppercase tracking-wide text-ink/55">
          <th className="py-2 pe-3 text-start font-medium">Date</th>
          <th className="py-2 pe-3 text-start font-medium">Désignation</th>
          <th className="py-2 pe-3 text-start font-medium">Code</th>
          <th className="py-2 pe-3 text-end font-medium">Qté</th>
          {withPrices && (
            <th className="py-2 pe-3 text-end font-medium">Prix unitaire</th>
          )}
          <th className="py-2 text-end font-medium">Montant</th>
        </tr>
      </thead>
      <tbody>
        {i.lines.map((l) => (
          <tr key={l.id} className="border-b border-sand-200 align-top">
            <td className="py-2 pe-3 whitespace-nowrap">
              {dayLabel(l.performedOn)}
            </td>
            <td className="py-2 pe-3">{l.label}</td>
            <td className="py-2 pe-3 whitespace-nowrap">{l.code ?? "—"}</td>
            <td className="py-2 pe-3 text-end">{l.quantity}</td>
            {withPrices && (
              <td className="py-2 pe-3 text-end whitespace-nowrap">
                {formatMad(l.unitCents)}
              </td>
            )}
            <td className="py-2 text-end whitespace-nowrap">
              {formatMad(l.totalCents)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Totals({ rows }: { rows: [string, number, boolean?][] }) {
  return (
    <div className="mt-4 flex justify-end">
      <dl className="w-72 text-[10.5pt]">
        {rows.map(([k, v, strong]) => (
          <div
            key={k}
            className={`flex justify-between py-1 ${strong ? "border-t border-ink/30 font-semibold" : ""}`}
          >
            <dt>{k}</dt>
            <dd>{formatMad(v)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function InvoiceBody({ i }: { i: Invoice }) {
  const paid = i.payments.filter((p) => !p.cancelledAt);
  return (
    <>
      <Title sub={i.issuedAt ? `Date : ${longDate(i.issuedAt)}` : "Non émise"}>
        Facture {i.number ? `N° ${i.number}` : ""}
      </Title>
      <Facts
        rows={[
          ["Patient", i.patient.name ?? "—"],
          ...(i.payerName
            ? ([["Facturé à", i.payerName]] as [string, string][])
            : []),
        ]}
      />
      <Lines i={i} />
      <Totals
        rows={[
          ["Total à payer", i.totalCents, true],
          ...(paid.length && i.status === "issued"
            ? ([
                ["Déjà réglé", i.paidCents],
                ["Reste à payer", i.balanceCents, true],
              ] as [string, number, boolean?][])
            : []),
        ]}
      />
      <p className="mt-6 text-[10pt]">
        Arrêtée la présente facture à la somme de :{" "}
        <span className="font-medium">{i.totalInWords}</span>.
      </p>
      {i.status === "cancelled" && (
        <p className="mt-3 text-[10pt] text-clay-500">
          Facture annulée{i.cancelledAt && ` le ${longDate(i.cancelledAt)}`}
          {i.cancelReason && ` : ${i.cancelReason}`}.
        </p>
      )}
    </>
  );
}

function ReceiptBody({ i, p }: { i: Invoice; p: Payment }) {
  const upTo = i.payments.slice(
    0,
    i.payments.findIndex((x) => x.id === p.id) + 1,
  );
  const paidSoFar = upTo
    .filter((x) => !x.cancelledAt)
    .reduce((s, x) => s + x.amountCents, 0);
  const from = i.payerName ?? i.patient.name ?? "—";
  return (
    <>
      <Title sub={`Date : ${longDay(p.paidOn)}`}>
        Reçu N° {p.receiptNumber}
      </Title>
      <p className="mt-8 text-[11pt] leading-loose">
        Reçu de <span className="font-medium">{from}</span> la somme de{" "}
        <span className="font-medium">{formatMad(p.amountCents)}</span> (
        {p.amountInWords}), par {PAYMENT_METHOD_LABELS[p.method].toLowerCase()}
        {p.reference && ` (${p.reference})`}, en règlement de la facture N°{" "}
        {i.number}
        {i.payerName &&
          i.patient.name &&
          ` pour les soins de ${i.patient.name}`}
        .
      </p>
      {p.cancelledAt && (
        <p className="mt-3 text-[10pt] text-clay-500">
          Paiement annulé le {longDate(p.cancelledAt)}.
        </p>
      )}
      {!p.cancelledAt && (
        <Totals
          rows={[
            ["Montant de la facture", i.totalCents],
            ["Total réglé avec ce reçu", paidSoFar],
            ["Reste à payer", i.totalCents - paidSoFar, true],
          ]}
        />
      )}
    </>
  );
}

function CertificateBody({ i }: { i: Invoice }) {
  const pr = i.practitioner;
  const cover = i.insurance;
  const settled = i.balanceCents === 0 && i.paidCents > 0;
  return (
    <>
      <Title sub={i.number ? `Facture N° ${i.number}` : undefined}>
        Attestation de soins
      </Title>
      <p className="mt-6 text-[10.5pt] leading-relaxed">
        Je soussigné(e){" "}
        <span className="font-medium">
          {pr ? `${pr.firstName} ${pr.lastName}` : "…"}
        </span>
        {pr?.professionalTitle && `, ${pr.professionalTitle}`}
        {pr?.inpe && `, INPE ${pr.inpe}`}, atteste avoir dispensé les soins
        ci-dessous à{" "}
        <span className="font-medium">{i.patient.name ?? "…"}</span>
        {i.patient.birthDate && `, né(e) le ${dayLabel(i.patient.birthDate)}`}.
      </p>
      <Facts
        rows={[
          [
            "Organisme",
            cover?.scheme
              ? SCHEME_LABELS[cover.scheme] +
                (cover.insurerName ? ` — ${cover.insurerName}` : "")
              : "—",
          ],
          ["Assuré(e)", cover?.insuredName ?? i.patient.name ?? "—"],
          ["N° d’immatriculation", cover?.number ?? "—"],
        ]}
      />
      <Lines i={i} withPrices={false} />
      <Totals
        rows={[
          ["Montant total des soins", i.totalCents, true],
          ["Montant réglé", i.paidCents],
        ]}
      />
      <p className="mt-6 text-[10pt]">
        {settled
          ? `Honoraires intégralement acquittés : ${i.totalInWords.toLowerCase()}.`
          : "Honoraires non intégralement réglés à la date de cette attestation."}
      </p>
    </>
  );
}
