// Turntable — a record player photographed up close. The record is the song: the
// needle cuts what you hear into the groove, which winds outward turn by turn, low
// notes on the inner side of each turn and high notes on the outer side. Loud notes
// catch the lamp, quiet ones stay dark, and the fresh cut glows until it cools.
//
// Real geometry (lib/product) with smooth edges, lit by two area lights; the grooves
// scatter light across themselves like real vinyl, so the shine stands still while
// the music turns through it. A soft lens blur finishes the photograph.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { Mesh, SmoothTarget, add, cross, lookAt, mul, norm, orbitEye, perspective, scale, setM4, sub, type M4, type V3 } from './lib/solid';
import { GEO_IN, GEO_VERT, Geo, LIGHT_GLSL, MATERIAL_GLSL, bezier, place, profile } from './lib/product';

const TAU = Math.PI * 2, REV = 1.8;             // seconds per turn at 33 1/3
const LABEL = 0.335, SEGS = 12, FLOOR = -0.8, DECK = -0.17;
const HEAD = PRELUDE.replace('in vec2 vUv;', GEO_IN) + LIGHT_GLSL + `
uniform vec3 uBg;
uniform vec2 uFocus;                             // distance in focus, strength
uniform vec4 uSegA[${SEGS}];                     // the arm as bars: ends and radius, for its shadow and reflection
uniform vec4 uSegB[${SEGS}];
vec4 photo(vec3 c) { float d = length(uEye - vP); return vec4(c, (1.0 - uFocus.x / d) * uFocus.y); }
float armShade(vec3 P, vec3 L, float blur, float thin) {
  float s = 0.0;
  for (int i = 0; i < ${SEGS} + uZero_; i++) {
    vec4 a = uSegA[i];
    if (a.w > 0.0 && a.w < thin && (thin > 0.5 || a.w > 0.01)) {
      vec2 q = raySeg(P, L, a.xyz, uSegB[i].xyz);
      float pen = 0.006 + q.y * blur;
      s = max(s, min(1.0, 1.5 * a.w / pen) * (1.0 - smoothstep(a.w - pen, a.w + pen, q.x)) * smoothstep(0.0, 0.01, q.y));
    }
  }
  return s;
}
`;

const RECORD = HEAD + TRAIL_GLSL + `
uniform sampler2D uLabel;
uniform vec3 uRec, uAccent, uMetal, uWarm, uCool;
uniform float uRot, uNeedle, uRn, uBand, uShine, uGlow, uRev, uAge;
void main() {
  vec3 V = normalize(uEye - vP), N = normalize(vN);
  vec2 q = vP.xz;
  float r = length(q), a = atan(q.y, q.x), px = max(fwidth(r), 1e-5);
  vec3 T = vec3(-q.y, 0.0, q.x) / max(r, 1e-3);
  vec3 L = normalize(uKey[0] - vP);
  float sh = 1.0 - 0.86 * armShade(vP, L, 0.16, 1.0);
  // where in the song: the spiral that leaves the needle
  float ph = fract((a - uNeedle) / 6.2831853);
  float tf = (r - uRn) / uBand - ph, k = floor(tf), w = tf - k;
  float ago = max(0.0, (k + ph) * uRev);
  float played = step(0.0, k) * smoothstep(0.968, 0.945, r) * smoothstep(uAge, uAge - 0.6, ago);
  // several taps across a pixel, so thin notes never shimmer on the far side
  vec2 m = vec2(0.0);
  float fp = clamp(px / uBand, 0.012, 0.6);
  for (int i = 0; i < 4 + uZero_; i++) m += trail(clamp(w + (float(i) - 1.5) * 0.3 * fp, 0.0, 1.0), ago);
  m *= 0.25 * played;
  float v = m.x * m.x * (3.0 - 2.0 * m.x);
  // fine grooves, fading to an even tone before they get finer than a pixel
  float sp = uBand / max(1.0, floor(uBand / 0.0046 + 0.5));
  float gp = (played > 0.5 ? w * uBand : r) / sp;
  float fine = smoothstep(0.30, 0.13, px / sp);
  float ring = hash12(vec2(floor(gp), played > 0.5 ? 3.0 : 7.0));
  float groove = mix(0.62, 0.24 + 0.76 * smoothstep(-0.55, 0.6, cos(6.2831853 * gp)), fine);
  float land = smoothstep(0.0, 0.10, w) * smoothstep(1.0, 0.90, w);
  land = mix(1.0, land, played * smoothstep(0.5, 0.2, px / (uBand * 0.1)));
  float cut = smoothstep(${(LABEL + 0.055).toFixed(3)}, ${(LABEL + 0.062).toFixed(3)}, r) * smoothstep(0.975, 0.968, r);
  // what was on the record before: soft bands of an older song
  float b = a - uRot;
  float old = smoothstep(0.25, 0.8, vnoise(vec2(r * 34.0, 1.5)) * 0.65 + mix(0.5, vnoise(vec2(r * 110.0, 6.5)), smoothstep(0.012, 0.004, px)) * 0.35);
  old *= 0.75 + 0.5 * vnoise(vec2(cos(b), sin(b)) * 3.0 + floor(r * 60.0) * 3.7);
  float quiet = mix(0.16 + 0.42 * old + 0.16 * (ring - 0.5) * fine, 0.06, played);
  float body = quiet + 1.5 * v;
  // the shine of the grooves: narrow along the groove, wide across it; louder grooves scatter further
  float al = 0.055 + 0.10 * uShine + 0.26 * v * (0.35 + uShine);
  float h1 = lines(vP, vec3(0.0, 1.0, 0.0), V, T, uKey[0], al, 1.15) * sh;
  float h2 = lines(vP, vec3(0.0, 1.0, 0.0), V, T, uRim[0], al * 0.8, 1.0);
  vec3 tone = mix(uWarm, uCool, smoothstep(0.15, 0.9, w) * played);
  vec3 shine = (uKey[3] * h1 * 0.36 + uRim[3] * h2 * 0.30) * mix(vec3(1.0), tone * 1.25, played * 0.75);
  vec3 col = uRec * lit(vP, N, sh) * 0.9;
  col += shine * groove * land * body * cut;
  // away from the lamp, loud grooves still show their colour faintly
  col += tone * (v * 0.10 + m.y * m.y * 0.34 * exp(-ago * 0.16)) * groove * land * cut;
  // the smooth skin over it all: a soft mirror, clearer on the rim and by the label
  float fr = 0.045 + 0.5 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  float smoothSkin = mix(1.0, 0.35, cut);
  float mirror = armShade(vP, R, 0.10, 0.04);
  col += reflected(vP, R, mix(0.05, 0.22, cut)) * fr * smoothSkin * (1.0 - 0.7 * mirror) * mix(0.4, 1.0, sh);
  col += uMetal * uKey[3] * mirror * fr * 0.18;
  // the fresh cut, still glowing
  float hot = played * smoothstep(0.0, 0.02, ago) * exp(-ago / (0.15 + 1.3 * uGlow));
  float heat = v + m.y * m.y * 0.7;
  col += mix(uAccent, uAccent * 0.6 + uKey[3] * 0.18, smoothstep(0.5, 1.2, heat)) * hot * heat * land * groove * (0.8 + 4.2 * uGlow);
  // the paper label
  float lr = r / ${LABEL.toFixed(3)};
  if (lr < 1.02) {
    vec2 lu = vec2(cos(b), sin(b)) * lr * 0.5 + 0.5;
    vec3 paper = texture(uLabel, lu).rgb;
    paper *= paper;
    vec3 lc = paper * lit(vP, N, sh) * (1.0 - 0.25 * smoothstep(0.03, 0.0, abs(lr - 0.42)) * 0.4);
    lc += reflected(vP, R, 0.45) * 0.035 * sh;
    lc *= 1.0 - 0.55 * smoothstep(0.075, 0.045, r);      // the hole's shadow round the spindle
    col = mix(col, lc, 1.0 - smoothstep(1.0 - px * 4.0, 1.0 + px * 2.0, lr));
  }
  fragColor = photo(col);
}`;

