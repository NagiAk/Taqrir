import type { MailMessage } from './mail.service.js';

/** Escapes text placed into the HTML body (names and clinic names are user input). */
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

function layout(opts: {
  heading: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  footer: string;
}) {
  const p = (t: string) =>
    `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#24312e">${t}</p>`;
  const button = opts.button
    ? `<p style="margin:22px 0"><a href="${esc(opts.button.url)}" style="display:inline-block;background:#0f5e52;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:600;font-size:15px">${esc(opts.button.label)}</a></p>
       <p style="margin:0 0 14px;font-size:13px;color:#6b7774">Si le bouton ne fonctionne pas, copiez ce lien :<br><span style="word-break:break-all;color:#0f5e52">${esc(opts.button.url)}</span></p>`
    : '';
  return `<!doctype html><html lang="fr"><body style="margin:0;background:#f6f3ee;padding:24px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;padding:28px" cellpadding="0" cellspacing="0"><tr><td>
<p style="margin:0 0 20px;font-size:20px;font-weight:700;color:#0f5e52">Taqrir <span style="font-weight:400">تقرير</span></p>
<h1 style="margin:0 0 16px;font-size:20px;color:#24312e">${opts.heading}</h1>
${opts.paragraphs.map(p).join('\n')}
${button}
<p style="margin:24px 0 0;font-size:12px;color:#8a9491">${opts.footer}</p>
</td></tr></table></td></tr></table></body></html>`;
}

export function passwordResetMail(
  to: string,
  firstName: string,
  url: string,
): MailMessage {
  return {
    to,
    subject: 'Réinitialiser votre mot de passe Taqrir',
    text: `Bonjour ${firstName},\n\nPour choisir un nouveau mot de passe, ouvrez ce lien (valable 1 heure, une seule fois) :\n${url}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez ce message : votre mot de passe reste inchangé.\n\nTaqrir`,
    html: layout({
      heading: 'Nouveau mot de passe',
      paragraphs: [
        `Bonjour ${esc(firstName)},`,
        'Pour choisir un nouveau mot de passe, cliquez sur le bouton ci-dessous. Le lien est valable 1 heure et ne sert qu’une fois.',
      ],
      button: { label: 'Choisir un mot de passe', url },
      footer:
        'Si vous n’êtes pas à l’origine de cette demande, ignorez ce message : votre mot de passe reste inchangé.',
    }),
  };
}

export function passwordChangedMail(
  to: string,
  firstName: string,
  loginUrl: string,
): MailMessage {
  return {
    to,
    subject: 'Votre mot de passe Taqrir a été modifié',
    text: `Bonjour ${firstName},\n\nLe mot de passe de votre compte Taqrir vient d'être modifié, et vos autres sessions ont été déconnectées.\n\nSi ce n'était pas vous, réinitialisez-le immédiatement depuis ${loginUrl} (« Mot de passe oublié ») et prévenez le responsable de votre cabinet.\n\nTaqrir`,
    html: layout({
      heading: 'Mot de passe modifié',
      paragraphs: [
        `Bonjour ${esc(firstName)},`,
        'Le mot de passe de votre compte Taqrir vient d’être modifié, et vos autres sessions ont été déconnectées.',
        'Si ce n’était pas vous, réinitialisez-le immédiatement (« Mot de passe oublié » sur la page de connexion) et prévenez le responsable de votre cabinet.',
      ],
      button: { label: 'Aller à la connexion', url: loginUrl },
      footer: 'Message automatique envoyé pour la sécurité de votre compte.',
    }),
  };
}

export function invitationMail(opts: {
  to: string;
  inviter: string;
  organization: string;
  role: string;
  url: string;
}): MailMessage {
  return {
    to: opts.to,
    subject: `${opts.inviter} vous invite à rejoindre ${opts.organization} sur Taqrir`,
    text: `Bonjour,\n\n${opts.inviter} vous invite à rejoindre ${opts.organization} sur Taqrir en tant que ${opts.role}.\n\nPour accepter, ouvrez ce lien (valable 7 jours) :\n${opts.url}\n\nTaqrir aide les orthophonistes et psychologues à rédiger leurs comptes rendus.`,
    html: layout({
      heading: `Rejoindre ${esc(opts.organization)}`,
      paragraphs: [
        'Bonjour,',
        `<strong>${esc(opts.inviter)}</strong> vous invite à rejoindre <strong>${esc(opts.organization)}</strong> sur Taqrir en tant que ${esc(opts.role)}.`,
        'Le lien est valable 7 jours.',
      ],
      button: { label: 'Accepter l’invitation', url: opts.url },
      footer:
        'Taqrir aide les orthophonistes et psychologues à rédiger leurs comptes rendus. Si vous ne connaissez pas l’expéditeur, ignorez ce message.',
    }),
  };
}

