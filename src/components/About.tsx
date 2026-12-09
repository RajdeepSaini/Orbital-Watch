import { motion, useReducedMotion } from "framer-motion";
import { STATUS_COLOR } from "../data/classify";
import type { Status } from "../data/types";
import { PLAIN_STATUS, STATUS_TIP, UNKNOWN_STATUS_TIP } from "../lib/plain";
import type { DataInfo } from "./Hud";
import type { StatusCounts } from "./Guide";
import { Dot, Icon, ICONS } from "./ui";

/** Data sources credited in the About drawer. Keep in sync with what the app actually loads. */
const SOURCES: { name: string; url: string; role: string }[] = [
  { name: "CelesTrak", url: "https://celestrak.org/", role: "Orbital elements (GP/TLE), the SATCAT status codes, launch dates, owners and radar sizes." },
  { name: "SatNOGS DB", url: "https://db.satnogs.org/", role: "Operators, countries and websites for community-tracked satellites and cubesats." },
  { name: "Launch Library 2 (The Space Devs)", url: "https://thespacedevs.com/llapi", role: "Upcoming launches used for the replacement / succession notes." },
  { name: "Wikipedia", url: "https://en.wikipedia.org/", role: "Plain-language summaries for well-known missions (CC BY-SA)." },
  { name: "Space-Track TIP", url: "https://www.space-track.org/", role: "Official re-entry predictions, only when a backend with credentials is available." },
  { name: "NOAA NESDIS STAR", url: "https://www.star.nesdis.noaa.gov/GOES/", role: "Latest GOES-East / GOES-West full-disk images shown in the Inspector (public domain)." },
  { name: "Natural Earth / world-atlas", url: "https://github.com/topojson/world-atlas", role: "Coastlines and country borders." },
];

const STATUS_NOTES: { s: Status; note: string }[] = [
  { s: "operational", note: "SATCAT code +, P, B, S or X, or listed in CelesTrak's live active set." },
  { s: "unknown", note: UNKNOWN_STATUS_TIP + " (blank SATCAT code)" },
  { s: "dead", note: "SATCAT code − or D: reported non-operational." },
  { s: "decaying", note: "Our drag model (or a TIP message) says it comes down soon — an estimate." },
  { s: "debris", note: "Debris, rocket bodies and uncatalogued analyst objects." },
];

export function AboutDrawer({ info, total, counts, onClose }: { info: DataInfo; total: number; counts: StatusCounts; onClose: () => void }) {
  const reduce = useReducedMotion();
  return (
    <motion.aside
      initial={reduce ? false : { x: -420, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={reduce ? { opacity: 0 } : { x: -420, opacity: 0 }}
      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 32, mass: 0.9 }}
      className="glass fixed bottom-24 left-3 top-3 z-40 flex w-[392px] flex-col overflow-hidden rounded-2xl max-md:bottom-20 max-md:right-3 max-md:top-auto max-md:max-h-[70vh] max-md:w-auto"
      role="dialog"
      aria-label="About ORBITA and data sources"
    >
      <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-4">
        <div>
          <div className="text-[12px] font-medium text-cyan-200">About</div>
          <h2 className="mt-0.5 text-[20px] font-semibold tracking-tight text-white">Where the numbers come from</h2>
        </div>
        <button onClick={onClose} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Close">
          <Icon d={ICONS.close} size={16} />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 pb-5 text-[13px] leading-snug text-slate-300">
        <section className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
          <div className="text-[12px] text-slate-400">Loaded right now</div>
          <div className="num mt-0.5 text-[18px] font-medium text-white">{total.toLocaleString()} objects</div>
          <div className="mt-1 text-[12px] text-slate-400">
            {info.label} · as of {info.asOf}
            {info.detail ? ` · ${info.detail}` : ""}
          </div>
          <p className="mt-2 text-[12px] text-slate-400">
            The headline is the real count of objects with usable orbits in the loaded catalogue. It is not a fixed figure, and it changes when live feeds arrive.
          </p>
        </section>

        <section>
          <h3 className="mb-2 text-[12px] font-semibold text-slate-400">What each status means</h3>
          <ul className="space-y-1.5">
            {STATUS_NOTES.map(({ s, note }) => (
              <li key={s} className="flex items-start gap-2">
                <span className="mt-1"><Dot color={STATUS_COLOR[s]} size={8} /></span>
                <span>
                  <span className="font-medium text-slate-100">{PLAIN_STATUS[s]}</span>
                  <span className="num ml-1.5 text-[12px] text-slate-500">{counts[s].toLocaleString()}</span>
                  <span className="block text-[12px] text-slate-400">{note}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12px] text-slate-500">{STATUS_TIP}</p>
        </section>

        <section>
          <h3 className="mb-2 text-[12px] font-semibold text-slate-400">Labels you will see</h3>
          <ul className="space-y-1 text-[12px] text-slate-400">
            <li><span className="text-slate-200">Reported status</span> — copied from the public catalogue, never measured by us.</li>
            <li><span className="text-slate-200">estimate</span> — computed here (decay times, descent plans, fuel fractions).</li>
            <li><span className="text-slate-200">estimated · inferred</span> — guessed from a name or group, not an official record (jobs, replacements).</li>
            <li><span className="text-slate-200">confirmed</span> — backed by an official message or a curated programme document.</li>
            <li><span className="text-slate-200">Unpublished</span> — the value is not public; we do not fill it in.</li>
          </ul>
        </section>

        <section>
          <h3 className="mb-2 text-[12px] font-semibold text-slate-400">Data sources</h3>
          <ul className="space-y-2">
            {SOURCES.map((s) => (
              <li key={s.name}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:underline">{s.name}</a>
                <span className="block text-[12px] text-slate-400">{s.role}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12px] text-slate-500">
            Open-data links in the Inspector are a curated list checked by hand. A satellite without a link is not necessarily closed data.
          </p>
        </section>
      </div>
    </motion.aside>
  );
}
