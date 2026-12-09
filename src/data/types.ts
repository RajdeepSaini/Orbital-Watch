/**
 * "unknown" = the public catalogue carries no operational-status code for this payload.
 * It is deliberately separate from "dead" (code "-"/"D") and "operational" (code "+", "P", "B", "S", "X").
 */
export type Status = "operational" | "unknown" | "dead" | "decaying" | "debris";
export type Regime = "LEO" | "MEO" | "GEO" | "HEO";
/** "unknown" = nothing in the name or CelesTrak group lets us guess the job. Never shown as military. */
export type Purpose = "comms" | "eo" | "nav" | "science" | "weather" | "military" | "unknown";
export type Kind = "PAY" | "RB" | "DEB" | "UNK";
export type Sector = "Civil" | "Commercial" | "Government" | "Military";

export interface ReentryEstimate {
  lifetimeDays: number;
  etaMs: number;
  sigmaMs: number;
  mode: "controlled" | "uncontrolled";
  basis: string;
  source: "model" | "space-track-tip";
}

export interface Sat {
  idx: number;
  id: number;
  name: string;
  intl: string;
  l1: string;
  l2: string;
  group: string;
  family: string;
  kind: Kind;
  status: Status;
  regime: Regime;
  purpose: Purpose;
  sector: Sector;
  incl: number;
  ecc: number;
  raan: number;
  argp: number;
  ma: number;
  n: number;
  ndot: number;
  bstar: number;
  epochMs: number;
  periodMin: number;
  sma: number;
  perigee: number;
  apogee: number;
  opsCode: string;
  satcatType: string;
  ownerCode: string;
  launchDate: string;
  launchSite: string;
  rcs: number | null;
  decayDate: string;
  operator: string;
  countries: string;
  website: string;
  /** True when the bundled SatNOGS DB extract has a record for this object (used for amateur / cubesat data links). */
  hasSatnogs: boolean;
  reentry?: ReentryEstimate;
  searchKey: string;
}

export interface Launch {
  id: string;
  name: string;
  net: string;
  status: string;
  rocket: string;
  provider: string;
  mission: string;
  desc: string;
  type: string;
  orbit: string;
  pad: string;
  loc: string;
}

export interface RawData {
  t: string;
  tle: Record<string, string>;
  satcat: Record<string, (string | number | null)[]>;
  satnogs: Record<string, string[]>;
  launches: Launch[];
  source: "snapshot" | "live" | "backend";
}

export interface Filters {
  status: Record<Status, boolean>;
  regime: Record<Regime, boolean>;
  purpose: Record<Purpose, boolean>;
  preset: string | null; // quick constellation preset key
  family: string | null; // free family filter (from search)
}

export interface Layers {
  terminator: boolean;
  mesh: boolean;
  rings: boolean;
  nemo: boolean;
  borders: boolean;
}
