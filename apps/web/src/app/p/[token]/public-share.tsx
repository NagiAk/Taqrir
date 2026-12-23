"use client";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ReportDocData } from "@/components/printed-report";
import { Alert, Button, PageSpinner, TextField } from "@/components/ui";
import { ApiError, apiFetch } from "@/lib/api";
import {
  FAMILY_CONSENTS,
  type PublicConsent,
  type PublicExercises,
  type PublicPeek,
  type PublicReport,
} from "@/lib/shares";
import { ExercisesView } from "./public-exercises";

// Brings the rich-text code with it: consents and exercises do without.
const PrintedReport = dynamic(
  () => import("@/components/printed-report").then((m) => m.PrintedReport),
  { loading: () => <PageSpinner /> },
);

type UiLang = "fr" | "ar";

const UI = {
  fr: {
    from: (clinic: string) => `${clinic} vous a envoyé`,
    report: "un compte rendu",
    consent: "des consentements à signer",
    exercises: "des exercices à faire à la maison",
    birthLabel: "Date de naissance du patient",
    birthHint:
      "Pour protéger le document, saisissez la date de naissance de la personne suivie.",
    open: "Ouvrir",
    expired: "Ce lien a expiré. Demandez-en un nouveau au cabinet.",
    revoked: "Ce lien a été retiré par le cabinet.",
    locked:
      "Trop d’essais : ce lien est bloqué. Demandez-en un nouveau au cabinet.",
    signedAlready: "Ces consentements ont déjà été signés. Merci.",
    notFound: "Lien introuvable. Vérifiez qu’il est complet.",
    word: "Télécharger en Word",
    pdf: "Imprimer / PDF",
    forPatient: (name: string) => `Consentements pour ${name}`,
    intro: (clinic: string) => `${clinic} vous demande votre accord pour :`,
    withdraw:
      "Vous pouvez retirer chaque accord à tout moment en contactant le cabinet.",
    signer: "Votre nom complet",
    signHere: "Signez dans le cadre",
    clear: "Effacer",
    accept: "J’ai lu et j’accepte les points ci-dessus.",
    sign: "Signer",
    needSignature: "Signez dans le cadre avant de valider.",
    thanks:
      "Merci, votre signature est enregistrée. Le cabinet en est informé.",
    until: (d: string) => `Lien valable jusqu’au ${d}.`,
  },
  ar: {
    from: (clinic: string) => `أرسل لكم ${clinic}`,
    report: "تقريراً",
    consent: "موافقات للتوقيع",
    exercises: "تمارين للقيام بها في البيت",
    birthLabel: "تاريخ ازدياد المريض(ة)",
    birthHint: "لحماية الوثيقة، أدخلوا تاريخ ازدياد الشخص المتابَع.",
    open: "فتح",
    expired: "انتهت صلاحية هذا الرابط. اطلبوا رابطاً جديداً من المركز.",
    revoked: "قام المركز بإلغاء هذا الرابط.",
    locked: "محاولات كثيرة: تم حظر هذا الرابط. اطلبوا رابطاً جديداً من المركز.",
    signedAlready: "تم توقيع هذه الموافقات من قبل. شكراً.",
    notFound: "الرابط غير موجود. تأكدوا من أنه كامل.",
    word: "تحميل بصيغة Word",
    pdf: "طباعة / PDF",
    forPatient: (name: string) => `موافقات بخصوص ${name}`,
    intro: (clinic: string) => `يطلب ${clinic} موافقتكم على:`,
    withdraw: "يمكنكم سحب أي موافقة في أي وقت بالاتصال بالمركز.",
    signer: "الاسم الكامل",
    signHere: "وقّعوا داخل الإطار",
    clear: "مسح",
    accept: "قرأت النقاط أعلاه وأوافق عليها.",
    sign: "توقيع",
    needSignature: "وقّعوا داخل الإطار قبل التأكيد.",
    thanks: "شكراً، تم تسجيل توقيعكم وإخبار المركز.",
    until: (d: string) => `الرابط صالح إلى غاية ${d}.`,
  },
};

