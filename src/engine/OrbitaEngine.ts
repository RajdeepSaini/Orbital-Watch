import * as THREE from "three";
import { eciToGeodetic, twoline2satrec, type SatRec } from "satellite.js";
import { feature, mesh as topoMesh } from "topojson-client";
import landTopo from "world-atlas/land-110m.json";
import countriesTopo from "world-atlas/countries-110m.json";
import dayUrl from "../assets/earth-day.jpg";
import nightUrl from "../assets/earth-night.jpg";
import type { Layers, Sat } from "../data/types";
import { propAt } from "../orbit/prop";
import { NEMO, NEMO_ZONE_KM, type GroundTrack, type PlanVis } from "../orbit/plan";
import { SimClock } from "./clock";
import { DEG, gmstAt, localFromLatLon, sunDirScene } from "./geo";
import { buildLinks, type LinkSet } from "./mesh";
import { PropagationClient, type FrameMsg } from "./propagationClient";
import * as S from "./shaders";

THREE.ColorManagement.enabled = false;

export interface EngineCallbacks {
  onHover: (h: { idx: number; x: number; y: number } | null) => void;
  onSelect: (idx: number | null) => void;
  onStats: (s: { fps: number; visible: number; total: number; worker: boolean; computeMs: number; frames: number }) => void;
  onReady: () => void;
}

export interface Telemetry {
  lat: number;
  lon: number;
  altKm: number;
  speedKms: number;
  ok: boolean;
}

const COLORS: Record<Sat["status"], THREE.Color> = {
  operational: new THREE.Color("#3EF0FF"),
  unknown: new THREE.Color("#A99BD6"), // soft lavender: "status not reported"
  dead: new THREE.Color("#8EA2B8"),
  decaying: new THREE.Color("#FF6A3C"),
  debris: new THREE.Color("#9AABBC"),
};
// "unknown" reuses shader class 1 (the quiet retired look) with its own colour attribute — no shader change.
const CLASS_OF: Record<string, number> = { operational: 0, unknown: 1, dead: 1, decaying: 2, debris: 3 };
const EMBER = new THREE.Color("#FB7A3C");

interface Frame {
  t: number;
  pos: Float32Array;
  vel: Float32Array;
}

function mkMat(vert: string, frag: string, uniforms: Record<string, THREE.IUniform>, opts: Partial<THREE.ShaderMaterialParameters> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: vert,
    fragmentShader: frag,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    ...opts,
  });
}

/** circle of angular radius `ang` around a lat/lon centre, in Earth-local coordinates */
function circleOnSphere(lat: number, lon: number, ang: number, n: number, r: number): Float32Array {
  const c = localFromLatLon(lat, lon, 1);
  let e1 = new THREE.Vector3().crossVectors(c, new THREE.Vector3(0, 1, 0));
  if (e1.lengthSq() < 1e-6) e1 = new THREE.Vector3(1, 0, 0);
  e1.normalize();
  const e2 = new THREE.Vector3().crossVectors(c, e1).normalize();
  const out = new Float32Array((n + 1) * 3);
  for (let i = 0; i <= n; i++) {
    const th = (i / n) * Math.PI * 2;
    const v = c.clone().multiplyScalar(Math.cos(ang)).addScaledVector(e1, Math.sin(ang) * Math.cos(th)).addScaledVector(e2, Math.sin(ang) * Math.sin(th)).multiplyScalar(r);
    out.set([v.x, v.y, v.z], i * 3);
  }
  return out;
}

function ringInPlane(radius: number, normal: THREE.Vector3, n: number): Float32Array {
  let e1 = new THREE.Vector3().crossVectors(normal, new THREE.Vector3(0, 1, 0));
  if (e1.lengthSq() < 1e-6) e1 = new THREE.Vector3(1, 0, 0);
  e1.normalize();
  const e2 = new THREE.Vector3().crossVectors(normal, e1).normalize();
  const out = new Float32Array((n + 1) * 3);
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const v = e1.clone().multiplyScalar(Math.cos(a) * radius).addScaledVector(e2, Math.sin(a) * radius);
    out.set([v.x, v.y, v.z], i * 3);
  }
  return out;
}

function lineFrom(points: Float32Array, mat: THREE.ShaderMaterial, attrName: "aU" | "aA", fn: (u: number) => number): THREE.Line {
  const n = points.length / 3;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(points, 3));
  const a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = fn(i / (n - 1));
  g.setAttribute(attrName, new THREE.BufferAttribute(a, 1));
  const l = new THREE.Line(g, mat);
  l.frustumCulled = false;
  return l;
}

/** glowing tube along a polyline (ember trails & transfer arcs) */
function tubeGeometry(points: Float32Array, radius: number, radial = 6): THREE.BufferGeometry {
  const n = points.length / 3;
  const pos = new Float32Array(n * radial * 3);
  const nor = new Float32Array(n * radial * 3);
  const au = new Float32Array(n * radial);
  const P = (i: number) => new THREE.Vector3(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);
  const t = new THREE.Vector3(), rad = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), nn = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const p = P(i);
    t.copy(P(Math.min(n - 1, i + 1))).sub(P(Math.max(0, i - 1))).normalize();
    rad.copy(p).normalize();
    side.crossVectors(t, rad);
    if (side.lengthSq() < 1e-8) side.crossVectors(t, new THREE.Vector3(0, 1, 0));
    side.normalize();
    up.crossVectors(side, t).normalize();
    for (let j = 0; j < radial; j++) {
      const th = (j / radial) * Math.PI * 2;
      nn.copy(side).multiplyScalar(Math.cos(th)).addScaledVector(up, Math.sin(th));
      const o = (i * radial + j) * 3;
      pos[o] = p.x + nn.x * radius;
      pos[o + 1] = p.y + nn.y * radius;
      pos[o + 2] = p.z + nn.z * radius;
      nor[o] = nn.x;
      nor[o + 1] = nn.y;
      nor[o + 2] = nn.z;
      au[i * radial + j] = i / Math.max(1, n - 1);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + ((j + 1) % radial), c = (i + 1) * radial + j, d = (i + 1) * radial + ((j + 1) % radial);
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("aU", new THREE.BufferAttribute(au, 1));
  g.setIndex(idx);
  return g;
}

function disposeObj(o: THREE.Object3D | null): void {
  if (!o) return;
  o.parent?.remove(o);
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    m.geometry?.dispose?.();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose?.();
  });
}

