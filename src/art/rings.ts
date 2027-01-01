// Rings: a planet in half shadow, with rings made of fine lines of light. Every line is a pitch, bass on the
// inside, treble on the outside. A struck note lights its line at the point nearest to you, and that stretch of
// light lifts off the plane and travels around the planet as a ripple. Bass notes also roll outward through all
// of them. Grains of ice drift along between the lines, so you can see that the rings turn. The planet's clouds
// run around the same axis as the rings, and planet and rings shade each other.
//
// How it's drawn: the lines are thin strips that add up as light in a float buffer (as in lib/lightlines); one
// pass then paints space, planet and moons, and lays that light over them.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { LINE_FRAG, LINE_VERT } from './lib/lightlines';

const LINES = 132, SEGS = 220, ICE = 1300, ICE_SEGS = 5;

const RING_LINES = LINE_VERT.replace('out vec3 vCol;', 'out vec3 vCol;\nout vec3 vAt;') + TRAIL_GLSL + `
uniform float uTilt, uSpin, uRoll, uR, uHw, uTime, uIce, uLively;
uniform vec2 uPan;
uniform vec3 uRingLo, uRingHi, uSun, uL;
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash11(i + 7.0), hash11(i + 8.0), f); }
// what the music does at radius share u, a (angle) past the point nearest to the viewer: x light of a struck note, y lift
vec2 music(float u, float r, float a) {
  float pitch = 0.02 + 0.94 * u, w = 1.9 / pow(r * 0.72, 0.9), ago = a / w;   // inner lines run faster
  float h = 0.5 * trail(pitch, ago).y + 0.3 * trail(pitch, ago + 0.06).y + 0.2 * trail(pitch, ago + 0.12).y;
  float arc = h * exp(-ago * 0.30) * smoothstep(0.0, 0.30, a) * smoothstep(6.28, 5.2, a);
  float t = u * 1.3, wave = 0.5 * (trail(0.07, t).y + trail(0.07, t + 0.07).y) + 0.5 * (trail(0.16, t).y + trail(0.16, t + 0.07).y);
  wave *= 0.5 * (1.0 - 0.6 * u);
  return vec2(arc, (0.24 * arc * (0.8 + 0.2 * sin(a * 9.0 - uTime * 2.0)) + 0.085 * wave) * uLively);
}
vec3 place(float u, float r, float a) {
  float lift = music(u, r, a).y + 0.010 * sin(a * 2.0 + r * 2.4 - uTime * 0.35) + 0.006 * sin(a * 3.0 - r * 5.0 + uTime * 0.27);
  float c = cos(uTilt), s = sin(uTilt), n = r * cos(a);
  return vec3(r * sin(a), -n * s + lift * c, n * c + lift * s);   // x right, y up, z toward the viewer
}
vec2 screen(vec3 p) {
  vec2 q = p.xy * (10.0 / (10.0 - p.z));
  float cr = cos(uRoll), sr = sin(uRoll);
  return uPan + uR * vec2(cr * q.x - sr * q.y, sr * q.x + cr * q.y);
}
void main() {
  float id = float(gl_InstanceID), h = hash11(id * 1.31 + 2.0), u, r, a, len = 0.0, light, hw = uHw;
  if (uIce < 0.5) {
    u = clamp((id + 0.5 + (h - 0.5) * 0.9) / ${LINES}.0, 0.0, 1.0);
    a = lineU() * 2.0 * PI;
    // bundles of bright and faint lines, with two dark gaps
    light = (0.25 + 0.95 * n1(u * 23.0) * n1(u * 61.0 + 3.0) + 0.35 * h * h) * smoothstep(0.004, 0.022, abs(u - 0.62)) * smoothstep(0.002, 0.012, abs(u - 0.31));
    light *= smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.93, u) * 0.46;
  } else {
    u = pow(h, 0.85); len = mix(0.012, 0.06, hash11(id + 91.0));
    if (abs(u - 0.62) < 0.02 || abs(u - 0.31) < 0.01) u += 0.045;
    r = 1.32 + 1.35 * u;
    a = mod(hash11(id * 3.7 + 11.0) * 2.0 * PI + uSpin * 1.9 / pow(r * 0.72, 0.9), 2.0 * PI) + (lineU() - 0.5) * len;
    float e = lineU() * (1.0 - lineU()) * 4.0;
    light = e * (0.25 + 0.9 * pow(hash11(id + 47.0), 3.0)); hw *= 0.9;
  }
  r = 1.32 + 1.35 * u;
  vec3 P = place(u, r, a), Q = place(u, r, a + 0.012);
  vec2 q = screen(P), dq = screen(Q) - q, m = music(u, r, a);
  float held = 0.5 * trail(0.02 + 0.94 * u, 0.03).x + 0.5 * trail(0.02 + 0.94 * u, 0.12).x;
  float near = clamp(P.z / 5.0 + 0.5, 0.0, 1.0);
  // the planet's shadow falls across them
  float along = dot(P, uL), off = length(P - uL * along);
  float shade = along < 0.0 ? mix(0.05, 1.0, smoothstep(0.90, 1.10, off)) : 1.0;
  float struck = pow(max(m.x, 1e-4), 1.6);
  light = light * (1.0 + 1.7 * held * held * uLively) * mix(0.55, 1.25, near) + (uIce < 0.5 ? 4.2 : 1.6 * light) * struck * uLively;
  light *= mix(0.42, 1.0, sqrt(abs(sin(uTilt))));   // seen flat, they all lie on top of each other
  vec3 col = mix(uRingLo, uRingHi, smoothstep(0.1, 0.9, u));
  col = mix(col, uSun, clamp(0.06 + 0.75 * m.x + (uIce > 0.5 ? 0.35 : 0.0), 0.0, 0.8));
  // One line in three is fine, the rest are soft and fill the space between, so the rings never turn into a grid that
  // shimmers on a small screen. A note brings its lines into focus.
  float gap = 1.35 * uR / uPx / ${LINES}.0, fine = step(0.66, hash11(id + 23.0));
  float blur = uIce > 0.5 ? 0.0 : gap * mix(2.2, 0.35, fine) * (1.0 - smoothstep(0.05, 0.36, m.x));
  silk(q, dq, hw * mix(0.7, 1.35, near) * (1.0 + 0.8 * m.x), blur, 0.0, light * shade * (uIce > 0.5 ? 1.0 : mix(1.0, 1.25, fine)), col);
  vAt = P;
}`;
// behind the planet there is nothing to see
const RING_FRAG = LINE_FRAG.replace('in vec3 vCol;', 'in vec3 vCol;\nin vec3 vAt;\nuniform float uAa;')
  .replace('fragColor = vec4(vCol *', 'if (vAt.z < 0.0) l *= smoothstep(1.0 - uAa, 1.0 + uAa, length(vAt.xy) * 10.0 / (10.0 - vAt.z));\n  fragColor = vec4(vCol *');

