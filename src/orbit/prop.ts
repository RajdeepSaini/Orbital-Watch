import { sgp4, twoline2satrec, type SatRec } from "satellite.js";

export const RE = 6371.0; // km — scene unit (1 unit = 1 Earth radius)

export interface PV {
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
}

export function jdOf(ms: number): number {
  return ms / 86400000 + 2440587.5;
}

/** Propagate one satrec to a UTC timestamp (ms). Returns TEME position (km) and velocity (km/s). */
export function propAt(rec: SatRec, ms: number): PV | null {
  const tsince = (jdOf(ms) - rec.jdsatepoch) * 1440;
  const pv = sgp4(rec, tsince) as PV | null;
  if (!pv || !pv.position || typeof pv.position === "boolean" || !pv.velocity) return null;
  const p = pv.position;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return null;
  return pv;
}

/**
 * Batch SGP4. Writes scene-frame vectors (inertial; scene = (x, z, -y) of TEME, units of Earth radii and R/s).
 * Shared by the Web Worker and by the main-thread fallback.
 */
export class Propagator {
  recs: (SatRec | null)[] = [];
  get count(): number {
    return this.recs.length;
  }
  init(lines: string[]): void {
    this.recs = [];
    for (let i = 0; i + 1 < lines.length; i += 2) {
      try {
        this.recs.push(twoline2satrec(lines[i], lines[i + 1]));
      } catch {
        this.recs.push(null);
      }
    }
  }
  compute(tMs: number, pos: Float32Array, vel: Float32Array): void {
    const jd = jdOf(tMs);
    const recs = this.recs;
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i];
      const o = i * 3;
      if (!r) {
        pos[o] = pos[o + 1] = pos[o + 2] = 0;
        vel[o] = vel[o + 1] = vel[o + 2] = 0;
        continue;
      }
      const tsince = (jd - r.jdsatepoch) * 1440;
      let pv: PV | null = null;
      try {
        pv = sgp4(r, tsince) as PV | null;
      } catch {
        pv = null;
      }
      if (!pv || !pv.position || typeof pv.position === "boolean" || !pv.velocity) {
        pos[o] = pos[o + 1] = pos[o + 2] = 0;
        vel[o] = vel[o + 1] = vel[o + 2] = 0;
        continue;
      }
      const p = pv.position;
      const v = pv.velocity;
      const rr = Math.sqrt(p.x * p.x + p.y * p.y + p.z * p.z);
      if (!(rr > 6410) || !(rr < 1e6)) {
        pos[o] = pos[o + 1] = pos[o + 2] = 0;
        vel[o] = vel[o + 1] = vel[o + 2] = 0;
        continue;
      }
      pos[o] = p.x / RE;
      pos[o + 1] = p.z / RE;
      pos[o + 2] = -p.y / RE;
      vel[o] = v.x / RE;
      vel[o + 1] = v.z / RE;
      vel[o + 2] = -v.y / RE;
    }
  }
}