export function verifyEmailMail(
  to: string,
  firstName: string,
  url: string,
): MailMessage {
  return {
    to,
    subject: 'Confirmez votre adresse e-mail Taqrir',
    text: `Bonjour ${firstName},\n\nPour confirmer que cette adresse est bien la vôtre, ouvrez ce lien (valable 48 heures) :\n${url}\n\nC'est par cette adresse que vous pourrez récupérer votre compte et recevoir les alertes de sécurité.\n\nSi vous n'avez pas créé de compte Taqrir, ignorez ce message.\n\nTaqrir`,
    html: layout({
      heading: 'Confirmez votre adresse',
      paragraphs: [
        `Bonjour ${esc(firstName)},`,
        'Pour confirmer que cette adresse est bien la vôtre, cliquez sur le bouton ci-dessous (lien valable 48 heures).',
        'C’est par cette adresse que vous pourrez récupérer votre compte et recevoir les alertes de sécurité.',
      ],
      button: { label: 'Confirmer mon adresse', url },
      footer: 'Si vous n’avez pas créé de compte Taqrir, ignorez ce message.',
    }),
  };
}

export type TwoFactorEvent =
  'enabled' | 'disabled' | 'recovery_used' | 'recovery_regenerated';

const TWO_FACTOR_TEXT: Record<
  TwoFactorEvent,
  { subject: string; heading: string; body: string }
> = {
  enabled: {
    subject: 'Double authentification activée sur votre compte Taqrir',
    heading: 'Double authentification activée',
    body: 'La connexion à votre compte demande désormais un code de votre application d’authentification. Gardez vos codes de secours en lieu sûr.',
  },
  disabled: {
    subject: 'Double authentification désactivée sur votre compte Taqrir',
    heading: 'Double authentification désactivée',
    body: 'Votre compte ne demande plus de code à la connexion : le mot de passe suffit.',
  },
  recovery_used: {
    subject: 'Un code de secours Taqrir a été utilisé',
    heading: 'Code de secours utilisé',
    body: 'Une connexion à votre compte vient d’utiliser un de vos codes de secours.',
  },
  recovery_regenerated: {
    subject: 'Nouveaux codes de secours Taqrir',
    heading: 'Nouveaux codes de secours',
    body: 'De nouveaux codes de secours ont été créés pour votre compte. Les anciens ne fonctionnent plus.',
  },
};

export function twoFactorNoticeMail(
  to: string,
  firstName: string,
  event: TwoFactorEvent,
  securityUrl: string,
  remaining?: number,
): MailMessage {
  const t = TWO_FACTOR_TEXT[event];
  const left =
    remaining === undefined
      ? ''
      : ` Il vous reste ${remaining} code${remaining > 1 ? 's' : ''} de secours.`;
  const warn =
    'Si ce n’était pas vous, changez immédiatement votre mot de passe et prévenez le responsable de votre cabinet.';
  return {
    to,
    subject: t.subject,
    text: `Bonjour ${firstName},\n\n${t.body}${left}\n\n${warn}\n${securityUrl}\n\nTaqrir`,
    html: layout({
      heading: t.heading,
      paragraphs: [`Bonjour ${esc(firstName)},`, `${t.body}${left}`, warn],
      button: { label: 'Sécurité du compte', url: securityUrl },
      footer: 'Message automatique envoyé pour la sécurité de votre compte.',
    }),
  };
}

export type AccessReminderKind =
  'trial_3d' | 'trial_1d' | 'trial_ended' | 'paid_7d' | 'paid_ended';

const longDate = (d: Date) =>
  d.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Casablanca',
  });

