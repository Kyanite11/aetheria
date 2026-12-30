// Sea Sparkle — a glowing shore at night. Plankton light up wherever the water
// is stirred. The wave that is rising is the spectrum, low notes left, high
// notes right; it keeps that shape, breaks, and washes up the sand as light.

import { PRELUDE, blit, type GL, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear } from './lib/hear';
import { Mesh, SmoothTarget, lookAt, mul, perspective, setM4, type V3 } from './lib/solid';
import { env, SPEC_N } from '../audio/features';

const NW = 7, PW = 128, NE = 14;
const FRAG_HEAD = PRELUDE.replace('in vec2 vUv;', '');

// ---------------------------------------------------------------- the sky, and what the sea mirrors of it
const SKY = `
uniform vec3 uNight, uHorizon, uGlow, uBright, uSand;
uniform float uTime;
vec3 sky(vec3 d) {
  float h = max(d.y, 0.0);
  float side = 0.5 + 0.5 * dot(normalize(d.xz + 1e-5), normalize(vec2(-0.45, 1.0)));
  float s2 = side * side * side;
  vec3 c = mix(uNight, uHorizon, exp(-h * 5.5) * (0.12 + 0.6 * s2));
  return c + uHorizon * 0.8 * exp(-h * 17.0) * s2;
}
`;
const SKY_FRAG = PRELUDE + SKY + `
uniform mat3 uCam;   // columns: right, up, forward
uniform vec3 uLens;  // tan half fov x, y, pixel size
float starLayer(vec3 d, float n, float keep, float px) {
  // stars live on a cube map's faces, so they keep their shape everywhere
  vec3 a = abs(d);
  vec2 q; float f;
  if (a.z >= a.x && a.z >= a.y) { q = d.xy / a.z; f = d.z > 0.0 ? 1.0 : 2.0; }
  else if (a.x >= a.y) { q = d.zy / a.x; f = d.x > 0.0 ? 3.0 : 4.0; }
  else { q = d.xz / a.y; f = 5.0; }
  q *= n;
  vec2 id = floor(q), o = hash22(id + f * 37.0);
  float m = hash12(id * 1.31 + f * 11.0);
  if (m > keep) return 0.0;
  float mag = pow(m / keep, 5.0);
  float r = length(q - id - 0.25 - 0.5 * o);
  float s = px * n * (0.75 + 1.1 * mag);
  float tw = 0.8 + 0.2 * sin(uTime * (0.6 + 1.7 * o.x) + o.y * 40.0);
  return exp(-r * r / (s * s)) * (0.1 + 1.5 * mag) * tw;
}
void main() {
  vec2 q = (vUv * 2.0 - 1.0) * uLens.xy;
  vec3 d = normalize(uCam * vec3(q, 1.0));
  vec3 c = sky(d);
  // the milky way: a soft slanted band with dark lanes
  vec3 axis = normalize(vec3(0.78, 0.42, -0.36));
  float lat = dot(d, axis);
  vec2 mq = vec2(dot(d, vec3(0.2, 0.9, 0.5)), lat) * vec2(5.0, 8.0);
  float cl = fbm(mq + 3.0, 4);
  float band = exp(-lat * lat * 26.0);
  float lane = smoothstep(0.35, 0.65, fbm(mq * vec2(1.4, 2.4) + 11.0, 3));
  float up = smoothstep(0.02, 0.3, d.y);
  c += mix(uHorizon, uBright, 0.45) * band * (0.25 + 1.1 * cl) * (0.35 + 0.65 * lane) * 0.085 * up;
  float st = starLayer(d, 26.0, 0.16, uLens.z) + starLayer(d, 62.0, 0.1 + 0.26 * band, uLens.z) * 0.6;
  c += mix(uBright, vec3(1.0, 0.95, 0.88), 0.6) * st * up * 0.8;
  // far headlands
  float az = d.x / max(d.z, 0.2);
  float hill = 0.034 * smoothstep(0.15, 1.1, az + 0.12 * vnoise(vec2(az * 3.0, 2.0))) * (0.75 + 0.5 * vnoise(vec2(az * 7.0, 9.0)) + 0.12 * vnoise(vec2(az * 30.0, 4.0)));
  hill += 0.02 * smoothstep(-0.55, -1.2, az) * (0.8 + 0.4 * vnoise(vec2(az * 9.0, 5.0)));
  float e = max(fwidth(d.y), 1e-4);
  float hm = smoothstep(hill + e, hill - e, d.y) * smoothstep(0.0, 0.004, hill);
  c = mix(c, uNight * 0.55 + uHorizon * 0.1, hm * 0.92);
  fragColor = vec4(c, 1.0);
}`;

