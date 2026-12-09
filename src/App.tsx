import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { GlobeView, type EngineStats } from "./components/GlobeView";
import { SearchBar } from "./components/SearchBar";
import { FilterDock } from "./components/FilterDock";
import { TimeBar } from "./components/TimeBar";
import { Inspector } from "./components/Inspector";
import { Watchlist } from "./components/Watchlist";
import { Brand, FallingButton, HoverTag, LoadingChip, type DataInfo } from "./components/Hud";
import { DevPanel, ExplainLine, ExploreRow, Headline, Intro, ShowOnlyRow, type ExploreId, type StatusCounts } from "./components/Guide";
import { AboutDrawer } from "./components/About";
import { applyTip, buildCatalog, fetchLive, fetchTip, loadSnapshot } from "./data/catalog";
import { getLaunches, type LaunchData } from "./data/external";
import { hasOpenData } from "./data/openData";
import type { Filters, Layers, Sat, Status } from "./data/types";
import { SimClock } from "./engine/clock";
import type { OrbitaEngine } from "./engine/OrbitaEngine";
import { countBy, DEFAULT_FILTERS, DEFAULT_LAYERS, PRESETS } from "./lib/filters";
import { MESH_FAMILIES, PLAIN_STATUS } from "./lib/plain";
import { groundTrack, planDeorbit, type DeorbitPlan, type GroundTrack } from "./orbit/plan";

type Focus = { kind: "status"; status: Status } | { kind: "family"; family: string } | { kind: "opendata" } | null;

const EXPLAIN: Record<string, string> = {
  iss: "The space station — people live up there, looping Earth about every 90 minutes.",
  starlink: "Thousands of working internet satellites in a low shell. The lines are their network.",
  gps: "Navigation satellites in a high ring. A phone listens to several of them at once.",
  falling: "These are dropping back toward Earth. The time left is an estimate, not an official forecast.",
  retired: "Reported as no longer working in the public catalogue. They show as dimmer grey-blue dots.",
  opendata: "Satellites whose measurements you can download yourself — a curated list, so a missing link doesn't mean closed data.",
  operational: "Reported as working in the public catalogue — the bright cyan dots.",
  unknown: "The public catalogue doesn't say whether these still work. They show as soft lavender dots.",
  dead: "Reported as retired. Still in orbit, just dimmer.",
  decaying: "Falling back toward Earth. The warm pulse is how you spot them. Times are estimates.",
  debris: "Debris and spent rocket bodies — the faint grey dots.",
};

const EMPTY_COUNTS: StatusCounts = { operational: 0, unknown: 0, dead: 0, decaying: 0, debris: 0 };

