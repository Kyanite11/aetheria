// Jellyfish: a school of glowing jellyfish rising through dark water.
//
// Each animal listens to its own part of the pitch range, the big ones to the
// bass, the small ones to the highs. A note there lights its crown, and the
// light runs down the canals to the rim and on along the tentacles. A strong
// note also makes it swim: a quick squeeze, a long glide, the rim a moment
// behind the crown. Tentacles and arms are simulated strands that follow the
// path the bell took through the moving water.

import { Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { SPEC_N, env } from '../audio/features';
import { Hear, Trail } from './lib/hear';
import { Mesh, SmoothTarget, add, cross, dot, lookAt, mul, norm, orbitEye, perspective, scale, setM4, sub, type V3 } from './lib/solid';
import { BODY_FRAG, BODY_VERT, GUIDES, INST, SNOW_FRAG, SNOW_VERT, SOFTEN, STEP, W, WATER, buildJelly, type Species } from './lib/jelly';

const MAX = 64;          // animals
const FOV = 36 * Math.PI / 180, DIST = 10;
const LOG = 256;         // light memory, at 60 per second
const LAGS = 5;          // how many steps the squeeze takes from crown to rim
const FLOATS = INST.reduce((a, b) => a + b, 0);

const palettes: Palette[] = [
  // deep water, light from above, large bells, small bells, arms and heart, light of a note
  { id: 'abyss', name: 'Abyss', colors: ['#020e24', '#1f7fae', '#4ea8ee', '#8f7df2', '#ff936e', '#ffe0a8'], dark: true },
  { id: 'nettle', name: 'Sea nettle', colors: ['#04152c', '#2c69ad', '#f0953f', '#ffc46a', '#ffd9b0', '#fff0c4'], dark: true },
  { id: 'moon', name: 'Moon jelly', colors: ['#050b1c', '#4a6fb0', '#a9c4f2', '#d3c8ff', '#f0b8e0', '#eef4ff'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#14071c', '#7a3f86', '#f08aa8', '#c98cf0', '#ffc09a', '#ffe6cf'], dark: true },
  { id: 'crystal', name: 'Crystal Jellies', colors: ['#021513', '#2b8a78', '#8fdcc8', '#7fb6e8', '#c9f0b0', '#d8ffb8'], dark: true },
  { id: 'crimson', name: 'Deep red', colors: ['#0a0a12', '#4a5a78', '#e0573f', '#f0a05a', '#ffc7a0', '#ffe9c8'], dark: true },
];

// ------------------------------------------------------------------ kinds
const base: Species = {
  arc: 1.5, open: 1.52, shut: 2.2, curve: 1.12, lappets: 16, lappet: 0.10, canals: 16, pattern: 1, heart: 1,
  arms: 4, armLen: 2.7, armWide: 0.23, ruffle: 0.42, tent: 40, tentLen: 4.6, tentWide: 0.013, lights: 48, body: 0.34, pace: 1, sym: 1, mane: 0,
};
const drifter = base;
const moon: Species = { ...base, arc: 1.28, open: 1.12, shut: 1.95, curve: 1.3, lappets: 16, lappet: 0.05, canals: 16, pattern: 1, heart: 1.5, arms: 4, armLen: 1.25, armWide: 0.17, ruffle: 0.45, tent: 110, tentLen: 0.85, tentWide: 0.008, lights: 64, body: 0.26, pace: 1.15 };
const nettle: Species = { ...base, arc: 1.55, open: 1.62, shut: 2.3, curve: 1.05, lappets: 32, lappet: 0.09, canals: 16, pattern: 2, heart: 0.25, arms: 4, armLen: 4.2, armWide: 0.32, ruffle: 0.42, tent: 24, tentLen: 6.2, tentWide: 0.018, lights: 48, body: 0.5, pace: 1.1 };
const crystal: Species = { ...base, arc: 1.34, open: 1.3, shut: 1.95, curve: 1.2, lappets: 32, lappet: 0.0, canals: 64, pattern: 0, heart: 0, arms: 0, tent: 72, tentLen: 3.2, tentWide: 0.007, lights: 96, body: 0.2 };
const mane: Species = { ...base, arc: 1.4, open: 1.3, shut: 2.05, curve: 1.25, lappets: 8, lappet: 0.2, canals: 32, pattern: 1, heart: 0.3, arms: 4, armLen: 2.4, armWide: 0.34, ruffle: 0.45, tent: 224, tentLen: 6.4, tentWide: 0.006, lights: 48, body: 0.5, pace: 1.4, mane: 1 };
const tiny: Species = { ...base, lappets: 8, canals: 8, tent: 16, tentLen: 3.4, tentWide: 0.02, arms: 4, armLen: 1.6, lights: 16, armWide: 0.2 };

/** Where an animal lives: x and y across the frame (-1..1), depth into the scene, size, lean to the side and toward the viewer. */
type Home = { x: number; y: number; z: number; r: number; lean: number; nod: number; p: number; vis: number };
interface Form { kind: Species; max: number; pitch: number; look: number; shaft: number; sun?: V3; focus?: number; place(i: number, n: number, t: number, h: Home): void }

const SCHOOL = [
  [-0.40, 0.26, 0.6, 1.12, 0.30, 0.20], [0.42, 0.46, -2.2, 0.98, -0.26, 0.10], [0.70, -0.16, -4.2, 0.84, 0.22, 0.24], [0.06, -0.10, -6.5, 0.86, 0.12, 0.1],
  [-0.80, 0.62, -6.0, 0.80, -0.18, 0.15], [0.16, 0.76, -8.0, 0.78, 0.25, 0.1], [-0.12, 0.62, -11, 0.78, -0.2, 0.2], [0.86, 0.72, -9.5, 0.74, 0.3, 0.1],
  [-0.86, -0.10, -10, 0.74, 0.2, 0.2], [0.40, 0.10, -13, 0.74, -0.25, 0.1], [-0.36, -0.30, -14, 0.72, 0.15, 0.2], [0.66, 0.36, -16, 0.70, 0.1, 0.1],
  [-0.62, 0.32, -17, 0.70, -0.15, 0.1], [0.10, 0.36, -19, 0.70, 0.2, 0.1],
];
const hash = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
/** Even scatter (the golden ratio in two dimensions). */
const scatter = (i: number, k: number) => { const x = 0.5 + i * (k ? 0.5698402910 : 0.7548776662); return x - Math.floor(x); };

const FORMS: Form[] = [
  { kind: drifter, max: 40, pitch: 0.02, look: 0.6, shaft: 1, place(i, n, _t, h) {
    if (i < SCHOOL.length) { const s = SCHOOL[i]; h.x = s[0]; h.y = s[1]; h.z = s[2]; h.r = s[3]; h.lean = s[4]; h.nod = s[5]; }
    else { h.x = scatter(i, 0) * 2 - 1; h.y = scatter(i, 1) * 1.6 - 0.6; h.z = -12 - 10 * hash(i, 1); h.r = 0.6 + 0.15 * hash(i, 2); h.lean = hash(i, 3) * 0.6 - 0.3; h.nod = 0.15; }
    h.p = i / Math.max(1, n - 1);
  } },
  { kind: { ...drifter, tent: 56, lights: 96, canals: 16, tentWide: 0.009, tentLen: 4.2 }, max: 1, pitch: -0.16, look: 0.6, shaft: 1, place(_i, _n, _t, h) { h.x = -0.02; h.y = 0.42; h.z = 1.2; h.r = 1.55; h.lean = 0.20; h.nod = 0.10; h.p = 0.5; } },
  { kind: moon, max: 24, pitch: -0.78, look: 1, shaft: 0.7, place(i, n, _t, h) {
    const S = [[-0.30, -0.10, 1.4, 1.25], [0.44, 0.34, -0.8, 1.15], [0.50, -0.52, 0.2, 0.9], [-0.62, 0.62, -2.6, 1.05], [0.04, 0.72, -5, 1.0], [-0.84, -0.50, -3.5, 0.95], [0.88, 0.78, -6, 0.95], [0.10, 0.18, -9, 0.95], [0.90, 0.0, -8, 0.9], [-0.30, -0.80, -6, 0.9], [-0.24, 0.44, -13, 0.9], [0.34, -0.16, -15, 0.85]];
    if (i < S.length) { h.x = S[i][0]; h.y = S[i][1]; h.z = S[i][2]; h.r = S[i][3]; } else { h.x = scatter(i, 0) * 2 - 1; h.y = scatter(i, 1) * 2 - 1; h.z = -10 - 10 * hash(i, 1); h.r = 0.8; }
    h.lean = (hash(i, 3) - 0.5) * 0.9; h.nod = (hash(i, 4) - 0.35) * 0.7; h.p = i / Math.max(1, n - 1);
  } },
  { kind: nettle, max: 12, pitch: 0.0, look: 0.6, shaft: 0.9, place(i, n, _t, h) {
    const S = [[-0.34, 0.50, 0.4, 1.15, 0.42], [0.40, 0.66, -2.5, 1.05, -0.30], [0.76, 0.10, -6, 0.95, 0.25], [-0.80, 0.02, -7, 0.95, -0.2], [0.04, 0.24, -9.5, 0.95, 0.35], [-0.52, 0.86, -12, 0.9, 0.2], [0.80, 0.90, -13, 0.9, -0.3], [0.32, -0.12, -16, 0.85, 0.2]];
    if (i < S.length) { h.x = S[i][0]; h.y = S[i][1]; h.z = S[i][2]; h.r = S[i][3]; h.lean = S[i][4]; } else { h.x = scatter(i, 0) * 2 - 1; h.y = scatter(i, 1) * 1.4 - 0.4; h.z = -15 - 6 * hash(i, 1); h.r = 0.8; h.lean = hash(i, 3) - 0.5; }
    h.nod = 0.18; h.p = i / Math.max(1, n - 1);
  } },
  { kind: tiny, max: MAX, pitch: 0.05, look: 0.6, shaft: 1, place(i, n, t, h) {
    // a loose cloud that slowly turns; pitch runs from left to right
    const u = (i + 0.5) / n, a = i * 2.39996 + t * 0.03, rr = Math.sqrt(scatter(i, 1));
    h.x = (u * 2 - 1) * 0.92; h.y = 0.16 + 0.80 * Math.sin(a) * rr * (1 - 0.35 * h.x * h.x) + 0.14 * Math.sin(h.x * 2.4 + t * 0.05); h.z = -5 + 7.5 * Math.cos(a) * rr;
    h.r = 0.19 + 0.20 * Math.pow(1 - u, 1.2) + 0.10 * hash(i, 5); h.lean = -0.25 * h.x + (hash(i, 6) - 0.5) * 0.7; h.nod = (hash(i, 7) - 0.4) * 0.6; h.p = u;
  } },
  { kind: { ...drifter, tent: 28, tentLen: 3.6 }, max: 40, pitch: -1.12, look: 1.0, shaft: 0.18, focus: 1.9, sun: [0, 0.9, -0.436], place(i, n, t, h) {
    // a staircase to the light
    let u = i / n + t * 0.006; u -= Math.floor(u);
    const a = u * Math.PI * 2 * 2.4 + 0.6, z = 3 - 34 * Math.pow(u, 1.25), w = 0.92 * 7 / (DIST - z);
    h.x = Math.cos(a) * w * 0.78; h.y = Math.sin(a) * w; h.z = z; h.r = 0.60; h.lean = -Math.cos(a) * 0.35; h.nod = 0.3 * Math.sin(a);
    h.vis = Math.min(1, u / 0.08) * Math.min(1, (1 - u) / 0.12); h.p = i / Math.max(1, n - 1);
  } },
  { kind: crystal, max: 16, pitch: 0.24, look: 0.6, shaft: 0.8, place(i, n, _t, h) {
    const S = [[-0.30, 0.10, 0.8, 1.35, 0.35], [0.52, 0.42, -2.4, 1.15, -0.3], [0.40, -0.42, -4.5, 0.95, 0.3], [-0.74, 0.70, -6.5, 1.0, -0.2], [0.10, 0.78, -9, 0.95, 0.2], [-0.84, -0.34, -8, 0.9, 0.3], [0.90, 0.06, -11, 0.9, 0.15], [-0.10, -0.20, -14, 0.9, -0.2]];
    if (i < S.length) { h.x = S[i][0]; h.y = S[i][1]; h.z = S[i][2]; h.r = S[i][3]; h.lean = S[i][4]; } else { h.x = scatter(i, 0) * 2 - 1; h.y = scatter(i, 1) * 1.6 - 0.7; h.z = -14 - 8 * hash(i, 1); h.r = 0.8; h.lean = hash(i, 3) - 0.5; }
    h.nod = 0.1; h.p = i / Math.max(1, n - 1);
  } },
  { kind: mane, max: 5, pitch: -0.05, look: 0.6, shaft: 0.8, place(i, n, _t, h) {
    const S = [[-0.20, 0.56, 0, 1.45, 0.45], [0.56, 0.60, -4.5, 1.2, -0.35], [-0.80, 0.70, -11, 1.2, 0.3], [0.30, 0.0, -15, 1.1, 0.2], [-0.4, 0.05, -18, 1.1, -0.2]][i % 5];
    h.x = S[0]; h.y = S[1]; h.z = S[2]; h.r = S[3]; h.lean = S[4]; h.nod = 0.15; h.p = i / Math.max(1, n - 1);
  } },
];

// ------------------------------------------------------------------ one animal
class Jelly {
  seed: number;
  vis = 0; want = 1;
  born = false;
  pos: V3 = [0, 0, 0]; home: V3 = [0, 0, 0]; off: V3 = [0, 0, 0]; vel: V3 = [0, 0, 0];
  up: V3 = [0, 1, 0]; side: V3 = [1, 0, 0];
  r = 1; lod = 1;
  lo = 0; hi = 1; tone = 0;
  // the stroke
  since = 9; amp = 0; drive = 0; pre = 0;
  c = new Float32Array(LAGS + 1);
  thrust = 0;
  // light
  level = 0; slow = 0; glow = 0;
  log = new Float32Array(LOG);
  ready = false;
  constructor(public i: number) { this.seed = hash(i, 11); this.since = 2 + 3 * hash(i, 12); }
}

class Medusa implements ArtworkInstance {
  private pWater: Program; private pBody: Program; private pSnow: Program; private pSoft: Program;
  private near: SmoothTarget | null = null;
  private far: SmoothTarget | null = null;
  private farB: Target | null = null;
  private jellies = Array.from({ length: MAX }, (_, i) => new Jelly(i));
  private order = this.jellies.slice();
  private data = new Float32Array(0);
  private tex: WebGLTexture;
  private rows = 0;                       // rows per animal
  private texRows = 0;
  private meshes: (Mesh | null)[] = [null, null, null];
  private snow: Mesh;
  private inst = new Float32Array(MAX * FLOATS);
  private form = -1;
  private kind: Species = base;
  private hear = new Hear(0.24, 0.16);
  private trail: Trail;
  private pal = palettes[0].colors.map(lin);
  private t: number;
  private lt = 0; private wrote = 0;
  private sink = 0;
  private home: Home = { x: 0, y: 0, z: 0, r: 1, lean: 0, nod: 0, p: 0, vis: 1 };
  private h = 1;
  private float: boolean;

  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.pBody = ctx.program('medusa.body', BODY_FRAG, BODY_VERT);
    this.pWater = ctx.program('medusa.water', WATER);
    this.pSnow = ctx.program('medusa.snow', SNOW_FRAG, SNOW_VERT);
    this.pSoft = ctx.program('medusa.soft', SOFTEN);
    this.float = ctx.caps.floatRT;
    this.trail = new Trail(gl, 256);
    this.tex = gl.createTexture()!;
    this.snow = new Mesh(gl, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), [2]);
    this.t = 40 + ctx.seed * 200;
  }
  setPalette(p: Palette) { this.pal = p.colors.map(lin); }
  resize(w: number, h: number) {
    this.h = h;
    this.near?.dispose(); this.far?.dispose(); this.farB?.dispose();
    const gl = this.ctx.gl, s = this.ctx.preview || this.ctx.tier === 0 ? 2 : 4;
    this.near = new SmoothTarget(gl, w, h, this.float, s);
    const fw = Math.max(2, w >> 1), fh = Math.max(2, h >> 1);
    this.far = new SmoothTarget(gl, fw, fh, this.float, s);
    this.farB = new Target(gl, fw, fh, this.float);
  }
  /** A new kind of animal: new meshes and new strands. */
  private setForm(form: number) {
    const gl = this.ctx.gl;
    this.form = form; this.kind = FORMS[form].kind;
    for (const m of this.meshes) m?.dispose();
    this.meshes = [null, null, null];
    this.rows = 2 + GUIDES + this.kind.arms;
    this.texRows = this.rows * FORMS[form].max;
    this.data = new Float32Array(W * this.texRows * 4);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, this.texRows, 0, gl.RGBA, gl.FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    for (const j of this.jellies) { j.ready = false; j.vis = 0; j.want = 0; j.off = [0, 0, 0]; j.vel = [0, 0, 0]; j.log.fill(0); }
  }
  private mesh(lod: number) { return (this.meshes[lod] ??= buildJelly(this.ctx.gl, this.kind, lod, MAX)); }

  // ---------------------------------------------------------------- the animal's body
  /** The meridian of the bell: a curve of fixed length whose bend follows the squeeze, later toward the rim. */
  private profile(j: Jelly, row: number) {
    const d = this.data, k = this.kind, ds = k.arc / (W - 1);
    let r = 0, y = 0, o = row * W * 4, prev = 0;
    for (let i = 0; i < W; i++) {
      const s = i / (W - 1), q = s * LAGS, a = Math.min(LAGS - 1, Math.floor(q)), t = q - a;
      const c = j.c[a] + (j.c[a + 1] - j.c[a]) * t, rate = j.c[a] - j.c[a + 1];   // >0 while this part is still behind
      const rim = Math.max(0, (s - 0.55) / 0.45), bend = Math.pow(s, k.curve + (0.9 - k.curve) * 0.6 * c);
      // the thin rim trails the muscle: it flares while the bell closes and curls in while it opens
      const ph = (k.open + (k.shut - k.open) * c) * bend - rate * 3.1 * rim * rim;
      if (i) { const m = (ph + prev) / 2; r += Math.cos(m) * ds; y -= Math.sin(m) * ds; }
      prev = ph;
      d[o++] = Math.max(0, r); d[o++] = y + 0.42; d[o++] = ph; d[o++] = c;
    }
  }
  private lights(j: Jelly, row: number) {
    const d = this.data; let o = row * W * 4;
    for (let i = 0; i < W; i++) {
      const p = this.lt * 60 - 1 - i * STEP * 60, a = Math.floor(p), t = p - a;
      const v0 = a < 0 ? 0 : j.log[a % LOG], v1 = a < 0 ? 0 : j.log[(a + 1) % LOG];
      d[o] = v0 + (v1 - v0) * t; o += 4;
    }
  }
  /** Water speed at a place: everything sinks past the rising school, and a slow current sways it. */
  private water(p: V3, amt: number, flow: number, out: V3) {
    const t = this.t;
    out[0] = amt * (0.30 * Math.sin(p[1] * 0.85 + t * 0.31 + p[2] * 0.4) + 0.16 * Math.sin(p[1] * 1.9 - t * 0.43 + p[0] * 0.7));
    out[1] = -flow + amt * 0.10 * Math.sin(p[0] * 0.9 + t * 0.27 + p[2]);
    out[2] = amt * (0.26 * Math.cos(p[1] * 0.77 - t * 0.29 + p[0] * 0.5) + 0.12 * Math.sin(p[1] * 2.1 + t * 0.37));
  }
  private vtmp: V3 = [0, 0, 0];
  private ptmp: V3 = [0, 0, 0];
  /** Strands: carried by the water, kept at their length by following the point above. */
  private strands(j: Jelly, row: number, dt: number, tentLen: number, cur: number) {
    const k = this.kind, d = this.data, R = j.r, v = this.vtmp, p = this.ptmp;
    const z = cross(j.up, j.side), rim = (row * W + W - 1) * 4, rr = d[rim], ry = d[rim + 1], ph = d[rim + 2];
    const G = GUIDES, total = G + k.arms, jet = Math.max(0, j.thrust) * 1.3, flow = 0.62 * Math.max(0.45, Math.sqrt(R));
    for (let s = 0; s < total; s++) {
      const arm = s >= G, a = (arm ? (s - G + 0.5) / k.arms : s / G) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const L = (arm ? k.armLen * (0.86 + 0.28 * hash(s, j.i + 30)) * (0.6 + 0.4 * tentLen) : k.tentLen * tentLen) * R, seg = L / (W - 1);
      let o = (row + 2 + s) * W * 4;
      const br = arm ? 0.13 : rr * 0.985, by = arm ? 0.10 : ry;
      const ex = j.side[0] * ca + z[0] * sa, ey = j.side[1] * ca + z[1] * sa, ez = j.side[2] * ca + z[2] * sa;
      let x = j.pos[0] + R * (ex * br + j.up[0] * by), y = j.pos[1] + R * (ey * br + j.up[1] * by), zz = j.pos[2] + R * (ez * br + j.up[2] * by);
      // leaves the rim along the rim's own direction
      const or = arm ? 0.12 : 0.35 * Math.cos(ph) + 0.10, ou = -1;
      let dx = ex * or + j.up[0] * ou, dy = ey * or + j.up[1] * ou, dz = ez * or + j.up[2] * ou;
      const dl = 1 / Math.hypot(dx, dy, dz); dx *= dl; dy *= dl; dz *= dl;
      d[o] = x; d[o + 1] = y; d[o + 2] = zz;
      const stiff = arm ? 7 : 3.2, ph0 = s * 1.7 + j.seed * 20;
      for (let i = 1; i < W; i++) {
        o += 4;
        let nx: number, ny: number, nz: number;
        const u = i / (W - 1);
        if (!j.ready) { const wob = 0.10 * Math.sin(u * 7 + ph0) * u; nx = x + dx * seg + wob * seg * ex; ny = y - seg; nz = zz + dz * seg + wob * seg * ez; }
        else {
          nx = d[o]; ny = d[o + 1]; nz = d[o + 2];
          p[0] = nx; p[1] = ny; p[2] = nz;
          this.water(p, cur, flow, v);
          const push = jet * Math.exp(-u * L / R * 1.1), own = 0.10 * cur * Math.sin(this.t * 0.9 - u * 8 + ph0);
          nx += (v[0] - j.up[0] * push + ex * own) * dt; ny += (v[1] - j.up[1] * push) * dt; nz += (v[2] - j.up[2] * push + ez * own) * dt;
          // springy: it would rather go on straight, most of all near its root
          const st = 1 - Math.exp(-dt * stiff * (0.35 + 3 * Math.exp(-u * 9)));
          nx += (x + dx * seg - nx) * st; ny += (y + dy * seg - ny) * st; nz += (zz + dz * seg - nz) * st;
        }
        let qx = nx - x, qy = ny - y, qz = nz - zz; const ql = Math.hypot(qx, qy, qz) || 1;
        qx /= ql; qy /= ql; qz /= ql;
        x += qx * seg; y += qy * seg; zz += qz * seg;
        d[o] = x; d[o + 1] = y; d[o + 2] = zz;
        dx = qx; dy = qy; dz = qz;
      }
    }
    j.ready = true;
  }

  // ---------------------------------------------------------------- the frame
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, near = this.near, far = this.far;
    if (!near || !far || !this.farB) return;
    const P = f.params, dt = Math.min(0.05, f.dt), rest = f.rest ?? 0, H = this.hear;
    const form = Math.max(0, Math.min(FORMS.length - 1, Math.round(P.form ?? 0)));
    if (form !== this.form) this.setForm(form);
    const F = FORMS[form], K = this.kind;
    H.update(f); this.trail.push(H, f.realDt);
    this.t += dt * f.motion;
    const n = Math.max(1, Math.min(F.max, Math.round(P.count ?? 12))), size = P.size ?? 1, tl = P.tentacles ?? 1, cur = (P.current ?? 0.5) * 2 * f.motion;
    this.sink += dt * (0.42 + 0.5 * H.energy);

    // camera: the scene is laid out in front of its resting place, then the viewer may turn around it
    const camDist = DIST / (P.zoom ?? 1) / (f.orbit.zoom ?? 1), basePitch = F.pitch + (P.tilt ?? 0);
    const at: V3 = [0, 0, -2.5], pitch = Math.max(-1.45, Math.min(1.3, basePitch + f.orbit.pitch));
    const eye = orbitEye(at, camDist + 2.5, f.orbit.yaw, pitch);
    const fwd = norm(sub(at, eye)), right = norm(cross(fwd, [0, 1, 0])), upv = cross(right, fwd);
    const bf = norm(scale(orbitEye([0, 0, 0], 1, 0, F.pitch), -1)), br = norm(cross(bf, [0, 1, 0])), bu = cross(br, bf);
    const beye = orbitEye(at, DIST + 2.5, 0, F.pitch);
    const tan = Math.tan(FOV / 2), asp = f.aspect, vp = mul(perspective(FOV, asp, 0.3, 80), lookAt(eye, at));
    const fit = Math.min(1, 0.50 + 0.42 * asp);   // smaller animals on a phone
    const px = 2 * tan / this.h;

    // light memory runs at a fixed rate
    this.lt += Math.min(0.1, f.realDt);
    const to = Math.floor(this.lt * 60), react = 0.6 + 0.8 * f.shared.lively;

    for (let i = 0; i < F.max; i++) {
      const j = this.jellies[i], h = this.home;
      j.want = i < n ? 1 : 0;
      j.vis = j.vis + (j.want - j.vis) * (1 - Math.exp(-f.realDt / 0.7));
      if (!j.want && j.vis < 0.004) { j.vis = 0; j.ready = false; continue; }
      h.vis = 1; h.nod = 0; h.lean = 0;
      F.place(i, Math.max(n, i + 1), this.t, h);
      h.r *= size * fit;
      // the part of the pitch range this animal listens to
      const wide = Math.max(0.09, 0.72 / n);
      j.lo = n === 1 ? 0.02 : Math.max(0, h.p * 0.92 - wide * 0.5); j.hi = n === 1 ? 0.92 : Math.min(1, h.p * 0.92 + wide * 0.5); j.tone = n === 1 ? 0.15 : h.p;
      let hit = 0, top = 0;
      for (let k = Math.floor(j.lo * (SPEC_N - 1)); k <= Math.ceil(j.hi * (SPEC_N - 1)); k++) { hit = Math.max(hit, H.hit[k]); top = Math.max(top, H.spec[k]); }
      if (n === 1) { hit = f.audio.kick * 0.9; for (let k = 0; k < 14; k++) hit = Math.max(hit, H.hit[k] * 0.9); }
      else if (h.p < 0.12) hit = Math.max(hit, f.audio.kick * 0.9);
      hit = Math.min(1, hit * react) * (1 - rest);
      // a strong new note makes it swim, unless it is still in the middle of a stroke
      const pace = K.pace * (0.62 + 0.42 * Math.min(1.6, h.r)), rise = hit - j.slow;
      j.since += dt * f.motion;
      j.slow = env(j.slow, hit, f.realDt, 0.12, 0.35);
      const lazy = 3.4 + 2.6 * hash(i, 21) + rest * 2;
      if ((rise > 0.24 && hit > 0.42 && j.since > 0.95 * pace) || j.since > lazy * pace) { j.amp = Math.max(0.5, Math.min(1, 0.45 + 0.6 * hit)); j.since = 0; }
      const on = j.since < 0.30 * pace ? j.amp : 0;
      j.drive = env(j.drive, on, dt, 0.13 * pace, 0.55 * pace);
      const was = j.c[1];
      j.c[0] = env(j.c[0], j.drive, dt, 0.05 * pace, 0.09 * pace);
      for (let k = 1; k <= LAGS; k++) j.c[k] += (j.c[k - 1] - j.c[k]) * (1 - Math.exp(-dt / (0.042 * pace)));
      j.thrust = env(j.thrust, Math.max(0, (j.c[1] - was) / Math.max(dt, 1e-3)), dt, 0.03, 0.16);
      // light: every note, and a faint one with each stroke of its own
      const own = 0.20 * Math.exp(-Math.pow((j.since - 0.16) / 0.16, 2));
      j.level = env(j.level, Math.max(hit, own + 0.18 * top * (1 - rest)), f.realDt, 0.02, 0.11);
      j.glow = env(j.glow, j.level, f.realDt, 0.06, 0.6);
      for (let q = Math.max(this.wrote + 1, to - LOG + 1); q <= to; q++) j.log[q % LOG] = j.level;

      // where it is: home, a slow wander, and what its strokes add
      const zc = DIST - h.z, spread = Math.min(1, 0.62 + 0.24 * asp);
      const wx = 0.05 * Math.sin(this.t * 0.11 + i * 2.1) + 0.03 * Math.sin(this.t * 0.23 + i), wy = 0.045 * Math.sin(this.t * 0.13 + i * 1.3);
      const X = (h.x * (asp < 1 ? 0.82 : spread) + wx) * tan * zc * asp, Y = (h.y * 0.86 + wy) * tan * zc;
      const g = add(add(beye, scale(bf, zc)), add(scale(br, X), scale(bu, Y)));
      for (let q = 0; q < 3; q++) {
        j.vel[q] += (j.thrust * j.up[q] * h.r * 0.62 - j.off[q] * 0.42 - j.vel[q] * 1.0) * dt;
        j.off[q] += j.vel[q] * dt;
      }
      j.pos = add(g, j.off);
      // which way it points: its own lean, swaying slowly, more so when a stroke turns it
      const lean = h.lean + 0.16 * Math.sin(this.t * 0.17 + i * 1.7) + 0.05 * Math.sin(this.t * 0.41 + i), nod = h.nod + 0.14 * Math.cos(this.t * 0.14 + i * 2.3);
      const goal = norm([Math.sin(lean), 1, Math.sin(nod)]), turn = j.ready ? 1 - Math.exp(-dt * (0.35 + 2.2 * j.c[0])) : 1;
      j.up = norm(add(j.up, scale(sub(goal, j.up), turn)));
      const spin = i * 1.9 + this.t * 0.05, ref: V3 = [Math.cos(spin), 0, Math.sin(spin)];
      j.side = norm(sub(ref, scale(j.up, dot(ref, j.up))));
      j.r = h.r; j.home = g;
      const row = i * this.rows;
      this.profile(j, row); this.lights(j, row + 1);
      this.strands(j, row, dt * f.motion, tl, cur);
      j.born = true; j.want = j.want ? h.vis : 0;
    }
    this.wrote = to;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, this.texRows, gl.RGBA, gl.FLOAT, this.data);

    // back to front
    const depth = (j: Jelly) => dot(sub(j.pos, eye), fwd);
    this.order.sort((a, b) => depth(b) - depth(a));
    const sun = norm(F.sun ?? [0.22, 1, -0.30]);
    const p = this.pBody.use(), c = this.pal;
    p.tex('uData', this.tex).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
    setM4(gl, p.loc('uVP'), vp);
    p.v3('uEye', eye).v3('uRight', right).v3('uUp', upv).f('uTime', this.t).f('uGlow', 0.35 + 1.0 * (P.glow ?? 0.65)).v3('uSun', sun)
      .f('uBell', K.lappets, K.lappet, K.sym, GUIDES).f('uArm', Math.max(1, K.arms), K.armWide, K.ruffle, K.armLen).f('uTent', K.tent, K.tentWide, K.tentLen * tl, K.lights)
      .v3('uBellA', c[2]).v3('uBellB', c[3]).v3('uHeart', c[4]).v3('uNote', c[5]).v3('uHaze', c[1])
      .f('uMane', K.mane).f('uTentGain', Math.min(1, Math.sqrt(56 / K.tent))).f('uSolid', K.body).f('uHeartAmt', K.heart).f('uPattern', K.pattern).f('uCanals', K.canals).f('uArms', K.arms);

    // two layers: the far ones at half size, softened, and the near ones sharp; they cross over smoothly in between
    const focus = F.focus ?? 1;
    const layer = (which: number, tgt: SmoothTarget) => {
      tgt.begin(0, 0, 0, 0);
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      p.f('uPx', 2 * tan / tgt.h);
      for (let lod = 0; lod < 3; lod++) {
        let m = 0;
        for (const j of this.order) {
          if (j.vis <= 0.003 || j.i >= F.max || !j.ready) continue;
          const z = depth(j);
          if (z < 0.8 + j.r) continue;
          const big = j.r / (z * tan), l = this.ctx.preview ? (big > 0.12 ? 1 : 0) : big > 0.34 ? 2 : big > 0.055 ? 1 : 0;
          if (l !== lod) continue;
          const crisp = 1 - smooth(DIST * 1.15 * focus, DIST * 1.75 * focus, z), w = which ? crisp : 1 - crisp;
          if (w < 0.004) continue;
          const haze = 1 - Math.exp(-Math.max(0, z - DIST * 0.95) * 0.085), a = this.inst;
          let o = m * FLOATS;
          a[o++] = j.pos[0]; a[o++] = j.pos[1]; a[o++] = j.pos[2]; a[o++] = j.r;
          a[o++] = j.up[0]; a[o++] = j.up[1]; a[o++] = j.up[2]; a[o++] = j.seed;
          a[o++] = j.side[0]; a[o++] = j.side[1]; a[o++] = j.side[2]; a[o++] = j.i * this.rows;
          a[o++] = j.lo; a[o++] = j.hi; a[o++] = j.tone; a[o++] = j.vis * Math.max(0, j.want === 0 ? 1 : j.want) * w * smooth(0.8 + j.r, 3 + j.r, z);
          a[o++] = j.glow; a[o++] = haze; a[o++] = 0.75 + 0.35 * Math.min(1.6, j.r); a[o++] = which ? 0.75 : 0.6;
          m++;
        }
        if (m) { const me = this.mesh(lod); me.setInstances(this.inst, m); me.draw(m); }
      }
    };
    layer(0, far);
    far.end();
    layer(1, near);
    // specks in the water
    const s = this.pSnow.use(), specks = this.ctx.preview ? 120 : 420;
    setM4(gl, s.loc('uVP'), vp);
    s.v3('uEye', eye).v3('uRight', right).v3('uUp', upv).f('uSink', Math.sin(this.t * 0.05) * 0.8, -this.sink, this.t * 0.03).f('uBox', 22, 15, 20)
      .f('uPx', px).f('uFocus', DIST).f('uTime', this.t).v3('uCol', [0, 1, 2].map((q) => 0.22 * c[1][q] + 0.18 * c[5][q]));
    gl.blendFunc(gl.ONE, gl.ONE);
    this.snow.draw(specks);
    near.end();

    this.pSoft.use().tex('uSrc', far.tex).f('uDir', 1 / far.w, 0); blit(gl, this.farB);
    this.pSoft.use().tex('uSrc', this.farB.tex).f('uDir', 0, 1 / far.h); blit(gl, far.out);
    this.pWater.use().tex('uNear', near.tex).tex('uFar', far.tex)
      .v3('uRight', right).v3('uUp', upv).v3('uFwd', fwd).v3('uSun', sun).v3('uDeep', c[0]).v3('uLight', c[1])
      .f('uTime', this.t).f('uTan', tan).f('uAspect', asp).f('uShaft', F.shaft * 0.55).f('uLook', F.look * 0.5);
    blit(gl, out);
  }
  dispose() {
    this.near?.dispose(); this.far?.dispose(); this.farB?.dispose();
    for (const m of this.meshes) m?.dispose();
    this.snow.dispose(); this.trail.dispose(); this.ctx.gl.deleteTexture(this.tex);
  }
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const medusa: ArtworkDef = {
  id: 'medusa',
  name: 'Jellyfish',
  collection: 'Living Light',
  blurb: 'Glowing jellyfish rise through dark water. Each one listens to its own pitches: a note lights its crown, runs down to the rim and out along the tentacles, and a strong one makes it swim.',
  palettes,
  roles: ['Deep water', 'Light above', 'Large bells', 'Small bells', 'Arms', 'Note light'],
  tint: 2,
  controls: [
    { id: 'form', label: 'Form', hint: 'Which jellyfish, and how they swim together', min: 0, max: FORMS.length - 1, step: 1, default: 0, hidden: true },
    { id: 'count', label: 'Count', hint: 'How many jellyfish. The pitch range is shared among them', min: 1, max: MAX, step: 1, default: 12, when: (p) => Math.round(p.form ?? 0) !== 1 },
    { id: 'size', label: 'Bell size', hint: 'How large they grow', min: 0.6, max: 1.4, step: 0.01, default: 1 },
    { id: 'tentacles', label: 'Tentacles', hint: 'How long their tentacles and arms trail', min: 0.4, max: 1.6, step: 0.01, default: 1 },
    { id: 'glow', label: 'Glow', hint: 'How bright a note lights them up', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'current', label: 'Current', hint: 'How strongly the water sways them', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'zoom', label: 'Zoom', hint: 'Swim closer or keep your distance', min: 0.65, max: 1.6, step: 0.01, default: 1, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look up at them from below, or down from above', min: -0.6, max: 0.6, step: 0.01, default: 0, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.11, vignette: 0.2, lift: [0.001, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1.02 },
  create: (ctx) => new Medusa(ctx),
  drift: 0.45,
  draggable: true,
  variants: [
    { name: 'School', params: { form: 0, count: 12 }, palette: 'abyss' },
    { name: 'Portrait', params: { form: 1, count: 1 }, palette: 'abyss' },
    { name: 'Moon Jellies', params: { form: 2, count: 11 }, palette: 'moon' },
    { name: 'Sea Nettles', params: { form: 3, count: 7 }, palette: 'nettle' },
    { name: 'Bloom', params: { form: 4, count: 56 }, palette: 'rose' },
    { name: 'Spiral', params: { form: 5, count: 30 }, palette: 'abyss' },
    { name: 'Crystal Jellies', params: { form: 6, count: 7 }, palette: 'crystal' },
    { name: "Lion's Mane", params: { form: 7, count: 3 }, palette: 'crimson' },
  ],
};
