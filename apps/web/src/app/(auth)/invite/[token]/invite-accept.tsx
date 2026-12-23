"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  ButtonLink,
  ChoiceCards,
  PageSpinner,
  PasswordField,
  TextField,
} from "@/components/ui";
import {
  ApiError,
  apiFetch,
  type InvitationLookup,
  type Profession,
  type Session,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { normalizeMoroccanMobile, phoneHint } from "@/lib/phone";
import { ROLE_HINTS, ROLE_LABELS } from "@/lib/labels";

import { t } from "@/lib/i18n";
const PROFESSIONS: { value: Profession; title: string; description: string }[] =
  [
    {
      value: "speech_therapy",
      get title() {
        return t("Orthophoniste");
      },
      get description() {
        return t("Bilans de langage, parole, déglutition");
      },
    },
    {
      value: "psychology",
      get title() {
        return t("Psychologue");
      },
      get description() {
        return t("Évaluations, suivis, bilans psychologiques");
      },
    },
  ];

const STATUS_MESSAGES: Record<
  Exclude<InvitationLookup["status"], "pending">,
  string
> = {
  get accepted() {
    return t(
      "Cette invitation a déjà été utilisée. Si c’était vous, connectez-vous simplement.",
    );
  },
  get revoked() {
    return t(
      "Cette invitation a été annulée. Demandez un nouveau lien au cabinet.",
    );
  },
  get expired() {
    return t("Cette invitation a expiré. Demandez un nouveau lien au cabinet.");
  },
};

const message = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function InviteAccept() {
  const { token } = useParams<{ token: string }>();
  const { status, user, logout } = useAuth();
  const [invite, setInvite] = useState<InvitationLookup | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    apiFetch<InvitationLookup>(`/invitations/${encodeURIComponent(token)}`)
      .then(setInvite)
      .catch(() => setNotFound(true));
  }, [token]);

  if (notFound)
    return (
      <Ended
        text={t(
          "Ce lien d’invitation n’est pas valide. Vérifiez qu’il a été copié en entier.",
        )}
      />
    );
  if (!invite || status === "loading") return <PageSpinner />;
  if (invite.status !== "pending")
    return <Ended text={STATUS_MESSAGES[invite.status]} />;

  const header = (
    <>
      <p className="text-sm font-medium uppercase tracking-wider text-brand-700">
        {t("Invitation")}
      </p>
      <h2 className="mt-2 font-display text-3xl font-medium tracking-tight text-ink">
        {t("Rejoindre")} {invite.organization.name}
      </h2>
      <p className="mt-2 text-ink/60">
        {invite.invitedBy.firstName} {invite.invitedBy.lastName}{" "}
        {t("vous invite en tant que")}{" "}
        <span className="font-medium text-ink">
          {ROLE_LABELS[invite.role].toLowerCase()}
        </span>
        {invite.organization.city ? ` (${invite.organization.city})` : ""}.{" "}
        {t(ROLE_HINTS[invite.role])}
      </p>
    </>
  );

  if (user && user.email.toLowerCase() !== invite.email) {
    return (
      <>
        {header}
        <div className="mt-8 space-y-4">
          <Alert>
            {t("Cette invitation est destinée à")} {invite.email}
            {t(", mais vous êtes connecté avec")} {user.email}.
          </Alert>
          <Button variant="secondary" onClick={() => logout()}>
            {t("Se déconnecter")}
          </Button>
        </div>
      </>
    );
  }
  if (user) return <JoinAsUser invite={invite} token={token} header={header} />;
  if (invite.hasAccount) {
    return (
      <>
        {header}
        <p className="mt-8 text-ink/70">
          {t("Un compte existe déjà pour")}{" "}
          <span className="font-medium text-ink">{invite.email}</span>
          {t(". Connectez-vous pour accepter.")}
        </p>
        <ButtonLink
          href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}
          className="mt-5 w-full"
        >
          {t("Se connecter")}
        </ButtonLink>
      </>
    );
  }
  return <CreateAccount invite={invite} token={token} header={header} />;
}

function Ended({ text }: { text: string }) {
  return (
    <>
      <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
        {t("Invitation indisponible")}
      </h2>
      <p className="mt-3 text-ink/65">{text}</p>
      <ButtonLink href="/login" variant="secondary" className="mt-8">
        {t("Aller à la connexion")}
      </ButtonLink>
    </>
  );
}

