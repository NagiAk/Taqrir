import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { TherapyView } from "./therapy-view";

export const metadata: Metadata = { title: "Suivi et objectifs" };

export default function TherapyPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <TherapyView />
    </Suspense>
  );
}