export function PublicShare() {
  const { token } = useParams<{ token: string }>();
  const [lang, setLang] = useState<UiLang>("fr");
  const [peek, setPeek] = useState<PublicPeek | "not_found" | null>(null);
  const [birthDate, setBirthDate] = useState("");
  const [content, setContent] = useState<
    PublicReport | PublicConsent | PublicExercises | null
  >(null);
  const [blocked, setBlocked] = useState<
    "expired" | "revoked" | "locked" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const T = UI[lang];

  useEffect(() => {
    let cancelled = false;
    apiFetch<PublicPeek>(`/public/shares/${encodeURIComponent(token)}`)
      .then((p) => !cancelled && setPeek(p))
      .catch(() => !cancelled && setPeek("not_found"));
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function open(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setContent(
        await apiFetch<PublicReport | PublicConsent | PublicExercises>(
          `/public/shares/${encodeURIComponent(token)}/open`,
          { method: "POST", body: { birthDate } },
        ),
      );
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === "locked" ||
          err.code === "expired" ||
          err.code === "revoked")
      )
        setBlocked(err.code);
      else setError(err instanceof Error ? err.message : "Erreur.");
    } finally {
      setBusy(false);
    }
  }

  if (!peek) return <PageSpinner />;

  const status =
    blocked ??
    (peek === "not_found"
      ? null
      : peek.status === "active"
        ? null
        : peek.status);
  const shell = (children: React.ReactNode, wide = false) => (
    <div
      dir={lang === "ar" ? "rtl" : "ltr"}
      className="min-h-screen bg-sand-50 px-4 py-8 print:bg-white print:p-0"
    >
      <div className={`mx-auto ${wide ? "max-w-[230mm]" : "max-w-md"}`}>
        <div className="mb-6 flex items-center justify-between print:hidden">
          <span className="font-display text-xl font-medium text-brand-800">
            Taqrir
          </span>
          <button
            type="button"
            onClick={() => setLang(lang === "fr" ? "ar" : "fr")}
            className="rounded-lg px-2.5 py-1 text-sm font-medium text-ink/60 hover:bg-sand-100"
          >
            {lang === "fr" ? "العربية" : "Français"}
          </button>
        </div>
        {children}
      </div>
    </div>
  );

  if (peek === "not_found") return shell(<Alert>{T.notFound}</Alert>);
  if (status) {
    const text =
      status === "signed"
        ? T.signedAlready
        : status === "locked"
          ? T.locked
          : status === "revoked"
            ? T.revoked
            : T.expired;
    return shell(
      <div className="rounded-2xl bg-white p-6 text-[15px] text-ink shadow-sm ring-1 ring-sand-200">
        {text}
      </div>,
    );
  }

  if (content?.type === "report")
    return shell(<ReportView report={content} T={T} />, true);
  if (content?.type === "exercises")
    return shell(
      <ExercisesView
        token={token}
        birthDate={birthDate}
        initial={content}
        lang={lang}
      />,
    );
  if (content?.type === "consent")
    return shell(
      <ConsentView
        token={token}
        birthDate={birthDate}
        request={content}
        lang={lang}
      />,
    );

  const until = new Date(peek.expiresAt).toLocaleDateString(
    lang === "ar" ? "ar-MA" : "fr-FR",
    { day: "numeric", month: "long" },
  );
  return shell(
    <form
      onSubmit={open}
      className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-sand-200"
    >
      <p className="text-[15px] text-ink/70">{T.from(peek.clinic)}</p>
      <h1 className="mt-1 font-display text-2xl font-medium text-ink">
        {peek.kind === "report"
          ? T.report
          : peek.kind === "exercises"
            ? T.exercises
            : T.consent}
      </h1>
      <p className="mt-4 text-[14px] leading-relaxed text-ink/65">
        {T.birthHint}
      </p>
      <div className="mt-4">
        <TextField
          label={T.birthLabel}
          type="date"
          required
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
          max={new Date().toISOString().slice(0, 10)}
        />
      </div>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      <Button type="submit" className="mt-5 w-full" loading={busy}>
        {T.open}
      </Button>
      <p className="mt-4 text-center text-[12px] text-ink/45">
        {T.until(until)}
      </p>
    </form>,
  );
}

