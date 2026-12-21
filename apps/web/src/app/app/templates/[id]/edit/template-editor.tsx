"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { TemplateForm, type Answers } from "@/components/template-form";
import { Alert, Button, PageSpinner } from "@/components/ui";
import { ApiError, type LocalizedText, type TemplateDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  FIELD_TYPES,
  LIMITS,
  fromDraft,
  isChoice,
  isNumeric,
  LIMITS_NORMS,
  moveItem,
  newBand,
  newField,
  newNorms,
  newOption,
  newSection,
  snapshot,
  toDraft,
  validate,
  type Draft,
  type DraftField,
  type DraftNorms,
  type DraftSection,
  type EditLang,
  type FieldType,
} from "@/lib/template-draft";

import { t } from "@/lib/i18n";
const cx = (...c: (string | false | null | undefined)[]) =>
  c.filter(Boolean).join(" ");
const inputClass =
  "w-full rounded-lg border border-sand-200 bg-white px-3 py-2 text-sm text-ink placeholder:text-ink/35 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/15";

type Errors = ReturnType<typeof validate>;

export function TemplateEditor() {
  const { id } = useParams<{ id: string }>();
  const { user, org, authFetch } = useAuth();
  const [template, setTemplate] = useState<TemplateDetail | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saved, setSaved] = useState<string>("");
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    authFetch<TemplateDetail>(`/templates/${id}`)
      .then((tpl) => {
        if (cancelled) return;
        const d = toDraft(tpl);
        setTemplate(tpl);
        setDraft(d);
        setSaved(snapshot(d));
      })
      .catch(
        () =>
          !cancelled &&
          setLoadError(
            t(
              "Ce modèle n’existe pas ou n’est pas accessible depuis votre cabinet.",
            ),
          ),
      );
    return () => {
      cancelled = true;
    };
  }, [id, user, authFetch]);

  if (loadError) return <Blocked text={loadError} href="/app/templates" />;
  if (!template || !draft) return <PageSpinner />;
  if (template.builtin) {
    return (
      <Blocked
        text={t(
          "Les modèles Taqrir ne se modifient pas directement : dupliquez-le pour l’adapter.",
        )}
        href={`/app/templates/${id}`}
      />
    );
  }
  if (org?.role === "assistant") {
    return (
      <Blocked
        text={t("Votre rôle ne permet pas de modifier les modèles.")}
        href={`/app/templates/${id}`}
      />
    );
  }

  return (
    <Editor
      template={template}
      draft={draft}
      setDraft={(fn) => setDraft((d) => (d ? fn(d) : d))}
      dirty={snapshot(draft) !== saved}
      onSaved={(tpl) => {
        const d = toDraft(tpl);
        setTemplate(tpl);
        setDraft(d);
        setSaved(snapshot(d));
      }}
    />
  );
}

function Blocked({ text, href }: { text: string; href: string }) {
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <p className="text-ink/70">{text}</p>
      <Link
        href={href}
        className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline"
      >
        {t("← Retour")}
      </Link>
    </div>
  );
}

