import type { ReactNode } from "react";
import type { Status } from "../data/types";
import { STATUS_COLOR, STATUS_LABEL } from "../data/classify";
import { statusTip } from "../lib/plain";

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(" ");

export function Icon({ d, size = 14, className, stroke = 1.6 }: { d: string; size?: number; className?: string; stroke?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={d} />
    </svg>
  );
}
export const ICONS = {
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  close: "M18 6 6 18M6 6l12 12",
  play: "M7 4.5v15l12-7.5z",
  pause: "M8 5v14M16 5v14",
  target: "M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  chevron: "m6 9 6 6 6-6",
  alert: "M12 3 2 20h20L12 3zM12 10v4M12 17.5v.01",
  rocket: "M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M14 4c3-1.5 6-1 7-1 0 1 .5 4-1 7l-6 6-5-5 5-7zM9 11l-4 1M13 15l-1 4",
  layers: "m12 3 9 5-9 5-9-5 9-5zM3 13l9 5 9-5",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-5M12 8v.01",
  home: "M3 11 12 3l9 8M5 10v10h14V10",
  sat: "M13 7 9 3 5 7l4 4M17 11l4 4-4 4-4-4M8 12l4 4M3 21l3-3M14 6l4 4",
};

export function Dot({ color, pulse, size = 8 }: { color: string; pulse?: boolean; size?: number }) {
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {pulse && <span className="absolute inset-0 animate-ping rounded-full opacity-60" style={{ background: color }} />}
      <span className="relative inline-block rounded-full" style={{ width: size, height: size, background: color, boxShadow: `0 0 8px ${color}88` }} />
    </span>
  );
}

export function StatusBadge({ status, label, big }: { status: Status; label?: string; big?: boolean }) {
  const c = STATUS_COLOR[status];
  return (
    <span
      className={big ? "inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-[16px] font-semibold" : "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] font-medium"}
      style={{ color: c, borderColor: `${c}55`, background: `${c}14` }}
      title={statusTip(status)}
    >
      <Dot color={c} pulse={status === "decaying"} size={big ? 10 : 7} />
      {label ?? STATUS_LABEL[status]}
    </span>
  );
}

export function Label({ children }: { children: ReactNode }) {
  return <div className="text-[12px] font-medium text-slate-500">{children}</div>;
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-white/[0.06] px-5 py-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-[12px] font-semibold text-slate-400">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="num rounded border border-white/10 bg-white/5 px-1.5 py-px text-[12px] text-slate-400">{children}</kbd>;
}
