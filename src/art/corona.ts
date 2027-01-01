// Corona: a total eclipse. The corona around the black disc is the spectrum, bass at
// the bottom and treble at the top, the same on both sides: a ray grows while its
// pitch plays, and a struck note is a wave of light that leaves the limb there and
// travels outward along its ray. Strong notes also throw rose fire off the limb: a loop
// that climbs while its pitch keeps being struck, then lets go and drifts away.
//
// One pass over the frame; the light's journey outward is read from Trail.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { SPEC_N } from '../audio/features';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';

const MAXP = 9, LIFE = 3.6;

const FRAG = PRELUDE + TRAIL_GLSL + `
uniform float uAspect, uTime, uR, uPx, uReach, uTail;
uniform int uStyle;
uniform float uSpec[${SPEC_N}];
uniform sampler2D uFire;
uniform vec3 uBg, uCorona, uRose, uSky;
float spec(float x) {
  float fx = clamp(x, 0.0, 1.0) * ${(SPEC_N - 1).toFixed(1)};
  int i = min(int(fx), ${SPEC_N - 2});
  float t = clamp(fx - float(i), 0.0, 1.0);
  return mix(uSpec[i], uSpec[i + 1], t * t * (3.0 - 2.0 * t));
}
// a star never gets smaller than a pixel: it gets fainter instead, so the field doesn't flicker
vec3 starLayer(vec2 q, float scale, float thr, float size, float seed) {
  vec2 sp = q * scale, cell = floor(sp);
  float h = hash12(cell + seed);
  if (h < thr) return vec3(0.0);
  vec2 o = hash22(cell + seed + 7.0) - 0.5;
  float d = length(fract(sp) - 0.5 - o * 0.5), s = max(size, uPx * scale * 1.3);
  float tw = 0.7 + 0.3 * sin(uTime * (0.4 + fract(h * 911.0)) + h * 6000.0);
  vec3 tint = mix(vec3(1.0, 0.86, 0.72), vec3(0.75, 0.85, 1.0), fract(h * 5077.0));
  return tint * (1.0 - smoothstep(0.0, s, d)) * tw * min(1.0, 1.6 * size * size / (s * s));
}
// a wave front with a soft face, about a tenth of a second deep
vec2 soft(float pitch, float ago) {
  vec2 h = vec2(0.0);
  for (int i = 0; i < 6 + uZero_; i++) h += trail(pitch, ago + (float(i) - 1.5) * 0.045) * (i == 0 || i == 5 ? 0.09 : 0.205);
  return h;
}
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y) - vec2(uAspect * 0.5, 0.5);
  float r = length(p), d = max(r - uR, 0.0);
  vec2 dir = p / max(r, 1e-4);
  float m = 1.0 - acos(clamp(dir.y, -0.99999, 0.99999)) / 3.14159265;   // 0 bottom (bass) .. 1 top (treble)
  float pitch = 0.03 + 0.95 * m;

  // night sky
  vec3 col = mix(uSky, uBg, smoothstep(-0.5, 0.5, p.y));
  float rot = uTime * 0.004, cr = cos(rot), sr = sin(rot);
  vec2 q = mat2(cr, -sr, sr, cr) * p;
  float bx = dot(q, vec2(0.4104, 0.9119)) / 0.16, band = exp(-bx * bx);
  float dust = fbm(q * 5.0 + 3.0, 5);
  col += mix(uSky, vec3(0.75, 0.72, 0.85), 0.5) * band * smoothstep(0.35, 0.75, dust) * 0.09;
  for (int i = 0; i < 3 + uZero_; i++) {
    float k = float(i);
    col += starLayer(q, 300.0 / (1.0 + k * k), 0.9975 - 0.0022 * k, 0.3 / (1.0 + 0.8 * k), 50.0 * k) * (0.4 + 0.2 * k) * (i == 0 ? 1.0 + band * 2.0 : 1.0);
  }
  vec2 v1 = p - vec2(-0.42 * min(1.0, uAspect / 1.2), 0.21), v2 = p - vec2(0.37 * min(1.0, uAspect / 1.2), -0.16);
  col += vec3(1.0, 0.95, 0.85) * (exp(-length(v1) * 260.0) * 1.6 + exp(-length(v1) * 30.0) * 0.04) + vec3(1.0, 0.75, 0.6) * exp(-length(v2) * 300.0) * 1.1;

  // the corona's threads: noise around the circle (no seam), softer further out
  float n1 = vnoise(dir * 13.0 + vec2(uTime * 0.03, d * 1.2)), n2 = vnoise(dir * 34.0 + vec2(7.0 - uTime * 0.04, d * 2.0)), n3 = vnoise(dir * 4.0 + vec2(3.0, uTime * 0.05));
  float rays = 0.34 + 1.05 * n1 * (0.45 + 0.75 * n2) + 0.25 * n3 * n3;
  rays = mix(rays, 0.62 + 0.4 * (n1 - 0.5), smoothstep(0.05, 0.6, d) * 0.55);
  float v = spec(pitch), reach = (0.045 + 0.05 * n3 + 0.2 * v * v) * uReach;
  float carry = 2.1;     // seconds for the light to travel one frame height
  float glow = 0.0, wave = 0.0;
  vec3 light = vec3(0.0);
  if (uStyle == 2) {
    // a magnetic field: every line leaves the limb, arches over the equator and comes back. The line's
    // height is the pitch (bass close, treble far out), and a struck note runs up both feet of its line
    float ca = max(abs(dir.x), 1e-3), L = r / (uR * ca * ca);          // a field line has one L
    float open = smoothstep(3.0, 7.0, L);
    float x = log(max(L, 1.0)) / log(6.5);
    float ln = 0.35 + 0.65 * vnoise(vec2(x * 46.0, 2.0)) + 0.5 * vnoise(vec2(x * 15.0, 9.0 + uTime * 0.05));
    float top = sqrt(max(1.0 - 1.0 / max(L, 1.0001), 1e-4)), along = 1.0 - min(1.0, abs(dir.y) / top);   // 0 foot .. 1 crown
    vec2 h = soft(x, along * 0.75);
    float arch = exp(-d * 5.5) * (1.0 - open) * smoothstep(0.0, 0.02, d);
    light += uCorona * arch * ln * (0.2 + 0.75 * h.x * h.x + 0.9 * h.y * h.y);
    light += mix(uCorona, uRose, 0.55) * arch * ln * h.y * h.y * 0.8;
    // plumes from both poles, where the lines never close
    float pole = pow(abs(dir.y), 5.0);
    rays = 0.4 + 1.5 * n2 * n1; reach *= 0.5 + 0.9 * pole;
    glow = exp(-d / max(reach, 0.01)) * rays * (0.22 + 0.55 * pole) * (0.5 + 0.9 * v);
  } else {
    glow = exp(-d / max(reach, 0.01)) * rays * (0.31 + 0.5 * v) + 0.03 * rays / (1.0 + d * d * 50.0);
    vec2 h = soft(pitch, d * carry * (0.8 + 0.5 * n1 + 0.15 * n3));     // some threads carry it faster, so the front is feathered
    wave = (h.y * h.y * 0.95 + h.x * h.x * 0.22) * rays * exp(-d * uTail);
  }
  light += uCorona * (glow + wave);
  light += uCorona * exp(-d * 90.0) * 0.62;                                  // the bright thin ring at the limb

  if (uStyle == 1) {
    // diamond ring: the last bead of sunlight, with the lens's faint cross
    float ba = 0.65 + 0.06 * sin(uTime * 0.12);
    vec2 dp = p - vec2(cos(ba), sin(ba)) * (uR + 0.002), ad = abs(dp);
    float bd = length(dp), e = 1.0 / max(uPx * 1.5, 0.0045);
    float cross = exp(-ad.x * e) * exp(-ad.y * 6.5) + exp(-ad.y * e) * exp(-ad.x * 6.5);
    vec2 di = abs(vec2(dp.x + dp.y, dp.x - dp.y)) * 0.7071;
    cross += 0.4 * (exp(-di.x * e) * exp(-di.y * 14.0) + exp(-di.y * e) * exp(-di.x * 14.0));
    light += mix(uCorona, vec3(1.0), 0.55) * (exp(-bd * 55.0) * 1.7 + exp(-bd * 14.0) * 0.45 + cross * 0.7);
  } else if (uStyle == 3) {
    // a halo of ice crystals around it: a note's light reaches the halo a moment later and makes it glint there
    float hr = uR * 2.15, x = (r - hr) / 0.012, y = (r - hr) / 0.05;
    vec2 h = trail(pitch, (hr - uR) * carry + 0.02), h2 = trail(pitch, (hr - uR) * carry + 0.07);
    float g = 0.5 * (h.y * h.y + h2.y * h2.y), k = 0.34 + 0.45 * h.x + 1.1 * g;
    light += mix(uCorona, uRose, 0.35) * (exp(-x * x) * k + exp(-y * y) * (0.12 + 0.35 * g) * (r > hr ? 1.0 : 0.6));
    light += uCorona * exp(-max(r - hr, 0.0) * 9.0) * step(hr, r) * 0.05;
  } else if (uStyle == 4) {
    // ring of fire: the sun is wider than the moon. Its rim is the spectrum, and struck notes are beads on it
    vec2 h = 0.5 * (trail(pitch, 0.0) + trail(pitch, 0.05));
    float w = 0.008 + 0.014 * v * v + 0.011 * h.y * h.y, x = d / w;
    light *= 0.55;
    light += mix(uCorona, vec3(1.0), 0.35) * exp(-x * x * 0.8) * (1.5 + 0.9 * h.y * h.y) + mix(uCorona, uRose, 0.5) * exp(-d / (w * 3.2)) * (0.4 + 0.7 * h.y * h.y);
  }

  light += textureLod(uFire, vUv, 0.0).rgb;
  float disc = smoothstep(uR + uPx * 0.8, uR - uPx * 0.8, r);
  vec3 c = mix(col + light, uBg * 0.6, disc);
  fragColor = vec4(c / (1.0 + max(c - 0.75, 0.0) * 0.9), 1.0);
}`;

