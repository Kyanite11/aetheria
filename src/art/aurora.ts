// Aurora — folded curtains of light over a night landscape. Each curtain is a
// real sheet hanging high in the air: it winds away and back in depth, so its
// rays crowd together in the folds, just as they do in the sky. The music runs
// along it, low notes on one side and high notes on the other. A note lights
// its part from the lower edge upward and lingers, the bass sends a slow bend
// along the folds, and the curtains further back still show what was played a
// moment before.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { blendAdd, blendOff } from './lib/gfx';
import { Hear, TRAIL_GLSL } from './lib/hear';
import { Echo } from './lib/echo';
import { Rng } from '../lib/rng';

const COLS = 900;

const CURTAIN_V = `#version 300 es
precision highp float;
uniform highp int uZero_;
uniform float uAspect, uT, uHorizon, uCount, uFold, uTall;
uniform int uScene;
out vec4 vS;      // along the curtain, height, crowding, how long ago
out vec3 vM;
${TRAIL_GLSL}
// where the foot of the curtain hangs, seen from above: x across, y away from the viewer
vec2 path(float s, float c) {
  float t = uT * 0.05, q = c * 2.4, f = 0.35 + 0.9 * uFold;
  float bend = trail(0.1, 0.1 + s * 1.8 + c * 0.35).x;     // the bass travels along the folds
  float x = (s - 0.5) * (4.4 + c * 1.2) + f * (0.2 * sin(s * 9.0 + q + t * 2.1) + 0.075 * sin(s * 21.0 - t * 3.0 + q * 1.7) + 0.012 * sin(s * 47.0 + t * 5.0));
  float z = 1.75 + c * 0.62 + f * (0.32 * sin(s * 6.3 - t * 1.6 + q * 2.0) + 0.075 * cos(s * 17.0 + t * 2.4 + q) + 0.012 * cos(s * 43.0 - t * 4.0)) + 0.05 * bend * sin(s * 15.0 - uT * 0.5);
  return vec2(x, max(z, 0.62));
}
vec3 place(float s, float v, float c, float h) {
  if (uScene == 3) {
    // straight overhead: the rays run together toward the zenith
    float a = s * 6.28318 + 1.5708, t = uT * 0.04, q = c * 2.1;
    float bend = trail(0.1, 0.1 + abs(s * 2.0 - 1.0) * 1.2).x;
    float r = 0.42 + c * 0.17 + (0.3 + 0.9 * uFold) * (0.05 * sin(a * 3.0 + t * 2.0 + q) + 0.035 * sin(a * 7.0 - t * 3.0 + q) + 0.012 * sin(a * 17.0 + t * 4.0)) + 0.02 * bend * sin(a * 9.0 - uT * 0.6);
    a += (0.2 + 0.6 * uFold) * (0.14 * sin(a * 4.0 + q - t * 2.0) + 0.05 * sin(a * 11.0 + t * 3.0));
    float k = 1.0 - (0.2 + 0.55 * h) * v;
    vec2 p = vec2(uAspect * 0.5, 0.6) + vec2(cos(a), sin(a) * 0.86) * r * k * min(1.0, 0.18 + uAspect * 0.95);
    return vec3(p, 1.0);
  }
  vec2 g = path(s, c);
  float foot = uHorizon + 0.36 / g.y + 0.022 * trail(0.1, 0.1 + s * 1.8 + c * 0.35).x * sin(s * 19.0 - uT * 0.6), top = foot + (0.24 + 0.62 * h) * uTall / g.y;
  return vec3(uAspect * 0.5 + g.x / g.y * 0.62 * max(uAspect, 1.0), mix(foot, top, v), g.y);
}
void main() {
  float c = float(gl_InstanceID), s = float(gl_VertexID / 2) / ${COLS}.0, v = float(gl_VertexID % 2);
  float pitch = uScene == 3 ? 1.0 - abs(s * 2.0 - 1.0) : s;
  float late = 0.04 + c * 0.55;
  vec2 m = trail(pitch, late);
  float h = 0.35 + 0.65 * m.x + 0.25 * m.y;
  vec3 p = place(s, v, c, h);
  float e = 0.0006;
  vec2 d0 = place(s, 0.0, c, h).xy, d1 = place(s + e, 0.0, c, h).xy;
  float open = length(uScene == 3 ? d1 - d0 : vec2(d1.x - d0.x, 0.0)) / e / (uScene == 3 ? 2.6 : 1.5 * max(uAspect, 1.0) / 1.6);
  float crowd = 1.0 / sqrt(open * open + 0.14);
  vS = vec4(s, v, min(crowd, 3.4), late);
  vM = vec3(pitch, c, p.z);
  gl_Position = vec4(p.x / uAspect * 2.0 - 1.0, p.y * 2.0 - 1.0, 0.0, 1.0);
}`;

