import { t } from "@/lib/i18n";

export type AssistAction =
  | "family"
  | "polish"
  | "conclusion"
  | "recommendations"
  | "progress"
  | "school_letter"
  | "insurer_report";

export const ASSIST_LABELS: Record<AssistAction, string> = {
  get family() {
    return t("Reformuler pour la famille");
  },
  get polish() {
    return t("Améliorer la rédaction");
  },
  get conclusion() {
    return t("Rédiger la conclusion");
  },
  get recommendations() {
    return t("Proposer des recommandations");
  },
  get progress() {
    return t("Comparer avec le bilan précédent");
  },
  get school_letter() {
    return t("Lettre pour l’école");
  },
  get insurer_report() {
    return t("Rapport pour l’assurance (AMO, mutuelle)");
  },
};

export const SELECTION_ACTIONS: AssistAction[] = ["family", "polish"];
export const LETTER_ACTIONS: AssistAction[] = [
  "school_letter",
  "insurer_report",
];

export type AssistApi = {
  unavailable: string | null;
  run: (
    action: AssistAction,
    selection: string | undefined,
    onText: (text: string) => void,
    signal: AbortSignal,
  ) => Promise<"ai" | "plain">;
  letterhead: {
    name: string;
    signer: string | null;
    signerTitle: string | null;
    lines: string[];
    city: string | null;
    rtl: boolean;
    langTag: string;
  };
};

export async function readAssistStream(
  res: Response,
  onText: (text: string) => void,
): Promise<"ai" | "plain"> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buffer += value;
    const lines = buffer.split("\n");
    buffer = done ? "" : lines.pop()!;
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as {
        text?: string;
        done?: boolean;
        source?: "ai" | "plain";
        error?: string;
      };
      if (event.text !== undefined) onText(event.text);
      else if (event.error) throw new Error(event.error);
      else if (event.done) return event.source ?? "ai";
    }
    if (done) throw new Error(t("La réponse a été interrompue. Réessayez."));
  }
}

export const paragraphsOf = (text: string) =>
  text
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter(Boolean);
