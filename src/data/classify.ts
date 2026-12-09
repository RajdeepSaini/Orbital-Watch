import type { Kind, Purpose, Regime, Sat, Sector, Status } from "./types";
import { estimateReentry } from "./reentry";
import { FAMILY_OPERATOR, OWNERS } from "./flagship";

const MU = 398600.4418;
export const RE_EQ = 6378.137;

function alpha5(s: string): number {
  if (/^\d+$/.test(s.trim())) return parseInt(s, 10);
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // I and O skipped
  const i = letters.indexOf(s.trim()[0]);
  return (10 + i) * 10000 + parseInt(s.trim().slice(1), 10);
}

const FAMILY_RULES: [RegExp, string][] = [
  [/^STARLINK/, "STARLINK"],
  [/^ONEWEB/, "ONEWEB"],
  [/^IRIDIUM/, "IRIDIUM"],
  [/^GLOBALSTAR/, "GLOBALSTAR"],
  [/^ORBCOMM/, "ORBCOMM"],
  [/^(GPS|NAVSTAR)/, "GPS"],
  [/^(GALILEO|GSAT0)/, "GALILEO"],
  [/^BEIDOU/, "BEIDOU"],
  [/GLONASS/, "GLONASS"],
  [/^(FLOCK|DOVE|SKYSAT|PELICAN|SUPERDOVE)/, "PLANET"],
  [/^LEMUR/, "SPIRE"],
];

const NAV_RX = /NAVSTAR|^GPS|GALILEO|GSAT0|BEIDOU|GLONASS|IRNSS|NAVIC|QZS|MICHIBIKI|TRANSIT|NNSS|OSCAR|MUSSON|SBAS|WAAS|EGNOS|GAGAN|MSAS/;
const WEATHER_RX = /NOAA|GOES|METEOSAT|METOP|FENGYUN|^FY-|HIMAWARI|DMSP|METEOR|ELEKTRO|GOMS|INSAT|KALPANA|COMS|GK-2A|SUOMI|JPSS|MTG|ARKTIKA|WEATHER|TIROS|ITOS|GEOS-|SCATSAT|OCEANSAT/;
const SCIENCE_RX = /^ISS|ZARYA|ZVEZDA|POISK|NAUKA|TIANHE|^CSS|WENTIAN|MENGTIAN|SHENZHOU|TIANZHOU|PROGRESS|SOYUZ|DRAGON|CYGNUS|HST|HUBBLE|NUSTAR|SWIFT|FERMI|CHANDRA|XMM|TESS|NEOWISE|SPITZER|IXPE|GAIA|LRO|ICESAT|GRACE|CALIPSO|CLOUDSAT|SWOT|GOCE|CRYOSAT|SMOS|SWARM|JASON|SENTINEL-6|ASTRO|LAGEOS|STARSHINE|CALSPHERE|LARETS|AJISAI|ETALON|BLITS|CUBESAT|TECHSAT|CHEOPS|INTEGRAL|AGILE|HXMT|INSIGHT|MICROSCOPE|SPHEREx|PUNCH|IMAP|MMS|THEMIS|VAN ALLEN|RBSP|AIM|TIMED|SDO|HINODE|IRIS|SOHO/;
const EO_RX = /LANDSAT|SENTINEL|PLEIADES|WORLDVIEW|GEOEYE|SKYSAT|FLOCK|DOVE|PELICAN|RAPIDEYE|SPOT|TERRA|AQUA|AURA|RADARSAT|COSMO-SKYMED|CSG|TERRASAR|TANDEM|ICEYE|CAPELLA|UMBRA|YAOGAN|JILIN|GAOFEN|ZIYUAN|CBERS|KOMPSAT|ALOS|SAOCOM|PRISMA|ENMAP|BLACKSKY|SATELLOGIC|NEWSAT|LEMUR|HAWKEYE|SUPERVIEW|BEIJING|DEIMOS|KAZEOSAT|RESOURCESAT|CARTOSAT|RISAT|EOS-|HJ-|PAZ|NAOS|SEOSAT|TRIPLESAT|OPTSAT|PLANETSCOPE|SPIRE|ARGOS|ORBVIEW|IKONOS|QUICKBIRD|EROS|ASNARO|DUBAISAT|KHALIFASAT|GOKTURK|RASAT/;
const COMMS_RX = /STARLINK|ONEWEB|IRIDIUM|GLOBALSTAR|ORBCOMM|INTELSAT|SES-|ASTRA|EUTELSAT|INMARSAT|VIASAT|TELESAT|ANIK|THURAYA|TDRS|YAMAL|EXPRESS|ARABSAT|NILESAT|HISPASAT|AMAZONAS|ECHOSTAR|DIRECTV|SIRIUS|^XM|AMC-|GALAXY|TELSTAR|APSTAR|ASIASAT|CHINASAT|SINOSAT|KOREASAT|JCSAT|SUPERBIRD|BSAT|MEASAT|TURKSAT|PAKSAT|THAICOM|OPTUS|NBN|LUXOSAT|SATMEX|BRASILSAT|STARONE|MOLNIYA|RADUGA|GORIZONT|LUCH|KUIPER|O3B|MPOWER|WORLDSTAR|AMOS|AZERSPACE|BADR|HELLAS|KA-SAT|HYLAS|ARSAT|BULGARIASAT|EKSPRESS|INTELSAT|NSS|PAS-|SPACEWAY|WILDBLUE|JUPITER|TIANTONG|ZHONGXING|FENGHUOHUO|LYNK|SWARM|HEAD|FOSSA|KINEIS|ASTROCAST|HIBER|LACUNA|CONNECTA|UNISAT|GOMX|SATNOGS|DELFI|AMSAT|FUNCUBE|LILACSAT|DIWATA|NUSAT/;
const MIL_RX = /USA \d|NROL|COSMOS|YAOGAN|TJS|SHIJIAN|LACROSSE|SBIRS|WGS|MUOS|DSP|AEHF|MILSTAR|FLTSATCOM|UFO|SYRACUSE|SICRAL|HELIOS|CSO|TOPAZ|OFEQ|UNKNOWN|OBJECT|SKYNET|TIANHUI|SJ-|ZHANGHENG|NAVSSA|SAPPHIRE|STSS|X-37|OTV|TACSAT|ORS-|XSS|GSSAP|NEXTSAT|TRAINING|SAR-LUPE|RADARSAT|KH-|KEYHOLE/;

