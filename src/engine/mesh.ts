import type { Sat } from "../data/types";

/**
 * Constellation mesh topology (inter-satellite laser-link analogue).
 * Neighbours are chosen *structurally* — within a shell, along each orbital plane and to the nearest
 * phase in the adjacent plane — never between random satellites. Orbital elements are first advanced
 * to a common epoch (with J2 secular drift) so planes/phases from different TLE epochs are comparable.
 */
const J2 = 1.08263e-3;
const RE_EQ = 6378.137;
const D2R = Math.PI / 180;

interface Cfg {
  planeGap: number; // deg of RAAN gap that separates planes
  inPlane: number; // max phase gap (deg) for an in-plane link
  crossPhase: number; // max phase offset (deg) for a cross-plane link
  crossRaan: number; // max RAAN separation (deg) between linked planes
}
export const MESH_CFG: Record<string, Cfg> = {
  STARLINK: { planeGap: 1.6, inPlane: 40, crossPhase: 7, crossRaan: 14 },
  ONEWEB: { planeGap: 3, inPlane: 45, crossPhase: 16, crossRaan: 40 },
  IRIDIUM: { planeGap: 5, inPlane: 50, crossPhase: 24, crossRaan: 45 },
  GPS: { planeGap: 12, inPlane: 140, crossPhase: 50, crossRaan: 80 },
  GALILEO: { planeGap: 12, inPlane: 140, crossPhase: 50, crossRaan: 130 },
  GLONASS: { planeGap: 12, inPlane: 140, crossPhase: 50, crossRaan: 130 },
  BEIDOU: { planeGap: 12, inPlane: 140, crossPhase: 40, crossRaan: 130 },
};
export const MESH_FAMILIES = Object.keys(MESH_CFG);

export interface LinkSet {
  pairs: Uint32Array; // a0,b0,a1,b1...
  seeds: Float32Array; // one per link
  perFamily: Record<string, number>;
}

const wrap360 = (x: number) => ((x % 360) + 360) % 360;
const angDiff = (a: number, b: number) => {
  const d = Math.abs(wrap360(a) - wrap360(b));
  return d > 180 ? 360 - d : d;
};

export function buildLinks(sats: Sat[], nowMs: number): LinkSet {
  const pairs: number[] = [];
  const perFamily: Record<string, number> = {};
  for (const fam of MESH_FAMILIES) {
    const cfg = MESH_CFG[fam];
    const members = sats.filter((s) => s.family === fam && s.status === "operational" && s.kind === "PAY" && s.perigee > 300);
    if (members.length < 4) continue;
    const shells = new Map<string, { s: Sat; raan: number; u: number }[]>();
    for (const s of members) {
      const dt = (nowMs - s.epochMs) / 1000;
      const nRad = (s.n * 2 * Math.PI) / 86400;
      const p = s.sma * (1 - s.ecc * s.ecc);
      const k = J2 * (RE_EQ / p) ** 2;
      const ci = Math.cos(s.incl * D2R);
      const raanDot = -1.5 * k * nRad * ci;
      const uDot = nRad * (1 + 0.75 * k * ((5 * ci * ci - 1) + Math.sqrt(1 - s.ecc * s.ecc) * (3 * ci * ci - 1)));
      const raan = wrap360(s.raan + raanDot * dt / D2R);
      const u = wrap360(s.argp + s.ma + (uDot * dt) / D2R);
      const key = `${Math.round(s.incl)}|${Math.round((s.sma - RE_EQ) / 18)}`;
      let arr = shells.get(key);
      if (!arr) shells.set(key, (arr = []));
      arr.push({ s, raan, u });
    }
    let count = 0;
    for (const sh of shells.values()) {
      if (sh.length < 6) continue;
      sh.sort((a, b) => a.raan - b.raan);
      const planes: { raan: number; sats: { s: Sat; u: number }[] }[] = [];
      let cur: typeof sh = [];
      const flush = () => {
        if (!cur.length) return;
        const raan = cur.reduce((t, c) => t + c.raan, 0) / cur.length;
        planes.push({ raan, sats: cur.map((c) => ({ s: c.s, u: c.u })).sort((a, b) => a.u - b.u) });
        cur = [];
      };
      for (let i = 0; i < sh.length; i++) {
        if (cur.length && sh[i].raan - cur[cur.length - 1].raan > cfg.planeGap) flush();
        cur.push(sh[i]);
      }
      flush();
      // in-plane links
      for (const pl of planes) {
        const m = pl.sats.length;
        if (m < 2) continue;
        for (let i = 0; i < m; i++) {
          const a = pl.sats[i];
          const b = pl.sats[(i + 1) % m];
          if (a === b) continue;
          if (m === 2 && i === 1) continue;
          const gap = wrap360(b.u - a.u);
          if (gap > 0 && gap <= cfg.inPlane) {
            pairs.push(a.s.idx, b.s.idx);
            count++;
          }
        }
      }
      // cross-plane links to the nearest phase in the neighbouring plane
      const P = planes.length;
      if (P > 1) {
        for (let k = 0; k < P; k++) {
          const A = planes[k];
          const B = planes[(k + 1) % P];
          if (A === B) continue;
          const draan = wrap360(B.raan - A.raan);
          if (draan > cfg.crossRaan || draan < 0.05) continue;
          for (const a of A.sats) {
            let best: { s: Sat; u: number } | null = null;
            let bd = 1e9;
            for (const b of B.sats) {
              const d = angDiff(a.u, b.u);
              if (d < bd) {
                bd = d;
                best = b;
              }
            }
            if (best && bd <= cfg.crossPhase) {
              pairs.push(a.s.idx, best.s.idx);
              count++;
            }
          }
        }
      }
    }
    perFamily[fam] = count;
  }
  const maxLinks = 60000;
  const n = Math.min(pairs.length / 2, maxLinks);
  const seeds = new Float32Array(n);
  for (let i = 0; i < n; i++) seeds[i] = (Math.sin(i * 12.9898) * 43758.5453) % 1;
  for (let i = 0; i < n; i++) if (seeds[i] < 0) seeds[i] += 1;
  return { pairs: Uint32Array.from(pairs.slice(0, n * 2)), seeds, perFamily };
}
