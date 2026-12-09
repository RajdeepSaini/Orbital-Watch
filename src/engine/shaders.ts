/* All GLSL used by the ORBITA engine. Colour math is display-referred.
   Earth orientation (GMST) is applied on the mesh in JS — these shaders never touch it. */

export const NOISE = /* glsl */ `
float hash31(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hash31(i+vec3(0,0,0)),hash31(i+vec3(1,0,0)),f.x), mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x), mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for(int i=0;i<5;i++){ s += a*vnoise(p); p = p*2.03 + vec3(1.7,9.2,3.1); a *= 0.5; } return s; }
`;

/* ------------------------------------ EARTH ------------------------------------ */
export const earthVert = /* glsl */ `
varying vec2 vUv; varying vec3 vWN; varying vec3 vWP;
void main(){
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  vWN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const earthFrag = /* glsl */ `
uniform sampler2D uDay; uniform sampler2D uNight; uniform sampler2D uMask;
uniform vec3 uSun; uniform float uTerm;
varying vec2 vUv; varying vec3 vWN; varying vec3 vWP;
void main(){
  vec3 N = normalize(vWN);
  vec3 V = normalize(cameraPosition - vWP);
  float ndl = dot(N, uSun);
  vec3 dayTex = texture2D(uDay, vUv).rgb;
  vec3 night = texture2D(uNight, vUv).rgb;
  float water = texture2D(uMask, vUv).r;

  /* clearer continents, richer ocean. Mask is 1 on water, 0 on land. */
  vec3 land = dayTex * vec3(1.14, 1.06, 0.92);
  land = mix(land, pow(max(land, 0.0), vec3(0.90)), 0.4);
  vec3 ocean = dayTex * vec3(0.38, 0.66, 1.28) + vec3(0.0, 0.03, 0.08);
  ocean = mix(vec3(0.012, 0.07, 0.18), ocean, 0.8);
  vec3 day = mix(land, ocean, smoothstep(0.12, 0.7, water));

  float dayW = smoothstep(-0.12, 0.16, ndl);
  float lam = clamp(ndl, 0.0, 1.0);
  vec3 dayCol = day * (0.40 + 0.74 * pow(lam, 0.6));
  vec3 nightBase = day * vec3(0.010, 0.020, 0.048);
  vec3 lights = night * vec3(1.10, 0.72, 0.38) * 2.9 * (1.0 - smoothstep(0.04, 0.5, water));
  vec3 nightCol = nightBase + lights * (1.0 - dayW);
  vec3 col = mix(nightCol, dayCol, dayW);
  col = mix(day * 0.94, col, uTerm);

  float tw = exp(-pow(ndl / 0.09, 2.0));
  col += vec3(0.62, 0.26, 0.08) * tw * 0.16 * uTerm;

  vec3 R = reflect(-uSun, N);
  float spec = pow(max(dot(R, V), 0.0), 62.0) * water * mix(1.0, smoothstep(0.0, 0.25, ndl), uTerm);
  col += vec3(0.75, 0.90, 1.0) * spec * 0.5;

  float fr = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.5);
  float lit = mix(1.0, dayW, uTerm);
  vec3 rim = mix(vec3(0.05, 0.12, 0.34), vec3(0.42, 0.76, 1.0), lit);
  col += rim * fr * (0.18 + 0.62 * lit);

  gl_FragColor = vec4(col, 1.0);
}`;

/* ------------------------------------ CLOUDS ------------------------------------ */
export const cloudVert = /* glsl */ `
varying vec3 vL; varying vec3 vWN; varying vec3 vWP;
void main(){
  vL = normalize(position);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz; vWN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
export const cloudFrag = /* glsl */ `
${NOISE}
uniform vec3 uSun; uniform float uTerm; uniform float uTime;
varying vec3 vL; varying vec3 vWN; varying vec3 vWP;
void main(){
  vec3 p = vL * 2.4;
  vec3 q = vec3(fbm(p + uTime*0.004), fbm(p + vec3(5.2,1.3,2.8)), fbm(p + vec3(8.3,2.8,4.1)));
  float c = fbm(p*1.25 + 1.15*q + vec3(0.0, uTime*0.002, 0.0));
  float cover = smoothstep(0.58, 0.88, c);
  vec3 N = normalize(vWN);
  float ndl = dot(N, uSun);
  float dayW = mix(1.0, smoothstep(-0.12, 0.22, ndl), uTerm);
  float lam = mix(0.85, clamp(ndl, 0.0, 1.0), uTerm);
  vec3 col = mix(vec3(0.015, 0.028, 0.06), vec3(0.97, 0.985, 1.0) * (0.32 + 0.7 * lam), dayW);
  float tw = exp(-pow(ndl / 0.12, 2.0)) * uTerm;
  col += vec3(0.5, 0.2, 0.05) * tw * 0.18;
  gl_FragColor = vec4(col, cover * 0.36 * (0.16 + 0.84 * dayW));
}`;

/* ------------------------------------ ATMOSPHERE ------------------------------------ */
export const atmoVert = /* glsl */ `
varying vec3 vWP;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
export const atmoFrag = /* glsl */ `
uniform vec3 uSun; uniform float uTerm;
varying vec3 vWP;
void main(){
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWP - ro);
  float tca = -dot(ro, rd);
  vec3 pc = ro + rd * max(tca, 0.0);
  float b = length(pc);
  float h = max(b - 1.0, 0.0);
  float dens = exp(-h / 0.032);
  float edge = 1.0 - smoothstep(0.10, 0.185, h);
  vec3 up = normalize(pc);
  float sd = dot(up, uSun);
  float sunl = mix(1.0, smoothstep(-0.32, 0.42, sd), uTerm);
  float tw = exp(-pow(sd / 0.20, 2.0)) * uTerm;
  vec3 blue = mix(vec3(0.08, 0.40, 0.95), vec3(0.55, 0.88, 1.0), exp(-h / 0.012));
  vec3 col = mix(blue, vec3(1.0, 0.55, 0.22), tw * 0.45);
  float a = dens * edge * (0.045 + 0.85 * sunl) * 1.05;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
}`;

/* ------------------------------------ STARS ------------------------------------ */
export const starVert = /* glsl */ `
attribute float aSize; attribute vec3 aColor; uniform float uPR; varying vec3 vC; varying float vB;
void main(){
  vC = aColor; vB = clamp(aSize / 3.0, 0.15, 1.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = max(1.0, aSize * uPR);
}`;
export const starFrag = /* glsl */ `
varying vec3 vC; varying float vB;
void main(){
  vec2 c = gl_PointCoord - 0.5; float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float a = pow(1.0 - d, 1.6) * vB;
  gl_FragColor = vec4(vC, a);
}`;

/* ------------------------------------ SATELLITES ------------------------------------
   One instanced point layer. Hierarchy, focus dim, twinkle and comet tail are all
   per-instance attributes — no extra draw calls.
   aClass: 0 working, 1 retired, 2 falling, 3 debris
   aMark:  0 none, 1 selected, 2 sibling
   aHi:    1 if the object is in the focused group
   aVis:   0 only for an explicit "show only" isolation (never used by focus)
*/
export const satVert = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
attribute float aClass;
attribute float aVis;
attribute float aMark;
attribute float aPhase;
attribute float aHi;
attribute vec3 aVel;
uniform float uTime;
uniform float uPR;
uniform float uFocus;
uniform float uScale;
uniform float uMotion;
varying vec3 vColor;
varying float vAlpha;
varying vec2 vTail;
varying float vGlow;

void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.05);
  float cls = aClass;
  float size = aSize;
  float alpha = 1.0;
  vec3 col = aColor;
  float glow = 0.08;

  if (cls < 0.5) {
    alpha = 1.0;
    glow = 1.0;
  } else if (cls < 1.5) {
    alpha = 0.58;
    glow = 0.08;
  } else if (cls < 2.5) {
    float pulse = 0.5 + 0.5 * sin(uTime * 2.05 * max(uMotion, 0.001) + aPhase * 6.28318);
    float p = mix(0.65, pulse, max(uMotion, 0.0));
    size *= 1.0 + 0.16 * p;
    alpha = 0.8 + 0.2 * p;
    glow = 0.9;
  } else {
    alpha = 0.30;
    glow = 0.0;
  }

  /* gentle twinkle on a random subset of working dots */
  if (cls < 0.5 && aPhase > 0.84 && uMotion > 0.5) {
    float tw = 0.5 + 0.5 * sin(uTime * 1.25 + aPhase * 47.0);
    alpha *= 0.86 + 0.14 * tw;
  }

  float highlighted = step(0.5, max(aMark, aHi));
  float dim = mix(1.0, 0.15, uFocus * (1.0 - highlighted));

  if (aMark > 0.5 && aMark < 1.5) {
    size = max(size * 1.65, 7.2);
    alpha = 1.0;
    col = mix(col, vec3(1.0), 0.7);
    glow = 1.0;
    dim = 1.0;
  } else if (aMark > 1.5) {
    size = max(size * 1.3, 4.2);
    alpha = 1.0;
    glow = 0.85;
    dim = 1.0;
  } else if (aHi > 0.5) {
    size *= 1.16;
    alpha = min(1.0, alpha + 0.28);
    glow = max(glow, 0.82);
    dim = 1.0;
  }

  /* very small comet tail — direction of motion, screen space */
  vec2 tail = vec2(0.0);
  float spd = length(aVel);
  bool trail = spd > 1e-6 && (cls < 0.5 || (cls > 1.5 && cls < 2.5));
  if (trail) {
    vec3 dir = aVel / spd;
    vec4 c2 = projectionMatrix * modelViewMatrix * vec4(position + dir * 0.22, 1.0);
    vec2 s1 = gl_Position.xy / max(gl_Position.w, 1e-4);
    vec2 s2 = c2.xy / max(c2.w, 1e-4);
    vec2 d = s2 - s1;
    float dl = length(d);
    if (dl > 1e-6) tail = (d / dl) * (cls < 0.5 ? 0.42 : 0.62);
  }

  float att = clamp(uScale / dist, 0.52, 2.45);
  float pad = length(tail) > 0.05 ? 1.26 : 1.0;
  gl_PointSize = max(1.0, size * att * uPR * aVis * pad);
  vColor = col;
  vAlpha = alpha * dim * aVis;
  vTail = tail;
  vGlow = glow * dim;
  if (aVis < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

export const satFrag = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
varying vec2 vTail;
varying float vGlow;
void main(){
  float tl = length(vTail);
  float pad = tl > 0.05 ? 1.26 : 1.0;
  vec2 c = (gl_PointCoord - 0.5) * pad;
  vec2 nrm = tl > 0.02 ? vTail / tl : vec2(0.0, 1.0);
  vec2 p = c - nrm * 0.05 * min(tl, 1.0);
  float along = dot(p, nrm);
  float across = length(p - nrm * along);
  float rad = length(c);

  float core = smoothstep(0.20, 0.0, rad);
  float body = smoothstep(0.46, 0.14, rad);
  float halo = pow(max(0.0, 1.0 - rad * 1.55), 2.1) * vGlow;

  float tail = 0.0;
  if (tl > 0.06) {
    float behind = smoothstep(0.02, -0.40, along);
    float thin = smoothstep(0.055, 0.0, across);
    tail = behind * thin * tl * 0.7;
  }

  vec3 hot = mix(vColor, vec3(0.95, 0.99, 1.0), 0.48);
  vec3 col = mix(vColor, hot, core);
  col += vColor * halo * 0.28;
  float a = clamp(body * 0.9 + core * 0.18 + halo * 0.26 + tail, 0.0, 1.0) * vAlpha;
  if (a < 0.012) discard;
  gl_FragColor = vec4(col, a);
}`;

/* ------------------------------------ RETICLE ------------------------------------ */
export const reticleVert = /* glsl */ `
uniform float uSize; uniform float uPR;
void main(){
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uSize * uPR;
}`;
export const reticleFrag = /* glsl */ `
uniform float uTime; uniform float uMode; uniform vec3 uColor; uniform float uOpacity;
void main(){
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float a = 0.0;
  if (uMode > 0.5) {
    float ang = uTime * 0.35; float cs = cos(ang), sn = sin(ang);
    vec2 q = mat2(cs, -sn, sn, cs) * p;
    float ring = smoothstep(0.045, 0.0, abs(r - 0.56));
    float outer = smoothstep(0.03, 0.0, abs(r - 0.86)) * step(0.0, sin(atan(q.y, q.x) * 4.0));
    float tick = (smoothstep(0.035, 0.0, abs(p.x)) + smoothstep(0.035, 0.0, abs(p.y))) * smoothstep(0.62, 0.70, r) * smoothstep(1.0, 0.92, r);
    a = ring * 0.95 + outer * 0.35 + tick * 0.9;
    a += smoothstep(0.55, 0.0, r) * 0.06;
  } else {
    a = smoothstep(0.06, 0.0, abs(r - 0.62)) * 0.85;
  }
  if (r > 1.0) discard;
  gl_FragColor = vec4(uColor, a * uOpacity);
}`;

/* ------------------------------------ LINES ------------------------------------ */
export const orbitVert = /* glsl */ `
attribute float aU; varying float vU;
void main(){ vU = aU; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const orbitFrag = /* glsl */ `
uniform vec3 uColor; uniform float uPhase; uniform float uOpacity; varying float vU;
void main(){
  float d = fract(vU - uPhase);
  float a = d < 0.72 ? mix(1.0, 0.45, d / 0.72) : mix(0.08, 0.36, (d - 0.72) / 0.28);
  gl_FragColor = vec4(uColor, a * uOpacity);
}`;

export const fadeVert = /* glsl */ `
attribute float aA; varying float vA;
void main(){ vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const fadeFrag = /* glsl */ `
uniform vec3 uColor; uniform float uOpacity; varying float vA;
void main(){ gl_FragColor = vec4(uColor, vA * uOpacity); }`;

export const meshVert = /* glsl */ `
attribute float aT; attribute float aSeed; varying float vT; varying float vSeed;
void main(){ vT = aT; vSeed = aSeed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const meshFrag = /* glsl */ `
uniform float uTime; uniform float uOpacity; uniform vec3 uColor;
uniform float uHot; uniform float uDraw;
varying float vT; varying float vSeed;
void main(){
  float p = fract(uTime * 0.30 + vSeed);
  float pulse = smoothstep(0.13, 0.0, abs(vT - p));
  float pulse2 = smoothstep(0.07, 0.0, abs(vT - fract(p + 0.47)));
  float hot = clamp(uHot, 0.0, 1.0);
  float base = mix(0.045, 0.38, hot);
  float peak = mix(0.62, 1.25, hot);
  float reveal = mix(1.0, smoothstep(0.0, 0.92, uDraw), hot);
  float a = (base + peak * max(pulse, pulse2 * 0.65)) * uOpacity * reveal;
  vec3 col = mix(uColor, vec3(0.88, 0.98, 1.0), max(pulse, pulse2) * hot);
  gl_FragColor = vec4(col, a);
}`;

/* Thick additive ribbons for one constellation at a time. */
export const ribbonVert = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aEnd;
attribute float aSeed;
uniform float uWidth;
uniform vec2 uRes;
varying float vT;
varying float vAcross;
varying float vSeed;
void main(){
  float t = position.x;
  float across = position.y;
  vec4 ca = projectionMatrix * viewMatrix * vec4(aStart, 1.0);
  vec4 cb = projectionMatrix * viewMatrix * vec4(aEnd, 1.0);
  if (ca.w < 0.05 || cb.w < 0.05) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vT = t; vAcross = across; vSeed = aSeed;
    return;
  }
  vec2 sa = ca.xy / ca.w;
  vec2 sb = cb.xy / cb.w;
  vec2 dir = sb - sa;
  float len = length(dir);
  vec2 n = len > 1e-5 ? vec2(-dir.y, dir.x) / len : vec2(0.0, 1.0);
  vec4 clip = mix(ca, cb, t);
  vec2 ndc = n * across * (uWidth * 2.0) / max(uRes, vec2(1.0));
  gl_Position = len < 1e-5 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(clip.xy + ndc * clip.w, clip.z, clip.w);
  vT = t;
  vAcross = across;
  vSeed = aSeed;
}`;
export const ribbonFrag = /* glsl */ `
uniform float uTime; uniform float uDraw; uniform vec3 uColor; uniform float uOpacity;
varying float vT; varying float vAcross; varying float vSeed;
void main(){
  float reveal = smoothstep(0.0, 0.88, uDraw * 1.15 - vSeed * 0.25);
  float edge = smoothstep(0.5, 0.08, abs(vAcross));
  float core = smoothstep(0.16, 0.0, abs(vAcross));
  float p = fract(uTime * 0.32 + vSeed);
  float pulse = smoothstep(0.09, 0.0, abs(vT - p));
  float pulse2 = smoothstep(0.06, 0.0, abs(vT - fract(p + 0.5))) * 0.55;
  float a = (0.14 + 0.86 * max(pulse, pulse2)) * edge * reveal * uOpacity;
  vec3 col = mix(uColor, vec3(0.92, 0.99, 1.0), core * 0.65 + pulse * 0.55);
  if (a < 0.015) discard;
  gl_FragColor = vec4(col, a);
}`;

export const dashVert = orbitVert;
export const dashFrag = /* glsl */ `
uniform vec3 uColor; uniform float uTime; uniform float uOpacity; uniform float uDashes; varying float vU;
void main(){
  float dsh = smoothstep(0.35, 0.55, fract(vU * uDashes - uTime * 0.05));
  gl_FragColor = vec4(uColor, (0.25 + 0.75 * dsh) * uOpacity);
}`;

/* ------------------------------------ PING ------------------------------------ */
export const pingVert = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export const pingFrag = /* glsl */ `
uniform float uTime; uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv;
void main(){
  float r = length(vUv - 0.5) * 2.0;
  if (r > 1.0) discard;
  float a = 0.0;
  for (int k = 0; k < 3; k++) {
    float ph = fract(uTime * 0.45 + float(k) / 3.0);
    a += smoothstep(0.07, 0.0, abs(r - ph)) * (1.0 - ph);
  }
  a += smoothstep(0.12, 0.0, r) * 0.85;
  gl_FragColor = vec4(uColor, a * uOpacity);
}`;

/* ------------------------------------ TUBE (ember trails / transfer arcs) ------------------------------------ */
export const tubeVert = /* glsl */ `
varying float vU; varying vec3 vN; varying vec3 vWP;
attribute float aU;
void main(){
  vU = aU; vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0); vWP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
export const tubeFrag = /* glsl */ `
uniform vec3 uColor; uniform float uTime; uniform float uMode; uniform float uOpacity;
varying float vU; varying vec3 vN; varying vec3 vWP;
void main(){
  float f = abs(dot(normalize(vN), normalize(cameraPosition - vWP)));
  float core = pow(f, 1.4);
  float a;
  if (uMode < 0.5) {
    float flow = smoothstep(0.0, 0.5, fract(vU * 14.0 - uTime * 0.35));
    a = (0.34 + 0.66 * pow(vU, 1.4)) * (0.65 + 0.35 * flow);
  } else {
    float head = smoothstep(0.22, 0.0, abs(vU - fract(uTime * 0.18)));
    a = 0.55 + 0.45 * head;
  }
  vec3 col = mix(uColor, vec3(1.0, 0.86, 0.62), core * 0.55);
  gl_FragColor = vec4(col, a * core * uOpacity);
}`;

export const skyVert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
export const skyFrag = /* glsl */ `
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float h = d.y * 0.5 + 0.5;
  vec3 col = mix(vec3(0.008, 0.012, 0.028), vec3(0.025, 0.04, 0.075), smoothstep(0.0, 1.0, h));
  float band = exp(-pow((d.y * 0.72 + d.x * 0.18) / 0.16, 2.0));
  col += vec3(0.045, 0.055, 0.09) * band * 0.45;
  gl_FragColor = vec4(col, 1.0);
}`;
