"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  PageSpinner,
  SelectField,
  Spinner,
  TextField,
} from "@/components/ui";
import type {
  AccessStatus,
  AdminAccount,
  AdminHistoryEntry,
  PaymentMethod,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { sendPayment } from "@/lib/invoicing";
import { formatDate, formatDateTime } from "@/lib/labels";
import { formatPhone } from "@/lib/phone";
import { CreateAccount, WelcomeLink } from "./create-account";

import { t, forwardArrow } from "@/lib/i18n";
const STATUS_LABELS: Record<AccessStatus, string> = {
  get phone_required() {
    return t("Mobile à confirmer");
  },
  get trial() {
    return t("Essai");
  },
  get active() {
    return t("Actif");
  },
  get expired() {
    return t("Expiré");
  },
  get suspended() {
    return t("Suspendu");
  },
};
const STATUS_TONES: Record<AccessStatus, string> = {
  phone_required: "bg-sand-100 text-ink/60",
  trial: "bg-brand-50 text-brand-700",
  active: "bg-brand-100 text-brand-800",
  expired: "bg-clay-500/10 text-clay-500",
  suspended: "bg-clay-500/10 text-clay-500",
};
const METHOD_LABELS: Record<PaymentMethod, string> = {
  get bank_transfer() {
    return t("Virement");
  },
  get cash() {
    return t("Espèces");
  },
  get cheque() {
    return t("Chèque");
  },
  get card_cmi() {
    return t("Carte (CMI)");
  },
};

type SupportAccess = {
  id: string;
  reason: string;
  startedAt: string;
  endedAt: string | null;
  admin: { firstName: string; lastName: string };
};

const message = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function AdminAccounts() {
  const { user, authFetch } = useAuth();
  const [search, setSearch] = useState(useSearchParams().get("search") ?? "");
  const [status, setStatus] = useState<AccessStatus | "">("");
  const [accounts, setAccounts] = useState<AdminAccount[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!user?.isPlatformAdmin) return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        setLoading(true);
        const params = new URLSearchParams();
        if (search.trim()) params.set("search", search.trim());
        if (status) params.set("status", status);
        authFetch<AdminAccount[]>(`/admin/accounts?${params}`)
          .then((list) => !cancelled && (setAccounts(list), setError(null)))
          .catch((err) => !cancelled && setError(message(err)))
          .finally(() => !cancelled && setLoading(false));
      },
      search ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [user?.isPlatformAdmin, authFetch, search, status, reload]);

  if (!user) return <PageSpinner />;
  if (!user.isPlatformAdmin)
    return <p className="text-ink/60">{t("Page introuvable.")}</p>;

  const replace = (a: AdminAccount) =>
    setAccounts((list) => list?.map((x) => (x.id === a.id ? a : x)) ?? null);

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h2 className="font-display text-3xl font-medium tracking-tight text-ink">
          {t("Comptes")}
        </h2>
        {!creating && (
          <Button onClick={() => setCreating(true)}>
            {t("Créer un compte")}
          </Button>
        )}
      </div>
      <p className="mt-2 max-w-2xl text-ink/60">
        {t(
          "Chaque compte a son essai de 14 jours (à partir de la confirmation du mobile), puis un abonnement que vous activez à réception du paiement.",
        )}
      </p>

      {creating && (
        <CreateAccount
          onClose={() => setCreating(false)}
          onCreated={() => setReload((n) => n + 1)}
        />
      )}

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <div className="relative min-w-64 flex-1">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Nom, e-mail ou téléphone")}
            aria-label={t("Rechercher un compte")}
            className="h-11 w-full rounded-xl border border-sand-200 bg-white px-4 text-[15px] text-ink placeholder:text-ink/40 focus:border-brand-500 focus:outline-none"
          />
          {loading && (
            <Spinner className="absolute end-3.5 top-3.5 text-brand-600" />
          )}
        </div>
        <div
          className="inline-flex flex-wrap rounded-xl border border-sand-200 bg-white p-1"
          role="tablist"
          aria-label={t("Statut")}
        >
          {(
            [
              "",
              "trial",
              "expired",
              "active",
              "phone_required",
              "suspended",
            ] as const
          ).map((s) => (
            <button
              key={s || "all"}
              role="tab"
              aria-selected={status === s}
              onClick={() => setStatus(s)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${status === s ? "bg-brand-700 text-white" : "text-ink/60 hover:text-ink"}`}
            >
              {s ? STATUS_LABELS[s] : t("Tous")}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      <div className="mt-6 divide-y divide-sand-200 overflow-hidden rounded-2xl border border-sand-200 bg-white">
        {accounts === null ? (
          <div className="flex justify-center py-10 text-brand-600">
            <Spinner className="size-5" />
          </div>
        ) : accounts.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-ink/55">
            {t("Aucun compte ne correspond.")}
          </p>
        ) : (
          accounts.map((a) => (
            <AccountRow
              key={a.id}
              account={a}
              open={open === a.id}
              onToggle={() => setOpen(open === a.id ? null : a.id)}
              onChange={replace}
              self={a.id === user.id}
            />
          ))
        )}
      </div>
    </>
  );
}

function AccountRow({
  account: a,
  open,
  onToggle,
  onChange,
  self,
}: {
  account: AdminAccount;
  open: boolean;
  onToggle: () => void;
  onChange: (a: AdminAccount) => void;
  self: boolean;
}) {
  const s = a.access;
  const until =
    a.isPlatformAdmin && s.status === "active"
      ? t("Équipe Taqrir")
      : s.status === "trial" && s.trialEndsAt
        ? t("jusqu’au {0} ({1} j)", {
            0: formatDate(s.trialEndsAt),
            1: s.daysLeft,
          })
        : s.status === "active" && s.paidUntil
          ? t("jusqu’au {0} ({1} j)", {
              0: formatDate(s.paidUntil),
              1: s.daysLeft,
            })
          : s.status === "expired"
            ? t("depuis le {0}", {
                0: formatDate((s.paidUntil ?? s.trialEndsAt)!),
              })
            : "";
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className="grid w-full grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_auto] items-center gap-4 px-6 py-4 text-start transition hover:bg-sand-50"
      >
        <div className="min-w-0">
          <p className="truncate font-medium text-ink">
            {a.firstName} {a.lastName}
          </p>
          <p className="truncate text-xs text-ink/50">
            {a.email} · {formatPhone(a.phone) || t("pas de mobile")}
            {a.phone && !a.phoneVerifiedAt && t(" (non confirmé)")}
          </p>
        </div>
        <p className="truncate text-sm text-ink/60">{a.clinics ?? "—"}</p>
        <div className="text-end">
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_TONES[s.status]}`}
          >
            {t(STATUS_LABELS[s.status])}
          </span>
          <p className="mt-1 text-xs text-ink/45">{until}</p>
        </div>
      </button>
      {open && <AccountActions account={a} onChange={onChange} self={self} />}
    </div>
  );
}

function AccountActions({
  account: a,
  onChange,
  self,
}: {
  account: AdminAccount;
  onChange: (a: AdminAccount) => void;
  self: boolean;
}) {
  const { authFetch, startImpersonation } = useAuth();
  const router = useRouter();
  const [history, setHistory] = useState<AdminHistoryEntry[] | null>(null);
  const [accesses, setAccesses] = useState<SupportAccess[] | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [form, setForm] = useState({
    months: "1",
    amount: "",
    method: "bank_transfer" as PaymentMethod,
    reference: "",
  });
  const [trialDays, setTrialDays] = useState("7");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [welcome, setWelcome] = useState<string | null>(null);
  const base = `/admin/accounts/${a.id}`;

  async function openAccount(e: FormEvent) {
    e.preventDefault();
    if (!reason || reason.trim().length < 5)
      return setError(t("Indiquez le motif (5 caractères au moins)."));
    setBusy("impersonate");
    setError(null);
    try {
      await startImpersonation(a.id, reason.trim());
      router.push("/app");
    } catch (err) {
      setError(message(err));
      setBusy(null);
    }
  }

  async function newWelcomeLink() {
    setBusy("welcome");
    setError(null);
    setDone(null);
    try {
      const res = await authFetch<{ welcomeUrl: string; emailSent: boolean }>(
        `${base}/welcome-link`,
        { method: "POST" },
      );
      setWelcome(res.welcomeUrl);
      setDone(
        res.emailSent
          ? t("Nouveau lien envoyé par e-mail ; l’ancien ne marche plus.")
          : t("L’e-mail n’a pas pu partir : transmettez le lien ci-dessous."),
      );
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    let cancelled = false;
    authFetch<AdminHistoryEntry[]>(`${base}/history`)
      .then((h) => !cancelled && setHistory(h))
      .catch(() => {});
    authFetch<SupportAccess[]>(`${base}/impersonations`)
      .then((h) => !cancelled && setAccesses(h))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authFetch, base]);

  async function act(
    key: string,
    fn: () => Promise<{ access: AdminAccount["access"] }>,
    note: string,
    patch: Partial<AdminAccount> = {},
  ) {
    setBusy(key);
    setError(null);
    setDone(null);
    try {
      const res = await fn();
      onChange({ ...a, ...patch, access: res.access });
      setDone(note);
      if (key === "pay") setForm((f) => ({ ...f, amount: "", reference: "" }));
    } catch (err) {
      setError(message(err));
    } finally {
      if (key === "pay" || key === "cancel")
        await authFetch<AdminHistoryEntry[]>(`${base}/history`)
          .then(setHistory)
          .catch(() => {});
      setBusy(null);
    }
  }

  function pay(e: FormEvent) {
    e.preventDefault();
    const amountMad = Number(form.amount.replace(",", "."));
    if (!Number.isFinite(amountMad) || amountMad < 0)
      return setError(t("Montant invalide."));
    const months = Number(form.months);
    void act(
      "pay",
      () =>
        sendPayment((allowDuplicate) =>
          authFetch(`${base}/activate`, {
            method: "POST",
            body: {
              months,
              amountMad,
              method: form.method,
              reference: form.reference.trim() || null,
              allowDuplicate,
            },
          }),
        ),
      t("Paiement enregistré : {0} mois ajouté{1}.", {
        0: months,
        1: months > 1 ? "s" : "",
      }),
    );
  }

  // Only the latest can go: the others end where the next one starts.
  const latest = history
    ?.filter((h) => h.status === "active")
    .reduce<AdminHistoryEntry | null>(
      (last, h) => (!last || h.end > last.end ? h : last),
      null,
    );

  return (
    <div className="grid gap-6 border-t border-sand-100 bg-sand-50/50 px-6 py-5 lg:grid-cols-2">
      <form onSubmit={pay} className="space-y-3">
        <p className="text-sm font-medium text-ink">
          {t("Enregistrer un paiement")}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={t("Durée")}
            value={form.months}
            onChange={(e) => setForm({ ...form, months: e.target.value })}
          >
            {[1, 3, 6, 12].map((m) => (
              <option key={m} value={m}>
                {m} {t("mois")}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t("Montant (MAD)")}
            inputMode="decimal"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })}
            required
          />
          <SelectField
            label={t("Moyen")}
            value={form.method}
            onChange={(e) =>
              setForm({ ...form, method: e.target.value as PaymentMethod })
            }
          >
            {(Object.keys(METHOD_LABELS) as PaymentMethod[]).map((m) => (
              <option key={m} value={m}>
                {t(METHOD_LABELS[m])}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t("Référence")}
            value={form.reference}
            onChange={(e) => setForm({ ...form, reference: e.target.value })}
            placeholder={t("N° de virement…")}
          />
        </div>
        <Button type="submit" loading={busy === "pay"} disabled={!form.amount}>
          {t("Activer")}
        </Button>
        <p className="text-xs text-ink/50">
          {t(
            "La période démarre aujourd’hui, ou à la fin de la période en cours si elle n’est pas terminée.",
          )}
        </p>
      </form>

      <div className="space-y-5">
        <div>
          <p className="text-sm font-medium text-ink">
            {t("Prolonger l’essai")}
          </p>
          <div className="mt-2 flex items-end gap-2">
            <TextField
              label={t("Jours")}
              inputMode="numeric"
              value={trialDays}
              onChange={(e) => setTrialDays(e.target.value.replace(/\D/g, ""))}
              className="w-24"
            />
            <Button
              variant="secondary"
              loading={busy === "trial"}
              disabled={!trialDays}
              onClick={() =>
                void act(
                  "trial",
                  () =>
                    authFetch(`${base}/trial`, {
                      method: "POST",
                      body: { days: Number(trialDays) },
                    }),
                  t("Essai prolongé de {0} jours.", { 0: trialDays }),
                )
              }
            >
              {t("Prolonger")}
            </Button>
          </div>
        </div>

        {!self && (
          <div>
            <p className="text-sm font-medium text-ink">
              {a.suspendedAt ? t("Compte suspendu") : t("Suspendre le compte")}
            </p>
            <p className="mt-1 text-xs text-ink/50">
              {t("Bloque l’accès aux dossiers, quel que soit l’abonnement.")}
            </p>
            <Button
              variant="ghost"
              className={`mt-2 ${a.suspendedAt ? "" : "text-clay-500 hover:bg-clay-500/10"}`}
              loading={busy === "suspend"}
              onClick={() => {
                const suspended = !a.suspendedAt;
                if (
                  suspended &&
                  !window.confirm(
                    t("Suspendre le compte de {0} {1} ?", {
                      0: a.firstName,
                      1: a.lastName,
                    }),
                  )
                )
                  return;
                void act(
                  "suspend",
                  () =>
                    authFetch(`${base}/suspend`, {
                      method: "POST",
                      body: { suspended },
                    }),
                  suspended ? t("Compte suspendu.") : t("Compte réactivé."),
                  { suspendedAt: suspended ? new Date().toISOString() : null },
                );
              }}
            >
              {a.suspendedAt ? t("Lever la suspension") : t("Suspendre")}
            </Button>
          </div>
        )}

        {!self && !a.isPlatformAdmin && (
          <div>
            <p className="text-sm font-medium text-ink">
              {t("Accéder au compte")}
            </p>
            <p className="mt-1 text-xs text-ink/50">
              {t(
                "Pour assister la personne : vous voyez son compte comme elle, 30 minutes au plus, dans cet onglet. Elle reçoit un e-mail avec le motif, et tout ce que vous faites est enregistré à votre nom. Mot de passe, mobile et sécurité restent hors d’atteinte.",
              )}
            </p>
            {reason === null ? (
              <Button
                variant="secondary"
                className="mt-2"
                onClick={() => setReason("")}
              >
                {t("Accéder au compte")}
              </Button>
            ) : (
              <form
                onSubmit={openAccount}
                className="mt-2 flex flex-wrap items-end gap-2"
              >
                <TextField
                  label={t("Motif (envoyé à la personne)")}
                  className="min-w-64 flex-1"
                  value={reason}
                  maxLength={300}
                  autoFocus
                  placeholder={t(
                    "Ex. : demande d’aide pour imprimer un compte rendu",
                  )}
                  onChange={(e) => setReason(e.target.value)}
                />
                <Button type="submit" loading={busy === "impersonate"}>
                  {t("Ouvrir le compte")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setReason(null)}
                >
                  {t("Annuler")}
                </Button>
              </form>
            )}
            {accesses && accesses.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-ink/55">
                {accesses.slice(0, 5).map((x) => (
                  <li key={x.id}>
                    {formatDateTime(x.startedAt)} · {x.admin.firstName}{" "}
                    {x.admin.lastName} · {x.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {!a.lastLoginAt && !self && (
          <div>
            <p className="text-sm font-medium text-ink">
              {t("Jamais connecté")}
            </p>
            <p className="mt-1 text-xs text-ink/50">
              {t(
                "Envoie un nouveau lien pour choisir le mot de passe (valable 7 jours).",
              )}
            </p>
            <Button
              variant="secondary"
              className="mt-2"
              loading={busy === "welcome"}
              onClick={newWelcomeLink}
            >
              {t("Nouveau lien d’accès")}
            </Button>
            {welcome && (
              <div className="mt-3">
                <WelcomeLink url={welcome} />
              </div>
            )}
          </div>
        )}

        {error && <Alert>{error}</Alert>}
        {done && <p className="text-sm text-brand-700">{done}</p>}

        <div>
          <p className="text-sm font-medium text-ink">{t("Historique")}</p>
          {history === null ? (
            <Spinner className="mt-2 text-brand-600" />
          ) : history.length === 0 ? (
            <p className="mt-1 text-sm text-ink/50">{t("Aucun paiement.")}</p>
          ) : (
            <ul className="mt-2 space-y-1.5 text-sm text-ink/70">
              {history.map((h) => (
                <li
                  key={h.id}
                  className={h.status === "cancelled" ? "text-ink/45" : ""}
                >
                  {formatDate(h.start)} {forwardArrow()} {formatDate(h.end)} ·{" "}
                  {h.amountMadCents !== null
                    ? t("{0} MAD", {
                        0: (h.amountMadCents / 100).toLocaleString("fr-MA"),
                      })
                    : "—"}
                  {h.method && ` · ${METHOD_LABELS[h.method]}`}
                  {h.reference && ` · ${h.reference}`}
                  {h.recordedBy && (
                    <span className="text-ink/45">
                      {" "}
                      {t("· par")} {h.recordedBy}
                    </span>
                  )}
                  {h.status === "cancelled" && (
                    <span className="ms-2 text-clay-500">{t("annulé")}</span>
                  )}
                  {h.id === latest?.id && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      className="ms-2 font-medium text-clay-500 hover:underline"
                      onClick={() => {
                        if (
                          window.confirm(
                            t(
                              "Annuler ce paiement ? Les mois ajoutés seront retirés. L’argent est à rembourser vous-même.",
                            ),
                          )
                        )
                          void act(
                            "cancel",
                            () =>
                              authFetch(`${base}/periods/${h.id}/cancel`, {
                                method: "POST",
                              }),
                            t("Paiement annulé."),
                          );
                      }}
                    >
                      {t("Annuler")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-xs text-ink/45">
          {t("Inscrit le")} {formatDate(a.createdAt)}
          {a.lastLoginAt &&
            t(" · dernière connexion le {0}", { 0: formatDate(a.lastLoginAt) })}
        </p>
      </div>
    </div>
  );
}
