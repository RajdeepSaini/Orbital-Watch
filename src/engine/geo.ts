import { Vector3 } from "three";
import { gstime } from "satellite.js";
import { jdOf } from "../orbit/prop";

export const DEG = Math.PI / 180;
export const EARTH_R_KM = 6371;

/** Greenwich Mean Sidereal Time (radians) for a UTC timestamp. */
export function gmstAt(ms: number): number {
  return gstime(jdOf(ms));
}

/**
 * Ground-fixed (ECF) position in the *Earth mesh local frame*.
 *
 * Geographic convention of the globe mesh (three.js SphereGeometry with an equirectangular texture
 * whose left edge is 180°W):
 *   Greenwich meridian (lon 0, lat 0) → +X     90°E → −Z     North pole → +Y
 * The Earth group is then rotated about +Y by GMST, so that
 *   world = Ry(GMST) · local     ≡     scene(ECI) = (x, z, −y) of TEME
 * which makes ECI→ECF→texture alignment exact (verified in scripts/verify-geodesy.mjs).
 */
export function localFromLatLon(latDeg: number, lonDeg: number, r = 1, out = new Vector3()): Vector3 {
  const la = latDeg * DEG;
  const lo = lonDeg * DEG;
  const c = Math.cos(la);
  return out.set(r * c * Math.cos(lo), r * Math.sin(la), -r * c * Math.sin(lo));
}

export function latLonFromLocal(v: Vector3): { lat: number; lon: number } {
  const r = v.length() || 1;
  return { lat: Math.asin(v.y / r) / DEG, lon: Math.atan2(-v.z, v.x) / DEG };
}

export function wrapLon(lon: number): number {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

export function greatCircleKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * DEG, p2 = lat2 * DEG;
  const dp = p2 - p1, dl = (lon2 - lon1) * DEG;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Low-precision solar position (Astronomical Almanac): unit vector in the *scene* inertial frame. */
export function sunDirScene(ms: number, out = new Vector3()): Vector3 {
  const d = jdOf(ms) - 2451545.0;
  const L = (280.46 + 0.9856474 * d) * DEG;
  const g = (357.528 + 0.9856003 * d) * DEG;
  const lam = L + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 0.0000004 * d) * DEG;
  const x = Math.cos(lam);
  const y = Math.cos(eps) * Math.sin(lam);
  const z = Math.sin(eps) * Math.sin(lam);
  return out.set(x, z, -y);
}

export function subsolarPoint(ms: number): { lat: number; lon: number } {
  const s = sunDirScene(ms);
  const gm = gmstAt(ms);
  // undo Earth rotation: local = Ry(-gmst) · world
  const c = Math.cos(-gm), sn = Math.sin(-gm);
  const lx = s.x * c + s.z * sn;
  const lz = -s.x * sn + s.z * c;
  return latLonFromLocal(new Vector3(lx, s.y, lz));
}

/** TEME km → scene units */
export function temeToScene(x: number, y: number, z: number, out = new Vector3()): Vector3 {
  return out.set(x / EARTH_R_KM, z / EARTH_R_KM, -y / EARTH_R_KM);
}
