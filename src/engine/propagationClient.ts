import PropWorker from "../orbit/propagator.worker?worker&inline";
import { Propagator } from "../orbit/prop";

export interface FrameMsg {
  t: number;
  pos: Float32Array;
  vel: Float32Array;
  ms: number;
}

/**
 * Talks to the SGP4 Web Worker (inline blob worker so the single-file build works).
 * If workers are unavailable, falls back to chunk-free main-thread propagation.
 */
export class PropagationClient {
  private worker: Worker | null = null;
  private fallback: Propagator | null = null;
  private gen = 0;
  private inflight = false;
  ready = false;
  count = 0;
  usingWorker = true;
  lastComputeMs = 0;
  onFrame: (f: FrameMsg) => void = () => {};
  onReady: () => void = () => {};

  constructor() {
    try {
      this.worker = new PropWorker();
      this.worker.onmessage = (e: MessageEvent) => this.handle(e.data);
      this.worker.onerror = () => this.toFallback();
    } catch {
      this.toFallback();
    }
  }

  private toFallback(): void {
    this.worker?.terminate();
    this.worker = null;
    this.usingWorker = false;
    this.fallback = new Propagator();
  }

  private handle(m: { type: string; gen: number; n?: number; t?: number; pos?: Float32Array; vel?: Float32Array; ms?: number }): void {
    if (m.gen !== this.gen) return;
    if (m.type === "ready") {
      this.ready = true;
      this.count = m.n ?? 0;
      this.onReady();
    } else if (m.type === "frame") {
      this.inflight = false;
      this.lastComputeMs = m.ms ?? 0;
      this.onFrame({ t: m.t!, pos: m.pos!, vel: m.vel!, ms: m.ms ?? 0 });
    }
  }

  init(lines: string[]): void {
    this.gen++;
    this.ready = false;
    this.inflight = false;
    if (this.worker) this.worker.postMessage({ type: "init", gen: this.gen, lines });
    else if (this.fallback) {
      const gen = this.gen;
      setTimeout(() => {
        this.fallback!.init(lines);
        this.handle({ type: "ready", gen, n: this.fallback!.count });
      }, 0);
    }
  }

  request(t: number): boolean {
    if (!this.ready || this.inflight) return false;
    this.inflight = true;
    const gen = this.gen;
    if (this.worker) this.worker.postMessage({ type: "compute", gen, t });
    else if (this.fallback) {
      setTimeout(() => {
        const n = this.fallback!.count;
        const pos = new Float32Array(n * 3);
        const vel = new Float32Array(n * 3);
        const t0 = performance.now();
        this.fallback!.compute(t, pos, vel);
        this.handle({ type: "frame", gen, t, pos, vel, ms: performance.now() - t0 });
      }, 0);
    }
    return true;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}
