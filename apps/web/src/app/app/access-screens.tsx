"use client";

import Link from "next/link";
import { useState } from "react";
import { PhoneVerify } from "@/components/phone-verify";
import { Button } from "@/components/ui";
import type { Access, User } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/labels";

import { t, tn } from "@/lib/i18n";
/** Where people send payments and questions; set NEXT_PUBLIC_SUPPORT_EMAIL / _PHONE. */
export const SUPPORT_EMAIL =
  process.env.NEXT_PUBLIC_SUPPORT_EMAIL ?? "contact@taqrir.ma";
export const SUPPORT_PHONE = process.env.NEXT_PUBLIC_SUPPORT_PHONE ?? null;

const days = (n: number) => tn("{n} jour", "{n} jours", n);

export function PhoneGate({ user }: { user: User }) {
  const { reloadUser } = useAuth();
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-sand-200 bg-white p-8">
      <p className="text-sm font-medium text-brand-600">
        {t("Dernière étape")}
      </p>
      <h1 className="mt-1 font-display text-2xl font-medium text-ink">
        {t("Confirmez votre numéro de mobile")}
      </h1>
      <p className="mt-2 text-ink/65">
        {t("Votre")}{" "}
        <span className="font-medium text-ink">
          {t("essai gratuit de 14 jours")}
        </span>{" "}
        {t(
          "commence dès la confirmation. Le numéro sert aussi à sécuriser votre compte.",
        )}
      </p>
      <div className="mt-6">
        <PhoneVerify
          initialPhone={user.phone}
          codeAlreadySent={!!user.phone}
          submitLabel={t("Confirmer et commencer l’essai")}
          onVerified={() => void reloadUser()}
        />
      </div>
    </div>
  );
}

export function Paywall({ access }: { access: Access }) {
  const { user, reloadUser } = useAuth();
  const [checking, setChecking] = useState(false);
  const suspended = access.status === "suspended";
  const subject = encodeURIComponent(
    t("Abonnement Taqrir — {0}", { 0: user?.email ?? "" }),
  );

  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-sand-200 bg-white p-8">
      <h1 className="font-display text-2xl font-medium text-ink">
        {suspended ? t("Compte suspendu") : t("Votre accès a expiré")}
      </h1>
      <p className="mt-2 text-ink/65">
        {suspended
          ? t(
              "Ce compte a été suspendu par l’équipe Taqrir. Contactez-nous pour en connaître la raison.",
            )
          : access.paidUntil
            ? t("Votre abonnement s’est terminé le {0}.", {
                0: formatDate(access.paidUntil),
              })
            : access.trialEndsAt
              ? t("Votre essai gratuit s’est terminé le {0}.", {
                  0: formatDate(access.trialEndsAt),
                })
              : t("Votre essai gratuit s’est terminé.")}{" "}
        {t(
          "Vos dossiers sont conservés, chiffrés, et redeviennent accessibles dès la réactivation.",
        )}
      </p>

      {!suspended && (
        <div className="mt-6 rounded-xl bg-sand-50 p-5 text-sm text-ink/75">
          <p className="font-medium text-ink">{t("Pour vous abonner")}</p>
          <ol className="mt-2 list-decimal space-y-1 ps-5">
            <li>
              {t(
                "Contactez-nous pour recevoir le montant et les coordonnées de paiement (virement, espèces ou chèque).",
              )}
            </li>
            <li>
              {t(
                "Envoyez-nous la preuve de paiement en indiquant votre e-mail de connexion.",
              )}
            </li>
            <li>
              {t(
                "Nous activons votre compte : il suffit ensuite d’actualiser cette page.",
              )}
            </li>
          </ol>
        </div>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=${subject}`}
          className="inline-flex h-11 items-center rounded-xl bg-brand-700 px-5 text-sm font-medium text-white transition hover:bg-brand-800"
        >
          {t("Écrire à")} {SUPPORT_EMAIL}
        </a>
        {SUPPORT_PHONE && (
          <span className="text-sm text-ink/60">
            {t("ou appelez le")} {SUPPORT_PHONE}
          </span>
        )}
        <Button
          variant="ghost"
          loading={checking}
          onClick={async () => {
            setChecking(true);
            await reloadUser().finally(() => setChecking(false));
          }}
        >
          {t("J’ai payé : actualiser")}
        </Button>
      </div>
    </div>
  );
}

export function AccessBanner({ access }: { access: Access }) {
  if (access.daysLeft === null) return null;
  const trial = access.status === "trial";
  if (!trial && access.daysLeft > 7) return null;
  const urgent = access.daysLeft <= 3;
  const end = trial ? access.trialEndsAt : access.paidUntil;
  return (
    <div
      className={`border-b print:hidden ${urgent ? "border-amber-200 bg-amber-50 text-amber-900" : "border-sand-200 bg-sand-50 text-ink/70"}`}
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-2 text-sm">
        <p>
          {trial ? t("Essai gratuit") : t("Abonnement")} :{" "}
          <span className="font-medium">
            {access.daysLeft === 0
              ? t("dernier jour")
              : t("{0} restant{1}", {
                  0: days(access.daysLeft),
                  1: access.daysLeft > 1 ? "s" : "",
                })}
          </span>
          {end && (
            <span className="text-current/70">
              {" "}
              {t("(jusqu’au")} {formatDate(end)})
            </span>
          )}
        </p>
        <Link
          href="/app/settings#abonnement"
          className="font-medium underline-offset-4 hover:underline"
        >
          {trial ? t("S’abonner") : t("Renouveler")}
        </Link>
      </div>
    </div>
  );
}