export function familyOf(name: string, group: string): string {
  for (const [rx, f] of FAMILY_RULES) if (rx.test(name)) return f;
  if (group === "stations") return "STATIONS";
  const m = name.match(/^([A-Z][A-Z\-]+?)(?:[ \-]?\d|\s|\(|\[|$)/);
  return m ? m[1] : name.split(" ")[0] || "OTHER";
}

export function purposeOf(name: string, group: string, family: string): Purpose {
  if (group === "gps-ops" || group === "galileo" || group === "beidou" || group === "glo-ops" || group === "sbas" || group === "nnss" || group === "musson") return "nav";
  if (group === "weather") return "weather";
  if (group === "stations" || group === "science" || group === "engineering" || group === "geodetic") return "science";
  if (group === "resource" || group === "planet" || group === "spire" || group === "dmc" || group === "argos") return "eo";
  if (["starlink", "oneweb", "iridium-NEXT", "globalstar", "orbcomm", "intelsat", "ses", "tdrss", "other-comm", "x-comm", "amateur", "education", "cubesat"].includes(group)) return group === "amateur" || group === "education" || group === "cubesat" ? (COMMS_RX.test(name) ? "comms" : "science") : "comms";
  if (group === "military" || group === "radar" || group === "analyst") return "military";
  if (NAV_RX.test(name)) return "nav";
  if (WEATHER_RX.test(name)) return "weather";
  if (SCIENCE_RX.test(name)) return "science";
  if (EO_RX.test(name)) return "eo";
  if (COMMS_RX.test(name) || ["STARLINK", "ONEWEB", "IRIDIUM", "GLOBALSTAR", "ORBCOMM"].includes(family)) return "comms";
  if (MIL_RX.test(name)) return "military";
  if (group === "geo") return "comms";
  // Nothing matched: say so instead of defaulting to "military".
  return "unknown";
}

export function regimeOf(perigee: number, apogee: number, ecc: number, sma: number): Regime {
  if (apogee <= 2000) return "LEO";
  if (ecc > 0.25) return "HEO";
  const a = sma - RE_EQ;
  if (a > 33000 && a < 38500 && perigee > 31000) return "GEO";
  if (apogee > 38500) return "HEO";
  return "MEO";
}

function sectorOf(purpose: Purpose, family: string, owner: string, name: string): Sector {
  if (purpose === "military") return "Military";
  if (["STARLINK", "ONEWEB", "IRIDIUM", "GLOBALSTAR", "ORBCOMM", "PLANET", "SPIRE"].includes(family)) return "Commercial";
  if (purpose === "comms") return /^(CIS|PRC|US)$/.test(owner) && /MILSAT|WGS|SKYNET/.test(name) ? "Military" : "Commercial";
  if (purpose === "nav") return /^(GPS|NAVSTAR|GLONASS|BEIDOU)/.test(name) || family === "GPS" ? "Government" : "Civil";
  if (purpose === "weather" || purpose === "science") return "Civil";
  return /^(US|CIS|PRC)$/.test(owner) ? "Government" : "Commercial";
}

/** CelesTrak SATCAT operational-status codes that mean "working" (+ operational, P partial, B backup, S spare, X extended). */
const OPS_OK = "+PBSX";
/** Codes that mean the payload is reported non-operational. */
const OPS_DEAD = "-D";

/**
 * Reported status from the SATCAT code.
 *  - "+PBSX" → operational, "-"/"D" → dead.
 *  - blank or missing → unknown, EXCEPT objects that came from CelesTrak's live "active" list:
 *    that list is itself derived from operational status codes, so membership is a reported status.
 */
export function statusFromOps(opsCode: string, inLiveActive: boolean): Status {
  if (opsCode && OPS_OK.includes(opsCode)) return "operational";
  if (opsCode && OPS_DEAD.includes(opsCode)) return "dead";
  return inLiveActive ? "operational" : "unknown";
}

export interface SatcatRow extends Array<string | number | null> {}

export function parseTleEntry(
  idx: number,
  name: string,
  l1: string,
  l2: string,
  group: string,
  satcat: SatcatRow | undefined,
  satnogs: string[] | undefined,
  nowMs: number,
  /** True when this NORAD id appears in CelesTrak's live GROUP=active download (see statusFromOps). */
  inLiveActive = false,
): Sat | null {
  if (l1.length < 60 || l2.length < 60) return null;
  const id = alpha5(l1.slice(2, 7));
  if (!Number.isFinite(id)) return null;
  const yy = parseInt(l1.slice(9, 11), 10);
  const intlRaw = l1.slice(9, 17).trim();
  const intl = intlRaw ? `${yy >= 57 ? 1900 + yy : 2000 + yy}-${intlRaw.slice(2)}` : "";
  const epYY = parseInt(l1.slice(18, 20), 10);
  const epDay = parseFloat(l1.slice(20, 32));
  const epochMs = Date.UTC(epYY >= 57 ? 1900 + epYY : 2000 + epYY, 0, 1) + (epDay - 1) * 86400000;
  const ndot = parseFloat(l1.slice(33, 43)) || 0;
  const bstarM = l1.slice(53, 61).trim();
  const bstar = bstarM ? parseFloat(`${bstarM.slice(0, bstarM.length - 2)}e${bstarM.slice(-2)}`.replace(/^([+-]?)(\d)/, "$1.$2")) || 0 : 0;
  const incl = parseFloat(l2.slice(8, 16));
  const raan = parseFloat(l2.slice(17, 25));
  const ecc = parseFloat(`0.${l2.slice(26, 33).trim()}`);
  const argp = parseFloat(l2.slice(34, 42));
  const ma = parseFloat(l2.slice(43, 51));
  const n = parseFloat(l2.slice(52, 63));
  if (!(n > 0.2) || !Number.isFinite(incl) || !Number.isFinite(ecc)) return null;
  const nRad = (n * 2 * Math.PI) / 86400;
  const sma = Math.cbrt(MU / (nRad * nRad));
  const perigee = sma * (1 - ecc) - RE_EQ;
  const apogee = sma * (1 + ecc) - RE_EQ;
  const periodMin = 1440 / n;

  const cleanName = name.replace(/\s+/g, " ").trim() || `OBJECT ${id}`;
  const upper = cleanName.toUpperCase();
  const family = familyOf(upper, group);

  let kind: Kind = "PAY";
  const satType = satcat ? String(satcat[0] || "") : "";
  if (satType === "DEB" || /\bDEB\b|DEBRIS/.test(upper)) kind = "DEB";
  else if (satType === "RB" || /\bR\/B\b|ROCKET BODY|\bAKM\b|\bPKM\b/.test(upper)) kind = "RB";
  else if (satType === "UNK" || /^UNKNOWN|^OBJECT [A-Z]/.test(upper) || group === "analyst") kind = "UNK";

  const opsCode = satcat ? String(satcat[1] || "") : "";
  const ownerCode = satcat ? String(satcat[2] || "") : "";
  const sn = satnogs;

  const base = {
    n, ndot, sma, perigee, apogee, ecc, kind, name: upper, opsCode, group,
  };
  const reentry = estimateReentry(base, nowMs);

  let status: Status;
  if (group === "decaying" && (!reentry || reentry.lifetimeDays > 120)) {
    status = "decaying";
  } else if (group === "decaying") {
    status = "decaying";
  } else if (reentry && ((reentry.lifetimeDays <= 21 && perigee < 330) || (kind !== "PAY" && perigee < 190))) {
    status = "decaying";
  } else if (kind !== "PAY") {
    status = "debris";
  } else {
    // Payloads: reported code only. A blank code is "unknown" for every group (geo / nnss / musson /
    // visual included) — the old rule guessed "dead" there and "operational" everywhere else.
    status = statusFromOps(opsCode, inLiveActive);
  }
  // Starlink-style controlled lowering is flagged as controlled
  const r2 = status === "decaying" || (reentry && reentry.lifetimeDays < 120) ? reentry : undefined;

  const purpose = purposeOf(upper, group, family);
  const regime = regimeOf(perigee, apogee, ecc, sma);
  const operator = sn?.[1] || FAMILY_OPERATOR[family] || "";
  const countries = sn?.[2] || (ownerCode ? OWNERS[ownerCode] || ownerCode : "");

  return {
    idx, id, name: cleanName, intl, l1, l2, group, family, kind, status, regime, purpose,
    sector: sectorOf(purpose, family, ownerCode, upper),
    incl, ecc, raan, argp, ma, n, ndot, bstar, epochMs, periodMin, sma, perigee, apogee,
    opsCode, satcatType: satType, ownerCode,
    launchDate: satcat ? String(satcat[3] || "") : "",
    launchSite: satcat ? String(satcat[4] || "") : "",
    rcs: satcat && typeof satcat[5] === "number" ? (satcat[5] as number) : null,
    decayDate: satcat ? String(satcat[6] || "") : "",
    operator,
    countries,
    website: sn?.[3] || "",
    hasSatnogs: !!sn,
    reentry: r2,
    searchKey: `${upper} ${id} ${intl} ${family}`.toLowerCase(),
  };
}

export const PURPOSE_LABEL: Record<Purpose, string> = {
  comms: "Communications",
  eo: "Earth Observation",
  nav: "Navigation",
  science: "Science / Station",
  weather: "Weather",
  military: "Military",
  unknown: "Purpose unknown",
};

export const STATUS_LABEL: Record<Status, string> = {
  operational: "Working",
  unknown: "Unknown",
  dead: "Retired",
  decaying: "Falling",
  debris: "Debris",
};

export const STATUS_TECH: Record<Status, string> = {
  operational: "Operational",
  unknown: "Status not reported",
  dead: "Non-operational",
  decaying: "Decaying",
  debris: "Debris / rocket body",
};

export const STATUS_COLOR: Record<Status, string> = {
  operational: "#3EF0FF",
  unknown: "#A99BD6",
  dead: "#8EA2B8",
  decaying: "#FF6A3C",
  debris: "#9AABBC",
};
