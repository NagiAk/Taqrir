import type { Metadata } from "next";
import { SessionsOverview } from "./sessions-overview";

export const metadata: Metadata = { title: "Séances" };

export default function SessionsPage() {
  return <SessionsOverview />;
}
