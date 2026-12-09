/** Tiny IndexedDB key/value cache (falls back to memory) used to respect upstream rate limits. */
const DB = "orbita-cache-v1";
const STORE = "kv";
let dbp: Promise<IDBDatabase | null> | null = null;
const mem = new Map<string, { t: number; v: unknown }>();

function open(): Promise<IDBDatabase | null> {
  if (!dbp) {
    dbp = new Promise((resolve) => {
      try {
        const rq = indexedDB.open(DB, 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
        rq.onsuccess = () => resolve(rq.result);
        rq.onerror = () => resolve(null);
        rq.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbp;
}

export interface CacheHit<T> {
  v: T;
  t: number;
  stale: boolean;
}

export async function cacheGet<T>(key: string, ttlMs: number): Promise<CacheHit<T> | null> {
  const m = mem.get(key);
  if (m) return { v: m.v as T, t: m.t, stale: Date.now() - m.t > ttlMs };
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const rq = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      rq.onsuccess = () => {
        const r = rq.result as { t: number; v: T } | undefined;
        if (!r) return resolve(null);
        mem.set(key, r);
        resolve({ v: r.v, t: r.t, stale: Date.now() - r.t > ttlMs });
      };
      rq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function cacheSet<T>(key: string, v: T): Promise<void> {
  const rec = { t: Date.now(), v };
  mem.set(key, rec);
  const db = await open();
  if (!db) return;
  try {
    db.transaction(STORE, "readwrite").objectStore(STORE).put(rec, key);
  } catch {
    /* quota or private mode: memory cache only */
  }
}
