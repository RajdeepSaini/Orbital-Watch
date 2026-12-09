import { eciToGeodetic, twoline2satrec } from "satellite.js";
import type { Sat } from "../data/types";
import { DEG, gmstAt, greatCircleKm } from "../engine/geo";
import { propAt, RE } from "./prop";

const MU = 398600.4418;
const RE_EQ = 6378.137;
const G0 = 9.80665;
export const NEMO = { lat: -48.8767, lon: -123.3933 };
export const NEMO_ZONE_KM = 2688;
export const ENTRY_ALT_KM = 85;
const DOWNRANGE_KM = 1000; // interface → splashdown (ballistic approximation)
const DESCENT_S = 150;

type V3 = [number, number, number];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.sqrt(dot(a, a));
const unit = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const lin = (a: V3, ka: number, b: V3, kb: number): V3 => [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];
const toScene = (v: V3): V3 => [v[0] / RE, v[2] / RE, -v[1] / RE];

export interface PlanVis {
  arc: Float32Array; // scene-frame inertial polyline (flat xyz)
  descent?: Float32Array;
  burnPos: V3;
  entryPos?: V3;
  splash?: { lat: number; lon: number };
  ring?: { radius: number; normal: V3; ghostRadius: number };
}

export interface DeorbitPlan {
  kind: "ENTRY" | "GEO";
  title: string;
  protocol: string;
  dvMs: number;
  dvLines: string[];
  propellantPct: number;
  directDvMs?: number;
  directPropellantPct?: number;
  currentApoKm: number;
  currentPerKm: number;
  targetPerKm?: number;
  graveyardKm?: number;
  transferMin: number;
  burnAtMs: number;
  entryAtMs?: number;
  splashAtMs?: number;
  windows: { tMs: number; missKm: number; inZone: boolean; burnMs: number }[];
  best?: { missKm: number; inZone: boolean; splash: { lat: number; lon: number }; burn: { lat: number; lon: number } };
  reachable: boolean;
  planeChangeDvMs?: number;
  notes: string[];
  vis: PlanVis;
}

const prop = (dvMs: number, isp = 300) => (1 - Math.exp(-dvMs / (isp * G0))) * 100;

function ellipse(at: number, e: number, p: V3, q: V3, nu0: number, nu1: number, n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const nu = nu0 + ((nu1 - nu0) * i) / n;
    const r = (at * (1 - e * e)) / (1 + e * Math.cos(nu));
    out.push(lin(p, r * Math.cos(nu), q, r * Math.sin(nu)));
  }
  return out;
}
const flat = (pts: V3[]): Float32Array => {
  const a = new Float32Array(pts.length * 3);
  pts.forEach((p, i) => {
    const s = toScene(p);
    a[i * 3] = s[0];
    a[i * 3 + 1] = s[1];
    a[i * 3 + 2] = s[2];
  });
  return a;
};

function latLonAt(v: V3, ms: number): { lat: number; lon: number } {
  const g = eciToGeodetic({ x: v[0], y: v[1], z: v[2] }, gmstAt(ms));
  return { lat: g.latitude / DEG, lon: g.longitude / DEG };
}

/** ECI direction → lat/lon at a given time using GMST (spherical; planning-grade). */
function dirLatLon(d: V3, ms: number): { lat: number; lon: number } {
  const g = gmstAt(ms);
  const c = Math.cos(g), s = Math.sin(g);
  const x = d[0] * c + d[1] * s;
  const y = -d[0] * s + d[1] * c;
  return { lat: Math.asin(Math.max(-1, Math.min(1, d[2]))) / DEG, lon: Math.atan2(y, x) / DEG };
}

export function planDeorbit(sat: Sat, nowMs: number): DeorbitPlan | null {
  const rec = twoline2satrec(sat.l1, sat.l2);
  const pv0 = propAt(rec, nowMs);
  if (!pv0) return null;
  return sat.regime === "GEO" ? planGeo(sat, pv0, nowMs) : planEntry(sat, rec, nowMs);
}

