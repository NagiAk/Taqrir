"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Alert, Button, Card, PageSpinner, SelectField } from "@/components/ui";
import type { Organization } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/labels";
import { RETENTION_CHOICES, type RetentionReview } from "@/lib/privacy";

import { t } from "@/lib/i18n";
import { ExportCard } from "./export-card";
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function PrivacySettings() {
  const { org, authFetch } = useAuth();
  const [review, setReview] = useState<RetentionReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const manager = org?.role === "owner" || org?.role === "admin";

  useEffect(() => {
    if (!manager) return;
    let cancelled = false;
    authFetch<RetentionReview>("/privacy/retention")
      .then((r) => !cancelled && setReview(r))
      .catch((err) => !cancelled && setError(errorText(err)));
    return () => {
      cancelled = true;
    };
  }, [manager, authFetch, org?.retentionYears]);

  if (!org) return <PageSpinner />;

  return (
    <>
      <Link
        href="/app/settings"
        className="text-sm font-medium text-ink/55 hover:text-ink print:hidden"
      >
        {t("← Réglages")}
      </Link>
      <h1 className="mt-4 font-display text-4xl font-medium tracking-tight text-ink print:hidden">
        {t("Protection des données")}
      </h1>
      <p className="mt-2 max-w-2xl text-ink/60 print:hidden">
        {t(
          "Loi 09-08 et CNDP. Le cabinet est responsable du traitement des données de ses patients ; Taqrir les traite pour son compte. Cette page vous aide, sans remplacer l’avis d’un juriste.",
        )}
      </p>
      {!manager ? (
        <div className="mt-8">
          <Alert>{t("Réservé aux responsables du cabinet.")}</Alert>
        </div>
      ) : (
        <div className="mt-8 space-y-6">
          {error && <Alert>{error}</Alert>}
          <div className="grid items-start gap-6 lg:grid-cols-2 print:hidden">
            <RetentionCard org={org} />
            <ReviewCard review={review} />
          </div>
          <RightsCard />
          <DeclarationCard org={org} />
          <div className="print:hidden">
            <ExportCard />
          </div>
        </div>
      )}
    </>
  );
}

function RetentionCard({ org }: { org: Organization }) {
  const { authFetch, reloadUser } = useAuth();
  const [years, setYears] = useState(
    org.retentionYears ? String(org.retentionYears) : "",
  );
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      await authFetch("/organizations/current", {
        method: "PATCH",
        body: { retentionYears: years ? Number(years) : null },
      });
      await reloadUser();
      setSaved(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={t("Durée de conservation")}>
      <p className="text-[13px] leading-relaxed text-ink/65">
        {t(
          "Les données ne doivent pas être gardées plus longtemps que nécessaire. La loi ne fixe pas de durée chiffrée pour ces dossiers : choisissez-la (par exemple avec votre association professionnelle) et reportez-la dans votre déclaration. Elle compte à partir de la dernière activité du dossier.",
        )}
      </p>
      <div className="mt-4 flex items-end gap-3">
        <div className="w-56">
          <SelectField
            label={t("Après la dernière activité")}
            value={years}
            onChange={(e) => {
              setYears(e.target.value);
              setSaved(false);
            }}
          >
            <option value="">{t("Non définie")}</option>
            {RETENTION_CHOICES.map((y) => (
              <option key={y} value={y}>
                {y} {t("ans")}
              </option>
            ))}
          </SelectField>
        </div>
        <Button
          className="h-11"
          loading={busy}
          onClick={save}
          disabled={
            years === (org.retentionYears ? String(org.retentionYears) : "")
          }
        >
          {t("Enregistrer")}
        </Button>
      </div>
      {saved && (
        <p className="mt-2 text-[13px] text-brand-700">{t("Enregistré.")}</p>
      )}
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
    </Card>
  );
}

