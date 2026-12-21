import type { Metadata } from "next";
import { Suspense } from "react";
import { Spinner } from "@/components/ui";
import { TemplateDetailView } from "./template-detail";

export const metadata: Metadata = { title: "Modèle de bilan" };

export default function TemplateDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex justify-center py-24 text-brand-600">
          <Spinner className="size-6" />
        </div>
      }
    >
      <TemplateDetailView />
    </Suspense>
  );
}