export function accessReminderMail(opts: {
  to: string;
  firstName: string;
  kind: AccessReminderKind;
  end: Date;
  appUrl: string;
  supportEmail: string;
}): MailMessage {
  const date = longDate(opts.end);
  const how = `Pour vous abonner (virement, espèces ou chèque), écrivez-nous à ${opts.supportEmail} en indiquant votre e-mail de connexion : nous activons le compte dès réception du paiement.`;
  const keep =
    'Vos dossiers restent conservés et chiffrés : ils redeviennent accessibles dès la réactivation.';
  const copy: Record<
    AccessReminderKind,
    {
      subject: string;
      heading: string;
      lead: string;
      extra: string[];
      button: string;
    }
  > = {
    trial_3d: {
      subject: 'Votre essai Taqrir se termine dans 3 jours',
      heading: 'Plus que 3 jours d’essai',
      lead: `Votre essai gratuit de Taqrir se termine le ${date}.`,
      extra: [
        'Abonnez-vous avant cette date pour continuer sans interruption.',
        how,
      ],
      button: 'Voir mon abonnement',
    },
    trial_1d: {
      subject: 'Dernier jour de votre essai Taqrir',
      heading: 'Votre essai se termine demain',
      lead: `Votre essai gratuit de Taqrir se termine le ${date}. Passé ce délai, vos dossiers ne seront plus accessibles jusqu’à l’abonnement.`,
      extra: [how],
      button: 'Voir mon abonnement',
    },
    trial_ended: {
      subject: 'Votre essai Taqrir est terminé',
      heading: 'Votre essai est terminé',
      lead: `Votre essai gratuit s’est terminé le ${date}.`,
      extra: [keep, how],
      button: 'Ouvrir Taqrir',
    },
    paid_7d: {
      subject: 'Votre abonnement Taqrir se termine dans 7 jours',
      heading: 'Pensez à renouveler',
      lead: `Votre abonnement Taqrir est payé jusqu’au ${date}.`,
      extra: [
        'Un paiement anticipé prolonge la période en cours sans perdre de jours.',
        how,
      ],
      button: 'Voir mon abonnement',
    },
    paid_ended: {
      subject: 'Votre abonnement Taqrir est terminé',
      heading: 'Votre abonnement est terminé',
      lead: `Votre abonnement Taqrir s’est terminé le ${date}.`,
      extra: [keep, how],
      button: 'Ouvrir Taqrir',
    },
  };
  const c = copy[opts.kind];
  const url = `${opts.appUrl}/app/settings#abonnement`;
  return {
    to: opts.to,
    subject: c.subject,
    text: `Bonjour ${opts.firstName},\n\n${c.lead}\n\n${c.extra.join('\n\n')}\n\n${url}\n\nTaqrir`,
    html: layout({
      heading: c.heading,
      paragraphs: [
        `Bonjour ${esc(opts.firstName)},`,
        esc(c.lead),
        ...c.extra.map(esc),
      ],
      button: { label: c.button, url },
      footer: 'Message automatique lié à votre accès Taqrir.',
    }),
  };
}

const ROLE_LABELS: Record<string, string> = {
  owner: 'titulaire',
  admin: 'administrateur',
  practitioner: 'praticien',
  assistant: 'assistant',
};

export function accountCreatedMail(opts: {
  to: string;
  firstName: string;
  organization: string;
  role: string;
  url: string;
  days: number;
}): MailMessage {
  const role = ROLE_LABELS[opts.role] ?? opts.role;
  return {
    to: opts.to,
    subject: 'Votre compte Taqrir est prêt',
    text: `Bonjour ${opts.firstName},\n\nL'équipe Taqrir vous a ouvert un compte : ${opts.organization}, en tant que ${role}.\n\nPour choisir votre mot de passe, ouvrez ce lien (valable ${opts.days} jours, une seule fois) :\n${opts.url}\n\nÀ la première connexion, confirmez votre numéro de mobile pour démarrer.\n\nTaqrir`,
    html: layout({
      heading: 'Bienvenue sur Taqrir',
      paragraphs: [
        `Bonjour ${esc(opts.firstName)},`,
        `L’équipe Taqrir vous a ouvert un compte : <strong>${esc(opts.organization)}</strong>, en tant que ${esc(role)}.`,
        `Choisissez votre mot de passe avec le bouton ci-dessous. Le lien est valable ${opts.days} jours et ne sert qu’une fois. À la première connexion, confirmez votre numéro de mobile pour démarrer.`,
      ],
      button: { label: 'Choisir mon mot de passe', url: opts.url },
      footer:
        'Taqrir aide les orthophonistes et psychologues à rédiger leurs comptes rendus. Si vous n’attendiez pas ce message, ignorez-le.',
    }),
  };
}

