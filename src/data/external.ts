import { cacheGet, cacheSet } from "./cache";
import { hasBackend } from "./catalog";
import { FAMILY_LAUNCH_KW, FAMILY_WIKI, flagshipFor, type Flagship } from "./flagship";
import type { Launch, Sat } from "./types";

async function getJSON<T>(url: string, ms = 9000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return (await r.json()) as T;
  } finally {
    clearTimeout(t);
  }
}

/* ------------------------------ SATCAT (live, single object) ------------------------------ */
export interface SatcatLive {
  OBJECT_TYPE?: string;
  OPS_STATUS_CODE?: string;
  OWNER?: string;
  LAUNCH_DATE?: string;
  LAUNCH_SITE?: string;
  DECAY_DATE?: string;
  RCS?: number | null;
}
export async function fetchSatcatOne(id: number): Promise<SatcatLive | null> {
  const key = `satcat:${id}`;
  const hit = await cacheGet<SatcatLive>(key, 24 * 3600e3);
  if (hit && !hit.stale) return hit.v;
  try {
    const url = (await hasBackend()) ? `/api/satcat/${id}` : `https://celestrak.org/satcat/records.php?CATNR=${id}&FORMAT=json`;
    const arr = await getJSON<SatcatLive[]>(url);
    if (arr?.[0]) {
      void cacheSet(key, arr[0]);
      return arr[0];
    }
  } catch {
    /* offline */
  }
  return hit?.v ?? null;
}

/* ---------------------------------- SatNOGS DB ---------------------------------- */
export interface SatnogsInfo {
  name: string;
  names: string;
  status: string;
  operator: string;
  countries: string;
  website: string;
  launched: string;
}
export async function fetchSatnogsOne(id: number): Promise<SatnogsInfo | null> {
  const key = `satnogs:${id}`;
  const hit = await cacheGet<SatnogsInfo | null>(key, 24 * 3600e3);
  if (hit && !hit.stale) return hit.v;
  try {
    // db.satnogs.org does not send CORS headers, so this only works through the bundled backend proxy.
    if (!(await hasBackend())) return hit?.v ?? null;
    const arr = await getJSON<SatnogsInfo[]>(`/api/satnogs/${id}`);
    const v = arr?.[0] ?? null;
    void cacheSet(key, v);
    return v;
  } catch {
    return hit?.v ?? null;
  }
}

/* ---------------------------------- Wikipedia ---------------------------------- */
export interface WikiSummary {
  title: string;
  extract: string;
  url: string;
}
async function wikiSummary(title: string): Promise<WikiSummary | null> {
  const j = await getJSON<{ title: string; extract: string; content_urls?: { desktop?: { page?: string } }; type?: string }>(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}?redirect=true`,
  );
  if (!j.extract || j.type === "disambiguation") return null;
  return { title: j.title, extract: j.extract, url: j.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}` };
}

