import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { PublicShare } from "./public-share";

// A private link: never indexed, never sent as a referrer.
export const metadata: Metadata = {
  title: "Document du cabinet",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function PublicSharePage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <PublicShare />
    </Suspense>
  );
}