const METER = HEAD + `
uniform vec3 uVu[2];                             // the two meters: centre x, z and needle 0..1
// a meter face lit from behind: scale, red end, needle and its shadow
vec3 meter(vec2 p, float v, vec3 lamp) {
  float px = max(fwidth(p.y), 1e-5);
  vec2 q = p - vec2(0.0, 0.118); q.y = -q.y;     // the pivot, below the window
  float r = length(q), a = atan(q.x, q.y), R = 0.172, span = 0.80;
  vec3 c = mix(lamp, vec3(dot(lamp, vec3(0.333))), 0.25) * (0.52 - 0.26 * dot(p, p) / 0.03);
  vec3 ink = vec3(0.045, 0.035, 0.03), red = vec3(0.62, 0.07, 0.03);
  float in_ = smoothstep(span + 0.006, span - 0.006, abs(a)), hot = smoothstep(0.375, 0.385, a);
  c = mix(c, ink, (1.0 - smoothstep(0.0, px * 1.5, abs(r - R) - 0.0008)) * in_ * (1.0 - hot));
  c = mix(c, red, (1.0 - smoothstep(0.0, px * 1.5, abs(r - R - 0.0035) - 0.0042)) * in_ * hot);
  float st = 2.0 * span / 10.0, k = floor((a + span) / st + 0.5), off = abs(a + span - k * st) * r;
  float len = mod(k, 2.0) < 0.5 ? 0.020 : 0.011;
  float tick = (1.0 - smoothstep(0.0, px * 1.5, off - 0.0009)) * smoothstep(R - px, R, r) * smoothstep(R + len + px, R + len, r) * step(abs(k - 5.0), 5.5);
  c = mix(c, mix(ink, red, step(7.5, k)), tick);
  float na = -span + 2.0 * span * v;
  vec2 d = vec2(sin(na), cos(na)), s = q - vec2(0.004, -0.005);
  float ds = abs(s.x * d.y - s.y * d.x), dn = abs(q.x * d.y - q.y * d.x), tip = smoothstep(R + 0.016, R + 0.013, r);
  c *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.006, ds)) * tip;
  return mix(c, ink * 0.6, (1.0 - smoothstep(0.0, px * 1.4, dn - 0.0013)) * tip);
}
void main() {
  vec3 V = normalize(uEye - vP);
  int m = distance(vP.xz, uVu[0].xy) < distance(vP.xz, uVu[1].xy) ? 0 : 1;
  vec3 k = uKey[3] * (dot(uBg, vec3(1.0)) > 1.0 ? 0.62 : 0.42);
  vec3 f = meter(vP.xz - uVu[m].xy, uVu[m].z, k);
  fragColor = photo(f + uKey[3] * 0.03 * softRect(vP, reflect(-V, vec3(0.0, 1.0, 0.0)), uKey[0], uKey[1], uKey[2], 0.08));
}`;

