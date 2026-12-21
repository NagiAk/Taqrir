import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { SessionWorkspace } from "./session-workspace";

export const metadata: Metadata = { title: "Séance" };

export default function SessionPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <SessionWorkspace />
    </Suspense>
  );
}