const FIRE = PRELUDE + `
uniform float uAspect, uTime, uR;
uniform vec4 uProm[${MAXP}];     // angle, height now, width, brightness
uniform vec2 uProm2[${MAXP}];    // how far it has let go of the limb, seed
uniform vec3 uCorona, uRose;
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y) - vec2(uAspect * 0.5, 0.5);
  float d = max(length(p) - uR, 0.0);
  vec3 light = vec3(0.0);
  // prominences: rose fire thrown up at the limb. A loop rooted at both feet, frayed by the heat, with
  // strands blown out of it; once it lets go, the feet fade and the crown drifts off
  float ang = atan(p.y, p.x);
  for (int i = 0; i < ${MAXP} + uZero_; i++) {
    vec4 P = uProm[i]; vec2 Q = uProm2[i];
    if (P.w <= 0.001) continue;
    float da = (mod(ang - P.x + 3.14159265, 6.2831853) - 3.14159265) * (uR + 0.7 * d);
    if (abs(da) > P.z * 2.0 + 0.03 || d > P.y * 2.4 + 0.04) continue;
    float big = smoothstep(0.02, 0.09, P.y), up = d / max(P.y, 1e-3);
    vec2 w = vec2(da, d) * mix(70.0, 34.0, big) + vec2(Q.y * 31.0, -uTime * 1.1);
    vec2 n = vec2(vnoise(w), vnoise(w + 17.3)) - 0.5, n2 = vec2(vnoise(w * 2.7), vnoise(w * 2.7 + 5.1)) - 0.5;
    vec2 blow = (n + 0.22 * n2) * P.y * (0.25 + 0.55 * min(up, 1.4)) * 0.75;
    vec2 e = vec2((da + blow.x) / P.z, (d + blow.y * 0.7) / max(P.y, 1e-3));
    float el = length(e), th = 0.0036 + 0.095 * P.y * (1.0 + 1.5 * Q.x), t1 = (el - 1.0) * P.y / th, t2 = (el - 0.62) * P.y / (th * 0.8);
    float feet = mix(1.0, smoothstep(0.15, 0.95, e.y), Q.x);
    float loop = (exp(-t1 * t1) + 0.16 * exp(-t2 * t2)) * feet + 0.4 * exp(-el * el * 1.6) * feet + 0.5 * exp(-d * 160.0 - e.x * e.x) * (1.0 - Q.x);
    // strands blown outward past the crown
    float s1 = vnoise(vec2(e.x * 4.5 + Q.y * 13.0, d * 14.0 - uTime * 0.9)), s2 = vnoise(vec2(e.x * 11.0 - Q.y * 7.0, d * 24.0 - uTime * 1.5));
    loop += 1.5 * s1 * s1 * (0.35 + 0.9 * s2) * exp(-e.x * e.x * 1.5) * exp(-max(up - 0.35, 0.0) * 2.1) * feet * big;
    float heat = 0.35 + 1.1 * vnoise(vec2(da * 110.0 + P.x * 50.0, d * 90.0 - uTime * 1.2));
    light += mix(uRose, uCorona, 0.22 * exp(-t1 * t1) * big) * loop * P.w * mix(heat, 0.55 + 0.45 * heat, big);
  }
  fragColor = vec4(light, 1.0);
}`;