const CURTAIN_F = PRELUDE.replace('in vec2 vUv;', 'in vec4 vS;\nin vec3 vM;') + `
uniform vec3 uLow, uHigh;
uniform float uT, uRays;
uniform int uScene;
${TRAIL_GLSL}
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash12(vec2(i, 3.7)), hash12(vec2(i + 1.0, 3.7)), f); }
void main() {
  float s = vS.x, v = clamp(vS.y, 0.0, 1.0), c = vM.y, t = uT;
  // light climbs the rays: higher up shows an earlier moment
  vec2 m = trail(vM.x, vS.w + v * 0.4);
  // silk: long soft pleats, then rays, then the finest threads
  float k = uScene == 3 ? 6.0 : 1.0, q = c * 37.0;
  float pleat = n1(s * 26.0 + q - t * 0.1), ray = n1(s * 110.0 + q + t * 0.22 + pleat * 2.0), fine = n1(s * 330.0 - q - t * 0.35);
  float silk = 0.45 + 0.75 * pleat * (0.4 + 0.6 * ray) + 0.4 * (ray - 0.5) + 0.22 * (fine - 0.5);
  silk = mix(0.8, max(silk, 0.0), uRays);
  float edge = 1.0 - exp(-v * (14.0 + 26.0 * ray));
  float body = exp(-v * (3.4 - 1.5 * m.x)) * pow(max(1.0 - v, 0.0), 1.4);
  float light = 0.13 + 0.85 * m.x + 0.75 * m.y;
  float ends = uScene == 3 ? 1.0 : smoothstep(0.0, 0.1, s) * smoothstep(1.0, 0.9, s);
  vec3 col = mix(uLow, uHigh, smoothstep(0.1, 0.62, v + 0.12 * (pleat - 0.5)));
  // the lower hem glows where a note was just struck
  col = mix(col, mix(uLow, vec3(1.0), 0.45), 0.7 * m.y * exp(-v * 9.0));
  fragColor = vec4(col * edge * body * light * silk * vS.z * ends / (1.0 + c * 0.42), 1.0);
}`;