function ReviewCard({ review }: { review: RetentionReview | null }) {
  return (
    <Card title={t("Dossiers à revoir")}>
      {!review ? (
        <p className="text-[13px] text-ink/50">{t("Chargement…")}</p>
      ) : !review.retentionYears ? (
        <p className="text-[13px] text-ink/60">
          {t("Choisissez d’abord une durée de conservation.")}
        </p>
      ) : review.due.length === 0 ? (
        <p className="text-[13px] text-ink/60">
          {t("Aucun dossier sans activité depuis plus de")}{" "}
          {review.retentionYears} {t("ans.")}
        </p>
      ) : (
        <>
          <p className="text-[13px] leading-relaxed text-ink/65">
            {t("Sans activité depuis plus de")} {review.retentionYears}{" "}
            {t(
              "ans. Pour chacun : archivez puis supprimez-le depuis la fiche (encadré « Données personnelles »), ou gardez-le si une raison le justifie.",
            )}
          </p>
          <ul className="mt-3 divide-y divide-sand-100 text-[14px]">
            {review.due.map((p) => (
              <li
                key={p.id}
                className="flex items-center justify-between gap-3 py-2"
              >
                <Link
                  href={`/app/patients/${p.id}`}
                  className="font-medium text-brand-700 hover:underline"
                >
                  {p.firstName} {p.lastName}
                </Link>
                <span className="text-[12px] text-ink/50">
                  {p.archived ? t("archivé · ") : ""}
                  {t("dernière activité le")} {formatDate(p.lastActivityAt)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function RightsCard() {
  return (
    <Card title={t("Demandes des patients")}>
      <ul className="grid gap-3 text-[13px] leading-relaxed text-ink/70 sm:grid-cols-2 print:hidden">
        <li>
          <strong className="text-ink">
            {t("Copie du dossier (droit d’accès).")}
          </strong>{" "}
          {t(
            "Fiche du patient → « Exporter le dossier ». Remettez le fichier au patient ou à ses parents, après avoir vérifié leur identité.",
          )}
        </li>
        <li>
          <strong className="text-ink">
            {t("Correction (rectification).")}
          </strong>{" "}
          {t(
            "Fiche du patient → « Modifier » ; un compte rendu finalisé se rouvre puis se finalise à nouveau.",
          )}
        </li>
        <li>
          <strong className="text-ink">
            {t("Retrait d’un consentement.")}
          </strong>{" "}
          {t(
            "Encadré « Consentements » de la fiche. L’IA ou l’enregistrement audio s’arrêtent pour ce patient.",
          )}
        </li>
        <li>
          <strong className="text-ink">{t("Suppression (opposition).")}</strong>{" "}
          {t(
            "Archivez le dossier, puis « Supprimer définitivement » (responsables du cabinet). Irréversible ; la trace reste dans le journal d’audit.",
          )}
        </li>
        <li>
          <strong className="text-ink">
            {t("Qui a consulté le dossier.")}
          </strong>{" "}
          {t("Fiche du patient → « Journal des accès ».")}
        </li>
      </ul>
    </Card>
  );
}

function declarationText(
  org: Organization,
): { title: string; lines: string[] }[] {
  const todo = (what: string) => `[À compléter : ${what}]`;
  const address = [org.address, org.city].filter(Boolean).join(", ");
  return [
    {
      title: "1. Responsable du traitement",
      lines: [
        `${org.name}${address ? `, ${address}` : ` — ${todo("adresse")}`}.`,
        `Contact pour les demandes des patients : ${org.email ?? todo("e-mail")}${org.phone ? `, ${org.phone}` : ""}.`,
        `Représentant légal : ${todo("nom et fonction")}. Identifiants (ICE, IF, n° d’autorisation d’exercice) : ${todo("numéros")}.`,
      ],
    },
    {
      title: "2. Finalité",
      lines: [
        "Tenue du dossier des patients du cabinet : bilans, comptes rendus, suivi des séances, rendez-vous et rappels, correspondance avec les familles, l’école et les organismes d’assurance maladie.",
      ],
    },
    {
      title: "3. Personnes concernées",
      lines: [
        "Patients du cabinet (dont des mineurs), leurs parents ou représentants légaux, et les membres du cabinet.",
      ],
    },
    {
      title: "4. Données traitées",
      lines: [
        "Identité : nom, prénom, date de naissance, sexe, langue.",
        "Coordonnées : téléphone et e-mail du patient et des parents.",
        "Données de santé (données sensibles) : motif de consultation, réponses aux bilans, scores aux tests, comptes rendus, objectifs et notes de séance.",
        "Enregistrements audio des séances et leur transcription, seulement avec le consentement spécifique.",
        "Consentements recueillis (type, date, qui l’a donné, forme).",
      ],
    },
    {
      title: "5. Base légale et consentement",
      lines: [
        "Consentement exprès du patient ou de son représentant légal, recueilli avant la première séance et enregistré dans le dossier. Consentements distincts pour l’enregistrement audio et pour l’aide de l’intelligence artificielle ; chacun peut être retiré à tout moment.",
      ],
    },
    {
      title: "6. Destinataires",
      lines: [
        "Les membres du cabinet, selon leur rôle (praticien, assistant, responsable) et, le cas échéant, leur catégorie (ex. orthophonie / psychologie).",
        `Sous-traitant : Taqrir (logiciel), hébergé chez ${todo("hébergeur et pays des serveurs")}.`,
        "Rappels de rendez-vous : prénom, nom du cabinet, date et heure envoyés par SMS ou WhatsApp au numéro du patient ou d’un parent, sans le motif de la visite. Prestataire : " +
          todo("opérateur SMS / Meta WhatsApp") +
          ".",
        "Aide à la rédaction par IA (si le cabinet l’utilise) : Anthropic PBC, États-Unis. Seulement pour les patients ayant donné ce consentement ; les noms du patient et de ses parents, les téléphones et les e-mails sont remplacés avant l’envoi, et le praticien relit chaque texte. Transfert hors du Maroc : " +
          todo("autorisation CNDP à demander") +
          ".",
      ],
    },
    {
      title: "7. Durée de conservation",
      lines: [
        org.retentionYears
          ? `${org.retentionYears} ans après la dernière activité du dossier, puis suppression définitive après revue.`
          : todo(
              "durée choisie dans Taqrir, Réglages → Protection des données",
            ),
        "Les enregistrements audio peuvent être effacés plus tôt en gardant leur transcription.",
      ],
    },
    {
      title: "8. Sécurité",
      lines: [
        "Données d’identité et de santé chiffrées une à une dans la base (AES-256-GCM) ; connexions chiffrées (HTTPS).",
        "Accès nominatif par mot de passe, double authentification possible et exigible pour tout le cabinet ; droits selon le rôle.",
        "Journal d’audit de chaque consultation et modification d’un dossier.",
        `Sauvegardes : ${todo("fréquence, lieu, chiffrement")}.`,
      ],
    },
    {
      title: "9. Droits des personnes",
      lines: [
        `Accès, rectification et opposition auprès du cabinet (${org.email ?? org.phone ?? todo("contact")}). Copie du dossier remise sur demande, après vérification de l’identité ; suppression définitive sur demande, sauf obligation de conservation.`,
      ],
    },
  ];
}

function DeclarationCard({ org }: { org: Organization }) {
  const sections = declarationText(org);
  const [copied, setCopied] = useState(false);
  const plain = [
    `Traitement : dossiers patients — ${org.name}`,
    ...sections.flatMap((s) => ["", s.title, ...s.lines.map((l) => `- ${l}`)]),
  ].join("\n");

  return (
    <Card
      title={t("Brouillon de déclaration CNDP")}
      action={
        <div className="flex gap-2 print:hidden">
          <Button
            variant="ghost"
            className="h-8 px-2.5 text-[13px]"
            onClick={() =>
              navigator.clipboard.writeText(plain).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              })
            }
          >
            {copied ? t("Copié ✓") : t("Copier")}
          </Button>
          <Button
            variant="ghost"
            className="h-8 px-2.5 text-[13px]"
            onClick={() => window.print()}
          >
            {t("Imprimer")}
          </Button>
        </div>
      }
    >
      <p className="text-[13px] leading-relaxed text-ink/60 print:hidden">
        {t(
          "Les informations à reporter dans votre déclaration auprès de la CNDP (www.cndp.ma), remplies avec les données du cabinet. Complétez les parties entre crochets et faites relire le tout avant l’envoi.",
        )}
      </p>
      <div className="mt-5 space-y-5 text-[14px] leading-relaxed text-ink">
        <p className="font-display text-lg">
          {t("Traitement : dossiers patients —")} {org.name}
        </p>
        {sections.map((s) => (
          <section key={s.title}>
            <h3 className="font-medium">{s.title}</h3>
            <ul className="mt-1.5 list-disc space-y-1 ps-5 text-ink/80">
              {s.lines.map((l) => (
                <li key={l}>
                  {l.split(/(\[À compléter[^\]]*\])/).map((part, i) =>
                    part.startsWith("[À compléter") ? (
                      <mark
                        key={i}
                        className="rounded bg-amber-100 px-1 text-amber-900"
                      >
                        {part}
                      </mark>
                    ) : (
                      part
                    ),
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Card>
  );
}