const palettes: Palette[] = [
  // zenith, corona, prominence, horizon glow
  { id: 'totality', name: 'Totality', colors: ['#03040a', '#f3ecff', '#ff6f8e', '#1b2440'], dark: true },
  { id: 'gold', name: 'Gold', colors: ['#060403', '#ffd9a0', '#ff5a3c', '#2a1c12'], dark: true },
  { id: 'ice', name: 'Ice', colors: ['#020509', '#cdeaff', '#9d7bff', '#0e2236'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#07040a', '#ffd6e6', '#ff8a5c', '#2a1430'], dark: true },
  { id: 'fire', name: 'Ring of fire', colors: ['#050304', '#ffc27a', '#ff4a2c', '#241019'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#020706', '#d6ffe9', '#ffb067', '#0c2a28'], dark: true },
];

class Corona implements ArtworkInstance {
  private p: Program; private pFire: Program; private fire: Target | null = null;
  private hear = new Hear(0.3, 0.26);
  private trail: Trail;
  private sm = new Float32Array(SPEC_N);
  private prom = new Float32Array(MAXP * 4);                                    // what the shader gets
  private prom2 = new Float32Array(MAXP * 2);
  private loops: { k: number; side: number; a: number; age: number; h: number; s: number; now: number; feed: number; seed: number }[] = [];
  private wait = 0;
  private pal = palettes[0];
  constructor(private ctx: ArtContext) {
    this.p = ctx.program('corona', FRAG); this.pFire = ctx.program('corona.fire', FIRE);
    this.trail = new Trail(ctx.gl, 512);
  }
  resize(w: number, h: number) { const a = Math.ceil(w * 0.6), b = Math.ceil(h * 0.6); if (this.fire?.w === a && this.fire.h === b) return; this.fire?.dispose(); this.fire = new Target(this.ctx.gl, a, b, this.ctx.caps.floatRT); }
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const h = this.hear, lively = 0.4 + f.shared.lively * 1.2, trail = f.params.trail ?? 0.5, style = Math.round(f.params.style ?? 0);
    h.ring = 0.14 + 0.3 * trail;
    h.update(f);
    this.trail.push(h, f.dt);
    // rays grow quickly and shrink slowly
    for (let k = 0; k < SPEC_N; k++) {
      const v = 0.25 * h.spec[Math.max(0, k - 1)] + 0.5 * h.spec[k] + 0.25 * h.spec[Math.min(SPEC_N - 1, k + 1)];
      this.sm[k] += (v - this.sm[k]) * (1 - Math.exp(-f.realDt / (v > this.sm[k] ? 0.1 : 0.75)));
    }
    // a struck note throws fire at its own place on the limb. Struck again while it burns, it is fed and climbs higher
    this.wait -= f.realDt;
    for (const l of this.loops) { l.feed = Math.max(l.feed * Math.exp(-f.realDt / 0.55), h.hit[l.k]); if (l.age > 0.9 && l.age < LIFE * 0.5 && h.hit[l.k] > 0.7) l.age -= f.dt * 0.8; }
    if (this.wait <= 0 && this.loops.length < MAXP) {
      let best = 0, at = -1;
      for (let k = 1; k < SPEC_N - 1; k++) {
        const v = h.hit[k];
        if (v > best && v >= h.hit[k - 1] && v >= h.hit[k + 1] && !this.loops.some((l) => Math.abs(l.k - k) < 4 && l.age < 1.1)) { best = v; at = k; }
      }
      if (best > 0.62) {
        this.wait = 0.2;
        const m = at / (SPEC_N - 1), last = this.loops[this.loops.length - 1], side = last && Math.random() < 0.75 ? -last.side : Math.random() < 0.5 ? -1 : 1;
        // most are small, now and then one is big
        const size = 0.030 + 0.034 * best * best + 0.038 * Math.pow(Math.random(), 3) + (f.audio.bigMoment ? 0.02 : 0);
        this.loops.push({ k: at, side, a: -Math.PI / 2 + side * (0.12 + m * (Math.PI - 0.24)), age: 0, h: size * (1.2 - 0.45 * m) * Math.min(1.3, 0.55 + 0.45 * lively), s: 0.55 + 0.45 * Math.random(), now: 0, feed: best, seed: Math.random() });
      }
    }
    this.prom.fill(0);
    for (const l of this.loops) l.age += f.dt;
    this.loops = this.loops.filter((l) => l.age < LIFE);
    this.loops.forEach((l, i) => {
      const go = Math.max(0, (l.age - LIFE * 0.38) / (LIFE * 0.62)), rise = 1 - Math.exp(-l.age * 4.2);
      // it shoots up, breathes with its pitch, and keeps drifting outward after it has let go
      const want = l.h * (0.2 + 0.8 * rise) * (0.72 + 0.55 * l.feed) * (1 + 0.95 * go);
      l.now += (want - l.now) * (1 - Math.exp(-f.realDt / (want > l.now ? 0.07 : 0.5)));
      this.prom.set([l.a + l.side * 0.05 * go * (l.seed - 0.5), l.now, l.h * l.s * (0.55 + 0.45 * rise) * (1 + 0.45 * go), 1.15 * Math.min(1, l.age / 0.09) * Math.pow(1 - l.age / LIFE, 1.35) * (0.8 + 0.4 * l.feed)], i * 4);
      this.prom2.set([go * go * (3 - 2 * go), l.seed], i * 2);
    });
    const c = this.pal.colors.map(lin);
    const R = (0.11 + 0.06 * (f.params.size ?? 0.5)) * Math.min(1, 0.55 + 0.45 * f.aspect);
    this.pFire.use().f('uAspect', f.aspect).f('uTime', f.time).f('uR', R).v4('uProm', this.prom).v2('uProm2', this.prom2).v3('uCorona', c[1]).v3('uRose', c[2]);
    blit(this.ctx.gl, this.fire!);
    this.p.use().f('uAspect', f.aspect).f('uTime', f.time).f('uPx', 1 / out.h).f('uR', R).tex('uFire', this.fire!.tex)
      .f('uReach', (0.7 + 0.5 * lively) * (0.75 + 0.5 * trail)).f('uTail', 6.6 - 4.4 * trail).i('uStyle', style)
      .fv('uSpec', this.sm)
      .v3('uBg', c[0]).v3('uCorona', c[1]).v3('uRose', c[2]).v3('uSky', c[3])
      .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
    blit(this.ctx.gl, out);
  }
  dispose() { this.trail.dispose(); this.fire?.dispose(); }
}

export const corona: ArtworkDef = {
  id: 'corona',
  name: 'Corona',
  collection: 'Cosmos',
  blurb: 'A total eclipse whose corona is the music: bass at the bottom, treble at the top. Each note sends light outward along its ray, and strong ones throw a loop of fire.',
  palettes,
  roles: ['Zenith', 'Corona', 'Prominences', 'Horizon'],
  tint: 2,
  controls: [
    { id: 'style', label: 'Phase', hint: 'Form of the eclipse corona', min: 0, max: 4, step: 1, default: 0, hidden: true, format: (v) => ['Totality', 'Diamond ring', 'Dipole', 'Ice halo', 'Ring of fire'][Math.round(v)] ?? '' },
    { id: 'size', label: 'Size', hint: 'Size of the eclipsed sun', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'trail', label: 'Trail', hint: 'How far the light travels out before it fades', min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  finish: { grain: 0.045, bloom: 0.12, vignette: 0.22, lift: [0.002, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Corona(ctx),
  variants: [
    { name: 'Totality', params: { style: 0, size: 0.5, trail: 0.5 }, palette: 'totality' },
    { name: 'Diamond ring', params: { style: 1, size: 0.58, trail: 0.65 }, palette: 'gold' },
    { name: 'Magnetic dipole', params: { style: 2, size: 0.42, trail: 0.72 }, palette: 'rose' },
    { name: 'Ice halo', params: { style: 3, size: 0.38, trail: 0.48 }, palette: 'ice' },
    { name: 'Ring of fire', params: { style: 4, size: 1, trail: 0.4 }, palette: 'fire' },
  ],
};
