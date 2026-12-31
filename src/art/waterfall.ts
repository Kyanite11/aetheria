// Ridges — the music drawn as a mountain range, one line per moment. The front line
// is now: low notes lift it on the left, high notes on the right. Then the line is
// let go and travels away, so the last seconds stand behind it as a range, each ridge
// hiding what lies behind it.

import type { ArtContext, ArtworkDef, ArtworkInstance, Frame, Palette } from './types';
import { lin } from './types';
import type { Program, Target } from '../gl/core';
import { env } from '../audio/features';
import { Relief, ROW_GLSL, Trail, Wires, type Camera } from './lib/vectorwire';
import { orbitEye } from './lib/solid';

const SCENES = ['Moonrise', 'Pulsar', 'Valley', 'Small Planet', 'Mirror Lake', 'Cloud Sea'];
/** 60 rows of the trail are laid down over this distance. */
const REACH = 2.6;
/** Lines in front of the live one, which rise out of nothing toward it. */
const FRONT = 9;

const GEO = ROW_GLSL + `
uniform sampler2D uLand;
uniform vec2 uLandHead;
uniform float uScene, uRows, uShift, uGap, uHeight, uWide, uMirror, uTime;
uniform vec4 uPh;
vec2 note(float pitch, float z) {
  float a = z / ${REACH.toFixed(1)}, b = 0.034;
  return 0.5 * row(uLand, uLandHead, pitch, a + b) + 0.25 * (row(uLand, uLandHead, pitch, a) + row(uLand, uLandHead, pitch, a + 2.0 * b));
}
// what is left of x above a floor, with a soft foot: a hard cut puts a corner in every line where a hill begins
float above(float x, float floor_) { float q = x - floor_; return 0.5 * (q + sqrt(q * q + 0.0036)) * smoothstep(0.0, 0.06, x); }
// slow, broad unevenness that belongs to the ground and travels with it
float rough(float x, float z) {
  float a = sin(uPh.x - z * 1.3 + x * 2.1 + 0.8 * sin(uPh.y - z * 0.7 - x * 1.3)), b = sin(uPh.y - z * 0.7 + x * 3.7 + 1.1 * sin(uPh.x - z * 1.3 + x));
  return 0.6 * a + 0.4 * b;
}
// inf: height 0..1, pitch, struck, how much is left of the line here
void wire(vec2 uv, out vec3 pos, out vec4 inf) {
  float j = uv.y * uRows - 0.5 + uShift - ${FRONT.toFixed(1)}, z = j * uGap;
  float front = smoothstep(${(-FRONT).toFixed(1)} + 1.0, -1.0, j), age = max(z, 0.0), rise = z < 0.0 ? exp(-z * z * 9.0) : 1.0;
  if (uScene > 2.5 && uScene < 3.5) {
    // a small planet: every line is a ring, born at the pole and sliding down over the horizon
    float a = uv.x * 6.2831853, th = max(j + ${FRONT.toFixed(1)}, 0.0) / uRows * 3.12;
    // up one side of the planet and down the other, rounded where they meet so no crease runs down from the pole
    float pitch = acos(clamp(cos(a), -1.0, 1.0)) / 3.14159265;
    pitch = sqrt(pitch * pitch + 0.006) - 0.0775 * (1.0 - pitch); pitch = 1.0 - pitch; pitch = 1.0 - (sqrt(pitch * pitch + 0.006) - 0.0775 * (1.0 - pitch));
    vec2 l = note(pitch, max(z + ${FRONT.toFixed(1)} * uGap, 0.0)) * smoothstep(0.05, 0.75, th) * (1.0 - smoothstep(1.9, 2.8, th));
    l.x = above(l.x, 0.10) * 1.11;
    float r = 1.0 + l.x * uHeight * 0.62 * (0.88 + 0.12 * rough(a * 0.0 + sin(a) * 2.0, z)) + 0.012 * rough(cos(a) * 3.0, z);
    pos = vec3(sin(th) * cos(a), cos(th), sin(th) * sin(a)) * r;
    inf = vec4(l.x, pitch, l.y, smoothstep(0.05, 0.22, th) * (1.0 - smoothstep(2.96, 3.08, th)));
    return;
  }
  float s = uv.x * 2.0 - 1.0; s = 3.2 * s * (0.32 + 0.68 * s * s);
  float k = abs(s), pitch = 0.5 + 0.5 * s;
  // only what stands out rises; the outermost notes melt into the hills around them
  vec2 l = note(pitch, age); l.x = above(l.x, 0.13) * 1.15;
  l *= rise * (1.0 - smoothstep(0.70, 1.18, k));
  float m = l.x, x, y, keep = front, ro = rough(s * 2.4, z);
  float d = 3.2 + max(z, -1.0);
  x = s * (0.75 + 0.60 * d) * uWide;
  float swell = mix(0.85, 1.75, smoothstep(0.0, 13.0, age));
  y = m * (0.84 + 0.16 * ro) * 1.75 * uHeight * swell;
  if (uScene < 0.5) {
    y += (0.05 + 0.22 * smoothstep(0.55, 1.3, k)) * (1.0 + ro) + 0.75 * smoothstep(0.7, 2.4, k) * (1.0 + 0.4 * ro) * rise;
  } else if (uScene < 1.5) {
    // the print: straight lines, a tall middle, room at both sides
    x = s * 5.6 * uWide; z = j * 0.2;
    float mid = exp(-pow(k * 1.05, 4.0));
    y = (m * 2.5 * uHeight * (0.9 + 0.1 * ro) + 0.014 * (1.0 + rough(s * 4.0, age))) * mid;
    keep *= 1.0 - smoothstep(1.02, 1.22, k);
  } else if (uScene < 2.5) {
    // a valley: the ground climbs to both sides, the notes stand on the slopes
    float side = smoothstep(0.10, 1.5, k);
    y = y * smoothstep(0.02, 0.34, k) * 1.05 + (2.5 * side * side + 1.2 * smoothstep(1.2, 3.0, k)) * (0.92 + 0.12 * ro) * mix(0.55, 1.0, smoothstep(0.0, 8.0, age)) * rise;
  } else if (uScene < 4.5) {
    // the far shore of a lake, and its reflection
    y = (y * 1.35 + 0.03 + 0.06 * (1.0 + ro) + 0.6 * smoothstep(0.7, 2.2, k) * (1.0 + 0.5 * ro)) * smoothstep(0.0, 0.7, z + 0.25);
    z = max(z, -0.25) + 2.4;
    keep = smoothstep(-0.2, 0.15, j * uGap);
    if (uMirror < 0.0) x += 0.022 * sin(y * 9.0 + uTime * 0.9 + s * 2.0) * smoothstep(0.0, 0.5, y);
    y *= uMirror;
  } else {
    // peaks above a sea of cloud
    y = y * 1.25 + 0.16 * (1.0 + ro) + 0.25 * smoothstep(0.8, 2.0, k) * (1.0 + ro);
  }
  pos = vec3(x, y, -z);
  inf = vec4(m, pitch, l.y, keep);
}
`;

