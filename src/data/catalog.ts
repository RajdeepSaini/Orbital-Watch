import snapshotB64 from "./snapshot.b64?raw";
import { cacheGet, cacheSet } from "./cache";
import { parseTleEntry } from "./classify";
import type { RawData, Sat } from "./types";

const TTL = 3 * 3600e3; // CelesTrak data refreshes every 2 h; we cache 3 h

/** Groups fetched live. The union of these ≈ the active catalogue plus notable dead / debris sets. */
const LIVE_GROUPS: Record<string, string> = {
  stations: "GROUP=stations",
  weather: "GROUP=weather",
  "gps-ops": "GROUP=gps-ops",
  galileo: "GROUP=galileo",
  beidou: "GROUP=beidou",
  "glo-ops": "GROUP=glo-ops",
  decaying: "SPECIAL=DECAYING",
  geo: "GROUP=geo",
  // GEO protected zone "plus": the only public CelesTrak GP set that carries non-operational payloads
  // (≈290 catalogued-dead GEO payloads among ≈1,700 objects). Status comes from the bundled SATCAT rows.
  "gpz-plus": "SPECIAL=GPZ-PLUS",
  analyst: "GROUP=analyst",
  "cosmos-1408-debris": "GROUP=cosmos-1408-debris",
  "fengyun-1c-debris": "GROUP=fengyun-1c-debris",
  "iridium-33-debris": "GROUP=iridium-33-debris",
  "cosmos-2251-debris": "GROUP=cosmos-2251-debris",
  nnss: "GROUP=nnss",
  musson: "GROUP=musson",
  active: "GROUP=active",
};

const TAG_ORDER = [
  "stations", "weather", "gps-ops", "galileo", "beidou", "glo-ops", "decaying", "geo", "gpz-plus", "analyst",
  "cosmos-1408-debris", "fengyun-1c-debris", "iridium-33-debris", "cosmos-2251-debris", "nnss", "musson",
];

