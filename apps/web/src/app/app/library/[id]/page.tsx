import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { LibraryDetail } from "./library-detail";

export const metadata: Metadata = { title: "Bibliothèque de modèles" };

export default function LibraryEntryPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <LibraryDetail />
    </Suspense>
  );
}