const INK = `
uniform vec3 uBg, uNear, uFar, uMoon;
uniform float uDepth, uMist, uLight;
vec4 ink(vec2 uv, vec3 pos, vec4 inf, vec3 nrm, float dist, out float width) {
  float j = uv.y * uRows - 0.5 + uShift - ${FRONT.toFixed(1)}, z = j * uGap, t = clamp(z / uDepth, 0.0, 1.0), high = abs(pos.y);
  bool ball = uScene > 2.5 && uScene < 3.5, print = uScene > 0.5 && uScene < 1.5;
  float crest = inf.x * inf.x, now = exp(-z * z * 5.0);
  vec3 c = mix(uNear, uFar, smoothstep(0.0, 0.75, t));
  float lit = 0.34 + 0.95 * smoothstep(0.02, 0.6, inf.x) + 0.7 * inf.z * inf.x, a = inf.w;
  if (ball) {
    c = mix(uNear, uFar, smoothstep(0.1, 0.9, inf.y)); high = length(pos) - 1.0; now = 0.0;
    lit = 0.30 + 1.1 * smoothstep(0.02, 0.6, inf.x);
  } else if (print) {
    c = mix(uNear, uFar, 0.55 * t); lit = 0.75 + 0.5 * inf.x; a *= 1.0 - smoothstep(0.86, 1.0, t);
  } else {
    a *= 1.0 - smoothstep(0.55, 1.0, t);
    // the feet of the mountains stand in mist
    lit *= mix(1.0, 0.22 + 0.78 * smoothstep(0.02, 0.55, high), uMist * smoothstep(0.02, 0.35, t));
    if (uScene > 4.5) a *= smoothstep(0.30, 0.95, high);
  }
  c = mix(c, uMoon, 0.55 * smoothstep(0.35, 1.0, inf.x));
  lit += 1.1 * now * (0.25 + inf.x);
  if (uMirror < 0.0) { a *= 0.6 * (1.0 - smoothstep(0.4, 3.2, high)); }
  width = (ball ? 1.5 : print ? 1.7 : mix(2.1, 1.0, smoothstep(0.0, 0.6, t))) * (0.85 + 0.35 * inf.x + 0.5 * now * inf.x);
  return vec4(c * lit * (0.45 + 0.75 * uLight) * a, a);
}
`;