const FRAG = PRELUDE + TRAIL_GLSL + `
uniform sampler2D uSrc;
uniform float uAspect, uTilt, uSpin, uZoom, uRoll, uAzim, uPx, uTime, uLively;
uniform vec2 uPan;
uniform vec4 uMoons;   // moon1 (angle, orbitR), moon2 (angle, orbitR)
uniform vec3 uSpace, uPlanet, uBand, uRingLo, uRingHi, uSun, uL;

// a sunlit moon; drawn in the pass (behind or in front of the rings) it belongs to
vec3 moon(vec3 col, vec2 q, vec2 m, float s, float front) {
  float n = m.y * cos(m.x), z = n * cos(uTilt);
  if ((z >= 0.0 ? 1.0 : 0.0) != front || (z < 0.0 && length(q) < 1.0)) return col;
  float k = 10.0 / (10.0 - z);
  vec2 d = (q - vec2(m.y * sin(m.x), -n * sin(uTilt)) * k) / (s * k);
  float md = length(d), aa = uPx / s;
  if (md > 1.0 + aa) return col;
  vec3 nn = vec3(d, sqrt(max(1.0 - md * md, 0.0)));
  float lam = smoothstep(-0.06, 0.9, dot(nn, uL)), mott = 0.86 + 0.28 * vnoise(d * 3.0 + m.y * 9.0);
  return mix(col, mix(uPlanet, uSun, 0.5) * mott * (0.02 + 1.0 * lam), 1.0 - smoothstep(1.0 - aa, 1.0 + aa, md));
}
// stars never get smaller than a pixel, so they don't flicker as the camera drifts
float stars(vec2 q, float thr, float size, float seed) {
  vec2 c = floor(q);
  float h = hash12(c + seed);
  if (h < thr) return 0.0;
  float d = length(fract(q) - 0.5 - (hash22(c + seed) - 0.5) * 0.4);
  return (1.0 - smoothstep(0.0, size, d)) * (0.3 + 0.7 * fract(h * 7919.0));
}
// noise around the planet: lon goes in as a circle, so there is no seam
float cloud(float lon, float lat, float k, float l) { return vnoise(vec2(cos(lon), sin(lon)) * k + vec2(lat * l, -lat * l * 0.83) + 20.0); }

void main() {
  vec2 p = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  float R = 0.20 * uZoom;
  vec2 q = (p - uPan) / R;                          // in planet radii
  float cr = cos(uRoll), sr = sin(uRoll);
  q = vec2(cr * q.x + sr * q.y, -sr * q.x + cr * q.y);

  vec3 col = uSpace * 0.55;
  vec2 sp1 = (p + 2.0 - uPan * 0.45 + vec2(uAzim * 0.06, 0.0)) * 196.0, sp2 = (p + 2.0 - uPan * 0.2 + vec2(uAzim * 0.025, 0.0)) * 91.0;
  float px = uPx * R;     // frame heights per pixel
  col += vec3(0.95, 0.94, 1.0) * (stars(sp1, 0.998, max(0.2, px * 196.0 * 1.4), 0.0) * 0.4 + stars(sp2, 0.9975, max(0.14, px * 91.0 * 1.6), 31.0) * 0.85);
  float dust = fbm(p * vec2(1.5, 2.6) + vec2(uAzim * 0.03 + 3.0, p.x * 0.6), 4);
  col += mix(uBand, uRingHi, 0.55) * smoothstep(0.42, 0.85, dust) * 0.05 + mix(uBand, uRingHi, 0.4) * 0.035 * exp(-length(q) * 0.5);

  col = moon(col, q, uMoons.xy, 0.070, 0.0);
  col = moon(col, q, uMoons.zw, 0.046, 0.0);

  // the planet. Its axis stands on the plane of the rings
  float pd = length(q);
  vec3 A = vec3(0.0, cos(uTilt), sin(uTilt)), B = vec3(0.0, -sin(uTilt), cos(uTilt));
  float sunSide = dot(normalize(q + 1e-5), normalize(uL.xy)) * 0.5 + 0.5;
  // air: a thin bright line at the lit edge, and a breath of light outside it
  col += mix(uRingHi, uSun, 0.45) * exp(-max(pd - 1.0, 0.0) * 17.0) * pow(sunSide, 3.0) * 0.34 * smoothstep(1.0 - 2.5 * uPx, 1.0, pd);
  if (pd < 1.0) {
    vec3 n = vec3(q, sqrt(max(1.0 - pd * pd, 0.0)));
    float lat = dot(n, A), lon = atan(n.x, dot(n, B)) + uAzim * 0.6;
    // winds: neighboring belts slide past each other, and curl where they meet
    float belt = sin(lat * 11.0 + 0.6) * 0.5, l1 = lon + uSpin * (0.5 + 0.35 * belt);
    float w1 = cloud(l1, lat, 1.5, 3.2), w2 = cloud(l1 * 1.0 + w1 * 1.4, lat + 0.10 * w1, 3.6, 7.0);
    float y = lat + 0.085 * (w1 - 0.5) + 0.050 * (w2 - 0.5) * (1.0 - lat * lat);
    float broad = vnoise(vec2(y * 7.5 + 3.0, 1.5)), thin = vnoise(vec2(y * 24.0 + 9.0, 5.5)), fine = vnoise(vec2(y * 70.0 + w2 * 2.0, 8.5));
    float bright = smoothstep(0.22, 0.80, 0.56 * broad + 0.30 * thin + 0.14 * fine);
    vec3 surf = mix(uBand * 0.62, uPlanet, bright);
    surf = mix(surf, mix(uPlanet, uSun, 0.55), smoothstep(0.62, 0.95, bright * (0.7 + 0.5 * w2)) * 0.55);
    surf = mix(surf, uBand * 0.5, smoothstep(0.55, 1.0, abs(lat)) * 0.6);
    float lam = dot(n, uL), day = smoothstep(-0.10, 0.85, lam);
    // the rings' shadow: go toward the sun until the plane of the rings
    float to = -lat / (abs(dot(uL, A)) < 0.02 ? 0.02 : dot(uL, A)), shadow = 0.0;
    if (to > 0.0) {
      float rr = length(n + uL * to), u = (rr - 1.32) / 1.35;
      shadow = smoothstep(0.0, 0.06, u) * smoothstep(1.0, 0.92, u) * smoothstep(0.0, 0.05, abs(u - 0.62)) * (0.35 + 0.5 * vnoise(vec2(u * 30.0, 2.0)));
    }
    // each belt is a pitch too: it glows a little while that pitch plays, also at night
    float v = trailRound(0.06 + 0.42 * (lat + 1.0), 0.06).x;
    vec3 pc = surf * day * (1.0 - 0.72 * shadow) * 1.05;
    pc += mix(uRingLo, uRingHi, lat * 0.5 + 0.5) * v * v * bright * (0.05 + 0.16 * day) * uLively * n.z;
    pc += mix(uRingHi, uSun, 0.5) * pow(1.0 - n.z, 2.6) * smoothstep(-0.25, 0.7, lam) * 0.75;   // air along the edge
    pc += mix(uRingLo, uRingHi, 0.5) * 0.012 * n.z;                                                // light from the rings
    col = mix(col, pc, 1.0 - smoothstep(1.0 - 2.0 * uPx, 1.0, pd));
  }

  // the light of the rings. It rolls off by its strongest channel, so its color survives where many lines meet
  vec3 d = max(texture(uSrc, vUv).rgb, 0.0);
  float m = max(d.r, max(d.g, d.b)) + 1e-5, lit = m / (m + 0.85);
  vec3 c = mix(d / m * lit, uSun * lit, 0.45 * smoothstep(1.5, 7.0, m));
  col = col * (1.0 - lit * 0.85) + c * 0.96;

  col = moon(col, q, uMoons.xy, 0.070, 1.0);
  col = moon(col, q, uMoons.zw, 0.046, 1.0);
  fragColor = vec4(col, 1.0);
}`;