function Editor({
  template,
  draft,
  setDraft,
  dirty,
  onSaved,
}: {
  template: TemplateDetail;
  draft: Draft;
  setDraft: (fn: (d: Draft) => Draft) => void;
  dirty: boolean;
  onSaved: (tpl: TemplateDetail) => void;
}) {
  const plainDraft = useSearchParams().get("draft") === "plain";
  const { authFetch } = useAuth();
  const [lang, setLang] = useState<EditLang>("fr");
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [errors, setErrors] = useState<Errors | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<{
    text: string;
    conflict?: boolean;
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<Answers>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const previewDefinition = useMemo(
    () => (tab === "preview" ? fromDraft(draft) : null),
    [tab, draft],
  );

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const shown = errors ? validate(draft) : null;

  const updateSection = (uid: string, fn: (s: DraftSection) => DraftSection) =>
    setDraft((d) => ({
      ...d,
      sections: d.sections.map((s) => (s.uid === uid ? fn(s) : s)),
    }));
  const updateField = (
    sectionUid: string,
    fieldUid: string,
    fn: (f: DraftField) => DraftField,
  ) =>
    updateSection(sectionUid, (s) => ({
      ...s,
      fields: s.fields.map((f) => (f.uid === fieldUid ? fn(f) : f)),
    }));
  const toggle = (uid: string, value?: boolean) =>
    setOpen((o) => {
      const next = new Set(o);
      if (value ?? !next.has(uid)) next.add(uid);
      else next.delete(uid);
      return next;
    });

  async function save() {
    const result = validate(draft);
    setErrors(result);
    setSaveError(null);
    setNotice(null);
    if (result.count) {
      setTab("edit");
      const first = Object.keys(result.byUid)[0];
      if (first) {
        toggle(first, true);
        requestAnimationFrame(() =>
          document
            .getElementById(`item-${first}`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" }),
        );
      } else window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setSaving(true);
    try {
      const updated = await authFetch<TemplateDetail>(
        `/templates/${template.id}`,
        {
          method: "PATCH",
          body: {
            title: draft.title.trim(),
            description: draft.description.trim() || null,
            definition: fromDraft(draft),
            baseVersion: template.version,
          },
        },
      );
      setErrors(null);
      setNotice(
        updated.version > template.version
          ? t(
              "Enregistré : version {0}. Les nouvelles séances l’utiliseront.",
              { 0: updated.version },
            )
          : t("Enregistré."),
      );
      onSaved(updated);
    } catch (err) {
      if (err instanceof ApiError && err.code === "version_conflict")
        setSaveError({ text: err.message, conflict: true });
      else if (err instanceof ApiError && err.issues.length) {
        setSaveError({
          text: t("Le modèle a été refusé : {0}", {
            0: err.issues.map((i) => i.message).join(" ; "),
          }),
        });
      } else
        setSaveError({
          text:
            err instanceof Error ? err.message : t("Une erreur est survenue."),
        });
    } finally {
      setSaving(false);
    }
  }

  const back = `/app/templates/${template.id}`;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href={back}
          onClick={(e) => {
            if (
              dirty &&
              !confirm(t("Quitter sans enregistrer vos modifications ?"))
            )
              e.preventDefault();
          }}
          className="text-sm font-medium text-ink/55 hover:text-ink"
        >
          {t("← Retour au modèle")}
        </Link>
        <span className="text-sm text-ink/50">
          {t("Version")} {template.version} {t("en service")}
        </span>
      </div>

      <div className="sticky top-14 z-10 -mx-6 mt-4 border-b lg:top-0 border-sand-200 bg-sand-50/95 px-6 py-3 backdrop-blur">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented
            label={t("Onglet")}
            value={tab}
            onChange={setTab}
            options={[
              { value: "edit", label: t("Modifier") },
              { value: "preview", label: t("Aperçu") },
            ]}
          />
          <Segmented
            label={t("Langue des libellés")}
            value={lang}
            onChange={setLang}
            options={[
              { value: "fr", label: t("Français") },
              { value: "ar", label: "العربية" },
            ]}
          />
          <div className="ms-auto flex items-center gap-3">
            <span className="text-sm text-ink/55" aria-live="polite">
              {dirty ? t("Modifications non enregistrées") : (notice ?? "")}
            </span>
            <Button onClick={save} loading={saving} disabled={!dirty}>
              {t("Enregistrer")}
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-6 space-y-3">
        {plainDraft && (
          <p className="rounded-xl bg-sand-100 px-4 py-3 text-sm text-ink/65">
            {t(
              "L’IA n’est pas configurée sur ce serveur : ce modèle reprend seulement les rubriques de votre description. Ajoutez les questions ci-dessous.",
            )}
          </p>
        )}
        {saveError && (
          <Alert>
            {saveError.text}
            {saveError.conflict && (
              <button
                onClick={() => window.location.reload()}
                className="ms-2 font-medium underline"
                type="button"
              >
                {t("Recharger")}
              </button>
            )}
          </Alert>
        )}
        {shown && shown.count > 0 && (
          <Alert>
            {shown.count === 1
              ? t("Un point à corriger")
              : t("{0} points à corriger", { 0: shown.count })}{" "}
            {t("avant d’enregistrer.")}
            {shown.general.length > 0 && " " + shown.general.join(" ")}
          </Alert>
        )}
      </div>

      {tab === "preview" && previewDefinition ? (
        <div className="mt-6">
          <p className="mb-6 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-800">
            {t(
              "Aperçu tel que le formulaire apparaîtra en séance. Rien n’est enregistré.",
            )}
          </p>
          <div dir={lang === "ar" ? "rtl" : undefined}>
            <TemplateForm
              definition={previewDefinition}
              lang={lang}
              values={preview}
              onChange={(key, value) =>
                setPreview((p) => {
                  const next = { ...p };
                  if (value === null) delete next[key];
                  else next[key] = value;
                  return next;
                })
              }
            />
          </div>
        </div>
      ) : (
        <div className="mt-6 space-y-6">
          <div className="space-y-3 rounded-2xl border border-sand-200 bg-white p-6">
            <label className="block">
              <span className="text-sm font-medium text-ink">
                {t("Titre du modèle")}
              </span>
              <input
                value={draft.title}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, title: e.target.value }))
                }
                className={cx(inputClass, "mt-1.5 h-11 text-base")}
                maxLength={200}
              />
            </label>
            <label className="block">
              <span className="text-sm font-medium text-ink">
                {t("Description")}
              </span>
              <textarea
                value={draft.description}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, description: e.target.value }))
                }
                rows={2}
                className={cx(inputClass, "mt-1.5")}
                maxLength={2000}
              />
            </label>
            <p className="text-[13px] text-ink/55">
              {t(
                "Les séances déjà créées gardent leur version du modèle. Vos changements s’appliquent aux nouvelles séances.",
              )}
              {lang === "ar" &&
                t(
                  " Vous traduisez les libellés en arabe : un libellé laissé vide s’affiche en français.",
                )}
            </p>
          </div>

          {draft.sections.map((section, si) => (
            <SectionEditor
              key={section.uid}
              index={si}
              count={draft.sections.length}
              section={section}
              sections={draft.sections}
              lang={lang}
              errors={shown?.byUid ?? {}}
              open={open}
              toggle={toggle}
              update={(fn) => updateSection(section.uid, fn)}
              updateField={(fieldUid, fn) =>
                updateField(section.uid, fieldUid, fn)
              }
              move={(delta) =>
                setDraft((d) => ({
                  ...d,
                  sections: moveItem(d.sections, si, delta),
                }))
              }
              remove={() => {
                if (
                  confirm(
                    t("Supprimer la rubrique « {0} » et ses {1} champ(s) ?", {
                      0: textIn(section.title, lang) || "sans titre",
                      1: section.fields.length,
                    }),
                  )
                )
                  setDraft((d) => ({
                    ...d,
                    sections: d.sections.filter((s) => s.uid !== section.uid),
                  }));
              }}
              moveFieldTo={(fieldUid, targetUid) =>
                setDraft((d) => {
                  const field = d.sections
                    .flatMap((s) => s.fields)
                    .find((f) => f.uid === fieldUid);
                  if (!field) return d;
                  return {
                    ...d,
                    sections: d.sections.map((s) =>
                      s.uid === targetUid
                        ? { ...s, fields: [...s.fields, field] }
                        : {
                            ...s,
                            fields: s.fields.filter((f) => f.uid !== fieldUid),
                          },
                    ),
                  };
                })
              }
            />
          ))}

          <Button
            variant="secondary"
            className="w-full border-dashed"
            disabled={draft.sections.length >= LIMITS.sections}
            onClick={() => {
              const s = newSection();
              setDraft((d) => ({ ...d, sections: [...d.sections, s] }));
              toggle(s.fields[0].uid, true);
              requestAnimationFrame(() =>
                document.getElementById(`title-${s.uid}`)?.focus(),
              );
            }}
          >
            {t("+ Ajouter une rubrique")}
          </Button>
        </div>
      )}
    </>
  );
}