const SOLID = HEAD + MATERIAL_GLSL + TRAIL_GLSL + `
uniform float uStrobe, uDrift, uLampA, uIsArm;
uniform vec3 uAccent;
void main() {
  vec3 V = normalize(uEye - vP), N = normalize(vN);
  if (dot(N, V) < 0.0) N = -N;
  int id = int(vU.z + 0.5);
  vec4 A = uMatA[id]; vec2 B = uMatB[id];
  float sh = 1.0;
  float r = length(vP.xz);
  vec3 L = normalize(uKey[0] - vP);
  if (uIsArm < 0.5) sh = 1.0 - 0.8 * armShade(vP, L, 0.16, 1.0);
  vec3 col;
  if (id == 6) {
    // the platter: turned metal, every ring a fine line that catches the lamp
    vec3 T = vec3(-vP.z, 0.0, vP.x) / max(r, 1e-3);
    float turnd = 0.85 + 0.15 * vnoise(vec2((N.y > 0.9 ? r * 420.0 : vP.y * 260.0), 0.5));
    vec3 hi = uKey[3] * lines(vP, N, V, T, uKey[0], 0.30, 0.8) * sh + uRim[3] * lines(vP, N, V, T, uRim[0], 0.26, 0.8);
    col = A.rgb * (0.30 * lit(vP, N, sh) + hi * 0.25 * turnd + 0.30 * reflected(vP, reflect(-V, N), 0.5));
    // rows of strobe dots round the bevel; in the strobe lamp they stand still, elsewhere they blur into a band
    if (uStrobe > 0.5) {
      float ny = N.y, on = smoothstep(0.35, 0.5, ny) * smoothstep(0.95, 0.85, ny);
      float vv = clamp((r - 1.062) / 0.052, 0.0, 1.0) * 3.0, row = min(floor(vv), 2.0);
      float n = 150.0 + row * 6.0;
      float an = atan(vP.z, vP.x), u = (an + uDrift * (1.0 - row * 0.6)) / 6.2831853 * n;
      vec2 c = vec2((fract(u) - 0.5) * 6.2831853 * r / n, (fract(vv) - 0.5) * 0.026);
      float d = length(c), pw = max(fwidth(vv) * 0.026, fwidth(r));
      float dotm = smoothstep(0.0098 + pw, 0.0098 - pw, d);
      float near = 1.0 - smoothstep(0.16, 0.85, abs(mod(an - uLampA + 3.14159265, 6.2831853) - 3.14159265));
      float avg = 0.30 * smoothstep(0.5, 0.36, abs(fract(vv) - 0.5));
      float bright = mix(avg, dotm, 0.4 + 0.6 * near);
      vec3 lampc = uAccent * near * near * 0.5;
      col = mix(col, col * 0.18 + bright * (col * 1.3 + A.rgb * (0.10 + lampc)), on);
      // the dots are also a meter: low notes left, high notes right, louder lights more rows
      vec2 m = vec2(0.0);
      float at = clamp((1.0 - abs(an) / 3.14159265) * 1.10 - 0.05, 0.0, 1.0);
      for (int i = 0; i < 3 + uZero_; i++) m += trail(at, float(i) * 0.016);
      m /= 3.0;
      float lv = max(m.x, m.y * 0.9), need = 0.12 + 0.27 * (2.0 - row);
      float g = smoothstep(need, need + 0.24, lv);
      col += mix(uAccent, uAccent * 0.55 + uKey[3] * 0.22, 0.25 + 0.5 * m.y) * g * on * (dotm * 1.5 + 0.10 * exp(-d * 90.0));
    }
    sh *= 1.0;
  } else {
    float rough = A.a;
    if (id == 0 && B.x > 0.5) {
      // brushed along its length
      float pw = fwidth(vP.z);
      A.rgb *= 1.0 + 0.30 * (vnoise(vec2(vP.x * 2.5, vP.z * 150.0)) - 0.5) * smoothstep(0.012, 0.004, pw) + 0.16 * (vnoise(vec2(vP.x * 1.3 + 7.0, vP.z * 38.0)) - 0.5);
    }
    col = surface(vP, N, V, A.rgb, rough, B.x, B.y, sh);
    if (id == 0) {
      // the deck under the platter: a dark contact line, then a soft shadow leaning away from the lamp
      vec2 o = vP.xz + L.xz / max(L.y, 0.2) * 0.10;
      float edge = length(o) - 1.11;
      float s = 0.75 * (1.0 - smoothstep(-0.12, 0.13, edge));
      s = max(s, 0.85 * exp(-max(r - 1.11, 0.0) / 0.03));
      col *= 1.0 - s;
      vec2 lp = vP.xz - 1.17 * vec2(cos(uLampA), sin(uLampA));
      col += uAccent * 0.16 * uStrobe * exp(-dot(lp, lp) * 40.0);
    }
    if (id == 5) col += uAccent * 0.9;
  }
  fragColor = photo(col);
}`;

const WOOD = HEAD + MATERIAL_GLSL + `
uniform vec3 uBody, uHalf;
uniform float uKind;                             // 0 lacquer, 1 wood, 2 the table
void main() {
  vec3 V = normalize(uEye - vP), N = normalize(vN);
  if (dot(N, V) < 0.0) N = -N;
  if (uKind > 1.5) {
    // the table: a pool of lamp light that ends in the dark of the room
    vec2 d = max(abs(vP.xz - vec2(uHalf.z, 0.0)) - uHalf.xy, 0.0);
    float e = length(d);
    float s = 1.0 - 0.8 * exp(-e / 0.16) - 0.18 * exp(-e / 0.8);
    float lum = dot(uBg, vec3(0.333));
    vec3 c = uBg * (0.75 + mix(1.5, 0.22, smoothstep(0.1, 0.5, lum)) * lit(vP, N, 1.0)) * s;
    fragColor = photo(mix(c, uBg, smoothstep(2.0, 7.5, length(vP.xz))));
    return;
  }
  vec3 base = uBody;
  float rough = 0.30, coat = 0.9;
  if (uKind > 0.5) {
    // grain running along the length, with slow figure and dark pores
    vec2 g = abs(N.x) > 0.7 ? vP.zy * vec2(4.0, 5.0) : vec2(vP.x * 0.55, vP.z + vP.y * 0.83) * vec2(1.0, 3.2);
    float f = fbm(g * vec2(1.0, 1.4) + 3.1, 3);
    float rings = 0.5 + 0.5 * sin((g.y * 2.3 + f * 4.2) * 6.2831853);
    float fibre = vnoise(g * vec2(9.0, 95.0)) * 0.6 + vnoise(g * vec2(22.0, 210.0)) * 0.4;
    base *= 0.85 + 0.6 * rings * (0.5 + 0.5 * f) + 0.6 * (fibre - 0.4);
    base = mix(base, base * vec3(1.25, 0.95, 0.72), 0.5 * f);
    rough = 0.42 - 0.1 * fibre; coat = 0.7;
  }
  fragColor = photo(surface(vP, N, V, max(base, 0.0), rough, 0.0, coat, 1.0));
}`;

// lens blur: every pixel gathers from the discs of light that reach it
const POST = PRELUDE + `
uniform sampler2D uTex;
uniform vec2 uPx;
uniform float uMax, uTaps, uAng;
void main() {
  vec4 c = textureLod(uTex, vUv, 0.0);
  float own = clamp(abs(c.a), 0.0, 1.0);
  vec3 sum = c.rgb; float wt = 1.0;
  if (uMax > 0.5) {
    float ang = uAng;
    for (int i = 0; i < int(uTaps) + uZero_; i++) {
      float t = (float(i) + 0.5) / uTaps, rr = sqrt(t);
      float a = ang + float(i) * 2.39996323;
      vec4 s = textureLod(uTex, vUv + vec2(cos(a), sin(a)) * rr * uMax * uPx, 0.0);
      float cs = clamp(abs(s.a), 0.0, 1.0);
      if (s.a > c.a) cs = min(cs, own);         // what lies behind never bleeds over a sharp edge
      float w = smoothstep(rr - 0.12, rr + 0.12, cs) + 0.0001;
      sum += s.rgb * w; wt += w;
    }
  }
  fragColor = vec4(max(sum / wt, 0.0), c.a);
}`;

