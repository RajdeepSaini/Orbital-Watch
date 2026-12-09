import { useEffect, useMemo, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { Sat } from "../data/types";
import { PURPOSE_LABEL, STATUS_COLOR, STATUS_TECH } from "../data/classify";
import { flagshipFor, LAUNCH_SITES, OWNERS } from "../data/flagship";
import {
  computeSuccession,
  fetchSatcatOne,
  fetchSatnogsOne,
  fetchWikipedia,
  type LaunchData,
  type SatcatLive,
  type SatnogsInfo,
  type WikiSummary,
} from "../data/external";
import { formatWindow } from "../data/reentry";
import { regionAt } from "../data/regions";
import type { OrbitaEngine, Telemetry } from "../engine/OrbitaEngine";
import type { SimClock } from "../engine/clock";
import type { DeorbitPlan, GroundTrack } from "../orbit/plan";
import { NEMO_ZONE_KM } from "../orbit/plan";
import { fmtCountdown, fmtEta, fmtLat, fmtLon, fmtUtc, fmtUtcShort, missionAge, nf, rcsClass } from "../lib/format";
import { CONFIRMED_WORD, ESTIMATE_WORD, findReplacement, leftLabel, oneLiner, PLAIN_REGIME, PURPOSE_ESTIMATE_TIP, statusTip } from "../lib/plain";
import { NO_OPEN_DATA, OPEN_DATA_FOOTER, openDataFor } from "../data/openData";
import { liveViewFor } from "../data/liveView";
import { cx, Icon, ICONS, Label, StatusBadge } from "./ui";

interface Props {
  sat: Sat;
  sats: Sat[];
  engine: OrbitaEngine | null;
  clock: SimClock;
  launches: LaunchData | null;
  follow: boolean;
  onFollow: (b: boolean) => void;
  onClose: () => void;
  onBack?: () => void;
  onFlyTo: (s: Sat) => void;
  plan: DeorbitPlan | null;
  onPlan: () => void;
  track: GroundTrack | null;
}

function useNow(ms: number): number {
  const [n, setN] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setN(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return n;
}

function useTelemetry(engine: OrbitaEngine | null, idx: number): Telemetry | null {
  const [t, setT] = useState<Telemetry | null>(null);
  useEffect(() => {
    if (!engine) return;
    const tick = () => setT(engine.getTelemetry(idx));
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [engine, idx]);
  return t;
}

interface Dossier {
  satcat: SatcatLive | null;
  satnogs: SatnogsInfo | null;
  wiki: WikiSummary | null;
  loading: boolean;
}
function useDossier(sat: Sat): Dossier {
  const [d, setD] = useState<Dossier>({ satcat: null, satnogs: null, wiki: null, loading: true });
  useEffect(() => {
    let live = true;
    setD({ satcat: null, satnogs: null, wiki: null, loading: true });
    const fl = flagshipFor(sat.id, sat.name.toUpperCase());
    Promise.allSettled([sat.launchDate ? Promise.resolve(null) : fetchSatcatOne(sat.id), fetchSatnogsOne(sat.id), fetchWikipedia(sat, fl)]).then(([a, b, c]) => {
      if (!live) return;
      setD({
        satcat: a.status === "fulfilled" ? a.value : null,
        satnogs: b.status === "fulfilled" ? b.value : null,
        wiki: c.status === "fulfilled" ? c.value : null,
        loading: false,
      });
    });
    return () => {
      live = false;
    };
  }, [sat]);
  return d;
}

function Row({ k, v, mono }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 text-[13px]">
      <span className="shrink-0 text-slate-500">{k}</span>
      <span className={cx("min-w-0 text-right text-slate-200", mono && "num")}>{v}</span>
    </div>
  );
}

const Unpub = <span className="text-slate-500">Unpublished</span>;

/** Small "i" marker with a native tooltip, used next to inferred values. */
function InfoTip({ text }: { text: string }) {
  return (
    <span
      title={text}
      aria-label={text}
      className="ml-1 inline-grid h-[14px] w-[14px] cursor-help place-items-center rounded-full border border-white/20 align-middle text-[9px] font-semibold text-slate-400"
    >
      i
    </span>
  );
}

function OpenDataSection({ sat }: { sat: Sat }) {
  const links = openDataFor(sat);
  if (!links.length) {
    // Debris and spent stages produce no data; only payloads get the quiet "none known" line.
    return sat.kind === "PAY" ? <p className="mt-3 px-1 text-[12px] text-slate-500">{NO_OPEN_DATA}</p> : null;
  }
  return (
    <details className="mt-3 rounded-xl border border-emerald-300/20 bg-emerald-400/[0.04] px-3.5 py-2" open>
      <summary className="cursor-pointer py-1.5 text-[14px] font-medium text-slate-200">
        Open data
        <span className="num ml-2 rounded-full border border-emerald-300/30 px-1.5 py-px text-[11px] text-emerald-200">{links.length}</span>
      </summary>
      <ul className="mt-1 divide-y divide-white/[0.06] pb-1">
        {links.map((l) => (
          <li key={l.portal + l.url} className="py-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-slate-100">{l.portal}</div>
                <div className="text-[12px] leading-snug text-slate-400">{l.what}</div>
                {l.license && <div className="mt-0.5 text-[11px] text-slate-500">{l.license}</div>}
              </div>
              <span
                className={cx(
                  "shrink-0 rounded-full border px-2 py-0.5 text-[11px]",
                  l.access === "open" ? "border-emerald-300/40 text-emerald-200" : "border-amber-300/40 text-amber-200",
                )}
                title={l.access === "open" ? "Browse and download without an account." : "Free registration is needed to download."}
              >
                {l.access === "open" ? "Open" : "Free account needed"}
              </span>
            </div>
            <a
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-[12px] text-cyan-300 hover:underline"
            >
              <Icon d={ICONS.link} size={12} />
              {l.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").slice(0, 44)}
            </a>
          </li>
        ))}
      </ul>
      <p className="border-t border-white/[0.06] pt-2 pb-1 text-[11px] leading-snug text-slate-500">{OPEN_DATA_FOOTER}</p>
    </details>
  );
}

/**
 * "Latest view from this satellite": a public, hot-linkable image refreshed by the operator.
 * Only satellites listed in data/liveView.ts (verified licence + CORS) get this block; failures hide it quietly.
 */
function LiveView({ sat }: { sat: Sat }) {
  const view = liveViewFor(sat);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [taken, setTaken] = useState<string | null>(null);
  const [bust, setBust] = useState(() => Math.floor(Date.now() / 600000)); // refresh at most every 10 min
  useEffect(() => {
    const id = setInterval(() => setBust(Math.floor(Date.now() / 600000)), 60000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!view) return;
    let live = true;
    setTaken(null);
    // The CDN sends Access-Control-Allow-Origin: * so a HEAD request can read the image time stamp.
    fetch(`${view.imageUrl}?t=${bust}`, { method: "HEAD" })
      .then((r) => {
        const lm = r.headers.get("last-modified");
        if (live && lm) setTaken(lm);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [view, bust]);
  if (!view || state === "error") return null;
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-white/10">
      <div className="flex items-baseline justify-between px-3.5 pt-2.5">
        <div className="text-[12px] text-slate-400">Latest view from this satellite</div>
        <span className="rounded-full border border-emerald-300/40 px-2 py-0.5 text-[11px] text-emerald-200">live image</span>
      </div>
      <a href={view.pageUrl} target="_blank" rel="noopener noreferrer" className="block px-3.5 pt-2" title="Open the full-size image at the source">
        <img
          src={`${view.imageUrl}?t=${bust}`}
          alt={view.alt}
          width={678}
          height={678}
          loading="lazy"
          onLoad={() => setState("ok")}
          onError={() => setState("error")}
          className={cx("aspect-square w-full rounded-lg bg-black/40 object-cover transition-opacity duration-500", state === "ok" ? "opacity-100" : "opacity-0")}
        />
      </a>
      <div className="px-3.5 pb-2.5 pt-1.5 text-[11px] leading-snug text-slate-500">
        {view.credit}
        {taken ? ` · image time stamp ${new Date(taken).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}. Fetched from the operator when you open this panel; not stored here.
      </div>
    </div>
  );
}

function AltitudeScale({ km }: { km: number | null }) {
  const alt = Math.max(km ?? 0, 0);
  const top = Math.max(alt * 1.12, 40);
  const yOf = (h: number) => {
    const t = Math.log(Math.max(h, 0.6)) / Math.log(top);
    return Math.min(96, Math.max(4, (1 - t) * 100));
  };
  const marks = [
    { h: 8.8, label: "Everest", mine: false },
    { h: 11, label: "Airplanes", mine: false },
    { h: Math.max(alt, 0.8), label: alt ? `${nf(alt, alt < 100 ? 1 : 0)} km` : "…", mine: true },
  ].map((m) => ({ ...m, top: yOf(m.h) }));
  marks.sort((a, b) => a.top - b.top);
  for (let i = 1; i < marks.length; i++) if (marks[i].top - marks[i - 1].top < 14) marks[i].top = marks[i - 1].top + 14;
  const fill = Math.min(98, Math.max(4, 100 - yOf(Math.max(alt, 0.8))));
  return (
    <div className="mt-3 flex gap-3">
      <div className="relative h-40 w-2.5 shrink-0 rounded-full bg-white/10">
        <div className="absolute inset-x-0 bottom-0 rounded-full bg-gradient-to-t from-sky-950 via-cyan-600 to-cyan-200" style={{ height: `${fill}%` }} />
      </div>
      <div className="relative h-40 flex-1">
        {marks.map((m) => (
          <div key={m.label + m.h} className="absolute right-0 left-0 -translate-y-1/2" style={{ top: `${m.top}%` }}>
            <span className={m.mine ? "text-[13px] font-medium text-cyan-100" : "text-[12px] text-slate-400"}>{m.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Inspector({ sat, sats, engine, clock, launches, follow, onFollow, onClose, onBack, onFlyTo, plan, onPlan, track }: Props) {
  const reduce = useReducedMotion();
  const tel = useTelemetry(engine, sat.idx);
  const dossier = useDossier(sat);
  const now = useNow(1000);
  const fl = useMemo(() => flagshipFor(sat.id, sat.name.toUpperCase()), [sat]);
  const region = tel?.ok ? regionAt(tel.lat, tel.lon) : null;
  const succession = useMemo(() => computeSuccession(sat, launches?.launches ?? [], now), [sat, launches, now >= 0 ? Math.floor(now / 60000) : 0]);
  const simNow = clock.now();
  const sc = dossier.satcat;
  const launchDate = sat.launchDate || sc?.LAUNCH_DATE || (dossier.satnogs?.launched ? dossier.satnogs.launched.slice(0, 10) : "");
  const siteCode = sat.launchSite || sc?.LAUNCH_SITE || "";
  const ownerCode = sat.ownerCode || sc?.OWNER || "";
  const rcs = sat.rcs ?? (typeof sc?.RCS === "number" ? sc.RCS : null);
  const operator = fl?.operator || dossier.satnogs?.operator?.replace(/^None$/, "") || sat.operator || (OWNERS[ownerCode] ? OWNERS[ownerCode] : "");
  const country = fl?.country || sat.countries || dossier.satnogs?.countries || OWNERS[ownerCode] || "";
  const website = sat.website || dossier.satnogs?.website;
  const sc4 = STATUS_COLOR[sat.status];
  const sentence = oneLiner(sat, operator, launchDate, simNow);
  const falling = !!(sat.reentry && (sat.status === "decaying" || sat.reentry.lifetimeDays < 120));
  // Same words as the Watchlist: "confirmed" only for an official TIP message, otherwise "estimate".
  const honesty = sat.reentry?.source === "space-track-tip" ? CONFIRMED_WORD : ESTIMATE_WORD;
  // Jobs are inferred from the name / group unless the satellite is in the curated flagship table.
  const jobEstimated = !fl;
  const replacedName = succession.badge === "No Announced Replacement" || succession.headline === "Not applicable" || succession.headline === "No replacement found"
    ? null
    : succession.headline;
  const replaced = replacedName ? findReplacement(sats, replacedName) : null;
  const replacedTag = succession.badge === "Direct Replacement" ? "confirmed" : "inferred";
  const alt = tel?.ok ? tel.altKm : null;
  const decayTop = Math.max(sat.perigee, alt ?? sat.perigee, 180);
  const decayPct = Math.min(96, Math.max(8, ((decayTop - Math.max(alt ?? sat.perigee, 80)) / Math.max(20, decayTop - 80)) * 100));

  return (
    <motion.aside
      initial={reduce ? false : { x: 420, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={reduce ? { opacity: 0 } : { x: 420, opacity: 0 }}
      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 260, damping: 32, mass: 0.9 }}
      className="glass fixed bottom-24 right-3 top-3 z-30 flex w-[392px] flex-col overflow-hidden rounded-2xl max-md:bottom-20 max-md:left-3 max-md:top-auto max-md:max-h-[68vh] max-md:w-auto"
    >
      <div className="relative px-5 pb-4 pt-4">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${sc4}, transparent)` }} />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {onBack && (
              <button onClick={onBack} className="mb-1.5 text-[12px] text-slate-400 hover:text-slate-200">
                ← Falling soon
              </button>
            )}
            <h2 className="text-[22px] font-semibold leading-tight tracking-tight text-white">{fl?.title || sat.name}</h2>
            {fl?.title && fl.title.toUpperCase() !== sat.name.toUpperCase() && (
              <div className="num mt-0.5 text-[12px] text-slate-500">{sat.name}</div>
            )}
          </div>
          <button onClick={onClose} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Close">
            <Icon d={ICONS.close} size={16} />
          </button>
        </div>
        <p className="mt-2 text-[14px] leading-snug text-slate-300">{sentence}</p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span title={statusTip(sat.status)}>
            <StatusBadge status={sat.status} big />
          </span>
          <button
            onClick={() => onFollow(!follow)}
            className={cx("flex items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] font-medium", follow ? "border-cyan-300/40 bg-cyan-300/10 text-cyan-100" : "border-white/10 text-slate-300 hover:text-white")}
          >
            <Icon d={ICONS.target} size={14} />
            {follow ? "Following" : "Follow"}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5">
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
          <div className="text-[12px] text-slate-400">Currently over</div>
          <div className="mt-0.5 text-[18px] font-medium leading-tight text-white">{region ? region.name : "…"}</div>
          <AltitudeScale km={alt} />
          <div className="mt-2 flex justify-between text-[12px] text-slate-400">
            <span>{PLAIN_REGIME[sat.regime]}</span>
            <span className="num">{tel?.ok ? `${tel.speedKms.toFixed(1)} km/s` : ""}</span>
          </div>
        </div>

        {falling && sat.reentry && (
          <div className="mt-3 rounded-xl border border-orange-400/25 bg-orange-500/[0.06] px-3.5 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <div className="text-[18px] font-medium text-orange-100">{leftLabel(sat.reentry.etaMs, simNow)}</div>
              <span className="rounded-full border border-orange-300/40 px-2 py-0.5 text-[12px] text-orange-200">{honesty}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-orange-500" style={{ width: `${decayPct}%` }} />
            </div>
            <div className="mt-1.5 text-[12px] text-slate-400">
              How far it has fallen · {honesty}
              {track ? ` · path on the globe through ${fmtUtcShort(track.endMs)}` : ""}
            </div>
          </div>
        )}

        <LiveView sat={sat} />
        <OpenDataSection sat={sat} />

        {sat.kind === "PAY" && (
        <div className="mt-3 rounded-xl border border-white/10 px-3.5 py-3">
          <div className="text-[12px] text-slate-400">Replaced by</div>
          <div className="mt-0.5 flex items-start justify-between gap-2">
            <div className="text-[16px] font-medium leading-snug text-white">{replacedName ?? "None listed"}</div>
            <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[12px] text-slate-300">{replacedTag}</span>
          </div>
          {replaced ? (
            <button onClick={() => onFlyTo(replaced)} className="mt-2 rounded-full bg-cyan-300 px-3 py-1.5 text-[13px] font-semibold text-slate-950">
              Fly to it
            </button>
          ) : replacedName ? (
            <div className="mt-2 text-[12px] text-slate-500">Not in this catalogue yet</div>
          ) : null}
        </div>
        )}

        <details className="mt-3 rounded-xl border border-white/10 px-3.5 py-2">
          <summary className="cursor-pointer py-1.5 text-[14px] font-medium text-slate-200">Technical details</summary>
          <div className="mt-1 divide-y divide-white/[0.05] pb-2">
            <Row k="NORAD" v={sat.id} mono />
            <Row k="COSPAR" v={sat.intl || "—"} mono />
            <Row k="Status code" v={<span title={statusTip(sat.status)}>{STATUS_TECH[sat.status]}</span>} />
            <Row k="Height class" v={`${sat.regime} · ${PLAIN_REGIME[sat.regime]}`} />
            <Row
              k="Job"
              v={
                jobEstimated ? (
                  <span>
                    {PURPOSE_LABEL[sat.purpose]} · estimated
                    <InfoTip text={PURPOSE_ESTIMATE_TIP} />
                  </span>
                ) : (
                  PURPOSE_LABEL[sat.purpose]
                )
              }
            />
            <Row k="Sector" v={jobEstimated ? <span>{sat.sector} · estimated<InfoTip text={PURPOSE_ESTIMATE_TIP} /></span> : sat.sector} />
            <Row k="Owner" v={operator || country || Unpub} />
            <Row k="Country" v={country || Unpub} />
            <Row k="Launched" v={launchDate || Unpub} mono />
            <Row k="Age" v={missionAge(launchDate, simNow)} mono />
            <Row k="Launch site" v={LAUNCH_SITES[siteCode] || fl?.launchSite || siteCode || Unpub} />
            <Row k="Vehicle" v={fl?.vehicle || Unpub} />
            <Row k="Inclination" v={`${sat.incl.toFixed(2)}°`} mono />
            <Row k="Period" v={`${nf(sat.periodMin, 1)} min`} mono />
            <Row k="Perigee" v={`${nf(sat.perigee, 0)} km`} mono />
            <Row k="Apogee" v={`${nf(sat.apogee, 0)} km`} mono />
            <Row k="Latitude" v={tel?.ok ? fmtLat(tel.lat) : "—"} mono />
            <Row k="Longitude" v={tel?.ok ? fmtLon(tel.lon) : "—"} mono />
            <Row k="Altitude" v={tel?.ok ? `${nf(tel.altKm, 1)} km` : "—"} mono />
            <Row k="Speed" v={tel?.ok ? `${tel.speedKms.toFixed(3)} km/s` : "—"} mono />
            <Row k="Size class" v={rcsClass(rcs)} />
            <Row k="Mass" v={fl?.massKg || Unpub} />
            {fl?.dims && <Row k="Size" v={fl.dims} />}
            <Row k="Object" v={{ PAY: "Payload", RB: "Rocket body", DEB: "Debris", UNK: "Unknown" }[sat.kind]} />
            {website && (
              <Row k="Website" v={<a className="text-cyan-300 hover:underline" href={website} target="_blank" rel="noreferrer">{website.replace(/^https?:\/\/(www\.)?/, "").slice(0, 32)}</a>} />
            )}
            {sat.reentry && (
              <Row k="Window" v={`${fmtUtc(sat.reentry.etaMs)} ${formatWindow(sat.reentry)} · ${honesty}`} mono />
            )}
            {succession.detail && <Row k="Succession" v={succession.detail} />}
            <p className="pt-2 text-[12px] leading-snug text-slate-500">
              {sat.reentry ? `${sat.reentry.basis}. ` : ""}
              {statusTip(sat.status)} {dossier.wiki ? "Summary also checked against Wikipedia." : "Specs that are not public read Unpublished."}
            </p>
          </div>
          <div className="border-t border-white/10 py-3">
            <Label>Deorbit plan</Label>
            <div className="mt-2">
              <PlanPanel sat={sat} plan={plan} onPlan={onPlan} simNow={simNow} />
            </div>
          </div>
        </details>
        {tel && !tel.ok && <p className="mt-3 text-[13px] text-amber-300">This object cannot be placed at the current time.</p>}
      </div>
    </motion.aside>
  );
}

function PlanPanel({ sat, plan, onPlan, simNow }: { sat: Sat; plan: DeorbitPlan | null; onPlan: () => void; simNow: number }) {
  const geo = sat.regime === "GEO";
  return (
    <div>
      <p className="text-[13px] leading-snug text-slate-400">
        {geo
          ? "Very high satellites are usually boosted a little higher into a graveyard, not brought down."
          : "A planning-grade burn to bring this object down near the most remote ocean."}
      </p>
      <button
        onClick={onPlan}
        className={cx(
          "mt-3 flex w-full items-center justify-center gap-2 rounded-lg border py-2.5 text-[13px] font-semibold transition-all",
          plan ? "border-white/10 text-slate-300 hover:bg-white/5" : "border-orange-400/40 bg-orange-500/10 text-orange-100 hover:bg-orange-500/20",
        )}
      >
        <Icon d={ICONS.rocket} size={14} />
        {plan ? "Clear plan" : "Show a descent plan"}
      </button>
      {plan && (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-3 space-y-3">
          <div className="rounded-xl border border-orange-400/25 bg-orange-500/[0.06] p-3">
            <div className="text-[12px] text-orange-200">{plan.title}</div>
            <div className="num mt-1 text-[26px] font-light leading-none text-orange-100">
              {nf(plan.dvMs, plan.dvMs < 100 ? 1 : 0)}
              <span className="ml-1.5 text-[13px] text-orange-300/80">m/s</span>
            </div>
            <div className="num mt-1 text-[12px] text-slate-400">About {plan.propellantPct.toFixed(plan.propellantPct < 1 ? 2 : 1)}% of mass as fuel (estimate)</div>
            <ul className="num mt-2 space-y-0.5 text-[12px] text-slate-300">
              {plan.dvLines.map((l) => (
                <li key={l}>· {l}</li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] leading-snug text-slate-400">{plan.protocol}</p>
          </div>
          {plan.kind === "GEO" ? (
            <div className="rounded-xl border border-white/10 p-3">
              <Row k="Graveyard" v={`${nf(plan.graveyardKm ?? 0, 0)} km`} mono />
              <Row k="Transfer" v={`${(plan.transferMin / 60).toFixed(2)} h`} mono />
              <Row k="Bring all the way down" v={`${nf(plan.directDvMs ?? 0, 0)} m/s`} mono />
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 p-3">
              <Row k="Burn" v={fmtUtc(plan.burnAtMs)} mono />
              <Row k="Starts in" v={fmtCountdown(plan.burnAtMs - simNow)} mono />
              {plan.splashAtMs && <Row k="Splash" v={fmtUtc(plan.splashAtMs)} mono />}
              {plan.best && (
                <Row
                  k="Miss from remote ocean"
                  v={`${nf(plan.best.missKm, 0)} km ${plan.best.inZone ? "· inside" : "· outside"}`}
                  mono
                />
              )}
              <Row k="Transfer" v={`${plan.transferMin.toFixed(1)} min`} mono />
              {plan.windows.length > 0 && (
                <p className="pt-1 text-[12px] text-slate-500">
                  {plan.windows.length} windows in 72 h · zone {nf(NEMO_ZONE_KM)} km · {fmtEta(plan.windows[0].tMs, simNow)}
                </p>
              )}
            </div>
          )}
          <ul className="space-y-1">
            {plan.notes.map((n) => (
              <li key={n} className="text-[12px] leading-snug text-slate-500">{n}</li>
            ))}
          </ul>
        </motion.div>
      )}
    </div>
  );
}
