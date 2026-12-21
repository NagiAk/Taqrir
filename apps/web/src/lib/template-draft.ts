import type {
  FieldNorms,
  Lang,
  LocalizedText,
  TemplateDefinition,
  TemplateField,
} from "./api";
import { formatAge, parseAge } from "./norms";

import { t } from "@/lib/i18n";
/**
 * The template editor works on a "draft": the definition plus a stable `uid` per item (React
 * keys, error anchors) and `key: null` for items created in the editor. Keys of existing items
 * never change, so renaming a label keeps answers and reports linked; new items get a key built
 * from their label when the draft is turned back into a definition.
 */

export type FieldType = TemplateField["type"];
export type EditLang = Extract<Lang, "fr" | "ar">;

export type DraftOption = {
  uid: string;
  key: string | null;
  label: LocalizedText;
  sentence: LocalizedText;
};
export type DraftBand = {
  uid: string;
  from: string;
  to: string;
  mean: number | null;
  sd: number | null;
};
export type DraftNorms = {
  source: string;
  higherIsBetter: boolean;
  fragileBelow: number | null;
  deficitBelow: number | null;
  bands: DraftBand[];
};
export type DraftField = {
  uid: string;
  key: string | null;
  type: FieldType;
  label: LocalizedText;
  help: LocalizedText;
  required: boolean;
  options: DraftOption[];
  min: number | null;
  max: number | null;
  sentence: LocalizedText;
  sentenceNo: LocalizedText;
  norms: DraftNorms | null;
};
export type DraftSection = {
  uid: string;
  key: string | null;
  title: LocalizedText;
  fields: DraftField[];
  inReport: boolean;
};
export type Draft = {
  title: string;
  description: string;
  sections: DraftSection[];
};

export const FIELD_TYPES: { value: FieldType; label: string }[] = [
  {
    value: "short_text",
    get label() {
      return t("Texte court");
    },
  },
  {
    value: "long_text",
    get label() {
      return t("Texte long");
    },
  },
  {
    value: "single_choice",
    get label() {
      return t("Choix unique");
    },
  },
  {
    value: "multi_choice",
    get label() {
      return t("Choix multiples");
    },
  },
  {
    value: "boolean",
    get label() {
      return t("Oui / Non");
    },
  },
  {
    value: "number",
    get label() {
      return t("Nombre");
    },
  },
  {
    value: "score",
    get label() {
      return t("Score");
    },
  },
  {
    value: "date",
    get label() {
      return t("Date");
    },
  },
];

export const LIMITS = { sections: 30, fields: 60, options: 40 };

export const isChoice = (type: FieldType) =>
  type === "single_choice" || type === "multi_choice";
export const isNumeric = (type: FieldType) =>
  type === "number" || type === "score";

let counter = 0;
export const uid = () => `u${++counter}`;

export const newOption = (): DraftOption => ({
  uid: uid(),
  key: null,
  label: {},
  sentence: {},
});
export const newBand = (): DraftBand => ({
  uid: uid(),
  from: "",
  to: "",
  mean: null,
  sd: null,
});
export const newNorms = (): DraftNorms => ({
  source: "",
  higherIsBetter: true,
  fragileBelow: null,
  deficitBelow: null,
  bands: [newBand()],
});

export const LIMITS_NORMS = { bands: 60 };

export function newField(type: FieldType = "short_text"): DraftField {
  return {
    uid: uid(),
    key: null,
    type,
    label: {},
    help: {},
    required: false,
    options: isChoice(type) ? [newOption(), newOption()] : [],
    min: type === "score" ? 0 : null,
    max: type === "score" ? 10 : null,
    sentence: {},
    sentenceNo: {},
    norms: null,
  };
}

function toDraftNorms(n: FieldNorms | undefined): DraftNorms | null {
  if (!n) return null;
  return {
    source: n.source ?? "",
    higherIsBetter: n.higherIsBetter,
    fragileBelow: n.fragileBelow ?? null,
    deficitBelow: n.deficitBelow ?? null,
    bands: n.bands.map((b) => ({
      uid: uid(),
      from: formatAge(b.fromMonths),
      to: formatAge(b.toMonths),
      mean: b.mean,
      sd: b.sd,
    })),
  };
}

export const newSection = (): DraftSection => ({
  uid: uid(),
  key: null,
  title: {},
  fields: [newField()],
  inReport: true,
});

