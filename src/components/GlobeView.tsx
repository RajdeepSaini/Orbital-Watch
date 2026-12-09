import { useEffect, useRef } from "react";
import { OrbitaEngine } from "../engine/OrbitaEngine";
import type { SimClock } from "../engine/clock";
import type { Layers, Sat } from "../data/types";

export interface EngineStats {
  fps: number;
  visible: number;
  total: number;
  worker: boolean;
  computeMs: number;
  frames: number;
}

interface Props {
  clock: SimClock;
  sats: Sat[];
  mask: Uint8Array;
  layers: Layers;
  selectedIdx: number | null;
  follow: boolean;
  onSelectIdx: (i: number | null) => void;
  onHover: (h: { idx: number; x: number; y: number } | null) => void;
  onStats: (s: EngineStats) => void;
  onEngine: (e: OrbitaEngine | null) => void;
  onReady: () => void;
  highlight?: Uint8Array | null;
  constellation?: string | null;
}

/** Thin React shell around the imperative Three.js engine. */
export function GlobeView(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const eng = useRef<OrbitaEngine | null>(null);
  const cbs = useRef(props);
  cbs.current = props;
  const lastId = useRef<number | null>(null);

  useEffect(() => {
    const e = new OrbitaEngine(host.current!, cbs.current.clock, {
      onHover: (h) => cbs.current.onHover(h),
      onSelect: (i) => cbs.current.onSelectIdx(i),
      onStats: (s) => cbs.current.onStats(s),
      onReady: () => cbs.current.onReady(),
    });
    eng.current = e;
    cbs.current.onEngine(e);
    return () => {
      e.dispose();
      eng.current = null;
      cbs.current.onEngine(null);
    };
  }, []);

  useEffect(() => {
    if (props.sats.length) eng.current?.setCatalog(props.sats);
  }, [props.sats]);
  useEffect(() => {
    eng.current?.setVisibility(props.mask);
  }, [props.mask, props.sats]);
  useEffect(() => {
    eng.current?.setHighlight(props.highlight ?? null);
  }, [props.highlight, props.sats]);
  useEffect(() => {
    eng.current?.showConstellation(props.constellation ?? null);
  }, [props.constellation, props.sats]);
  useEffect(() => {
    eng.current?.setLayers(props.layers);
    eng.current?.setNemoLayer(props.layers.nemo);
  }, [props.layers]);
  useEffect(() => {
    eng.current?.setFollow(props.follow);
  }, [props.follow]);
  useEffect(() => {
    const e = eng.current;
    if (!e) return;
    const id = props.selectedIdx != null ? props.sats[props.selectedIdx]?.id ?? null : null;
    e.select(props.selectedIdx, { fly: id !== lastId.current });
    lastId.current = id;
  }, [props.selectedIdx, props.sats]);

  return <div ref={host} className="absolute inset-0 cursor-grab touch-none" />;
}
