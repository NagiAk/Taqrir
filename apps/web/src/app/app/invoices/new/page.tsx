import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { NewInvoice } from "./new-invoice";

export const metadata: Metadata = { title: "Nouvelle facture" };

export default function NewInvoicePage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <NewInvoice />
    </Suspense>
  );
}