// ---------------------------------------------------------------- waves
const WAVES = `
#define NW ${NW}
uniform vec4 uW[NW];  // place of the crest (metres from the shore line), wash (0..1 up the sand), seconds since it reached the shore, presence
uniform vec4 uV[NW];  // seed, seconds alive, -, -
uniform sampler2D uProf;
uniform vec3 uEye;
uniform vec4 uBay;    // slant, curve of the shore line, pitch width at the breaking line, distance of that line
uniform float uHigh;
float shore(float x) { return uBay.x * x + uBay.y * x * x; }
float pitchAt(vec2 p) {
  float d = max(p.y - uEye.z, 0.3);
  return 0.5 + 0.5 * p.x / (uBay.z * pow(d / uBay.w, 0.9));
}
vec4 prof(int i, float u) {
  float e = smoothstep(-0.12, 0.05, u) * smoothstep(1.12, 0.95, u);
  return textureLod(uProf, vec2(clamp(u, 0.0, 1.0) * ${(1 - 1 / PW).toFixed(5)} + ${(0.5 / PW).toFixed(5)}, (float(i) + 0.5) / float(NW)), 0.0) * e;
}
float wob(float x, float s) { return sin(x * 0.42 + s) * 0.5 + sin(x * 0.93 + s * 2.3) * 0.26 + sin(x * 2.1 + s * 4.1) * 0.1; }
// where this wave's front is, relative to the shore line
float frontAt(int i, float x, float h) {
  float s = uV[i].x;
  float run = 0.55 + 1.55 * h + 0.32 * wob(x * 1.7, s + 2.0) + 0.1 * sin(x * 6.3 + s * 3.0) + 0.05 * sin(x * 14.0 + s);
  return uW[i].x + wob(x, s) * smoothstep(0.0, 5.0, uW[i].x) * 0.7 - max(run, 0.2) * uW[i].y;
}
float brokenAt(int i, float h) { return smoothstep(1.0, -0.5, uW[i].x - (2.3 + 2.4 * h)); }
`;
const SEA_VERT = `#version 300 es
precision highp float;
precision highp int;
uniform highp int uZero_;
layout(location=0) in vec2 aQ; // across -1..1, distance from the eye
uniform mat4 uVP;
uniform vec4 uSide; // half width per metre, cos yaw, sin yaw
` + WAVES + `
centroid out vec2 vP;   // place on the water plane
centroid out vec3 vN;
centroid out vec3 vW;
vec2 lift(vec2 p) {
  float z = p.y - shore(p.x), u = pitchAt(p), y = 0.0, fwd = 0.0;
  for (int i = 0; i < NW + uZero_; i++) {
    if (uW[i].w <= 0.0) continue;
    float h = prof(i, u).r;
    float d = z - frontAt(i, p.x, h);
    float br = brokenAt(i, h), near = smoothstep(11.0, 3.0, uW[i].x), sh = smoothstep(1.4, 0.0, uW[i].x);
    float a = (0.1 + 0.85 * h * uHigh) * uW[i].w * mix(1.0, 0.36, br) * mix(1.0, 0.1, sh);
    float wf = mix(1.1, 0.3, near), wb = mix(1.9, 1.15, near);
    float s = d < 0.0 ? exp(-d * d / (wf * wf)) : exp(-d * d / (wb * wb));
    y += a * s;
    fwd += a * s * s * 0.42 * near * (1.0 - br);
  }
  float sand = max(-z, 0.0);
  y += 0.075 * sand * smoothstep(0.0, 1.0, sand);
  return vec2(y, fwd);
}
void main() {
  float d = aQ.y, x = aQ.x * (uSide.x * d + 1.4);
  vec2 p = uEye.xz + vec2(x * uSide.y + d * uSide.z, -x * uSide.z + d * uSide.y);
  vec2 a = lift(p);
  float e = 0.03 + 0.004 * d;
  float hx = lift(p + vec2(e, 0.0)).x, hz = lift(p + vec2(0.0, e)).x;
  vN = vec3((a.x - hx) / e, 1.0, (a.x - hz) / e);
  vP = p;
  vW = vec3(p.x, a.x, p.y - a.y);
  gl_Position = uVP * vec4(vW, 1.0);
}`;
const SEA_FRAG = FRAG_HEAD + SKY + WAVES + `
#define NE ${NE}
uniform vec4 uE[NE]; // swirls: place, age, strength
uniform float uLace, uShine, uStir, uPix;
centroid in vec2 vP;
centroid in vec3 vN;
centroid in vec3 vW;
// foam as it really looks: round holes of all sizes with film between them. Higher = further from any hole
float web(vec2 p) {
  vec2 id = floor(p), f = p - id;
  float a = 9.0, b = 9.0;
  for (int k = 0; k < 9 + uZero_; k++) {
    vec2 g = vec2(float(k % 3), float(k / 3)) - 1.0;
    vec2 o = g + 0.12 + 0.76 * hash22(id + g) - f;
    float d = length(o) * (0.8 + 0.5 * hash12(id + g + 5.1));
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return a - 0.5 * (b - a);
}
// points of light, at most a pixel or two wide
float glitter(vec2 p, float n, float keep, vec2 pw) {
  vec2 q = p * n, id = floor(q), o = hash22(id);
  float m = hash12(id + 7.7) / keep;
  if (m > 1.0) return 0.0;
  vec2 r = (q - id - 0.2 - 0.6 * o) / n / pw; // in pixels, so points stay round
  float mag = m * m * m * m, s = (0.7 + 0.9 * mag) * uPix;
  float tw = 0.4 + 0.6 * sin(uTime * (0.5 + 1.8 * o.y) + o.x * 50.0);
  return exp(-dot(r, r) / (s * s)) * tw * (0.12 + 1.1 * mag) * smoothstep(0.3, 0.08, pw.x * n * uPix);
}
void main() {
  vec2 p = vP;
  vec3 V = vW - uEye;
  float dist = length(V);
  V /= dist;
  vec2 pw = max(fwidth(p), vec2(1e-5));
  float px = length(pw);
  float z = p.y - shore(p.x), u = pitchAt(p);
  float t = uTime;

  float wet = smoothstep(-2.7, -0.1, z), film = smoothstep(-0.25, 0.1, z);
  float light = 0.0, core = 0.0, foam = 0.0, fresh = 0.0, dust = 0.0, mirror = 0.0;
  vec2 drift = vec2(0.0);
  float best = 0.0;
  // the slope the eye's ray has after bouncing off flat water
  float k = max(-V.y, 0.01) / max(length(V.xz), 0.05), sx = V.x / max(V.z, 0.15);
  float rip = vnoise(vec2(p.x * 2.2, p.y * 3.0 - t * 0.5)) - 0.5;
  for (int i = 0; i < NW + uZero_; i++) {
    float on = uW[i].w;
    if (on <= 0.0) continue;
    vec4 pr = prof(i, u);
    float h = pr.r, L = pr.g;
    float f0 = frontAt(i, p.x, h), d = z - f0;
    float br = brokenAt(i, h), near = smoothstep(11.0, 3.0, uW[i].x);
    float wash = uW[i].y, since = uW[i].z;
    float ashore = smoothstep(0.9, 0.0, uW[i].x);
    float wf = mix(1.1, 0.3, near);
    // the crest, and threads of light pouring down its face
    float lip = exp(-d * d / (d < 0.0 ? 0.006 : 0.03 + 0.05 * br)) * (1.0 - ashore);
    float q = max(-d, 0.0) / (wf * 2.1);
    float th = vnoise(vec2(p.x * 15.0 + 3.0 * uV[i].x, q * 1.4 + t * 1.1)) * 0.6 + vnoise(vec2(p.x * 37.0, q * 2.6 + t * 1.9 + uV[i].x)) * 0.4;
    float pour = smoothstep(0.0, 0.04, -d) * smoothstep(0.35 + 0.9 * L, 0.0, q) * smoothstep(0.25, 0.85, th) * (1.0 - ashore);
    float body = exp(-d * d / (d < 0.0 ? 0.09 : 0.5)) * (1.0 - ashore);
    float A = L * on * (0.35 + 0.65 * near);
    light += A * (lip * (0.8 + 0.5 * br) + pour * 0.95 + body * 0.17);
    core += A * lip * (0.25 + 0.6 * br) * (0.3 + L);
    // foam left behind the front. It ages where it lies
    float speed = 2.0;
    float back = max(d, 0.0);
    float age = back / speed + max(since - 1.2, 0.0) * 0.8;
    float here = smoothstep(-0.03, 0.02, d) * br * smoothstep(5.2, 3.6, z);
    float ed = exp(-back * back / 0.012) * smoothstep(0.03, 1.0, wash + 0.2) * exp(-max(since - 0.4, 0.0) * 0.6);
    float am = here * (0.25 + 0.95 * L) * exp(-age * 0.75) * exp(-max(since, 0.0) * 0.28);
    if (am > best) { best = am; drift = vec2(uV[i].x * 3.7, -f0 * 0.75); fresh = exp(-age * 1.1); }
    foam += am;
    light += ed * here * (0.25 + 0.8 * L) * ashore * 0.9;
    core += ed * here * L * ashore * 0.45;
    film = max(film, smoothstep(-0.02, 0.05, d) * ashore * exp(-max(since - 1.5, 0.0) * 0.55));
    // what the wash has touched keeps glittering
    float reach = -(0.55 + 1.55 * h + 0.32 * wob(p.x * 1.7, uV[i].x + 2.0)) * smoothstep(0.0, 1.4, since);
    dust += smoothstep(-0.05, 0.12, z - reach) * smoothstep(1.2, -0.2, z) * step(0.0, since) * (0.12 + 0.88 * L) * exp(-max(since, 0.0) * 0.2);
    // its light mirrored in the water and wet sand in front of it
    float dz = max(f0 - z, 0.0);
    float hy = dz * k, hh = 0.12 + 0.75 * h * mix(1.0, 0.4, br);
    float u2 = pitchAt(p + vec2(dz * sx + rip * dz * 0.12, dz));
    mirror += prof(i, u2).g * on * (0.3 + 0.7 * near) * smoothstep(hh * 1.7, 0.0, hy + rip * 0.12) * smoothstep(0.0, 0.3, dz) * exp(-dz * 0.14) * (1.0 - ashore);
  }

  // struck notes stir small swirls
  for (int i = 0; i < NE + uZero_; i++) {
    vec4 e = uE[i];
    if (e.w <= 0.0) continue;
    vec2 o = (p - e.xy) * vec2(1.0, 0.75);
    float r = length(o), R = 0.25 + 0.5 * sqrt(e.z);
    float g = exp(-r * r / (R * R));
    if (g < 0.01) continue;
    float an = atan(o.y, o.x) + 2.6 * log(r / R + 0.12) - e.z * 1.3;
    float arm = 0.5 + 0.5 * sin(an * 2.0 + float(i));
    light += e.w * g * (0.4 + 0.6 * arm) * exp(-e.z * 0.9) * uStir * smoothstep(0.0, 0.12, e.z) * smoothstep(0.4, 1.4, z);
  }

  // lace: threads thin out and open as the foam ages
  vec2 fp = p + drift;
  fp += 0.55 * vec2(vnoise(fp * 0.8 + 21.0), vnoise(fp * 0.8 + 9.0)) + 0.16 * vec2(vnoise(fp * 2.9), vnoise(fp * 2.9 + 9.0));
  float w1 = web(fp * vec2(2.5, 2.1)), w2 = web(fp * vec2(7.0, 5.6) + 4.0);
  float aa = px * 2.4, open = 1.0 - fresh;
  float n3 = vnoise(fp * 1.3 + 3.0);
  float t1 = mix(0.0, 0.34, open) + 0.16 * (n3 - 0.5), t2 = mix(-0.05, 0.36, open) + 0.2 * (n3 - 0.5);
  float l1 = smoothstep(t1 - aa, t1 + 0.2 + aa, w1), l2 = smoothstep(t2 - aa * 2.6, t2 + 0.26 + aa * 2.6, w2);
  float lace = l1 * (0.35 + 0.65 * l2) + 0.35 * l2 * smoothstep(0.2, 0.7, n3);
  lace = mix(lace, 0.3 + 0.3 * fresh, smoothstep(0.15, 0.6, aa));
  float patchy = 0.3 + 1.0 * vnoise(fp * 0.7 + 3.0);
  float lf = foam * lace * patchy * uLace * 1.7;
  light += lf + foam * 0.13;
  core += lf * lf * 0.5;

  // points
  float gl = (glitter(p, 11.0, 0.6, pw) + glitter(p + 3.3, 23.0, 0.6, pw)) * smoothstep(0.2, 0.75, vnoise(p * 1.9 + 5.0));
  float pts = gl * dust * 1.6 + gl * foam * 1.1 + gl * 0.06 * smoothstep(-1.0, 0.5, z);

  // surface
  float fade = 1.0 / (1.0 + dist * dist * 0.012);
  vec2 rp = p * vec2(1.0, 1.3);
  vec2 rn = vec2(vnoise(rp * 2.1 + vec2(0.0, t * 0.5)) - vnoise(rp * 2.1 + vec2(0.35, t * 0.5)), vnoise(rp * 2.4 + vec2(5.0, -t * 0.6)) - vnoise(rp * 2.4 + vec2(5.0, 0.35 - t * 0.6)));
  rn += 0.5 * vec2(vnoise(rp * 6.7 + vec2(t * 0.7, 0.0)) - vnoise(rp * 6.7 + vec2(0.4 + t * 0.7, 0.0)), vnoise(rp * 6.1 + vec2(9.0, t * 0.9)) - vnoise(rp * 6.1 + vec2(9.0, 0.4 + t * 0.9)));
  float water = max(film, smoothstep(-0.1, 0.4, z));
  vec3 N = normalize(vec3(vN.x, vN.y, vN.z) + vec3(rn.x, 0.0, rn.y) * mix(0.03, 0.34, smoothstep(0.0, 1.2, z)) * fade);
  float cs = max(dot(N, -V), 0.0);
  float fr = 0.03 + 0.97 * pow(1.0 - cs, 5.0);
  vec3 R = reflect(V, N);
  R.y = abs(R.y);
  vec3 refl = sky(R);
  vec3 sea = uNight * 0.55 + uGlow * 0.006;
  float grain = vnoise(p * 46.0) * 0.5 + vnoise(p * 19.0) * 0.5;
  vec3 sand = (uSand * (0.055 + 0.035 * grain * smoothstep(0.05, 0.0, px)) + uNight * 0.4) * mix(1.0, 0.42, wet);
  float shine = max(water, wet * 0.75);
  vec3 col = mix(sand, sea, smoothstep(-0.4, 0.8, z)) * (1.0 - fr * shine) + refl * fr * shine;
  float mir = mirror * mix(0.07, 0.55, pow(1.0 - cs, 2.0)) * shine * uShine;
  light = light * 1.0;
  col += uGlow * (light + mir) * 0.95 + uBright * (core * 0.8 + light * light * 0.12);
  col += mix(uGlow, uBright, 0.55) * pts;
  // the far sea dissolves into the horizon
  col = mix(col, sky(normalize(vec3(V.x, 0.0, V.z))), smoothstep(26.0, 260.0, dist) * 0.92);
  fragColor = vec4(col, 1.0);
}`;
const COPY = PRELUDE + `uniform sampler2D uSrc;
void main() {
  vec3 c = texture(uSrc, vUv).rgb;
  float m = max(c.r, max(c.g, c.b));
  float t = m < 0.35 ? m : 0.35 + 0.6 * (1.0 - exp(-(m - 0.35) / 0.6));
  fragColor = vec4(c * t / max(m, 1e-4), 1.0);
}`;