const palettes: Palette[] = [
  // room, body, metal, record, lamp, accent (label, glow)
  { id: 'walnut', name: 'Walnut', colors: ['#130d09', '#6b3d22', '#cfc7b8', '#0d0b0b', '#ffd6a0', '#f0622d'], dark: true },
  { id: 'studio', name: 'Studio white', colors: ['#cfc9bd', '#efeae0', '#c4c0b7', '#161514', '#fff1dc', '#e8641b'] },
  { id: 'midnight', name: 'Midnight', colors: ['#090c14', '#1b2436', '#b4bdcb', '#090a0e', '#d8e2ff', '#f3a94c'], dark: true },
  { id: 'racing', name: 'Racing green', colors: ['#08100d', '#17382d', '#d0c3a6', '#0a0c0b', '#ffe6c4', '#e99a45'], dark: true },
  { id: 'cherry', name: 'Cherry', colors: ['#130709', '#3c1216', '#d3c0b8', '#5c0f12', '#ffcfae', '#ff9a5c'], dark: true },
  { id: 'lilac', name: 'Lilac', colors: ['#0f0c16', '#3a3154', '#c6bfd3', '#0e0b14', '#f3ddff', '#e98fb0'], dark: true },
];

type Setup = { at: V3; dist: number; yaw: number; pitch: number; fov: number; focus: 0 | 1 };
const VIEWS: Setup[] = [
  { at: [0.21, -0.2, 0.22], dist: 5.4, yaw: 0.30, pitch: 0.82, fov: 0.55, focus: 0 },   // the whole machine
  { at: [0.16, 0, 0.0], dist: 5.1, yaw: 0, pitch: 1.5, fov: 0.55, focus: 1 },           // straight down
  { at: [0.44, 0.02, 0.40], dist: 1.55, yaw: 0.72, pitch: 0.42, fov: 0.52, focus: 0 },  // at the needle
];

class Vinyl implements ArtworkInstance {
  private pRec: Program; private pSolid: Program; private pWood: Program; private pMeter: Program; private pPost: Program;
  private hear = new Hear(0.22, 0.4);
  private trail: Trail;
  private tgt: SmoothTarget | null = null; private mid: Target | null = null;
  private w = 1; private h = 1;
  private pal = palettes[0];
  private machine = -1;
  private meshes: { record?: Mesh; deck?: Mesh; arm?: Mesh; vu?: Mesh; body?: Mesh; table?: Mesh } = {};
  private label: WebGLTexture; private labelFor = '';
  private rot = 0; private strobe = 0; private spin = 1; private age = 0;
  private segA = new Float32Array(SEGS * 4); private segB = new Float32Array(SEGS * 4);
  private armPath: { a: V3; b: V3; r: number }[] = [];
  private matA = new Float32Array(32); private matB = new Float32Array(16);
  private vu = new Float32Array(6); private vuV = [0, 0];
  private armLen = 1.53; private pivot: V3 = [1.15, 0.17, -0.88];
  constructor(private ctx: ArtContext) {
    this.pRec = ctx.program('vinyl.record', RECORD, GEO_VERT);
    this.pSolid = ctx.program('vinyl.solid', SOLID, GEO_VERT);
    this.pWood = ctx.program('vinyl.body', WOOD, GEO_VERT);
    this.pMeter = ctx.program('vinyl.meter', METER, GEO_VERT);
    this.pPost = ctx.program('vinyl.lens', POST);
    this.trail = new Trail(ctx.gl, 2400);
    this.label = ctx.gl.createTexture()!;
  }
  resize(w: number, h: number) {
    this.w = w; this.h = h;
    this.tgt?.dispose(); this.mid?.dispose();
    this.mid = new Target(this.ctx.gl, w, h, this.ctx.caps.floatRT);
    this.tgt = new SmoothTarget(this.ctx.gl, w, h, this.ctx.caps.floatRT, this.ctx.preview ? 2 : 4);
  }
  setPalette(p: Palette) { this.pal = p; }

