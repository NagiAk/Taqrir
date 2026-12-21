import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { ReportEditor } from "./report-editor";

export const metadata: Metadata = { title: "Compte rendu" };

export default function ReportPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <ReportEditor />
    </Suspense>
  );
}