export function toDraft(template: {
  title: string;
  description: string | null;
  definition: TemplateDefinition;
}): Draft {
  const inReport = new Set(template.definition.report.sections);
  return {
    title: template.title,
    description: template.description ?? "",
    sections: template.definition.sections.map((s) => ({
      uid: uid(),
      key: s.key,
      title: { ...s.title },
      inReport: inReport.has(s.key),
      fields: s.fields.map((f) => ({
        uid: uid(),
        key: f.key,
        type: f.type,
        label: { ...f.label },
        help: { ...f.help },
        required: !!f.required,
        options: (f.options ?? []).map((o) => ({
          uid: uid(),
          key: o.key,
          label: { ...o.label },
          sentence: { ...o.sentence },
        })),
        min: f.min ?? null,
        max: f.max ?? null,
        sentence: { ...f.sentence },
        sentenceNo: { ...f.sentenceNo },
        norms: toDraftNorms(f.norms),
      })),
    })),
  };
}

function clean(text: LocalizedText): LocalizedText {
  const out: LocalizedText = {};
  for (const [lang, value] of Object.entries(text) as [
    Lang,
    string | undefined,
  ][]) {
    const v = value?.trim();
    if (v) out[lang] = v;
  }
  return out;
}

const hasText = (text: LocalizedText) => Object.keys(clean(text)).length > 0;

function slug(text: LocalizedText, fallback: string): string {
  const source = text.fr ?? text.en ?? "";
  const s = source
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48)
    .replace(/_+$/, "");
  return s || fallback;
}

function claim(
  base: string,
  used: Set<string>,
  mustStartWithLetter: boolean,
): string {
  const start =
    mustStartWithLetter && !/^[a-z]/.test(base) ? `k_${base}` : base;
  let key = start;
  for (let n = 2; used.has(key); n++) key = `${start}_${n}`;
  used.add(key);
  return key;
}

export function fromDraft(draft: Draft): TemplateDefinition {
  const sectionKeys = new Set(
    draft.sections.flatMap((s) => (s.key ? [s.key] : [])),
  );
  // Field keys are unique across the whole template (answers are stored per key).
  const fieldKeys = new Set(
    draft.sections.flatMap((s) =>
      s.fields.flatMap((f) => (f.key ? [f.key] : [])),
    ),
  );

  const sections = draft.sections.map((s) => {
    const key = s.key ?? claim(slug(s.title, "rubrique"), sectionKeys, true);
    return {
      key,
      inReport: s.inReport,
      title: clean(s.title),
      fields: s.fields.map((f) => {
        const field: TemplateField = {
          key: f.key ?? claim(slug(f.label, "champ"), fieldKeys, true),
          type: f.type,
          label: clean(f.label),
        };
        const help = clean(f.help);
        if (Object.keys(help).length) field.help = help;
        if (f.required) field.required = true;
        if (isChoice(f.type)) {
          const optionKeys = new Set(
            f.options.flatMap((o) => (o.key ? [o.key] : [])),
          );
          field.options = f.options.map((o) => {
            const option: NonNullable<TemplateField["options"]>[number] = {
              key: o.key ?? claim(slug(o.label, "option"), optionKeys, false),
              label: clean(o.label),
            };
            if (hasText(o.sentence)) option.sentence = clean(o.sentence);
            return option;
          });
        }
        if (isNumeric(f.type)) {
          if (f.min !== null) field.min = f.min;
          if (f.max !== null) field.max = f.max;
          if (f.norms) field.norms = fromDraftNorms(f.norms);
        }
        if (hasText(f.sentence)) field.sentence = clean(f.sentence);
        if (f.type === "boolean" && hasText(f.sentenceNo))
          field.sentenceNo = clean(f.sentenceNo);
        return field;
      }),
    };
  });

  return {
    sections: sections.map((s) => ({
      key: s.key,
      title: s.title,
      fields: s.fields,
    })),
    report: { sections: sections.filter((s) => s.inReport).map((s) => s.key) },
  };
}

