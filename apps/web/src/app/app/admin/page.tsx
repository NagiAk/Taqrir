import type { Metadata } from "next";
import { AdminStats } from "./admin-stats";

export const metadata: Metadata = { title: "Admin · Statistiques" };

export default function AdminPage() {
  return <AdminStats />;
}
