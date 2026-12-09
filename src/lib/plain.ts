import type { Purpose, Regime, Sat, Status } from "../data/types";
import { flagshipFor } from "../data/flagship";
import { missionAge } from "./format";

export const PLAIN_STATUS: Record<Status, string> = {
  operational: "Working",
  unknown: "Unknown",
  dead: "Retired",
  decaying: "Falling",
  debris: "Debris",
};

export const STATUS_TIP = "Reported status — from the public catalogue, not a live signal from the satellite.";
export const UNKNOWN_STATUS_TIP = "The public catalogue doesn't say whether this satellite still works.";
/** Tooltip for a status, choosing the "unknown" wording when there is no reported code. */
export const statusTip = (s: Status): string => (s === "unknown" ? UNKNOWN_STATUS_TIP : STATUS_TIP);

/** Shared wording for inferred facts — keep the Inspector and Watchlist identical. */
export const ESTIMATE_WORD = "estimate";
export const CONFIRMED_WORD = "confirmed";
export const PURPOSE_ESTIMATE_TIP = "Inferred from the satellite's name and group, not an official record.";

export const PLAIN_REGIME: Record<Regime, string> = {
  LEO: "Close to Earth",
  MEO: "Mid-height",
  GEO: "Very high (hovers over one spot)",
  HEO: "Very high, stretched orbit",
};

export const REGIME_SHORT: Record<Regime, string> = {
  LEO: "Close to Earth",
  MEO: "Mid-height",
  GEO: "Very high",
  HEO: "Stretched",
};

export const PLAIN_PURPOSE: Record<Purpose, string> = {
  comms: "communications",
  eo: "Earth-watching",
  nav: "navigation",
  science: "science",
  weather: "weather",
  military: "government or military",
  unknown: "unknown-purpose",
};

export const PURPOSE_SHORT: Record<Purpose, string> = {
  comms: "Calls & internet",
  eo: "Watching Earth",
  nav: "Navigation",
  science: "Science",
  weather: "Weather",
  military: "Military",
  unknown: "Job unknown",
};

export const MESH_FAMILIES = new Set(["STARLINK", "ONEWEB", "IRIDIUM", "GPS", "GALILEO", "GLONASS", "BEIDOU"]);

function trimWho(s: string): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= 42) return t;
  return t.slice(0, 40).replace(/[·, ]+$/, "") + "…";
}

/** One plain sentence: what it does, who runs it, how old, status. */
export function oneLiner(sat: Sat, operator: string, launchDate: string, nowMs: number): string {
  const fl = flagshipFor(sat.id, sat.name.toUpperCase());
  const age = missionAge(launchDate, nowMs);
  const who = trimWho(operator || fl?.operator || "");
  const status = PLAIN_STATUS[sat.status].toLowerCase();
  const bits = [who ? `run by ${who}` : "", age !== "—" ? `${age} old` : "", status].filter(Boolean);
  if (sat.kind === "DEB" || sat.status === "debris") {
    return `Debris still orbiting Earth${age !== "—" ? `, ${age} old` : ""}.`;
  }
  if (sat.kind === "RB") {
    return `Spent rocket body, no longer working${age !== "—" ? `, ${age} old` : ""}.`;
  }
  // Non-flagship jobs are inferred from the name / CelesTrak group, so the sentence says "likely".
  const what = fl
    ? fl.summary.split(/(?<=\.)\s/)[0].replace(/\.$/, "")
    : sat.purpose === "unknown"
      ? "A satellite whose job isn't on public record"
      : `Likely a ${PLAIN_PURPOSE[sat.purpose]} satellite`;
  return `${what} — ${bits.join(", ")}.`;
}

export function findReplacement(sats: Sat[], headline: string): Sat | null {
  if (/no replacement|not applicable|none listed|replenishment|upcoming|no announced/i.test(headline)) return null;
  const raw = headline.split(/[·,(/]/)[0].trim();
  if (raw.length < 3) return null;
  const keys = [raw.toUpperCase(), raw.toUpperCase().replace(/-/g, " "), raw.toUpperCase().replace(/\s+/g, " ")];
  const hits = sats.filter((s) => {
    const n = s.name.toUpperCase();
    return keys.some((k) => k.length > 2 && (n.includes(k) || (n.length > 3 && k.includes(n))));
  });
  return hits.find((s) => s.kind === "PAY" && s.status === "operational") ?? hits.find((s) => s.kind === "PAY") ?? hits[0] ?? null;
}

export function leftLabel(etaMs: number, nowMs: number): string {
  const d = etaMs - nowMs;
  if (d <= 0) return "any time now";
  const h = d / 3600e3;
  if (h < 36) return `${h < 10 ? h.toFixed(1) : Math.round(h)} hours left`;
  const days = h / 24;
  if (days < 70) return `${Math.round(days)} days left`;
  return `about ${Math.max(1, Math.round(days / 30))} months left`;
}