function fromDraftNorms(n: DraftNorms): FieldNorms {
  const norms: FieldNorms = {
    higherIsBetter: n.higherIsBetter,
    bands: n.bands.map((b) => ({
      fromMonths: parseAge(b.from) ?? -1,
      toMonths: parseAge(b.to) ?? -1,
      mean: b.mean ?? NaN,
      sd: b.sd ?? NaN,
    })),
  };
  if (n.source.trim()) norms.source = n.source.trim();
  if (n.fragileBelow !== null) norms.fragileBelow = n.fragileBelow;
  if (n.deficitBelow !== null) norms.deficitBelow = n.deficitBelow;
  return norms;
}

export function normsProblem(n: DraftNorms): string | null {
  if (!n.bands.length) return "Ajoutez au moins une tranche d’âge aux normes.";
  if (n.bands.length > LIMITS_NORMS.bands)
    return `${LIMITS_NORMS.bands} tranches d’âge au maximum.`;
  const ranges: [number, number][] = [];
  for (const [i, b] of n.bands.entries()) {
    const from = parseAge(b.from);
    const to = parseAge(b.to);
    if (from === null || to === null)
      return `Tranche ${i + 1} : écrivez les âges comme 5;6 (5 ans 6 mois).`;
    if (from > to)
      return `Tranche ${i + 1} : l’âge de fin est avant l’âge de début.`;
    if (b.mean === null || !Number.isFinite(b.mean))
      return `Tranche ${i + 1} : indiquez la moyenne.`;
    if (b.sd === null || !(b.sd > 0))
      return `Tranche ${i + 1} : l’écart-type doit être supérieur à 0.`;
    ranges.push([from, to]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  if (ranges.some((r, i) => i > 0 && r[0] <= ranges[i - 1][1]))
    return "Les tranches d’âge se chevauchent.";
  const fragile = n.fragileBelow ?? -1;
  const deficit = n.deficitBelow ?? -2;
  if (fragile > 0 || deficit > 0 || fragile < -5 || deficit < -5)
    return "Les seuils sont entre −5 et 0 écart-type.";
  if (deficit > fragile)
    return "Le seuil déficitaire doit être sous le seuil de fragilité.";
  return null;
}

export function validate(draft: Draft): {
  byUid: Record<string, string>;
  general: string[];
  count: number;
} {
  const byUid: Record<string, string> = {};
  const general: string[] = [];
  if (draft.title.trim().length < 2) general.push("Donnez un titre au modèle.");
  if (!draft.sections.length) general.push("Ajoutez au moins une rubrique.");
  if (draft.sections.length > LIMITS.sections)
    general.push(`${LIMITS.sections} rubriques au maximum.`);
  if (draft.sections.length && !draft.sections.some((s) => s.inReport)) {
    general.push("Au moins une rubrique doit figurer dans le compte rendu.");
  }

  for (const s of draft.sections) {
    if (!hasText(s.title)) byUid[s.uid] = "Donnez un titre à cette rubrique.";
    else if (!s.fields.length)
      byUid[s.uid] = "Une rubrique contient au moins un champ.";
    else if (s.fields.length > LIMITS.fields)
      byUid[s.uid] = `${LIMITS.fields} champs au maximum par rubrique.`;

    for (const f of s.fields) {
      if (!hasText(f.label)) byUid[f.uid] = "Le libellé est obligatoire.";
      else if (isChoice(f.type) && f.options.length < 2)
        byUid[f.uid] = "Proposez au moins 2 choix.";
      else if (isChoice(f.type) && f.options.length > LIMITS.options)
        byUid[f.uid] = `${LIMITS.options} choix au maximum.`;
      else if (isChoice(f.type) && f.options.some((o) => !hasText(o.label)))
        byUid[f.uid] = "Chaque choix a besoin d’un libellé.";
      else if (f.type === "score" && f.max === null)
        byUid[f.uid] = "Indiquez le score maximum.";
      else if (
        isNumeric(f.type) &&
        f.min !== null &&
        f.max !== null &&
        f.min > f.max
      ) {
        byUid[f.uid] = "Le minimum doit être inférieur au maximum.";
      } else if (isNumeric(f.type) && f.norms && normsProblem(f.norms))
        byUid[f.uid] = normsProblem(f.norms)!;
    }
  }
  return { byUid, general, count: general.length + Object.keys(byUid).length };
}

export const snapshot = (draft: Draft) =>
  JSON.stringify({
    t: draft.title.trim(),
    d: draft.description.trim(),
    def: fromDraft(draft),
  });

export function moveItem<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}