function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-xl border border-sand-200 bg-white p-1"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-lg px-3.5 py-1.5 text-sm font-medium transition",
            value === o.value
              ? "bg-brand-700 text-white"
              : "text-ink/60 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const textIn = (text: LocalizedText, lang: EditLang) => text[lang] ?? "";
const withText = (
  text: LocalizedText,
  lang: EditLang,
  value: string,
): LocalizedText => ({ ...text, [lang]: value });

function LocalizedInput({
  value,
  lang,
  onChange,
  placeholder,
  label,
  id,
  className,
  invalid,
}: {
  value: LocalizedText;
  lang: EditLang;
  onChange: (v: LocalizedText) => void;
  placeholder: string;
  label: string;
  id?: string;
  className?: string;
  invalid?: boolean;
}) {
  const fallback = lang === "ar" ? value.fr : undefined;
  return (
    <input
      id={id}
      aria-label={label}
      aria-invalid={invalid || undefined}
      dir={lang === "ar" ? "rtl" : undefined}
      value={textIn(value, lang)}
      onChange={(e) => onChange(withText(value, lang, e.target.value))}
      placeholder={
        fallback ? t("{0} (à traduire)", { 0: fallback }) : placeholder
      }
      maxLength={500}
      className={cx(inputClass, invalid && "border-clay-500", className)}
    />
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
  danger,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-ink/50 transition hover:bg-sand-100 hover:text-ink disabled:pointer-events-none disabled:opacity-30",
        danger && "hover:bg-clay-500/10 hover:text-clay-500",
      )}
    >
      {children}
    </button>
  );
}

