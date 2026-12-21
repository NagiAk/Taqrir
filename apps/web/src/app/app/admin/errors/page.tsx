import type { Metadata } from "next";
import { AdminErrors } from "../admin-errors";

export const metadata: Metadata = { title: "Admin · Erreurs" };

export default function AdminErrorsPage() {
  return <AdminErrors />;
}
