import type { Metadata } from "next";
import { BillingSettings } from "./billing-settings";

export const metadata: Metadata = { title: "Facturation" };

export default function BillingSettingsPage() {
  return <BillingSettings />;
}
