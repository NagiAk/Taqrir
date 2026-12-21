import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { CalendarView } from "./calendar-view";

export const metadata: Metadata = { title: "Agenda" };

export default function CalendarPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <CalendarView />
    </Suspense>
  );
}
