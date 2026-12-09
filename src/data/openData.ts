/**
 * Curated links from a satellite to the public archive of the data it produces.
 *
 * Rules for this list:
 *  - Every URL was opened and checked against the mission on 2026-12-09 (see `verified`).
 *  - NORAD ids come from the loaded catalogue (looked up by name), never typed from memory.
 *    Missions that are not in the bundled snapshot (TESS, Fermi, Swift) match by exact name only.
 *  - Mission landing pages are preferred over deep links.
 *  - `access: "open"` = browse and download without an account; `"free-account"` = free registration
 *    is needed to download (e.g. NASA Earthdata Login, Copernicus, MOSDAC).
 *  - `license` is only filled in when the portal states it plainly.
 *
 * This is a curated list. A satellite with no entry is not necessarily closed data.
 */
import type { Sat } from "./types";

export type OpenDataAccess = "open" | "free-account";

export interface OpenDataEntry {
  /** Exact-name RegExp (tested against the upper-cased catalogue name) or a list of NORAD ids. */
  match: RegExp | number[];
  /** Mission / family the entry is about. */
  label: string;
  /** Portal name as shown in the UI. */
  portal: string;
  url: string;
  /** One line on what is in the archive. */
  what: string;
  access: OpenDataAccess;
  license?: string;
  /** ISO date the URL was last opened and checked. */
  verified: string;
}

/** A resolved link for one satellite (SatNOGS links are built per NORAD id). */
export interface OpenDataLink {
  label: string;
  portal: string;
  url: string;
  what: string;
  access: OpenDataAccess;
  license?: string;
  verified: string;
}

const V = "2026-12-09";

