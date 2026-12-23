"use client";

import { HocuspocusProvider } from "@hocuspocus/provider";
import { useEffect, useState } from "react";

export function collabUrl(): string {
  if (process.env.NEXT_PUBLIC_COLLAB_URL)
    return process.env.NEXT_PUBLIC_COLLAB_URL;
  const { protocol, hostname, host } = window.location;
  // In development the web app (3000) and the API (3001) run side by side; Next can't proxy WebSockets.
  if (process.env.NODE_ENV === "development")
    return `ws://${hostname}:3001/api/collab`;
  return `${protocol === "https:" ? "wss" : "ws"}://${host}/api/collab`;
}

const COLORS = [
  "#0f766e",
  "#b45309",
  "#7c3aed",
  "#be123c",
  "#1d4ed8",
  "#15803d",
  "#c2410c",
  "#a21caf",
];
export function colorFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length]!;
}

export type Peer = { id: string; name: string; color: string };
export type CollabStatus =
  "connecting" | "connected" | "disconnected" | "denied";

export function useReportCollab(opts: {
  name: string | null;
  getToken: () => Promise<string | null>;
  user: Peer | null;
  onMessage: (msg: { type: string; [k: string]: unknown }) => void;
}) {
  const { name, getToken, user, onMessage } = opts;
  const [provider, setProvider] = useState<HocuspocusProvider | null>(null);
  const [status, setStatus] = useState<CollabStatus>("connecting");
  const [synced, setSynced] = useState(false);
  const [unsynced, setUnsynced] = useState(0);
  const [peers, setPeers] = useState<Peer[]>([]);
  const onMessageRef = useLatest(onMessage);
  const userKey = user ? `${user.id}|${user.name}|${user.color}` : null;

  useEffect(() => {
    if (!name || !userKey) return;
    const [id, displayName, color] = userKey.split("|");
    const p = new HocuspocusProvider({
      url: collabUrl(),
      name,
      token: async () => (await getToken()) ?? "",
      onStatus: ({ status: s }) =>
        setStatus((prev) => (prev === "denied" ? prev : (s as CollabStatus))),
      onAuthenticationFailed: () => setStatus("denied"),
      // Access was withdrawn while the report was open.
      onClose: ({ event }) => {
        if (event.reason === "Forbidden") setStatus("denied");
      },
      onSynced: ({ state }) => setSynced(state),
      onUnsyncedChanges: ({ number }) => setUnsynced(number),
      onAwarenessChange: ({ states }) => {
        const seen = new Map<string, Peer>();
        for (const s of states as { clientId: number; user?: Peer }[]) {
          if (s.user?.id && s.user.id !== id) seen.set(s.user.id, s.user);
        }
        setPeers([...seen.values()]);
      },
      onStateless: ({ payload }) => {
        try {
          onMessageRef.current(JSON.parse(payload));
        } catch {}
      },
    });
    p.setAwarenessField("user", { id, name: displayName, color });
    setProvider(p);
    return () => {
      p.destroy();
      setProvider(null);
      setSynced(false);
      setPeers([]);
      setStatus("connecting");
    };
  }, [name, userKey, getToken, onMessageRef]);

  return { provider, status, synced, unsynced, peers };
}

function useLatest<T>(value: T) {
  const [ref] = useState(() => ({ current: value }));
  useEffect(() => {
    ref.current = value;
  });
  return ref;
}