const palettes: Palette[] = [
  // night, horizon, sparkle, bright sparkle, sand
  { id: 'vaadhoo', name: 'Blue tide', colors: ['#02040c', '#1b3a5c', '#1f86ff', '#a8ecff', '#6d6a72'], dark: true },
  { id: 'afterglow', name: 'Afterglow', colors: ['#04050f', '#6e3a34', '#2c9dff', '#c8f3ff', '#7a5f5a'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#020a0b', '#12424a', '#12c9a0', '#c9ffe6', '#5f6a62'], dark: true },
  { id: 'violet', name: 'Violet', colors: ['#070412', '#3b2a63', '#7a5cff', '#e2d4ff', '#5e556b'], dark: true },
];

type Wave = { t: number; seed: number; h: Float32Array; l: Float32Array; on: boolean };
const APPROACH = 5.4, BORE = 1.7, FAR = 15;

class SeaSparkle implements ArtworkInstance {
  private gl: GL;
  private pSky: Program; private pSea: Program; private pCopy: Program;
  private smooth: SmoothTarget | null = null;
  private mesh: Mesh;
  private profTex: WebGLTexture;
  private profData = new Float32Array(PW * NW * 4);
  private hear = new Hear(0.35, 0.5);
  private waves: Wave[] = [];
  private uW = new Float32Array(NW * 4); private uV = new Float32Array(NW * 4); private uE = new Float32Array(NE * 4);
  private next = 0; private seedN = 1; private evN = 0; private kickPrev = 0; private clock = 0;
  private prevHit = new Float32Array(SPEC_N);
  private pal = palettes[0];
  constructor(private ctx: ArtContext) {
    const gl = (this.gl = ctx.gl);
    this.pSky = ctx.program('sparkle.sky', SKY_FRAG);
    this.pSea = ctx.program('sparkle.sea', SEA_FRAG, SEA_VERT);
    this.pCopy = ctx.program('sparkle.copy', COPY);
    // a sheet of water that gets finer where the waves are
    const nx = ctx.preview ? 90 : 190, nz = ctx.preview ? 130 : 300, v = new Float32Array((nx + 1) * (nz + 1) * 2), idx = new Uint32Array(nx * nz * 6);
    for (let j = 0, o = 0; j <= nz; j++) {
      const s = j / nz, d = s < 0.08 ? 0.9 + (2.6 - 0.9) * (s / 0.08) : s < 0.86 ? 2.6 + 12.4 * Math.pow((s - 0.08) / 0.78, 1.15) : 15 * Math.pow(160, (s - 0.86) / 0.14);
      for (let i = 0; i <= nx; i++) { v[o++] = (i / nx) * 2 - 1; v[o++] = d; }
    }
    for (let j = 0, o = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; idx[o++] = a; idx[o++] = a + 1; idx[o++] = b; idx[o++] = b; idx[o++] = a + 1; idx[o++] = b + 1; }
    this.mesh = new Mesh(gl, v, [2], idx);
    this.profTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.profTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, PW, NW, 0, gl.RGBA, gl.FLOAT, this.profData);
    for (const [k, x] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
    for (let i = 0; i < NW; i++) this.waves.push({ t: 0, seed: 0, h: new Float32Array(SPEC_N), l: new Float32Array(SPEC_N), on: false });
    // open with a sea that is already moving
    for (let i = 0; i < 4; i++) this.spawn(i * 3.1);
  }
  private spawn(t = 0) {
    let w = this.waves.find((q) => !q.on);
    if (!w) w = this.waves.reduce((a, b) => (a.t > b.t ? a : b));
    w.on = true; w.t = t; w.seed = (this.seedN++ * 2.399) % 31;
    for (let k = 0; k < SPEC_N; k++) { w.h[k] = 0.12 + 0.1 * Math.sin(k * 0.3 + w.seed); w.l[k] = 0.14; }
  }
  resize(w: number, h: number) {
    if (this.smooth && this.smooth.w === w && this.smooth.h === h) return;
    this.smooth?.dispose();
    this.smooth = new SmoothTarget(this.gl, w, h, this.ctx.caps.floatRT, this.ctx.tier >= 1 ? 4 : 2);
  }
  setPalette(p: Palette) { this.pal = p; }

  private step(f: Frame) {
    const H = this.hear, dt = f.dt, tide = 0.65 + 0.7 * (f.params.tide ?? 0.5);
    H.update(f);
    this.clock += dt;
    const kick = f.audio.kick > 0.35 && f.audio.kick > this.kickPrev + 0.1; this.kickPrev = f.audio.kick;
    this.next -= dt * tide;
    // a new wave rises about every three seconds, on a beat if there is one
    if (this.next < 0 && (kick || this.next < -0.7)) { this.spawn(); this.next = 2.9; }
    for (const w of this.waves) {
      if (!w.on) continue;
      w.t += dt * tide;
      if (w.t > APPROACH + BORE + 14) { w.on = false; continue; }
      const live = Math.min(1, w.t / 1.2);
      if (w.t < APPROACH + 0.2) for (let k = 0; k < SPEC_N; k++) {
        w.h[k] = env(w.h[k], 0.1 + 0.9 * H.spec[k] * live, f.realDt, 0.09, 0.9);
        w.l[k] = env(w.l[k], 0.1 + (0.75 * H.spec[k] * H.spec[k] + 0.9 * H.hit[k]) * live, f.realDt, 0.05, 0.75);
      }
    }
  }
  private upload(shape: number) {
    const d = this.profData, G = [0.383, 0.242, 0.061, 0.006];
    const smooth = (a: Float32Array, x: number, s: number) => {
      let v = 0, n = 0; const c = Math.round(x), R = Math.ceil(s * 2.5);
      for (let j = c - R; j <= c + R; j++) { const w = Math.exp(-((j - x) ** 2) / (2 * s * s)); v += w * a[Math.max(0, Math.min(63, j))]; n += w; }
      return v / n;
    };
    void G;
    this.waves.forEach((w, i) => {
      for (let j = 0; j < PW; j++) { const x = (j / (PW - 1)) * 63, o = (i * PW + j) * 4; d[o] = w.on ? smooth(w.h, x, shape) : 0; d[o + 1] = w.on ? smooth(w.l, x, 0.7) : 0; }
      const o = i * 4, t = w.t;
      const a = Math.min(1, t / APPROACH), b = Math.max(0, Math.min(1, (t - APPROACH) / BORE)), s = t - APPROACH - BORE;
      const z = t < APPROACH ? 3.3 + (FAR - 3.3) * (1 - a) * (0.55 + 0.45 * (1 - a)) : 3.3 * (1 - b) * (1 - 0.12 * Math.sin(b * Math.PI));
      this.uW[o] = z;
      this.uW[o + 1] = s <= 0 ? 0 : s < 1.5 ? Math.sin((s / 1.5) * Math.PI / 2) : Math.max(-0.25, Math.cos(Math.min(1, (s - 1.5) / 4.2) * Math.PI * 0.58));
      this.uW[o + 2] = s <= 0 ? -1 : s;
      this.uW[o + 3] = w.on ? Math.min(1, t / 1.6) * Math.min(1, Math.max(0, (14 - s) / 3)) : 0;
      this.uV[o] = w.seed; this.uV[o + 1] = t;
    });
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.profTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PW, NW, gl.RGBA, gl.FLOAT, d);
  }

  render(f: Frame, out: Target) {
    const gl = this.gl, S = this.smooth; if (!S) return;
    this.step(f); this.upload(1.5);
    const c = this.pal.colors.map(lin);
    const zoom = 0.75 + 0.5 * (f.params.zoom ?? 0.5), fov = 0.82 / zoom;
    const eyeH = 0.95 + 2.3 * (f.params.height ?? 0.3), eye: V3 = [0, eyeH, -4.0];
    const yaw = 0.32 * Math.tanh(f.orbit.yaw * 0.8), pitch = -(0.035 + 0.075 * eyeH) + Math.max(-0.12, Math.min(0.2, -f.orbit.pitch * 0.3));
    const cp = Math.cos(pitch), fw: V3 = [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp];
    const view = lookAt(eye, [eye[0] + fw[0], eye[1] + fw[1], eye[2] + fw[2]]), P = perspective(fov, f.aspect, 0.1, 4000), VP = mul(P, view);
    const ty = Math.tan(fov / 2), tx = ty * f.aspect;
    // lookAt's right hand points to -x when looking along +z: mirror so low notes stay on the left
    const flip = new Float32Array(VP); for (const i of [0, 4, 8, 12]) flip[i] = -VP[i];
    const right: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)], up: V3 = [-Math.sin(yaw) * Math.sin(pitch), cp, -Math.cos(yaw) * Math.sin(pitch)];

    // struck notes stir the water
    for (let i = 0; i < NE; i++) this.uE[i * 4 + 2] += f.dt;
    let bi = -1, bv = 0.35;
    for (let k = 0; k < SPEC_N; k++) { const r = this.hear.hit[k] - this.prevHit[k]; if (r > 0.25 && this.hear.hit[k] > bv) { bv = this.hear.hit[k]; bi = k; } this.prevHit[k] = this.hear.hit[k]; }
    const D0 = 8.6, half = tx * D0 * 0.93;
    if (bi >= 0) {
      const o = (this.evN++ % NE) * 4, d = 6 + 8 * ((this.evN * 0.618) % 1);
      this.uE[o] = (bi / 63 * 2 - 1) * half * Math.pow(d / D0, 0.9); this.uE[o + 1] = d + eye[2]; this.uE[o + 2] = 0; this.uE[o + 3] = bv;
    }

    S.begin(0, 0, 0, 1);
    gl.disable(gl.DEPTH_TEST);
    this.pSky.use().f('uTime', this.clock).f('uLens', tx, ty, 2 * ty / S.h).v3('uNight', c[0]).v3('uHorizon', c[1]).v3('uGlow', c[2]).v3('uBright', c[3]).v3('uSand', c[4]);
    const lc = this.pSky.loc('uCam'); if (lc) gl.uniformMatrix3fv(lc, false, new Float32Array([...right, ...up, ...fw]));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    this.pSea.use().f('uTime', this.clock).v3('uNight', c[0]).v3('uHorizon', c[1]).v3('uGlow', c[2]).v3('uBright', c[3]).v3('uSand', c[4])
      .v3('uEye', eye).f('uBay', 0.1, 0.0, half, D0).f('uHigh', 0.4 + 1.2 * (f.params.swell ?? 0.5)).f('uSide', tx * 1.08, Math.cos(yaw), Math.sin(yaw), 0)
      .f('uLace', 0.3 + 1.4 * (f.params.foam ?? 0.5)).f('uShine', 0.4 + 1.2 * (f.params.shine ?? 0.5)).f('uStir', 0.7).f('uPix', Math.max(1, S.h / 1000)).tex('uProf', this.profTex);
    setM4(gl, this.pSea.loc('uVP'), flip);
    gl.uniform4fv(this.pSea.loc('uW[0]'), this.uW); gl.uniform4fv(this.pSea.loc('uV[0]'), this.uV); gl.uniform4fv(this.pSea.loc('uE[0]'), this.uE);
    this.mesh.draw();
    S.end();
    this.pCopy.use().tex('uSrc', S.tex); blit(gl, out);
  }
  dispose() {
    this.smooth?.dispose(); this.mesh.dispose(); this.gl.deleteTexture(this.profTex);
    for (const p of [this.pSky, this.pSea, this.pCopy]) p.dispose();
  }
}