// The land, painted once: r = land, g = light catching on snow, b = how far away.
const LAND = PRELUDE + `
uniform float uAspect, uHorizon, uSeed;
uniform int uScene;
uniform vec2 uRes;
float ridge(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5 + uZero_; i++) { s += a * (1.0 - abs(vnoise(p) * 2.0 - 1.0)); p = p * 2.07 + 11.3; a *= 0.48; } return s; }
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  float px = 1.2 / uRes.y, across = abs(vUv.x - 0.5) * 2.0;
  vec3 o = vec3(0.0);
  for (int l = 0; l < 3 + uZero_; l++) {
    float fl = float(l), near = fl / 2.0, crest = -1.0;
    vec2 q = vec2(p.x * (2.3 - 0.7 * fl) + uSeed + fl * 17.0, 1.0);
    if (uScene == 2) {
      float open = smoothstep(0.1 + 0.18 * (1.0 - near), 1.05, across + 0.1 * (vUv.x - 0.5) * (fl - 1.0));
      crest = (0.03 + open * (0.22 + 0.12 * near)) * (0.35 + 1.0 * ridge(q)) - 0.02;
    } else if (uScene == 0) crest = l == 2 ? -1.0 : (0.028 + 0.02 * fl) * (0.3 + 1.2 * ridge(q * 0.8)) * (0.6 + 0.6 * across) - 0.012 * fl;
    else if (uScene == 4) crest = l == 2 ? -1.0 : (0.085 - 0.03 * fl) * (0.2 + 1.3 * ridge(q * 0.9)) - 0.01 * fl;
    if (crest < 0.0) continue;
    float y = uHorizon + crest, in_ = smoothstep(y + px, y - px, p.y);
    if (in_ <= 0.0) continue;
    // faces of the rock: gullies running down from the crest, lit from one side
    float down = (y - p.y);
    vec2 g = vec2(q.x * 3.0 + down * 5.0, down * 9.0 + fl * 5.0);
    float e = 0.06, face = ridge(g + vec2(e, 0.0)) - ridge(g - vec2(e, 0.0));
    float snow = smoothstep(0.02, 0.16, face + 0.05) * smoothstep(0.0, 0.05, p.y - uHorizon + 0.03 * vnoise(q * 9.0));
    o = mix(o, vec3(1.0, snow * (uScene == 0 ? 0.35 : 1.0), 1.0 - near), in_);
  }
  fragColor = vec4(o, 1.0);
}`;

const SKY = PRELUDE + `
uniform sampler2D uCurtain, uLand;
uniform vec3 uZenith, uSkyLow, uGround;
uniform float uAspect, uT, uHorizon, uStars;
uniform int uScene;
uniform vec4 uMeteor;    // head x y, direction
uniform float uMeteorLife;
uniform vec2 uRes;
float star(vec2 p, float cells, float rate, float size) {
  vec2 g = p * cells, i = floor(g), f = fract(g) - 0.5;
  vec2 h = hash22(i + cells);
  float on = step(1.0 - rate, hash12(i * 1.31 + 7.0));
  float d = length(f - (h - 0.5) * 0.7) / cells * uRes.y, mag = 0.25 + 0.75 * h.y * h.y;
  float tw = 0.82 + 0.18 * sin(uT * (0.7 + h.x * 1.6) + h.y * 40.0);
  return on * mag * tw * exp(-d * d / (size * size));
}
void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  float up = clamp((vUv.y - uHorizon) / (1.0 - uHorizon), 0.0, 1.0);
  vec3 c = mix(uSkyLow, uZenith, pow(up, 0.6));
  vec3 veil = textureLod(uCurtain, vUv, 5.0).rgb * 0.6 + textureLod(uCurtain, vUv, 3.0).rgb * 0.4;
  vec3 glow = textureLod(uCurtain, vec2(vUv.x, 0.6), 6.0).rgb;
  float k = uRes.y / 1000.0;
  float st = star(p, 46.0, 0.35, 0.8 * k) * 0.5 + star(p + 3.1, 21.0, 0.3, 1.05 * k) * 0.9 + star(p + 9.7, 8.0, 0.22, 1.5 * k) * 1.3;
  c += vec3(0.9, 0.95, 1.0) * st * uStars * smoothstep(0.02, 0.35, up) / (1.0 + 5.0 * dot(veil, vec3(0.4)));
  if (uMeteorLife > 0.0) {
    vec2 d = p - uMeteor.xy; float along = -dot(d, uMeteor.zw), off = abs(d.x * uMeteor.w - d.y * uMeteor.z);
    c += vec3(0.9, 0.95, 1.0) * uMeteorLife * smoothstep(0.0, 0.004, along) * exp(-along * 16.0) * exp(-off * off / (1.4e-6 * k * k));
  }
  c += textureLod(uCurtain, vUv, 0.0).rgb + veil * 0.22;
  // haze low over the horizon takes the color of the light
  c += (uSkyLow * 0.7 + glow * 0.5) * exp(-max(vUv.y - uHorizon, 0.0) * 17.0) * (uScene == 3 ? 0.0 : 1.0);
  vec3 land = texture(uLand, vUv).rgb;
  vec3 rock = mix(uGround, uSkyLow * 0.8 + glow * 0.18, land.b * 0.75) + land.g * (uSkyLow * 0.55 + glow * 0.55) * (1.0 - 0.45 * land.b);
  c = mix(c, rock, land.r);
  fragColor = vec4(c, 1.0);
}`;

