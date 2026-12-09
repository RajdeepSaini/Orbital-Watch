import { AnimatePresence, motion } from "framer-motion";
import type { Sat } from "../data/types";
import { STATUS_COLOR } from "../data/classify";
import { PLAIN_REGIME, PLAIN_STATUS } from "../lib/plain";
import { Dot, Icon, ICONS } from "./ui";

export function Brand() {
  return (
    <div className="flex items-center gap-2.5 pl-0.5">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" className="text-cyan-300">
        <circle cx="12" cy="12" r="4.2" stroke="currentColor" strokeWidth="1.6" />
        <ellipse cx="12" cy="12" rx="10.5" ry="4.3" stroke="currentColor" strokeWidth="1.2" transform="rotate(-24 12 12)" opacity="0.8" />
        <circle cx="21" cy="8" r="1.4" fill="currentColor" />
      </svg>
      <div>
        <div className="text-[16px] font-semibold leading-none tracking-[0.22em] text-white">ORBITA</div>
        <div className="mt-1 text-[12px] leading-none text-slate-300">Every satellite around Earth, live.</div>
      </div>
    </div>
  );
}

export interface DataInfo {
  phase: "boot" | "snapshot" | "refreshing" | "live";
  label: string;
  detail: string;
  asOf: string;
  rateLimited: boolean;
}

export function FallingButton({ count, open, onClick }: { count: number; open: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`glass flex items-center gap-2 rounded-full px-3.5 py-2 text-[13px] font-medium transition-colors ${open ? "text-orange-200" : "text-slate-200 hover:text-white"}`}
    >
      <Icon d={ICONS.alert} size={15} className="text-orange-400" />
      Falling soon
      <span className="num rounded-full bg-orange-500/20 px-2 py-0.5 text-[13px] text-orange-200">{count}</span>
    </button>
  );
}

export function HoverTag({ sat, x, y }: { sat: Sat | null; x: number; y: number }) {
  return (
    <AnimatePresence>
      {sat && (
        <motion.div
          key="tag"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
          style={{ left: x + 16, top: y + 14 }}
          className="glass pointer-events-none absolute z-20 max-w-[280px] rounded-lg px-3 py-2"
        >
          <div className="flex items-center gap-2">
            <Dot color={STATUS_COLOR[sat.status]} size={8} />
            <span className="truncate text-[13px] text-slate-100">{sat.name}</span>
          </div>
          <div className="mt-0.5 text-[12px] text-slate-400">
            {PLAIN_STATUS[sat.status]} · {PLAIN_REGIME[sat.regime]}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function LoadingChip({ show, label }: { show: boolean; label: string }) {
  if (!show) return null;
  return (
    <div className="glass pointer-events-none absolute bottom-20 left-1/2 z-30 -translate-x-1/2 rounded-full px-4 py-2 text-[13px] text-slate-200">
      {label}
    </div>
  );
}