  /** Materials: 0 deck, 1 polished, 2 satin, 3 black, 4 accent, 5 lamp, 6 platter, 7 pale plastic. */
  private build(machine: number) {
    if (machine === this.machine) return;
    this.machine = machine;
    for (const m of Object.values(this.meshes)) m?.dispose();
    const gl = this.ctx.gl, mk = (g: Geo) => new Mesh(gl, g.verts, Geo.LAYOUT, g.index);
    const rec = new Geo().lathe(profile([[0, 0], [0.985, 0, 0.006], [1, -0.008, 0.006], [1, -0.018, 0.004], [0.97, -0.02]], 5), 0, undefined, 256);
    const tb = new Geo().lathe(profile([[0, FLOOR], [16, FLOOR], [16.1, FLOOR - 0.1]], 2), 0, undefined, 64);
    const W = machine === 2 ? 3.5 : 3.1, D = machine === 2 ? 2.7 : 2.44, cx = machine === 2 ? 0.28 : 0.22;
    const body = new Geo().box(W, DECK - 0.012 - FLOOR - 0.14, D, 0.07, 0.03, 0, place([cx, FLOOR + 0.14, 0]));
    const g = new Geo();
    g.box(W - 0.07, 0.03, D - 0.07, 0.05, 0.008, 0, place([cx, DECK - 0.03, 0]));
    for (const x of [-1, 1]) for (const z of [-1, 1]) g.lathe(profile([[0, FLOOR + 0.16], [0.17, FLOOR + 0.16, 0.01], [0.17, FLOOR + 0.02, 0.02], [0.13, FLOOR]], 3), 3, place([cx + x * (W / 2 - 0.32), 0, z * (D / 2 - 0.32)]), 32);
    // platter and spindle
    if (machine === 0) g.lathe(profile([[0.9, -0.022], [1.058, -0.022, 0.004], [1.114, -0.115, 0.006], [1.114, DECK, 0]], 4), 6, undefined, 256);
    else if (machine === 1) g.lathe(profile([[0.9, -0.022], [1.05, -0.022, 0.012], [1.05, DECK, 0]], 6), 6, undefined, 256);
    else g.lathe(profile([[0.9, -0.022], [1.09, -0.022, 0.006], [1.105, -0.06, 0.01], [1.04, DECK, 0]], 4), 6, undefined, 256);
    g.lathe(profile([[0, 0.052], [0.018, 0.05, 0.016], [0.021, -0.01, 0]], 6), 1, undefined, 32);
    const arm = new Geo(), L = this.armLen = machine === 2 ? 1.36 : 1.53;
    this.pivot = machine === 2 ? [0, 0.13, -1.36] : [1.15, 0.17, -0.88];
    const py = this.pivot[1], path: { a: V3; b: V3; r: number }[] = [];
    if (machine < 2) {
      const off = 22.5 * Math.PI / 180, dir: V3 = [-Math.sin(off), 0, Math.cos(off)];
      const J: V3 = [Math.sin(off) * 0.31, -py + 0.118, L - Math.cos(off) * 0.31];
      const tubeR = machine === 0 ? 0.023 : 0.02;
      const pts: V3[] = machine === 0
        ? [[0, 0, 0.02], ...bezier([0, -0.004, 0.30], [0, -0.02, 0.72], [J[0] + 0.30 * Math.sin(off) + 0.02, J[1] + 0.012, J[2] - 0.32 * Math.cos(off)], J, 28)]
        : [[0, 0, 0.02], ...bezier([0, -0.002, 0.10], [0.03, -0.02, 0.5], [J[0] - 0.03, J[1] + 0.02, J[2] - 0.4], J, 16)];
      arm.tube(pts, tubeR, 1, 24);
      const onShell = (p: V3, rx = 0) => place([J[0] + dir[0] * p[2] + Math.cos(off) * p[0], J[1] + p[1], J[2] + dir[2] * p[2] + Math.sin(off) * p[0]], rx, -off);
      // locking collar, shell with two slots, finger lift
      arm.lathe(profile([[0, 0.036], [0.031, 0.036, 0.004], [0.034, 0.02, 0.003], [0.034, -0.03, 0.004], [0.026, -0.036, 0.003], [0, -0.036]], 4), machine === 0 ? 2 : 3, onShell([0, 0, 0.0], Math.PI / 2), 32);
      const sm = machine === 0 ? 3 : 2;
      arm.box(0.118, 0.016, 0.235, 0.022, 0.005, sm, onShell([0, -0.012, 0.16]));
      arm.box(0.052, 0.022, 0.06, 0.012, 0.006, sm, onShell([0, -0.012, 0.045]));
      for (const x of [-0.03, 0.03]) arm.box(0.010, 0.0015, 0.095, 0.0045, 0.0005, 7, onShell([x, 0.0035, 0.175]));
      for (const x of [-0.03, 0.03]) arm.lathe(profile([[0, 0.012], [0.0095, 0.012, 0.003], [0.0095, 0, 0]], 3), 1, onShell([x, 0.004, 0.178]), 20);
      arm.tube(bezier([0.052, -0.004, 0.225], [0.085, -0.006, 0.23], [0.10, 0.0, 0.245], [0.118, 0.028, 0.275], 10).map((p) => { const q = onShell(p)([0, 0, 0], false); return q; }), 0.0055, 1, 10);
      // cartridge, stylus holder, cantilever, tip
      arm.box(0.094, 0.062, 0.15, 0.010, 0.007, 3, onShell([0, -0.076, 0.175]));
      arm.box(0.060, 0.030, 0.075, 0.008, 0.006, 4, onShell([0, -0.098, 0.245]));
      const tipZ = 0.31, can = [onShell([0, -0.092, 0.27])([0, 0, 0], false), onShell([0, -0.108, tipZ])([0, 0, 0], false)] as V3[];
      arm.tube(can, 0.0035, 1, 8);
      arm.tube([can[1], onShell([0, -0.116, tipZ + 0.001])([0, 0, 0], false)], (t) => 0.0035 - 0.0022 * t, 1, 8);
      // the back of the arm: stub and counterweight with a dial
      arm.tube([[0, 0, 0.02], [0, 0, -0.36]], 0.019, 1, 20);
      const cw = place([0, 0, -0.27], Math.PI / 2);
      arm.lathe(profile(machine === 0
        ? [[0, 0.115], [0.080, 0.115, 0.006], [0.094, 0.10, 0.004], [0.094, 0.055, 0.004], [0.088, 0.050, 0.002], [0.103, 0.044, 0.004], [0.103, -0.085, 0.012], [0, -0.085]]
        : [[0, 0.09], [0.088, 0.09, 0.012], [0.088, -0.09, 0.012], [0, -0.09]], 5), machine === 0 ? 2 : 3, cw, 48);
      // yoke
      arm.box(0.115, 0.082, 0.10, 0.018, 0.010, 2, place([0, -0.041, 0]));
      arm.lathe(profile([[0, 0.078], [0.021, 0.078, 0.005], [0.021, -0.078, 0.005], [0, -0.078]], 4), 1, place([0, 0, 0], 0, 0, Math.PI / 2), 24);
      // fixed: tower, collar, rest, cueing lever
      const at: V3 = [this.pivot[0], 0, this.pivot[2]];
      g.lathe(profile([[0, DECK + 0.075], [0.235, DECK + 0.075, 0.012], [0.235, DECK, 0]], 5), 2, place(at), 96);
      g.lathe(profile([[0, DECK + 0.115], [0.165, DECK + 0.115, 0.008], [0.165, DECK + 0.07, 0]], 5), 3, place(at), 72);
      g.lathe(profile([[0, py - 0.055], [0.062, py - 0.055, 0.006], [0.062, DECK + 0.1, 0]], 5), 1, place(at), 48);
      const rx = 1.24, rz = -0.18;
      g.lathe(profile([[0, 0.045], [0.02, 0.045, 0.004], [0.02, DECK, 0]], 4), 2, place([rx, 0, rz]), 24);
      g.box(0.075, 0.018, 0.045, 0.01, 0.005, 3, place([rx, 0.04, rz]));
      g.tube(bezier([at[0] + 0.15, DECK + 0.10, at[2] + 0.12], [at[0] + 0.2, DECK + 0.16, at[2] + 0.18], [at[0] + 0.23, DECK + 0.17, at[2] + 0.28], [at[0] + 0.24, DECK + 0.155, at[2] + 0.36], 10), 0.0095, 1, 12);
      for (let i = 0; i < pts.length - 1; i += machine === 0 ? 5 : 6) path.push({ a: pts[i], b: pts[Math.min(pts.length - 1, i + (machine === 0 ? 5 : 6))], r: tubeR });
      const at2 = (p: V3) => onShell(p)([0, 0, 0], false);
      path.push({ a: at2([0, -0.03, 0.09]), b: at2([0, -0.03, 0.235]), r: 0.05 }, { a: at2([0, -0.09, 0.27]), b: can[1], r: 0.006 }, { a: [0, 0, -0.18], b: [0, 0, -0.34], r: 0.095 });
      if (machine === 0) {
        // strobe lamp housing with its start switch, pitch fader
        const la = 2.55, lx = 1.235 * Math.cos(la), lz = 1.235 * Math.sin(la);
        g.lathe(profile([[0, DECK + 0.13], [0.066, DECK + 0.13, 0.010], [0.066, DECK, 0]], 5), 2, place([lx, 0, lz]), 48);
        g.box(0.05, 0.02, 0.012, 0.005, 0.003, 5, place([lx + 0.058, DECK + 0.085, lz - 0.036], 0, 0.55));
        g.box(0.15, 0.016, 0.11, 0.012, 0.006, 2, place([-1.12, DECK, 1.02]));
        g.box(0.10, 0.004, 0.56, 0.006, 0.002, 2, place([1.56, DECK, 0.42]));
        g.box(0.014, 0.002, 0.46, 0.006, 0.0005, 3, place([1.56, DECK + 0.0035, 0.42]));
        g.box(0.088, 0.032, 0.05, 0.008, 0.007, 3, place([1.56, DECK + 0.004, 0.39]));
        g.box(0.088, 0.001, 0.004, 0.0018, 0.0004, 7, place([1.56, DECK + 0.0365, 0.39]));
      } else {
        for (const [z, m] of [[0.70, 4], [0.50, 7], [0.30, 7]] as const) { g.lathe(profile([[0, DECK + 0.024], [0.058, DECK + 0.024, 0.010], [0.058, DECK, 0]], 5), m, place([1.58, 0, z]), 48); }
      }
    } else {
      // the straight-line arm: two flat beams that ride a slot along the back
      const beam = (x: number, len: number) => { arm.box(0.088, 0.03, len, 0.012, 0.007, 2, place([x, -0.015, len / 2 - 0.06])); };
      beam(0, L + 0.10); beam(-0.155, L + 0.10);
      arm.box(0.052, 0.022, 0.13, 0.008, 0.005, 3, place([0, -0.05, L - 0.06]));
      arm.box(0.034, 0.03, 0.06, 0.006, 0.004, 4, place([0, -0.088, L - 0.035]));
      arm.tube([[0, -0.09, L - 0.02], [0, -0.128, L]], 0.0035, 1, 8);
      arm.lathe(profile([[0, -0.012], [0.016, -0.012, 0.003], [0.016, -0.03, 0.003], [0, -0.03]], 3), 5, place([-0.155, 0, L - 0.0]), 20);
      arm.box(0.36, 0.075, 0.16, 0.02, 0.010, 2, place([-0.077, -0.055, -0.06]));
      g.box(1.5, 0.002, 0.052, 0.02, 0.0005, 3, place([0.62, DECK + 0.0002, -1.27]));
      g.box(0.46, 0.012, 1.72, 0.02, 0.005, 2, place([1.62, DECK, 0.30]));
      for (let i = 0; i < 4; i++) g.box(0.36, 0.010, 0.20, 0.014, 0.004, i === 0 ? 4 : 7, place([1.62, DECK + 0.012, -0.40 + i * 0.235]));
      path.push({ a: [0, 0, -0.05], b: [0, 0, L + 0.03], r: 0.034 }, { a: [-0.155, 0, -0.05], b: [-0.155, 0, L + 0.03], r: 0.034 }, { a: [0, -0.06, L - 0.1], b: [0, -0.07, L - 0.02], r: 0.024 }, { a: [-0.2, -0.02, -0.06], b: [0.05, -0.02, -0.06], r: 0.06 });
    }
    // the two meters, set into the front corner under one dark window
    const mx = machine === 2 ? 1.62 : 1.36, mz = 1.0, gap = machine === 2 ? 0 : 0.165;
    this.vu.set(machine === 2 ? [mx, 0.76, 0, mx, 1.0, 0] : [mx - gap, mz, 0, mx + gap, mz, 0]);
    if (machine === 2) g.box(0.36, 0.010, 0.49, 0.016, 0.004, 3, place([mx, DECK + 0.011, 0.88]));
    else g.box(0.69, 0.010, 0.25, 0.016, 0.004, 3, place([mx, DECK, mz]));
    const face = new Geo();
    for (let i = 0; i < 2; i++) face.box(0.31, 0.003, 0.205, 0.008, 0.0008, 0, place([this.vu[i * 3], DECK + (machine === 2 ? 0.0205 : 0.0095), this.vu[i * 3 + 1]]));
    this.armPath = path.slice(0, SEGS);
    this.meshes = { record: mk(rec), deck: mk(g), arm: mk(arm), vu: mk(face), body: mk(body), table: mk(tb) };
  }