const FRONT = PRELUDE + `
uniform sampler2D uSky, uTrees, uCurtain;
uniform vec3 uZenith, uSkyLow, uGround, uLamp;
uniform float uAspect, uT, uHorizon;
uniform int uScene;
uniform vec2 uRes;
void main() {
  vec2 uv = vUv;
  vec3 c;
  vec3 glow = textureLod(uCurtain, vec2(uv.x, 0.6), 6.0).rgb;
  if (uv.y >= uHorizon || uScene == 3) c = texture(uSky, uv).rgb;
  else if (uScene == 4) {
    // snow: soft drifts that take the light of the sky
    float d = (uHorizon - uv.y) / uHorizon, z = 1.0 / (d + 0.06);
    float drift = vnoise(vec2(uv.x * uAspect * z * 0.5, z * 1.6)) * 0.6 + vnoise(vec2(uv.x * uAspect * z * 1.3 + 4.0, z * 3.6)) * 0.4;
    vec3 over = textureLod(uCurtain, vec2(uv.x, uHorizon + 0.32), 5.0).rgb;
    c = (uSkyLow * 1.15 + mix(glow, over, 0.6) * 0.55) * (0.5 + 0.75 * smoothstep(0.25, 0.8, drift)) * (1.0 - 0.45 * d);
  } else {
    // still water: the sky again, stretched downward by small waves
    float d = (uHorizon - uv.y) / uHorizon, far = 1.0 / (d * 0.95 + 0.05);
    float sea = uScene == 1 ? 1.0 : 0.38;
    float w1 = vnoise(vec2(uv.x * uAspect * far * 1.6 + uT * 0.05, far * 9.0 - uT * 0.35)) - 0.5, w2 = vnoise(vec2(uv.x * uAspect * far * 4.6 - uT * 0.09, far * 26.0 + uT * 0.6)) - 0.5;
    float lap = (w1 + 0.6 * w2) * sea;
    c = vec3(0.0);
    float jit = ign(gl_FragCoord.xy);
    for (int i = 0; i < 7 + uZero_; i++) {
      float o = (float(i) + jit) / 7.0 - 0.5;
      vec2 r = vec2(uv.x + lap * 0.012 * d + o * 0.004 * d, uHorizon + (uHorizon - uv.y) * 1.12 + lap * 0.16 * d + o * 0.13 * d * (0.5 + sea));
      c += textureLod(uSky, vec2(r.x, max(r.y, uHorizon + 0.002)), 0.0).rgb;
    }
    c *= (0.72 - 0.3 * d) / 7.0;
    c += (uSkyLow * 0.4 + glow * 0.25) * smoothstep(0.1, 0.5, w1 + 0.4 * w2 + 0.1) * (0.15 + 0.5 * sea) * (1.0 - d);
    c = mix(c, uZenith * 0.7, 0.25 * d);
    c += (uSkyLow * 0.6 + glow * 0.3) * exp(-d * 30.0);
  }
  vec4 tr = texture(uTrees, uv);
  c = mix(c, mix(uGround * 0.6, uSkyLow * 0.5 + glow * 0.07, tr.g), tr.r);
  c = mix(c, uLamp, tr.b);
  c = c / (1.0 + max(c - 0.7, 0.0) * 0.9);
  fragColor = vec4(c, 1.0);
}`;

