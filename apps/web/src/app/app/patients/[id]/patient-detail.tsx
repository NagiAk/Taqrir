"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { CategoryChips, CategoryPicker } from "@/components/category-picker";
import { PatientForm } from "@/components/patient-form";
import { SessionList } from "@/components/session-list";
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  PageSpinner,
  SelectField,
  TextField,
} from "@/components/ui";
import {
  ApiError,
  type ConsentMethod,
  type ConsentRecord,
  type ConsentType,
  type Guardian,
  type PatientDetail,
  type Relationship,
  type SessionSummary,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCategories } from "@/lib/categories";
import {
  ageLabel,
  CONSENTS,
  formatBirthDate,
  formatDate,
  initials,
  LANG_LABELS,
  METHOD_LABELS,
  RELATIONSHIP_LABELS,
  SEX_LABELS,
} from "@/lib/labels";
import { BillingCard } from "./billing-card";
import { PrivacyCard } from "./privacy-card";
import { ProgressCard } from "./progress-card";
import { SharesCard } from "./shares-card";
import { TherapyCard } from "./therapy-card";

import { t } from "@/lib/i18n";
type Fetch = ReturnType<typeof useAuth>["authFetch"];

const errorText = (err: unknown) =>
  err instanceof Error ? err.message : t("Une erreur est survenue.");

export function PatientDetailView() {
  const { id } = useParams<{ id: string }>();
  const { user, org, authFetch } = useAuth();
  const [patient, setPatient] = useState<PatientDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authFetch<PatientDetail>(`/patients/${id}`)
      .then((p) => !cancelled && setPatient(p))
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiError && (err.status === 404 || err.status === 400)
            ? t("Ce dossier n’existe pas ou n’appartient pas à votre cabinet.")
            : t("Impossible de charger le dossier."),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [id, user, authFetch]);

  if (loadError) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-ink/70">{loadError}</p>
        <Link
          href="/app/patients"
          className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline"
        >
          {t("← Retour aux patients")}
        </Link>
      </div>
    );
  }
  if (!patient || !user) return <PageSpinner />;

  const isClinician = org?.role !== "assistant";
  const isMinor = patient.age !== null && patient.age < 18;
  const subtitle = [
    ageLabel(patient.age),
    patient.birthDate &&
      t(
        patient.sex === "female"
          ? "née le {0}"
          : patient.sex === "male"
            ? "né le {0}"
            : "né(e) le {0}",
        { 0: formatBirthDate(patient.birthDate) },
      ),
    patient.sex && SEX_LABELS[patient.sex],
  ]
    .filter(Boolean)
    .join(" · ");

  async function toggleArchive() {
    if (!patient) return;
    if (
      !patient.archived &&
      !window.confirm(
        t("Archiver le dossier de {0} {1} ?", {
          0: patient.firstName,
          1: patient.lastName,
        }),
      )
    )
      return;
    setArchiving(true);
    setError(null);
    try {
      setPatient(
        await authFetch<PatientDetail>(
          `/patients/${patient.id}/${patient.archived ? "restore" : "archive"}`,
          {
            method: "POST",
          },
        ),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setArchiving(false);
    }
  }

  return (
    <>
      <Link
        href="/app/patients"
        className="text-sm font-medium text-ink/55 hover:text-ink"
      >
        {t("← Patients")}
      </Link>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <span className="flex size-14 items-center justify-center rounded-full bg-brand-100 font-display text-xl font-medium text-brand-800">
            {initials(patient.firstName, patient.lastName)}
          </span>
          <div>
            <h1 className="font-display text-3xl font-medium tracking-tight text-ink">
              {patient.firstName} {patient.lastName}
              {patient.archived && (
                <span className="ms-3 rounded-full bg-sand-100 px-2.5 py-1 align-middle font-sans text-xs font-medium text-ink/55">
                  {t("Archivé")}
                </span>
              )}
            </h1>
            {subtitle && <p className="mt-1 text-ink/60">{subtitle}</p>}
          </div>
        </div>
        {isClinician && (
          <Button
            variant="secondary"
            onClick={toggleArchive}
            loading={archiving}
          >
            {patient.archived ? t("Restaurer le dossier") : t("Archiver")}
          </Button>
        )}
      </div>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-6">
          {isClinician && (
            <SessionsCard patient={patient} authFetch={authFetch} />
          )}
          {isClinician && (
            <TherapyCard patientId={patient.id} authFetch={authFetch} />
          )}
          {isClinician && (
            <ProgressCard patientId={patient.id} authFetch={authFetch} />
          )}
          <ConsentsCard
            patient={patient}
            isMinor={isMinor}
            authFetch={authFetch}
            onChange={setPatient}
          />
          <GuardiansCard
            patient={patient}
            authFetch={authFetch}
            onChange={setPatient}
          />
          {isClinician && (
            <SharesCard
              patient={patient}
              authFetch={authFetch}
              onSigned={() =>
                void authFetch<PatientDetail>(`/patients/${patient.id}`).then(
                  setPatient,
                )
              }
            />
          )}
        </div>

        <div className="space-y-6">
          <BillingCard patient={patient} authFetch={authFetch} />
          <PatientCategoriesCard
            patient={patient}
            authFetch={authFetch}
            onChange={setPatient}
          />
          <Card
            title={t("Informations")}
            action={
              !editing && (
                <button
                  onClick={() => setEditing(true)}
                  className="text-sm font-medium text-brand-700 hover:underline"
                >
                  {t("Modifier")}
                </button>
              )
            }
          >
            {editing ? (
              <PatientForm
                initial={patient}
                submitLabel={t("Enregistrer")}
                onCancel={() => setEditing(false)}
                onSubmit={async (input) => {
                  setPatient(
                    await authFetch<PatientDetail>(`/patients/${patient.id}`, {
                      method: "PATCH",
                      body: input,
                    }),
                  );
                  setEditing(false);
                }}
              />
            ) : (
              <dl className="space-y-4 text-sm">
                <Info label={t("Téléphone")} value={patient.phone} />
                <Info label={t("E-mail")} value={patient.email} />
                <Info
                  label={t("Langue principale")}
                  value={
                    patient.preferredLanguage &&
                    LANG_LABELS[patient.preferredLanguage]
                  }
                />
                <Info label={t("Notes")} value={patient.notes} multiline />
              </dl>
            )}
          </Card>
          {isClinician && (
            <PrivacyCard
              patient={patient}
              authFetch={authFetch}
              canErase={org?.role === "owner" || org?.role === "admin"}
            />
          )}
        </div>
      </div>
    </>
  );
}