  /** The paper label, set like a small poster. */
  private makeLabel(style: number) {
    const key = style + this.pal.colors.join();
    if (key === this.labelFor) return;
    this.labelFor = key;
    const S = this.ctx.preview ? 256 : 1024, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d')!, c = this.pal.colors, u = S / 1000;
    const paper = '#efe4cf', ink = '#1d1916', acc = c[5];
    const text = (t: string, x: number, y: number, px: number, sp = 0, w = 600, al: CanvasTextAlign = 'left') => { g.font = `${w} ${px * u}px "Hanken Grotesk", system-ui, sans-serif`; (g as unknown as { letterSpacing: string }).letterSpacing = `${sp * u}px`; g.textAlign = al; g.fillText(t, x * u, y * u); };
    const disc = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x * u, y * u, r * u, 0, TAU); g.fill(); };
    g.fillStyle = style === 1 ? acc : paper; g.fillRect(0, 0, S, S);
    if (style === 0) {
      // a sun going down behind fine lines
      g.fillStyle = acc; g.fillRect(0, 0, S, 500 * u);
      g.fillStyle = paper; disc(500, 500, 232);
      g.fillStyle = acc; g.save(); g.beginPath(); g.rect(0, 500 * u, S, 500 * u); g.clip();
      for (let i = 0; i < 9; i++) g.fillRect(262 * u, (512 + i * 25) * u, 476 * u, (13 - i * 1.1) * u);
      g.restore();
      g.fillStyle = paper; text('AETHERIA', 500, 190, 62, 15, 700, 'center');
      g.fillStyle = ink; text('SIDE A', 150, 640, 34, 4); text('33 1/3', 850, 640, 34, 2, 600, 'right');
      text('STEREO', 500, 862, 30, 10, 600, 'center');
    } else if (style === 1) {
      g.fillStyle = paper; g.fillRect(0, 610 * u, S, 14 * u);
      g.fillStyle = paper; text('aetheria', 500, 330, 112, -3, 600, 'center');
      text('A', 190, 560, 84, 0, 500); text('33', 810, 560, 84, 0, 500, 'right'); text('stereo', 500, 760, 44, 2, 500, 'center');
    } else {
      // rings of colour, one of them off-centre
      g.fillStyle = c[1] === '#efeae0' ? '#d9cdb8' : c[1]; g.fillRect(0, 0, S, S);
      g.fillStyle = acc; disc(560, 440, 360); g.fillStyle = paper; disc(560, 440, 250); g.fillStyle = ink; disc(560, 440, 120);
      g.fillStyle = paper; text('AETHERIA  SIDE B', 500, 900, 34, 8, 600, 'center');
    }
    g.strokeStyle = 'rgba(0,0,0,.16)'; g.lineWidth = 3 * u; g.beginPath(); g.arc(S / 2, S / 2, 0.42 * S / 2, 0, TAU); g.stroke();
    g.beginPath(); g.arc(S / 2, S / 2, 0.985 * S / 2, 0, TAU); g.stroke();
    const gl = this.ctx.gl, an = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.bindTexture(gl.TEXTURE_2D, this.label);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }

  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, rest = f.rest ?? 0;
    const machine = Math.round(P.machine ?? 0), view = VIEWS[Math.min(2, Math.round(P.view ?? 0))];
    this.build(machine); this.makeLabel(Math.round(P.label ?? 0));
    this.hear.update(f);
    // the platter runs down when the music stops, like a motor switched off
    this.spin += ((1 - 0.88 * rest) - this.spin) * (1 - Math.exp(-f.realDt / 1.4));
    const dt = f.dt * this.spin * (0.35 + 0.65 * f.motion);
    this.rot = (this.rot + dt * TAU / REV) % TAU;
    this.age += dt;
    this.strobe = (this.strobe + f.dt * (0.05 + 0.18 * this.hear.energy) * this.spin) % TAU;
    this.trail.push(this.hear, dt);

    // the meters: bass left, everything above it right, moving like a real coil and needle
    const b = f.audio.bands, tgt = [0.5 * (b[0] + b[1]), (b[2] + b[3] + b[4]) / 3], h = Math.min(f.realDt, 0.05) / 4;
    for (let i = 0; i < 2; i++) {
      const to = 0.04 + 0.92 * Math.min(1, tgt[i] * (0.55 + 0.7 * f.shared.lively)) * (1 - rest);
      for (let k = 0; k < 4; k++) { this.vuV[i] += ((to - this.vu[i * 3 + 2]) * 170 - this.vuV[i] * 19) * h; this.vu[i * 3 + 2] += this.vuV[i] * h; }
      this.vu[i * 3 + 2] = Math.min(1.03, Math.max(-0.02, this.vu[i * 3 + 2]));
    }
    // the needle
    const rn = 0.90 - 0.44 * (P.needle ?? 0.6) + 0.0025 * Math.sin(this.rot);
    let S: V3, yaw = 0, piv = this.pivot;
    if (machine === 2) { S = [rn, 0, 0]; piv = [rn, this.pivot[1], -this.armLen]; }
    else {
      const d = Math.hypot(piv[0], piv[2]), L = this.armLen, a1 = (rn * rn - L * L + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, rn * rn - a1 * a1)), ex = piv[0] / d, ez = piv[2] / d;
      S = [a1 * ex - hh * ez, 0, a1 * ez + hh * ex];
      yaw = Math.atan2(S[0] - piv[0], S[2] - piv[2]);
    }
    const bob = 0.0016 * Math.sin(this.rot * 1 + 1.3), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cb = Math.cos(bob), sb = Math.sin(bob);
    // yaw about the tower, then a hair of pitch from the record's warp
    const M = new Float32Array([cy, 0, -sy, 0, sy * sb, cb, cy * sb, 0, sy * cb, -sb, cy * cb, 0, piv[0], piv[1], piv[2], 1]);
    const at3 = (p: V3): V3 => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]) as V3;
    this.segA.fill(0); this.segB.fill(0);
    this.armPath.forEach((s, i) => { const a = at3(s.a), b = at3(s.b); this.segA.set(a, i * 4); this.segA[i * 4 + 3] = s.r; this.segB.set(b, i * 4); });

    // camera
    const over = view === VIEWS[1], zoom = Math.pow(2, (P.zoom ?? 0)) * (f.orbit.zoom ?? 1);
    const tall = Math.max(0, Math.min(1, (1.25 - f.aspect) / 0.75));
    const at: V3 = [view.at[0] * (1 - 0.35 * tall), view.at[1], view.at[2]];
    const pitch = Math.min(1.5, Math.max(0.16, view.pitch + (over ? 0 : 0.5) * (P.tilt ?? 0) + f.orbit.pitch * 0.8 + tall * (over ? 0 : 0.12)));
    const eye = orbitEye(at, view.dist / zoom * (1 + 0.62 * tall), view.yaw + f.orbit.yaw, pitch);
    if (eye[1] < 0.06) eye[1] = 0.06;
    const VP = mul(perspective(view.fov, f.aspect, 0.05, 40), lookAt(eye, at, over ? [0, 0.05, -1] : [0, 1, 0]));

    // lights: a warm lamp above and behind, a cooler strip from the front right
    const c = this.pal.colors.map(lin) as V3[], dark = !!this.pal.dark;
    const rect = (p: V3, to: V3, w: number, h: number, col: V3) => { const n = norm(sub(to, p)), u = norm(cross([0, 1, 0], n)), v = cross(n, u); return new Float32Array([...p, ...scale(u, w), ...scale(v, h), ...col]); };
    const key = rect(over ? [-1.9, 3.0, -2.3] : [-3.0, 2.7, 0.2], [0.1, 0, 0], 1.3, 0.8, scale(c[4], dark ? 4.2 : 3.0));
    const rim = rect(over ? [2.8, 2.6, 2.0] : [2.2, 2.6, -3.0], [0.3, 0, 0], 1.5, 0.5, scale(add(scale(c[4], 0.55), scale([0.5, 0.62, 0.8], 0.45)), dark ? 2.6 : 1.8));
    const sky = add(scale(c[0], dark ? 1.4 : 0.75), scale(c[4], dark ? 0.20 : 0.14)), ground = scale(c[0], dark ? 1.2 : 0.35);
    const common = (p: Program, m: M4) => {
      p.use(); setM4(gl, p.loc('uVP'), VP); setM4(gl, p.loc('uM'), m);
      p.v3('uEye', eye).v3('uKey', key).v3('uRim', rim).v3('uSky', sky).v3('uGround', ground).v3('uBg', c[0]).v3('uAccent', c[5]);
      const fd = Math.hypot(eye[0] - S[0], eye[1], eye[2] - S[2]);
      return p.f('uFocus', view.focus ? Math.hypot(...sub(eye, at)) : fd, (P.blur ?? 0.25) * 2.6).v4('uSegA', this.segA).v4('uSegB', this.segB);
    };
    const I = ID, t = this.tgt!;
    t.begin(c[0][0], c[0][1], c[0][2], (P.blur ?? 0.25) * 1.5);
    // table and body
    const W = machine === 2 ? 1.75 : 1.55, D = machine === 2 ? 1.35 : 1.22, cx = machine === 2 ? 0.28 : 0.22;
    const w = common(this.pWood, I).f('uHalf', W, D, cx).v3('uBody', c[1]);
    w.f('uKind', 2); this.meshes.table!.draw();
    w.f('uKind', P.body ?? 1); this.meshes.body!.draw();
    // metal and plastic
    const set = (i: number, col: V3, rough: number, metal: number, coat: number) => { this.matA.set([...col, rough], i * 4); this.matB[i * 2] = metal; this.matB[i * 2 + 1] = coat; };
    const mix = (a: V3, b: V3, k: number): V3 => add(scale(a, 1 - k), scale(b, k));
    const black: V3 = [0.012, 0.0115, 0.011];
    const deckK = Math.round(P.deck ?? 0);     // 0 dark satin, 1 the body's own lacquer, 2 brushed metal
    if (deckK === 0) set(0, mix(black, c[1], 0.16), 0.42, 0, 0.9); else if (deckK === 1) set(0, c[1], 0.4, 0, 0.8); else set(0, scale(c[2], 0.75), 0.5, 0.75, 1);
    set(1, scale(c[2], 1.05), 0.10, 1, 1); set(2, scale(c[2], 0.72), 0.34, 0.92, 1); set(3, black, 0.36, 0, 1);
    set(4, c[5], 0.32, 0, 1); set(5, c[5], 0.4, 0, 1); set(6, c[2], 0.4, 1, 1); set(7, dark ? scale(c[2], 0.8) : mix(c[1], c[2], 0.5), 0.4, 0, 0.8);
    const s = common(this.pSolid, I).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head).v4('uMatA', this.matA).f('uStrobe', machine === 0 ? 1 : 0).f('uDrift', this.strobe).f('uLampA', 2.55).f('uIsArm', 0);
    gl.uniform2fv(s.loc('uMatB'), this.matB);
    this.meshes.deck!.draw();
    setM4(gl, s.loc('uM'), M); s.f('uIsArm', 1); this.meshes.arm!.draw();
    common(this.pMeter, I).v3('uVu', this.vu); this.meshes.vu!.draw();
    // the record
    common(this.pRec, I).tex('uTrail', this.trail.tex).tex('uLabel', this.label).f('uTrailHead', ...this.trail.head)
      .v3('uRec', c[3]).v3('uMetal', c[2]).v3('uWarm', mix(c[5], c[4], 0.35)).v3('uCool', mix(c[4], c[2], 0.35))
      .f('uRot', this.rot).f('uNeedle', Math.atan2(S[2], S[0])).f('uRn', rn).f('uBand', P.band ?? 0.07).f('uShine', P.shine ?? 0.5).f('uGlow', P.glow ?? 0.6).f('uRev', REV).f('uAge', this.age);
    this.meshes.record!.draw();
    t.end();
    // a wide disc of samples, then a small one to fill the gaps between them
    const taps = this.ctx.preview ? 10 : [12, 18, 24, 30][this.ctx.tier] ?? 24, R = this.h * 0.022 * Math.min(1, (P.blur ?? 0.25) * 1.6);
    const post = this.pPost.use().tex('uTex', t.tex).f('uPx', 1 / this.w, 1 / this.h).f('uMax', R).f('uTaps', taps).f('uAng', 0);
    blit(gl, this.mid);
    post.use().tex('uTex', this.mid!.tex).f('uMax', Math.max(0.51, R * 1.25 / Math.sqrt(taps))).f('uTaps', 7).f('uAng', 1.1);
    blit(gl, out);
  }
  dispose() {
    for (const m of Object.values(this.meshes)) m?.dispose();
    this.tgt?.dispose(); this.mid?.dispose(); this.trail.dispose(); this.ctx.gl.deleteTexture(this.label);
  }
}
const ID = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

