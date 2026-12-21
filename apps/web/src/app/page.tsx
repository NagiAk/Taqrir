import type { Metadata } from "next";
import { Landing } from "./landing";

export const metadata: Metadata = {
  title: {
    absolute:
      "Taqrir · Comptes rendus cliniques pour orthophonistes et psychologues",
  },
  description:
    "Bilans, comptes rendus, suivi des séances, agenda, factures en dirhams et partage avec les familles, pour les cabinets d’orthophonie et de psychologie au Maroc.",
};

export default function Home() {
  return <Landing />;
}