function Info({
  label,
  value,
  multiline,
}: {
  label: string;
  value: string | null | undefined;
  multiline?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wider text-ink/45">
        {label}
      </dt>
      <dd
        className={`mt-1 text-ink ${multiline ? "whitespace-pre-line leading-relaxed" : ""}`}
      >
        {value || <span className="text-ink/35">{t("Non renseigné")}</span>}
      </dd>
    </div>
  );
}

function SessionsCard({
  patient,
  authFetch,
}: {
  patient: PatientDetail;
  authFetch: Fetch;
}) {
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    authFetch<SessionSummary[]>(`/sessions?patientId=${patient.id}`)
      .then((list) => !cancelled && setSessions(list))
      .catch(() => !cancelled && setSessions([]));
    return () => {
      cancelled = true;
    };
  }, [patient.id, authFetch]);

  const canStart = !patient.archived && patient.consents.data_processing;
  return (
    <Card
      title={t("Séances")}
      action={
        canStart && (
          <ButtonLink
            href={`/app/sessions/new?patientId=${patient.id}`}
            className="h-9 px-4"
          >
            {t("Nouvelle séance")}
          </ButtonLink>
        )
      }
    >
      {sessions === null ? (
        <p className="text-sm text-ink/45">{t("Chargement…")}</p>
      ) : sessions.length ? (
        <SessionList sessions={sessions} showPatient={false} />
      ) : (
        <p className="text-sm text-ink/55">
          {patient.consents.data_processing
            ? t("Aucune séance pour l’instant.")
            : t(
                "Recueillez le consentement au traitement des données pour commencer une première séance.",
              )}
        </p>
      )}
    </Card>
  );
}