function planGeo(sat: Sat, pv: NonNullable<ReturnType<typeof propAt>>, nowMs: number): DeorbitPlan {
  const r: V3 = [pv.position.x, pv.position.y, pv.position.z];
  const v: V3 = [pv.velocity.x, pv.velocity.y, pv.velocity.z];
  const r1 = len(r);
  const raise = 300;
  const r2 = r1 + raise;
  const at = (r1 + r2) / 2;
  const dv1 = (Math.sqrt(MU * (2 / r1 - 1 / at)) - Math.sqrt(MU / r1)) * 1000;
  const dv2 = (Math.sqrt(MU / r2) - Math.sqrt(MU * (2 / r2 - 1 / at))) * 1000;
  const total = dv1 + dv2;
  const rp = RE_EQ + ENTRY_ALT_KM;
  const at2 = (r1 + rp) / 2;
  const direct = (Math.sqrt(MU / r1) - Math.sqrt(MU * (2 / r1 - 1 / at2))) * 1000;
  const h = unit(cross(r, v));
  const rh = unit(r);
  const th = unit(cross(h, rh));
  const e = (r2 - r1) / (r1 + r2);
  const pts = ellipse(at, e, rh, th, 0, Math.PI, 90);
  const transferMin = (Math.PI * Math.sqrt((at * at * at) / MU)) / 60;
  return {
    kind: "GEO",
    title: "GEO graveyard disposal",
    protocol: "Geostationary satellites are not deorbited to Earth: re-entry from 35,786 km is fuel-prohibitive. IADC guidelines require raising the orbit above the protected GEO belt into a graveyard orbit.",
    dvMs: total,
    dvLines: [
      `Burn 1 — prograde at current radius: ${dv1.toFixed(2)} m/s`,
      `Burn 2 — circularise at +${raise} km: ${dv2.toFixed(2)} m/s`,
    ],
    propellantPct: prop(total),
    directDvMs: direct,
    directPropellantPct: prop(direct),
    currentApoKm: sat.apogee,
    currentPerKm: sat.perigee,
    graveyardKm: r2 - RE_EQ,
    transferMin,
    burnAtMs: nowMs,
    windows: [],
    reachable: true,
    notes: [
      `Direct Earth deorbit from this radius would need ≈ ${direct.toFixed(0)} m/s (${prop(direct).toFixed(0)}% of spacecraft mass as propellant at Isp 300 s) versus ≈ ${total.toFixed(1)} m/s (${prop(total).toFixed(2)}%) for the graveyard boost.`,
      "Graveyard target ≈ GEO + 300 km (IADC: 235 km + 1000·Cr·A/m); the satellite must be passivated afterwards (vent propellant, discharge batteries).",
    ],
    vis: { arc: flat(pts), burnPos: toScene(r), ring: { radius: r2 / RE, normal: toScene(h), ghostRadius: r1 / RE } },
  };
}

