import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { TemplateEditor } from "./template-editor";

export const metadata: Metadata = { title: "Modifier le modèle" };

export default function TemplateEditPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <TemplateEditor />
    </Suspense>
  );
}
