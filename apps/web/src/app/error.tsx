"use client";

import { ErrorScreen } from "@/components/error-screen";

export default function RootError(props: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <main className="px-4">
      <ErrorScreen {...props} />
    </main>
  );
}