export const sparkle: ArtworkDef = {
  id: 'sparkle',
  name: 'Sea Sparkle',
  collection: 'Living Light',
  blurb: 'Glowing plankton in the waves of a night beach. Each wave rises in the shape of the music, low notes left and high notes right, then breaks and washes up the sand as light.',
  palettes,
  roles: ['Night', 'Horizon', 'Sparkle', 'Bright sparkle', 'Sand'],
  tint: 2,
  controls: [
    { id: 'swell', label: 'Swell', hint: 'How high the music lifts the waves', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'tide', label: 'Tide', hint: 'How often waves come in', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'foam', label: 'Foam', hint: 'How much lace the waves leave behind', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'shine', label: 'Reflections', hint: 'How clearly wet sand and water mirror the light', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'height', label: 'Height', hint: 'Stand on the sand or look down from a dune', min: 0, max: 1, step: 0.01, default: 0.3, group: 'camera' },
    { id: 'zoom', label: 'Zoom', hint: 'Wide view or closer to the waves', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.034, bloom: 0.11, vignette: 0.2, lift: [0.002, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new SeaSparkle(ctx),
  draggable: true,
  drift: 0.3,
  variants: [
    { name: 'Night Shore', params: {}, palette: 'vaadhoo' },
    { name: 'Afterglow', params: { height: 0.6 }, palette: 'afterglow' },
  ],
};
