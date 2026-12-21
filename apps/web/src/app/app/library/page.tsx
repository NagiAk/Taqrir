import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { LibraryList } from "./library-list";

export const metadata: Metadata = { title: "Bibliothèque de modèles" };

export default function LibraryPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <LibraryList />
    </Suspense>
  );
}
