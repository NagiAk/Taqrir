/**
 * Sends a browser error to the API (admin area → Erreurs). The API strips ids, e-mails and
 * phone numbers; here we only skip noise and cap how many reports one page can send.
 */
const sent = new Map<string, number>();
let total = 0;

const NOISE = [
  /ResizeObserver loop/,
  /chrome-extension:|moz-extension:|safari-extension:/,
  /Script error\.?$/,
  /AbortError|The user aborted a request/,
  /NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK/,
];

export function reportError(error: unknown) {
  if (typeof window === "undefined") return;
  const err =
    error instanceof Error
      ? error
      : new Error(typeof error === "string" ? error : "Erreur non identifiée");
  const text = `${err.name}: ${err.message}\n${err.stack ?? ""}`;
  if (NOISE.some((re) => re.test(text))) return;
  const key = `${err.name}:${err.message}`;
  const now = Date.now();
  if ((sent.get(key) ?? 0) > now - 30_000 || total >= 10) return;
  sent.set(key, now);
  total++;
  void fetch("/api/monitoring/client-errors", {
    method: "POST",
    headers: { "content-type": "application/json" },
    keepalive: true,
    body: JSON.stringify({
      name: err.name.slice(0, 120),
      message: err.message.slice(0, 2000) || "(sans message)",
      stack: err.stack?.slice(0, 20_000),
      path: window.location.pathname,
    }),
  }).catch(() => undefined);
}