function ReportView({
  report,
  T,
}: {
  report: PublicReport;
  T: (typeof UI)["fr"];
}) {
  const [busy, setBusy] = useState(false);
  const data: ReportDocData = {
    language: report.language,
    finalized: true,
    madeAt: report.finalizedAt ?? report.updatedAt,
    clinic: report.clinic,
    signer: report.signer,
    patient: report.patient,
    session: report.session,
    sections: report.sections,
  };
  return (
    <>
      <div className="mb-4 flex flex-wrap justify-end gap-2 print:hidden">
        <Button
          variant="secondary"
          loading={busy}
          onClick={() => {
            setBusy(true);
            void import("@/components/printed-report")
              .then((m) => m.downloadReportWord(data))
              .finally(() => setBusy(false));
          }}
        >
          {T.word}
        </Button>
        <Button onClick={() => window.print()}>{T.pdf}</Button>
      </div>
      <PrintedReport data={data} />
    </>
  );
}

function ConsentView({
  token,
  birthDate,
  request,
  lang,
}: {
  token: string;
  birthDate: string;
  request: PublicConsent;
  lang: UiLang;
}) {
  const T = UI[lang];
  const [signerName, setSignerName] = useState(
    request.recipient?.fullName ?? "",
  );
  const [accept, setAccept] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!signature) return setError(T.needSignature);
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/public/shares/${encodeURIComponent(token)}/sign`, {
        method: "POST",
        body: { birthDate, signerName, accept: true, signature },
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur.");
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="rounded-2xl bg-white p-6 text-[15px] text-ink shadow-sm ring-1 ring-sand-200">
        {T.thanks}
      </div>
    );

  return (
    <form
      onSubmit={submit}
      className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-sand-200"
    >
      <h1 className="font-display text-2xl font-medium text-ink">
        {T.forPatient(
          `${request.patient.firstName} ${request.patient.lastName}`,
        )}
      </h1>
      <p className="mt-3 text-[14px] text-ink/70">
        {T.intro(request.clinic.name)}
      </p>
      <ul className="mt-4 space-y-4">
        {request.types.map((t) => (
          <li key={t} className="rounded-xl bg-sand-50 p-4">
            <p className="font-medium text-ink">
              {FAMILY_CONSENTS[t][lang].title}
            </p>
            <p className="mt-1 text-[14px] leading-relaxed text-ink/75">
              {FAMILY_CONSENTS[t][lang].body}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[13px] text-ink/60">{T.withdraw}</p>
      <div className="mt-5">
        <TextField
          label={T.signer}
          required
          minLength={3}
          maxLength={160}
          value={signerName}
          onChange={(e) => setSignerName(e.target.value)}
        />
      </div>
      <SignaturePad
        label={T.signHere}
        clearLabel={T.clear}
        onChange={setSignature}
      />
      <label className="mt-4 flex items-start gap-2.5 text-[14px] text-ink">
        <input
          type="checkbox"
          required
          checked={accept}
          onChange={(e) => setAccept(e.target.checked)}
          className="mt-1 size-4 accent-brand-700"
        />
        {T.accept}
      </label>
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
      <Button
        type="submit"
        className="mt-5 w-full"
        loading={busy}
        disabled={!accept}
      >
        {T.sign}
      </Button>
    </form>
  );
}

function SignaturePad({
  label,
  clearLabel,
  onChange,
}: {
  label: string;
  clearLabel: string;
  onChange: (png: string | null) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const drawn = useRef(false);

  useEffect(() => {
    const c = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    const ctx = c.getContext("2d")!;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1c2b29";
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  return (
    <div className="mt-4">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-sm font-medium text-ink">{label}</span>
        <button
          type="button"
          className="text-[13px] font-medium text-brand-700 hover:underline"
          onClick={() => {
            const c = canvas.current!;
            c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
            drawn.current = false;
            onChange(null);
          }}
        >
          {clearLabel}
        </button>
      </div>
      <canvas
        ref={canvas}
        aria-label={label}
        className="h-36 w-full touch-none rounded-xl border border-dashed border-ink/25 bg-white"
        onPointerDown={(e) => {
          drawing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          const ctx = e.currentTarget.getContext("2d")!;
          const [x, y] = point(e);
          ctx.beginPath();
          ctx.moveTo(x, y);
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = e.currentTarget.getContext("2d")!;
          const [x, y] = point(e);
          ctx.lineTo(x, y);
          ctx.stroke();
          drawn.current = true;
        }}
        onPointerUp={(e) => {
          drawing.current = false;
          if (drawn.current) onChange(e.currentTarget.toDataURL("image/png"));
        }}
      />
    </div>
  );
}
