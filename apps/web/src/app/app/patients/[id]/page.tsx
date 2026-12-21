import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { PatientDetailView } from "./patient-detail";

export const metadata: Metadata = { title: "Dossier patient" };

export default function PatientPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <PatientDetailView />
    </Suspense>
  );
}
