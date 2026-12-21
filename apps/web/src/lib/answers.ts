import { lt, type TemplateDefinition, type TemplateField } from "@/lib/api";
import type { AnswerValue, Answers } from "@/components/template-form";
import { applyNorms, describeNorm } from "@/lib/norms";

import { t } from "@/lib/i18n";
const empty = (v: AnswerValue | undefined) =>
  v === null ||
  v === undefined ||
  v === "" ||
  (Array.isArray(v) && v.length === 0);

export function formatAnswer(
  field: TemplateField,
  value: AnswerValue,
  ageMonths?: number | null,
): string {
  if (
    (field.type === "number" || field.type === "score") &&
    typeof value === "number"
  ) {
    const base =
      field.type === "score" && field.max !== undefined
        ? `${value} / ${field.max}`
        : String(value);
    const norm = applyNorms(field.norms, value, ageMonths);
    return norm ? `${base} (${describeNorm(norm)})` : base;
  }
  const option = (k: string) =>
    lt(field.options?.find((o) => o.key === k)?.label, "fr") || k;
  switch (field.type) {
    case "boolean":
      return value ? t("Oui") : t("Non");
    case "single_choice":
      return option(String(value));
    case "multi_choice":
      return (value as string[]).map(option).join(", ");
    case "date": {
      const [y, m, d] = String(value).split("-");
      return `${d}/${m}/${y}`;
    }
    default:
      return String(value).trim();
  }
}

export function stepSummary(
  definition: TemplateDefinition,
  stepKey: string,
  answers: Answers,
  ageMonths?: number | null,
): string[] {
  const step = definition.sections.find((s) => s.key === stepKey);
  if (!step) return [];
  return step.fields
    .filter((f) => !empty(answers[f.key]))
    .map(
      (f) =>
        `${lt(f.label, "fr")} : ${formatAnswer(f, answers[f.key]!, ageMonths)}`,
    );
}
