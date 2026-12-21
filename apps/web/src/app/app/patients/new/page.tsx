import type { Metadata } from "next";
import { NewPatient } from "./new-patient";

export const metadata: Metadata = { title: "Nouveau patient" };

export default function NewPatientPage() {
  return <NewPatient />;
}