const palettes: Palette[] = [
  // space, planet, planet bands, inner ring, outer ring, sunlight
  { id: 'sand', name: 'Sandstone', colors: ['#05060a', '#c9a77c', '#8a6a4a', '#e8c79a', '#9fb4d8', '#fff2dc'], dark: true },
  { id: 'ice', name: 'Ice giant', colors: ['#03060a', '#7fb2c9', '#3f6f8a', '#cfe6f2', '#8fa0ff', '#eef8ff'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#07050a', '#c98a8a', '#7a4a5a', '#f2c4b0', '#c9a0ff', '#fff0e6'], dark: true },
  { id: 'mono', name: 'Silver', colors: ['#050505', '#a8a49c', '#5e5b55', '#e6e1d6', '#b8b4ab', '#ffffff'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#030807', '#7fb89a', '#3d7562', '#e6f0cf', '#7fc7c0', '#fff8e4'], dark: true },
];

class Rings implements ArtworkInstance {
  private p: Program;
  private line: Program;
  private vao: WebGLVertexArrayObject;
  private light: Target | null = null;
  private hear = new Hear(0.35, 0.34);
  private trail: Trail;
  private spin = Math.random() * 20;
  private time = Math.random() * 60;
  private cam = 0;
  private azim = 0;
  private moon = [0.6, 3.8];
  private pal = palettes[0];
  constructor(private ctx: ArtContext) {
    this.p = ctx.program('rings', FRAG);
    this.line = ctx.program('rings.line', RING_FRAG, RING_LINES);
    this.vao = ctx.gl.createVertexArray()!;
    this.trail = new Trail(ctx.gl, 512);
  }
  resize(w: number, h: number) {
    if (this.light && this.light.w === w && this.light.h === h) return;
    this.light?.dispose();
    this.light = new Target(this.ctx.gl, w, h, this.ctx.caps.floatRT);
  }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const a = f.audio, gl = this.ctx.gl, lively = 0.4 + f.shared.lively * 1.2;
    this.hear.update(f);
    this.trail.push(this.hear, f.dt);
    if (!this.light || this.light.w !== out.w || this.light.h !== out.h) this.resize(out.w, out.h);
    const orbit = f.params.orbit ?? 0.55;
    this.spin += f.dt * (0.09 + 0.10 * a.energySlow);
    this.time += f.dt;
    // Graceful, visibly flowing orbital camera motion scaled by Orbit
    this.cam += f.dt * (0.16 + 0.42 * orbit);
    this.azim += f.dt * (0.06 + 0.34 * orbit);

    const userZoom = (0.62 + 0.86 * (f.params.zoom ?? 0.45)) * Math.min(1, 0.36 + 0.64 * f.aspect);   // on a phone the rings still fit
    const zoom = userZoom * (1.0 + (0.05 + 0.20 * orbit) * Math.sin(this.cam * 0.72) + 0.04 * Math.sin(this.cam * 0.31 + 1));
    const roll = -0.18 + (0.05 + 0.36 * orbit) * Math.sin(this.cam * 0.48);
    const panX = orbit * 0.11 * f.aspect * Math.sin(this.cam * 0.36 + 1.2);
    const panY = orbit * 0.065 * Math.cos(this.cam * 0.41);

    this.moon[0] += f.dt * (0.28 + 0.22 * a.energySlow);
    this.moon[1] -= f.dt * (0.17 + 0.14 * a.energySlow);

    const c = this.pal.colors.map(lin);
    const lean = f.params.tilt ?? 0.5, baseTilt = 0.08 + 0.58 * lean + 2.8 * Math.max(0, lean - 0.5) ** 2;   // the last half opens to a view from above
    const tilt = Math.max(-1.3, Math.min(1.45, baseTilt * (1 - orbit * 0.55) + orbit * (0.58 * Math.sin(this.cam * 0.38)) + f.orbit.pitch * 1.2));


    // the sun stands low at the left and wanders a little, so the planet is always partly night
    const sa = 0.30 * Math.sin(this.azim * 0.35 + f.orbit.yaw * 0.8), L = [-0.84 * Math.cos(sa) + 0.30 * Math.sin(sa), 0.36, 0.30 * Math.cos(sa) + 0.84 * Math.sin(sa)];
    const ll = Math.hypot(L[0], L[1], L[2]); L[0] /= ll; L[1] /= ll; L[2] /= ll;
    const R = 0.2 * zoom, h = out.h;

    this.light!.clear(0, 0, 0, 1);
    this.light!.bind();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.vao);
    const weight = Math.max(0.5, Math.min(2.4, h / 1000)) * Math.max(0.75, Math.min(1.5, zoom));
    for (const ice of [0, 1]) {
      const segs = ice ? ICE_SEGS : SEGS;
      this.line.use().f('uAspect', f.aspect).f('uPx', 1 / h).f('uSegs', segs).f('uAa', 1 / h / R)
        .f('uTilt', tilt).f('uSpin', this.spin + this.azim * 0.5).f('uRoll', roll).f('uR', R).f('uHw', 0.52 * weight).f('uTime', this.time).f('uIce', ice)
        .f('uPan', panX, panY).f('uLively', lively).v3('uL', L)
        .v3('uRingLo', c[3]).v3('uRingHi', c[4]).v3('uSun', c[5])
        .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (segs + 1) * 2, ice ? ICE : LINES);
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);

    this.p.use()
      .tex('uSrc', this.light!.tex)
      .f('uAspect', f.aspect).f('uTilt', tilt).f('uSpin', this.spin).f('uTime', this.time).f('uLively', lively)
      .f('uZoom', zoom).f('uRoll', roll).f('uAzim', this.azim + f.orbit.yaw).f('uPan', panX, panY)
      .f('uMoons', this.moon[0], 3.05, this.moon[1], 3.6).v3('uL', L)
      .f('uPx', 1 / h / R).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head)
      .v3('uSpace', c[0]).v3('uPlanet', c[1]).v3('uBand', c[2]).v3('uRingLo', c[3]).v3('uRingHi', c[4]).v3('uSun', c[5]);
    blit(gl, out);
  }
  dispose() { this.trail.dispose(); this.light?.dispose(); this.ctx.gl.deleteVertexArray(this.vao); }
}

