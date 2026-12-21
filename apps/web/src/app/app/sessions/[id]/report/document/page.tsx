import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { ReportDocument } from "./report-document";

export const metadata: Metadata = { title: "Compte rendu — document" };

export default function ReportDocumentPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <ReportDocument />
    </Suspense>
  );
}
