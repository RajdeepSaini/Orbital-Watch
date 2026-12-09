import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Filters, Layers, Purpose, Regime, Sat, Status } from "../data/types";
import { STATUS_COLOR } from "../data/classify";
import { PLAIN_REGIME, PLAIN_STATUS, PURPOSE_ESTIMATE_TIP, PURPOSE_SHORT, REGIME_SHORT, UNKNOWN_STATUS_TIP } from "../lib/plain";
import { DEFAULT_FILTERS, PRESETS } from "../lib/filters";
import { cx, Dot, Icon, ICONS } from "./ui";

interface Props {
  filters: Filters;
  setFilters: (f: Filters) => void;
  layers: Layers;
  setLayers: (l: Layers) => void;
  sats: Sat[];
  visible: number;
  meshLinks: number;
}

function Chip({ on, onClick, children, count, title }: { on: boolean; onClick: () => void; children: ReactNode; count?: number; title?: string }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={cx(
        "flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[12px] leading-none transition-all duration-150",
        on ? "border-sky-300/30 bg-sky-300/[0.09] text-slate-100" : "border-white/[0.07] bg-transparent text-slate-500 hover:border-white/15 hover:text-slate-300",
      )}
    >
      {children}
      {count !== undefined && <span className="num text-[12px] opacity-60">{count >= 1000 ? `${(count / 1000).toFixed(1)}k` : count}</span>}
    </button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="px-3.5 py-2">
      <div className="mb-1.5 text-[12px] font-medium text-slate-500">{title}</div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function Toggle({ on, onClick, label, hint }: { on: boolean; onClick: () => void; label: string; hint?: string }) {
  return (
    <button onClick={onClick} className="group flex w-full items-center justify-between gap-3 rounded-md px-0.5 py-1 text-left">
      <span>
        <span className={cx("text-[13px] transition-colors", on ? "text-slate-100" : "text-slate-400 group-hover:text-slate-200")}>{label}</span>
        {hint && <span className="num ml-1.5 text-[12px] text-slate-500">{hint}</span>}
      </span>
      <span className={cx("relative h-[15px] w-[27px] shrink-0 rounded-full border transition-colors", on ? "border-sky-300/50 bg-sky-400/30" : "border-white/10 bg-white/[0.04]")}>
        <span className={cx("absolute top-[2px] h-2.5 w-2.5 rounded-full transition-all", on ? "left-[14px] bg-sky-200" : "left-[2px] bg-slate-500")} />
      </span>
    </button>
  );
}

export function FilterDock({ filters, setFilters, layers, setLayers, sats, visible, meshLinks }: Props) {
  const [open, setOpen] = useState(false);
  const cnt = (fn: (s: Sat) => string) => {
    const r: Record<string, number> = {};
    for (const s of sats) r[fn(s)] = (r[fn(s)] ?? 0) + 1;
    return r;
  };
  const byStatus = cnt((s) => s.status);
  const byRegime = cnt((s) => s.regime);
  const byPurpose = cnt((s) => s.purpose);
  const modified = JSON.stringify({ ...filters }) !== JSON.stringify(DEFAULT_FILTERS);

  const flip = <K extends "status" | "regime" | "purpose">(k: K, key: string) =>
    setFilters({ ...filters, [k]: { ...filters[k], [key]: !(filters[k] as Record<string, boolean>)[key] } });

  return (
    <div className="glass w-[min(256px,calc(100vw-24px))] overflow-hidden rounded-xl">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between px-3.5 py-2.5">
        <span className="flex items-center gap-2 text-[13px] font-medium text-slate-200">
          <Icon d={ICONS.layers} size={14} className="text-slate-500" />
          Filters
        </span>
        <span className="flex items-center gap-2">
          <span className="num text-[12px] text-cyan-200">{visible.toLocaleString()}</span>
          <Icon d={ICONS.chevron} size={13} className={cx("text-slate-500 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: "spring", stiffness: 320, damping: 36 }} className="overflow-hidden">
            <div className="max-h-[calc(100vh-175px)] divide-y divide-white/[0.05] overflow-y-auto border-t border-white/[0.06]">
              <Group title="Status">
                {(Object.keys(PLAIN_STATUS) as Status[]).map((s) => (
                  <Chip
                    key={s}
                    on={filters.status[s]}
                    onClick={() => flip("status", s)}
                    count={byStatus[s] ?? 0}
                    title={`${s === "unknown" ? UNKNOWN_STATUS_TIP + " " : ""}Dims this group. Nothing is hidden unless you use Show only.`}
                  >
                    <Dot color={STATUS_COLOR[s]} size={7} />
                    {PLAIN_STATUS[s]}
                  </Chip>
                ))}
              </Group>
              <Group title="Height">
                {(["LEO", "MEO", "GEO", "HEO"] as Regime[]).map((r) => (
                  <Chip key={r} on={filters.regime[r]} onClick={() => flip("regime", r)} count={byRegime[r] ?? 0} title={PLAIN_REGIME[r]}>
                    {REGIME_SHORT[r]}
                  </Chip>
                ))}
              </Group>
              <Group title="Job · estimated">
                {(Object.keys(PURPOSE_SHORT) as Purpose[]).map((p) => (
                  <Chip key={p} on={filters.purpose[p]} onClick={() => flip("purpose", p)} count={byPurpose[p] ?? 0} title={PURPOSE_ESTIMATE_TIP}>
                    {PURPOSE_SHORT[p]}
                  </Chip>
                ))}
              </Group>
              <Group title="Groups">
                {PRESETS.map((p) => (
                  <Chip key={p.key} on={filters.preset === p.key} title={p.hint} onClick={() => setFilters({ ...filters, preset: filters.preset === p.key ? null : p.key, family: null })}>
                    {p.label}
                  </Chip>
                ))}
                {filters.family && (
                  <Chip on onClick={() => setFilters({ ...filters, family: null })}>
                    {filters.family} <Icon d={ICONS.close} size={10} />
                  </Chip>
                )}
              </Group>
              <div className="px-3.5 py-2.5">
                <div className="mb-1 text-[12px] font-medium text-slate-500">Map</div>
                <Toggle on={layers.terminator} onClick={() => setLayers({ ...layers, terminator: !layers.terminator })} label="Day and night" />
                <Toggle on={layers.mesh} onClick={() => setLayers({ ...layers, mesh: !layers.mesh })} label="All network lines" hint={layers.mesh && meshLinks ? `${(meshLinks / 1000).toFixed(1)}k` : undefined} />
                <Toggle on={layers.rings} onClick={() => setLayers({ ...layers, rings: !layers.rings })} label="Height rings" />
                <Toggle on={layers.nemo} onClick={() => setLayers({ ...layers, nemo: !layers.nemo })} label="Remote ocean zone" />
                <Toggle on={layers.borders} onClick={() => setLayers({ ...layers, borders: !layers.borders })} label="Country borders" />
              </div>
              {modified && (
                <div className="px-3.5 py-2">
                  <button onClick={() => setFilters(DEFAULT_FILTERS)} className="w-full rounded-md border border-white/10 py-1.5 text-[13px] text-slate-300 transition-colors hover:bg-white/[0.05] hover:text-white">
                    Reset filters
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
