import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { AdminAccounts } from "../admin-accounts";

export const metadata: Metadata = { title: "Admin · Comptes" };

export default function AdminAccountsPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <AdminAccounts />
    </Suspense>
  );
}
