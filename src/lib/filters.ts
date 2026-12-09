import type { Filters, Layers, Purpose, Regime, Sat, Status } from "../data/types";
import { hasOpenData } from "../data/openData";

export const DEFAULT_FILTERS: Filters = {
  status: { operational: true, unknown: true, dead: true, decaying: true, debris: true },
  regime: { LEO: true, MEO: true, GEO: true, HEO: true },
  purpose: { comms: true, eo: true, nav: true, science: true, weather: true, military: true, unknown: true },
  preset: null,
  family: null,
};

export const DEFAULT_LAYERS: Layers = { terminator: true, mesh: false, rings: false, nemo: true, borders: true };

export interface Preset {
  key: string;
  label: string;
  test: (s: Sat) => boolean;
  hint: string;
}
export const PRESETS: Preset[] = [
  { key: "ISS", label: "ISS", hint: "The space station and visiting craft", test: (s) => s.family === "STATIONS" },
  { key: "STARLINK", label: "Starlink", hint: "Internet satellites close to Earth", test: (s) => s.family === "STARLINK" },
  { key: "GPS", label: "GPS", hint: "Navigation ring, mid-height", test: (s) => s.family === "GPS" },
  { key: "GALILEO", label: "Galileo", hint: "European navigation", test: (s) => s.family === "GALILEO" },
  { key: "ONEWEB", label: "OneWeb", hint: "Internet satellites close to Earth", test: (s) => s.family === "ONEWEB" },
  { key: "REENTRY", label: "Falling soon", hint: "Coming back down", test: (s) => s.status === "decaying" },
  { key: "OPENDATA", label: "Has open data", hint: "Satellites with a public data archive we know of (curated list)", test: hasOpenData },
];

export function computeMask(sats: Sat[], f: Filters, forceIdx: number): Uint8Array {
  const out = new Uint8Array(sats.length);
  const preset = PRESETS.find((p) => p.key === f.preset);
  for (let i = 0; i < sats.length; i++) {
    const s = sats[i];
    let ok = f.status[s.status] && f.regime[s.regime] && f.purpose[s.purpose];
    if (ok && preset) ok = preset.test(s);
    if (ok && f.family) ok = s.family === f.family;
    out[i] = ok ? 1 : 0;
  }
  if (forceIdx >= 0 && forceIdx < out.length) out[forceIdx] = 1;
  return out;
}

export function countBy<K extends string>(sats: Sat[], key: (s: Sat) => K): Record<K, number> {
  const r = {} as Record<K, number>;
  for (const s of sats) r[key(s)] = (r[key(s)] ?? 0) + 1;
  return r;
}

export type { Status, Regime, Purpose };

/** Fuzzy search over name / NORAD id / COSPAR / constellation. */
export interface SearchHit {
  kind: "sat" | "family";
  sat?: Sat;
  family?: string;
  count?: number;
  score: number;
}

function subseq(q: string, t: string): number {
  let i = 0, gaps = 0, last = -1;
  for (let j = 0; j < t.length && i < q.length; j++) {
    if (t[j] === q[i]) {
      if (last >= 0 && j - last > 1) gaps++;
      last = j;
      i++;
    }
  }
  return i === q.length ? 20 - Math.min(18, gaps * 3) : 0;
}

export function searchCatalog(sats: Sat[], q: string, famCounts: Record<string, number>): SearchHit[] {
  const query = q.trim().toLowerCase();
  if (!query) return [];
  const hits: SearchHit[] = [];
  const isNum = /^\d+$/.test(query);
  for (const [fam, c] of Object.entries(famCounts)) {
    const f = fam.toLowerCase();
    if (c >= 3 && (f === query || (query.length >= 3 && f.startsWith(query)))) hits.push({ kind: "family", family: fam, count: c, score: f === query ? 1000 : 400 });
  }
  for (const s of sats) {
    const name = s.name.toLowerCase();
    let sc = 0;
    if (isNum) {
      const id = String(s.id);
      if (id === query) sc = 900;
      else if (id.startsWith(query)) sc = 300 - id.length;
    } else {
      if (name === query) sc = 800;
      else if (name.startsWith(query)) sc = 500 - name.length;
      else if (name.includes(query)) sc = 250 - name.indexOf(query);
      else if (s.intl && s.intl.toLowerCase().startsWith(query)) sc = 200;
      else if (query.length >= 3) sc = subseq(query, name);
    }
    if (sc > 0) {
      if (s.status === "operational") sc += 15;
      if (s.kind !== "PAY") sc -= 20;
      hits.push({ kind: "sat", sat: s, score: sc });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 9);
}
