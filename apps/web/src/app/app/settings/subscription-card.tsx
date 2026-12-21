"use client";

import { Card } from "@/components/ui";
import type { User } from "@/lib/api";
import { formatDate } from "@/lib/labels";
import { SUPPORT_EMAIL } from "../access-screens";

import { t } from "@/lib/i18n";
const STATUS = {
  phone_required: {
    get label() {
      return t("Numéro à confirmer");
    },
    tone: "bg-sand-100 text-ink/60",
  },
  trial: {
    get label() {
      return t("Essai gratuit");
    },
    tone: "bg-brand-50 text-brand-700",
  },
  active: {
    get label() {
      return t("Abonnement actif");
    },
    tone: "bg-brand-50 text-brand-700",
  },
  expired: {
    get label() {
      return t("Expiré");
    },
    tone: "bg-clay-500/10 text-clay-500",
  },
  suspended: {
    get label() {
      return t("Suspendu");
    },
    tone: "bg-clay-500/10 text-clay-500",
  },
} as const;

export function SubscriptionCard({ user }: { user: User }) {
  const { access } = user;
  const s = STATUS[access.status];
  return (
    <Card
      title={t("Abonnement")}
      className="scroll-mt-24"
      action={
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-medium ${s.tone}`}
        >
          {s.label}
        </span>
      }
    >
      <div id="abonnement" className="space-y-3 text-sm text-ink/70">
        {user.isPlatformAdmin ? (
          <p>{t("Compte de l’équipe Taqrir : aucun abonnement nécessaire.")}</p>
        ) : access.status === "trial" && access.trialEndsAt ? (
          <p>
            {t("Votre essai gratuit se termine le")}{" "}
            <span className="font-medium text-ink">
              {formatDate(access.trialEndsAt)}
            </span>{" "}
            ({access.daysLeft} {t("jour")}
            {access.daysLeft === 1 ? "" : "s"}
            {t("). Abonnez-vous avant pour garder l’accès sans interruption.")}
          </p>
        ) : access.status === "active" && access.paidUntil ? (
          <p>
            {t("Abonnement payé jusqu’au")}{" "}
            <span className="font-medium text-ink">
              {formatDate(access.paidUntil)}
            </span>
            {t(
              ". Un paiement anticipé prolonge la période sans perdre de jours.",
            )}
          </p>
        ) : access.status === "phone_required" ? (
          <p>
            {t(
              "Confirmez votre numéro de mobile pour commencer l’essai gratuit de 14 jours.",
            )}
          </p>
        ) : (
          <p>
            {t(
              "Votre accès est fermé. Vos dossiers sont conservés jusqu’à la réactivation.",
            )}
          </p>
        )}
        {!user.isPlatformAdmin && (
          <p>
            {t("Paiement par virement, espèces ou chèque : écrivez-nous à")}{" "}
            <a
              className="font-medium text-brand-700 hover:underline"
              href={`mailto:${SUPPORT_EMAIL}`}
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            {t(
              "en indiquant votre e-mail de connexion ; nous activons le compte dès réception.",
            )}
          </p>
        )}
      </div>
    </Card>
  );
}