const palettes: Palette[] = [
  // background (zenith), low curtain, high fringe, horizon sky, land
  { id: 'boreal', name: 'Boreal', colors: ['#03050a', '#4dffa6', '#b46bff', '#0b1420', '#020304'], dark: true },
  { id: 'rose', name: 'Rose', colors: ['#06040a', '#ff7aa8', '#ffd27a', '#1a0f1c', '#030203'], dark: true },
  { id: 'ice', name: 'Ice', colors: ['#03060b', '#7fe7ff', '#e6f3ff', '#0b1726', '#020305'], dark: true },
  { id: 'ember', name: 'Ember', colors: ['#070404', '#ffb057', '#ff4d6d', '#1b0d0a', '#030202'], dark: true },
  { id: 'violet', name: 'Violet', colors: ['#05040c', '#8f8bff', '#ff8fd0', '#120f26', '#030208'], dark: true },
  { id: 'teal', name: 'Teal', colors: ['#02070a', '#37e6c8', '#4f8dff', '#081a22', '#010405'], dark: true },
];

/** Spruces, banks and a cabin, drawn once per size. Red = shape, green = lighter (further back), blue = lamplight. */
function drawFront(w: number, h: number, scene: number, horizon: number): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d')!, r = new Rng(11 + scene * 7);
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const Y = (y: number) => h * (1 - y), A = w / h;
  const slim = Math.min(1, 0.3 + 0.62 * A);
  const spruce = (x: number, y0: number, tall: number, shade: number) => {
    tall *= slim;
    const col = `rgb(255,${shade},0)`, H = tall * h, bx = x * h, by = Y(y0), lean = r.range(-0.012, 0.012) * H;
    g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round';
    g.beginPath(); g.moveTo(bx - H * 0.013, by + H * 0.04); g.lineTo(bx + lean, by - H); g.lineTo(bx + H * 0.013, by + H * 0.04); g.fill();
    // boughs: longer and drooping more toward the ground, never quite even
    const n = Math.max(12, Math.round(16 + H / 9));
    for (let i = 0; i < n; i++) {
      const u = (i + r.range(0, 0.6)) / n, y = by - H * (0.985 - u * 0.9), half = H * (0.012 + 0.19 * Math.pow(u, 0.86)) * r.range(0.72, 1.12);
      for (const s of [-1, 1]) {
        const L = half * r.range(0.8, 1.1), droop = L * (0.18 + 0.42 * u), x0 = bx + lean * (1 - u), th = H * (0.011 + 0.017 * u);
        g.beginPath(); g.moveTo(x0, y - th * 1.4);
        g.quadraticCurveTo(x0 + s * L * 0.55, y + droop * 0.2 - th, x0 + s * L, y + droop);
        g.quadraticCurveTo(x0 + s * L * 0.55, y + droop * 0.75 + th * 1.5, x0, y + th * 2.6);
        g.fill();
      }
    }
  };
  const bank = (pts: [number, number][], shade: number) => { g.fillStyle = `rgb(255,${shade},0)`; g.beginPath(); g.moveTo(pts[0][0] * h, h + 2); for (let i = 0; i < pts.length; i++) { const [x, y] = pts[i], n = pts[Math.min(i + 1, pts.length - 1)]; g.quadraticCurveTo(x * h, Y(y), (x + n[0]) / 2 * h, Y((y + n[1]) / 2)); } g.lineTo(pts[pts.length - 1][0] * h, h + 2); g.fill(); };
  if (scene === 0) {
    // the far shore: a hem of tiny trees
    for (let x = -0.02; x < A + 0.02; x += r.range(0.006, 0.016)) spruce(x, horizon - 0.001, r.range(0.012, 0.03) * (0.6 + 0.8 * Math.abs(x / A - 0.45)), 200);
    g.fillStyle = 'rgb(255,200,0)'; g.fillRect(0, Y(horizon) - 1, w, Math.max(1.5, h * 0.0022));
    const e = Math.min(0.5, A * 0.24);
    bank([[-0.1, 0.085], [e * 0.5, 0.075], [e * 0.9, 0.03], [e * 1.3, -0.02]], 60);
    bank([[A - e * 1.5, -0.02], [A - e, 0.03], [A - e * 0.5, 0.09], [A + 0.1, 0.11]], 60);
    for (let i = 0; i < 12; i++) { const x = r.range(-0.02, e * 0.9); spruce(x, 0.07 - 0.06 * x / e, r.range(0.1, 0.24) * (1.15 - x / e), 60); }
    for (let i = 0; i < 13; i++) { const x = r.range(-0.02, e); spruce(A - x, 0.085 - 0.07 * x / e, r.range(0.12, 0.3) * (1.15 - x / e), 60); }
    spruce(0.05, 0.02, 0.38, 0); spruce(A - 0.07, 0.0, 0.52, 0); spruce(A - 0.19, -0.02, 0.36, 0); spruce(0.17, -0.03, 0.27, 0);
  } else if (scene === 3) {
    // looking up from a clearing: treetops along the lower rim
    for (let i = 0; i < 46; i++) { const x = r.range(-0.03, A + 0.03), k = Math.abs(x / A - 0.5) * 2; spruce(x, -0.06, r.range(0.12, 0.2) + 0.2 * k * k, r.int(0, 1) ? 40 : 0); }
  } else if (scene === 4) {
    for (let x = -0.02; x < A + 0.02; x += r.range(0.012, 0.03)) spruce(x, horizon - 0.004, r.range(0.025, 0.06), 150);
    // a cabin with one lit window, smoke-still
    const x = A * 0.64, y = 0.2, s = 0.055;
    const poly = (p: [number, number][], col: string) => { g.fillStyle = col; g.beginPath(); p.forEach(([a, b], i) => (i ? g.lineTo : g.moveTo).call(g, (x + a * s) * h, Y(y + b * s))); g.fill(); };
    poly([[-1, 0], [-1, 0.95], [1, 0.95], [1, 0]], 'rgb(255,30,0)'); poly([[-1.28, 0.85], [0, 1.95], [1.28, 0.85]], 'rgb(255,170,0)'); poly([[0.5, 1.2], [0.5, 2.05], [0.74, 2.05], [0.74, 1.2]], 'rgb(255,30,0)');
    poly([[-0.55, 0.3], [-0.55, 0.72], [-0.08, 0.72], [-0.08, 0.3]], 'rgb(255,0,255)'); poly([[-0.335, 0.3], [-0.335, 0.72], [-0.295, 0.72], [-0.295, 0.3]], 'rgb(255,30,0)');
    spruce(x + 0.1, y - 0.004, 0.2, 40); spruce(x + 0.15, y - 0.012, 0.14, 40); spruce(x - 0.105, y - 0.006, 0.13, 40);
    spruce(A * 0.1, -0.03, 0.46, 0); spruce(A * 0.1 + 0.12, -0.05, 0.32, 0); spruce(A * 0.1 - 0.11, -0.04, 0.38, 0); spruce(A - 0.05, -0.05, 0.42, 0);
  }
  return c;
}

