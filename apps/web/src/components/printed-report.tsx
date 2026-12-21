"use client";

import { richTextToHtml } from "@/components/rich-text/render";
import type { Lang, RichDoc, SessionKind } from "@/lib/api";

/** Document wording in the report's language (Darija reports use Arabic labels). */
type DocLang = "fr" | "ar" | "en";
const docLang = (l: Lang): DocLang =>
  l === "ar" || l === "ary" ? "ar" : l === "en" ? "en" : "fr";

const TEXT: Record<
  DocLang,
  {
    locale: string;
    title: string;
    patient: string;
    born: string;
    age: (n: number) => string;
    session: string;
    languages: string;
    kinds: Record<SessionKind, string>;
    langNames: Record<Lang, string>;
    madeAt: (city: string | null, date: string) => string;
    signature: string;
    confidential: string;
    draft: string;
  }
> = {
  fr: {
    locale: "fr-MA",
    title: "Compte rendu",
    patient: "Patient",
    born: "Né(e) le",
    age: (n) => (n < 2 ? `${n} an` : `${n} ans`),
    session: "Séance",
    languages: "Langues de la séance",
    kinds: {
      initial_assessment: "Bilan initial",
      follow_up: "Séance de suivi",
      reassessment: "Bilan de renouvellement",
    },
    langNames: {
      ary: "darija",
      fr: "français",
      ar: "arabe",
      zgh: "amazigh",
      en: "anglais",
    },
    madeAt: (city, date) =>
      city ? `Fait à ${city}, le ${date}` : `Fait le ${date}`,
    signature: "Signature",
    confidential: "Document confidentiel, couvert par le secret professionnel.",
    draft: "Brouillon",
  },
  ar: {
    locale: "ar-MA",
    title: "تقرير",
    patient: "المريض(ة)",
    born: "تاريخ الازدياد",
    age: (n) => `${n} سنوات`,
    session: "الحصة",
    languages: "لغات الحصة",
    kinds: {
      initial_assessment: "تقييم أولي",
      follow_up: "حصة متابعة",
      reassessment: "إعادة تقييم",
    },
    langNames: {
      ary: "الدارجة",
      fr: "الفرنسية",
      ar: "العربية",
      zgh: "الأمازيغية",
      en: "الإنجليزية",
    },
    madeAt: (city, date) =>
      city ? `حرر ب${city} في ${date}` : `حرر في ${date}`,
    signature: "التوقيع",
    confidential: "وثيقة سرية، مشمولة بالسر المهني.",
    draft: "مسودة",
  },
  en: {
    locale: "en-GB",
    title: "Report",
    patient: "Patient",
    born: "Date of birth",
    age: (n) => `${n} years old`,
    session: "Session",
    languages: "Session languages",
    kinds: {
      initial_assessment: "Initial assessment",
      follow_up: "Follow-up session",
      reassessment: "Reassessment",
    },
    langNames: {
      ary: "Darija",
      fr: "French",
      ar: "Arabic",
      zgh: "Amazigh",
      en: "English",
    },
    madeAt: (city, date) => (city ? `${city}, ${date}` : date),
    signature: "Signature",
    confidential: "Confidential document, covered by professional secrecy.",
    draft: "Draft",
  },
};

export type ReportDocData = {
  language: Lang;
  finalized: boolean;
  madeAt: string;
  clinic: {
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
  };
  signer: {
    firstName: string;
    lastName: string;
    professionalTitle: string | null;
  } | null;
  patient: { firstName: string; lastName: string; birthDate: string | null };
  session: {
    kind: SessionKind;
    templateTitle: string;
    date: string;
    spokenLanguages: Lang[];
  };
  sections: { key: string; title: string; doc: RichDoc }[];
};

function ageFrom(birthDate: string | null): number | null {
  if (!birthDate) return null;
  const b = new Date(`${birthDate}T00:00:00`);
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  if (
    now.getMonth() < b.getMonth() ||
    (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())
  )
    age--;
  return age;
}

