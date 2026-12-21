import type { Metadata } from "next";
import { PrivacySettings } from "./privacy-settings";

export const metadata: Metadata = { title: "Protection des données" };

export default function PrivacyPage() {
  return <PrivacySettings />;
}
