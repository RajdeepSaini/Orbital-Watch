import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import type { Status } from "../data/types";
import { STATUS_COLOR } from "../data/classify";
import { PLAIN_STATUS, statusTip } from "../lib/plain";
import { cx } from "./ui";

function useCountUp(target: number): number {
  const reduce = useReducedMotion();
  const [v, setV] = useState(0);
  const seen = useRef(false);
  useEffect(() => {
    if (target <= 0) {
      setV(0);
      return;
    }
    if (reduce || seen.current) {
      seen.current = true;
      setV(target);
      return;
    }
    seen.current = true;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 1100);
      const e = 1 - (1 - p) ** 3;
      setV(Math.round(target * e));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reduce]);
  return v;
}

/** Every status is counted so the row always adds up to the headline total. */
export type StatusCounts = Record<Status, number>;

const COUNTERS: { key: Status; onlyWhenPresent?: boolean }[] = [
  { key: "operational" },
  { key: "unknown", onlyWhenPresent: true },
  { key: "dead" },
  { key: "decaying" },
];

export function Headline({
  counts,
  total,
  active,
  onPick,
}: {
  counts: StatusCounts;
  /** Real number of loaded objects — all statuses, debris included. Nothing here is hardcoded. */
  total: number;
  active: Status | null;
  onPick: (s: Status) => void;
}) {
  const shownTotal = useCountUp(total);
  const working = useCountUp(counts.operational);
  const unknown = useCountUp(counts.unknown);
  const retired = useCountUp(counts.dead);
  const falling = useCountUp(counts.decaying);
  const debris = useCountUp(counts.debris);
  const shown: Record<Status, number> = { operational: working, unknown, dead: retired, decaying: falling, debris };
  return (
    <div className="flex flex-col items-center text-center">
      <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-white sm:text-[26px]">
        {total > 0 ? (
          <>
            <span className="num">{shownTotal.toLocaleString()}</span> objects orbit Earth right now
          </>
        ) : (
          "Counting the objects around Earth…"
        )}
      </h1>
      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
        {COUNTERS.filter((c) => !c.onlyWhenPresent || counts[c.key] > 0).map((c) => {
          const on = active === c.key;
          const col = STATUS_COLOR[c.key];
          return (
            <button
              key={c.key}
              onClick={() => onPick(c.key)}
              title={statusTip(c.key)}
              className={cx(
                "flex items-center gap-2 rounded-full border px-3 py-1.5 transition-colors",
                on ? "border-white/40 bg-white/10 text-white" : "border-white/10 bg-black/30 text-slate-200 hover:bg-white/10",
              )}
              style={on ? { boxShadow: `0 0 0 1px ${col}55, 0 0 22px ${col}33` } : undefined}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: col, boxShadow: `0 0 8px ${col}` }} />
              <span className="text-[12px] font-medium">{PLAIN_STATUS[c.key]}</span>
              <span className="num text-[18px] font-semibold leading-none text-white">{shown[c.key].toLocaleString()}</span>
            </button>
          );
        })}
        {counts.debris > 0 && (
          <button
            onClick={() => onPick("debris")}
            title="Debris and spent rocket bodies. Click to highlight them."
            className={cx(
              "rounded-full px-2 py-1 text-[12px] transition-colors",
              active === "debris" ? "bg-white/15 text-white" : "text-slate-400 hover:text-slate-200",
            )}
          >
            + <span className="num">{shown.debris.toLocaleString()}</span> debris
          </button>
        )}
      </div>
    </div>
  );
}

export const EXPLORE = [
  { id: "iss", label: "Where's the ISS?" },
  { id: "starlink", label: "Starlink" },
  { id: "gps", label: "GPS" },
  { id: "falling", label: "Falling soon" },
  { id: "retired", label: "Retired satellites" },
  { id: "opendata", label: "Satellites with open data" },
] as const;

export type ExploreId = (typeof EXPLORE)[number]["id"];

export function ExploreRow({ active, onPick }: { active: string | null; onPick: (id: ExploreId) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      <span className="mr-1 text-[12px] font-medium text-slate-400">Explore</span>
      {EXPLORE.map((e) => (
        <button
          key={e.id}
          onClick={() => onPick(e.id)}
          className={cx(
            "rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors",
            active === e.id ? "bg-cyan-300 text-slate-950" : "bg-white/10 text-slate-100 hover:bg-white/16",
          )}
        >
          {e.label}
        </button>
      ))}
    </div>
  );
}

const ONLY: Status[] = ["operational", "unknown", "dead", "decaying", "debris"];

export function ShowOnlyRow({ value, onPick }: { value: Status | null; onPick: (s: Status) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      <span className="text-[12px] text-slate-500">Show only</span>
      {ONLY.map((s) => (
        <button
          key={s}
          onClick={() => onPick(s)}
          title={statusTip(s)}
          className={cx(
            "rounded-full px-2.5 py-1 text-[12px] transition-colors",
            value === s ? "bg-white/15 text-white" : "text-slate-400 hover:text-slate-200",
          )}
        >
          <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: STATUS_COLOR[s] }} />
          {PLAIN_STATUS[s]}
        </button>
      ))}
    </div>
  );
}

export function ExplainLine({ text }: { text: string | null }) {
  if (!text) return null;
  return <p className="max-w-xl text-center text-[13px] leading-snug text-slate-300">{text}</p>;
}

const STEPS = [
  { title: "These dots are satellites", body: "Every tracked object around Earth, moving live." },
  { title: "Click any dot", body: "See what it does, who runs it, and where it is right now." },
  { title: "Try Explore", body: "Jump to the ISS, Starlink, GPS, or what's falling." },
];

export function Intro({ onDone }: { onDone: () => void }) {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const s = STEPS[step];
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-24 z-40 flex justify-center px-3">
      <div className="glass pointer-events-auto w-[min(440px,calc(100vw-24px))] rounded-2xl px-5 py-4" style={reduce ? undefined : { animation: "orbita-in .35s ease-out" }}>
        <div className="text-[12px] font-medium text-cyan-200">Step {step + 1} of 3</div>
        <div className="mt-1 text-[18px] font-semibold text-white">{s.title}</div>
        <p className="mt-1 text-[14px] leading-snug text-slate-300">{s.body}</p>
        <div className="mt-4 flex items-center justify-between">
          <button onClick={onDone} className="text-[13px] text-slate-400 hover:text-white">Skip</button>
          <button
            onClick={() => (step < 2 ? setStep(step + 1) : onDone())}
            className="rounded-full bg-cyan-300 px-4 py-1.5 text-[13px] font-semibold text-slate-950"
          >
            {step < 2 ? "Next" : "Got it"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DevPanel({
  fps,
  total,
  visible,
  worker,
  computeMs,
  label,
  detail,
  asOf,
}: {
  fps: number;
  total: number;
  visible: number;
  worker: boolean;
  computeMs: number;
  label: string;
  detail: string;
  asOf: string;
}) {
  return (
    <div className="glass pointer-events-auto absolute bottom-20 left-3 z-30 max-w-sm rounded-xl px-3.5 py-3 text-[12px] text-slate-300">
      <div className="font-medium text-slate-400">Developer · press D to hide</div>
      <div className="num mt-1 text-slate-200">
        {fps.toFixed(0)} fps · {worker ? "worker" : "main"} · {computeMs.toFixed(0)} ms
      </div>
      <div className="num">{visible.toLocaleString()} shown / {total.toLocaleString()} tracked</div>
      <div className="mt-1 text-slate-400">{label} · {asOf}</div>
      {detail && <div className="mt-1 leading-snug text-slate-500">{detail}</div>}
    </div>
  );
}
