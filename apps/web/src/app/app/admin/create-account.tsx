"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  SelectField,
  Spinner,
  TextField,
} from "@/components/ui";
import type { AdminAccount, OrgKind, Profession, Role } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { ROLE_HINTS, ROLE_LABELS } from "@/lib/labels";

type Mode = "solo" | "clinic" | "member";

const MODE_LABELS: Record<Mode, string> = {
  get solo() {
    return t("Indépendant");
  },
  get clinic() {
    return t("Cabinet ou centre");
  },
  get member() {
    return t("Membre d’un cabinet");
  },
};
const MODE_HINTS: Record<Mode, string> = {
  get solo() {
    return t("Un praticien seul : son propre cabinet, dont il est titulaire.");
  },
  get clinic() {
    return t(
      "Une structure à plusieurs : vous créez le cabinet et son titulaire, puis vous y ajoutez l’équipe.",
    );
  },
  get member() {
    return t(
      "Une personne qui rejoint un cabinet existant, avec un rôle et, si besoin, des catégories.",
    );
  },
};
const KIND_LABELS: Record<Exclude<OrgKind, "solo_practice">, string> = {
  get clinic() {
    return t("Cabinet de groupe");
  },
  get center() {
    return t("Centre");
  },
  get association() {
    return t("Association");
  },
};

type OrgSummary = {
  id: string;
  name: string;
  kind: OrgKind;
  city: string | null;
  memberCount: number;
};
type OrgDetail = Omit<OrgSummary, "memberCount"> & {
  categories: { id: string; name: string }[];
  members: {
    userId: string;
    firstName: string;
    lastName: string;
    email: string;
    role: Role;
    categories: { id: string; lead: boolean }[];
  }[];
};
type Created = {
  userId: string;
  organizationId: string;
  role: Role;
  existingAccount: boolean;
  emailSent: boolean;
  welcomeUrl: string | null;
};

const emptyPerson = {
  email: "",
  firstName: "",
  lastName: "",
  profession: "" as Profession | "",
  professionalTitle: "",
};

