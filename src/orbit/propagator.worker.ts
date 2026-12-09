/// <reference lib="webworker" />
import { Propagator } from "./prop";

/**
 * SGP4 batch propagation worker.
 *   init    → build satrecs once
 *   compute → propagate every object to simulation time `t` and transfer back pos/vel buffers
 */
const prop = new Propagator();
const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === "init") {
    prop.init(m.lines as string[]);
    ctx.postMessage({ type: "ready", gen: m.gen, n: prop.count });
  } else if (m.type === "compute") {
    const n = prop.count;
    const pos = new Float32Array(n * 3);
    const vel = new Float32Array(n * 3);
    const t0 = performance.now();
    prop.compute(m.t as number, pos, vel);
    ctx.postMessage({ type: "frame", gen: m.gen, t: m.t, ms: performance.now() - t0, pos, vel }, [pos.buffer, vel.buffer]);
  }
};