function wording(d: ReportDocData) {
  const lang = docLang(d.language);
  const T = TEXT[lang];
  const rtl = lang === "ar";
  const date = (iso: string) =>
    new Intl.DateTimeFormat(T.locale, {
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(new Date(iso));
  const birth = d.patient.birthDate
    ? new Intl.DateTimeFormat(T.locale, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(`${d.patient.birthDate}T00:00:00Z`))
    : null;
  const age = ageFrom(d.patient.birthDate);
  return {
    lang,
    T,
    rtl,
    date,
    birth,
    age,
    contact: [d.clinic.phone, d.clinic.email].filter(Boolean).join(" · "),
    patientLine: `${d.patient.firstName} ${d.patient.lastName}${age !== null ? ` · ${T.age(age)}` : ""}`,
    languages: d.session.spokenLanguages
      .map((l) => T.langNames[l])
      .join(rtl ? "، " : ", "),
  };
}

export async function downloadReportWord(d: ReportDocData) {
  const { T, rtl, lang, date, birth, contact, patientLine, languages } =
    wording(d);
  const { reportToDocx } = await import("@/components/rich-text/to-docx");
  const signer = d.signer;
  const blob = await reportToDocx({
    rtl,
    langTag: lang === "ar" ? "ar-MA" : lang === "en" ? "en-GB" : "fr-FR",
    title: `${T.title} — ${T.kinds[d.session.kind]}`,
    subtitle: d.session.templateTitle,
    draftLabel: d.finalized ? null : T.draft,
    letterhead: {
      name: d.clinic.name,
      signer: signer
        ? `${signer.firstName} ${signer.lastName}${signer.professionalTitle ? ` — ${signer.professionalTitle}` : ""}`
        : null,
      lines: [d.clinic.address, d.clinic.city, contact].filter(
        (l): l is string => !!l,
      ),
    },
    facts: [
      [T.patient, patientLine],
      ...(birth ? [[T.born, birth] as [string, string]] : []),
      [T.session, date(d.session.date)],
      [T.languages, languages],
    ],
    sections: d.sections.map((s) => ({ title: s.title, doc: s.doc })),
    closing: {
      place: T.madeAt(d.clinic.city, date(d.madeAt)),
      signer: signer ? `${signer.firstName} ${signer.lastName}` : null,
      signerTitle: signer?.professionalTitle ?? null,
      signatureLabel: T.signature,
    },
    confidential: T.confidential,
  });
  const day = new Date().toISOString().slice(0, 10);
  const name = `${T.title} ${d.patient.firstName} ${d.patient.lastName} ${day}`
    .replace(/[\\/:*?"<>|]+/g, "")
    .trim();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.docx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PrintedReport({ data: d }: { data: ReportDocData }) {
  const { T, rtl, date, birth, age, contact, languages } = wording(d);
  const signer = d.signer;
  return (
    <article
      dir={rtl ? "rtl" : "ltr"}
      lang={d.language === "ary" ? "ar" : d.language}
      className={`relative mx-auto w-full max-w-[210mm] bg-white px-[16mm] py-[18mm] text-[10.5pt] leading-relaxed text-ink shadow-sm ring-1 ring-sand-200 print:max-w-none print:p-0 print:shadow-none print:ring-0`}
      style={
        rtl
          ? {
              fontFamily:
                "'Noto Naskh Arabic', 'Geeza Pro', Tahoma, sans-serif",
            }
          : undefined
      }
    >
      {!d.finalized && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden print:fixed"
        >
          <span className="-rotate-30 font-display text-[90pt] font-medium uppercase tracking-widest text-clay-500/10">
            {T.draft}
          </span>
        </div>
      )}

      <header className="flex items-start justify-between gap-8 border-b-2 border-brand-700 pb-4">
        <div>
          <p
            dir="auto"
            className="font-display text-[17pt] font-medium leading-tight text-brand-800"
          >
            {d.clinic.name}
          </p>
          {signer && (
            <p dir="auto" className="mt-1 text-[10pt] text-ink/70">
              {signer.firstName} {signer.lastName}
              {signer.professionalTitle && ` — ${signer.professionalTitle}`}
            </p>
          )}
        </div>
        <div className="text-end text-[9pt] leading-snug text-ink/65">
          {d.clinic.address && <p dir="auto">{d.clinic.address}</p>}
          {d.clinic.city && <p dir="auto">{d.clinic.city}</p>}
          {contact && <p dir="ltr">{contact}</p>}
        </div>
      </header>

      <h1 className="mt-8 font-display text-[19pt] font-medium leading-tight text-ink">
        {T.title} — {T.kinds[d.session.kind]}
      </h1>
      <p className="mt-1 text-[10pt] text-ink/60">{d.session.templateTitle}</p>

      <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 rounded-lg bg-sand-50 px-5 py-4 text-[10pt] print:bg-sand-50 print:[print-color-adjust:exact]">
        <dt className="text-ink/55">{T.patient}</dt>
        <dd className="font-medium">
          <bdi>
            {d.patient.firstName} {d.patient.lastName}
          </bdi>
          {age !== null && (
            <span className="font-normal text-ink/60"> · {T.age(age)}</span>
          )}
        </dd>
        {birth && (
          <>
            <dt className="text-ink/55">{T.born}</dt>
            <dd>{birth}</dd>
          </>
        )}
        <dt className="text-ink/55">{T.session}</dt>
        <dd>{date(d.session.date)}</dd>
        <dt className="text-ink/55">{T.languages}</dt>
        <dd>{languages}</dd>
      </dl>

      <div className="mt-8 space-y-6">
        {d.sections.map((s) => (
          <section key={s.key} className="break-inside-avoid-page">
            <h2 className="font-display text-[12.5pt] font-medium text-brand-800">
              {s.title}
            </h2>
            <div
              className="rich-text rich-text-print mt-1.5 text-justify"
              dangerouslySetInnerHTML={{ __html: richTextToHtml(s.doc) }}
            />
          </section>
        ))}
      </div>

      <footer className="mt-12 flex break-inside-avoid justify-end">
        <div className="w-64 text-[10pt]">
          <p>{T.madeAt(d.clinic.city, date(d.madeAt))}</p>
          {signer && (
            <p className="mt-3 font-medium">
              <bdi>
                {signer.firstName} {signer.lastName}
              </bdi>
              {signer.professionalTitle && (
                <span className="block font-normal text-ink/65">
                  {signer.professionalTitle}
                </span>
              )}
            </p>
          )}
          <div className="mt-3 h-20 border-b border-dashed border-ink/25" />
          <p className="mt-1 text-[8.5pt] text-ink/45">{T.signature}</p>
        </div>
      </footer>

      <p className="mt-10 border-t border-sand-200 pt-3 text-center text-[8pt] text-ink/45">
        {T.confidential}
      </p>
    </article>
  );
}
