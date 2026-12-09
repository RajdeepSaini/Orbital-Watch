/**
 * "Latest view from this satellite" — public, hot-linkable images that the operator refreshes.
 *
 * Inclusion rules (checked 2026-12-09):
 *  - The image is a U.S. Government work (public domain) and the publisher permits direct use.
 *  - The CDN answers with `Access-Control-Allow-Origin: *` and a `Last-Modified` header, so the
 *    Inspector can show when the picture was taken without any proxy.
 *  - A small (≈320 KB) variant exists, so the single-file build never pulls the 10 MB full-disk image.
 *
 * GOES-16 and GOES-17 are in on-orbit storage and no longer publish imagery, so only the current
 * GOES-East (GOES-19) and GOES-West (GOES-18) are listed. Himawari (JMA) and Meteosat (EUMETSAT)
 * imagery carries attribution / licence terms that are not plain hot-link permissions, so they are
 * linked from the Open data section instead of being embedded.
 */
import type { Sat } from "./types";

export interface LiveView {
  ids: number[];
  imageUrl: string;
  pageUrl: string;
  alt: string;
  credit: string;
}

export const LIVE_VIEWS: LiveView[] = [
  {
    ids: [60133], // GOES 19 (GOES-East since April 2025)
    imageUrl: "https://cdn.star.nesdis.noaa.gov/GOES19/ABI/FD/GEOCOLOR/678x678.jpg",
    pageUrl: "https://www.star.nesdis.noaa.gov/GOES/fulldisk.php?sat=G19",
    alt: "Latest GOES-East full-disk GeoColor image of the Americas and Atlantic",
    credit: "GOES-East full disk, GeoColor · NOAA NESDIS STAR (public domain), refreshed about every 10 minutes",
  },
  {
    ids: [51850], // GOES 18 (GOES-West since January 2023)
    imageUrl: "https://cdn.star.nesdis.noaa.gov/GOES18/ABI/FD/GEOCOLOR/678x678.jpg",
    pageUrl: "https://www.star.nesdis.noaa.gov/GOES/fulldisk.php?sat=G18",
    alt: "Latest GOES-West full-disk GeoColor image of the Pacific",
    credit: "GOES-West full disk, GeoColor · NOAA NESDIS STAR (public domain), refreshed about every 10 minutes",
  },
];

export function liveViewFor(sat: Sat): LiveView | null {
  return LIVE_VIEWS.find((v) => v.ids.includes(sat.id)) ?? null;
}
