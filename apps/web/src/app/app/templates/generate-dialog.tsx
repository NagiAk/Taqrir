"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, Button, SelectField, TextAreaField } from "@/components/ui";
import type { Profession, TemplateDefinition, TemplateDetail } from "@/lib/api";
import { useAuth } from "@/lib/auth";

import { t } from "@/lib/i18n";
const EXAMPLES: Record<Profession, string> = {
  get speech_therapy() {
    return t(
      "Bilan de langage oral pour enfants de 3 à 8 ans : anamnèse (grossesse, développement, langues parlées à la maison), audition, phonologie, lexique (EVALO 2-6, score sur 30), morphosyntaxe, pragmatique, conclusion et projet thérapeutique.",
    );
  },
  get psychology() {
    return t(
      "Bilan psychologique de l’enfant : motif de consultation, anamnèse familiale et scolaire, observation clinique, efficience intellectuelle (WISC-V, indices), attention, comportement et émotions, conclusion et orientations.",
    );
  },
};

export function GenerateTemplateDialog({
  defaultProfession,
  onClose,
}: {
  defaultProfession: Profession;
  onClose: () => void;
}) {
  const { authFetch } = useAuth();
  const router = useRouter();
  const [profession, setProfession] = useState<Profession>(defaultProfession);
  const [description, setDescription] = useState("");
  const [example, setExample] = useState("");
  const [showExample, setShowExample] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [busy, onClose]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const proposal = await authFetch<{
        title: string;
        description: string;
        definition: TemplateDefinition;
        source: "ai" | "plain";
      }>("/templates/generate", {
        method: "POST",
        body: { profession, description, example: example.trim() || undefined },
      });
      const created = await authFetch<TemplateDetail>("/templates", {
        method: "POST",
        body: {
          title: proposal.title,
          description: proposal.description || null,
          profession,
          definition: proposal.definition,
        },
      });
      router.push(
        `/app/templates/${created.id}/edit${proposal.source === "plain" ? "?draft=plain" : ""}`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("Une erreur est survenue."),
      );
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/30 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <form
        onSubmit={submit}
        role="dialog"
        aria-labelledby="generate-title"
        className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl sm:p-8"
      >
        <p className="text-[11px] font-medium uppercase tracking-wider text-brand-600">
          {t("Assistant")}
        </p>
        <h2
          id="generate-title"
          className="font-display text-2xl font-medium text-ink"
        >
          {t("Créer un modèle avec l’IA")}
        </h2>
        <p className="mt-2 text-[14px] text-ink/60">
          {t(
            "Décrivez votre bilan : les rubriques, les domaines évalués et les tests que vous utilisez. L’assistant propose un modèle, que vous relisez et modifiez ensuite dans l’éditeur.",
          )}
        </p>

        <div className="mt-6 space-y-5">
          <SelectField
            label={t("Profession")}
            value={profession}
            onChange={(e) => setProfession(e.target.value as Profession)}
          >
            <option value="speech_therapy">{t("Orthophonie")}</option>
            <option value="psychology">{t("Psychologie")}</option>
          </SelectField>
          <TextAreaField
            label={t("Votre bilan")}
            required
            minLength={10}
            maxLength={4000}
            rows={5}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={EXAMPLES[profession]}
            hint={`${description.length} / 4000`}
          />
          {showExample ? (
            <TextAreaField
              label={t("Un ancien compte rendu (facultatif)")}
              maxLength={30000}
              rows={6}
              value={example}
              onChange={(e) => setExample(e.target.value)}
              hint={t(
                "Retirez d’abord le nom du patient et de sa famille. Seule la structure est reprise ; les téléphones et e-mails sont effacés avant l’envoi.",
              )}
            />
          ) : (
            <button
              type="button"
              onClick={() => setShowExample(true)}
              className="text-sm font-medium text-brand-700 hover:underline"
            >
              {t("+ Coller un ancien compte rendu pour reprendre sa structure")}
            </button>
          )}
        </div>

        {error && (
          <div className="mt-5">
            <Alert>{error}</Alert>
          </div>
        )}

        <div className="mt-8 flex flex-wrap items-center justify-end gap-3">
          {busy && (
            <p className="me-auto text-[13px] text-ink/55">
              {t("Préparation du modèle… cela peut prendre une minute.")}
            </p>
          )}
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={busy}
          >
            {t("Annuler")}
          </Button>
          <Button
            type="submit"
            loading={busy}
            disabled={description.trim().length < 10}
          >
            {t("Proposer un modèle")}
          </Button>
        </div>
      </form>
    </div>
  );
}
