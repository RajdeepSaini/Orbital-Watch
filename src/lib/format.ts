const p2 = (n: number) => String(Math.floor(n)).padStart(2, "0");

export function fmtUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
}
export function fmtUtcShort(ms: number): string {
  const d = new Date(ms);
  return `${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}Z`;
}
// fixed-width (non-breaking-space padded) so ticking coordinates never shift horizontally
export function fmtLat(v: number): string {
  return `${Math.abs(v).toFixed(3).padStart(6, "\u00A0")}° ${v >= 0 ? "N" : "S"}`;
}
export function fmtLon(v: number): string {
  return `${Math.abs(v).toFixed(3).padStart(7, "\u00A0")}° ${v >= 0 ? "E" : "W"}`;
}
export function fmtOffset(deltaMs: number): string {
  const s = Math.abs(Math.round(deltaMs / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${deltaMs < 0 ? "−" : "+"}${d ? d + "d " : ""}${p2(h)}:${p2(m)}:${p2(sec)}`;
}
export function fmtCountdown(ms: number): string {
  if (ms <= 0) return "T+ launched / in progress";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `T− ${d}d ${p2(h)}h ${p2(m)}m ${p2(sec)}s`;
}
export function fmtEta(etaMs: number, nowMs: number): string {
  const d = etaMs - nowMs;
  if (d < 0) return "imminent";
  const h = d / 3600e3;
  if (h < 48) return `in ${h < 10 ? h.toFixed(1) : Math.round(h)} h`;
  const days = h / 24;
  return days < 120 ? `in ${days.toFixed(days < 10 ? 1 : 0)} d` : `in ~${(days / 30).toFixed(0)} mo`;
}
export function missionAge(launchDate: string, nowMs: number): string {
  if (!launchDate) return "—";
  const t = Date.parse(launchDate);
  if (!Number.isFinite(t)) return "—";
  const days = (nowMs - t) / 86400000;
  if (days < 0) return "—";
  const y = Math.floor(days / 365.25);
  const mo = Math.floor((days - y * 365.25) / 30.44);
  return y > 0 ? `${y} y ${mo} mo` : `${Math.floor(days)} d`;
}
export function rcsClass(rcs: number | null): string {
  if (rcs == null) return "Unpublished / Classified";
  const c = rcs < 0.1 ? "SMALL (< 0.1 m²)" : rcs <= 1 ? "MEDIUM (0.1–1 m²)" : "LARGE (> 1 m²)";
  return `${c} · RCS ${rcs < 10 ? rcs.toFixed(2) : rcs.toFixed(0)} m²`;
}
export const nf = (n: number, d = 0) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
