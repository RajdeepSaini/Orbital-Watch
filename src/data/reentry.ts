import type { ReentryEstimate, Sat } from "./types";

const DAY = 86400000;
const CONTROLLED_RX = /PROGRESS|CYGNUS|DRAGON|HTV|ATV|SOYUZ|SHENZHOU|TIANZHOU|DREAM CHASER|STARLINER|STARLINK|ONEWEB|TIANGONG/;

/**
 * Model-based decay estimate (NOT an official TIP prediction).
 *  - Drag-driven altitude loss rate from the TLE mean-motion derivative (da/dt = -2/3 a * ndot/n),
 *    remaining life ≈ H / (da/dt) with an altitude-dependent scale height H.
 *  - If the derivative is missing/negative, falls back to an empirical altitude-vs-lifetime curve.
 */
export function estimateReentry(
  s: Pick<Sat, "n" | "ndot" | "sma" | "perigee" | "apogee" | "ecc" | "kind" | "name" | "opsCode" | "group">,
  nowMs: number,
): ReentryEstimate | undefined {
  if (s.perigee > 700) return undefined;
  const hEff = s.perigee + 0.3 * Math.max(0, s.apogee - s.perigee);
  const ndotActual = 2 * s.ndot; // TLE stores ndot/2
  let lifeDays: number;
  let basis: string;
  if (ndotActual > 1e-7 && s.n > 0) {
    const decayKmPerDay = (2 / 3) * s.sma * (ndotActual / s.n);
    const scaleH = Math.max(15, 0.14 * hEff);
    lifeDays = scaleH / Math.max(decayKmPerDay, 1e-6);
    basis = `Drag fit: ${(decayKmPerDay * 1000).toFixed(0)} m/day altitude loss (from TLE mean-motion derivative)`;
    // never trust a drag fit that is wildly off the altitude envelope
    const envelope = Math.exp((hEff - 200) / 29.4);
    if (lifeDays > envelope * 12) lifeDays = envelope * 4;
    if (lifeDays < envelope / 40) lifeDays = envelope / 8;
  } else {
    lifeDays = Math.exp((hEff - 200) / 29.4);
    basis = `Altitude envelope: mean altitude ≈ ${hEff.toFixed(0)} km (no usable drag trend in TLE)`;
  }
  lifeDays = Math.max(0.05, Math.min(lifeDays, 3650));
  const frac = lifeDays < 2 ? 0.35 : lifeDays < 14 ? 0.25 : 0.4;
  const sigmaMs = Math.max(2 * 3600e3, frac * lifeDays * DAY);
  const mode: "controlled" | "uncontrolled" =
    s.kind === "PAY" && (CONTROLLED_RX.test(s.name) || s.opsCode === "+" || s.opsCode === "P") && s.group !== "decaying-uncontrolled"
      ? "controlled"
      : "uncontrolled";
  return { lifetimeDays: lifeDays, etaMs: nowMs + lifeDays * DAY, sigmaMs, mode, basis, source: "model" };
}

export function formatWindow(r: ReentryEstimate): string {
  const h = r.sigmaMs / 3600e3;
  return h < 48 ? `± ${h.toFixed(h < 10 ? 1 : 0)} h` : `± ${(h / 24).toFixed(1)} d`;
}
