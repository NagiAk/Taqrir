import type { Metadata } from "next";
import { TemplatesList } from "./templates-list";

export const metadata: Metadata = { title: "Modèles de bilan" };

export default function TemplatesPage() {
  return <TemplatesList />;
}