export const OPEN_DATA: OpenDataEntry[] = [
  // ---------------------------------------------------------------- Land / Earth observation
  {
    match: /^LANDSAT [789]$/, // catalogue: LANDSAT 8 #39084, LANDSAT 9 #49260
    label: "Landsat",
    portal: "USGS EarthExplorer",
    url: "https://earthexplorer.usgs.gov/",
    what: "Every Landsat scene since 1972, searchable by place and date; 30 m multispectral and thermal imagery.",
    access: "open",
    license: "Public domain (U.S. Government) · no restrictions on use",
    verified: V,
  },
  {
    match: /^SENTINEL-(1[A-D]|2[A-D]|3[A-D]|5P|6[AB])$/, // 1A #39634, 2A #40697, 2B #42063, 2C #60989, 3A #41335, 3B #43437, 5P #42969, 6A #46984, 6B #66514
    label: "Copernicus Sentinel",
    portal: "Copernicus Data Space Ecosystem",
    url: "https://dataspace.copernicus.eu/",
    what: "Radar (Sentinel-1), optical (Sentinel-2), ocean & land (Sentinel-3), air quality (Sentinel-5P) and sea level (Sentinel-6) products.",
    access: "free-account",
    license: "Copernicus free, full and open data policy",
    verified: V,
  },
  {
    match: /^SENTINEL-(3[A-D]|6[AB])$|^METOP|^METEOSAT|^MTG/, // METOP-B #38771, METOP-C #43689, METEOSAT-9..12 #28912 #38552 #40732 #54743, MTG-S1 #64723
    label: "EUMETSAT missions",
    portal: "EUMETSAT Data Store",
    url: "https://data.eumetsat.int/",
    what: "Meteosat and Metop weather products plus the marine Sentinel-3 and Sentinel-6 streams operated by EUMETSAT.",
    access: "free-account",
    verified: V,
  },
  {
    match: [25994, 27424], // TERRA, AQUA
    label: "Terra / Aqua (MODIS)",
    portal: "NASA LAADS DAAC",
    url: "https://ladsweb.modaps.eosdis.nasa.gov/",
    what: "MODIS Level-0 to Level-3 products: radiances, clouds, aerosols, fire, land surface and ocean colour.",
    access: "free-account",
    verified: V,
  },
  {
    match: [37849, 43013, 54234], // SUOMI NPP, NOAA 20 (JPSS-1), NOAA 21 (JPSS-2)
    label: "JPSS (VIIRS)",
    portal: "NASA LAADS DAAC",
    url: "https://ladsweb.modaps.eosdis.nasa.gov/",
    what: "VIIRS imagery and science products from Suomi NPP, NOAA-20 and NOAA-21, including the night-time Day/Night Band.",
    access: "free-account",
    verified: V,
  },
  {
    match: [37849, 43013, 54234], // SUOMI NPP, NOAA 20, NOAA 21
    label: "JPSS",
    portal: "NOAA CLASS",
    url: "https://www.class.noaa.gov/",
    what: "NOAA's long-term archive of JPSS sensor data records and environmental products.",
    access: "free-account",
    verified: V,
  },
  {
    match: [25994, 27424, 28376, 37849, 43013, 54234], // TERRA, AQUA, AURA, SUOMI NPP, NOAA 20, NOAA 21
    label: "NASA EOS & JPSS imagery",
    portal: "NASA Worldview",
    url: "https://worldview.earthdata.nasa.gov/",
    what: "Browse near-real-time and archived global imagery layers from these satellites on an interactive map, no login needed.",
    access: "open",
    verified: V,
  },
  {
    match: /^GOES (1[6-9])$/, // GOES 16 #41866, 17 #43226, 18 #51850, 19 #60133
    label: "GOES-R series",
    portal: "NOAA Open Data on AWS",
    url: "https://registry.opendata.aws/noaa-goes/",
    what: "Full ABI, GLM and space-weather product archive for GOES-16 to GOES-19 as open cloud buckets.",
    access: "open",
    license: "Open (NOAA NODD) · attribution requested",
    verified: V,
  },
  {
    match: /^GOES (1[6-9])$/,
    label: "GOES-R series",
    portal: "NOAA STAR GOES Image Viewer",
    url: "https://www.star.nesdis.noaa.gov/GOES/",
    what: "Near-real-time full-disk, CONUS and sector imagery from GOES-East and GOES-West, updated every 10 minutes.",
    access: "open",
    verified: V,
  },
  {
    match: /^GOES (1[6-9])$/,
    label: "GOES-R series",
    portal: "NOAA CLASS",
    url: "https://www.class.noaa.gov/",
    what: "Historical GOES radiances and derived products on order.",
    access: "free-account",
    verified: V,
  },
  {
    match: [40267, 41836], // HIMAWARI-8, HIMAWARI-9
    label: "Himawari",
    portal: "JMA Himawari Real-Time Image",
    url: "https://www.data.jma.go.jp/mscweb/data/himawari/",
    what: "True-colour and infrared imagery over Asia-Pacific from the Japan Meteorological Agency, refreshed every 10 minutes.",
    access: "open",
    verified: V,
  },
  {
    match: [25544], // ISS (ZARYA)
    label: "International Space Station",
    portal: "Gateway to Astronaut Photography of Earth",
    url: "https://eol.jsc.nasa.gov/",
    what: "Millions of photographs of Earth taken by astronauts, searchable by location and mission.",
    access: "open",
    verified: V,
  },
  {
    match: [43613], // ICESAT-2
    label: "ICESat-2",
    portal: "NSIDC DAAC",
    url: "https://nsidc.org/data/icesat-2",
    what: "ATLAS laser-altimeter products: ice sheet and sea ice height, land and vegetation elevation.",
    access: "free-account",
    verified: V,
  },
  {
    match: /^JASON-3$|^SWOT$|^SENTINEL-6[AB]$/, // JASON-3 #41240, SWOT #54754, SENTINEL-6A #46984, 6B #66514
    label: "Ocean altimetry",
    portal: "NASA PO.DAAC",
    url: "https://podaac.jpl.nasa.gov/",
    what: "Sea-surface height and ocean topography records from Jason-3, Sentinel-6 Michael Freilich and SWOT.",
    access: "free-account",
    verified: V,
  },
  {
    match: [39451, 39452, 39453], // SWARM B, SWARM A, SWARM C
    label: "Swarm",
    portal: "ESA Earth Online",
    url: "https://earth.esa.int/eogateway/missions/swarm",
    what: "Magnetic-field, plasma and accelerometer measurements from the three Swarm satellites.",
    access: "open",
    license: "ESA: freely and openly available to everyone",
    verified: V,
  },
  {
    match: [40336], // CBERS 4
    label: "CBERS",
    portal: "INPE image catalogue",
    url: "https://www.dgi.inpe.br/catalogo/explore",
    what: "Brazilian-Chinese CBERS and Amazonia imagery, free to download after a short registration.",
    access: "free-account",
    verified: V,
  },
  // ---------------------------------------------------------------- Indian missions
  {
    match: /^INSAT-3D|^OCEANSAT|^EOS-6 \(OCEANSAT-3\)|^SCATSAT|^SARAL/, // INSAT-3D #39216, 3DR #41752, 3DS #58990, OCEANSAT-2 #35931, EOS-6 #54361, SCATSAT 1 #41790, SARAL #39086
    label: "ISRO weather & ocean missions",
    portal: "ISRO MOSDAC",
    url: "https://www.mosdac.gov.in/",
    what: "Meteorological and oceanographic products from INSAT-3D/3DR/3DS, Oceansat, SCATSAT and SARAL.",
    access: "free-account",
    verified: V,
  },
  {
    match: /^CARTOSAT|^RESOURCESAT|^OCEANSAT|^EOS-6 \(OCEANSAT-3\)/, // CARTOSAT-2A..2F, CARTOSAT-3 #44804, RESOURCESAT-2 #37387, 2A #41877
    label: "IRS Earth-observation missions",
    portal: "ISRO Bhoonidhi (NRSC)",
    url: "https://bhoonidhi.nrsc.gov.in/bhoonidhi/index.html",
    what: "ISRO's open data hub for coarse and medium-resolution IRS imagery (Cartosat, Resourcesat, Oceansat and more).",
    access: "free-account",
    verified: V,
  },
  {
    match: [40930], // ASTROSAT
    label: "AstroSat",
    portal: "ISSDC AstroSat archive",
    url: "https://www.issdc.gov.in/AS1_Data_Download.html",
    what: "UV and X-ray observations from UVIT, SXT, LAXPC and CZTI, public after the proprietary period.",
    access: "open",
    verified: V,
  },
  // ---------------------------------------------------------------- Astrophysics & heliophysics
  {
    match: [20580], // HST
    label: "Hubble Space Telescope",
    portal: "MAST (STScI)",
    url: "https://archive.stsci.edu/missions-and-data/hst",
    what: "All Hubble images and spectra since 1990, plus the Hubble Legacy Archive and source catalogues.",
    access: "open",
    verified: V,
  },
  {
    match: /^TESS$/, // not in the bundled snapshot; matched by name when present in a live catalogue
    label: "TESS",
    portal: "MAST (STScI)",
    url: "https://archive.stsci.edu/missions-and-data/tess",
    what: "Full-frame images, target pixel files and light curves from the exoplanet transit survey.",
    access: "open",
    verified: V,
  },
  {
    match: /^FERMI$|^GLAST$/, // not in the bundled snapshot; matched by name
    label: "Fermi Gamma-ray Space Telescope",
    portal: "Fermi Science Support Center",
    url: "https://fermi.gsfc.nasa.gov/ssc/data/access/",
    what: "LAT all-sky photon data and GBM burst data with no proprietary period.",
    access: "open",
    verified: V,
  },
  {
    match: /^SWIFT$/, // not in the bundled snapshot; matched by name
    label: "Neil Gehrels Swift Observatory",
    portal: "Swift archive (HEASARC)",
    url: "https://swift.gsfc.nasa.gov/archive/",
    what: "Gamma-ray burst, X-ray and UV/optical observations, public about a week after each observation.",
    access: "open",
    verified: V,
  },
  {
    match: [25867], // CXO
    label: "Chandra X-ray Observatory",
    portal: "Chandra Data Archive",
    url: "https://cda.harvard.edu/chaser/",
    what: "Search and download every public Chandra observation.",
    access: "open",
    verified: V,
  },
  {
    match: [38358], // NUSTAR
    label: "NuSTAR",
    portal: "HEASARC NuSTAR archive",
    url: "https://heasarc.gsfc.nasa.gov/docs/nustar/nustar_archive.html",
    what: "Hard X-ray observations, public after the guest-observer exclusive period.",
    access: "open",
    verified: V,
  },
  {
    match: [25989], // XMM-NEWTON
    label: "XMM-Newton",
    portal: "XMM-Newton Science Archive (ESA)",
    url: "https://www.cosmos.esa.int/web/xmm-newton/xsa",
    what: "X-ray pointed and slew observations plus the serendipitous source catalogues.",
    access: "open",
    verified: V,
  },
  {
    match: [49954], // IXPE
    label: "IXPE",
    portal: "HEASARC IXPE archive",
    url: "https://heasarc.gsfc.nasa.gov/docs/ixpe/archive/",
    what: "X-ray polarimetry event lists, public within a week of each observation.",
    access: "open",
    verified: V,
  },
  {
    match: [36395], // SDO
    label: "Solar Dynamics Observatory",
    portal: "SDO data (NASA GSFC)",
    url: "https://sdo.gsfc.nasa.gov/data/",
    what: "Near-real-time and archived images of the Sun in many wavelengths from AIA and HMI.",
    access: "open",
    license: "Public domain (NASA)",
    verified: V,
  },
  {
    match: [8820, 22195], // LAGEOS 1, LAGEOS 2
    label: "LAGEOS",
    portal: "International Laser Ranging Service",
    url: "https://ilrs.gsfc.nasa.gov/",
    what: "Satellite laser-ranging observations and geodetic products derived from these passive reference spheres.",
    access: "open",
    verified: V,
  },
];

