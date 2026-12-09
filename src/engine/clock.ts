/** Simulation clock: real UTC by default, with time-warp, pause and snap-back to LIVE. */
export class SimClock {
  private baseSim = Date.now();
  private baseWall = performance.now();
  private _rate = 1;
  private _paused = false;
  /** bumps whenever time is discontinuous (rate change / seek) so the engine can flush its frame pipeline */
  version = 0;
  private subs = new Set<() => void>();

  now(): number {
    return this._paused ? this.baseSim : this.baseSim + (performance.now() - this.baseWall) * this._rate;
  }
  get rate(): number {
    return this._paused ? 0 : this._rate;
  }
  get paused(): boolean {
    return this._paused;
  }
  get speed(): number {
    return this._rate;
  }
  private reanchor(): void {
    this.baseSim = this.now();
    this.baseWall = performance.now();
  }
  setRate(r: number): void {
    this.reanchor();
    this._rate = r;
    this._paused = false;
    this.changed();
  }
  pause(): void {
    this.reanchor();
    this._paused = true;
    this.changed();
  }
  toggle(): void {
    if (this._paused) {
      this.baseWall = performance.now();
      this._paused = false;
      this.changed();
    } else this.pause();
  }
  live(): void {
    this.baseSim = Date.now();
    this.baseWall = performance.now();
    this._rate = 1;
    this._paused = false;
    this.changed();
  }
  seek(ms: number): void {
    this.baseSim = ms;
    this.baseWall = performance.now();
    this.changed();
  }
  isLive(): boolean {
    return !this._paused && this._rate === 1 && Math.abs(this.now() - Date.now()) < 1500;
  }
  private changed(): void {
    this.version++;
    this.subs.forEach((f) => f());
  }
  subscribe(f: () => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }
}
