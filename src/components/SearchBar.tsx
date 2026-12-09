import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Sat } from "../data/types";
import { STATUS_COLOR } from "../data/classify";
import { searchCatalog } from "../lib/filters";
import { cx, Dot, Icon, ICONS, Kbd } from "./ui";

interface Props {
  sats: Sat[];
  famCounts: Record<string, number>;
  onPickSat: (s: Sat) => void;
  onPickFamily: (fam: string) => void;
}

export function SearchBar({ sats, famCounts, onPickSat, onPickFamily }: Props) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  const hits = useMemo(() => searchCatalog(sats, q, famCounts), [sats, q, famCounts]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);
  useEffect(() => setCursor(0), [q]);

  const pick = (i: number) => {
    const h = hits[i];
    if (!h) return;
    if (h.kind === "sat" && h.sat) onPickSat(h.sat);
    else if (h.family) onPickFamily(h.family);
    setOpen(false);
    setQ("");
    ref.current?.blur();
  };

  return (
    <div className="relative w-[min(360px,calc(100vw-24px))]">
      <div className={cx("glass flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 transition-shadow", open && "shadow-[0_0_0_1px_rgba(56,189,248,0.35),0_8px_40px_rgba(0,0,0,0.5)]")}>
        <Icon d={ICONS.search} className="text-slate-500" size={15} />
        <input
          ref={ref}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 120)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setCursor((c) => Math.min(hits.length - 1, c + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => Math.max(0, c - 1));
            } else if (e.key === "Enter") pick(cursor);
            else if (e.key === "Escape") {
              setOpen(false);
              ref.current?.blur();
            }
          }}
          placeholder="Search a name or number"
          className="w-full bg-transparent text-[13px] text-slate-100 outline-none placeholder:text-slate-500"
          spellCheck={false}
        />
        {!q && <Kbd>/</Kbd>}
      </div>
      <AnimatePresence>
        {open && q && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="glass absolute left-0 right-0 top-full z-40 mt-2 max-h-[52vh] overflow-y-auto rounded-xl py-1.5"
          >
            {hits.length === 0 && <div className="px-4 py-3 text-[12px] text-slate-500">No match in {sats.length.toLocaleString()} tracked objects</div>}
            {hits.map((h, i) => (
              <button
                key={h.kind === "family" ? `f-${h.family}` : `s-${h.sat!.id}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(i);
                }}
                onMouseEnter={() => setCursor(i)}
                className={cx("flex w-full items-center gap-3 px-4 py-2 text-left transition-colors", i === cursor ? "bg-white/[0.06]" : "")}
              >
                {h.kind === "family" ? (
                  <>
                    <Icon d={ICONS.layers} size={14} className="text-sky-300" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] text-slate-100">{h.family}</div>
                      <div className="text-[12px] text-slate-400">Group · highlight</div>
                    </div>
                    <span className="num text-[12px] text-cyan-200">{h.count?.toLocaleString()}</span>
                  </>
                ) : (
                  <>
                    <Dot color={STATUS_COLOR[h.sat!.status]} size={7} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] text-slate-100">{h.sat!.name}</div>
                      <div className="text-[12px] text-slate-400">
                        {h.sat!.family} · {h.sat!.regime === "LEO" ? "Close" : h.sat!.regime === "MEO" ? "Mid" : h.sat!.regime === "GEO" ? "Very high" : "Stretched"}
                      </div>
                    </div>
                    <span className="num text-[12px] text-slate-400">{h.sat!.id}</span>
                  </>
                )}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
