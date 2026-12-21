import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { InvoicesList } from "./invoices-list";

export const metadata: Metadata = { title: "Factures" };

export default function InvoicesPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <InvoicesList />
    </Suspense>
  );
}
