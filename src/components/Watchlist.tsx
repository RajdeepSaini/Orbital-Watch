import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import type { Sat } from "../data/types";
import { formatWindow } from "../data/reentry";
import { fmtEta, nf } from "../lib/format";
import { CONFIRMED_WORD, ESTIMATE_WORD } from "../lib/plain";
import { cx, Icon, ICONS } from "./ui";

/** Same rule as the Inspector: "confirmed" only for an official Space-Track TIP message. */
const honestyOf = (s: Sat) => (s.reentry?.source === "space-track-tip" ? CONFIRMED_WORD : ESTIMATE_WORD);

interface Props {
  sats: Sat[];
  nowMs: number;
  onPick: (s: Sat) => void;
  onClose: () => void;
}

export function Watchlist({ sats, nowMs, onPick, onClose }: Props) {
  const [mode, setMode] = useState<"all" | "controlled" | "uncontrolled">("all");
  const list = useMemo(
    () =>
      sats
        .filter((s) => s.status === "decaying" && s.reentry)
        .sort((a, b) => a.reentry!.etaMs - b.reentry!.etaMs),
    [sats],
  );
  const shown = list.filter((s) => mode === "all" || s.reentry!.mode === mode);
  const nC = list.filter((s) => s.reentry!.mode === "controlled").length;
  const nConfirmed = list.filter((s) => honestyOf(s) === CONFIRMED_WORD).length;

  return (
    <motion.aside
      initial={{ x: 460, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 460, opacity: 0 }}
      transition={{ type: "spring", stiffness: 240, damping: 30 }}
      className="glass fixed bottom-24 right-3 top-3 z-30 flex w-[392px] flex-col overflow-hidden rounded-2xl max-md:bottom-20 max-md:left-3 max-md:top-auto max-md:max-h-[62vh] max-md:w-auto"
    >
      <div className="px-5 pb-3 pt-4">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 text-[12px] font-medium text-orange-300">
              <span className="inline-flex h-2 w-2 rounded-full bg-orange-400" />
              Falling soon
            </div>
            <h2 className="mt-1 text-[20px] font-semibold tracking-tight text-white">
              {list.length} coming down
            </h2>
            <div className="mt-0.5 text-[13px] text-slate-400">
              {nC} planned · {list.length - nC} unplanned · {nConfirmed > 0 ? `${nConfirmed} ${CONFIRMED_WORD}, rest ${ESTIMATE_WORD}` : ESTIMATE_WORD}
            </div>
          </div>
          <button onClick={onClose} className="grid h-7 w-7 place-items-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Close">
            <Icon d={ICONS.close} size={14} />
          </button>
        </div>
        <p className="mt-3 rounded-md border border-white/[0.06] bg-white/[0.03] px-3 py-2 text-[13px] leading-snug text-slate-400">
          Most burn up. Times marked <em>{ESTIMATE_WORD}</em> come from our drag model, not an official forecast; <em>{CONFIRMED_WORD}</em> means a Space-Track TIP message.
          Whether a descent is planned is inferred from the object type and name.
        </p>
        <div className="mt-3 flex gap-1.5">
          {(["all", "controlled", "uncontrolled"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={cx("rounded-md border px-2.5 py-1 text-[12px] transition-colors", mode === m ? "border-orange-300/35 bg-orange-400/10 text-orange-100" : "border-white/[0.07] text-slate-400 hover:text-slate-200")}
            >
              {m === "all" ? "All" : m === "controlled" ? "Planned" : "Unplanned"}
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 divide-y divide-white/[0.05] overflow-y-auto border-t border-white/[0.06]">
        {shown.slice(0, 120).map((s, i) => (
          <motion.button
            key={s.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i, 14) * 0.02 }}
            onClick={() => onPick(s)}
            className="group flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-white/[0.04]"
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] text-slate-100">{s.name}</div>
              <div className="num mt-0.5 flex items-center gap-2 text-[12px] text-slate-500">
                <span>{s.id}</span>
                <span>·</span>
                <span>
                  {nf(s.perigee)} × {nf(s.apogee)} km
                </span>
              </div>
            </div>
            <div className="text-right">
              <div className="num text-[13px] text-orange-300">{fmtEta(s.reentry!.etaMs, nowMs)}</div>
              <div className="num text-[12px] text-slate-500">{formatWindow(s.reentry!)} · {honestyOf(s)}</div>
            </div>
            <span
              className="w-[84px] rounded border px-1 py-1 text-center text-[12px] font-medium leading-tight"
              style={s.reentry!.mode === "controlled" ? { color: "#34D399", borderColor: "#34D39944" } : { color: "#FB923C", borderColor: "#FB923C44" }}
            >
              {s.reentry!.mode === "controlled" ? "Planned" : "Unplanned"}
            </span>
          </motion.button>
        ))}
        {shown.length === 0 && <div className="px-5 py-8 text-center text-[12px] text-slate-500">No objects in this category.</div>}
      </div>
    </motion.aside>
  );
}
