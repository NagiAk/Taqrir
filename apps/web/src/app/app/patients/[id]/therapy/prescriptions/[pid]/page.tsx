import type { Metadata } from "next";
import { Suspense } from "react";
import { PageSpinner } from "@/components/ui";
import { CalendarView } from "./calendar-view";

export const metadata: Metadata = { title: "Calendrier des séances" };

export default function SessionCalendarPage() {
  return (
    <Suspense fallback={<PageSpinner />}>
      <CalendarView />
    </Suspense>
  );
}