const SKY = `
uniform vec3 uBg, uNear, uFar, uMoon;
uniform float uScene, uTime, uSkyAmt, uMist, uWide;
uniform vec3 uMoonDir;
float starAt(vec2 g, float dens, float px) {
  vec2 id = floor(g), h = hash22(id + 5.0), q = fract(g) - 0.2 - 0.6 * h;
  float big = hash12(id + 17.0), r = 0.02 + 0.03 * big * big;
  return step(1.0 - dens, big) * smoothstep(r + px * 1.3, r * 0.2, length(q)) * (0.10 + 0.9 * pow(hash12(id + 71.0), 6.0)) * (0.75 + 0.25 * sin(uTime * (0.4 + h.x) + h.y * 40.0));
}
vec3 sky(vec3 d, vec2 p) {
  float el = asin(clamp(d.y, -1.0, 1.0)), wet = 1.0;
  if (uScene > 3.5 && uScene < 4.5 && el < 0.0) {
    // still water: the sky again, darker, broken into slow bands
    wet = mix(1.0, 0.5, smoothstep(0.05, 0.22, -el)); float w = 0.03 / (0.03 - el);
    el = -el + 0.012 * sin(1.0 / (0.02 - el) * 1.7 + uTime * 0.9) * (1.0 - w);
    d = normalize(vec3(d.x + 0.012 * sin(1.0 / (0.03 + el) * 2.3 - uTime * 0.7) * (1.0 - w), sin(el), d.z));
  }
  float az = atan(d.x, -d.z), e = max(el, 0.0), px = 1.0 / (uRes.y * uFoc);
  if (uScene > 0.5 && uScene < 1.5) {
    vec3 c = uBg * (0.9 + 0.25 * exp(-dot(p, p) * 3.0));
    return c;
  }
  if (uScene > 2.5 && uScene < 3.5) {
    float r = length(p);
    vec3 c = uBg * (1.0 - 0.45 * smoothstep(0.2, 1.0, r)) + mix(uFar, uMoon, 0.4) * 0.06 * exp(-r * r * 6.0) * uSkyAmt * 2.0;
    return c + mix(uMoon, vec3(1.0), 0.5) * starAt(vec2(az * cos((floor(el * 30.0) + 0.5) / 30.0), el) * 30.0, 0.45, 30.0 * px) * 0.8 * uSkyAmt * smoothstep(1.4, 1.1, abs(el));
  }
  vec3 dusk = mix(uFar, uMoon, 0.3);
  vec3 c = uBg * (1.0 - 0.4 * smoothstep(0.1, 0.9, e));
  c += dusk * (uScene > 4.5 ? 0.20 : 0.115) * exp(-e * (uScene > 4.5 ? 4.0 : 6.0)) + uNear * 0.055 * exp(-e * 12.0);
  if (uScene > 1.5 && uScene < 2.5) {
    // a long exposure: the stars turn around one still point above the valley
    vec3 pole = normalize(vec3(0.0, 0.30, -1.0)), u = normalize(cross(pole, vec3(0.0, 1.0, 0.0))), v = cross(u, pole);
    float r = acos(clamp(dot(d, pole), -1.0, 1.0)), th = atan(dot(d, u), dot(d, v)), n = 95.0, i = floor(r * n);
    float s = 0.0;
    for (int k = 0; k < 2 + uZero_; k++) {
      float h = hash12(vec2(i, 3.0 + float(k) * 9.0)), h2 = hash12(vec2(i, 21.0 + float(k) * 5.0));
      float q = fract((th / 6.2831853) + h + uTime * 0.0012), len = 0.10 + 0.14 * h2;
      float arc = smoothstep(0.0, len, q) * smoothstep(len + 0.004, len, q);
      float line = smoothstep(1.3, 0.3, abs(r * n - i - 0.25 - 0.5 * h2) / (n * px));
      s += arc * line * (0.10 + 0.9 * h * h * h) * step(0.25, h2);
    }
    c += mix(uMoon, uFar, 0.35) * s * 0.85 * uSkyAmt * smoothstep(0.02, 0.22, el);
    c += uMoon * 0.018 * exp(-r * r * 14.0) * uSkyAmt;
  } else {
    float st = starAt(vec2(az * cos((floor(el * 34.0) + 0.5) / 34.0), el) * 34.0, 0.32, 34.0 * px);
    float md = acos(clamp(dot(normalize(d), uMoonDir), -1.0, 1.0)), R = 0.135, disc = smoothstep(R + 1.2 * px, R - 1.2 * px, md);
    vec3 mu = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0))), mv = cross(mu, uMoonDir);
    vec2 q = vec2(dot(d, mu), dot(d, mv)) / R;
    // the moon: a lit ball with its dark seas, a little haze over its lower half
    float ball = sqrt(max(1.0 - dot(q, q), 0.0));
    float seas = smoothstep(0.42, 0.70, fbm(q * 1.7 + 4.2, 4)), fine = fbm(q * 7.0 + 9.0, 3);
    float lum = (0.62 + 0.38 * pow(max(ball, 1e-3), 0.45)) * (1.0 - 0.42 * seas) * (0.88 + 0.24 * fine);
    lum *= mix(0.42, 1.0, smoothstep(-1.0, 0.5, q.y));
    float on = uSkyAmt;
    c += mix(uMoon, vec3(1.0), 0.5) * st * 0.7 * uSkyAmt * smoothstep(0.12, 0.5, el) * (1.0 - disc * on) * smoothstep(R, R * 2.6, md);
    c = mix(c, c * 0.25 + uMoon * lum * 0.80, disc * min(1.0, on * 1.6));
    c += (uMoon * 0.13 * exp(-max(md - R, 0.0) * 15.0) + mix(uMoon, uFar, 0.6) * 0.045 * exp(-md * 3.0)) * on * (1.0 - disc);
    // long thin cloud, lit where it passes the moon
    float cl = smoothstep(0.50, 0.78, fbm(vec2(az * 1.8 - uTime * 0.006, el * 6.0 + 0.5 * az), 5)) * smoothstep(0.03, 0.2, el) * smoothstep(0.95, 0.4, el);
    c = mix(c, c * 0.72 + dusk * 0.035 + uMoon * 0.13 * exp(-md * 4.5) * on, cl * 0.6);
  }
  return c * wet;
}
`;

