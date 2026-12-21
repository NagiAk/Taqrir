/**
 * Session answers not yet confirmed by the server, kept on the device (IndexedDB) so that
 * nothing typed is lost when the connection drops, the tab is closed or a phone reloads the
 * page. An entry lives only until the server confirms it, and the whole store is erased at
 * sign-out. It holds answers, never the patient's identity.
 *
 * One record per (user, session): { key, values, updatedAt }. Values are the answers in the
 * same form as PUT /sessions/:id/answers (null erases an answer).
 */
import type { AnswerValue } from "@/components/template-form";

const DB_NAME = "taqrir-offline";
const STORE = "answers";

export type OutboxEntry = {
  key: string;
  values: Record<string, AnswerValue>;
  updatedAt: string;
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function db(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  dbPromise ??= new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    // Private browsing or storage refused: the form still works, without the safety net.
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return dbPromise;
}

function run<T>(
  mode: IDBTransactionMode,
  op: (s: IDBObjectStore) => IDBRequest<T>,
) {
  return db().then(
    (d) =>
      new Promise<{ ok: boolean; result?: T }>((resolve) => {
        if (!d) return resolve({ ok: false });
        try {
          const tx = d.transaction(STORE, mode);
          const req = op(tx.objectStore(STORE));
          tx.oncomplete = () => resolve({ ok: true, result: req.result });
          tx.onerror = tx.onabort = () => resolve({ ok: false });
        } catch {
          resolve({ ok: false });
        }
      }),
  );
}

export const outboxKey = (userId: string, sessionId: string) =>
  `${userId}:${sessionId}`;

export async function readOutbox(key: string): Promise<OutboxEntry | null> {
  return (
    ((await run("readonly", (s) => s.get(key))).result as
      OutboxEntry | undefined) ?? null
  );
}

export async function writeOutbox(
  key: string,
  values: Record<string, AnswerValue>,
): Promise<boolean> {
  if (Object.keys(values).length === 0)
    return (await run("readwrite", (s) => s.delete(key))).ok;
  return (
    await run("readwrite", (s) =>
      s.put({
        key,
        values,
        updatedAt: new Date().toISOString(),
      } satisfies OutboxEntry),
    )
  ).ok;
}

export async function countOutbox(userId: string): Promise<number> {
  const all =
    ((await run("readonly", (s) => s.getAll())).result as
      OutboxEntry[] | undefined) ?? [];
  return all.filter((e) => e.key.startsWith(`${userId}:`)).length;
}

export async function clearOutbox() {
  await run("readwrite", (s) => s.clear());
}
