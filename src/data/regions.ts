import { feature } from "topojson-client";
import countriesTopo from "world-atlas/countries-110m.json";
import type { Feature, MultiPolygon, Polygon } from "geojson";

/** Offline reverse-geocoder: bundled Natural Earth 110m country polygons + ocean basin heuristics. */
interface Region {
  name: string;
  rings: number[][][][]; // polygons -> rings -> [lon, lat]
  bbox: [number, number, number, number];
}

let regions: Region[] | null = null;

function build(): Region[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const topo = countriesTopo as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fc = feature(topo, topo.objects.countries) as any;
  const out: Region[] = [];
  for (const f of fc.features as Feature<Polygon | MultiPolygon>[]) {
    const g = f.geometry;
    if (!g) continue;
    const polys = (g.type === "Polygon" ? [g.coordinates] : g.coordinates) as number[][][][];
    let minX = 180, minY = 90, maxX = -180, maxY = -90;
    for (const p of polys)
      for (const [x, y] of p[0]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    out.push({ name: String((f.properties as { name?: string })?.name ?? "Unknown"), rings: polys, bbox: [minX, minY, maxX, maxY] });
  }
  return out;
}

function inRing(x: number, y: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function oceanName(lat: number, lon: number): string {
  if (lat > 72) return "Arctic Ocean";
  if (lat < -60) return "Southern Ocean";
  const ns = lat >= 0 ? "North" : "South";
  if (lon >= -70 && lon < 20 && !(lat > 8 && lon < -82)) {
    if (lat > 8 && lat < 30 && lon < -80) return "Gulf of Mexico";
    return `${ns} Atlantic Ocean`;
  }
  if (lon >= 20 && lon < 105 && lat < 26) return "Indian Ocean";
  if (lat > 8 && lat < 30 && lon >= -98 && lon < -80) return "Gulf of Mexico / Caribbean";
  return `${ns} Pacific Ocean`;
}

export function regionAt(latDeg: number, lonDeg: number): { name: string; kind: "land" | "ocean" } {
  if (!regions) regions = build();
  let lon = lonDeg;
  while (lon > 180) lon -= 360;
  while (lon < -180) lon += 360;
  for (const r of regions) {
    const b = r.bbox;
    if (lon < b[0] || lon > b[2] || latDeg < b[1] || latDeg > b[3]) continue;
    for (const poly of r.rings) {
      if (!inRing(lon, latDeg, poly[0])) continue;
      let hole = false;
      for (let k = 1; k < poly.length; k++) if (inRing(lon, latDeg, poly[k])) hole = true;
      if (!hole) return { name: r.name, kind: "land" };
    }
  }
  return { name: oceanName(latDeg, lon), kind: "ocean" };
}