export async function fetchWikipedia(sat: Sat, fl?: Flagship): Promise<WikiSummary | null> {
  const key = `wiki:${fl?.wiki ?? sat.family}:${fl?.wiki || FAMILY_WIKI[sat.family] ? "" : sat.id}`;
  const hit = await cacheGet<WikiSummary | null>(key, 7 * 24 * 3600e3);
  if (hit && !hit.stale) return hit.v;
  try {
    const direct = fl?.wiki || FAMILY_WIKI[sat.family];
    let res: WikiSummary | null = null;
    if (direct) res = await wikiSummary(direct);
    else if (sat.kind === "PAY") {
      const q = sat.name.replace(/\s*\(.*?\)\s*/g, " ").trim();
      const s = await getJSON<{ query: { search: { title: string; snippet: string }[] } }>(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(q + " satellite")}&srlimit=3&format=json&origin=*`,
      );
      for (const r of s.query.search) {
        if (!/satellite|spacecraft|space|orbit|launch/i.test(r.snippet + r.title)) continue;
        const w = await wikiSummary(r.title);
        if (w && /satellite|spacecraft|space|orbit/i.test(w.extract)) {
          res = w;
          break;
        }
      }
    }
    void cacheSet(key, res);
    return res;
  } catch {
    return hit?.v ?? null;
  }
}

/* ------------------------------- Launch Library 2 ------------------------------- */
export interface LaunchData {
  launches: Launch[];
  source: "live" | "cache" | "snapshot";
  t: number;
}
let launchPromise: Promise<LaunchData> | null = null;
export function getLaunches(snapshot: Launch[]): Promise<LaunchData> {
  if (launchPromise) return launchPromise;
  launchPromise = (async () => {
    const key = "ll2:upcoming";
    const hit = await cacheGet<Launch[]>(key, 6 * 3600e3); // free tier is rate-limited: cache 6 h
    if (hit && !hit.stale) return { launches: hit.v, source: "cache" as const, t: hit.t };
    try {
      const url = (await hasBackend()) ? "/api/launches" : "https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=100&mode=normal";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const j = await getJSON<any>(url, 12000);
      const list: Launch[] = Array.isArray(j)
        ? j
        : (j.results || []).map((l: any) => ({
            id: l.id,
            name: l.name,
            net: l.net,
            status: l.status?.abbrev || "",
            rocket: l.rocket?.configuration?.full_name || l.rocket?.configuration?.name || "",
            provider: l.launch_service_provider?.name || "",
            mission: l.mission?.name || "",
            desc: (l.mission?.description || "").slice(0, 260),
            type: l.mission?.type || "",
            orbit: l.mission?.orbit?.abbrev || "",
            pad: l.pad?.name || "",
            loc: l.pad?.location?.name || "",
          }));
      if (list.length) {
        void cacheSet(key, list);
        return { launches: list, source: "live" as const, t: Date.now() };
      }
    } catch {
      /* rate limited or offline → graceful fallback */
    }
    if (hit) return { launches: hit.v, source: "cache" as const, t: hit.t };
    return { launches: snapshot, source: "snapshot" as const, t: Date.now() };
  })();
  return launchPromise;
}

export type SuccessionBadge = "Direct Replacement" | "Constellation Replenishment" | "No Announced Replacement";
export interface Succession {
  badge: SuccessionBadge;
  headline: string;
  detail: string;
  launch?: Launch;
  basis: string;
}

const GENERIC = new Set(["COSMOS", "USA", "CZ", "SL", "OBJECT", "UNKNOWN", "TBA", "DEB", "CUBESAT", "SAT"]);

export function matchLaunch(sat: Sat, fl: Flagship | undefined, launches: Launch[], nowMs: number): Launch | undefined {
  let rx: RegExp | undefined = fl?.launchKw ?? FAMILY_LAUNCH_KW[sat.family];
  if (!rx && sat.family.length >= 4 && !GENERIC.has(sat.family)) rx = new RegExp(`\\b${sat.family}\\b`, "i");
  if (!rx) return undefined;
  return launches
    .filter((l) => new Date(l.net).getTime() > nowMs - 6 * 3600e3 && rx!.test(`${l.name} ${l.mission} ${l.desc}`))
    .sort((a, b) => new Date(a.net).getTime() - new Date(b.net).getTime())[0];
}

export function computeSuccession(sat: Sat, launches: Launch[], nowMs: number): Succession {
  const fl = flagshipFor(sat.id, sat.name.toUpperCase());
  if (sat.kind !== "PAY") {
    return { badge: "No Announced Replacement", headline: "Not applicable", detail: "Debris and spent rocket bodies are not replaced; they are tracked for collision avoidance and decay.", basis: "Object type" };
  }
  const launch = matchLaunch(sat, fl, launches, nowMs);
  const constellation = !!FAMILY_LAUNCH_KW[sat.family] && !["STATIONS", "NOAA", "SENTINEL", "LANDSAT", "GOES", "METEOSAT", "FENGYUN", "YAOGAN"].includes(sat.family);
  if (fl?.replacement) {
    return {
      badge: "Direct Replacement",
      headline: fl.replacement.name,
      detail: fl.replacement.detail,
      launch,
      basis: "Curated succession table (agency programme documents)",
    };
  }
  if (launch && (constellation || fl)) {
    return {
      badge: "Constellation Replenishment",
      headline: `${sat.family === "STATIONS" ? "Station logistics" : sat.family} replenishment mission`,
      detail: constellation
        ? "Satellites in this family are launched in batches to replace retiring or deorbited units."
        : "A scheduled mission for this programme was matched in the Launch Library 2 manifest.",
      launch,
      basis: "The Space Devs · Launch Library 2 (upcoming manifest)",
    };
  }
  if (launch) {
    return {
      badge: "Constellation Replenishment",
      headline: `Upcoming ${sat.family} launch`,
      detail: "A scheduled mission whose name matches this satellite family was found; it may carry sister spacecraft.",
      launch,
      basis: "The Space Devs · Launch Library 2 (name match — verify)",
    };
  }
  return {
    badge: "No Announced Replacement",
    headline: "No replacement found",
    detail: "Neither the curated succession table nor the upcoming-launch manifest lists a successor for this spacecraft.",
    basis: "Curated table + Launch Library 2",
  };
}