function planEntry(sat: Sat, rec: ReturnType<typeof twoline2satrec>, nowMs: number): DeorbitPlan {
  const a = sat.sma;
  const ra = a * (1 + sat.ecc);
  const rp = RE_EQ + ENTRY_ALT_KM;
  const regimeTxt = sat.regime === "LEO" ? "LEO controlled re-entry" : `${sat.regime} high-energy disposal`;
  const notes: string[] = [];
  if (sat.regime !== "LEO") notes.push(`${sat.regime} operators normally prefer a disposal orbit; a full re-entry burn is shown for reference only.`);

  if (sat.perigee <= ENTRY_ALT_KM + 5) {
    const pv = propAt(rec, nowMs)!;
    const r: V3 = [pv.position.x, pv.position.y, pv.position.z];
    return {
      kind: "ENTRY", title: regimeTxt, protocol: "Perigee is already inside the atmosphere — natural decay will re-enter this object without a burn.",
      dvMs: 0, dvLines: ["No burn required"], propellantPct: 0, currentApoKm: sat.apogee, currentPerKm: sat.perigee, targetPerKm: ENTRY_ALT_KM,
      transferMin: 0, burnAtMs: nowMs, windows: [], reachable: false, notes: ["Perigee below ~90 km."],
      vis: { arc: new Float32Array(0), burnPos: toScene(r) },
    };
  }

  const at = (ra + rp) / 2;
  const et = (ra - rp) / (ra + rp);
  const vA = Math.sqrt(MU * (2 / ra - 1 / a));
  const vT = Math.sqrt(MU * (2 / ra - 1 / at));
  const dv = (vA - vT) * 1000;
  const halfMs = Math.PI * Math.sqrt((at * at * at) / MU) * 1000;
  const downrange = DOWNRANGE_KM / (RE_EQ + 40);
  const nearCircular = sat.ecc < 0.02;

  interface Cand { tb: number; miss: number }
  const evalAt = (tb: number, thresh: number): (Cand & { r: V3; v: V3; p: V3; q: V3; splash: { lat: number; lon: number } }) | null => {
    const pv = propAt(rec, tb);
    if (!pv) return null;
    const r: V3 = [pv.position.x, pv.position.y, pv.position.z];
    const v: V3 = [pv.velocity.x, pv.velocity.y, pv.velocity.z];
    if (!nearCircular && len(r) < ra * thresh) return null;
    const h = unit(cross(r, v));
    const p = unit(lin(r, -1, [0, 0, 0], 0));
    const q = unit(cross(h, p));
    const sd = lin(p, Math.cos(downrange), q, Math.sin(downrange));
    const ts = tb + halfMs + DESCENT_S * 1000;
    const ll = dirLatLon(sd, ts);
    return { tb, miss: greatCircleKm(ll.lat, ll.lon, NEMO.lat, NEMO.lon), r, v, p, q, splash: ll };
  };

  const STEP = 30000;
  const N = Math.floor((72 * 3600e3) / STEP);
  const cands: Cand[] = [];
  for (let k = 0; k <= N; k++) {
    const c = evalAt(nowMs + k * STEP, 0.985);
    if (c) cands.push({ tb: c.tb, miss: c.miss });
  }
  if (!cands.length) {
    for (let k = 0; k <= N; k++) {
      const c = evalAt(nowMs + k * STEP, 0.93);
      if (c) cands.push({ tb: c.tb, miss: c.miss });
    }
  }
  const pv = propAt(rec, nowMs)!;
  const rNow: V3 = [pv.position.x, pv.position.y, pv.position.z];
  if (!cands.length) {
    return {
      kind: "ENTRY", title: regimeTxt, protocol: "No apogee pass found in the 72-hour scan window.", dvMs: dv, dvLines: [`Apogee burn: ${dv.toFixed(1)} m/s`],
      propellantPct: prop(dv), currentApoKm: sat.apogee, currentPerKm: sat.perigee, targetPerKm: ENTRY_ALT_KM, transferMin: (halfMs * 2) / 60000,
      burnAtMs: nowMs, windows: [], reachable: false, notes, vis: { arc: new Float32Array(0), burnPos: toScene(rNow) },
    };
  }
  // local minima → distinct windows
  const minima: Cand[] = [];
  for (let i = 0; i < cands.length; i++) {
    const prev = cands[i - 1]?.miss ?? Infinity;
    const next = cands[i + 1]?.miss ?? Infinity;
    if (cands[i].miss <= prev && cands[i].miss <= next) minima.push(cands[i]);
  }
  minima.sort((x, y) => x.miss - y.miss);
  const picked: Cand[] = [];
  for (const m of minima) {
    if (picked.every((p) => Math.abs(p.tb - m.tb) > 40 * 60e3)) picked.push(m);
    if (picked.length >= 3) break;
  }
  // refine best at 1 s
  const coarse = picked[0];
  let bestC = evalAt(coarse.tb, nearCircular ? 0 : 0.93);
  for (let dt = -STEP; dt <= STEP; dt += 1000) {
    const c = evalAt(coarse.tb + dt, nearCircular ? 0 : 0.93);
    if (c && (!bestC || c.miss < bestC.miss)) bestC = c;
  }
  if (!bestC) bestC = evalAt(coarse.tb, 0.9)!;
  const tb = bestC.tb;
  const te = tb + halfMs;
  const ts = te + DESCENT_S * 1000;

  const arcPts = ellipse(at, et, bestC.p, bestC.q, Math.PI, 2 * Math.PI, 120);
  const entryKm = arcPts[arcPts.length - 1];
  const splashDir = lin(bestC.p, Math.cos(downrange), bestC.q, Math.sin(downrange));
  const desc: V3[] = [];
  const rSurf = RE;
  for (let i = 0; i <= 24; i++) {
    const s = i / 24;
    const ang = downrange * s;
    const d = lin(bestC.p, Math.cos(ang), bestC.q, Math.sin(ang));
    const rr = len(entryKm) - (len(entryKm) - rSurf) * s * s;
    desc.push([d[0] * rr, d[1] * rr, d[2] * rr]);
  }
  void splashDir;

  const inc = sat.incl;
  const maxLat = inc <= 90 ? inc : 180 - inc;
  const need = Math.abs(NEMO.lat);
  const reachable = bestC.miss <= NEMO_ZONE_KM;
  let planeChange: number | undefined;
  if (maxLat < need) {
    planeChange = 2 * vT * 1000 * Math.sin(((need - maxLat) * DEG) / 2);
    notes.push(`Orbit inclination ${inc.toFixed(1)}° never reaches 48.9°S — a plane change of ≥ ${(need - maxLat).toFixed(1)}° (≈ ${planeChange.toFixed(0)} m/s) would be needed to target Point Nemo.`);
  }
  if (!reachable && maxLat >= need) notes.push("No pass inside the Point Nemo exclusion zone in the next 72 h with an in-plane burn; the closest window is shown.");
  if (reachable) notes.push("Splashdown lands inside the Point Nemo spacecraft cemetery (≥ 2,688 km from any land) — debris footprint is expected to be over open ocean.");
  notes.push("Planning-grade model: two-body transfer from SGP4 state, 1,000 km ballistic downrange from the 85 km entry interface, J2/drag during coast ignored.");

  return {
    kind: "ENTRY",
    title: regimeTxt,
    protocol: "Retrograde burn at apogee lowers perigee to the 85 km entry interface; the Hohmann half-orbit then carries the spacecraft over the Point Nemo South Pacific Ocean Uninhabited Area.",
    dvMs: dv,
    dvLines: [
      `Apogee ${(ra - RE_EQ).toFixed(0)} km → perigee ${ENTRY_ALT_KM} km`,
      `vis-viva: v_circ/apo ${(vA * 1000).toFixed(1)} m/s → v_transfer ${(vT * 1000).toFixed(1)} m/s`,
    ],
    propellantPct: prop(dv),
    currentApoKm: sat.apogee,
    currentPerKm: sat.perigee,
    targetPerKm: ENTRY_ALT_KM,
    transferMin: (halfMs * 2) / 60000,
    burnAtMs: tb,
    entryAtMs: te,
    splashAtMs: ts,
    windows: picked.map((p) => ({ tMs: p.tb + halfMs + DESCENT_S * 1000, burnMs: p.tb, missKm: p.miss, inZone: p.miss <= NEMO_ZONE_KM })),
    best: { missKm: bestC.miss, inZone: reachable, splash: bestC.splash, burn: latLonAt(bestC.r, tb) },
    reachable,
    planeChangeDvMs: planeChange,
    notes,
    vis: {
      arc: flat(arcPts),
      descent: flat(desc),
      burnPos: toScene(bestC.r),
      entryPos: toScene(entryKm),
      splash: bestC.splash,
    },
  };
}

