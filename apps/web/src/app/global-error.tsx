"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/report-error";

/** The root layout itself failed: no styles or translations are loaded, so plain French. */
export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => reportError(error), [error]);
  return (
    <html lang="fr">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          textAlign: "center",
          padding: "64px 16px",
          color: "#1f2a28",
        }}
      >
        <title>Taqrir</title>
        <h1 style={{ fontSize: 24 }}>Taqrir a rencontré un problème.</h1>
        <p style={{ color: "#5b6663" }}>
          L’équipe en est prévenue. Ce que vous aviez enregistré est conservé.
        </p>
        <button
          onClick={() => retry()}
          style={{
            marginTop: 16,
            padding: "10px 20px",
            borderRadius: 12,
            border: 0,
            background: "#0f5e52",
            color: "#fff",
            fontSize: 15,
            cursor: "pointer",
          }}
        >
          Réessayer
        </button>
      </body>
    </html>
  );
}