const H = (id: string, max: number) => ({ id, label: id, hint: '', min: 0, max, step: 1, default: 0, hidden: true });
export const vinyl: ArtworkDef = {
  id: 'vinyl',
  name: 'Turntable',
  collection: 'Meters',
  blurb: 'A record player up close. The needle cuts the song into the record as it plays, so loud and quiet passages turn through the lamp light, low notes on the inner side of each groove and high notes on the outer side.',
  palettes,
  roles: ['Room', 'Body', 'Metal', 'Record', 'Lamp', 'Accent'],
  tint: 5,
  controls: [
    { ...H('machine', 2), label: 'Machine' }, { ...H('view', 2), label: 'View' }, { ...H('body', 1), label: 'Body', default: 1 }, { ...H('deck', 2), label: 'Deck' }, { ...H('label', 2), label: 'Label' },
    { id: 'band', label: 'Groove width', hint: 'How wide each turn of the song is cut', min: 0.02, max: 0.1, step: 0.001, default: 0.07, format: (v) => String(Math.round(v * 1000)) },
    { id: 'needle', label: 'Needle', hint: 'Where the needle sits: near the edge, or further in with more of the song outside it', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'shine', label: 'Shine', hint: 'How far the lamp light spreads over the grooves', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'glow', label: 'Fresh cut', hint: 'How long the groove glows behind the needle', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or further away', min: -0.5, max: 0.8, step: 0.01, default: 0, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look across the record or down on it', min: -0.6, max: 1, step: 0.01, default: 0, group: 'camera' },
    { id: 'blur', label: 'Lens blur', hint: 'How soft everything away from the needle gets', min: 0, max: 1, step: 0.01, default: 0.25, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.09, vignette: 0.18, lift: [0.002, 0.002, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1.02 },
  ambientFps: 60,
  create: (ctx) => new Vinyl(ctx),
  draggable: true,
  drift: 0.35,
  variants: [
    { name: 'Listening', params: { machine: 0, view: 0, body: 1, deck: 0, label: 0 }, palette: 'walnut' },
    { name: 'Needle', params: { machine: 0, view: 2, body: 1, deck: 0, label: 0, blur: 0.6, band: 0.09 }, palette: 'walnut' },
    { name: 'White deck', params: { machine: 1, view: 0, body: 0, deck: 1, label: 1, blur: 0.25 }, palette: 'studio' },
    { name: 'Straight line', params: { machine: 2, view: 0, body: 1, deck: 2, label: 2, needle: 0.5 }, palette: 'midnight' },
    { name: 'From above', params: { machine: 0, view: 1, body: 1, deck: 0, label: 0, blur: 0.1, needle: 0.75 }, palette: 'racing' },
    { name: 'Red vinyl', params: { machine: 1, view: 0, body: 0, deck: 1, label: 2, band: 0.03, needle: 0.8 }, palette: 'cherry' },
  ],
};