const SKIN = `
uniform vec3 uBg, uNear, uFar, uMoon;
uniform float uScene, uDepth, uMist, uMirror, uGap, uShift, uRows, uDist, uTime;
vec4 skin(vec2 uv, vec3 pos, vec4 inf, vec3 n, vec3 v) {
  float z = (uv.y * uRows - 0.5 + uShift - ${FRONT.toFixed(1)}) * uGap, t = clamp(z / uDepth, 0.0, 1.0);
  vec3 dusk = mix(uFar, uMoon, 0.3);
  if (dot(n, v) < 0.0) n = -n;
  if (uScene > 0.5 && uScene < 1.5) return vec4(uBg * (0.9 + 0.1 * inf.x), inf.w * (1.0 - smoothstep(0.9, 1.0, t)));
  if (uScene > 2.5 && uScene < 3.5) {
    float rim = pow(max(1.0 - dot(n, v), 1e-3), 3.0), key = 0.5 + 0.5 * dot(n, normalize(vec3(-0.5, 0.75, 0.45)));
    vec3 c = mix(uNear, uFar, smoothstep(0.1, 0.9, inf.y));
    return vec4(uBg * 0.45 + c * (0.05 * key * key + 0.13 * rim + 0.10 * inf.x * inf.x), 1.0);   // closed at the pole, so you never look through to the lines on the far side
  }
  // a dark slope that catches a little light from the sky, its foot lost in mist
  float high = abs(pos.y), lamb = 0.5 + 0.5 * dot(n, normalize(vec3(0.25, 0.75, 0.6)));
  vec3 body = uBg * 0.42 + mix(uNear, uFar, smoothstep(0.0, 0.7, t)) * (0.018 + 0.05 * lamb * lamb * smoothstep(0.1, 1.2, high));
  float low = exp(-high * (uScene > 4.5 ? 2.6 : 3.2));
  vec3 horizon = uBg + dusk * 0.115 + uNear * 0.055, fog = mix(uBg * 0.7 + dusk * 0.06, horizon, smoothstep(0.1, 0.7, t));
  body = mix(body, fog, clamp(low * uMist * smoothstep(0.0, 0.30, t) + 0.8 * smoothstep(0.30, 0.95, t), 0.0, 1.0));
  if (uScene > 4.5) {
    // the cloud tops: soft heaps in the moonlight, closing over the feet of the peaks
    vec2 q = vec2(pos.x * 0.55, (z - uDist) * 0.62);
    float heap = fbm(q + vec2(uTime * 0.02, 0.0), 4), heap2 = fbm(q + vec2(uTime * 0.02 + 0.22, 0.30), 4);
    vec3 cloud = mix(uBg * 0.8 + dusk * 0.05, uBg * 0.6 + mix(dusk, uMoon, 0.4) * 0.30, clamp(0.35 + 0.9 * (heap - 0.42) + 2.6 * (heap - heap2), 0.0, 1.0));
    cloud = mix(cloud, uBg + dusk * 0.20 + uNear * 0.055, 0.85 * smoothstep(0.35, 0.95, t));
    body = mix(body, cloud, (1.0 - smoothstep(0.20, 0.95, high + 0.7 * (0.5 - heap))) * (0.4 + 0.6 * uMist));
  }
  // the lake's shore is solid down to the water
  float a = (uScene > 3.5 && uScene < 4.5 ? 1.0 : smoothstep(0.0, 0.5, inf.w)) * (1.0 - smoothstep(0.62, 1.0, t));
  if (uMirror < 0.0) { body *= 0.55; a *= 1.0 - smoothstep(2.4, 3.6, high); }
  return vec4(body, a);
}
`;