export default function App() {
  const clock = useMemo(() => new SimClock(), []);
  const [sats, setSats] = useState<Sat[]>([]);
  const [launches, setLaunches] = useState<LaunchData | null>(null);
  const [info, setInfo] = useState<DataInfo>({ phase: "boot", label: "Loading", detail: "", asOf: "—", rateLimited: false });
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [layers, setLayers] = useState<Layers>(DEFAULT_LAYERS);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [follow, setFollow] = useState(true);
  const [watchOpen, setWatchOpen] = useState(false);
  const [fromWatch, setFromWatch] = useState(false);
  const [hover, setHover] = useState<{ idx: number; x: number; y: number } | null>(null);
  const [plan, setPlan] = useState<DeorbitPlan | null>(null);
  const [track, setTrack] = useState<GroundTrack | null>(null);
  const [stats, setStats] = useState<EngineStats>({ fps: 0, visible: 0, total: 0, worker: true, computeMs: 0, frames: 0 });
  const [engine, setEngine] = useState<OrbitaEngine | null>(null);
  const [booted, setBooted] = useState(false);
  const [bootLabel, setBootLabel] = useState("Loading the satellites");
  const [meshLinks, setMeshLinks] = useState(0);
  const [focus, setFocus] = useState<Focus>(null);
  const [showOnly, setShowOnly] = useState<Status | null>(null);
  const [explain, setExplain] = useState<string | null>(null);
  const [exploreId, setExploreId] = useState<string | null>(null);
  const [dev, setDev] = useState(false);
  const [introOn, setIntroOn] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const satsRef = useRef<Sat[]>([]);
  satsRef.current = sats;

  useEffect(() => {
    let dead = false;
    (async () => {
      let snap;
      try {
        snap = await loadSnapshot();
      } catch (e) {
        setBootLabel("Could not load the catalogue — " + (e as Error).message);
        return;
      }
      if (dead) return;
      setBootLabel("Placing satellites");
      const cat = buildCatalog(snap, null, Date.now());
      setSats(cat);
      const snapDay = snap.t.slice(0, 10);
      setInfo({ phase: "refreshing", label: "Snapshot · syncing", detail: "Booted from bundled catalogue; refreshing from CelesTrak…", asOf: `snap ${snapDay}`, rateLimited: false });
      getLaunches(snap.launches).then((l) => !dead && setLaunches(l));
      const live = await fetchLive();
      if (dead) return;
      if (live.data) {
        const merged = buildCatalog(snap, live.data, Date.now());
        const tip = await fetchTip();
        if (tip) applyTip(merged, tip);
        setSats(merged);
        const full = !!live.data.tle.active;
        setInfo({
          phase: full ? "live" : "snapshot",
          label: full ? (live.fromBackend ? "Live · cache API" : "Live · CelesTrak") : "Partial live · snapshot fill",
          detail: `${live.loaded}/${live.total} GP feeds · cached 3 h${live.rateLimited ? " · partial: rate-limit window" : ""}`,
          asOf: new Date().toISOString().slice(11, 16) + "Z",
          rateLimited: live.rateLimited,
        });
      } else {
        setInfo({
          phase: "snapshot",
          label: "Bundled snapshot",
          detail: live.rateLimited ? "CelesTrak 2-hour update window reached — using bundled catalogue" : "Live feeds unreachable — running on bundled catalogue",
          asOf: `snap ${snapDay}`,
          rateLimited: live.rateLimited,
        });
      }
    })();
    return () => {
      dead = true;
    };
  }, []);

  const satIdx = useMemo(() => new Map(sats.map((s) => [s.id, s.idx])), [sats]);
  const selectedIdx = selectedId != null ? satIdx.get(selectedId) ?? null : null;
  const selectedSat = selectedIdx != null ? sats[selectedIdx] : null;
  const hoverSat = hover && hover.idx !== selectedIdx ? sats[hover.idx] ?? null : null;
  const rightOpen = !!selectedSat || watchOpen;
  // Every status is counted (unknown and debris included) so the counters always add up to sats.length.
  const counts = useMemo(() => {
    const c: StatusCounts = { ...EMPTY_COUNTS };
    for (const s of sats) c[s.status]++;
    return c;
  }, [sats]);
  const decayCount = counts.decaying;
  const famCounts = useMemo(() => countBy(sats, (s) => s.family), [sats]);

  const highlight = useMemo(() => {
    const dirty = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);
    const meshFamily = selectedSat && MESH_FAMILIES.has(selectedSat.family) ? selectedSat.family : null;
    if (!dirty && !focus && !showOnly && !meshFamily) return null;
    const preset = PRESETS.find((p) => p.key === filters.preset);
    const out = new Uint8Array(sats.length);
    for (let i = 0; i < sats.length; i++) {
      const s = sats[i];
      let ok = true;
      if (dirty) {
        ok = filters.status[s.status] && filters.regime[s.regime] && filters.purpose[s.purpose];
        if (ok && preset) ok = preset.test(s);
        if (ok && filters.family) ok = s.family === filters.family;
      }
      if (focus?.kind === "status") ok = ok && s.status === focus.status;
      if (focus?.kind === "family") ok = ok && s.family === focus.family;
      if (focus?.kind === "opendata") ok = ok && hasOpenData(s);
      if (showOnly) ok = s.status === showOnly;
      if (meshFamily && s.family === meshFamily) ok = true;
      out[i] = ok ? 1 : 0;
    }
    return out;
  }, [sats, filters, focus, showOnly, selectedSat]);

  const isolate = useMemo(() => {
    const out = new Uint8Array(sats.length);
    for (let i = 0; i < sats.length; i++) out[i] = !showOnly || sats[i].status === showOnly ? 1 : 0;
    if (selectedIdx != null && selectedIdx >= 0 && selectedIdx < out.length) out[selectedIdx] = 1;
    return out;
  }, [sats, showOnly, selectedIdx]);

  const constellation = useMemo(() => {
    if (selectedSat && MESH_FAMILIES.has(selectedSat.family)) return selectedSat.family;
    if (focus?.kind === "family" && MESH_FAMILIES.has(focus.family)) return focus.family;
    if (filters.family && MESH_FAMILIES.has(filters.family)) return filters.family;
    if (filters.preset && MESH_FAMILIES.has(filters.preset)) return filters.preset;
    return null;
  }, [selectedSat, focus, filters.family, filters.preset]);

  const restore = useCallback(() => {
    setSelectedId(null);
    setFocus(null);
    setShowOnly(null);
    setExplain(null);
    setExploreId(null);
    setFilters(DEFAULT_FILTERS);
    setWatchOpen(false);
  }, []);

  useEffect(() => {
    if (engine) engine.setInsets(rightOpen && window.innerWidth >= 768 ? 392 : 0);
  }, [engine, rightOpen]);

  useEffect(() => {
    if (engine && sats.length) setTimeout(() => setMeshLinks(Object.values(engine.meshStats()).reduce((a, b) => a + b, 0)), 50);
  }, [engine, sats]);

  useEffect(() => {
    setPlan(null);
    engine?.setPlan(null);
  }, [selectedId, engine]);

  useEffect(() => {
    if (!engine) return;
    if (selectedSat && selectedSat.status === "decaying") {
      const t = groundTrack(selectedSat, clock.now());
      setTrack(t);
      engine.setCorridor(t);
    } else {
      setTrack(null);
      engine.setCorridor(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, selectedSat?.id]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const typing = document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA";
      if (typing) return;
      if (e.key === "Escape") restore();
      if (e.key === "d" || e.key === "D") setDev((d) => !d);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [restore]);

  useEffect(() => {
    if (!booted) return;
    try {
      if (localStorage.getItem("orbita-intro-v1")) return;
    } catch {
      /* private mode */
    }
    setIntroOn(true);
  }, [booted]);

  const dismissIntro = () => {
    setIntroOn(false);
    try {
      localStorage.setItem("orbita-intro-v1", "1");
    } catch {
      /* ignore */
    }
  };

  const pickSat = useCallback((s: Sat, fromWL = false) => {
    setSelectedId(s.id);
    setFromWatch(fromWL);
    setWatchOpen(false);
  }, []);
  const onSelectIdx = useCallback((i: number | null) => {
    setFromWatch(false);
    if (i == null) {
      restore();
      return;
    }
    setSelectedId(satsRef.current[i]?.id ?? null);
  }, [restore]);
  const togglePlan = () => {
    if (plan) {
      setPlan(null);
      engine?.setPlan(null);
    } else if (selectedSat) {
      const p = planDeorbit(selectedSat, clock.now());
      setPlan(p);
      engine?.setPlan(p?.vis ?? null);
    }
  };
  const easeAfter = (fn: () => void) => window.setTimeout(fn, 40);
  const pickFamily = (fam: string) => {
    setShowOnly(null);
    setFilters(DEFAULT_FILTERS);
    setSelectedId(null);
    setExploreId(null);
    setFocus({ kind: "family", family: fam });
    setExplain(`${fam} highlighted. The rest stay visible, just dimmer.`);
    const high = fam === "GPS" || fam === "GALILEO" || fam === "GLONASS" || fam === "BEIDOU";
    easeAfter(() => (MESH_FAMILIES.has(fam) ? engine?.easeToDistance(high ? 7.2 : 3.8) : engine?.flyHome()));
  };
  const onCounter = (status: Status) => {
    setExploreId(null);
    setShowOnly(null);
    setSelectedId(null);
    setFilters(DEFAULT_FILTERS);
    setFocus((f) => {
      if (f?.kind === "status" && f.status === status) {
        setExplain(null);
        return null;
      }
      setExplain(EXPLAIN[status] ?? null);
      return { kind: "status", status };
    });
    easeAfter(() => engine?.flyHome());
  };
  const onShowOnly = (status: Status) => {
    setExploreId(null);
    setShowOnly((cur) => {
      if (cur === status) {
        setFocus(null);
        setExplain(null);
        return null;
      }
      setFocus({ kind: "status", status });
      setExplain(`Showing only ${PLAIN_STATUS[status].toLowerCase()}. Press Esc to bring the rest back.`);
      return status;
    });
  };
  const onExplore = (id: ExploreId) => {
    setExploreId(id);
    setShowOnly(null);
    setFilters(DEFAULT_FILTERS);
    setExplain(EXPLAIN[id]);
    if (id === "iss") {
      setFocus(null);
      const iss = sats.find((s) => s.id === 25544) ?? sats.find((s) => /ISS \(ZARYA\)/i.test(s.name));
      if (iss) pickSat(iss);
      return;
    }
    setSelectedId(null);
    if (id === "starlink") {
      setFocus({ kind: "family", family: "STARLINK" });
      easeAfter(() => engine?.easeToDistance(3.75));
    } else if (id === "gps") {
      setFocus({ kind: "family", family: "GPS" });
      easeAfter(() => engine?.easeToDistance(7.2));
    } else if (id === "falling") {
      setFocus({ kind: "status", status: "decaying" });
      easeAfter(() => engine?.flyHome());
    } else if (id === "opendata") {
      setFocus({ kind: "opendata" });
      easeAfter(() => engine?.flyHome());
    } else {
      setFocus({ kind: "status", status: "dead" });
      easeAfter(() => engine?.flyHome());
    }
  };

  const activeStatus = showOnly ?? (focus?.kind === "status" ? focus.status : null);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#02040c] text-slate-200">
      <GlobeView
        clock={clock}
        sats={sats}
        mask={isolate}
        highlight={highlight}
        constellation={constellation}
        layers={layers}
        selectedIdx={selectedIdx}
        follow={follow}
        onSelectIdx={onSelectIdx}
        onHover={setHover}
        onStats={setStats}
        onEngine={setEngine}
        onReady={() => setTimeout(() => setBooted(true), 400)}
      />
      <div className="vignette pointer-events-none absolute inset-0 z-[1]" />
      <HoverTag sat={hoverSat} x={hover?.x ?? 0} y={hover?.y ?? 0} />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-[#02040c]/80 via-[#02040c]/25 to-transparent px-3 pb-8 pt-3">
        <div className="flex items-start justify-between gap-3">
          <div className="pointer-events-auto flex shrink-0 items-center gap-2">
            <Brand />
            <button
              onClick={() => setAboutOpen(true)}
              title="About ORBITA and where the data comes from"
              aria-label="About and data sources"
              className="glass grid h-7 w-7 place-items-center rounded-full text-[12px] font-semibold text-slate-300 hover:text-white"
            >
              i
            </button>
          </div>
          <div className="pointer-events-auto hidden min-w-0 flex-1 md:mx-3 md:block md:max-w-sm">
            <SearchBar sats={sats} famCounts={famCounts} onPickSat={(s) => pickSat(s)} onPickFamily={pickFamily} />
          </div>
          <div className="pointer-events-auto shrink-0 transition-[margin] duration-500" style={{ marginRight: rightOpen && window.innerWidth >= 768 ? 392 : 0 }}>
            <FallingButton
              count={decayCount}
              open={watchOpen}
              onClick={() => {
                setWatchOpen((o) => !o);
                setSelectedId(null);
              }}
            />
          </div>
        </div>
        <div className="pointer-events-auto mx-auto mt-3 flex max-w-3xl flex-col items-center gap-2">
          <Headline counts={counts} total={sats.length} active={activeStatus} onPick={onCounter} />
          <ExploreRow active={exploreId} onPick={onExplore} />
          <ShowOnlyRow value={showOnly} onPick={onShowOnly} />
          <ExplainLine text={explain} />
        </div>
        <div className="pointer-events-auto mt-2 md:hidden">
          <SearchBar sats={sats} famCounts={famCounts} onPickSat={(s) => pickSat(s)} onPickFamily={pickFamily} />
        </div>
      </div>

      <div className="pointer-events-none absolute left-3 top-[22rem] z-20">
        <div className="pointer-events-auto">
          <FilterDock filters={filters} setFilters={setFilters} layers={layers} setLayers={setLayers} sats={sats} visible={showOnly ? isolate.reduce((n, v) => n + v, 0) : sats.length} meshLinks={meshLinks} />
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-3">
        <div className="pointer-events-auto">
          <TimeBar clock={clock} />
        </div>
      </div>

      <AnimatePresence mode="wait">
        {selectedSat ? (
          <Inspector
            key={`insp-${selectedSat.id}`}
            sat={selectedSat}
            sats={sats}
            engine={engine}
            clock={clock}
            launches={launches}
            follow={follow}
            onFollow={setFollow}
            onClose={() => setSelectedId(null)}
            onBack={fromWatch ? () => { setSelectedId(null); setWatchOpen(true); } : undefined}
            onFlyTo={(s) => pickSat(s)}
            plan={plan}
            onPlan={togglePlan}
            track={track}
          />
        ) : watchOpen ? (
          <Watchlist key="watch" sats={sats} nowMs={Date.now()} onPick={(s) => pickSat(s, true)} onClose={() => setWatchOpen(false)} />
        ) : null}
      </AnimatePresence>

      {dev && (
        <DevPanel
          fps={stats.fps}
          total={stats.total || sats.length}
          visible={stats.visible || sats.length}
          worker={stats.worker}
          computeMs={stats.computeMs}
          label={info.label}
          detail={info.detail}
          asOf={info.asOf}
        />
      )}
      {introOn && <Intro onDone={dismissIntro} />}
      <AnimatePresence>{aboutOpen && <AboutDrawer key="about" info={info} total={sats.length} counts={counts} onClose={() => setAboutOpen(false)} />}</AnimatePresence>
      <LoadingChip show={!booted} label={bootLabel} />
    </div>
  );
}
