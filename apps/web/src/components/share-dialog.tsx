"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, SelectField } from "@/components/ui";
import type { ConsentType, PatientDetail } from "@/lib/api";
import type { useAuth } from "@/lib/auth";
import { CONSENTS, formatBirthDate, RELATIONSHIP_LABELS } from "@/lib/labels";
import { formatPhone, normalizeMoroccanMobile } from "@/lib/phone";
import {
  EXERCISE_SHARE_DAYS,
  SHARE_DAYS,
  type CreatedShare,
} from "@/lib/shares";

import { t, locale } from "@/lib/i18n";
type Fetch = ReturnType<typeof useAuth>["authFetch"];
const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export type ShareRequest =
  | { kind: "report"; sessionId: string }
  | { kind: "consent" }
  | { kind: "exercises" };

export function ShareDialog({
  patient,
  request,
  authFetch,
  onClose,
  onCreated,
}: {
  patient: PatientDetail;
  request: ShareRequest;
  authFetch: Fetch;
  onClose: () => void;
  onCreated?: () => void;
}) {
  const minor = patient.age === null || patient.age < 18;
  const recipients = [
    ...patient.guardians.map((g) => ({
      id: g.id,
      label: `${g.fullName} (${RELATIONSHIP_LABELS[g.relationship].toLowerCase()})`,
      phone: g.phone,
    })),
    ...(minor
      ? []
      : [
          {
            id: "",
            label: t("{0} {1} (le patient)", {
              0: patient.firstName,
              1: patient.lastName,
            }),
            phone: patient.phone,
          },
        ]),
  ];
  const missingConsents = CONSENTS.filter((c) => !patient.consents[c.type]).map(
    (c) => c.type,
  );
  const [recipientId, setRecipientId] = useState(recipients[0]?.id ?? "");
  const [days, setDays] = useState(request.kind === "exercises" ? "30" : "7");
  const [types, setTypes] = useState<ConsentType[]>(missingConsents);
  const [sendSms, setSendSms] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedShare | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const recipient = recipients.find((r) => r.id === recipientId);
  const mobile = recipient?.phone
    ? normalizeMoroccanMobile(recipient.phone)
    : null;
  const what =
    request.kind === "report"
      ? t("le compte rendu")
      : request.kind === "exercises"
        ? t("les exercices à faire à la maison")
        : t("les consentements à signer");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = {
        patientId: patient.id,
        ...(recipientId ? { guardianId: recipientId } : {}),
        days: Number(days),
        sendSms: sendSms && !!mobile,
        ...(request.kind === "report"
          ? { kind: "report", sessionId: request.sessionId }
          : request.kind === "exercises"
            ? { kind: "exercises" }
            : { kind: "consent", types }),
      };
      setCreated(
        await authFetch<CreatedShare>("/shares", { method: "POST", body }),
      );
      onCreated?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const message = created
    ? t(
        "Bonjour, voici {0} du cabinet : {1}\nPour l’ouvrir, saisissez la date de naissance du patient.",
        { 0: what, 1: created.url },
      )
    : "";

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/30 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-labelledby="share-title"
        className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <h2
            id="share-title"
            className="font-display text-2xl font-medium text-ink"
          >
            {request.kind === "report"
              ? t("Partager le compte rendu")
              : request.kind === "exercises"
                ? t("Envoyer les exercices à la famille")
                : t("Faire signer en ligne")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Fermer")}
            className="grid size-8 place-items-center rounded-lg text-ink/50 hover:bg-sand-100"
          >
            ✕
          </button>
        </div>

        {!patient.birthDate ? (
          <div className="mt-5">
            <Alert>
              {t(
                "Renseignez d’abord la date de naissance du patient : la famille la saisit pour ouvrir le lien.",
              )}
            </Alert>
          </div>
        ) : recipients.length === 0 ? (
          <div className="mt-5">
            <Alert>
              {t(
                "Patient mineur : ajoutez d’abord un parent ou tuteur dans son dossier.",
              )}
            </Alert>
          </div>
        ) : created ? (
          <div className="mt-5 space-y-4 text-[14px]">
            {created.sms === "sent" && (
              <p className="rounded-xl bg-brand-50 px-4 py-3 text-brand-800">
                {t("Lien envoyé par SMS au")} {formatPhone(mobile)}.
              </p>
            )}
            {created.sms === "demo" && (
              <p className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
                {t(
                  "Démo : aucun SMS n’est envoyé, les numéros sont fictifs. Ouvrez le lien ci-dessous pour voir ce que reçoit la famille.",
                )}
              </p>
            )}
            {created.sms === "failed" && (
              <Alert>
                {t("Le SMS n’a pas pu partir : copiez le lien ci-dessous.")}
              </Alert>
            )}
            <div>
              <p className="mb-1.5 font-medium text-ink">
                {t("Lien (affiché une seule fois)")}
              </p>
              <div className="flex gap-2">
                <input
                  readOnly
                  value={created.url}
                  onFocus={(e) => e.target.select()}
                  className="h-10 min-w-0 flex-1 rounded-xl border border-sand-200 bg-sand-50 px-3 text-[13px] text-ink"
                />
                <Button
                  type="button"
                  variant="secondary"
                  className="h-10 px-3"
                  onClick={() =>
                    navigator.clipboard.writeText(message).then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    })
                  }
                >
                  {copied ? t("Copié ✓") : t("Copier le message")}
                </Button>
              </div>
            </div>
            {mobile && (
              <a
                href={`https://wa.me/${mobile.replace("+", "")}?text=${encodeURIComponent(message)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 font-medium text-brand-700 hover:underline"
              >
                {t("Ouvrir dans WhatsApp →")}
              </a>
            )}
            <p className="text-[13px] leading-relaxed text-ink/60">
              {t("Valable jusqu’au")}{" "}
              {new Date(created.share.expiresAt).toLocaleDateString(locale(), {
                day: "numeric",
                month: "long",
              })}
              {t(". Pour l’ouvrir, il faut la date de naissance de")}{" "}
              {patient.firstName} ({formatBirthDate(patient.birthDate)}
              {t(
                ") ; après 5 erreurs, le lien se bloque. Vous pouvez le retirer à tout moment depuis le dossier du patient.",
              )}
            </p>
            <div className="flex justify-end">
              <Button type="button" onClick={onClose}>
                {t("Terminé")}
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-4">
            {request.kind === "exercises" && (
              <p className="text-[13px] leading-relaxed text-ink/60">
                {t(
                  "La famille voit les exercices en cours, avec vos consignes, et coche les jours où ils sont faits. Le même lien suit vos changements : un exercice ajouté ou archivé y apparaît ou en disparaît.",
                )}
              </p>
            )}
            <SelectField
              label={t("Destinataire")}
              value={recipientId}
              onChange={(e) => setRecipientId(e.target.value)}
            >
              {recipients.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </SelectField>
            {request.kind === "consent" && (
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-ink">
                  {t("Consentements à signer")}
                </legend>
                {missingConsents.length === 0 ? (
                  <p className="text-[13px] text-ink/60">
                    {t("Tous les consentements sont déjà recueillis.")}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {CONSENTS.filter((c) =>
                      missingConsents.includes(c.type),
                    ).map((c) => (
                      <label
                        key={c.type}
                        className="flex items-start gap-2.5 text-[14px] text-ink"
                      >
                        <input
                          type="checkbox"
                          className="mt-1 size-4 accent-brand-700"
                          checked={types.includes(c.type)}
                          onChange={(e) =>
                            setTypes((t) =>
                              e.target.checked
                                ? [...t, c.type]
                                : t.filter((x) => x !== c.type),
                            )
                          }
                        />
                        <span>
                          {c.title}
                          <span className="block text-[12px] text-ink/50">
                            {c.description}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            )}
            <SelectField
              label={t("Valable")}
              value={days}
              onChange={(e) => setDays(e.target.value)}
            >
              {(request.kind === "exercises"
                ? EXERCISE_SHARE_DAYS
                : SHARE_DAYS
              ).map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? t("1 jour") : t("{0} jours", { 0: d })}
                </option>
              ))}
            </SelectField>
            <label className="flex items-start gap-2.5 text-[14px] text-ink">
              <input
                type="checkbox"
                className="mt-1 size-4 accent-brand-700"
                checked={sendSms && !!mobile}
                disabled={!mobile}
                onChange={(e) => setSendSms(e.target.checked)}
              />
              <span>
                {t("Envoyer le lien par SMS")}
                <span className="block text-[12px] text-ink/50">
                  {mobile
                    ? t("Au {0}. Le SMS ne contient ni nom ni motif.", {
                        0: formatPhone(mobile),
                      })
                    : t(
                        "Pas de mobile marocain pour ce destinataire : vous copierez le lien.",
                      )}
                </span>
              </span>
            </label>
            {error && <Alert>{error}</Alert>}
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t("Annuler")}
              </Button>
              <Button
                type="submit"
                loading={busy}
                disabled={request.kind === "consent" && types.length === 0}
              >
                {t("Créer le lien")}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