class Aurora implements ArtworkInstance {
  private pCurtain: Program; private pLand: Program; private pSky: Program; private pFront: Program;
  private hear = new Hear(0.75, 0.9);
  private echo: Echo;
  private vao: WebGLVertexArrayObject;
  private cur: Target | null = null; private land: Target | null = null; private sky: Target | null = null;
  private trees: WebGLTexture;
  private w = 0; private h = 0; private painted = -1;
  private pal = palettes[0];
  private t = 40;
  private meteor: { x: number; y: number; dx: number; dy: number; age: number } | null = null;
  private snapPrev = 0; private cool = 4;
  constructor(private ctx: ArtContext) {
    const gl = ctx.gl;
    this.pCurtain = ctx.program('aurora.curtain', CURTAIN_F, CURTAIN_V);
    this.pLand = ctx.program('aurora.land', LAND);
    this.pSky = ctx.program('aurora.sky', SKY);
    this.pFront = ctx.program('aurora.front', FRONT);
    this.echo = new Echo(gl, 400, 3, 0.09);
    this.vao = gl.createVertexArray()!;
    this.trees = gl.createTexture()!;
  }
  resize(w: number, h: number) {
    if (w === this.w && h === this.h) return;
    const gl = this.ctx.gl, fl = this.ctx.caps.floatRT;
    this.w = w; this.h = h; this.painted = -1;
    this.cur?.dispose(); this.land?.dispose(); this.sky?.dispose();
    const k = this.ctx.tier >= 2 ? 0.75 : 0.5;
    this.cur = new Target(gl, Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k)), fl);
    gl.bindTexture(gl.TEXTURE_2D, this.cur.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.land = new Target(gl, w, h, false); this.sky = new Target(gl, w, h, fl);
  }
  setPalette(p: Palette) { this.pal = p; }
  private paint(scene: number, hz: number) {
    const gl = this.ctx.gl;
    this.pLand.use().f('uAspect', this.w / this.h).f('uHorizon', hz).f('uSeed', 3.7 + scene * 5).i('uScene', scene).f('uRes', this.w, this.h);
    blit(gl, this.land);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.trees);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, drawFront(this.w, this.h, scene, hz));
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.painted = scene;
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, h = this.hear, a = f.audio, A = f.aspect;
    h.update(f); this.echo.push(h, f);
    this.t += f.dt * (0.55 + 1.1 * h.energy) * f.motion;
    const scene = Math.max(0, Math.min(4, Math.round(f.params.scene ?? 0))), hz = scene === 3 ? 0 : scene === 1 ? 0.24 : 0.29;
    if (this.painted !== scene) this.paint(scene, hz);
    const c = this.pal.colors.map(lin), n = Math.max(1, Math.min(4, Math.round(f.params.curtains ?? 2)));
    // 1. the curtains
    this.cur!.clear();
    blendAdd(gl);
    const lum = (0.85 + 0.5 * f.shared.lively) * (0.45 + 1.1 * (f.params.glow ?? 0.5)) * 0.62;
    this.echo.bind(this.pCurtain.use()).f('uAspect', A).f('uT', this.t).f('uHorizon', hz).f('uCount', n).f('uFold', f.params.folds ?? 0.5)
      .f('uTall', 0.6 + 0.8 * (f.params.height ?? 0.5)).f('uRays', 0.25 + 0.75 * (f.params.rays ?? 0.7)).i('uScene', scene)
      .f('uLow', c[1][0] * lum, c[1][1] * lum, c[1][2] * lum).f('uHigh', c[2][0] * lum, c[2][1] * lum, c[2][2] * lum);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (COLS + 1) * 2, n);
    gl.bindVertexArray(null);
    blendOff(gl);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.cur!.tex); gl.generateMipmap(gl.TEXTURE_2D);
    // now and then a snare lets a star fall
    this.cool -= f.realDt;
    if (a.snap > 0.45 && a.snap > this.snapPrev + 0.15 && this.cool <= 0 && !this.meteor) {
      const left = Math.random() < 0.5, an = -0.35 - 0.3 * Math.random();
      this.meteor = { x: A * (left ? 0.1 + 0.35 * Math.random() : 0.55 + 0.35 * Math.random()), y: 0.86 + 0.1 * Math.random(), dx: Math.cos(an) * (left ? 1 : -1), dy: Math.sin(an), age: 0 };
      this.cool = 9 + 10 * Math.random();
    }
    this.snapPrev = a.snap;
    const m = this.meteor;
    if (m) { m.age += f.realDt / 1.1; m.x += m.dx * f.realDt * 0.5; m.y += m.dy * f.realDt * 0.5; if (m.age >= 1) this.meteor = null; }
    // 2. sky and mountains  3. water or snow, and what stands in front
    this.pSky.use().tex('uCurtain', this.cur!.tex).tex('uLand', this.land!.tex).v3('uZenith', c[0]).v3('uSkyLow', c[3]).v3('uGround', c[4])
      .f('uAspect', A).f('uT', this.t).f('uHorizon', hz).f('uStars', 0.7).i('uScene', scene).f('uRes', this.w, this.h)
      .f('uMeteor', m?.x ?? 0, m?.y ?? 0, m?.dx ?? 1, m?.dy ?? 0).f('uMeteorLife', m ? Math.sin(Math.PI * Math.min(1, m.age)) : 0);
    blit(gl, this.sky);
    this.pFront.use().tex('uSky', this.sky!.tex).tex('uTrees', this.trees).tex('uCurtain', this.cur!.tex).v3('uZenith', c[0]).v3('uSkyLow', c[3]).v3('uGround', c[4])
      .f('uLamp', 0.95, 0.52, 0.2).f('uAspect', A).f('uT', this.t).f('uHorizon', hz).i('uScene', scene).f('uRes', this.w, this.h);
    blit(gl, out);
  }
  dispose() { this.cur?.dispose(); this.land?.dispose(); this.sky?.dispose(); this.echo.dispose(); this.ctx.gl.deleteTexture(this.trees); this.ctx.gl.deleteVertexArray(this.vao); }
}

