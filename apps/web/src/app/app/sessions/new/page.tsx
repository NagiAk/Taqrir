import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { NewSession } from "./new-session";

export const metadata: Metadata = { title: "Nouvelle séance" };

export default function NewSessionPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <NewSession />
    </Suspense>
  );
}