function JoinAsUser({
  invite,
  token,
  header,
}: {
  invite: InvitationLookup;
  token: string;
  header: React.ReactNode;
}) {
  const { authFetch, reloadUser, switchOrg } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function join() {
    setBusy(true);
    setError(null);
    try {
      const joined = await authFetch<{ organizationId: string }>(
        `/invitations/${encodeURIComponent(token)}/accept`,
        {
          method: "POST",
        },
      );
      await reloadUser();
      switchOrg(joined.organizationId);
      router.replace("/app");
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  return (
    <>
      {header}
      <div className="mt-8 space-y-4">
        {error && <Alert>{error}</Alert>}
        <Button className="w-full" loading={busy} onClick={join}>
          {t("Rejoindre")} {invite.organization.name}
        </Button>
        <p className="text-center text-sm text-ink/55">
          {t(
            "Vous gardez l’accès à vos autres cabinets : passez de l’un à l’autre depuis l’en-tête.",
          )}
        </p>
      </div>
    </>
  );
}

function CreateAccount({
  invite,
  token,
  header,
}: {
  invite: InvitationLookup;
  token: string;
  header: React.ReactNode;
}) {
  const { startSession, switchOrg } = useAuth();
  const router = useRouter();
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    phone: "",
    password: "",
    profession: null as Profession | null,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const clinical = invite.role !== "assistant";

  async function submit(e: FormEvent) {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!form.firstName.trim()) local.firstName = t("Indiquez votre prénom.");
    if (!form.lastName.trim()) local.lastName = t("Indiquez votre nom.");
    if (!normalizeMoroccanMobile(form.phone)) local.phone = phoneHint();
    if (form.password.length < 10)
      local.password = t("Au moins 10 caractères.");
    setErrors(local);
    if (Object.keys(local).length) return;

    setBusy(true);
    setError(null);
    try {
      const session = await apiFetch<Session>("/auth/register-invited", {
        method: "POST",
        body: {
          token,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          phone: form.phone.trim(),
          password: form.password,
          profession: clinical ? form.profession : null,
        },
      });
      const orgId = session.user.organizations[0]?.id;
      if (orgId) switchOrg(orgId);
      startSession(session);
      router.replace("/app");
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.code === "phone_in_use") {
        setErrors({ phone: err.message });
      } else if (err instanceof ApiError && err.issues.length) {
        setErrors(
          Object.fromEntries(err.issues.map((i) => [i.path, t(i.message)])),
        );
      } else setError(message(err));
    }
  }

  return (
    <>
      {header}
      <form onSubmit={submit} className="mt-8 space-y-5" noValidate>
        {error && <Alert>{error}</Alert>}
        <TextField
          label={t("E-mail")}
          value={invite.email}
          readOnly
          disabled
          hint={t("L’adresse à laquelle l’invitation a été envoyée.")}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t("Prénom")}
            autoComplete="given-name"
            value={form.firstName}
            onChange={(e) => setForm({ ...form, firstName: e.target.value })}
            error={errors.firstName}
            required
          />
          <TextField
            label={t("Nom")}
            autoComplete="family-name"
            value={form.lastName}
            onChange={(e) => setForm({ ...form, lastName: e.target.value })}
            error={errors.lastName}
            required
          />
        </div>
        <TextField
          label={t("Mobile")}
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          placeholder="06 12 34 56 78"
          value={form.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
          error={errors.phone}
          hint={t(
            "Un code par SMS le confirmera ; votre essai gratuit de 14 jours démarre alors.",
          )}
        />
        {clinical && (
          <ChoiceCards
            label={t("Profession")}
            name="profession"
            value={form.profession}
            onChange={(v) => setForm({ ...form, profession: v })}
            options={PROFESSIONS}
            error={errors.profession}
          />
        )}
        <PasswordField
          label={t("Choisissez un mot de passe")}
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          error={errors.password}
          hint={t("Au moins 10 caractères.")}
          required
        />
        <Button type="submit" className="w-full" loading={busy}>
          {t("Créer mon compte et rejoindre")}
        </Button>
        <p className="text-center text-sm text-ink/55">
          {t("Déjà un compte avec une autre adresse ?")}{" "}
          <Link
            href="/login"
            className="font-medium text-brand-700 hover:underline"
          >
            {t("Se connecter")}
          </Link>
        </p>
      </form>
    </>
  );
}