export async function loadSnapshot(): Promise<RawData> {
  const bin = Uint8Array.from(atob(snapshotB64.trim()), (c) => c.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"));
  const text = await new Response(stream).text();
  const j = JSON.parse(text);
  return { ...j, source: "snapshot" } as RawData;
}

async function fetchTimeout(url: string, ms: number, init?: RequestInit): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

let backendOk: boolean | null = null;
export async function hasBackend(): Promise<boolean> {
  if (backendOk !== null) return backendOk;
  try {
    const r = await fetchTimeout("/api/health", 1800);
    backendOk = r.ok && (r.headers.get("content-type") || "").includes("json");
  } catch {
    backendOk = false;
  }
  return backendOk;
}

export interface LiveResult {
  data: RawData | null;
  fromBackend: boolean;
  loaded: number;
  total: number;
  rateLimited: boolean;
}

async function fetchGroup(g: string, useBackend: boolean): Promise<{ text: string | null; backend: boolean; limited: boolean }> {
  const key = `gp:${g}`;
  const hit = await cacheGet<string>(key, TTL);
  if (hit && !hit.stale) return { text: hit.v, backend: false, limited: false };
  let limited = false;
  const tries: string[] = [];
  if (useBackend) tries.push(`/api/gp/${encodeURIComponent(g)}`);
  tries.push(`https://celestrak.org/NORAD/elements/gp.php?${LIVE_GROUPS[g]}&FORMAT=tle`);
  for (const url of tries) {
    try {
      const r = await fetchTimeout(url, g === "active" ? 60000 : 25000);
      if (r.status === 403 || r.status === 429) {
        limited = true; // CelesTrak: "GP data has not updated since your last download" — use cache
        continue;
      }
      if (!r.ok) continue;
      const text = await r.text();
      if (!/^1 \d{4}[0-9A-Z]/m.test(text)) continue;
      void cacheSet(key, text);
      return { text, backend: url.startsWith("/api"), limited };
    } catch {
      /* network / CORS failure — try next route */
    }
  }
  return { text: hit?.v ?? null, backend: false, limited };
}

export async function fetchLive(onProgress?: (done: number, total: number) => void): Promise<LiveResult> {
  const groups = Object.keys(LIVE_GROUPS);
  const useBackend = await hasBackend();
  const out: Record<string, string> = {};
  let done = 0;
  let fromBackend = false;
  let limited = false;
  const queue = [...groups];
  const worker = async () => {
    while (queue.length) {
      const g = queue.shift()!;
      const r = await fetchGroup(g, useBackend);
      if (r.text) out[g] = r.text;
      if (r.backend) fromBackend = true;
      if (r.limited) limited = true;
      onProgress?.(++done, groups.length);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const ok = !!out.active || Object.keys(out).length >= 4;
  return {
    data: ok ? { t: new Date().toISOString(), tle: out, satcat: {}, satnogs: {}, launches: [], source: fromBackend ? "backend" : "live" } : null,
    fromBackend,
    loaded: Object.keys(out).length,
    total: groups.length,
    rateLimited: limited,
  };
}

export interface TipRow {
  NORAD_CAT_ID: string | number;
  DECAY_EPOCH?: string;
  WINDOW?: string | number;
  HIGH_INTEREST?: string;
}

/** Space-Track TIP (Tracking & Impact Prediction) feed — only available through the backend with credentials. */
export async function fetchTip(): Promise<TipRow[] | null> {
  if (!(await hasBackend())) return null;
  try {
    const r = await fetchTimeout("/api/tip", 15000);
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j) && j.length ? (j as TipRow[]) : null;
  } catch {
    return null;
  }
}

/** Override model estimates with official TIP decay epochs where available. */
export function applyTip(sats: Sat[], tip: TipRow[]): void {
  const byId = new Map(sats.map((s) => [s.id, s]));
  for (const row of tip) {
    const s = byId.get(Number(row.NORAD_CAT_ID));
    if (!s || !row.DECAY_EPOCH) continue;
    const eta = Date.parse(row.DECAY_EPOCH.replace(" ", "T") + (/Z$/.test(row.DECAY_EPOCH) ? "" : "Z"));
    if (!Number.isFinite(eta) || eta < Date.now() - 6 * 3600e3) continue;
    const win = Number(row.WINDOW) || 120;
    s.status = "decaying";
    s.reentry = {
      lifetimeDays: Math.max(0, (eta - Date.now()) / 86400000),
      etaMs: eta,
      sigmaMs: win * 60000,
      mode: s.reentry?.mode ?? "uncontrolled",
      basis: `Space-Track TIP message: decay epoch ${row.DECAY_EPOCH} UTC, window ±${win} min`,
      source: "space-track-tip",
    };
  }
}

function* triples(text: string): Generator<[string, string, string]> {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim().length);
  for (let i = 0; i + 2 < lines.length; ) {
    if (lines[i + 1].startsWith("1 ") && lines[i + 2].startsWith("2 ")) {
      yield [lines[i].trim(), lines[i + 1], lines[i + 2]];
      i += 3;
    } else i += 1;
  }
}

/** NORAD ids present in a TLE text block (used to recognise CelesTrak's live "active" membership). */
function idsIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/^1 (\d{5})/gm)) out.add(parseInt(m[1], 10));
  return out;
}

/** Merge live + snapshot data into one classified catalogue. */
export function buildCatalog(snap: RawData, live: RawData | null, nowMs: number): Sat[] {
  const sats: Sat[] = [];
  const seen = new Set<number>();
  const liveActive = !!live?.tle.active;
  // CelesTrak's "active" list is itself derived from operational status codes, so membership counts as a
  // reported status for objects that have no SATCAT row in the bundled snapshot (e.g. launched after it).
  // Only the *live* download qualifies — the snapshot groups are not re-checked.
  const activeIds = liveActive ? idsIn(live!.tle.active) : null;
  const order: [string, string][] = [];
  for (const g of TAG_ORDER) {
    const t = live?.tle[g] ?? snap.tle[g];
    if (t) order.push([g, t]);
  }
  if (live?.tle.active) order.push(["active", live.tle.active]);
  if (!liveActive) {
    for (const g of Object.keys(snap.tle)) if (!TAG_ORDER.includes(g)) order.push([g, snap.tle[g]]);
  }
  for (const [group, text] of order) {
    for (const [name, l1, l2] of triples(text)) {
      const id = parseInt(l1.slice(2, 7), 10);
      if (seen.has(id)) continue;
      const s = parseTleEntry(sats.length, name, l1, l2, group, snap.satcat[id], snap.satnogs[id], nowMs, activeIds?.has(id) ?? false);
      if (!s) continue;
      seen.add(id);
      sats.push(s);
    }
  }
  return sats;
}
