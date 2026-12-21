"use client";

import { ErrorScreen } from "@/components/error-screen";

export default function AppError(props: { error: unknown; retry: () => void }) {
  return <ErrorScreen {...props} />;
}