/* --------------------------- re-entry ground-track corridor --------------------------- */
export interface GroundTrack {
  pts: Float32Array; // lat, lon, u (0..1) per sample
  marker?: { lat: number; lon: number; tMs: number };
  startMs: number;
  endMs: number;
  truncated: boolean;
}

export function groundTrack(sat: Sat, nowMs: number): GroundTrack {
  const rec = twoline2satrec(sat.l1, sat.l2);
  let end = nowMs + 3 * 3600e3;
  let truncated = true;
  if (sat.reentry) {
    const want = sat.reentry.etaMs + sat.reentry.sigmaMs;
    end = Math.min(Math.max(want, nowMs + 3 * 3600e3), nowMs + 48 * 3600e3);
    truncated = want > end;
  }
  const n = Math.min(2400, Math.max(120, Math.floor((end - nowMs) / 40000)));
  const out: number[] = [];
  let last: { lat: number; lon: number } | null = null;
  let markerAt: { lat: number; lon: number; tMs: number } | undefined;
  const target = sat.reentry ? Math.min(Math.max(sat.reentry.etaMs, nowMs), end) : -1;
  for (let i = 0; i <= n; i++) {
    const t = nowMs + ((end - nowMs) * i) / n;
    const pv = propAt(rec, t);
    if (!pv) break;
    const g = eciToGeodetic(pv.position, gmstAt(t));
    if (g.height < 40) break;
    const ll = { lat: g.latitude / DEG, lon: g.longitude / DEG };
    out.push(ll.lat, ll.lon, i / n);
    last = ll;
    if (target > 0 && !markerAt && t >= target) markerAt = { ...ll, tMs: t };
  }
  if (!markerAt && last && target > 0) markerAt = { ...last, tMs: target };
  return { pts: Float32Array.from(out), marker: markerAt, startMs: nowMs, endMs: end, truncated };
}
