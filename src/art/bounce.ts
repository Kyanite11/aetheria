// Bounce — spheres of fine rings drifting through the frame, knocking against
// its edges and each other. The music is shared out between them: with two,
// one takes the low half and the other the high half. Every ring is a pitch;
// it swells and lights while its note sounds. A knock squeezes the ball, sets
// it spinning and sends a ripple over its skin from the point of contact.

import type { Program } from '../gl/core';
import type { ArtContext, ArtworkDef, Frame, Palette } from './types';
import { FlowArt, type Warp } from './lib/flow';
import { Hear } from './lib/hear';
import { Echo } from './lib/echo';
import { Sheet, WIRE_FRAG, Wires, wireVert } from './lib/orbwires';

const RINGS = 25;
const MAXB = 4;
const SHOCKS = 8;

const palettes: Palette[] = [
  // background, ball 1, ball 2, ball 3
  { id: 'paper', name: 'Night print', colors: ['#0d0c0b', '#f1e4c8', '#ff7a4a', '#8fd0ff'], dark: true },
  { id: 'deco', name: 'Deco', colors: ['#1a2633', '#f4d58c', '#e4482d', '#f3ecdd'], dark: true },
  { id: 'mint', name: 'Mint', colors: ['#05100d', '#9ff5d2', '#e8fff6', '#4fc7a8'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#0d080b', '#ffb3c7', '#ffd9a8', '#c79bff'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#0b0a12', '#8f9dff', '#ffb48c', '#e6dcff'], dark: true },
];

const GLSL = `
uniform vec4 uBall[${MAXB}];    // x, y, radius, glow of a knock
uniform mat3 uRot[${MAXB}];
uniform vec4 uRange[${MAXB}];   // lowest and highest pitch it hears, seconds since its last knock, strength of that
uniform vec4 uTouch[${MAXB}];   // direction of the last knock, how far it is squeezed along it
uniform vec3 uCol[${MAXB}];
uniform vec4 uShock[${SHOCKS}]; // x, y, radius, light
uniform vec4 uShockDir[${SHOCKS}]; // facing (0 0 = all round), color
uniform float uAmt, uBalls;
const float PI = 3.14159265;
const float RINGS = ${RINGS}.0;
float tri(float x) { return abs(fract(x) * 2.0 - 1.0); }
vec3 curve(float c, float u) {
  if (c >= uBalls * RINGS) {
    vec4 s = uShock[int(c - uBalls * RINGS)], d = uShockDir[int(c - uBalls * RINGS)];
    float a = u * 2.0 * PI;
    if (length(d.xy) > 0.5) a = atan(d.y, d.x) + (u - 0.5) * PI;
    return vec3(s.xy + vec2(cos(a), sin(a)) * s.z, 0.0);
  }
  int b = int(c / RINGS);
  float i = c - float(b) * RINGS, e = (i + 0.5) / RINGS, a = u * 2.0 * PI, lat = (e - 0.5) * PI * 0.97;
  vec4 B = uBall[b], G = uRange[b];
  vec2 m = trail(mix(G.x, G.y, e), 0.02 + 0.25 * tri(u + 0.25));
  vec3 n = uRot[b] * vec3(cos(lat) * cos(a), sin(lat), cos(lat) * sin(a));
  float r = 1.0 + uAmt * (0.26 * m.x + 0.12 * m.y) * cos(lat);
  // the ripple of a knock runs over the skin to the far side
  float far = acos(clamp(dot(n, uTouch[b].xyz), -0.999, 0.999)), w = (far - G.z * 4.2) * 3.2;
  r += G.w * 0.09 * exp(-w * w) * cos(w * 2.0) * exp(-G.z * 1.3);
  vec3 p = n * r;
  float along = dot(p, uTouch[b].xyz);
  p += uTouch[b].xyz * along * uTouch[b].w - (p - uTouch[b].xyz * along) * uTouch[b].w * 0.45;
  return vec3(B.xy + p.xy * B.z * (3.6 / (3.6 - p.z)), p.z);
}
vec4 ink(float c, float u, vec3 p, float z) {
  if (c >= uBalls * RINGS) {
    int k = int(c - uBalls * RINGS);
    float ends = length(uShockDir[k].xy) > 0.5 ? sin(u * PI) : 1.0;
    return vec4(uCol[int(uShockDir[k].z)] * uShock[k].w * ends * (0.6 + 0.8 * trail(tri(u), 0.05).x), 0.9);
  }
  int b = int(c / RINGS);
  float i = c - float(b) * RINGS, e = (i + 0.5) / RINGS, n = 0.5 + 0.5 * clamp(z, -1.0, 1.0);
  vec4 G = uRange[b];
  vec2 m = trail(mix(G.x, G.y, e), 0.02 + 0.4 * tri(u + 0.25));
  vec3 col = mix(uCol[b], vec3(1.0, 0.97, 0.93), 0.3 * m.y);
  return vec4(col * (0.07 + 0.93 * n * n) * (0.15 + 0.85 * m.x + 0.9 * m.y + 0.3 * uBall[b].w), 0.75 + 0.5 * m.x + 0.7 * m.y);
}`;

interface Ball {
  x: number; y: number; vx: number; vy: number;
  rot: Float32Array;                          // orientation, column major
  wx: number; wy: number; wz: number;         // spin
  touch: [number, number, number]; since: number; force: number;
  squash: number; squashV: number; glow: number;
}
interface Shock { x: number; y: number; dx: number; dy: number; age: number; life: number; force: number; col: number }

/** Turn an orientation by a spin vector over dt (Rodrigues), then square it up again. */
function spin(m: Float32Array, wx: number, wy: number, wz: number, dt: number) {
  const a = Math.hypot(wx, wy, wz) * dt;
  if (a < 1e-6) return;
  const k = dt / a, x = wx * k, y = wy * k, z = wz * k, c = Math.cos(a), s = Math.sin(a), t = 1 - c;
  const R = [t * x * x + c, t * x * y + s * z, t * x * z - s * y, t * x * y - s * z, t * y * y + c, t * y * z + s * x, t * x * z + s * y, t * y * z - s * x, t * z * z + c];
  for (let j = 0; j < 3; j++) {
    const o = j * 3, p = m[o], q = m[o + 1], r = m[o + 2];
    let nx = R[0] * p + R[3] * q + R[6] * r, ny = R[1] * p + R[4] * q + R[7] * r, nz = R[2] * p + R[5] * q + R[8] * r;
    const l = Math.hypot(nx, ny, nz) || 1;
    m[o] = nx / l; m[o + 1] = ny / l; m[o + 2] = nz / l;
  }
}

class Bounce extends FlowArt {
  private hear = new Hear(0.3, 0.5);
  private echo: Echo;
  private sheet: Sheet;
  private wires: Wires;
  private p: Program;
  private balls: Ball[] = [];
  private shocks: Shock[] = [];
  private kickPrev = 0; private snapPrev = 0;
  private uBall = new Float32Array(MAXB * 4); private uRot = new Float32Array(MAXB * 9); private uRange = new Float32Array(MAXB * 4);
  private uTouch = new Float32Array(MAXB * 4); private uCol = new Float32Array(MAXB * 3);
  private uShock = new Float32Array(SHOCKS * 4); private uShockDir = new Float32Array(SHOCKS * 4);
  constructor(ctx: ArtContext) {
    super(ctx, 'bounce', palettes[0], 64);
    this.echo = new Echo(ctx.gl, 128);
    this.sheet = new Sheet(ctx, 'bounce');
    this.wires = new Wires(ctx.gl);
    this.p = ctx.program('bounce.rings', WIRE_FRAG, wireVert(GLSL, true));
  }
  resize(w: number, h: number, pxPerCss: number) {
    this.sheet.resize(w, h);
    super.resize(w, h, pxPerCss);
  }
  protected warp(f: Frame): Warp {
    // a short echo of each ball's path, like a long exposure
    const t = f.params.trail ?? 0.25;
    return { zoom: 1, rot: 0, dx: 0, dy: 0, flow: 0, flowScale: 1, keep: 0.00008 + 0.03 * t * t, soften: 0.12, glow: 0.18, haze: 5 };
  }
  private ensure(n: number) {
    while (this.balls.length < n) {
      const i = this.balls.length, a = 0.65 + i * 2.15, rot = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
      spin(rot, 0.7, 0.4 + i, 0.5 - i * 0.6, 1);
      this.balls.push({ x: this.aspect * (n === 1 ? 0.5 : (i + 0.7) / (n + 0.4)), y: 0.35 + 0.3 * (i % 2) * (n > 1 ? 1 : 0) + (n === 1 ? 0.15 : 0), vx: Math.cos(a) * 0.14, vy: Math.sin(a) * 0.12, rot, wx: 0.3, wy: 0.6, wz: 0.1 * (i % 2 ? -1 : 1), touch: [0, 1, 0], since: 9, force: 0, squash: 0, squashV: 0, glow: 0 });
    }
    this.balls.length = n;
  }
  private knock(b: Ball, nx: number, ny: number, force: number) {
    const k = Math.min(1, 0.35 + force * 3);
    b.touch = [nx, ny, 0]; b.since = 0; b.force = k; b.squashV = -3.2 * k; b.glow = Math.min(1, b.glow + 0.8 * k);
  }
  private shock(x: number, y: number, dx: number, dy: number, force: number, col: number) {
    if (this.shocks.length >= SHOCKS) this.shocks.shift();
    this.shocks.push({ x, y, dx, dy, age: 0, life: 1.5, force: Math.min(1, 0.4 + force * 3), col });
  }
  protected draw(f: Frame) {
    const h = this.hear, a = f.audio, lively = 0.4 + f.shared.lively * 1.2, A = this.aspect, awake = 1 - (f.rest ?? 0);
    h.update(f); this.echo.push(h, f);
    const n = Math.max(1, Math.min(MAXB, Math.round(f.params.count ?? 2)));
    this.ensure(n);
    const dt = Math.min(f.dt, 0.05) * f.motion;
    const kick = a.kick > 0.35 && a.kick > this.kickPrev + 0.1, snap = a.snap > 0.4 && a.snap > this.snapPrev + 0.12;
    this.kickPrev = a.kick; this.snapPrev = a.snap;
    const zoom = (0.72 + 0.6 * (f.params.zoom ?? 0.5)) * (f.orbit.zoom ?? 1);
    const fit = Math.min(1, 0.55 + 0.45 * A);
    const R = (0.13 + 0.105 * (f.params.size ?? 0.3)) * [1.5, 1.1, 0.88, 0.74][n - 1] * zoom * fit;
    const want = 0.12 * (0.55 + 1.3 * h.energy * lively * awake) * (0.35 + (f.params.speed ?? 0.5) * 1.3);
    this.balls.forEach((b, i) => {
      const m = Math.hypot(b.vx, b.vy) || 1;
      // the lowest ball is pushed by the drum, the highest by the snare
      const push = (kick && i === 0 ? 0.07 : 0) + (snap && i === n - 1 ? 0.05 : 0);
      if (push) { b.vx += b.vx / m * push * lively; b.vy += b.vy / m * push * lively; }
      b.vx += (b.vx / m * want - b.vx) * dt * 0.9; b.vy += (b.vy / m * want - b.vy) * dt * 0.9;
      b.x += b.vx * dt; b.y += b.vy * dt;
      const hit = (nx: number, ny: number, x: number, y: number) => {
        const v = Math.abs(b.vx * nx + b.vy * ny);
        b.wx -= ny * 0.9; b.wy += nx * 0.9; b.wz += (nx * b.vy - ny * b.vx) * 4;
        this.knock(b, -nx, -ny, v); this.shock(x, y, nx, ny, v, i);
      };
      if (b.x < R) { b.x = R; if (b.vx < 0) { hit(1, 0, 0, b.y); b.vx = -b.vx; } }
      else if (b.x > A - R) { b.x = A - R; if (b.vx > 0) { hit(-1, 0, A, b.y); b.vx = -b.vx; } }
      if (b.y < R) { b.y = R; if (b.vy < 0) { hit(0, 1, b.x, 0); b.vy = -b.vy; } }
      else if (b.y > 1 - R) { b.y = 1 - R; if (b.vy > 0) { hit(0, -1, b.x, 1); b.vy = -b.vy; } }
      // spin settles back into an easy tumble
      const s = 0.4 + 0.6 * h.energy;
      b.wx += (b.vy * -2.4 + 0.15 - b.wx) * dt * 0.6; b.wy += (s * (i % 2 ? -1 : 1) - b.wy) * dt * 0.5; b.wz += (-b.vx * 1.8 - b.wz) * dt * 0.7;
      spin(b.rot, b.wx, b.wy, b.wz, dt);
      // the squeeze springs back and overshoots a little
      b.squashV += (-b.squash * 190 - b.squashV * 9) * dt; b.squash += b.squashV * dt;
      b.since += dt; b.glow *= Math.exp(-dt * 3.2);
    });
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const p = this.balls[i], q = this.balls[j], dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d >= R * 2 || d < 1e-4) continue;
      const nx = dx / d, ny = dy / d, over = (R * 2 - d) / 2;
      p.x -= nx * over; p.y -= ny * over; q.x += nx * over; q.y += ny * over;
      const rel = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
      if (rel >= 0) continue;
      p.vx += rel * nx; p.vy += rel * ny; q.vx -= rel * nx; q.vy -= rel * ny;
      const tang = (q.vx - p.vx) * -ny + (q.vy - p.vy) * nx;
      p.wz += tang * 3.5; q.wz += tang * 3.5; p.wy += nx * 0.8; q.wy -= nx * 0.8; p.wx -= ny * 0.8; q.wx += ny * 0.8;
      this.knock(p, nx, ny, -rel); this.knock(q, -nx, -ny, -rel);
      this.shock(p.x + nx * R, p.y + ny * R, 0, 0, -rel, j);
    }
    const impact = f.params.impact ?? 0.16;
    for (const s of this.shocks) s.age += dt;
    this.shocks = this.shocks.filter((s) => s.age < s.life);
    this.uShock.fill(0); this.uShockDir.fill(0);
    this.shocks.forEach((s, i) => {
      const u = s.age / s.life, out = 1 - Math.pow(1 - u, 2.2);
      this.uShock.set([s.x, s.y, 0.02 + out * (0.12 + 0.42 * impact) * (0.6 + 0.4 * s.force), (1 - u) * (1 - u) * Math.min(1, u * 12) * s.force * Math.min(1, impact * 5) * 0.8], i * 4);
      this.uShockDir.set([s.dx, s.dy, Math.min(s.col, MAXB - 1), 0], i * 4);
    });
    this.balls.forEach((b, i) => {
      this.uBall.set([b.x, b.y, R * 0.92, b.glow], i * 4); this.uRot.set(b.rot, i * 9);
      // neighbours share a little of their range, so a melody passes from one to the next
      this.uRange.set([n === 1 ? 0 : Math.max(0, i / n - 0.04), n === 1 ? 1 : Math.min(1, (i + 1) / n + 0.04), b.since, b.force], i * 4);
      this.uTouch.set([...b.touch, Math.max(-0.2, Math.min(0.12, b.squash))], i * 4);
      this.uCol.set(this.col(1 + (i % 3)), i * 3);
    });
    const gl = this.ctx.gl, px = Math.max(1, this.h / 1000);
    const p = this.echo.bind(this.p.use()).f('uAspect', A).f('uPx', this.px).f('uWidth', 0.85 * px).f('uHalo', 5).f('uGlow', 0.3).f('uTime', this.t).f('uAdd', 1.1)
      .f('uAmt', (0.35 + 0.65 * f.shared.lively * 2) * (0.35 + 1.3 * (f.params.reach ?? 0.5))).f('uBalls', n);
    const v4 = (k: string, d: Float32Array) => { const l = p.loc(k + '[0]'); if (l) gl.uniform4fv(l, d); };
    v4('uBall', this.uBall); v4('uRange', this.uRange); v4('uTouch', this.uTouch); v4('uShock', this.uShock); v4('uShockDir', this.uShockDir);
    gl.uniformMatrix3fv(p.loc('uRot[0]'), false, this.uRot); gl.uniform3fv(p.loc('uCol[0]'), this.uCol);
    this.sheet.begin();
    this.wires.draw(p, 160, n * RINGS + this.shocks.length);
    this.sheet.lay(this.fb.read);
  }
  dispose() { super.dispose(); this.echo.dispose(); this.sheet.dispose(); this.wires.dispose(); }
}