export function addedToOrganizationMail(opts: {
  to: string;
  firstName: string;
  organization: string;
  role: string;
  url: string;
}): MailMessage {
  const role = ROLE_LABELS[opts.role] ?? opts.role;
  return {
    to: opts.to,
    subject: `Accès à ${opts.organization} sur Taqrir`,
    text: `Bonjour ${opts.firstName},\n\nL'équipe Taqrir vous a donné accès à ${opts.organization}, en tant que ${role}. Choisissez-le dans le sélecteur de cabinet après connexion :\n${opts.url}\n\nTaqrir`,
    html: layout({
      heading: `Accès à ${esc(opts.organization)}`,
      paragraphs: [
        `Bonjour ${esc(opts.firstName)},`,
        `L’équipe Taqrir vous a donné accès à <strong>${esc(opts.organization)}</strong>, en tant que ${esc(role)}. Choisissez-le dans le sélecteur de cabinet après connexion.`,
      ],
      button: { label: 'Me connecter', url: opts.url },
      footer: 'Si vous pensez que c’est une erreur, répondez à ce message.',
    }),
  };
}

export function supportAccessMail(opts: {
  to: string;
  firstName: string;
  reason: string;
  minutes: number;
}): MailMessage {
  return {
    to: opts.to,
    subject: 'L’équipe Taqrir a accédé à votre compte',
    text: `Bonjour ${opts.firstName},\n\nUn membre de l'équipe Taqrir vient d'ouvrir votre compte pour vous assister (accès de ${opts.minutes} minutes au plus).\n\nMotif : ${opts.reason}\n\nTout ce qui est consulté ou modifié pendant cet accès est enregistré dans l'historique des dossiers. Si vous n'avez rien demandé, répondez à ce message.\n\nTaqrir`,
    html: layout({
      heading: 'Accès de l’équipe Taqrir',
      paragraphs: [
        `Bonjour ${esc(opts.firstName)},`,
        `Un membre de l’équipe Taqrir vient d’ouvrir votre compte pour vous assister (accès de ${opts.minutes} minutes au plus).`,
        `<strong>Motif :</strong> ${esc(opts.reason)}`,
        'Tout ce qui est consulté ou modifié pendant cet accès est enregistré dans l’historique des dossiers. Le mot de passe, le mobile et la sécurité du compte ne peuvent pas être modifiés pendant cet accès.',
      ],
      footer: 'Si vous n’avez rien demandé, répondez à ce message.',
    }),
  };
}

export function clinicExportMail(opts: {
  to: string;
  firstName: string;
  clinic: string;
  by: string;
  patients: number;
}): MailMessage {
  const what = `${opts.by} vient de télécharger l’export complet du cabinet « ${opts.clinic} » (${opts.patients} dossier(s) patient).`;
  return {
    to: opts.to,
    subject: `Export complet du cabinet ${opts.clinic}`,
    text: `Bonjour ${opts.firstName},\n\n${what}\n\nCe fichier contient des données de santé : gardez-le chiffré et supprimez-le dès qu'il n'est plus utile. Si ce n'est pas vous, changez votre mot de passe et répondez à ce message.\n\nTaqrir`,
    html: layout({
      heading: 'Export complet du cabinet',
      paragraphs: [
        `Bonjour ${esc(opts.firstName)},`,
        esc(what),
        'Ce fichier contient des données de santé : gardez-le chiffré et supprimez-le dès qu’il n’est plus utile.',
      ],
      footer:
        'Si ce n’est pas vous, changez votre mot de passe et répondez à ce message.',
    }),
  };
}

export function errorAlertMail(opts: {
  to: string;
  name: string;
  message: string;
  source: string;
  route: string | null;
  reopened: boolean;
}): MailMessage {
  const where = `${opts.source === 'web' ? 'Navigateur' : 'Serveur'}${opts.route ? ` · ${opts.route}` : ''}`;
  const heading = opts.reopened
    ? 'Une erreur résolue est revenue'
    : 'Nouvelle erreur sur Taqrir';
  return {
    to: opts.to,
    subject: `[Taqrir] ${heading} : ${opts.name}`,
    text: `${heading}.\n\n${where}\n${opts.name} : ${opts.message}\n\nDétails dans Administration → Erreurs.`,
    html: layout({
      heading,
      paragraphs: [
        esc(where),
        `<strong>${esc(opts.name)}</strong> : ${esc(opts.message)}`,
        'Détails, nombre d’occurrences et pile d’appels dans Administration → Erreurs.',
      ],
      footer:
        'Pas d’autre alerte pour cette erreur tant qu’elle n’est pas marquée résolue.',
    }),
  };
}