/** Groups whose members are almost always open-telemetry objects tracked by the SatNOGS community. */
const SATNOGS_GROUPS = new Set(["amateur", "cubesat", "education"]);

function matches(e: OpenDataEntry, sat: Sat, upper: string): boolean {
  return Array.isArray(e.match) ? e.match.includes(sat.id) : e.match.test(upper);
}

const cache = new WeakMap<Sat, OpenDataLink[]>();

/** All known public-data links for one satellite (empty when none are known). Memoised per Sat object. */
export function openDataFor(sat: Sat): OpenDataLink[] {
  const hit = cache.get(sat);
  if (hit) return hit;
  const upper = sat.name.toUpperCase();
  const out: OpenDataLink[] = [];
  for (const e of OPEN_DATA) {
    if (!matches(e, sat, upper)) continue;
    const { match: _m, ...rest } = e;
    void _m;
    out.push(rest);
  }
  if (sat.kind === "PAY" && (SATNOGS_GROUPS.has(sat.group) || sat.hasSatnogs)) {
    out.push({
      label: sat.name,
      portal: "SatNOGS DB",
      url: `https://db.satnogs.org/satellite/${sat.id}/`,
      what: "Community-run database: transmitters, decoded telemetry and ground-station observations for this object.",
      access: "open",
      verified: V,
    });
  }
  cache.set(sat, out);
  return out;
}

export function hasOpenData(sat: Sat): boolean {
  return openDataFor(sat).length > 0;
}

export const OPEN_DATA_FOOTER = "Curated list. Missing a link? It isn't necessarily closed data.";
export const NO_OPEN_DATA = "No public data portal known.";