const message = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function CreateAccount({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const { authFetch } = useAuth();
  const [mode, setMode] = useState<Mode>("solo");
  const [person, setPerson] = useState(emptyPerson);
  const [existing, setExisting] = useState<AdminAccount | null>(null);
  const [checking, setChecking] = useState(false);
  const [org, setOrg] = useState({
    name: "",
    kind: "clinic" as Exclude<OrgKind, "solo_practice">,
    city: "",
  });
  const [target, setTarget] = useState<OrgDetail | null>(null);
  const [role, setRole] = useState<Role>("practitioner");
  const [cats, setCats] = useState<Record<string, "member" | "lead">>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);

  const isNew = !existing;
  const fullName =
    `${person.firstName.trim()} ${person.lastName.trim()}`.trim();

  async function checkEmail() {
    const email = person.email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return setExisting(null);
    setChecking(true);
    try {
      const list = await authFetch<AdminAccount[]>(
        `/admin/accounts?search=${encodeURIComponent(email)}`,
      );
      setExisting(list.find((a) => a.email === email) ?? null);
    } catch {
      setExisting(null);
    } finally {
      setChecking(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const p = {
      email: person.email.trim(),
      ...(isNew
        ? {
            firstName: person.firstName.trim(),
            lastName: person.lastName.trim(),
            profession: person.profession || null,
            professionalTitle: person.professionalTitle.trim() || null,
          }
        : {}),
    };
    let body: object;
    if (mode === "member") {
      if (!target) return setError(t("Choisissez le cabinet."));
      body = {
        mode: "member",
        organizationId: target.id,
        role,
        categories: Object.entries(cats).map(([id, k]) => ({
          id,
          lead: k === "lead",
        })),
        person: p,
      };
    } else {
      const name =
        mode === "solo"
          ? org.name.trim() ||
            (fullName ? t("Cabinet {0}", { 0: fullName }) : "")
          : org.name.trim();
      body = {
        mode: "organization",
        organization: {
          name,
          kind: mode === "solo" ? "solo_practice" : org.kind,
          city: org.city.trim() || null,
        },
        person: p,
      };
    }
    setBusy(true);
    try {
      setCreated(
        await authFetch<Created>("/admin/accounts", { method: "POST", body }),
      );
      onCreated();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  const reset = () => {
    setCreated(null);
    setPerson(emptyPerson);
    setExisting(null);
    setOrg({ name: "", kind: "clinic", city: "" });
    setCats({});
    setRole("practitioner");
    if (target)
      authFetch<OrgDetail>(`/admin/organizations/${target.id}`)
        .then(setTarget)
        .catch(() => {});
  };

  return (
    <section className="mt-8 rounded-2xl border border-sand-200 bg-white p-6">
      <div className="flex items-start justify-between gap-4">
        <h2 className="font-display text-2xl font-medium text-ink">
          {t("Créer un compte")}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="text-sm text-ink/55 hover:text-ink"
        >
          {t("Fermer")}
        </button>
      </div>

      {created ? (
        <CreatedNotice created={created} onAnother={reset} onClose={onClose} />
      ) : (
        <form onSubmit={submit} className="mt-5 space-y-6" noValidate>
          <div>
            <div
              className="inline-flex flex-wrap rounded-xl border border-sand-200 bg-sand-50 p-1"
              role="tablist"
            >
              {(["solo", "clinic", "member"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => {
                    setMode(m);
                    setError(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${mode === m ? "bg-brand-700 text-white" : "text-ink/60 hover:text-ink"}`}
                >
                  {MODE_LABELS[m]}
                </button>
              ))}
            </div>
            <p className="mt-2 text-sm text-ink/55">{MODE_HINTS[mode]}</p>
          </div>

          {mode === "member" && (
            <ClinicPicker
              value={target}
              onChange={(o) => (setTarget(o), setCats({}))}
            />
          )}

          {mode !== "member" && (
            <fieldset className="grid gap-4 sm:grid-cols-2">
              <legend className="mb-3 text-sm font-semibold text-ink">
                {mode === "solo" ? t("Le cabinet") : t("La structure")}
              </legend>
              <TextField
                label={mode === "solo" ? t("Nom du cabinet") : t("Nom")}
                value={org.name}
                placeholder={
                  mode === "solo" && fullName
                    ? t("Cabinet {0}", { 0: fullName })
                    : undefined
                }
                onChange={(e) => setOrg({ ...org, name: e.target.value })}
              />
              <TextField
                label={t("Ville")}
                value={org.city}
                onChange={(e) => setOrg({ ...org, city: e.target.value })}
              />
              {mode === "clinic" && (
                <SelectField
                  label={t("Type")}
                  value={org.kind}
                  onChange={(e) =>
                    setOrg({ ...org, kind: e.target.value as typeof org.kind })
                  }
                >
                  {(["clinic", "center", "association"] as const).map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABELS[k]}
                    </option>
                  ))}
                </SelectField>
              )}
            </fieldset>
          )}

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-sm font-semibold text-ink">
              {mode === "member" ? t("La personne") : t("Le titulaire")}
            </legend>
            <div className="sm:col-span-2">
              <TextField
                label={t("E-mail")}
                type="email"
                autoComplete="off"
                value={person.email}
                onChange={(e) => {
                  setPerson({ ...person, email: e.target.value });
                  setExisting(null);
                }}
                onBlur={checkEmail}
                hint={
                  checking ? (
                    <Spinner className="size-3.5 text-brand-600" />
                  ) : existing ? (
                    <span className="text-brand-700">
                      {t(
                        "Compte existant : {0} {1}. Il reçoit l’accès, sans autre changement.",
                        {
                          0: existing.firstName,
                          1: existing.lastName,
                        },
                      )}
                    </span>
                  ) : (
                    t(
                      "La personne reçoit un lien pour choisir son mot de passe.",
                    )
                  )
                }
              />
            </div>
            {isNew && (
              <>
                <TextField
                  label={t("Prénom")}
                  value={person.firstName}
                  onChange={(e) =>
                    setPerson({ ...person, firstName: e.target.value })
                  }
                />
                <TextField
                  label={t("Nom")}
                  value={person.lastName}
                  onChange={(e) =>
                    setPerson({ ...person, lastName: e.target.value })
                  }
                />
                <SelectField
                  label={t("Profession")}
                  value={person.profession}
                  onChange={(e) =>
                    setPerson({
                      ...person,
                      profession: e.target.value as Profession | "",
                    })
                  }
                >
                  <option value="">
                    {t("— Aucune (accueil, direction…)")}
                  </option>
                  <option value="speech_therapy">{t("Orthophonie")}</option>
                  <option value="psychology">{t("Psychologie")}</option>
                </SelectField>
                <TextField
                  label={t("Titre professionnel (facultatif)")}
                  placeholder={t("Orthophoniste diplômée")}
                  value={person.professionalTitle}
                  onChange={(e) =>
                    setPerson({ ...person, professionalTitle: e.target.value })
                  }
                />
              </>
            )}
          </fieldset>

          {mode === "member" && target && (
            <fieldset className="space-y-4">
              <legend className="mb-3 text-sm font-semibold text-ink">
                {t("Dans {0}", { 0: target.name })}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["owner", "admin", "practitioner", "assistant"] as const).map(
                  (r) => (
                    <label
                      key={r}
                      className={`flex cursor-pointer gap-3 rounded-xl border px-3 py-2.5 ${role === r ? "border-brand-500 bg-brand-50" : "border-sand-200"}`}
                    >
                      <input
                        type="radio"
                        name="role"
                        className="mt-1 accent-brand-700"
                        checked={role === r}
                        onChange={() => setRole(r)}
                      />
                      <span>
                        <span className="block text-sm font-medium text-ink">
                          {ROLE_LABELS[r]}
                        </span>
                        <span className="block text-xs text-ink/55">
                          {ROLE_HINTS[r]}
                        </span>
                      </span>
                    </label>
                  ),
                )}
              </div>
              {target.categories.length > 0 && (
                <div>
                  <p className="text-sm font-medium text-ink">
                    {t("Catégories")}
                  </p>
                  <p className="mt-0.5 text-xs text-ink/55">
                    {role === "owner" || role === "admin"
                      ? t(
                          "Titulaires et administrateurs voient déjà toutes les catégories.",
                        )
                      : t(
                          "Sans catégorie, la personne ne voit que les patients de tout le cabinet. Un responsable gère les membres et les modèles de sa catégorie.",
                        )}
                  </p>
                  <ul className="mt-2 divide-y divide-sand-200 rounded-xl border border-sand-200">
                    {target.categories.map((c) => (
                      <li
                        key={c.id}
                        className="flex items-center justify-between gap-3 px-3 py-2"
                      >
                        <span className="text-sm text-ink">{c.name}</span>
                        <select
                          aria-label={c.name}
                          value={cats[c.id] ?? ""}
                          onChange={(e) =>
                            setCats((all) => {
                              const next = { ...all };
                              if (!e.target.value) delete next[c.id];
                              else
                                next[c.id] = e.target.value as
                                  "member" | "lead";
                              return next;
                            })
                          }
                          className="h-9 rounded-lg border border-sand-200 bg-white px-2 text-sm"
                        >
                          <option value="">
                            {t("Pas dans cette catégorie")}
                          </option>
                          <option value="member">{t("Membre")}</option>
                          <option value="lead">{t("Responsable")}</option>
                        </select>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </fieldset>
          )}

          {error && <Alert>{error}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" loading={busy}>
              {existing && mode === "member"
                ? t("Donner l’accès")
                : t("Créer le compte")}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("Annuler")}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function ClinicPicker({
  value,
  onChange,
}: {
  value: OrgDetail | null;
  onChange: (o: OrgDetail | null) => void;
}) {
  const { authFetch } = useAuth();
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<OrgSummary[] | null>(null);
  const [loading, setLoading] = useState<string | null>(null);

  useEffect(() => {
    if (value) return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        authFetch<OrgSummary[]>(
          `/admin/organizations?search=${encodeURIComponent(search.trim())}`,
        )
          .then((list) => !cancelled && setResults(list))
          .catch(() => !cancelled && setResults([]));
      },
      search ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [authFetch, search, value]);

  const pick = async (id: string) => {
    setLoading(id);
    try {
      onChange(await authFetch<OrgDetail>(`/admin/organizations/${id}`));
    } finally {
      setLoading(null);
    }
  };

  if (value)
    return (
      <div className="rounded-xl border border-sand-200 bg-sand-50 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-medium text-ink">{value.name}</p>
            <p className="text-xs text-ink/55">
              {[value.city, t("{0} membre(s)", { 0: value.members.length })]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            {t("Changer")}
          </button>
        </div>
        <ul className="mt-3 space-y-1 text-sm text-ink/70">
          {value.members.map((m) => (
            <li key={m.userId}>
              {m.firstName} {m.lastName}{" "}
              <span className="text-ink/45">
                · {ROLE_LABELS[m.role]}
                {m.categories.length > 0 &&
                  ` · ${m.categories
                    .map((c) => {
                      const name = value.categories.find(
                        (x) => x.id === c.id,
                      )?.name;
                      return c.lead
                        ? t("{0} (responsable)", { 0: name ?? "" })
                        : name;
                    })
                    .join(", ")}`}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );

  return (
    <div>
      <TextField
        label={t("Cabinet")}
        type="search"
        placeholder={t("Nom ou ville du cabinet")}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <ul className="mt-2 max-h-64 divide-y divide-sand-200 overflow-auto rounded-xl border border-sand-200">
        {results === null ? (
          <li className="flex justify-center py-4 text-brand-600">
            <Spinner className="size-4" />
          </li>
        ) : results.length === 0 ? (
          <li className="px-3 py-3 text-sm text-ink/55">
            {t("Aucun cabinet trouvé.")}
          </li>
        ) : (
          results.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => pick(o.id)}
                className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start hover:bg-sand-50"
              >
                <span>
                  <span className="block text-sm font-medium text-ink">
                    {o.name}
                  </span>
                  <span className="block text-xs text-ink/50">
                    {[o.city, t("{0} membre(s)", { 0: o.memberCount })]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                {loading === o.id && (
                  <Spinner className="size-4 text-brand-600" />
                )}
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

function CreatedNotice({
  created,
  onAnother,
  onClose,
}: {
  created: Created;
  onAnother: () => void;
  onClose: () => void;
}) {
  return (
    <div className="mt-5 space-y-4">
      <p className="rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
        {created.existingAccount
          ? t(
              "Accès donné. La personne garde son mot de passe ; le cabinet apparaît dans son sélecteur.",
            )
          : t(
              "Compte créé. Le mobile sera confirmé à la première connexion, puis l’essai démarre.",
            )}{" "}
        {created.emailSent
          ? t("Un e-mail lui a été envoyé.")
          : t("L’e-mail n’a pas pu partir : transmettez le lien ci-dessous.")}
      </p>
      {created.welcomeUrl && <WelcomeLink url={created.welcomeUrl} />}
      <div className="flex gap-2">
        <Button onClick={onAnother}>{t("Créer un autre compte")}</Button>
        <Button variant="ghost" onClick={onClose}>
          {t("Fermer")}
        </Button>
      </div>
    </div>
  );
}

export function WelcomeLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="text-sm font-medium text-ink">
        {t("Lien pour choisir le mot de passe (valable 7 jours)")}
      </p>
      <div className="mt-1.5 flex gap-2">
        <input
          readOnly
          value={url}
          onFocus={(e) => e.target.select()}
          aria-label={t("Lien pour choisir le mot de passe")}
          className="h-10 min-w-0 flex-1 rounded-xl border border-sand-200 bg-sand-50 px-3 text-sm text-ink/70"
          dir="ltr"
        />
        <Button
          type="button"
          variant="secondary"
          className="h-10"
          onClick={() =>
            navigator.clipboard.writeText(url).then(() => setCopied(true))
          }
        >
          {copied ? t("Copié") : t("Copier")}
        </Button>
      </div>
      <p className="mt-1 text-xs text-ink/50">
        {t(
          "Ce lien donne accès au compte : ne le transmettez qu’à la personne concernée.",
        )}
      </p>
    </div>
  );
}
