import type { Metadata } from "next";
import { Settings } from "./settings";

export const metadata: Metadata = { title: "Réglages" };

export default function SettingsPage() {
  return <Settings />;
}
