import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { InvoiceView } from "./invoice-view";

export const metadata: Metadata = { title: "Facture" };

export default function InvoicePage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <InvoiceView />
    </Suspense>
  );
}
