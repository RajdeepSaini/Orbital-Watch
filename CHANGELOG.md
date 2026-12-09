# Changelog

## Honesty pass — statuses, estimates, open data (2026-12-09)

### Stage 1 — "Unknown" status
- New status `unknown` ("Unknown" / "Status not reported", soft lavender `#A99BD6`).
- Reported-status rules are now explicit (`statusFromOps` in `classify.ts`):
  `+ P B S X` → Working, `-`/`D` → Retired, blank or missing → **Unknown**.
  The only exception: objects present in CelesTrak's **live** `GROUP=active` download stay Working, because that
  list is itself derived from operational status codes. The old fallbacks (blank → "dead" in geo/nnss/musson/visual,
  blank → "operational" everywhere else) are gone.
- Engine: unknown reuses shader class 1 (the quiet retired look) with its own colour attribute, point size 2.9,
  neutral hover weight — no shader change, no extra draw call.
- UI: "Unknown" in the Show-only row, the filter chips and a headline counter that only appears when > 0,
  all with the tooltip *"The public catalogue doesn't say whether this satellite still works."*
- On the bundled snapshot this moves 54 objects that were silently labelled "Retired" (Terra, ALOS, the Transit
  birds…) and 1 labelled "Working" into Unknown.

### Stage 2 — Live headline number
- The headline is now the real loaded total (all statuses, debris included), count-up animated — e.g.
  "14,861 objects orbit Earth right now" offline. No hardcoded total remains (the `16000` in `OrbitaEngine.ts`
  is the background star count).
- Counters include Unknown and a small "+ N debris" note so Working + Unknown + Retired + Falling + debris
  always equals the headline.

### Stage 3 — Label estimates
- `purposeOf()` no longer falls back to "military"; unmatched objects are "Purpose unknown" (new purpose
  `unknown`, label/chip/filter wired through). "Military / Unknown" is now just "Military".
- Inspector: for non-flagship satellites the Job row reads "<purpose> · estimated" with the tooltip
  *"Inferred from the satellite's name and group, not an official record."* (Sector gets the same marker.)
  The one-line summary says "Likely a … satellite" for inferred jobs.
- Watchlist and Inspector share one wording for decay times: `estimate` (drag model) vs `confirmed`
  (Space-Track TIP), per object.

### Stage 4 — Open data links
- New `src/data/openData.ts`: 30 curated entries (Landsat → EarthExplorer; Sentinel → Copernicus Data Space;
  Terra/Aqua/JPSS → LAADS DAAC, NOAA CLASS, Worldview; GOES → NOAA Open Data on AWS, STAR viewer, CLASS;
  Himawari → JMA; ISS → Astronaut Photography; ICESat-2 → NSIDC; Jason-3/SWOT/Sentinel-6 → PO.DAAC; Swarm → ESA;
  CBERS → INPE; INSAT/Oceansat/SCATSAT/SARAL → MOSDAC; Cartosat/Resourcesat → Bhoonidhi; AstroSat → ISSDC;
  Hubble/TESS → MAST; Fermi, Swift, Chandra, NuSTAR, XMM-Newton, IXPE, SDO, LAGEOS → their archives), plus a
  per-NORAD SatNOGS DB link for amateur / cubesat / education objects and anything in the SatNOGS extract.
- Every URL was opened and checked on 2026-12-09; NORAD ids were looked up in the catalogue by name
  (TESS, Fermi and Swift are not in the bundled snapshot and match by exact name only). Nothing was invented.
  Gaia and Kepler were left out: neither is in Earth orbit, so they can never appear in this catalogue.
- Inspector: collapsible "Open data" section with portal, one-line description, Open / Free account needed tag
  and `rel="noopener noreferrer"` links; payloads with none show "No public data portal known."; footer
  "Curated list. Missing a link? It isn't necessarily closed data."
- Filter chip "Has open data" (dims everything else through the existing focus mode) and Explore chip
  "Satellites with open data".

### Stage 5 — Live image preview (done, narrowly)
- GOES-19 (East) and GOES-18 (West) show "Latest view from this satellite": NOAA STAR's 678 px GeoColor
  full disk. Verified: public domain, `Access-Control-Allow-Origin: *`, `Last-Modified` header (shown as the
  image time stamp), ≈320 KB. Refreshes at most every 10 minutes; hidden quietly on error.
- Not embedded: Himawari (JMA) and Meteosat (EUMETSAT) imagery carries attribution / licence terms rather than a
  plain hot-link permission — they are linked from Open data instead. GOES-16/17 are in storage and publish nothing.

### Stage 6 — Dead satellite coverage (bounded)
- Finding: CelesTrak offers no public GP set for "all on-orbit payloads"; the full-catalogue GP feed is
  Space-Track only. `satcat.csv` (71k rows, 6.8 MB, no CORS header) cannot be fetched by the browser, and
  per-launch `INTDES` queries would need thousands of requests. So "merge every dead payload" is not feasible in a
  static single-file build within the rate-limit and 60 fps budgets.
- What was done instead: `SPECIAL=GPZ-PLUS` (≈1,700 GEO-region objects, 288 KB, the one public set that carries
  non-operational payloads) is added to the live fetch, and the bundled snapshot's SATCAT table was enriched with
  1,294 rows from CelesTrak's current SATCAT (GPZ-PLUS objects plus snapshot objects that had no row; +18 KB).
  Offline the object count is unchanged (14,861; Retired 2 → 12, Unknown 55 → 45). With live data the catalogue
  grows to ≈16,000 and Retired becomes ≈300 reported objects. Analyst objects remain "debris" (not in SATCAT).

### Honesty rules / About
- New About drawer ("i" next to the brand) explains every label (Reported status, estimate, inferred, confirmed,
  Unpublished) and credits CelesTrak, SatNOGS, Launch Library 2, Wikipedia, Space-Track TIP, NOAA STAR and
  Natural Earth / world-atlas.

### Not touched
Orbit propagation, GMST/globe alignment, shader hierarchy and focus mode, the single-file build.