function ConsentsCard({
  patient,
  isMinor,
  authFetch,
  onChange,
}: {
  patient: PatientDetail;
  isMinor: boolean;
  authFetch: Fetch;
  onChange: (p: PatientDetail) => void;
}) {
  const granted = Object.values(patient.consents).filter(Boolean).length;
  return (
    <Card
      title={t("Consentements")}
      action={
        <span
          className={`text-sm ${granted === CONSENTS.length ? "text-brand-700" : "text-ink/55"}`}
        >
          {granted} / {CONSENTS.length} {t("recueillis")}
        </span>
      }
    >
      {isMinor && (
        <p className="mb-4 rounded-xl bg-sand-100 px-4 py-3 text-sm text-ink/70">
          {t(
            "Patient mineur : chaque consentement est donné par un parent ou tuteur.",
          )}
        </p>
      )}
      <ul className="divide-y divide-sand-200">
        {CONSENTS.map((c) => (
          <ConsentRow
            key={c.type}
            type={c.type}
            title={c.title}
            description={c.description}
            patient={patient}
            isMinor={isMinor}
            authFetch={authFetch}
            onChange={onChange}
          />
        ))}
      </ul>
      <ConsentHistory patient={patient} />
    </Card>
  );
}

function grantorLabel(record: ConsentRecord, guardians: Guardian[]): string {
  if (record.grantedBy === "patient") return t("le patient");
  const g = guardians.find((x) => x.id === record.guardianId);
  return g
    ? `${g.fullName} (${RELATIONSHIP_LABELS[g.relationship].toLowerCase()})`
    : t("un tuteur");
}