const palettes: Palette[] = [
  // background, near ridges, far ridges, moon and mist
  { id: 'dusk', name: 'Dusk', colors: ['#0d0a16', '#ffb48a', '#8a74e0', '#ffe2c0'], dark: true },
  { id: 'paper', name: 'Night paper', colors: ['#0f0e0d', '#f4ead8', '#a79f92', '#fff6e4'], dark: true },
  { id: 'sea', name: 'Sea', colors: ['#050b14', '#9fe6ff', '#3f74c8', '#dff4ff'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#120808', '#ff8a4e', '#b03a50', '#ffd09a'], dark: true },
  { id: 'fir', name: 'Fir', colors: ['#060d0c', '#c4f0c8', '#3f9484', '#f3f0d0'], dark: true },
  { id: 'heather', name: 'Heather', colors: ['#130d1c', '#ff9fc0', '#6f86e8', '#ffd9e6'], dark: true },
];

class Ridges implements ArtworkInstance {
  private w: Wires;
  private relief = new Relief(2.05, 0.04, 0.42);
  private land: Trail;
  private aspect = 1.6; private t = 0; private dist = 0; private speed = 2; private spin = 0;
  private c = palettes[0].colors.map(lin);
  constructor(private ctx: ArtContext) {
    this.w = new Wires(ctx, 'ridges', { geometry: GEO, ink: INK, skin: SKIN, sky: SKY });
    this.land = new Trail(ctx.gl);
  }
  resize(w: number, h: number) { this.aspect = w / h; this.w.resize(w, h); }
  setPalette(p: Palette) { this.c = p.colors.map(lin); }
  render(f: Frame, out: Target) {
    const P = f.params, h = this.relief, scene = Math.max(0, Math.min(5, Math.round(P.scene ?? 0))), rest = f.rest ?? 0, dt = Math.min(f.dt, 0.1);
    h.update(f); h.shape(f.realDt);
    this.speed = env(this.speed, (0.7 + 3.4 * (P.speed ?? 0.45)) * (0.8 + 0.4 * h.energy) * (1 - 0.65 * rest), f.realDt, 0.8, 1.2);
    const step = this.speed * dt * f.motion;
    this.dist += step; this.t += dt * f.motion; this.spin += dt * f.motion * (0.03 + 0.05 * h.energy);
    this.land.push(h.rows, step / REACH);

    const print = scene === 1, ball = scene === 3, lake = scene === 4;
    const depth = 15.5, rows = Math.round((this.ctx.preview ? 40 : 46 + 50 * (P.lines ?? 0.5)) * (print ? 0.8 : ball ? 1.05 : 1));
    const gap = depth / (rows - FRONT);
    const wide = Math.max(0.36, Math.min(1.15, this.aspect / 1.6)), soft = (x: number, m: number) => m * Math.tanh(x / m);
    const zoom = P.zoom ?? 0.4, tilt = P.tilt ?? 0.4, oz = f.orbit.zoom ?? 1, sway = Math.sin(this.t * 0.05);
    const yaw = soft(f.orbit.yaw, 0.26), up = tilt + soft(f.orbit.pitch, 0.6) * 0.7;
    let cam: Camera;
    if (ball) {
      cam = { eye: orbitEye([0, 0, 0], 4.35 * (1.3 - 0.7 * zoom) / oz, this.spin + f.orbit.yaw, Math.max(-1.45, Math.min(1.45, 0.55 + 0.9 * tilt + f.orbit.pitch))), at: [0, 0, 0], foc: 1.12 * Math.min(1, this.aspect / 0.85), near: 0.2, far: 30 };
    } else if (print) {
      // a long lens from far away: hardly any perspective, like ink on paper
      const D = 130, a = 0.52 + 0.34 * Math.max(0, up), z0 = 5.7;
      const w = 0.80 + 0.32 * zoom;
      cam = { eye: [Math.sin(yaw) * D, Math.sin(a) * D, -z0 + Math.cos(a) * Math.cos(yaw) * D], at: [0, 0.2, -z0], foc: 14.6 * w * oz * (this.aspect < 0.8 ? 0.86 : 1), near: 60, far: 200 };
    } else {
      const y = (lake ? 0.75 : scene === 5 ? 1.75 : 1.35) + 1.9 * Math.max(0, up), back = 1.1 * (0.4 - zoom);
      const look = lake ? 0.55 : scene === 2 ? 1.75 : scene === 5 ? 1.2 : 1.5;
      cam = {
        eye: [0.35 * sway, y, 3.1 + back], at: [0.35 * sway + Math.tan(yaw) * 11, look + 0.25 * (y - 1.7), -8],
        foc: (0.86 + 0.5 * zoom) * oz, near: 0.2, far: 60, shift: [0, lake ? -0.04 : 0],
      };
    }
    // the moon wanders slowly across the range, sinking behind it and rising again
    const ma = 0.24 * Math.sin(this.t * 0.013 + 0.5) * wide, me = (lake ? 0.215 : 0.195) + 0.045 * Math.sin(this.t * 0.021 + 1);
    const c = this.c, TAU = Math.PI * 2;
    const set = (mirror: number) => (p: Program) => p
      .tex('uLand', this.land.tex).f('uLandHead', ...this.land.head)
      .f('uScene', scene).f('uRows', rows).f('uShift', (this.dist / gap) % 1).f('uGap', gap).f('uDepth', depth)
      .f('uHeight', 0.35 + 1.05 * (P.height ?? 0.6)).f('uWide', wide).f('uMirror', mirror).f('uTime', this.t).f('uDist', this.dist % 4096)
      .f('uPh', (this.dist * 1.3) % TAU, (this.dist * 0.7) % TAU, 0, 0)
      .f('uMist', P.mist ?? 0.5).f('uLight', P.glow ?? 0.5).f('uSkyAmt', P.moon ?? 0.6)
      .f('uMoonDir', Math.sin(ma) * Math.cos(me), Math.sin(me), -Math.cos(ma) * Math.cos(me))
      .v3('uBg', c[0]).v3('uNear', c[1]).v3('uFar', c[2]).v3('uMoon', c[3]) as unknown as void;
    const segs = this.ctx.preview ? 150 : [180, 240, 320, 360][Math.max(0, Math.min(3, this.ctx.tier))], w = this.w;
    w.begin(cam, set(1));
    if (lake) { w.skin(set(-1), rows * 2, segs, 0); w.lines(set(-1), rows, segs, 1, { halo: 0.5 }); }
    // two strips per line: the lines sit exactly on the skin's corners
    w.skin(set(1), rows * 2, segs, 0);
    w.lines(set(1), rows, segs, 1, { halo: 0.55, bias: ball ? 0.0008 : 0.0004 });
    w.end(out);
  }
  dispose() { this.w.dispose(); this.land.dispose(); }
}

const isPrint = (p: Record<string, number>) => Math.round(p.scene ?? 0) === 1, isBall = (p: Record<string, number>) => Math.round(p.scene ?? 0) === 3;
export const ridges: ArtworkDef = {
  id: 'ridges',
  name: 'Ridges',
  collection: 'Line',
  blurb: 'The music as a mountain range, one line for each moment. The front line rises with the notes, low ones left and high ones right, then travels away and becomes a ridge.',
  palettes,
  roles: ['Background', 'Near ridges', 'Far ridges', 'Moon'],
  tint: 1,
  draggable: true,
  controls: [
    { id: 'scene', label: 'Scene', hint: 'Where the range stands', min: 0, max: 5, step: 1, default: 0, hidden: true, format: (v) => SCENES[Math.round(v)] ?? '' },
    { id: 'height', label: 'Height', hint: 'How tall the notes stand', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'speed', label: 'Speed', hint: 'How fast the ridges travel away', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'lines', label: 'Lines', hint: 'A few bold lines or many fine ones', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'glow', label: 'Line light', hint: 'How brightly the lines are drawn', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'mist', label: 'Mist', hint: 'Mist around the feet of the mountains', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => !isPrint(p) && !isBall(p) },
    { id: 'moon', label: 'Sky light', hint: 'How brightly the moon and stars shine', min: 0, max: 1, step: 0.01, default: 0.6, when: (p) => !isPrint(p) },
    { id: 'tilt', label: 'Altitude', hint: 'Stand low before the range or look down on it', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
    { id: 'zoom', label: 'Zoom', hint: 'The whole range or a closer view', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
  ],
  finish: { grain: 0.05, bloom: 0.09, vignette: 0.2, lift: [0.003, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Ridges(ctx),
  variants: [
    { name: 'Moonrise', params: { scene: 0 }, palette: 'dusk' },
    { name: 'Pulsar', params: { scene: 1, lines: 0.6, height: 0.7 }, palette: 'paper' },
    { name: 'Valley', params: { scene: 2, height: 0.6 }, palette: 'sea' },
    { name: 'Small Planet', params: { scene: 3, height: 0.6 }, palette: 'heather' },
    { name: 'Mirror Lake', params: { scene: 4, moon: 0.7 }, palette: 'fir' },
    { name: 'Cloud Sea', params: { scene: 5, mist: 0.9, height: 0.7, lines: 0.7 }, palette: 'ember' },
  ],
};
