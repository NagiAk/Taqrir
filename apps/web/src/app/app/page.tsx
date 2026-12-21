import type { Metadata } from "next";
import { Dashboard } from "./dashboard";

export const metadata: Metadata = { title: "Accueil" };

export default function AppHome() {
  return <Dashboard />;
}
