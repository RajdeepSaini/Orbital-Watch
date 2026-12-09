import { useEffect, useState } from "react";
import type { SimClock } from "../engine/clock";
import { subsolarPoint } from "../engine/geo";
import { fmtOffset, fmtUtc } from "../lib/format";
import { cx, Icon, ICONS } from "./ui";

const RATES = [1, 10, 60, 600];

export function TimeBar({ clock }: { clock: SimClock }) {
  const [, force] = useState(0);
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 100);
    const off = clock.subscribe(() => force((n) => n + 1));
    return () => {
      clearInterval(id);
      off();
    };
  }, [clock]);
  const now = clock.now();
  const live = clock.isLive();
  const ss = subsolarPoint(now);
  const subsolar = `${Math.abs(ss.lat).toFixed(1)}°${ss.lat >= 0 ? "N" : "S"} ${Math.abs(ss.lon).toFixed(1)}°${ss.lon >= 0 ? "E" : "W"}`;
  const delta = now - Date.now();

  return (
    <div className="glass flex max-w-[calc(100vw-24px)] items-center gap-1 overflow-x-auto rounded-full py-1.5 pl-4 pr-1.5 shadow-[0_10px_50px_rgba(0,0,0,0.55)]">
      <div className="flex items-center gap-2.5 pr-3">
        <span className="relative flex h-2 w-2">
          <span className={cx("relative inline-flex h-2 w-2 rounded-full", live ? "bg-cyan-300" : clock.paused ? "bg-slate-500" : "bg-amber-400")} />
        </span>
        <span className={cx("text-[12px] font-semibold tracking-[0.14em]", live ? "text-cyan-300" : clock.paused ? "text-slate-400" : "text-amber-300")}>
          {live ? "LIVE" : clock.paused ? "PAUSED" : `${clock.speed}×`}
        </span>
        <div className="num whitespace-nowrap text-[13px] text-slate-100">
          {fmtUtc(now)} <span className="text-slate-500">UTC</span>
        </div>
        <div className={cx("num hidden text-[12px] sm:block", live ? "text-slate-500" : "text-amber-300/90")}>{live ? "now" : fmtOffset(delta)}</div>
        <div className="num hidden text-[12px] text-slate-400 lg:block" title="Where the sun is overhead">
          Sun over {subsolar}
        </div>
      </div>
      <div className="mx-1 h-5 w-px bg-white/10" />
      <button onClick={() => clock.toggle()} title={clock.paused ? "Resume" : "Pause"} className="grid h-8 w-8 place-items-center rounded-full text-slate-300 transition-colors hover:bg-white/10">
        <Icon d={clock.paused ? ICONS.play : ICONS.pause} size={14} />
      </button>
      {RATES.map((r) => {
        const active = !clock.paused && clock.speed === r;
        return (
          <button
            key={r}
            onClick={() => clock.setRate(r)}
            className={cx("num h-8 min-w-[40px] rounded-full px-2.5 text-[12px] transition-all", active ? "bg-sky-300/15 text-sky-200 shadow-[inset_0_0_0_1px_rgba(125,211,252,0.35)]" : "text-slate-400 hover:bg-white/10 hover:text-slate-200")}
          >
            {r}×
          </button>
        );
      })}
      <button
        onClick={() => clock.live()}
        disabled={live}
        className={cx("ml-0.5 h-8 rounded-full px-3.5 text-[12px] font-semibold tracking-[0.08em] transition-all", live ? "cursor-default text-slate-600" : "bg-cyan-300 text-slate-950 hover:bg-cyan-200")}
      >
        ⟲ LIVE
      </button>
    </div>
  );
}