function ConsentRow({
  type,
  title,
  description,
  patient,
  isMinor,
  authFetch,
  onChange,
}: {
  type: ConsentType;
  title: string;
  description: string;
  patient: PatientDetail;
  isMinor: boolean;
  authFetch: Fetch;
  onChange: (p: PatientDetail) => void;
}) {
  const active = patient.consentHistory.find(
    (c) => c.type === type && !c.revokedAt,
  );
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const grantors = [
    ...(isMinor ? [] : [{ value: "patient", label: t("Le patient") }]),
    ...patient.guardians.map((g) => ({
      value: g.id,
      label: `${g.fullName} (${RELATIONSHIP_LABELS[g.relationship].toLowerCase()})`,
    })),
  ];
  const [chosenGrantor, setGrantor] = useState("");
  // Guardians can be added after this row mounts: fall back to the first valid choice.
  const grantor = grantors.some((g) => g.value === chosenGrantor)
    ? chosenGrantor
    : (grantors[0]?.value ?? "");
  const [method, setMethod] = useState<ConsentMethod>("paper_signed");

  async function grant(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body =
        grantor === "patient"
          ? { type, grantedBy: "patient", method }
          : { type, grantedBy: "guardian", guardianId: grantor, method };
      onChange(
        await authFetch<PatientDetail>(`/patients/${patient.id}/consents`, {
          method: "POST",
          body,
        }),
      );
      setOpen(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (
      !active ||
      !window.confirm(
        t("Enregistrer le retrait du consentement « {0} » ?", { 0: title }),
      )
    )
      return;
    setBusy(true);
    setError(null);
    try {
      onChange(
        await authFetch<PatientDetail>(
          `/patients/${patient.id}/consents/${active.id}/revoke`,
          { method: "POST" },
        ),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className={`size-2 shrink-0 rounded-full ${active ? "bg-brand-500" : "bg-sand-200"}`}
              aria-hidden
            />
            <p className="font-medium text-ink">{title}</p>
          </div>
          <p className="mt-1 ps-4 text-sm leading-relaxed text-ink/55">
            {description}
          </p>
          {active && (
            <p className="mt-2 ps-4 text-sm text-brand-700">
              {t("Recueilli le")} {formatDate(active.grantedAt)}{" "}
              {active.grantedBy === "patient"
                ? t("auprès du patient")
                : t("auprès de {0}", {
                    0: grantorLabel(active, patient.guardians),
                  })}{" "}
              · {METHOD_LABELS[active.method].toLowerCase()}
            </p>
          )}
        </div>
        {active ? (
          <Button
            variant="ghost"
            className="h-9 shrink-0 px-3 text-clay-500 hover:bg-clay-500/8"
            onClick={revoke}
            loading={busy}
          >
            {t("Retirer")}
          </Button>
        ) : (
          !open && (
            <Button
              variant="secondary"
              className="h-9 shrink-0 px-3"
              onClick={() => setOpen(true)}
            >
              {t("Recueillir")}
            </Button>
          )
        )}
      </div>

      {open && !active && (
        <form
          onSubmit={grant}
          className="mt-4 space-y-4 rounded-xl bg-sand-50 p-4"
        >
          {grantors.length === 0 ? (
            <p className="text-sm text-ink/70">
              {t("Ajoutez d’abord un parent ou tuteur ci-dessous.")}
            </p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label={t("Donné par")}
                value={grantor}
                onChange={(e) => setGrantor(e.target.value)}
              >
                {grantors.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </SelectField>
              <SelectField
                label={t("Recueilli par")}
                value={method}
                onChange={(e) => setMethod(e.target.value as ConsentMethod)}
              >
                <option value="paper_signed">
                  {METHOD_LABELS.paper_signed}
                </option>
                <option value="verbal_recorded">
                  {METHOD_LABELS.verbal_recorded}
                </option>
              </SelectField>
            </div>
          )}
          {error && <Alert>{error}</Alert>}
          <div className="flex gap-2">
            {grantors.length > 0 && (
              <Button type="submit" className="h-9 px-4" loading={busy}>
                {t("Enregistrer le consentement")}
              </Button>
            )}
            <Button
              type="button"
              variant="secondary"
              className="h-9 px-4"
              onClick={() => setOpen(false)}
            >
              {t("Annuler")}
            </Button>
          </div>
        </form>
      )}
      {error && !open && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
    </li>
  );
}

function ConsentHistory({ patient }: { patient: PatientDetail }) {
  if (patient.consentHistory.length === 0) return null;
  const titles = Object.fromEntries(CONSENTS.map((c) => [c.type, c.title]));
  return (
    <details className="mt-5 border-t border-sand-200 pt-4 text-sm">
      <summary className="cursor-pointer font-medium text-ink/60 hover:text-ink">
        {t("Historique (")}
        {patient.consentHistory.length})
      </summary>
      <ul className="mt-3 space-y-2">
        {patient.consentHistory.map((c) => (
          <li key={c.id} className="text-ink/65">
            <span className="font-medium text-ink/80">{titles[c.type]}</span>{" "}
            {t("— accordé le")} {formatDate(c.grantedAt)} {t("par")}{" "}
            {grantorLabel(c, patient.guardians)}
            {c.revokedAt && (
              <span className="text-clay-500">
                {" "}
                {t("· retiré le")} {formatDate(c.revokedAt)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function GuardiansCard({
  patient,
  authFetch,
  onChange,
}: {
  patient: PatientDetail;
  authFetch: Fetch;
  onChange: (p: PatientDetail) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({
    relationship: "mother" as Relationship,
    fullName: "",
    phone: "",
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (draft.fullName.trim().length < 2)
      return setError(t("Indiquez le nom complet."));
    setBusy("add");
    setError(null);
    try {
      onChange(
        await authFetch<PatientDetail>(`/patients/${patient.id}/guardians`, {
          method: "POST",
          body: {
            relationship: draft.relationship,
            fullName: draft.fullName.trim(),
            phone: draft.phone.trim() || null,
          },
        }),
      );
      setDraft({ relationship: "mother", fullName: "", phone: "" });
      setAdding(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function remove(g: Guardian) {
    if (!window.confirm(t("Retirer {0} du dossier ?", { 0: g.fullName })))
      return;
    setBusy(g.id);
    setError(null);
    try {
      onChange(
        await authFetch<PatientDetail>(
          `/patients/${patient.id}/guardians/${g.id}`,
          { method: "DELETE" },
        ),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card
      title={t("Parents et tuteurs")}
      action={
        !adding && (
          <button
            onClick={() => setAdding(true)}
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            {t("Ajouter")}
          </button>
        )
      }
    >
      {patient.guardians.length === 0 && !adding && (
        <p className="text-sm text-ink/50">
          {t("Aucun parent ou tuteur renseigné.")}
        </p>
      )}
      <ul className="divide-y divide-sand-200">
        {patient.guardians.map((g) => (
          <li
            key={g.id}
            className="flex items-center justify-between gap-4 py-3 first:pt-0"
          >
            <div>
              <p className="font-medium text-ink">{g.fullName}</p>
              <p className="text-sm text-ink/55">
                {t(RELATIONSHIP_LABELS[g.relationship])}
                {g.phone && ` · ${g.phone}`}
              </p>
            </div>
            <Button
              variant="ghost"
              className="h-8 px-3 text-ink/55"
              onClick={() => remove(g)}
              loading={busy === g.id}
            >
              {t("Retirer")}
            </Button>
          </li>
        ))}
      </ul>
      {adding && (
        <form
          onSubmit={add}
          className="mt-4 space-y-4 rounded-xl bg-sand-50 p-4"
        >
          <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
            <SelectField
              label={t("Lien")}
              value={draft.relationship}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  relationship: e.target.value as Relationship,
                }))
              }
            >
              {(Object.keys(RELATIONSHIP_LABELS) as Relationship[]).map((r) => (
                <option key={r} value={r}>
                  {t(RELATIONSHIP_LABELS[r])}
                </option>
              ))}
            </SelectField>
            <TextField
              label={t("Nom complet")}
              value={draft.fullName}
              onChange={(e) =>
                setDraft((d) => ({ ...d, fullName: e.target.value }))
              }
            />
          </div>
          <TextField
            label={t("Téléphone")}
            type="tel"
            value={draft.phone}
            onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))}
          />
          <div className="flex gap-2">
            <Button type="submit" className="h-9 px-4" loading={busy === "add"}>
              {t("Ajouter")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="h-9 px-4"
              onClick={() => setAdding(false)}
            >
              {t("Annuler")}
            </Button>
          </div>
        </form>
      )}
      {error && (
        <div className="mt-3">
          <Alert>{error}</Alert>
        </div>
      )}
    </Card>
  );
}

function PatientCategoriesCard({
  patient,
  authFetch,
  onChange,
}: {
  patient: PatientDetail;
  authFetch: Fetch;
  onChange: (p: PatientDetail) => void;
}) {
  const cats = useCategories();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  if (!cats.categories?.length) return null;

  const canEdit = cats.isClinicAdmin || cats.leadOf.size > 0;
  const locked = cats.categories
    .filter((c) => !cats.canManage(c.id))
    .map((c) => c.id);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await authFetch<PatientDetail | { id: string; hidden: true }>(
        `/patients/${patient.id}/categories`,
        {
          method: "PUT",
          body: { categoryIds: value },
        },
      );
      if ("hidden" in res) setHidden(true);
      else onChange(res);
      setEditing(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("Une erreur est survenue."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      title={t("Catégories")}
      action={
        canEdit &&
        !editing &&
        !hidden && (
          <button
            onClick={() => {
              setValue(patient.categories.map((c) => c.id));
              setEditing(true);
            }}
            className="text-sm font-medium text-brand-700 hover:underline"
          >
            {t("Modifier")}
          </button>
        )
      }
    >
      {hidden ? (
        <p className="rounded-xl bg-sand-50 px-4 py-3 text-sm text-ink/70">
          {t(
            "Dossier reclassé : il ne fait plus partie de vos catégories et vous n’y aurez plus accès.",
          )}
        </p>
      ) : editing ? (
        <div className="space-y-4">
          <CategoryPicker
            label={t("Catégories du dossier")}
            options={cats.categories}
            value={value}
            onChange={setValue}
            locked={locked}
            hint={
              value.length
                ? t(
                    "Visible par les membres de ces catégories et par les administrateurs.",
                  )
                : t("Sans catégorie : visible par tout le cabinet.")
            }
          />
          {error && <Alert>{error}</Alert>}
          <div className="flex gap-2">
            <Button onClick={save} loading={saving}>
              {t("Enregistrer")}
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              {t("Annuler")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2 text-sm">
          <CategoryChips categories={patient.categories} />
          <p className="text-ink/50">
            {patient.categories.length
              ? t(
                  "Visible par les membres de ces catégories et par les administrateurs.",
                )
              : t("Visible par tout le cabinet.")}
          </p>
        </div>
      )}
    </Card>
  );
}