export const aurora: ArtworkDef = {
  id: 'aurora',
  name: 'Aurora',
  collection: 'Landscape',
  blurb: 'Folded curtains of light in the night sky. The music runs along them from low notes to high ones, and every note lights its own rays from the hem upward.',
  palettes,
  roles: ['Zenith', 'Curtain', 'Fringe', 'Horizon', 'Land'],
  tint: 1,
  controls: [
    { id: 'scene', label: 'Place', hint: 'Where you stand', min: 0, max: 4, step: 1, default: 0, hidden: true, format: (v) => ['Lake', 'Open sea', 'Fjord', 'Overhead', 'Cabin'][Math.round(v)] ?? '', group: 'camera' },
    { id: 'curtains', label: 'Curtains', hint: 'How many hang in the sky. Those behind show earlier notes', min: 1, max: 4, step: 1, default: 2, format: (v) => String(Math.round(v)) },
    { id: 'folds', label: 'Folds', hint: 'How deeply the curtains wind back and forth', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'height', label: 'Height', hint: 'How far the rays reach up', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'rays', label: 'Rays', hint: 'From smooth silk to clearly drawn rays', min: 0, max: 1, step: 0.01, default: 0.7 },
    { id: 'glow', label: 'Light', hint: 'How bright the curtains shine', min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  finish: { grain: 0.05, bloom: 0.1, vignette: 0.2, lift: [0.002, 0.003, 0.005], gain: [1, 1, 1], gamma: 1, saturation: 1 },
  ambientFps: 30,
  create: (ctx) => new Aurora(ctx),
  variants: [
    { name: 'Boreal lake', params: { scene: 0, curtains: 2, folds: 0.5 }, palette: 'boreal' },
    { name: 'Fjord peaks', params: { scene: 2, curtains: 3, folds: 0.65, height: 0.45 }, palette: 'ice' },
    { name: 'Open sea', params: { scene: 1, curtains: 2, folds: 0.3, height: 0.75, rays: 0.5 }, palette: 'rose' },
    { name: 'Arctic crown', params: { scene: 3, curtains: 3, folds: 0.6 }, palette: 'boreal' },
    { name: 'Cabin', params: { scene: 4, curtains: 1, folds: 0.9, height: 0.65, rays: 0.85 }, palette: 'teal' },
    { name: 'Ember ridge', params: { scene: 2, curtains: 4, folds: 0.25, height: 0.3, rays: 1 }, palette: 'ember' },
  ],
};