export const bounce: ArtworkDef = {
  id: 'bounce',
  name: 'Bounce',
  collection: 'Form',
  blurb: 'Spheres of fine rings knock against the frame and each other. They share the music, low notes in the first and high notes in the last, and every ring swells with its own pitch.',
  palettes,
  roles: ['Background', 'Ball 1', 'Ball 2', 'Ball 3'],
  tint: 1,
  controls: [
    { id: 'count', label: 'Balls', hint: 'How many spheres share the music', min: 1, max: MAXB, step: 1, default: 2, format: (v) => String(Math.round(v)) },
    { id: 'size', label: 'Size', hint: 'Size of the spheres', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'reach', label: 'Reach', hint: 'How far a note pushes its ring outward', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'speed', label: 'Speed', hint: 'How fast they travel', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'impact', label: 'Ripples', hint: 'Size of the rings that leave a knock', min: 0, max: 1, step: 0.01, default: 0.16 },
    { id: 'trail', label: 'Trail', hint: 'How long the light of their path lingers', min: 0, max: 1, step: 0.01, default: 0.25 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or further from the spheres', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.05, bloom: 0.08, vignette: 0.2, lift: [0.003, 0.003, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Bounce(ctx),
  drift: 0.4,
  variants: [
    { name: 'Colliding Pair', params: { count: 2, size: 0.45, speed: 0.5, impact: 0.16, trail: 0.15 }, palette: 'paper' },
    { name: 'Solo Globe', params: { count: 1, size: 0.75, speed: 0.4, impact: 0.18, trail: 0.15, reach: 0.65 }, palette: 'mint' },
    { name: 'Ricochet Trio', params: { count: 3, size: 0.45, speed: 0.75, impact: 0.26, trail: 0.4 }, palette: 'deco' },
    { name: 'Long Exposure', params: { count: 2, size: 0.4, speed: 0.5, impact: 0.12, trail: 0.95 }, palette: 'rose' },
  ],
};