function canvasTex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class OrbitaEngine {
  private cb: EngineCallbacks;
  private clock: SimClock;
  private el: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 0.01, 800);
  private width = 1;
  private height = 1;
  private pr = 1;
  private raf = 0;
  private lastT = 0;
  private uTime = 0;
  private disposed = false;
  private ro: ResizeObserver;

  // scene objects
  private earth = new THREE.Group();
  private earthMat!: THREE.ShaderMaterial;
  private cloudMat!: THREE.ShaderMaterial;
  private cloudMesh!: THREE.Mesh;
  private atmoMat!: THREE.ShaderMaterial;
  private dayTex!: THREE.Texture;
  private nightTex!: THREE.Texture;
  private maskTex!: THREE.Texture;
  private borders!: THREE.LineSegments;
  private nemoGroup = new THREE.Group();
  private ringsGroup = new THREE.Group();
  private termLine!: THREE.LineLoop;
  private sunSprite!: THREE.Sprite;
  private sunDir = new THREE.Vector3(1, 0, 0);
  private dashMats: THREE.ShaderMaterial[] = [];

  // satellites
  private sats: Sat[] = [];
  private points: THREE.Points | null = null;
  private satMat!: THREE.ShaderMaterial;
  private posArr = new Float32Array(0);
  private velArr = new Float32Array(0);
  private visArr = new Float32Array(0);
  private markArr = new Float32Array(0);
  private hiArr = new Float32Array(0);
  private visMask: Uint8Array = new Uint8Array(0);
  private geo: THREE.BufferGeometry | null = null;
  private focusGroupOn = false;
  private velTick = 0;
  private reduced = false;
  private client = new PropagationClient();
  private frames: Frame[] = [];
  private lastReqT = 0;
  private lastClockVer = -1;
  private lastRate = 1;
  private everFrame = false;
  private recCache = new Map<number, SatRec>();

  // links / selection
  private links: LinkSet | null = null;
  private linkMesh: THREE.LineSegments | null = null;
  private linkPos = new Float32Array(0);
  private meshOn = false;
  private selIdx = -1;
  private hoverIdx = -1;
  private selRec: SatRec | null = null;
  private follow = true;
  private focus = 0;
  private selTime = 0;
  private orbitLine: THREE.Line | null = null;
  private orbitMat!: THREE.ShaderMaterial;
  private orbitT0 = 0;
  private orbitP = 1;
  private beam!: THREE.Line;
  private beamMat!: THREE.ShaderMaterial;
  private ping!: THREE.Mesh;
  private selReticle!: THREE.Points;
  private hoverReticle!: THREE.Points;
  private webLines!: THREE.LineSegments;
  private webIdx: number[] = [];
  private webCands: number[] = [];
  private webTimer = 0;
  private selPos = new THREE.Vector3();
  private prevSelDir = new THREE.Vector3();
  private selVel = new THREE.Vector3(1, 0, 0);

  // visuals for planner / corridor
  private planGroup = new THREE.Group();
  private corridorGroup = new THREE.Group();
  private tubeMats: THREE.ShaderMaterial[] = [];
  private planPings: THREE.Mesh[] = [];

  // deep-space backdrop (gentle parallax) + famous-object labels
  private skyGroup = new THREE.Group();
  private labelLayer: HTMLDivElement | null = null;
  private famous: { idx: number; name: string; rank: number; el: HTMLDivElement }[] = [];
  private tmpM2 = new THREE.Matrix4();
  private tmpV = new THREE.Vector3();

  // one-constellation network (off until a constellation is focused)
  private activeFamily: string | null = null;
  private drawIn = 1;
  private drawTarget = 1;
  private ribbon: THREE.Mesh | null = null;
  private ribbonMat: THREE.ShaderMaterial | null = null;
  private ribbonStart = new Float32Array(0);
  private ribbonEnd = new Float32Array(0);
  private ribbonMap: number[] = [];
  private familyRings: THREE.LineSegments | null = null;
  private familyRingMat: THREE.ShaderMaterial | null = null;

  // camera rig
  private camTarget = new THREE.Vector3();
  private goalTarget = new THREE.Vector3();
  private viewOff = new THREE.Vector3(0, 0.6, 3.4);
  private goalOff = new THREE.Vector3(0, 0.6, 3.4);
  private dragging = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private downAt = { x: 0, y: 0, t: 0 };
  private pinch = 0;
  private pointer = { x: -1, y: -1, inside: false, dirty: false };
  private tmpM = new THREE.Matrix4();

  // stats
  private fpsAcc = { n: 0, t: 0 };
  private statT = 0;

  constructor(el: HTMLElement, clock: SimClock, cb: EngineCallbacks) {
    this.el = el;
    this.clock = clock;
    this.cb = cb;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.pr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pr);
    this.reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    this.renderer.setClearColor(0x02040c, 1);
    const cv = this.renderer.domElement;
    cv.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none;";
    el.appendChild(cv);

    this.scene.add(this.skyGroup);
    this.buildStars();
    this.buildEarth();
    this.buildLabelLayer();
    this.buildOverlays();
    this.buildSelectionObjects();
    this.scene.add(this.earth, this.planGroup, this.ringsGroup);
    this.earth.add(this.corridorGroup);

    // initial camera: look at Africa / Atlantic so the geodesy is easy to eyeball
    const startDir = localFromLatLon(12, 18, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), gmstAt(clock.now()));
    this.viewOff.copy(startDir).multiplyScalar(3.32).add(new THREE.Vector3(0, 0.22, 0));
    this.goalOff.copy(this.viewOff);

    this.client.onFrame = (f) => this.onWorkerFrame(f);
    this.client.onReady = () => this.cb.onReady();

    cv.addEventListener("pointerdown", this.onDown);
    cv.addEventListener("pointermove", this.onMove);
    cv.addEventListener("pointerup", this.onUp);
    cv.addEventListener("pointercancel", this.onUp);
    cv.addEventListener("pointerleave", this.onLeave);
    cv.addEventListener("wheel", this.onWheel, { passive: false });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    this.resize();
    this.raf = requestAnimationFrame(this.tick);
  }

  /* ------------------------------------------------------------------ scene construction */
  private buildStars(): void {
    const N = 16000;
    const pos = new Float32Array(N * 3), size = new Float32Array(N), col = new Float32Array(N * 3);
    const R = 300;
    let seed = 1337;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    // galactic plane (tilted great circle) for a faint Milky-Way concentration
    const gp = new THREE.Vector3(0.2, 0.9, 0.38).normalize();
    const e1 = new THREE.Vector3().crossVectors(gp, new THREE.Vector3(0, 0, 1)).normalize();
    const e2 = new THREE.Vector3().crossVectors(gp, e1);
    for (let i = 0; i < N; i++) {
      const band = i > 6500;
      let v: THREE.Vector3;
      if (band) {
        const a = rnd() * Math.PI * 2;
        const lat = (rnd() + rnd() + rnd() - 1.5) * 0.28;
        v = e1.clone().multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a)).multiplyScalar(Math.cos(lat)).addScaledVector(gp, Math.sin(lat));
      } else {
        const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
        v = new THREE.Vector3(r * Math.cos(a), z, r * Math.sin(a));
      }
      pos.set([v.x * R, v.y * R, v.z * R], i * 3);
      // magnitude distribution: many faint, very few bright
      const m = Math.pow(rnd(), band ? 5.5 : 7.5);
      size[i] = band ? 0.8 + m * 1.6 : 0.9 + m * 3.4;
      const t = rnd();
      const c = t < 0.2 ? [0.62, 0.74, 1.0] : t < 0.75 ? [0.95, 0.96, 1.0] : [1.0, 0.82, 0.62];
      const k = band ? 0.7 : 1;
      col.set([c[0] * k, c[1] * k, c[2] * k], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    const m = mkMat(S.starVert, S.starFrag, { uPR: { value: this.pr } }, { depthTest: false });
    const p = new THREE.Points(g, m);
    p.renderOrder = -10;
    p.frustumCulled = false;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(260, 32, 20), new THREE.ShaderMaterial({
      vertexShader: S.skyVert,
      fragmentShader: S.skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
    }));
    sky.renderOrder = -20;
    this.skyGroup.add(sky, p);
  }

  private landMaskCanvases(): { mask: HTMLCanvasElement; day: HTMLCanvasElement } {
    const W = 2048, H = 1024;
    const mk = () => {
      const c = document.createElement("canvas");
      c.width = W;
      c.height = H;
      return c;
    };
    const mask = mk(), day = mk();
    const mctx = mask.getContext("2d")!, dctx = day.getContext("2d")!;
    mctx.fillStyle = "#fff";
    mctx.fillRect(0, 0, W, H);
    const g = dctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0b2a4d");
    g.addColorStop(0.5, "#0a3f73");
    g.addColorStop(1, "#0b2a4d");
    dctx.fillStyle = g;
    dctx.fillRect(0, 0, W, H);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const land = feature(landTopo as any, (landTopo as any).objects.land) as any;
    const draw = (ctx: CanvasRenderingContext2D, fill: string) => {
      ctx.fillStyle = fill;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const f of land.features as any[]) {
        const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
        for (const poly of polys) {
          ctx.beginPath();
          for (const ring of poly) {
            ring.forEach(([lon, lat]: number[], i: number) => {
              const x = ((lon + 180) / 360) * W, y = ((90 - lat) / 180) * H;
              if (i === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            });
            ctx.closePath();
          }
          ctx.fill("evenodd");
        }
      }
    };
    draw(mctx, "#000");
    draw(dctx, "#3d6b45");
    return { mask, day };
  }

  private buildEarth(): void {
    const { mask, day } = this.landMaskCanvases();
    this.maskTex = canvasTex(mask);
    this.dayTex = canvasTex(day); // procedural placeholder — never a black sphere
    const black = document.createElement("canvas");
    black.width = black.height = 2;
    black.getContext("2d")!.fillRect(0, 0, 2, 2);
    this.nightTex = canvasTex(black);

    const loader = new THREE.TextureLoader();
    const aniso = this.renderer.capabilities.getMaxAnisotropy();
    const load = (url: string, apply: (t: THREE.Texture) => void) =>
      loader.load(url, (t) => {
        t.colorSpace = THREE.NoColorSpace;
        t.anisotropy = aniso;
        t.generateMipmaps = true;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        apply(t);
      }, undefined, () => {/* keep procedural fallback */});
    load(dayUrl, (t) => {
      this.earthMat.uniforms.uDay.value = t;
      this.dayTex = t;
    });
    load(nightUrl, (t) => {
      this.earthMat.uniforms.uNight.value = t;
      this.nightTex = t;
    });

    this.earthMat = new THREE.ShaderMaterial({
      vertexShader: S.earthVert,
      fragmentShader: S.earthFrag,
      uniforms: {
        uDay: { value: this.dayTex },
        uNight: { value: this.nightTex },
        uMask: { value: this.maskTex },
        uSun: { value: this.sunDir },
        uTerm: { value: 1 },
      },
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), this.earthMat);
    sphere.renderOrder = 0;
    this.earth.add(sphere);

    this.cloudMat = mkMat(S.cloudVert, S.cloudFrag, { uSun: { value: this.sunDir }, uTerm: { value: 1 }, uTime: { value: 0 } }, { blending: THREE.NormalBlending });
    this.cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(1.0075, 96, 72), this.cloudMat);
    this.cloudMesh.renderOrder = 2;
    this.earth.add(this.cloudMesh);

    this.atmoMat = mkMat(S.atmoVert, S.atmoFrag, { uSun: { value: this.sunDir }, uTerm: { value: 1 } }, { side: THREE.BackSide, depthTest: true });
    const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.22, 96, 72), this.atmoMat);
    atmo.renderOrder = 3;
    this.scene.add(atmo);

    // political borders + coastlines: a geographic ground-truth overlay
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ct = countriesTopo as any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ml = topoMesh(ct, ct.objects.countries) as any;
    const verts: number[] = [];
    const v = new THREE.Vector3();
    for (const line of ml.coordinates as number[][][]) {
      for (let i = 0; i + 1 < line.length; i++) {
        const [x0, y0] = line[i], [x1, y1] = line[i + 1];
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / 2));
        for (let k = 0; k < steps; k++) {
          const a = k / steps, b = (k + 1) / steps;
          localFromLatLon(y0 + (y1 - y0) * a, x0 + (x1 - x0) * a, 1.0016, v);
          verts.push(v.x, v.y, v.z);
          localFromLatLon(y0 + (y1 - y0) * b, x0 + (x1 - x0) * b, 1.0016, v);
          verts.push(v.x, v.y, v.z);
        }
      }
    }
    const bg = new THREE.BufferGeometry();
    bg.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    this.borders = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ color: 0xd5ecff, transparent: true, opacity: 0.32, depthWrite: false }));
    this.borders.renderOrder = 1;
    this.earth.add(this.borders);
  }

  private dashMat(color: THREE.Color, dashes: number, opacity: number): THREE.ShaderMaterial {
    const m = mkMat(S.dashVert, S.dashFrag, { uColor: { value: color }, uTime: { value: 0 }, uOpacity: { value: opacity }, uDashes: { value: dashes } });
    this.dashMats.push(m);
    return m;
  }

  private buildOverlays(): void {
    // Point Nemo exclusion zone (ground-fixed)
    const zone = lineFrom(circleOnSphere(NEMO.lat, NEMO.lon, NEMO_ZONE_KM / 6371, 180, 1.003), this.dashMat(EMBER, 90, 0.9), "aU", (u) => u);
    const cross = new THREE.Group();
    const c = localFromLatLon(NEMO.lat, NEMO.lon, 1.004);
    const n = c.clone().normalize();
    const e1 = new THREE.Vector3().crossVectors(n, new THREE.Vector3(0, 1, 0)).normalize();
    const e2 = new THREE.Vector3().crossVectors(n, e1).normalize();
    const arm = 0.028;
    const cg = new THREE.BufferGeometry();
    cg.setAttribute("position", new THREE.Float32BufferAttribute([...c.clone().addScaledVector(e1, -arm), ...c.clone().addScaledVector(e1, arm), ...c.clone().addScaledVector(e2, -arm), ...c.clone().addScaledVector(e2, arm)], 3));
    cg.setAttribute("aA", new THREE.Float32BufferAttribute([1, 1, 1, 1], 1));
    const crossMat = mkMat(S.fadeVert, S.fadeFrag, { uColor: { value: EMBER }, uOpacity: { value: 1 } });
    cross.add(new THREE.LineSegments(cg, crossMat));
    this.nemoGroup.add(zone, cross);
    const nemoPing = this.makePing(EMBER, 0.14);
    nemoPing.position.copy(localFromLatLon(NEMO.lat, NEMO.lon, 1.003));
    nemoPing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    this.nemoGroup.add(nemoPing);
    this.earth.add(this.nemoGroup);

    // reference regime rings in the equatorial plane (inertial)
    const ringMat = (op: number) => mkMat(S.fadeVert, S.fadeFrag, { uColor: { value: new THREE.Color("#5b7fa8") }, uOpacity: { value: op } });
    const radii: [number, number][] = [[1 + 2000 / 6371, 0.38], [1 + 20200 / 6371, 0.32], [1 + 35786 / 6371, 0.5]];
    for (const [r, op] of radii) {
      const pts = ringInPlane(r, new THREE.Vector3(0, 1, 0), 256);
      this.ringsGroup.add(lineFrom(pts, ringMat(op), "aA", () => 1));
    }

    // terminator great circle
    const tp = ringInPlane(1.003, new THREE.Vector3(0, 1, 0), 256);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute("position", new THREE.BufferAttribute(tp.slice(0, 256 * 3), 3));
    this.termLine = new THREE.LineLoop(tg, new THREE.LineBasicMaterial({ color: 0xf2b16b, transparent: true, opacity: 0.22, depthWrite: false }));
    this.scene.add(this.termLine);

    // sun glare
    const cv = document.createElement("canvas");
    cv.width = cv.height = 128;
    const x = cv.getContext("2d")!;
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,248,230,1)");
    g.addColorStop(0.08, "rgba(255,236,200,0.65)");
    g.addColorStop(0.3, "rgba(255,210,150,0.12)");
    g.addColorStop(1, "rgba(255,200,120,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, transparent: true }));
    this.sunSprite.scale.setScalar(70);
    this.sunSprite.renderOrder = -5;
    this.scene.add(this.sunSprite);
  }

  private makePing(color: THREE.Color, size: number): THREE.Mesh {
    const m = mkMat(S.pingVert, S.pingFrag, { uTime: { value: 0 }, uColor: { value: color }, uOpacity: { value: 1 } }, { side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size * 2, size * 2), m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    this.planPings.push(mesh);
    return mesh;
  }

  private makeReticle(color: THREE.Color, size: number, mode: number): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3));
    const m = mkMat(S.reticleVert, S.reticleFrag, { uSize: { value: size }, uPR: { value: this.pr }, uTime: { value: 0 }, uMode: { value: mode }, uColor: { value: color }, uOpacity: { value: 1 } }, { depthTest: false });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    p.renderOrder = 10;
    p.visible = false;
    return p;
  }

  private buildSelectionObjects(): void {
    this.orbitMat = mkMat(S.orbitVert, S.orbitFrag, { uColor: { value: new THREE.Color("#E0F2FE") }, uPhase: { value: 0 }, uOpacity: { value: 0.85 } });
    this.beamMat = mkMat(S.fadeVert, S.fadeFrag, { uColor: { value: new THREE.Color("#E0F7FF") }, uOpacity: { value: 0.9 } });
    const bg = new THREE.BufferGeometry();
    bg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3).setUsage(THREE.DynamicDrawUsage));
    bg.setAttribute("aA", new THREE.BufferAttribute(new Float32Array([0.1, 1]), 1));
    this.beam = new THREE.Line(bg, this.beamMat);
    this.beam.frustumCulled = false;
    this.beam.visible = false;
    this.beam.renderOrder = 6;
    this.scene.add(this.beam);

    this.ping = this.makePing(new THREE.Color("#BDEBFF"), 0.075);
    this.ping.visible = false;
    this.earth.add(this.ping);

    this.selReticle = this.makeReticle(new THREE.Color("#FFFFFF"), 58, 1);
    this.hoverReticle = this.makeReticle(new THREE.Color("#BAE6FD"), 26, 0);
    this.scene.add(this.selReticle, this.hoverReticle);

    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(8 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    wg.setAttribute("aA", new THREE.BufferAttribute(new Float32Array([0.7, 0.2, 0.7, 0.2, 0.7, 0.2, 0.7, 0.2]), 1));
    this.webLines = new THREE.LineSegments(wg, mkMat(S.fadeVert, S.fadeFrag, { uColor: { value: new THREE.Color("#7DD3FC") }, uOpacity: { value: 0.65 } }));
    this.webLines.frustumCulled = false;
    this.webLines.visible = false;
    this.webLines.renderOrder = 6;
    this.scene.add(this.webLines);
  }

  /* ------------------------------------------------------------------ catalogue */
  setCatalog(sats: Sat[]): void {
    const keepId = this.selIdx >= 0 ? this.sats[this.selIdx]?.id : -1;
    this.sats = sats;
    this.recCache.clear();
    const n = sats.length;
    if (this.points) {
      this.scene.remove(this.points);
      this.geo?.dispose();
    }
    this.posArr = new Float32Array(n * 3);
    this.velArr = new Float32Array(n * 3);
    this.visArr = new Float32Array(n).fill(1);
    this.markArr = new Float32Array(n);
    this.hiArr = new Float32Array(n);
    this.focusGroupOn = false;
    this.visMask = new Uint8Array(n).fill(1);
    const col = new Float32Array(n * 3), size = new Float32Array(n), cls = new Float32Array(n), phase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = sats[i];
      const c = COLORS[s.status];
      col.set([c.r, c.g, c.b], i * 3);
      let sz = 2.4;
      if (s.status === "operational") sz = s.family === "STARLINK" ? 3.15 : 3.75;
      if (s.status === "unknown") sz = 2.9;
      if (s.status === "dead") sz = 2.45;
      if (s.status === "decaying") sz = 4.15;
      if (s.status === "debris") sz = 1.32;
      if (s.rcs && s.rcs > 5 && s.status !== "debris") sz += Math.min(2.2, Math.log10(s.rcs) * 1.1);
      size[i] = sz;
      cls[i] = CLASS_OF[s.status] ?? 3;
      phase[i] = (Math.sin(i * 91.7) * 0.5 + 0.5);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aColor", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    g.setAttribute("aClass", new THREE.BufferAttribute(cls, 1));
    g.setAttribute("aPhase", new THREE.BufferAttribute(phase, 1));
    g.setAttribute("aVis", new THREE.BufferAttribute(this.visArr, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aMark", new THREE.BufferAttribute(this.markArr, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aHi", new THREE.BufferAttribute(this.hiArr, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aVel", new THREE.BufferAttribute(this.velArr, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    if (!this.satMat)
      this.satMat = mkMat(S.satVert, S.satFrag, { uTime: { value: 0 }, uPR: { value: this.pr }, uFocus: { value: 0 }, uScale: { value: 3.2 }, uMotion: { value: this.reduced ? 0 : 1 } }, { blending: THREE.NormalBlending });
    this.points = new THREE.Points(g, this.satMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    this.scene.add(this.points);

    // restart propagation pipeline
    this.frames = [];
    this.everFrame = false;
    this.lastClockVer = -1;
    const lines: string[] = [];
    for (const s of sats) lines.push(s.l1, s.l2);
    this.client.init(lines);

    // constellation topology (computed against "now")
    this.links = buildLinks(sats, this.clock.now());
    this.buildLinkMesh();
    this.buildFamous();
    if (this.activeFamily) {
      const fam = this.activeFamily;
      this.activeFamily = null;
      this.showConstellation(fam);
    }

    // keep selection if the object still exists
    this.hoverIdx = -1;
    if (keepId && keepId > 0) {
      const ni = sats.findIndex((s) => s.id === keepId);
      this.selIdx = -1;
      if (ni >= 0) this.select(ni, { fly: false });
      else this.cb.onSelect(null);
    } else this.selIdx = -1;
  }

  private buildLinkMesh(): void {
    if (this.linkMesh) {
      this.scene.remove(this.linkMesh);
      this.linkMesh.geometry.dispose();
      this.linkMesh = null;
    }
    if (!this.links || !this.links.seeds.length) return;
    const L = this.links.seeds.length;
    this.linkPos = new Float32Array(L * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.linkPos, 3).setUsage(THREE.DynamicDrawUsage));
    const aT = new Float32Array(L * 2), aS = new Float32Array(L * 2);
    for (let i = 0; i < L; i++) {
      aT[i * 2] = 0;
      aT[i * 2 + 1] = 1;
      aS[i * 2] = aS[i * 2 + 1] = this.links.seeds[i];
    }
    g.setAttribute("aT", new THREE.BufferAttribute(aT, 1));
    g.setAttribute("aSeed", new THREE.BufferAttribute(aS, 1));
    this.linkMesh = new THREE.LineSegments(g, mkMat(S.meshVert, S.meshFrag, {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color("#8BE7FF") },
      uHot: { value: 0 },
      uDraw: { value: 1 },
    }));
    this.linkMesh.frustumCulled = false;
    this.linkMesh.renderOrder = 5;
    this.linkMesh.visible = this.meshOn;
    this.scene.add(this.linkMesh);
  }

  meshStats(): Record<string, number> {
    return this.links?.perFamily ?? {};
  }

  /** Dim everything outside the mask to ~15%. Null restores. Does not hide objects. */
  setHighlight(mask: Uint8Array | null): void {
    const n = this.hiArr.length;
    let on = false;
    if (!mask) {
      this.hiArr.fill(0);
    } else {
      const m = Math.min(n, mask.length);
      for (let i = 0; i < m; i++) {
        const v = mask[i] ? 1 : 0;
        this.hiArr[i] = v;
        if (v) on = true;
      }
      for (let i = m; i < n; i++) this.hiArr[i] = 0;
    }
    this.focusGroupOn = on;
    if (this.geo) (this.geo.attributes.aHi as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Pull the camera back so a shell or ring reads around the Earth. */
  easeToDistance(dist: number): void {
    this.goalTarget.set(0, 0, 0);
    const dir = this.goalOff.clone();
    if (dir.lengthSq() < 1e-4) dir.set(0.32, 0.38, 0.87);
    this.goalOff.copy(dir.normalize().multiplyScalar(dist));
    this.selTime = performance.now();
  }

  /**
   * Show one constellation's orbit rings and glowing links. Null hides them.
   * The layer toggle can still show the full mesh when no constellation is focused.
   */
  showConstellation(family: string | null): void {
    if (family === this.activeFamily) return;
    this.activeFamily = family;
    this.drawIn = 0;
    this.drawTarget = family ? 1 : 0;
    this.rebuildRibbon();
    this.rebuildFamilyRings();
    if (this.linkMesh) {
      const mat = this.linkMesh.material as THREE.ShaderMaterial;
      mat.uniforms.uHot.value = family ? 1 : 0;
      this.linkMesh.visible = this.meshOn || !!family;
    }
  }

  private disposeRibbon(): void {
    if (this.ribbon) {
      this.scene.remove(this.ribbon);
      this.ribbon.geometry.dispose();
      this.ribbonMat?.dispose();
      this.ribbon = null;
      this.ribbonMat = null;
    }
    this.ribbonMap = [];
    this.ribbonStart = new Float32Array(0);
    this.ribbonEnd = new Float32Array(0);
  }

  private rebuildRibbon(): void {
    this.disposeRibbon();
    if (!this.activeFamily || !this.links) return;
    const fam = this.activeFamily;
    const pr = this.links.pairs;
    const L = pr.length / 2;
    const ids: number[] = [];
    for (let i = 0; i < L && ids.length < 6500; i++) {
      const a = pr[i * 2], b = pr[i * 2 + 1];
      if (this.sats[a]?.family === fam && this.sats[b]?.family === fam) ids.push(i);
    }
    if (!ids.length) return;
    this.ribbonMap = ids;
    const n = ids.length;
    this.ribbonStart = new Float32Array(n * 3);
    this.ribbonEnd = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    for (let i = 0; i < n; i++) seed[i] = this.links.seeds[ids[i]] ?? (i % 17) / 17;
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([
      0, -0.5, 0, 1, -0.5, 0, 1, 0.5, 0,
      0, -0.5, 0, 1, 0.5, 0, 0, 0.5, 0,
    ]), 3));
    geo.setAttribute("aStart", new THREE.InstancedBufferAttribute(this.ribbonStart, 3));
    geo.setAttribute("aEnd", new THREE.InstancedBufferAttribute(this.ribbonEnd, 3));
    geo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 1));
    geo.instanceCount = n;
    this.ribbonMat = mkMat(S.ribbonVert, S.ribbonFrag, {
      uTime: { value: 0 },
      uDraw: { value: 0 },
      uColor: { value: new THREE.Color("#7EE8FF") },
      uOpacity: { value: 0.95 },
      uWidth: { value: 3.4 },
      uRes: { value: new THREE.Vector2(this.width, this.height) },
    }, { depthTest: true, side: THREE.DoubleSide });
    this.ribbon = new THREE.Mesh(geo, this.ribbonMat);
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 5;
    this.scene.add(this.ribbon);
  }

  private rebuildFamilyRings(): void {
    if (this.familyRings) {
      this.scene.remove(this.familyRings);
      this.familyRings.geometry.dispose();
      this.familyRingMat?.dispose();
      this.familyRings = null;
      this.familyRingMat = null;
    }
    const fam = this.activeFamily;
    if (!fam) return;
    const members = this.sats.filter((s) => s.family === fam && s.kind === "PAY" && s.status !== "debris");
    if (members.length < 4) return;
    type Bin = { incl: number; raan: number; sma: number; n: number };
    const bins = new Map<string, Bin>();
    for (const s of members) {
      const key = `${Math.round(s.incl)}|${Math.round(s.raan / 7) * 7}|${Math.round(s.sma / 40)}`;
      const b = bins.get(key);
      if (b) { b.incl += s.incl; b.raan += s.raan; b.sma += s.sma; b.n++; }
      else bins.set(key, { incl: s.incl, raan: s.raan, sma: s.sma, n: 1 });
    }
    let top = [...bins.values()].filter((b) => b.n >= 3).sort((a, b) => b.n - a.n).slice(0, 40);
    if (!top.length) {
      const n = members.length;
      top = [{
        incl: members.reduce((t, s) => t + s.incl, 0),
        raan: members.reduce((t, s) => t + s.raan, 0),
        sma: members.reduce((t, s) => t + s.sma, 0),
        n,
      }];
    }
    const pos: number[] = [];
    const au: number[] = [];
    for (const b of top) {
      const incl = (b.incl / b.n) * Math.PI / 180;
      const raan = (b.raan / b.n) * Math.PI / 180;
      const nx = Math.sin(incl) * Math.sin(raan);
      const ny = -Math.sin(incl) * Math.cos(raan);
      const nz = Math.cos(incl);
      const normal = new THREE.Vector3(nx, nz, -ny).normalize();
      const pts = ringInPlane((b.sma / b.n) / 6371, normal, 96);
      const seg = pts.length / 3 - 1;
      for (let i = 0; i < seg; i++) {
        pos.push(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], pts[(i + 1) * 3], pts[(i + 1) * 3 + 1], pts[(i + 1) * 3 + 2]);
        au.push(i / seg, (i + 1) / seg);
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aU", new THREE.Float32BufferAttribute(au, 1));
    this.familyRingMat = mkMat(S.orbitVert, S.orbitFrag, {
      uColor: { value: new THREE.Color("#9AE7FF") },
      uPhase: { value: 0 },
      uOpacity: { value: 0 },
    });
    this.familyRings = new THREE.LineSegments(g, this.familyRingMat);
    this.familyRings.frustumCulled = false;
    this.familyRings.renderOrder = 4;
    this.scene.add(this.familyRings);
  }

  private buildLabelLayer(): void {
    if (document.getElementById("orbita-label-style") == null) {
      const st = document.createElement("style");
      st.id = "orbita-label-style";
      st.textContent = `.orb-lab{position:absolute;left:0;top:0;display:flex;align-items:center;gap:6px;padding:4px 9px 4px 5px;border-radius:999px;background:rgba(5,10,18,.72);border:1px solid rgba(126,232,255,.4);color:#eaf8ff;font:500 12px/1.2 "Space Grotesk",Inter,system-ui,sans-serif;white-space:nowrap;pointer-events:none;box-shadow:0 0 16px rgba(62,240,255,.18);will-change:transform,opacity}.orb-lab svg{width:14px;height:14px;flex:none}`;
      document.head.appendChild(st);
    }
    this.labelLayer = document.createElement("div");
    this.labelLayer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:4;";
    this.el.appendChild(this.labelLayer);
  }

  private iconSvg(kind: string): string {
    if (kind === "station") return `<svg viewBox="0 0 24 24" fill="none" stroke="#7EE8FF" stroke-width="1.8"><rect x="3" y="10" width="18" height="4" rx="1"/><path d="M12 10V6M8 6h8M7 14v3M17 14v3"/></svg>`;
    if (kind === "scope") return `<svg viewBox="0 0 24 24" fill="none" stroke="#7EE8FF" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/></svg>`;
    if (kind === "nav") return `<svg viewBox="0 0 24 24" fill="none" stroke="#7EE8FF" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><path d="M12 5v14M5 12h14"/></svg>`;
    return `<svg viewBox="0 0 24 24" fill="#7EE8FF"><circle cx="6.5" cy="14" r="2"/><circle cx="12" cy="8" r="2.3"/><circle cx="17.5" cy="15" r="1.7"/></svg>`;
  }

  private buildFamous(): void {
    if (!this.labelLayer) return;
    for (const f of this.famous) f.el.remove();
    this.famous = [];
    const add = (idx: number, name: string, icon: string, rank: number) => {
      if (idx < 0 || this.famous.some((f) => f.idx === idx)) return;
      const el = document.createElement("div");
      el.className = "orb-lab";
      el.innerHTML = `${this.iconSvg(icon)}<span>${name}</span>`;
      el.style.opacity = "0";
      this.labelLayer!.appendChild(el);
      this.famous.push({ idx, name, rank, el });
    };
    const byId = (id: number) => this.sats.findIndex((s) => s.id === id);
    const byName = (rx: RegExp) => this.sats.findIndex((s) => rx.test(s.name.toUpperCase()));
    add(byId(25544) >= 0 ? byId(25544) : byName(/ISS \(ZARYA\)/), "ISS", "station", 0);
    add(byId(20580) >= 0 ? byId(20580) : byName(/\bHST\b|HUBBLE/), "Hubble", "scope", 1);
    add(byId(48274) >= 0 ? byId(48274) : byName(/TIANHE|CSS \(TIANHE\)/), "Tiangong", "station", 2);
    const rep = (family: string, label: string, icon: string, rank: number) => {
      const members = this.sats.filter((s) => s.family === family && s.status === "operational" && s.kind === "PAY");
      if (!members.length) return;
      add(members[Math.floor(members.length / 2)].idx, label, icon, rank);
    };
    rep("STARLINK", "Starlink", "swarm", 3);
    rep("GPS", "GPS", "nav", 4);
    rep("ONEWEB", "OneWeb", "swarm", 5);
    this.famous.sort((a, b) => a.rank - b.rank);
  }

  private behindEarth(x: number, y: number, z: number): boolean {
    const C = this.camera.position;
    const ddx = x - C.x, ddy = y - C.y, ddz = z - C.z;
    const a = ddx * ddx + ddy * ddy + ddz * ddz;
    const b = 2 * (C.x * ddx + C.y * ddy + C.z * ddz);
    const c = C.lengthSq() - 0.992;
    const disc = b * b - 4 * a * c;
    if (disc <= 0) return false;
    const t1 = (-b - Math.sqrt(disc)) / (2 * a);
    return t1 > 0.02 && t1 < 0.98;
  }

  private updateLabels(): void {
    if (!this.famous.length || !this.everFrame) return;
    const e = this.tmpM2.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
    const placed: { x: number; y: number }[] = [];
    const camR = this.camera.position.length();
    for (const f of this.famous) {
      const o = f.idx * 3;
      const x = this.posArr[o], y = this.posArr[o + 1], z = this.posArr[o + 2];
      const hide = () => { if (f.el.style.opacity !== "0") f.el.style.opacity = "0"; };
      if (!x && !y && !z) { hide(); continue; }
      const cw = x * e[3] + y * e[7] + z * e[11] + e[15];
      if (cw <= 0.05 || this.behindEarth(x, y, z)) { hide(); continue; }
      let sx = ((x * e[0] + y * e[4] + z * e[8] + e[12]) / cw * 0.5 + 0.5) * this.width;
      let sy = (1 - ((x * e[1] + y * e[5] + z * e[9] + e[13]) / cw * 0.5 + 0.5)) * this.height;
      if (sx < 8 || sy < 8 || sx > this.width - 8 || sy > this.height - 8) { hide(); continue; }
      const dist = this.camera.position.distanceTo(this.tmpV.set(x, y, z));
      let fade = Math.min(1, Math.max(0, 1.28 - dist / (camR + 1.6)));
      const hi = this.hiArr[f.idx] > 0.5 || f.idx === this.selIdx;
      if (this.focus > 0.25 && !hi) fade *= 0.2;
      if (fade < 0.08) { hide(); continue; }
      let bumped = false;
      for (const p of placed) {
        if (Math.hypot(p.x - sx, p.y - sy) < 86) {
          if (!bumped) { sy -= 26; bumped = true; }
          else { fade = 0; break; }
        }
      }
      if (fade < 0.08) { hide(); continue; }
      placed.push({ x: sx, y: sy });
      f.el.style.opacity = fade.toFixed(3);
      f.el.style.transform = `translate(${sx}px, ${sy}px) translate(-18%, -150%)`;
    }
  }

  setVisibility(mask: Uint8Array): void {
    this.visMask = mask;
    for (let i = 0; i < mask.length; i++) this.visArr[i] = mask[i];
    if (this.geo) (this.geo.attributes.aVis as THREE.BufferAttribute).needsUpdate = true;
  }

  setLayers(l: Layers): void {
    this.earthMat.uniforms.uTerm.value = l.terminator ? 1 : 0;
    this.cloudMat.uniforms.uTerm.value = l.terminator ? 1 : 0;
    this.atmoMat.uniforms.uTerm.value = l.terminator ? 1 : 0;
    this.termLine.visible = l.terminator;
    this.meshOn = l.mesh;
    if (this.linkMesh) this.linkMesh.visible = l.mesh || !!this.activeFamily;
    this.ringsGroup.visible = l.rings;
    this.nemoGroup.visible = l.nemo || this.planGroup.children.length > 0;
    this.borders.visible = l.borders;
  }

  /* ------------------------------------------------------------------ worker frames */
  private onWorkerFrame(f: FrameMsg): void {
    this.frames.push({ t: f.t, pos: f.pos, vel: f.vel });
    this.frames.sort((a, b) => a.t - b.t);
    if (!this.everFrame) this.everFrame = true;
  }

  private pump(simMs: number): void {
    if (!this.client.ready) return;
    const ver = this.clock.version;
    const rate = Math.abs(this.clock.rate);
    if (ver !== this.lastClockVer || (rate !== this.lastRate && rate > 0)) {
      this.lastClockVer = ver;
      this.lastRate = rate;
      this.frames = [];
      this.lastReqT = 0;
    }
    const H = Math.min(300000, Math.max(30000, rate * 1000));
    if (this.lastReqT === 0) {
      if (this.client.request(simMs)) this.lastReqT = simMs;
      return;
    }
    if (this.lastReqT < simMs + 1.6 * H) {
      if (this.client.request(this.lastReqT + H)) this.lastReqT += H;
    }
    while (this.frames.length > 2 && this.frames[1].t <= simMs) this.frames.shift();
  }

  private interpolate(simMs: number): void {
    const f = this.frames;
    if (!f.length) return;
    const out = this.posArr;
    const n = out.length / 3;
    const a = f[0];
    const b = f[1];
    if (!b || simMs >= b.t || simMs < a.t) {
      const base = !b || simMs < a.t ? a : f[f.length - 1];
      const dt = Math.max(-600, Math.min(600, (simMs - base.t) / 1000));
      for (let i = 0; i < n * 3; i++) out[i] = base.pos[i] + base.vel[i] * dt;
      for (let i = 0; i < n; i++) if (base.pos[i * 3] === 0 && base.pos[i * 3 + 1] === 0 && base.pos[i * 3 + 2] === 0) out[i * 3] = out[i * 3 + 1] = out[i * 3 + 2] = 0;
    } else {
      const span = b.t - a.t;
      const s = (simMs - a.t) / span, h = span / 1000;
      const s2 = s * s, s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1, h10 = (s3 - 2 * s2 + s) * h, h01 = -2 * s3 + 3 * s2, h11 = (s3 - s2) * h;
      const pa = a.pos, va = a.vel, pb = b.pos, vb = b.vel;
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        if ((pa[o] === 0 && pa[o + 1] === 0 && pa[o + 2] === 0) || (pb[o] === 0 && pb[o + 1] === 0 && pb[o + 2] === 0)) {
          out[o] = out[o + 1] = out[o + 2] = 0;
          continue;
        }
        out[o] = h00 * pa[o] + h10 * va[o] + h01 * pb[o] + h11 * vb[o];
        out[o + 1] = h00 * pa[o + 1] + h10 * va[o + 1] + h01 * pb[o + 1] + h11 * vb[o + 1];
        out[o + 2] = h00 * pa[o + 2] + h10 * va[o + 2] + h01 * pb[o + 2] + h11 * vb[o + 2];
      }
    }
    this.writeVel();
  }

  /** Trail direction changes slowly — upload velocity every few frames, not every one. */
  private writeVel(): void {
    this.velTick++;
    if (this.velTick % 8 !== 0 || !this.frames.length || !this.geo) return;
    const src = this.frames[0].vel;
    const n = Math.min(src.length, this.velArr.length);
    this.velArr.set(src.subarray(0, n));
    (this.geo.attributes.aVel as THREE.BufferAttribute).needsUpdate = true;
  }

  private recOf(idx: number): SatRec | null {
    let r = this.recCache.get(idx);
    if (!r) {
      const s = this.sats[idx];
      if (!s) return null;
      try {
        r = twoline2satrec(s.l1, s.l2);
      } catch {
        return null;
      }
      this.recCache.set(idx, r);
    }
    return r;
  }

  getTelemetry(idx: number): Telemetry | null {
    const rec = this.recOf(idx);
    if (!rec) return null;
    const t = this.clock.now();
    const pv = propAt(rec, t);
    if (!pv) return { lat: 0, lon: 0, altKm: 0, speedKms: 0, ok: false };
    const g = eciToGeodetic(pv.position, gmstAt(t));
    return {
      lat: g.latitude / DEG,
      lon: ((g.longitude / DEG + 540) % 360) - 180,
      altKm: g.height,
      speedKms: Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z),
      ok: true,
    };
  }

  /* ------------------------------------------------------------------ selection */
  select(idx: number | null, opts: { fly?: boolean } = {}): void {
    const fly = opts.fly ?? true;
    const hadSelection = this.selIdx >= 0;
    if (idx === null && !hadSelection) return; // nothing to clear (also guards the pre-first-frame call)
    if (this.selIdx >= 0 && this.selIdx < this.markArr.length) this.markArr[this.selIdx] = 0;
    for (const w of this.webIdx) this.markArr[w] = 0;
    this.webIdx = [];
    disposeObj(this.orbitLine);
    this.orbitLine = null;
    if (idx === null || idx < 0 || !this.sats[idx]) {
      this.selIdx = -1;
      this.selRec = null;
      this.beam.visible = false;
      this.ping.visible = false;
      this.selReticle.visible = false;
      this.webLines.visible = false;
      if (this.geo) (this.geo.attributes.aMark as THREE.BufferAttribute).needsUpdate = true;
      // pull back to an Earth-centred view
      this.goalTarget.set(0, 0, 0);
      const cp = this.camera.position.clone();
      if (cp.lengthSq() > 1e-6) this.goalOff.copy(cp.setLength(Math.max(cp.length(), 3.2)));
      return;
    }
    this.selIdx = idx;
    this.selRec = this.recOf(idx);
    this.markArr[idx] = 1;
    this.selTime = performance.now();
    this.hoverIdx = -1;
    this.hoverReticle.visible = false;
    this.buildOrbit(this.clock.now());
    this.computeWebCandidates();
    this.webTimer = 0;
    this.updateWeb();
    if (this.geo) (this.geo.attributes.aMark as THREE.BufferAttribute).needsUpdate = true;
    this.prevSelDir.set(0, 0, 0);
    if (fly) this.flyToSelected();
    else this.prevSelDir.set(0, 0, 0);
  }

  setFollow(f: boolean): void {
    if (this.follow === f) return;
    this.follow = f;
    if (this.selIdx < 0) return;
    // follow ON  → cinematic lock to the satellite
    // follow OFF → release: glide out to an Earth-centred view of the satellite's sub-point
    this.selTime = performance.now();
    this.flyToSelected();
  }

  private selState(simMs: number): { p: THREE.Vector3; v: THREE.Vector3 } | null {
    if (!this.selRec) return null;
    const pv = propAt(this.selRec, simMs);
    if (!pv) return null;
    return {
      p: new THREE.Vector3(pv.position.x, pv.position.z, -pv.position.y).divideScalar(6371),
      v: new THREE.Vector3(pv.velocity.x, pv.velocity.z, -pv.velocity.y),
    };
  }

  flyToSelected(): void {
    const st = this.selState(this.clock.now());
    if (!st) return;
    const r = st.p.length();
    const sHat = st.p.clone().normalize();
    const tHat = st.v.clone().normalize();
    if (this.follow) {
      const side = new THREE.Vector3().crossVectors(sHat, tHat).normalize();
      this.goalTarget.copy(st.p);
      if (r > 1.5) {
        // MEO / GEO / HEO: camera sits just outside the satellite so the Earth disc stays framed behind it
        const d = Math.min(7, 0.9 + 0.55 * (r - 1));
        const b = 0.32;
        this.goalOff.copy(sHat).multiplyScalar(Math.cos(b) * d).addScaledVector(tHat, -Math.sin(b) * d).addScaledVector(side, 0.05 * d);
      } else {
        // LEO: sit behind and above the satellite so Earth's curved horizon sweeps beneath it
        const d = Math.min(4.5, Math.max(0.28, 0.3 + 0.35 * (r - 1)));
        const beta = 0.4;
        this.goalOff.copy(tHat).multiplyScalar(-Math.cos(beta) * d).addScaledVector(sHat, Math.sin(beta) * d).addScaledVector(side, 0.14 * d);
      }
      this.prevSelDir.copy(sHat);
    } else {
      this.goalTarget.set(0, 0, 0);
      this.goalOff.copy(sHat).multiplyScalar(Math.max(2.3, r + 1.1)).add(new THREE.Vector3(0, 0.25, 0));
    }
  }

  flyHome(): void {
    this.goalTarget.set(0, 0, 0);
    const dir = this.camera.position.clone();
    if (dir.lengthSq() < 1e-4) dir.set(0.3, 0.4, 1);
    this.goalOff.copy(dir.setLength(3.32));
    this.selTime = performance.now();
  }

  flyToLatLon(lat: number, lon: number): void {
    const d = localFromLatLon(lat, lon, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), gmstAt(this.clock.now()));
    this.goalTarget.set(0, 0, 0);
    this.goalOff.copy(d).multiplyScalar(2.6);
  }

  private buildOrbit(simMs: number): void {
    const s = this.sats[this.selIdx];
    if (!s || !this.selRec) return;
    disposeObj(this.orbitLine);
    const P = Math.max(5, s.periodMin) * 60000;
    const N = s.ecc > 0.3 ? 480 : 260;
    const pts = new Float32Array((N + 1) * 3);
    let ok = 0;
    for (let k = 0; k <= N; k++) {
      const pv = propAt(this.selRec, simMs + (k / N) * P);
      if (!pv) continue;
      pts.set([pv.position.x / 6371, pv.position.z / 6371, -pv.position.y / 6371], k * 3);
      ok++;
    }
    if (ok < 8) return;
    this.orbitLine = lineFrom(pts, this.orbitMat, "aU", (u) => u);
    this.orbitLine.renderOrder = 6;
    this.scene.add(this.orbitLine);
    this.orbitT0 = simMs;
    this.orbitP = P;
  }

  private computeWebCandidates(): void {
    const s = this.sats[this.selIdx];
    this.webCands = [];
    if (!s) return;
    const generic = new Set(["COSMOS", "USA", "OTHER", "CZ", "SL", "OBJECT", "UNKNOWN"]);
    let famCount = 0;
    for (const t of this.sats) if (t.family === s.family) famCount++;
    const useFamily = famCount > 3 && !generic.has(s.family);
    for (const t of this.sats) {
      if (t.idx === s.idx || t.kind === "DEB") continue;
      if (useFamily ? t.family === s.family && t.status !== "debris" : Math.abs(t.incl - s.incl) < 1.2 && Math.abs(t.sma - s.sma) < 45 && t.status !== "debris") this.webCands.push(t.idx);
    }
  }

  private updateWeb(): void {
    if (this.selIdx < 0) {
      this.webLines.visible = false;
      return;
    }
    const pos = this.posArr;
    const o = this.selIdx * 3;
    const sx = pos[o], sy = pos[o + 1], sz = pos[o + 2];
    const best: { i: number; d: number }[] = [];
    for (const i of this.webCands) {
      const j = i * 3;
      if (pos[j] === 0 && pos[j + 1] === 0 && pos[j + 2] === 0) continue;
      const d = (pos[j] - sx) ** 2 + (pos[j + 1] - sy) ** 2 + (pos[j + 2] - sz) ** 2;
      if (best.length < 4 || d < best[best.length - 1].d) {
        best.push({ i, d });
        best.sort((a, b) => a.d - b.d);
        if (best.length > 4) best.pop();
      }
    }
    for (const w of this.webIdx) this.markArr[w] = 0;
    this.webIdx = best.slice(0, 3).map((b) => b.i);
    for (const w of this.webIdx) this.markArr[w] = 2;
    this.markArr[this.selIdx] = 1;
    if (this.geo) (this.geo.attributes.aMark as THREE.BufferAttribute).needsUpdate = true;
  }

  getSiblings(): number[] {
    return [...this.webIdx];
  }

  /* ------------------------------------------------------------------ planner / corridor visuals */
  setPlan(vis: PlanVis | null): void {
    this.clearSplash();
    for (const c of [...this.planGroup.children]) disposeObj(c);
    this.planGroup.clear();
    this.planPings = this.planPings.filter((m) => !m.userData.plan);
    this.tubeMats = this.tubeMats.filter((m) => !m.userData.plan);
    this.dashMats = this.dashMats.filter((m) => !m.userData.plan);
    if (!vis) {
      this.nemoGroup.visible = this.layerNemo;
      return;
    }
    const mat = mkMat(S.tubeVert, S.tubeFrag, { uColor: { value: new THREE.Color("#FF6A2B") }, uTime: { value: 0 }, uMode: { value: 1 }, uOpacity: { value: 1 } }, { side: THREE.DoubleSide });
    mat.userData.plan = true;
    this.tubeMats.push(mat);
    if (vis.arc.length > 6) {
      const m = new THREE.Mesh(tubeGeometry(vis.arc, 0.0045), mat);
      m.frustumCulled = false;
      m.renderOrder = 6;
      this.planGroup.add(m);
    }
    if (vis.descent && vis.descent.length > 6) {
      const m = new THREE.Mesh(tubeGeometry(vis.descent, 0.0045), mat);
      m.frustumCulled = false;
      m.renderOrder = 6;
      this.planGroup.add(m);
    }
    const mk = (p: [number, number, number], size: number) => {
      const r = this.makeReticle(EMBER, size, 0);
      r.position.set(...p);
      r.visible = true;
      this.planGroup.add(r);
    };
    mk(vis.burnPos, 34);
    if (vis.entryPos) mk(vis.entryPos, 28);
    if (vis.ring) {
      const n = new THREE.Vector3(...vis.ring.normal);
      const gm = this.dashMat(EMBER, 120, 0.95);
      gm.userData.plan = true;
      const ring = lineFrom(ringInPlane(vis.ring.radius, n, 360), gm, "aU", (u) => u);
      ring.renderOrder = 6;
      this.planGroup.add(ring);
      const gg = this.dashMat(new THREE.Color("#8BA6C7"), 90, 0.5);
      gg.userData.plan = true;
      this.planGroup.add(lineFrom(ringInPlane(vis.ring.ghostRadius, n, 360), gg, "aU", (u) => u));
    }
    if (vis.splash) {
      const lp = localFromLatLon(vis.splash.lat, vis.splash.lon, 1.004);
      const ring = lineFrom(circleOnSphere(vis.splash.lat, vis.splash.lon, 650 / 6371, 90, 1.004), this.dashMat(EMBER, 40, 1), "aU", (u) => u);
      ring.userData.plan = true;
      const ping = this.makePing(EMBER, 0.1);
      ping.userData.plan = true;
      ping.position.copy(lp);
      ping.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), lp.clone().normalize());
      this.corridorGroup.add(ring, ping);
      this.planGroup.userData.splashObjs = [ring, ping];
    }
    this.nemoGroup.visible = true;
  }

  private layerNemo = true;

  clearSplash(): void {
    const objs = this.planGroup.userData.splashObjs as THREE.Object3D[] | undefined;
    objs?.forEach((o) => disposeObj(o));
    this.planGroup.userData.splashObjs = undefined;
  }

  setCorridor(track: GroundTrack | null): void {
    for (const c of [...this.corridorGroup.children]) if (!(c.userData.plan)) disposeObj(c);
    this.tubeMats = this.tubeMats.filter((m) => m.userData.plan);
    if (!track || track.pts.length < 12) return;
    const n = track.pts.length / 3;
    const pts = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      localFromLatLon(track.pts[i * 3], track.pts[i * 3 + 1], 1.0045, v);
      pts.set([v.x, v.y, v.z], i * 3);
    }
    // break the polyline where it wraps through the antimeridian-free sphere (not needed in 3D) — plain tube
    const mat = mkMat(S.tubeVert, S.tubeFrag, { uColor: { value: new THREE.Color("#FF4B3A") }, uTime: { value: 0 }, uMode: { value: 0 }, uOpacity: { value: 1 } }, { side: THREE.DoubleSide });
    this.tubeMats.push(mat);
    const m = new THREE.Mesh(tubeGeometry(pts, 0.0058), mat);
    m.frustumCulled = false;
    m.renderOrder = 6;
    this.corridorGroup.add(m);
    if (track.marker) {
      const lp = localFromLatLon(track.marker.lat, track.marker.lon, 1.006);
      const ping = this.makePing(new THREE.Color("#FF5A47"), 0.11);
      ping.position.copy(lp);
      ping.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), lp.clone().normalize());
      this.corridorGroup.add(ping);
    }
  }

  /* ------------------------------------------------------------------ input */
  private rel(e: PointerEvent | WheelEvent): { x: number; y: number } {
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private onDown = (e: PointerEvent): void => {
    const p = this.rel(e);
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, p);
    this.downAt = { x: p.x, y: p.y, t: performance.now() };
    this.dragging = false;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.rel(e);
    this.pointer.x = p.x;
    this.pointer.y = p.y;
    this.pointer.inside = true;
    this.pointer.dirty = true;
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    if (this.pointers.size === 2) {
      this.pointers.set(e.pointerId, p);
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinch > 0) this.zoomBy(this.pinch / d);
      this.pinch = d;
      this.dragging = true;
      return;
    }
    const dx = p.x - prev.x, dy = p.y - prev.y;
    this.pointers.set(e.pointerId, p);
    if (!this.dragging && Math.hypot(p.x - this.downAt.x, p.y - this.downAt.y) > 4) this.dragging = true;
    if (this.dragging) {
      this.cb.onHover(null);
      this.hoverIdx = -1;
      this.hoverReticle.visible = false;
      const near = this.followLocked() ? this.goalOff.length() : this.goalOff.length() - 1;
      const k = 0.0052 * Math.min(1.2, Math.max(0.12, near / 2.4));
      const up = new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(this.goalOff, up).normalize();
      const q1 = new THREE.Quaternion().setFromAxisAngle(up, -dx * k);
      const q2 = new THREE.Quaternion().setFromAxisAngle(right, -dy * k);
      const n = this.goalOff.clone().applyQuaternion(q1).applyQuaternion(q2);
      if (Math.abs(n.clone().normalize().y) < 0.992) this.goalOff.copy(n);
      else this.goalOff.applyQuaternion(q1);
    }
  };

  private onUp = (e: PointerEvent): void => {
    const was = this.pointers.has(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = 0;
    if (!was) return;
    const p = this.rel(e);
    const quick = performance.now() - this.downAt.t < 600;
    if (!this.dragging && quick && Math.hypot(p.x - this.downAt.x, p.y - this.downAt.y) < 5) {
      const idx = this.pickAt(p.x, p.y, e.pointerType === "touch" ? 26 : 13);
      this.cb.onSelect(idx >= 0 ? idx : null);
    }
    this.dragging = false;
  };

  private onLeave = (): void => {
    this.pointer.inside = false;
    this.hoverIdx = -1;
    this.hoverReticle.visible = false;
    this.cb.onHover(null);
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoomBy(Math.exp(e.deltaY * 0.0011));
  };

  private followLocked(): boolean {
    return this.follow && this.selIdx >= 0;
  }

  private zoomBy(f: number): void {
    const locked = this.followLocked();
    const min = locked ? 0.035 : 1.1;
    const max = locked ? 14 : 20;
    const len = Math.min(max, Math.max(min, this.goalOff.length() * f));
    this.goalOff.setLength(len);
  }

  /** Screen-space picking: projects every visible object and takes the nearest un-occluded one. */
  private pickAt(px: number, py: number, radius: number): number {
    const w = this.width, h = this.height;
    const e = this.tmpM.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements;
    const pos = this.posArr;
    const n = pos.length / 3;
    const C = this.camera.position;
    let best = -1;
    let bestScore = radius * radius;
    for (let i = 0; i < n; i++) {
      if (!this.visMask[i]) continue;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (x === 0 && y === 0 && z === 0) continue;
      const cw = x * e[3] + y * e[7] + z * e[11] + e[15];
      if (cw <= 0.001) continue;
      const sx = ((x * e[0] + y * e[4] + z * e[8] + e[12]) / cw * 0.5 + 0.5) * w;
      const sy = (1 - ((x * e[1] + y * e[5] + z * e[9] + e[13]) / cw * 0.5 + 0.5)) * h;
      const dx = sx - px, dy = sy - py;
      let d2 = dx * dx + dy * dy;
      if (d2 >= bestScore) continue;
      const st = this.sats[i].status;
      d2 *= st === "debris" ? 1.6 : st === "dead" ? 1.1 : st === "unknown" ? 1.0 : 0.9;
      if (d2 >= bestScore) continue;
      // Earth occlusion: does segment camera→sat intersect the unit sphere?
      const ddx = x - C.x, ddy = y - C.y, ddz = z - C.z;
      const a = ddx * ddx + ddy * ddy + ddz * ddz;
      const b = 2 * (C.x * ddx + C.y * ddy + C.z * ddz);
      const c = C.x * C.x + C.y * C.y + C.z * C.z - 0.9985;
      const disc = b * b - 4 * a * c;
      if (disc > 0) {
        const t1 = (-b - Math.sqrt(disc)) / (2 * a);
        if (t1 > 0 && t1 < 1) continue;
      }
      best = i;
      bestScore = d2;
    }
    return best;
  }

  /* ------------------------------------------------------------------ frame loop */
  private resize(): void {
    const w = Math.max(1, this.el.clientWidth), h = Math.max(1, this.el.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tick = (tms: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, this.lastT ? (tms - this.lastT) / 1000 : 0.016);
    this.lastT = tms;
    this.uTime += dt;
    const simMs = this.clock.now();

    // Earth orientation: GMST rotation about the polar axis; sun from UTC
    const gm = gmstAt(simMs);
    this.earth.rotation.y = gm;
    this.cloudMesh.rotation.y = this.uTime * 0.006;
    sunDirScene(simMs, this.sunDir);
    this.sunSprite.position.copy(this.sunDir).multiplyScalar(220);
    this.termLine.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.sunDir);
    this.earth.updateMatrixWorld(true);

    this.pump(simMs);
    this.interpolate(simMs);
    const sel = this.selIdx >= 0 ? this.selState(simMs) : null;
    if (sel) {
      this.posArr[this.selIdx * 3] = sel.p.x;
      this.posArr[this.selIdx * 3 + 1] = sel.p.y;
      this.posArr[this.selIdx * 3 + 2] = sel.p.z;
      this.selPos.copy(sel.p);
      this.selVel.copy(sel.v);
    }
    if (this.geo && this.everFrame) (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    this.updateLinks();
    this.updateSelection(simMs, dt, sel);
    this.updateCamera(dt, sel);
    this.applyInset(dt);
    this.updateHover();
    this.updateLabels();
    this.skyGroup.position.copy(this.camera.position).multiplyScalar(-1.6);

    const u = this.uTime;
    const drawK = this.reduced ? 1 : Math.min(1, dt * 1.8);
    this.drawIn += (this.drawTarget - this.drawIn) * drawK;
    if (this.satMat) {
      this.satMat.uniforms.uTime.value = u;
      this.satMat.uniforms.uFocus.value = this.focus;
      this.satMat.uniforms.uMotion.value = this.reduced ? 0 : 1;
      this.satMat.uniforms.uScale.value = Math.max(1.4, this.camera.position.distanceTo(this.camTarget) * 0.85 + 0.4);
    }
    this.cloudMat.uniforms.uTime.value = u;
    for (const m of this.dashMats) m.uniforms.uTime.value = u;
    for (const m of this.tubeMats) m.uniforms.uTime.value = u;
    for (const p of this.planPings) (p.material as THREE.ShaderMaterial).uniforms.uTime.value = u;
    (this.selReticle.material as THREE.ShaderMaterial).uniforms.uTime.value = u;
    if (this.linkMesh) {
      const lm = this.linkMesh.material as THREE.ShaderMaterial;
      lm.uniforms.uTime.value = u;
      lm.uniforms.uHot.value = this.activeFamily ? 1 : 0;
      lm.uniforms.uDraw.value = this.activeFamily ? this.drawIn : 1;
      lm.uniforms.uOpacity.value = this.activeFamily ? 1 : 1 - this.focus * 0.55;
    }
    if (this.ribbonMat) {
      this.ribbonMat.uniforms.uTime.value = u;
      this.ribbonMat.uniforms.uDraw.value = this.drawIn;
      (this.ribbonMat.uniforms.uRes.value as THREE.Vector2).set(this.width, this.height);
    }
    if (this.familyRingMat) {
      this.familyRingMat.uniforms.uOpacity.value = 0.62 * this.drawIn;
      this.familyRingMat.uniforms.uPhase.value = (u * 0.035) % 1;
    }

    this.renderer.render(this.scene, this.camera);

    // stats
    this.fpsAcc.n++;
    this.fpsAcc.t += dt;
    this.statT += dt;
    if (this.statT > 0.6) {
      let vis = 0;
      for (let i = 0; i < this.visMask.length; i++) vis += this.visMask[i];
      this.cb.onStats({ fps: this.fpsAcc.n / Math.max(0.001, this.fpsAcc.t), visible: vis, total: this.sats.length, worker: this.client.usingWorker, computeMs: this.client.lastComputeMs, frames: this.frames.length });
      this.fpsAcc = { n: 0, t: 0 };
      this.statT = 0;
    }
  };

  private updateLinks(): void {
    const show = this.meshOn || !!this.activeFamily;
    if (!show || !this.linkMesh || !this.links || !this.everFrame) return;
    const pr = this.links.pairs;
    const pos = this.posArr;
    const lp = this.linkPos;
    const vis = this.visMask;
    const fam = this.activeFamily;
    const L = pr.length / 2;
    for (let i = 0; i < L; i++) {
      const a = pr[i * 2], b = pr[i * 2 + 1];
      const o = i * 6;
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
      const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
      const wrongFam = !!fam && (this.sats[a]?.family !== fam || this.sats[b]?.family !== fam);
      if (wrongFam || !vis[a] || !vis[b] || (ax === 0 && ay === 0 && az === 0) || (bx === 0 && by === 0 && bz === 0)) {
        lp[o] = lp[o + 1] = lp[o + 2] = lp[o + 3] = lp[o + 4] = lp[o + 5] = 0;
        continue;
      }
      lp[o] = ax; lp[o + 1] = ay; lp[o + 2] = az;
      lp[o + 3] = bx; lp[o + 4] = by; lp[o + 5] = bz;
    }
    (this.linkMesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    if (this.ribbon && fam && this.ribbonMap.length) {
      const map = this.ribbonMap;
      for (let k = 0; k < map.length; k++) {
        const o = map[k] * 6;
        const d = k * 3;
        this.ribbonStart[d] = lp[o];
        this.ribbonStart[d + 1] = lp[o + 1];
        this.ribbonStart[d + 2] = lp[o + 2];
        this.ribbonEnd[d] = lp[o + 3];
        this.ribbonEnd[d + 1] = lp[o + 4];
        this.ribbonEnd[d + 2] = lp[o + 5];
      }
      const g = this.ribbon.geometry as THREE.InstancedBufferGeometry;
      (g.getAttribute("aStart") as THREE.InstancedBufferAttribute).needsUpdate = true;
      (g.getAttribute("aEnd") as THREE.InstancedBufferAttribute).needsUpdate = true;
    }
  }

  private updateSelection(simMs: number, dt: number, sel: { p: THREE.Vector3; v: THREE.Vector3 } | null): void {
    const target = sel || this.focusGroupOn ? 1 : 0;
    const focusK = this.reduced ? 1 : Math.min(1, dt * 4.5);
    this.focus += (target - this.focus) * focusK;
    if (this.geo && Math.abs(this.focus - target) < 0.002) this.focus = target;
    if (!sel || !this.selRec) {
      this.beam.visible = false;
      this.ping.visible = false;
      this.selReticle.visible = false;
      this.webLines.visible = false;
      return;
    }
    // reticle
    this.selReticle.visible = true;
    this.selReticle.position.copy(sel.p);

    // nadir beam: ECI → geodetic (exact GMST) → texture-local → world
    const pv = propAt(this.selRec, simMs);
    if (pv) {
      const g = eciToGeodetic(pv.position, gmstAt(simMs));
      const ground = localFromLatLon(g.latitude / DEG, g.longitude / DEG, 1.0012);
      this.earth.localToWorld(ground);
      const a = this.beam.geometry.attributes.position as THREE.BufferAttribute;
      a.setXYZ(0, sel.p.x, sel.p.y, sel.p.z);
      a.setXYZ(1, ground.x, ground.y, ground.z);
      a.needsUpdate = true;
      this.beam.visible = true;
      const gl = localFromLatLon(g.latitude / DEG, g.longitude / DEG, 1.003);
      this.ping.position.copy(gl);
      this.ping.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), gl.clone().normalize());
      this.ping.visible = true;
    }

    // orbit rings
    const ph = (((simMs - this.orbitT0) / this.orbitP) % 1 + 1) % 1;
    this.orbitMat.uniforms.uPhase.value = ph;
    if (Math.abs(simMs - this.orbitT0) > this.orbitP * 0.45) this.buildOrbit(simMs);

    // sibling web
    this.webTimer += dt;
    if (this.webTimer > 1.5) {
      this.webTimer = 0;
      this.updateWeb();
    }
    const wp = this.webLines.geometry.attributes.position as THREE.BufferAttribute;
    const pos = this.posArr;
    this.webLines.visible = this.webIdx.length > 0;
    for (let k = 0; k < 4; k++) {
      const i = this.webIdx[k];
      if (i === undefined) {
        wp.setXYZ(k * 2, 0, 0, 0);
        wp.setXYZ(k * 2 + 1, 0, 0, 0);
        continue;
      }
      wp.setXYZ(k * 2, sel.p.x, sel.p.y, sel.p.z);
      wp.setXYZ(k * 2 + 1, pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    }
    wp.needsUpdate = true;
  }

  private updateCamera(dt: number, sel: { p: THREE.Vector3; v: THREE.Vector3 } | null): void {
    const locked = this.followLocked() && !!sel;
    if (locked && sel) {
      const dir = sel.p.clone().normalize();
      if (this.prevSelDir.lengthSq() > 0.5) {
        const q = new THREE.Quaternion().setFromUnitVectors(this.prevSelDir, dir);
        this.goalOff.applyQuaternion(q);
        this.viewOff.applyQuaternion(q);
      }
      this.prevSelDir.copy(dir);
      this.goalTarget.copy(sel.p);
    }
    const settled = performance.now() - this.selTime > 1900;
    const k = this.reduced ? 1 : 1 - Math.exp(-dt * 5.2);
    const kt = locked && settled ? 1 : k;
    this.camTarget.lerp(this.goalTarget, kt);
    const lc = Math.max(1e-4, this.viewOff.length()), lg = Math.max(1e-4, this.goalOff.length());
    const ln = Math.exp(Math.log(lc) + (Math.log(lg) - Math.log(lc)) * (locked && settled ? Math.max(k, 0.35) : k));
    const dc = this.viewOff.clone().divideScalar(lc), dg = this.goalOff.clone().divideScalar(lg);
    if (dc.dot(dg) < 0.999999) {
      const q = new THREE.Quaternion().setFromUnitVectors(dc, dg);
      const part = new THREE.Quaternion().slerp(q, locked && settled ? Math.max(k, 0.35) : k);
      dc.applyQuaternion(part);
    } else dc.copy(dg);
    this.viewOff.copy(dc.multiplyScalar(ln));
    this.camera.position.copy(this.camTarget).add(this.viewOff);
    const rl = this.camera.position.length();
    if (rl < 1.02) this.camera.position.multiplyScalar(1.02 / rl);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.camTarget);
    const surf = Math.max(0.002, (this.camera.position.length() - 1) * 0.1);
    const near = locked ? Math.min(surf, this.viewOff.length() * 0.08) : surf;
    const nz = Math.min(2, Math.max(0.0015, near));
    if (Math.abs(nz - this.camera.near) / this.camera.near > 0.05) {
      this.camera.near = nz;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  private updateHover(): void {
    if (!this.pointer.dirty || this.dragging || !this.pointer.inside || !this.points) return;
    this.pointer.dirty = false;
    const idx = this.pickAt(this.pointer.x, this.pointer.y, 12);
    if (idx !== this.hoverIdx) {
      this.hoverIdx = idx;
      if (idx >= 0 && idx !== this.selIdx) {
        this.hoverReticle.visible = true;
      } else this.hoverReticle.visible = false;
    }
    if (idx >= 0) {
      const o = idx * 3;
      this.hoverReticle.position.set(this.posArr[o], this.posArr[o + 1], this.posArr[o + 2]);
      this.cb.onHover({ idx, x: this.pointer.x, y: this.pointer.y });
      this.renderer.domElement.style.cursor = "pointer";
    } else {
      this.cb.onHover(null);
      this.renderer.domElement.style.cursor = "grab";
    }
  }

  /** Screen position (px, relative to canvas) of a satellite, or null if behind the camera/Earth. */
  hoverPosition(idx: number): { x: number; y: number } | null {
    const o = idx * 3;
    const v = new THREE.Vector3(this.posArr[o], this.posArr[o + 1], this.posArr[o + 2]).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (1 - (v.y * 0.5 + 0.5)) * this.height };
  }

  setNemoLayer(on: boolean): void {
    this.layerNemo = on;
  }

  /** Keep the globe centred in the *open* viewport when a drawer covers the right edge. */
  setInsets(rightPx: number): void {
    this.insetGoal = rightPx;
  }
  private insetGoal = 0;
  private insetCur = 0;
  private applyInset(dt: number): void {
    this.insetCur += (this.insetGoal - this.insetCur) * Math.min(1, dt * 6);
    const off = this.insetCur / 2;
    if (Math.abs(off) > 0.4) this.camera.setViewOffset(this.width, this.height, off, 0, this.width, this.height);
    else if (this.camera.view?.enabled) this.camera.clearViewOffset();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    const cv = this.renderer.domElement;
    cv.removeEventListener("pointerdown", this.onDown);
    cv.removeEventListener("pointermove", this.onMove);
    cv.removeEventListener("pointerup", this.onUp);
    cv.removeEventListener("pointercancel", this.onUp);
    cv.removeEventListener("pointerleave", this.onLeave);
    cv.removeEventListener("wheel", this.onWheel);
    this.labelLayer?.remove();
    this.disposeRibbon();
    if (this.familyRings) {
      this.familyRings.geometry.dispose();
      this.familyRingMat?.dispose();
    }
    this.client.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose?.();
    });
    this.renderer.dispose();
    cv.remove();
  }
}
