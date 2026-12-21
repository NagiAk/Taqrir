"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  SelectField,
  Spinner,
  TextField,
} from "@/components/ui";
import {
  ApiError,
  type Invitation,
  type InviteRole,
  type Member,
  type Organization,
  type Role,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ROLE_HINTS, ROLE_LABELS } from "@/lib/labels";

import { t, locale } from "@/lib/i18n";
const INVITE_ROLES: InviteRole[] = ["practitioner", "assistant", "admin"];
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "long" });
const message = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function TeamCard({ org }: { org: Organization }) {
  const { user, authFetch, reloadUser } = useAuth();
  const router = useRouter();
  const isManager = org.role === "owner" || org.role === "admin";
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [created, setCreated] = useState<Invitation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const fetchTeam = useCallback(
    () =>
      Promise.all([
        authFetch<Member[]>("/organizations/current/members"),
        isManager
          ? authFetch<Invitation[]>("/organizations/current/invitations")
          : Promise.resolve([]),
      ]),
    [authFetch, isManager],
  );
  const apply = ([m, i]: [Member[], Invitation[]]) => {
    setMembers(m);
    setInvitations(i);
  };
  const load = async () => apply(await fetchTeam());

  useEffect(() => {
    let cancelled = false;
    fetchTeam()
      .then(
        (team) => !cancelled && (setMembers(team[0]), setInvitations(team[1])),
      )
      .catch((err) => !cancelled && setError(message(err)));
    return () => {
      cancelled = true;
    };
  }, [fetchTeam]);

  async function act(key: string, fn: () => Promise<unknown>) {
    setError(null);
    setBusy(key);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
    }
  }

  const canManage = (m: Member) =>
    isManager &&
    m.userId !== user?.id &&
    (m.role !== "owner" || org.role === "owner");
  const roleChoices: Role[] =
    org.role === "owner"
      ? ["owner", "admin", "practitioner", "assistant"]
      : INVITE_ROLES;

  async function leave() {
    if (
      !user ||
      !confirm(
        t("Quitter {0} ? Vous n’aurez plus accès à ses patients.", {
          0: org.name,
        }),
      )
    )
      return;
    setBusy("leave");
    try {
      await authFetch(`/organizations/current/members/${user.id}`, {
        method: "DELETE",
      });
      await reloadUser();
      router.push("/app");
    } catch (err) {
      setError(message(err));
      setBusy(null);
    }
  }

  return (
    <Card title={t("Équipe")} className="lg:col-span-2">
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {!members ? (
        <Spinner className="text-brand-700" />
      ) : (
        <ul className="divide-y divide-sand-200">
          {members.map((m) => (
            <li
              key={m.userId}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">
                  {m.firstName} {m.lastName}
                  {m.userId === user?.id && (
                    <span className="ms-2 text-sm font-normal text-ink/50">
                      {t("(vous)")}
                    </span>
                  )}
                </p>
                <p className="truncate text-sm text-ink/55">
                  {[m.professionalTitle, m.email].filter(Boolean).join(" · ")}
                </p>
              </div>
              {canManage(m) ? (
                <>
                  <select
                    aria-label={t("Rôle de {0} {1}", {
                      0: m.firstName,
                      1: m.lastName,
                    })}
                    value={m.role}
                    disabled={busy !== null}
                    onChange={(e) =>
                      act(`role-${m.userId}`, () =>
                        authFetch(
                          `/organizations/current/members/${m.userId}`,
                          {
                            method: "PATCH",
                            body: { role: e.target.value },
                          },
                        ),
                      )
                    }
                    className="h-9 rounded-lg border border-sand-200 bg-white px-2 text-sm"
                  >
                    {roleChoices.map((r) => (
                      <option key={r} value={r}>
                        {t(ROLE_LABELS[r])}
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="ghost"
                    className="h-9 px-3 text-red-700 hover:bg-red-50"
                    loading={busy === `remove-${m.userId}`}
                    disabled={busy !== null}
                    onClick={() => {
                      if (
                        confirm(
                          t(
                            "Retirer {0} {1} du cabinet ? Son accès est coupé immédiatement.",
                            { 0: m.firstName, 1: m.lastName },
                          ),
                        )
                      )
                        act(`remove-${m.userId}`, () =>
                          authFetch(
                            `/organizations/current/members/${m.userId}`,
                            { method: "DELETE" },
                          ),
                        );
                    }}
                  >
                    {t("Retirer")}
                  </Button>
                </>
              ) : (
                <span className="rounded-full bg-sand-100 px-3 py-1 text-sm text-ink/70">
                  {t(ROLE_LABELS[m.role])}
                </span>
              )}
              {m.userId === user?.id && user.organizations.length > 1 && (
                <Button
                  variant="ghost"
                  className="h-9 px-3"
                  loading={busy === "leave"}
                  disabled={busy !== null}
                  onClick={leave}
                >
                  {t("Quitter le cabinet")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {isManager && (
        <div className="mt-6 border-t border-sand-200 pt-6">
          <h3 className="font-medium text-ink">{t("Inviter un collègue")}</h3>
          <InviteForm
            onCreated={(inv) => {
              setCreated(inv);
              load().catch((err) => setError(message(err)));
            }}
          />
          {created?.acceptUrl && (
            <InviteLink
              org={org}
              invitation={created}
              onClose={() => setCreated(null)}
            />
          )}

          {invitations.length > 0 && (
            <>
              <h3 className="mt-6 text-sm font-medium text-ink/70">
                {t("Invitations en attente")}
              </h3>
              <ul className="mt-2 divide-y divide-sand-200">
                {invitations.map((i) => (
                  <li
                    key={i.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2.5 text-sm"
                  >
                    <span className="min-w-0 flex-1 truncate">
                      <span className="font-medium text-ink">{i.email}</span>
                      <span className="text-ink/55">
                        {" "}
                        · {t(ROLE_LABELS[i.role])} {t("· expire le")}{" "}
                        {formatDate(i.expiresAt)}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      className="h-8 px-3"
                      loading={busy === `revoke-${i.id}`}
                      disabled={busy !== null}
                      onClick={() =>
                        act(`revoke-${i.id}`, async () => {
                          await authFetch(
                            `/organizations/current/invitations/${i.id}`,
                            { method: "DELETE" },
                          );
                          if (created?.id === i.id) setCreated(null);
                        })
                      }
                    >
                      {t("Annuler")}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Card>
  );
}

function InviteForm({ onCreated }: { onCreated: (inv: Invitation) => void }) {
  const { authFetch } = useAuth();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InviteRole>("practitioner");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailError, setEmailError] = useState<string | undefined>();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setEmailError(undefined);
    setBusy(true);
    try {
      onCreated(
        await authFetch<Invitation>("/organizations/current/invitations", {
          method: "POST",
          body: { email, role },
        }),
      );
      setEmail("");
    } catch (err) {
      const issue =
        err instanceof ApiError
          ? err.issues.find((i) => i.path === "email")
          : undefined;
      if (issue) setEmailError(t("Adresse e-mail invalide"));
      else setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 space-y-3" noValidate>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem_auto] sm:items-start">
        <TextField
          label={t("E-mail")}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={emailError}
          placeholder="collegue@cabinet.ma"
          required
        />
        <SelectField
          label={t("Rôle")}
          value={role}
          onChange={(e) => setRole(e.target.value as InviteRole)}
        >
          {INVITE_ROLES.map((r) => (
            <option key={r} value={r}>
              {t(ROLE_LABELS[r])}
            </option>
          ))}
        </SelectField>
        <Button
          type="submit"
          loading={busy}
          disabled={!email.trim()}
          className="sm:mt-7"
        >
          {t("Créer le lien")}
        </Button>
      </div>
      <p className="text-[13px] text-ink/55">{t(ROLE_HINTS[role])}</p>
      {error && <Alert>{error}</Alert>}
    </form>
  );
}

/** Shown once, right after creating: the token is not stored, so the link can't be shown again. */
function InviteLink({
  org,
  invitation,
  onClose,
}: {
  org: Organization;
  invitation: Invitation;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const url = invitation.acceptUrl!;
  const text = t(
    "Bonjour, je vous invite à rejoindre {0} sur Taqrir. Ce lien est valable 7 jours : {1}",
    { 0: org.name, 1: url },
  );

  return (
    <div
      className="mt-4 rounded-xl border border-brand-200 bg-brand-50 p-4"
      role="status"
    >
      <p className="text-sm text-ink">
        {invitation.emailSent ? (
          <>
            {t("Invitation envoyée par e-mail à")}{" "}
            <span className="font-medium">{invitation.email}</span>
            {t(
              ". Vous pouvez aussi partager le lien vous-même : il est valable 7 jours et ne sera plus affiché ensuite.",
            )}
          </>
        ) : (
          <>
            {t("L’e-mail n’a pas pu être envoyé : transmettez ce lien à")}{" "}
            <span className="font-medium">{invitation.email}</span>
            {t(". Il est valable 7 jours et ne sera plus affiché ensuite.")}
          </>
        )}
      </p>
      <input
        readOnly
        value={url}
        aria-label={t("Lien d’invitation")}
        onFocus={(e) => e.target.select()}
        className="mt-3 w-full rounded-lg border border-sand-200 bg-white px-3 py-2 font-mono text-xs text-ink/80"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          className="h-9"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          }}
        >
          {copied ? t("Lien copié") : t("Copier le lien")}
        </Button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 items-center rounded-xl border border-sand-200 bg-white px-4 text-sm font-medium text-ink hover:bg-sand-100"
        >
          {t("WhatsApp")}
        </a>
        <a
          href={`mailto:${invitation.email}?subject=${encodeURIComponent(`Invitation : ${org.name}`)}&body=${encodeURIComponent(text)}`}
          className="inline-flex h-9 items-center rounded-xl border border-sand-200 bg-white px-4 text-sm font-medium text-ink hover:bg-sand-100"
        >
          {t("E-mail")}
        </a>
        <Button
          type="button"
          variant="ghost"
          className="ms-auto h-9"
          onClick={onClose}
        >
          {t("Fermer")}
        </Button>
      </div>
    </div>
  );
}