export const rings: ArtworkDef = {
  id: 'rings',
  name: 'Rings',
  collection: 'Cosmos',
  blurb: 'A planet with rings made of fine lines of light, bass on the inside, treble on the outside. Each note lights up its own ring, and the ripple travels around the planet.',
  palettes,
  roles: ['Space', 'Planet', 'Bands', 'Inner ring', 'Outer ring', 'Sunlight'],
  tint: 3,
  controls: [
    { id: 'zoom', label: 'Zoom', hint: 'Pull back to frame both moons, or zoom close into the rings', min: 0, max: 1, step: 0.01, default: 0.45, group: 'camera' },
    // Evolve keeps Orbit and Tilt where the rings stay open to the view (the full ranges were edge-on a quarter of the time)
    { id: 'orbit', label: 'Orbit', hint: 'How actively the camera orbits around and across the ring plane', min: 0, max: 1, step: 0.01, default: 0.55, group: 'camera', evolve: [0.1, 0.34] },
    { id: 'tilt', label: 'Tilt', group: 'camera', hint: 'How open the rings are to your view', min: 0, max: 1, step: 0.01, default: 0.5, evolve: [0.66, 0.92] },
  ],
  finish: { grain: 0.05, bloom: 0.12, vignette: 0.22, lift: [0, 0, 0.001], gain: [1, 1, 1], gamma: 1, saturation: 1.06 },
  ambientFps: 30,
  create: (ctx) => new Rings(ctx),
  draggable: true,
  variants: [
    { name: 'Sandstone', params: { orbit: 0.55, tilt: 0.5 }, palette: 'sand' },
    { name: 'Ring Dive', params: { orbit: 0.6, tilt: 0.3, zoom: 1 }, palette: 'ice' },
    { name: 'Edge-On', params: { orbit: 0.08, tilt: 0.04, zoom: 0.6 }, palette: 'mono' },
    { name: 'Overhead', params: { orbit: 0.12, tilt: 1.0, zoom: 0.3 }, palette: 'rose' },
  ],
};