function SectionEditor({
  index,
  count,
  section,
  sections,
  lang,
  errors,
  open,
  toggle,
  update,
  updateField,
  move,
  remove,
  moveFieldTo,
}: {
  index: number;
  count: number;
  section: DraftSection;
  sections: DraftSection[];
  lang: EditLang;
  errors: Record<string, string>;
  open: Set<string>;
  toggle: (uid: string, value?: boolean) => void;
  update: (fn: (s: DraftSection) => DraftSection) => void;
  updateField: (fieldUid: string, fn: (f: DraftField) => DraftField) => void;
  move: (delta: -1 | 1) => void;
  remove: () => void;
  moveFieldTo: (fieldUid: string, targetUid: string) => void;
}) {
  const error = errors[section.uid];
  return (
    <section
      id={`item-${section.uid}`}
      className={cx(
        "scroll-mt-28 rounded-2xl border bg-white",
        error ? "border-clay-500" : "border-sand-200",
      )}
    >
      <header className="flex flex-wrap items-center gap-3 border-b border-sand-200 px-5 py-4">
        <span className="font-display text-sm text-brand-500">
          {String(index + 1).padStart(2, "0")}
        </span>
        <LocalizedInput
          id={`title-${section.uid}`}
          label={t("Titre de la rubrique {0}", { 0: index + 1 })}
          value={section.title}
          lang={lang}
          onChange={(title) => update((s) => ({ ...s, title }))}
          placeholder={t("Titre de la rubrique")}
          invalid={
            !!error &&
            !textIn(section.title, "fr") &&
            !textIn(section.title, "ar")
          }
          className="min-w-48 flex-1 font-display text-base"
        />
        <label className="flex items-center gap-2 text-sm text-ink/70">
          <input
            type="checkbox"
            checked={section.inReport}
            onChange={(e) =>
              update((s) => ({ ...s, inReport: e.target.checked }))
            }
            className="size-4 accent-brand-700"
          />
          {t("Dans le compte rendu")}
        </label>
        <div className="flex">
          <IconButton
            label={t("Monter la rubrique")}
            onClick={() => move(-1)}
            disabled={index === 0}
          >
            ↑
          </IconButton>
          <IconButton
            label={t("Descendre la rubrique")}
            onClick={() => move(1)}
            disabled={index === count - 1}
          >
            ↓
          </IconButton>
          <IconButton
            label={t("Supprimer la rubrique")}
            onClick={remove}
            danger
          >
            ✕
          </IconButton>
        </div>
      </header>
      {error && <p className="px-5 pt-3 text-[13px] text-clay-500">{error}</p>}

      <ol className="divide-y divide-sand-100">
        {section.fields.map((field, fi) => (
          <FieldEditor
            key={field.uid}
            field={field}
            index={fi}
            count={section.fields.length}
            lang={lang}
            error={errors[field.uid]}
            expanded={open.has(field.uid)}
            toggle={() => toggle(field.uid)}
            update={(fn) => updateField(field.uid, fn)}
            move={(delta) =>
              update((s) => ({ ...s, fields: moveItem(s.fields, fi, delta) }))
            }
            remove={() =>
              update((s) => ({
                ...s,
                fields: s.fields.filter((f) => f.uid !== field.uid),
              }))
            }
            otherSections={sections.filter((s) => s.uid !== section.uid)}
            moveTo={(target) => moveFieldTo(field.uid, target)}
          />
        ))}
      </ol>

      <div className="px-5 py-3">
        <button
          type="button"
          disabled={section.fields.length >= LIMITS.fields}
          onClick={() => {
            const f = newField();
            update((s) => ({ ...s, fields: [...s.fields, f] }));
            toggle(f.uid, true);
            requestAnimationFrame(() =>
              document.getElementById(`label-${f.uid}`)?.focus(),
            );
          }}
          className="text-sm font-medium text-brand-700 hover:underline disabled:opacity-40"
        >
          {t("+ Ajouter un champ")}
        </button>
      </div>
    </section>
  );
}

function FieldEditor({
  field,
  index,
  count,
  lang,
  error,
  expanded,
  toggle,
  update,
  move,
  remove,
  otherSections,
  moveTo,
}: {
  field: DraftField;
  index: number;
  count: number;
  lang: EditLang;
  error?: string;
  expanded: boolean;
  toggle: () => void;
  update: (fn: (f: DraftField) => DraftField) => void;
  move: (delta: -1 | 1) => void;
  remove: () => void;
  otherSections: DraftSection[];
  moveTo: (sectionUid: string) => void;
}) {
  const changeType = (type: FieldType) =>
    update((f) => ({
      ...f,
      type,
      options:
        isChoice(type) && f.options.length < 2
          ? [
              ...f.options,
              ...Array.from({ length: 2 - f.options.length }, newOption),
            ]
          : f.options,
      min: type === "score" && f.min === null ? 0 : f.min,
      max: type === "score" && f.max === null ? 10 : f.max,
    }));
  const summary = [
    isChoice(field.type) && t("{0} choix", { 0: field.options.length }),
    isNumeric(field.type) &&
      field.max !== null &&
      t("{0} à {1}", { 0: field.min ?? 0, 1: field.max }),
    (field.help.fr || field.help.ar) && t("aide"),
    hasSentence(field) && t("phrase"),
    isNumeric(field.type) && field.norms && "normes",
  ].filter(Boolean);

  return (
    <li
      id={`item-${field.uid}`}
      className={cx("scroll-mt-28 px-5 py-3", error && "bg-clay-500/5")}
    >
      <div className="flex flex-wrap items-center gap-2">
        <LocalizedInput
          id={`label-${field.uid}`}
          label={t("Libellé du champ {0}", { 0: index + 1 })}
          value={field.label}
          lang={lang}
          onChange={(label) => update((f) => ({ ...f, label }))}
          placeholder={t("Libellé du champ")}
          invalid={!!error && !field.label.fr && !field.label.ar}
          className="min-w-48 flex-1"
        />
        <select
          aria-label={t("Type de champ")}
          value={field.type}
          onChange={(e) => changeType(e.target.value as FieldType)}
          className="h-9 rounded-lg border border-sand-200 bg-white px-2 text-sm"
        >
          {FIELD_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-sm text-ink/70">
          <input
            type="checkbox"
            checked={field.required}
            onChange={(e) =>
              update((f) => ({ ...f, required: e.target.checked }))
            }
            className="size-4 accent-brand-700"
          />
          {t("Requis")}
        </label>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={expanded}
          className="h-8 w-36 truncate rounded-lg px-2 text-start text-sm text-ink/55 hover:bg-sand-100 hover:text-ink"
        >
          {expanded ? t("Masquer") : t("Détails")}
          {!expanded && summary.length > 0 && (
            <span className="text-ink/40"> · {summary.join(" · ")}</span>
          )}
        </button>
        <div className="flex">
          <IconButton
            label={t("Monter le champ")}
            onClick={() => move(-1)}
            disabled={index === 0}
          >
            ↑
          </IconButton>
          <IconButton
            label={t("Descendre le champ")}
            onClick={() => move(1)}
            disabled={index === count - 1}
          >
            ↓
          </IconButton>
          <IconButton label={t("Supprimer le champ")} onClick={remove} danger>
            ✕
          </IconButton>
        </div>
      </div>
      {error && <p className="mt-1.5 text-[13px] text-clay-500">{error}</p>}

      {expanded && (
        <div className="mt-3 space-y-3 border-s-2 border-sand-200 ps-4">
          <LocalizedInput
            label={t("Aide")}
            value={field.help}
            lang={lang}
            onChange={(help) => update((f) => ({ ...f, help }))}
            placeholder={t("Aide affichée sous le champ (facultatif)")}
          />

          {isChoice(field.type) && (
            <div>
              <p className="text-sm font-medium text-ink/70">
                {t("Choix proposés")}
              </p>
              <ul className="mt-2 space-y-1.5">
                {field.options.map((option, oi) => (
                  <li key={option.uid} className="flex items-center gap-1.5">
                    <span className="w-5 text-end text-xs text-ink/35">
                      {oi + 1}.
                    </span>
                    <LocalizedInput
                      label={t("Choix {0}", { 0: oi + 1 })}
                      value={option.label}
                      lang={lang}
                      onChange={(label) =>
                        update((f) => ({
                          ...f,
                          options: f.options.map((o) =>
                            o.uid === option.uid ? { ...o, label } : o,
                          ),
                        }))
                      }
                      placeholder={t("Choix {0}", { 0: oi + 1 })}
                      className="flex-1"
                    />
                    <IconButton
                      label={t("Monter le choix")}
                      disabled={oi === 0}
                      onClick={() =>
                        update((f) => ({
                          ...f,
                          options: moveItem(f.options, oi, -1),
                        }))
                      }
                    >
                      ↑
                    </IconButton>
                    <IconButton
                      label={t("Descendre le choix")}
                      disabled={oi === field.options.length - 1}
                      onClick={() =>
                        update((f) => ({
                          ...f,
                          options: moveItem(f.options, oi, 1),
                        }))
                      }
                    >
                      ↓
                    </IconButton>
                    <IconButton
                      label={t("Supprimer le choix")}
                      danger
                      disabled={field.options.length <= 2}
                      onClick={() =>
                        update((f) => ({
                          ...f,
                          options: f.options.filter(
                            (o) => o.uid !== option.uid,
                          ),
                        }))
                      }
                    >
                      ✕
                    </IconButton>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                disabled={field.options.length >= LIMITS.options}
                onClick={() =>
                  update((f) => ({
                    ...f,
                    options: [...f.options, newOption()],
                  }))
                }
                className="mt-2 text-sm font-medium text-brand-700 hover:underline disabled:opacity-40"
              >
                {t("+ Ajouter un choix")}
              </button>
            </div>
          )}

          {isNumeric(field.type) && (
            <div className="flex flex-wrap gap-3">
              <NumberInput
                label={t("Minimum")}
                value={field.min}
                onChange={(min) => update((f) => ({ ...f, min }))}
              />
              <NumberInput
                label={t("Maximum")}
                value={field.max}
                onChange={(max) => update((f) => ({ ...f, max }))}
              />
            </div>
          )}

          {isNumeric(field.type) && (
            <NormsEditor field={field} update={update} />
          )}

          <SentenceEditor field={field} lang={lang} update={update} />

          {otherSections.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-ink/60">
              {t("Déplacer vers")}
              <select
                value=""
                onChange={(e) => e.target.value && moveTo(e.target.value)}
                className="h-8 rounded-lg border border-sand-200 bg-white px-2 text-sm"
              >
                <option value="">{t("— rubrique —")}</option>
                {otherSections.map((s) => (
                  <option key={s.uid} value={s.uid}>
                    {textIn(s.title, lang) || s.title.fr || t("Sans titre")}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </li>
  );
}

function NumberInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <label className="text-sm text-ink/70">
      {label}
      <input
        type="number"
        value={value ?? ""}
        onChange={(e) =>
          onChange(e.target.value === "" ? null : Number(e.target.value))
        }
        className={cx(inputClass, "mt-1 w-28")}
      />
    </label>
  );
}

const hasText = (t: LocalizedText) => Object.values(t).some((v) => v?.trim());
const hasSentence = (f: DraftField) =>
  hasText(f.sentence) ||
  hasText(f.sentenceNo) ||
  f.options.some((o) => hasText(o.sentence));

function SentenceInput({
  value,
  lang,
  onChange,
  label,
  placeholder,
}: {
  value: LocalizedText;
  lang: EditLang;
  onChange: (v: LocalizedText) => void;
  label: string;
  placeholder: string;
}) {
  const fallback = lang === "ar" ? value.fr : undefined;
  return (
    <textarea
      aria-label={label}
      dir={lang === "ar" ? "rtl" : undefined}
      rows={1}
      value={textIn(value, lang)}
      onChange={(e) => onChange(withText(value, lang, e.target.value))}
      placeholder={
        fallback ? t("{0} (à traduire)", { 0: fallback }) : placeholder
      }
      maxLength={1000}
      className={cx(
        inputClass,
        "field-sizing-content min-h-9 resize-none leading-snug",
      )}
    />
  );
}

function SentenceEditor({
  field,
  lang,
  update,
}: {
  field: DraftField;
  lang: EditLang;
  update: (fn: (f: DraftField) => DraftField) => void;
}) {
  const [open, setOpen] = useState(hasSentence(field));
  const choice = isChoice(field.type);
  const placeholders = [
    "{prénom}",
    "{réponse}",
    "{il|elle}",
    "{âge}",
    ...(isNumeric(field.type) && field.norms
      ? ["{ET}", "{percentile}", "{zone}"]
      : []),
  ];

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-sm font-medium text-brand-700 hover:underline"
      >
        {t("+ Phrase pour le compte rendu")}
      </button>
    );
  }
  return (
    <div className="rounded-xl border border-sand-200 bg-sand-50/60 p-3">
      <p className="text-sm font-medium text-ink/70">
        {t("Phrase pour le compte rendu")}
      </p>
      <p className="mt-0.5 text-[13px] leading-snug text-ink/50">
        {t(
          "Votre formulation, reprise telle quelle par « Convertir en texte » (et suivie par l’IA). Repères :",
        )}{" "}
        {placeholders.map((p) => (
          <code
            key={p}
            className="mx-0.5 rounded bg-white px-1 py-px text-[12px] text-brand-700"
          >
            {p}
          </code>
        ))}
        — <code className="text-[12px]">{"{il|elle}"}</code>{" "}
        {t("choisit selon le sexe du patient, par exemple")}{" "}
        <i>{t("{prénom} a été {évalué|évaluée} avec {réponse}.")}</i>
      </p>
      <div className="mt-2.5 space-y-2">
        {field.type === "boolean" ? (
          <>
            <LabeledSentence label={t("Si oui")}>
              <SentenceInput
                label={t("Phrase si oui")}
                value={field.sentence}
                lang={lang}
                onChange={(sentence) => update((f) => ({ ...f, sentence }))}
                placeholder={t("Un bilan auditif a été réalisé.")}
              />
            </LabeledSentence>
            <LabeledSentence label={t("Si non")}>
              <SentenceInput
                label={t("Phrase si non")}
                value={field.sentenceNo}
                lang={lang}
                onChange={(sentenceNo) => update((f) => ({ ...f, sentenceNo }))}
                placeholder={t("Aucun bilan auditif n’a été réalisé.")}
              />
            </LabeledSentence>
          </>
        ) : choice ? (
          <>
            {field.options.map((option, oi) => (
              <LabeledSentence
                key={option.uid}
                label={
                  textIn(option.label, lang) ||
                  option.label.fr ||
                  t("Choix {0}", { 0: oi + 1 })
                }
              >
                <SentenceInput
                  label={t("Phrase pour le choix {0}", { 0: oi + 1 })}
                  value={option.sentence}
                  lang={lang}
                  onChange={(sentence) =>
                    update((f) => ({
                      ...f,
                      options: f.options.map((o) =>
                        o.uid === option.uid ? { ...o, sentence } : o,
                      ),
                    }))
                  }
                  placeholder={t("Phrase si ce choix est coché")}
                />
              </LabeledSentence>
            ))}
            <LabeledSentence label={t("Autres choix")}>
              <SentenceInput
                label={t("Phrase pour les choix sans phrase")}
                value={field.sentence}
                lang={lang}
                onChange={(sentence) => update((f) => ({ ...f, sentence }))}
                placeholder={t(
                  "Facultatif, avec {réponse} : Langues parlées : {réponse}.",
                )}
              />
            </LabeledSentence>
          </>
        ) : (
          <SentenceInput
            label={t("Phrase")}
            value={field.sentence}
            lang={lang}
            onChange={(sentence) => update((f) => ({ ...f, sentence }))}
            placeholder={
              isNumeric(field.type) && field.norms
                ? t("{prénom} obtient {réponse}, soit {ET} ({zone}).")
                : t("{prénom} a été {évalué|évaluée} avec {réponse}.")
            }
          />
        )}
      </div>
    </div>
  );
}

function LabeledSentence({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1 sm:grid-cols-[9rem_1fr] sm:items-start sm:gap-3">
      <span className="truncate pt-2 text-[13px] text-ink/60" title={label}>
        {label}
      </span>
      {children}
    </div>
  );
}

function NormsEditor({
  field,
  update,
}: {
  field: DraftField;
  update: (fn: (f: DraftField) => DraftField) => void;
}) {
  const norms = field.norms;
  const set = (fn: (n: DraftNorms) => DraftNorms) =>
    update((f) => (f.norms ? { ...f, norms: fn(f.norms) } : f));
  if (!norms) {
    return (
      <button
        type="button"
        onClick={() => update((f) => ({ ...f, norms: newNorms() }))}
        className="block text-sm font-medium text-brand-700 hover:underline"
      >
        {t("+ Normes par âge (moyenne et écart-type du manuel)")}
      </button>
    );
  }
  const cell = cx(inputClass, "h-8 px-2 py-1 tabular-nums");
  return (
    <div className="rounded-xl border border-sand-200 bg-sand-50/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-ink/70">{t("Normes par âge")}</p>
        <button
          type="button"
          onClick={() => update((f) => ({ ...f, norms: null }))}
          className="text-[13px] text-ink/50 hover:text-clay-500"
        >
          {t("Retirer les normes")}
        </button>
      </div>
      <p className="mt-0.5 text-[13px] leading-snug text-ink/50">
        {t(
          "Recopiez la moyenne et l’écart-type de chaque tranche d’âge depuis le manuel de votre test. En séance, Taqrir place le score selon l’âge du patient ce jour-là : écart-type, percentile et zone.",
        )}
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="min-w-56 flex-1 text-[13px] text-ink/60">
          {t("Source")}
          <input
            value={norms.source}
            maxLength={200}
            onChange={(e) => set((n) => ({ ...n, source: e.target.value }))}
            placeholder={t("Ex. EVALO 2-6, étalonnage 2018")}
            className={cx(inputClass, "mt-1 h-9")}
          />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm text-ink/70">
          <input
            type="checkbox"
            checked={!norms.higherIsBetter}
            onChange={(e) =>
              set((n) => ({ ...n, higherIsBetter: !e.target.checked }))
            }
            className="size-4 accent-brand-700"
          />
          {t("Erreurs ou temps (plus haut = moins bien)")}
        </label>
      </div>

      <table className="mt-3 w-full max-w-xl text-[13px]">
        <thead>
          <tr className="text-start text-ink/55">
            <th className="pb-1 font-normal">{t("Âge de")}</th>
            <th className="pb-1 font-normal">{t("à")}</th>
            <th className="pb-1 font-normal">{t("Moyenne")}</th>
            <th className="pb-1 font-normal">{t("Écart-type")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {norms.bands.map((b, i) => (
            <tr key={b.uid}>
              <td className="pe-2 pb-1.5">
                <input
                  aria-label={t("Âge de début, tranche {0}", { 0: i + 1 })}
                  value={b.from}
                  placeholder="5;0"
                  onChange={(e) =>
                    set((n) => ({
                      ...n,
                      bands: n.bands.map((x) =>
                        x.uid === b.uid ? { ...x, from: e.target.value } : x,
                      ),
                    }))
                  }
                  className={cell}
                />
              </td>
              <td className="pe-2 pb-1.5">
                <input
                  aria-label={t("Âge de fin, tranche {0}", { 0: i + 1 })}
                  value={b.to}
                  placeholder="5;11"
                  onChange={(e) =>
                    set((n) => ({
                      ...n,
                      bands: n.bands.map((x) =>
                        x.uid === b.uid ? { ...x, to: e.target.value } : x,
                      ),
                    }))
                  }
                  className={cell}
                />
              </td>
              <td className="pe-2 pb-1.5">
                <input
                  aria-label={t("Moyenne, tranche {0}", { 0: i + 1 })}
                  type="number"
                  step="any"
                  value={b.mean ?? ""}
                  onChange={(e) =>
                    set((n) => ({
                      ...n,
                      bands: n.bands.map((x) =>
                        x.uid === b.uid
                          ? {
                              ...x,
                              mean:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            }
                          : x,
                      ),
                    }))
                  }
                  className={cell}
                />
              </td>
              <td className="pe-2 pb-1.5">
                <input
                  aria-label={t("Écart-type, tranche {0}", { 0: i + 1 })}
                  type="number"
                  step="any"
                  min="0"
                  value={b.sd ?? ""}
                  onChange={(e) =>
                    set((n) => ({
                      ...n,
                      bands: n.bands.map((x) =>
                        x.uid === b.uid
                          ? {
                              ...x,
                              sd:
                                e.target.value === ""
                                  ? null
                                  : Number(e.target.value),
                            }
                          : x,
                      ),
                    }))
                  }
                  className={cell}
                />
              </td>
              <td className="pb-1.5">
                <IconButton
                  label={t("Supprimer la tranche {0}", { 0: i + 1 })}
                  danger
                  disabled={norms.bands.length <= 1}
                  onClick={() =>
                    set((n) => ({
                      ...n,
                      bands: n.bands.filter((x) => x.uid !== b.uid),
                    }))
                  }
                >
                  ✕
                </IconButton>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button
        type="button"
        disabled={norms.bands.length >= LIMITS_NORMS.bands}
        onClick={() => set((n) => ({ ...n, bands: [...n.bands, newBand()] }))}
        className="mt-1 text-sm font-medium text-brand-700 hover:underline disabled:opacity-40"
      >
        {t("+ Ajouter une tranche d’âge")}
      </button>

      <div className="mt-3 flex flex-wrap gap-3">
        <ThresholdInput
          label={t("Zone de fragilité sous")}
          value={norms.fragileBelow}
          placeholder="-1"
          onChange={(fragileBelow) => set((n) => ({ ...n, fragileBelow }))}
        />
        <ThresholdInput
          label={t("Zone déficitaire sous")}
          value={norms.deficitBelow}
          placeholder="-2"
          onChange={(deficitBelow) => set((n) => ({ ...n, deficitBelow }))}
        />
      </div>
    </div>
  );
}

function ThresholdInput({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: number | null;
  placeholder: string;
  onChange: (v: number | null) => void;
}) {
  return (
    <label className="text-[13px] text-ink/60">
      {label}
      <span className="mt-1 flex items-center gap-1.5 whitespace-nowrap">
        <input
          type="number"
          step="0.05"
          max="0"
          min="-5"
          value={value ?? ""}
          placeholder={placeholder}
          onChange={(e) =>
            onChange(e.target.value === "" ? null : Number(e.target.value))
          }
          className={cx(inputClass, "h-8 w-20 px-2 py-1")}
        />
        {t("écart-type")}
      </span>
    </label>
  );
}
