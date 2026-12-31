// Warp — a calm flight through light. Thousands of stars with real depth and
// clouds of dust you pass through. Pitch lies around the direction of flight:
// the lowest notes at the bottom, the highest at the top. A sounding pitch lights
// the stars and the dust in its direction, a struck note is one long streak of
// light that passes you, and the bass bends space in a slow swell that rolls by.

import { PRELUDE, Target, blit, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { env, SPEC_N } from '../audio/features';

const FAR = 26;

// ---------------------------------------------------------------- shared GLSL
const VIEW = `
uniform mat3 uView;              // columns: right, up, forward
uniform float uFoc, uAspect, uPx, uTime, uZ, uSpeed;
uniform float uBend, uSwirl;
uniform vec2 uCurve;
uniform vec3 uLow, uMid, uHigh, uDust;
vec3 hue(float pitch) { return pitch < 0.5 ? mix(uLow, uMid, smoothstep(0.0, 0.5, pitch)) : mix(uMid, uHigh, smoothstep(0.5, 1.0, pitch)); }
float pitchAt(float a) { return 1.0 - abs(mod(a + 3.14159265, 6.2831853) - 3.14159265) / 3.14159265; }   // a: angle from straight up
`;
const SPACE = VIEW + TRAIL_GLSL + `
// where a thing at angle a, distance r from the line of flight and z ahead really is: the road curves, and the bass swells through it
vec3 place(float a, float r, float z) {
  a += uSwirl * z;
  float ago = max(${(FAR * 0.55).toFixed(1)} - z, 0.0) * 0.14;
  float low = (textureLod(uTrail, vec2(0.05, (uTrailHead.x - 1.0 - ago * 60.0) / uTrailHead.y), 0.0).r + textureLod(uTrail, vec2(0.13, (uTrailHead.x - 1.0 - ago * 60.0) / uTrailHead.y), 0.0).r) * 0.5;
  r *= 1.0 + uBend * low * smoothstep(0.0, 3.0, z);
  float zz = max(z, 0.0);
  return vec3(sin(a) * r, cos(a) * r, z) + vec3(uCurve * zz * zz * 0.01, 0.0);
}
vec4 toScreen(vec3 p) {
  vec3 q = p * uView;
  return vec4(q.x * uFoc / uAspect * 2.0, q.y * uFoc * 2.0, 0.0, q.z);
}
`;
const VHEAD = `#version 300 es
precision highp float;
precision highp int;
uniform highp int uZero_;
float h1(float n) { n = fract(n * 0.1031); n *= n + 33.33; n *= n + n; return fract(n); }
` + SPACE;

// ---------------------------------------------------------------- a block of noise, made once on the GPU
const NOISE_F = PRELUDE + `
uniform float uLayer;
float h31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float tiled(vec3 p, float n) {
  vec3 i = floor(p), f = p - i; f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float s = 0.0;
  for (int k = 0; k < 8 + uZero_; k++) {
    vec3 o = vec3(float(k & 1), float((k >> 1) & 1), float(k >> 2));
    vec3 w = mix(1.0 - f, f, o);
    s += w.x * w.y * w.z * h31(mod(i + o, n) + n * 1.7);
  }
  return s;
}
void main() {
  vec3 p = vec3(gl_FragCoord.xy, uLayer + 0.5) / 64.0;
  vec4 v = vec4(0.0);
  float amp = 0.5;
  for (int k = 0; k < 4 + uZero_; k++) {
    float n = 4.0 * exp2(float(k));
    v.x += amp * tiled(p * n, n);
    v.y += amp * tiled(p * n + 0.5, n * 1.0);
    amp *= 0.5;
  }
  fragColor = vec4(v.x, v.y, 0.0, 1.0);
}`;

// ---------------------------------------------------------------- the dust: a short march through clouds, at low resolution
const DUST_F = PRELUDE + SPACE + `
uniform highp sampler3D uNoise;
uniform vec3 uBg;
uniform float uCloud, uOpen, uSteps, uGlow;
void main() {
  vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  vec3 rd = normalize(uView * vec3(uv, uFoc));
  float t = 0.5 + 0.55 * ign(gl_FragCoord.xy), T = 1.0;
  vec3 sum = vec3(0.0);
  float dt = 0.5;
  for (int i = 0; i < int(uSteps) + uZero_; i++) {
    vec3 p = rd * t;
    float zz = max(p.z, 0.0);
    p.xy -= uCurve * zz * zz * 0.01;
    float r = length(p.xy), a = atan(p.x, p.y);
    vec3 q = vec3(p.xy + vec2(0.06, 0.035) * uZ, p.z + uZ);   // drifting sideways a little, so no side stays full of clouds
    vec2 n = textureLod(uNoise, q * 0.045, 0.0).xy;
    vec3 w = q * 0.13 + (n.yxy - 0.47) * 0.55;
    vec2 m = textureLod(uNoise, w, 0.0).xy;
    float fine = textureLod(uNoise, q * vec3(0.43, 0.43, 0.30) + n.xyx * 0.4, 0.0).x;
    float shape = n.x * 0.60 + m.x * 0.40 + (fine - 0.47) * 0.13;
    float th = 0.645 - 0.125 * uCloud;
    float d = smoothstep(th, th + 0.17, shape) * smoothstep(2.0, 10.0, t) * smoothstep(uOpen * 0.35, uOpen * 1.9, r) * smoothstep(${FAR}.0, 14.0, t);
    if (d > 0.002) {
      // lit from the far end of the road: the side of a cloud that faces it glows, the other stays dark
      float back = textureLod(uNoise, w + vec3(-p.xy * 0.035 / max(r, 0.3), 0.05), 0.0).x;
      float lit = clamp(0.22 + (m.x - back) * 9.0 + (fine - 0.47) * 0.7, 0.02, 2.2);
      float pitch = pitchAt(a - uSwirl * p.z);
      vec2 now = trail(pitch, max(${(FAR * 0.5).toFixed(1)} - p.z, 0.0) * 0.12);
      vec3 own = mix(uDust, uLow, smoothstep(0.42, 0.62, m.y) * 0.75);
      own = mix(own * (0.35 + 0.65 * own), mix(own, uMid, 0.5), smoothstep(0.6, 2.0, lit));
      vec3 e = own * lit * 0.22 + mix(own, hue(pitch), 0.6) * (0.05 + lit) * uGlow * (0.95 * now.r * now.r + 0.75 * now.g);
      float al = 1.0 - exp(-d * dt * 1.7);
      sum += T * al * e;
      T *= 1.0 - al * 0.92;
    }
    t += dt; dt *= 1.055;
    if (T < 0.03) break;
  }
  // the light at the end of the road
  float ahead = max(rd.z, 0.0);
  vec3 sky = uBg * (uSteps < 0.5 && uOpen < 2.0 ? 0.45 : 1.0) + (uSteps < 0.5 && uOpen < 2.0 ? 0.0 : 1.0) * (uDust * 0.05 * smoothstep(0.55, 1.0, ahead) + mix(uLow, uMid, 0.55) * uGlow * (0.035 * pow(ahead + 1e-4, 20.0) + 0.10 * pow(ahead + 1e-4, 380.0)) * (0.5 + uSpeed));   // the plain starfield is black sky and nothing else
  fragColor = vec4(sky * T + sum, T);
}`;
const SOFTEN_F = PRELUDE + `
uniform sampler2D uSrc;
uniform vec2 uTexel;
void main() {
  // a small tent blur takes out the dithering of the march
  vec4 c = texture(uSrc, vUv) * 4.0;
  for (int i = 0; i < 8 + uZero_; i++) {
    float a = float(i) * 0.78539816;
    c += texture(uSrc, vUv + vec2(cos(a), sin(a)) * uTexel * 1.35);
  }
  fragColor = c / 12.0;
}`;

// ---------------------------------------------------------------- stars
const STAR_V = VHEAD + `
uniform float uFade, uStreak, uBase, uRoom, uGlow, uCount;
uniform sampler2D uDustTex;
out vec3 vL; out vec3 vC;
void main() {
  float id = float(gl_InstanceID);
  int k = gl_VertexID;
  vec2 c = vec2((k & 1) == 1 ? 1.0 : -1.0, k > 1 ? 1.0 : -1.0);
  float a = (h1(id + 0.7) * 2.0 - 1.0) * 3.14159265, m = h1(id * 1.31 + 90.1);
  float r = uRoom * (0.13 + 1.25 * sqrt(h1(id * 1.7 + 13.0)));
  float span = ${FAR}.0 + 1.5, z = mod(h1(id * 2.3 + 41.0) * span - uZ, span) - 1.5;
  float len = uStreak * (0.6 + 0.8 * h1(id + 7.0));
  vec3 p0 = place(a, r, z), p1 = place(a, r, z + len);
  vec4 A = toScreen(p0), B = toScreen(p1);
  // the front end stays in front of the lens
  if (A.w < 0.12 && B.w > 0.13) A = mix(A, B, (0.12 - A.w) / (B.w - A.w));
  vec2 asp = vec2(uAspect, 1.0) * 0.5;
  vec2 s0 = A.xy / max(A.w, 0.01) * asp, s1 = B.xy / max(B.w, 0.01) * asp;
  vec2 d = s0 - s1; float L = length(d);
  vec2 dir = L > 1e-6 ? d / L : vec2(1.0, 0.0);
  float big = pow(m, 7.0);
  // sharp in the middle distance, larger and softer when it passes close
  float near = clamp(1.6 / max(A.w, 0.12), 0.0, 9.0);
  float w = uPx * (0.95 + 1.25 * big + 0.55 * near * (0.4 + big)), half_ = L * 0.5;
  vec2 pos = (s0 + s1) * 0.5 + dir * c.x * (half_ + w * 2.2) + vec2(-dir.y, dir.x) * c.y * w * 2.2;
  vL = vec3(c.x * (half_ + w * 2.2) / w, c.y * 2.2, half_ / w);
  float pitch = pitchAt(a);
  vec2 now = trail(pitch, 0.0), pass = trail(pitch, max(${(FAR * 0.55).toFixed(1)} - z, 0.0) * 0.12);
  float loud = 0.5 * now.r * now.r + 0.9 * pass.r * pass.r + 1.2 * pass.g;
  // with speed the light ahead turns toward the high color, and warms as it falls behind
  float fore = clamp(z / ${FAR}.0, 0.0, 1.0);
  vec3 col = mix(vec3(1.0, 0.97, 0.94), hue(pitch), 0.45 + 0.4 * min(loud, 1.0));
  col = mix(col, mix(uLow, uHigh, smoothstep(0.05, 0.6, fore)), 0.35 * uSpeed);
  float fade = smoothstep(${FAR}.0, uFade, z) * smoothstep(0.12, 0.7, A.w);
  float I = (uBase * (0.10 + 0.55 * m * m + 1.1 * big) + uGlow * loud * (0.25 + 0.75 * m)) * fade;
  I /= 1.0 + pow(half_ / w, 0.8) * 0.11;
  I /= 1.0 + near * 0.35;
  // the middle of the road stays calm: a soft light there, not a swarm
  I *= mix(uFade < 4.5 && uStreak < 1.0 ? 0.03 : 0.10, 1.0, smoothstep(0.02, 0.30, length(s1 - toScreen(place(0.0, 0.0, 20.0)).xy / max(toScreen(place(0.0, 0.0, 20.0)).w, 0.1) * asp)));
  float through = mix(1.0, textureLod(uDustTex, s1 / asp * 0.5 + 0.5, 0.0).a, smoothstep(2.0, 12.0, z));
  vC = col * I * through;
  gl_Position = B.w > 0.13 && I > 0.0006 && id < uCount ? vec4(pos / asp, 0.0, 1.0) : vec4(3.0, 3.0, 0.0, 1.0);
}`;
const STAR_F = PRELUDE.replace('in vec2 vUv;', 'in vec3 vL; in vec3 vC;') + `
void main() {
  float x = max(abs(vL.x) - vL.z, 0.0), d2 = x * x + vL.y * vL.y;
  // the head of the streak is a little brighter than its end
  float along = vL.z > 0.5 ? smoothstep(-vL.z - 1.0, vL.z, vL.x) : 1.0;
  fragColor = vec4(vC * exp(-d2 * 1.15) * smoothstep(4.8, 3.2, d2) * along, 1.0);
}`;

// ---------------------------------------------------------------- struck notes: long streaks of light that pass you
const NOTES = 36, NSEG = 64;
const NOTE_V = VHEAD + `
uniform vec4 uN[${NOTES}];   // angle, radius, z of the head, strength
uniform vec4 uM[${NOTES}];   // pitch, length, halo size, 0
uniform float uHalo;
out vec3 vL; out vec3 vC;
void main() {
  vec4 n = uN[gl_InstanceID], m = uM[gl_InstanceID];
  float s = float(gl_VertexID >> 1) / ${NSEG}.0, side = (gl_VertexID & 1) == 1 ? 1.0 : -1.0;
  // the strip starts at the lens when the head has already gone by
  float z0 = max(n.z, 0.16), z1 = n.z + m.y;
  float z = z0 + (z1 - z0) * s * s;
  vec4 a = toScreen(place(n.x, n.y, z)), b = toScreen(place(n.x, n.y, z + 0.02 + 0.02 * z));
  vec2 asp = vec2(uAspect, 1.0) * 0.5;
  vec2 pa = a.xy / max(a.w, 0.05) * asp, pb = b.xy / max(b.w, 0.05) * asp, d = pa - pb;
  float dl = length(d); d = dl > 1e-7 ? d / dl : vec2(1.0, 0.0);
  float w = max(m.z * uFoc / max(a.w, 0.3) * 0.010, uPx * 0.8) * (uHalo > 0.5 ? 13.0 : 2.4);
  float u = clamp((z - n.z) / max(m.y, 0.01), 0.0, 1.0);
  // shaped like a comet: a round head, then thinner and thinner. Where it begins at the lens it narrows too, so no end is ever cut flat
  float head = 1.0 - clamp(u / 0.09, 0.0, 1.0), cut = n.z < 0.16 ? smoothstep(0.0, 0.12, s) : 1.0;
  w *= sqrt(max(1.0 - head * head, 0.0)) * (1.0 - 0.75 * u) * cut;
  float light = pow(1.0 - u, 2.6) * smoothstep(0.0, 0.03, u) * cut;
  light *= n.w * step(a.w, 90.0) * smoothstep(0.1, 0.5, a.w) * step(0.01, z1 - z0);
  // close to the lens it goes soft instead of growing huge
  light /= 1.0 + 0.5 / max(a.w, 0.2);
  vL = vec3(side, u, 0.0);
  vC = mix(hue(m.x), vec3(1.0, 0.97, 0.92), uHalo > 0.5 ? 0.0 : 0.38) * light * (uHalo > 0.5 ? 0.24 : 0.95);
  gl_Position = z1 > 0.2 && n.w > 0.001 ? vec4((pa + vec2(-d.y, d.x) * side * w) / asp, 0.0, 1.0) : vec4(3.0, 3.0, 0.0, 1.0);
}`;
const NOTE_F = PRELUDE.replace('in vec2 vUv;', 'in vec3 vL; in vec3 vC;') + `
void main() { float x = vL.x * vL.x; fragColor = vec4(vC * exp(-x * 3.2) * (1.0 - x * x), 1.0); }`;

// ---------------------------------------------------------------- the gate: two endless sheets of light above and below
const GATE_F = PRELUDE + SPACE + `
uniform float uGlow;
void main() {
  vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  vec3 rd = uView * normalize(vec3(uv, uFoc));
  float up = sign(rd.y + 1e-6), dy = max(abs(rd.y), 1e-4);
  float H = 0.85;
  float t = H / dy, x = rd.x * t, z = rd.z * t;
  if (rd.z < 0.02) { fragColor = vec4(0.0); return; }
  x -= uCurve.x * z * z * 0.004;
  // across: pitch, low in the middle and high at the sides; along: the last seconds, streaming toward you from the horizon
  float across = abs(x) / 5.0, pitch = clamp(across, 0.0, 1.0);
  float ago = 3.6 * exp(-z * 0.13);
  vec2 m = trail(pitch, ago) * 0.5 + (trail(pitch + 0.012, ago + 0.05) + trail(pitch - 0.012, ago + 0.1)) * 0.25;
  // the sheet is woven of long threads of light that hold their color
  float pxw = z * uPx / uFoc * 1.2;
  float n1 = vnoise(vec2(x * 3.0 + 40.0 * up, (z + uZ) * 0.05)), n2 = vnoise(vec2(x * 13.0 + 9.0 * up, (z + uZ) * 0.09)), n3 = vnoise(vec2(x * 46.0, (z + uZ) * 0.16 + 3.0));
  n2 = mix(n2, 0.5, smoothstep(0.02, 0.08, pxw)); n3 = mix(n3, 0.5, smoothstep(0.004, 0.022, pxw));
  float thread = n1 * (0.35 + 0.8 * n2) * (0.45 + 1.1 * n3);
  float I = thread * (0.10 + uGlow * (0.4 * m.r + 1.9 * m.r * m.r + 1.7 * m.g));
  I *= smoothstep(1.25, 0.55, across) * smoothstep(0.9, 2.2, z) * exp(-z * 0.035) * mix(1.0, 0.65, smoothstep(6.0, 20.0, z));
  vec3 c = mix(hue(pitch), uDust * 1.6, 0.35 * (1.0 - n1));
  c = mix(c, vec3(1.0, 0.96, 0.9), 0.35 * smoothstep(0.35, 1.0, I));
  // the horizon, where the light is born
  float hor = exp(-abs(rd.y) * 26.0) * exp(-rd.x * rd.x * 5.0);
  float hx = clamp(abs(rd.x) * 1.7, 0.0, 1.0);
  float hr = (trail(hx, 0.0).r + trail(abs(hx - 0.06), 0.0).r + trail(hx + 0.06, 0.0).r + trail(abs(hx - 0.12), 0.0).r + trail(hx + 0.12, 0.0).r) * 0.2;
  I = I / (1.0 + 0.45 * I);
  vec3 col = c * I * 1.2 + mix(uMid, vec3(1.0, 0.95, 0.88), 0.4) * hor * (0.10 + 0.5 * hr * uGlow);
  fragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- the wormhole: everything behind it bends around its mouth
const HOLE_F = PRELUDE + VIEW + TRAIL_GLSL + `
uniform sampler2D uSrc;
uniform vec4 uHole;   // center on screen, radius, 0
uniform float uGlow;
vec3 far(vec2 p) {
  // mirror at the edges: the bent view never runs out of picture
  vec2 q = p / vec2(uAspect, 1.0) + 0.5; q = abs(q); q = 1.0 - abs(1.0 - q);
  return textureLod(uSrc, q, 0.0).rgb;
}
void main() {
  vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5), d = uv - uHole.xy;
  float r = length(d), R = uHole.z, x = r / R;
  vec2 dir = d / max(r, 1e-5);
  float a = atan(dir.x, dir.y), px = uPx / R;
  float inside = smoothstep(1.0 + px, 1.0 - px, x);
  vec3 col;
  // outside: the sky is pushed away from the rim and wraps around it
  float ro = r - R * R * 0.92 / max(r, R * 0.6) * exp(-max(x - 1.0, 0.0) * 0.42);
  col = far(uHole.xy + dir * ro);
  // inside: the sky of the other side, the whole of it squeezed into a ball
  float k = min(x, 0.999);
  float ang = 0.55 * k / sqrt(1.0 - k * k * 0.985);
  float tw = 0.5 * k * k + uTime * 0.03;
  vec2 di = vec2(dir.x * cos(tw) - dir.y * sin(tw), dir.x * sin(tw) + dir.y * cos(tw));
  vec3 o = far(di * ang * 0.62 + vec2(0.21 * sin(uTime * 0.05), 0.13));
  o = o.bgr * 1.7 + uHigh * 0.012;
  o *= mix(1.0, 0.55, smoothstep(0.6, 1.0, k));
  col = mix(col, o, inside);
  // the rim: starlight from every direction, brightest where a pitch sounds, and thin echoes of it leaving outward
  float pitch = pitchAt(a);
  vec2 m = trail(pitch, 0.0);
  float e = abs(x - 1.0), th = 0.006 + 0.030 * m.r;
  vec3 c = hue(pitch);
  float ring = exp(-e * e / (th * th)) * (0.12 + 1.5 * uGlow * (m.r + 0.6 * m.g));
  float out1 = max(x - 1.0, 0.0);
  vec2 w = trail(pitch, out1 * 1.5);
  float halo = (0.05 + uGlow * (0.6 * w.r * w.r + 0.45 * w.g)) * exp(-out1 * 2.1) * smoothstep(0.985, 1.02, x);
  float glowIn = exp(-max(1.0 - x, 0.0) * 9.0) * (0.10 + 0.5 * uGlow * m.r) * inside;
  col += mix(c, vec3(1.0, 0.96, 0.9), 0.5) * ring + c * (halo + glowIn);
  fragColor = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- scenes
const palettes: Palette[] = [
  // space, low, middle, high, dust
  { id: 'star', name: 'Starlight', colors: ['#05060b', '#ffbe85', '#f4ece0', '#8fb4ff', '#3f4f86'], dark: true },
  { id: 'deep', name: 'Deep space', colors: ['#04050d', '#ff8a4c', '#ffd9b0', '#7fb8ff', '#5a4a9c'], dark: true },
  { id: 'nebula', name: 'Rose nebula', colors: ['#08040d', '#ff4f78', '#ffb48a', '#8fd0ff', '#8a3a8c'], dark: true },
  { id: 'ion', name: 'Ion', colors: ['#020810', '#3f7dff', '#7fe6ee', '#e4f4ff', '#1f5a86'], dark: true },
  { id: 'gold', name: 'Gold dust', colors: ['#080504', '#ff7a2e', '#ffc873', '#fff0d2', '#7a4426'], dark: true },
  { id: 'jade', name: 'Jade', colors: ['#030a0a', '#ffb066', '#a8f0c4', '#4fd8c8', '#17605e'], dark: true },
];

interface Scene { stars: number; speed: number; streak: number; cloud: number; open: number; steps: number; base: number; glow: number; note: [number, number]; noteSpeed: number; swirl: number; curve: number; room: number; dust: number }
const SCENES: Scene[] = [
  /* nebula  */ { stars: 4600, speed: 1.0, streak: 0.10, cloud: 0.66, open: 1.25, steps: 34, base: 0.8, glow: 1, note: [6, 1.0], noteSpeed: 9, swirl: 0, curve: 1, room: 2.6, dust: 1 },
  /* drift   */ { stars: 5200, speed: 0.55, streak: 0.012, cloud: 0.42, open: 1.9, steps: 26, base: 1.7, glow: 1.1, note: [3.2, 0.7], noteSpeed: 6, swirl: 0, curve: 0.6, room: 3.2, dust: 0.7 },
  /* hyper   */ { stars: 5600, speed: 3.2, streak: 4.2, cloud: 0.16, open: 2.2, steps: 22, base: 0.9, glow: 1.5, note: [13, 0.9], noteSpeed: 17, swirl: 0, curve: 0.5, room: 2.2, dust: 0.7 },
  /* hole    */ { stars: 4200, speed: 0.7, streak: 0.06, cloud: 0.7, open: 0.7, steps: 30, base: 1.2, glow: 1, note: [4, 0.8], noteSpeed: 7, swirl: 0, curve: 0, room: 3, dust: 1.1 },
  /* gate    */ { stars: 1600, speed: 1.8, streak: 0.5, cloud: 0, open: 3, steps: 0, base: 0.8, glow: 0.8, note: [0, 0], noteSpeed: 10, swirl: 0, curve: 0.7, room: 2.4, dust: 0 },
  /* vortex  */ { stars: 5600, speed: 1.6, streak: 2.0, cloud: 0.25, open: 1.9, steps: 28, base: 0.8, glow: 1.4, note: [9, 1.0], noteSpeed: 11, swirl: 0.15, curve: 0.4, room: 2.2, dust: 0.9 },
  /* field   */ { stars: 4600, speed: 1.15, streak: 0.22, cloud: 0, open: 1.4, steps: 0, base: 2.7, glow: 0.8, note: [5, 0.5], noteSpeed: 9, swirl: 0, curve: 0.25, room: 3.4, dust: 0 },
];

class Warp implements ArtworkInstance {
  private pNoise: Program; private pDust: Program; private pSoft: Program; private pStar: Program; private pNote: Program; private pGate: Program; private pHole: Program;
  private hear = new Hear(0.32, 0.55);
  private trail: Trail;
  private soft = { spec: new Float32Array(SPEC_N), hit: new Float32Array(SPEC_N) };
  private pre = new Float32Array(SPEC_N * 2);
  private noise: WebGLTexture | null = null;
  private lowA: Target | null = null; private lowB: Target | null = null; private scene: Target | null = null;
  private vao: WebGLVertexArrayObject;
  private pal = palettes[0];
  private z = 0; private last = 0; private quick = 0; private t = 0; private flip = 1;
  private n = new Float32Array(NOTES * 4); private m = new Float32Array(NOTES * 4);
  private wait = new Float32Array(SPEC_N); private was = new Float32Array(SPEC_N); private next = 0;
  private view = new Float32Array(9);
  constructor(private ctx: ArtContext) {
    this.pNoise = ctx.program('warp.noise', NOISE_F);
    this.pDust = ctx.program('warp.dust', DUST_F);
    this.pSoft = ctx.program('warp.soften', SOFTEN_F);
    this.pStar = ctx.program('warp.star', STAR_F, STAR_V);
    this.pNote = ctx.program('warp.note', NOTE_F, NOTE_V);
    this.pGate = ctx.program('warp.gate', GATE_F);
    this.pHole = ctx.program('warp.hole', HOLE_F);
    this.trail = new Trail(ctx.gl, 400);
    this.vao = ctx.gl.createVertexArray()!;
  }
  private size = 0;
  resize(w: number, h: number) {
    const gl = this.ctx.gl, s = Math.min(1, (this.ctx.preview ? 200 : this.ctx.tier > 2 ? 460 : this.ctx.tier > 1 ? 380 : 280) / Math.min(w, h)), a = Math.max(8, Math.round(w * s)), b = Math.max(8, Math.round(h * s));
    if (this.lowA?.w !== a || this.lowA?.h !== b) {
      this.lowA?.dispose(); this.lowB?.dispose();
      this.lowA = new Target(gl, a, b, this.ctx.caps.floatRT); this.lowB = new Target(gl, a, b, this.ctx.caps.floatRT);
    }
    if (this.scene && (this.scene.w !== w || this.scene.h !== h)) { this.scene.dispose(); this.scene = null; }
    this.size = Math.min(w, h);
  }
  setPalette(p: Palette) { this.pal = p; }
  /** Fills the block of noise the clouds are cut from. Runs once, 64 tiny draws. */
  private bake() {
    const gl = this.ctx.gl, N = 64, fl = this.ctx.caps.floatRT;
    this.noise = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_3D, this.noise);
    gl.texImage3D(gl.TEXTURE_3D, 0, fl ? gl.RGBA16F : gl.RGBA8, N, N, N, 0, gl.RGBA, fl ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, N, N); this.pNoise.use();
    for (let i = 0; i < N; i++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.noise, 0, i); this.pNoise.f('uLayer', i); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.bindTexture(gl.TEXTURE_3D, null);
  }
  private notes(f: Frame, S: Scene, amount: number) {
    const h = this.hear, dt = f.realDt, n = this.n, m = this.m;
    const go = S.noteSpeed * (0.7 + 0.6 * this.quick) * f.dt * f.motion;
    for (let i = 0; i < NOTES; i++) if (n[i * 4 + 3] > 0) { n[i * 4 + 2] -= go; if (n[i * 4 + 2] + m[i * 4 + 1] < 0) n[i * 4 + 3] = 0; }
    if (!S.note[0] || amount < 0.01) return;
    for (let k = 1; k < SPEC_N - 1; k++) {
      this.wait[k] = Math.max(0, this.wait[k] - dt);
      const v = h.hit[k], up = v > 0.5 && v > this.was[k] + 0.08 && v >= h.hit[k - 1] && v >= h.hit[k + 1];
      this.was[k] = v < this.was[k] ? v : Math.max(this.was[k], v - 0.04);
      if (!up || this.wait[k] > 0) continue;
      // one streak per note: its neighbors keep still for a moment
      for (let j = Math.max(0, k - 3); j <= Math.min(SPEC_N - 1, k + 3); j++) this.wait[j] = 0.28;
      const i = this.next * 4; this.next = (this.next + 1) % NOTES; this.flip = -this.flip;
      const p = k / (SPEC_N - 1);
      n[i] = this.flip * (1 - p) * Math.PI; n[i + 1] = 0.55 + 0.75 * ((k * 0.618 + this.next * 0.37) % 1); n[i + 2] = 9;
      n[i + 3] = (0.35 + 0.65 * v) * amount; m[i] = p; m[i + 1] = S.note[0] * (0.7 + 0.6 * v); m[i + 2] = S.note[1] * (1.25 - 0.6 * p); m[i + 3] = 0;
    }
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, h = this.hear, id = Math.min(SCENES.length - 1, Math.max(0, Math.round(P.scene ?? 6))), S = SCENES[id];
    if (!this.noise) this.bake();
    h.update(f);
    const step = Math.min(0.2, h.travel - this.last) * f.motion; this.last = h.travel;
    const sp = P.speed ?? 0.5, dt = Math.max(1e-4, f.realDt);
    this.z = (this.z + step * S.speed * (0.35 + 2.3 * sp) * 1.7) % 27500;
    this.t += f.dt * f.motion;
    this.quick = env(this.quick, Math.min(1, (step / Math.max(1e-4, f.dt)) / 1.2) * (1 - (f.rest ?? 0)), dt, 0.8, 1.4);
    // the same music with rounded edges, so light rolls through the clouds instead of blinking
    for (let k = 0; k < SPEC_N; k++) {
      let s = 0, t = 0, w = 0;
      for (let j = -3; j <= 3; j++) { const i = Math.max(0, Math.min(SPEC_N - 1, k + j)), g = Math.exp(-j * j / 3); s += h.spec[i] * g; t += h.hit[i] * g; w += g; }
      const a = this.pre;
      a[k] = env(a[k], s / w, dt, 0.035, 0.2); a[k + SPEC_N] = env(a[k + SPEC_N], t / w, dt, 0.03, 0.2);
      this.soft.spec[k] = env(this.soft.spec[k], Math.min(1, a[k] * 1.3), dt, 0.03, 0.15); this.soft.hit[k] = env(this.soft.hit[k], Math.min(1, a[k + SPEC_N] * 1.4), dt, 0.03, 0.15);
    }
    this.trail.push(this.soft as unknown as Hear, f.dt);
    this.notes(f, S, (P.notes ?? 0.6) * 1.6);

    // the camera looks along the road, swaying slowly
    const T = this.t, yaw = 1.15 * Math.tanh(f.orbit.yaw / 1.15) + 0.07 * Math.sin(T * 0.11), pit = 0.8 * Math.tanh(f.orbit.pitch / 0.8) + 0.045 * Math.sin(T * 0.083 + 1), roll = 0.14 * Math.sin(T * 0.057) + (id === 4 ? 0.22 * Math.sin(T * 0.045 + 0.6) : 0);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pit), sp2 = Math.sin(pit), cr = Math.cos(roll), sr = Math.sin(roll);
    const R = [cy, 0, -sy], U = [sy * sp2, cp, cy * sp2], F = [sy * cp, -sp2, cy * cp];
    for (let i = 0; i < 3; i++) { this.view[i] = R[i] * cr + U[i] * sr; this.view[3 + i] = U[i] * cr - R[i] * sr; this.view[6 + i] = F[i]; }
    const foc = (0.42 + 0.75 * (P.zoom ?? 0.4)) * (f.orbit.zoom ?? 1) * Math.min(1, 0.62 + 0.3 * f.aspect);
    const c = this.pal.colors.map(lin), px = 1 / out.h;
    const curve = S.curve * (0.4 + 0.6 * (P.bend ?? 0.5));
    const bind = (p: Program, pix = px) => {
      p.use().f('uFoc', foc).f('uAspect', f.aspect).f('uPx', pix).f('uTime', T).f('uZ', this.z).f('uSpeed', this.quick)
        .f('uBend', 0.55 * (P.bend ?? 0.5)).f('uSwirl', S.swirl * (0.8 + 0.4 * Math.sin(T * 0.07))).f('uCurve', 1.6 * curve * Math.sin(T * 0.09), 1.1 * curve * Math.sin(T * 0.071 + 2))
        .v3('uLow', c[1]).v3('uMid', c[2]).v3('uHigh', c[3]).v3('uDust', c[4]).f('uGlow', S.glow).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
      gl.uniformMatrix3fv(p.loc('uView'), false, this.view);
      return p;
    };
    gl.disable(gl.BLEND); gl.bindVertexArray(this.vao);
    const to = id === 3 ? (this.scene ??= new Target(gl, out.w, out.h, this.ctx.caps.floatRT)) : out;
    const cloud = S.cloud * (0.35 + 1.3 * (P.clouds ?? 0.5)), lowA = this.lowA!, lowB = this.lowB!;
    const d = bind(this.pDust, 1 / lowA.h).v3('uBg', c[0]).f('uCloud', cloud).f('uOpen', S.open).f('uSteps', cloud > 0.01 ? S.steps : 0);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_3D, this.noise); d.i('uNoise', 7);
    blit(gl, lowA);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_3D, null);
    this.pSoft.use().tex('uSrc', lowA.tex).f('uTexel', 1 / lowA.w, 1 / lowA.h); blit(gl, lowB);
    this.pSoft.use().tex('uSrc', lowB.tex).f('uTexel', 0.7 / lowA.w, 0.7 / lowA.h); blit(gl, to);

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    if (id === 4) { bind(this.pGate); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    const count = Math.round(S.stars * (0.25 + 1.5 * (P.stars ?? 0.5)) * (this.ctx.preview ? 0.4 : 1));
    bind(this.pStar).f('uStreak', S.streak * (0.12 + 2.0 * (P.streak ?? 0.45)) * (0.25 + 1.1 * this.quick)).f('uBase', S.base * (this.size < 500 ? 0.8 : 1)).f('uFade', S.streak > 1 || id === 6 ? 4 : 15).f('uRoom', S.room).f('uCount', count).tex('uDustTex', lowB.tex);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    if (S.note[0]) {
      const q = bind(this.pNote); q.v4('uN', this.n).v4('uM', this.m);
      for (const halo of [1, 0]) { q.f('uHalo', halo); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (NSEG + 1) * 2, NOTES); }
    }
    gl.disable(gl.BLEND);
    if (id === 3) {
      // the mouth hangs straight ahead on the road
      const v = this.view, fx = v[2], fy = v[5], fz = Math.max(0.2, v[8]);
      bind(this.pHole).tex('uSrc', to.tex).f('uHole', fx / fz * foc, fy / fz * foc, 0.21 * foc / 0.72 * (1 + 0.03 * Math.sin(T * 0.2)), 0);
      blit(gl, out);
    }
    gl.bindVertexArray(null);
  }
  dispose() {
    const gl = this.ctx.gl;
    this.trail.dispose(); this.lowA?.dispose(); this.lowB?.dispose(); this.scene?.dispose();
    if (this.noise) gl.deleteTexture(this.noise);
    gl.deleteVertexArray(this.vao);
  }
}

const is = (...ids: number[]) => (p: Record<string, number>) => ids.includes(Math.round(p.scene ?? 6));
export const warp: ArtworkDef = {
  id: 'warp',
  name: 'Warp',
  collection: 'Cosmos',
  blurb: 'A flight through stars and clouds of dust. Low notes light the space below you, high notes the space above, and every struck note is a streak of light that passes by.',
  palettes,
  roles: ['Space', 'Low', 'Middle', 'High', 'Dust'],
  tint: 3,
  controls: [
    { id: 'scene', label: 'Flight', hint: 'Where you are flying', min: 0, max: 6, step: 1, default: 6, hidden: true, format: (v) => ['Nebula', 'Star drift', 'Hyperspace', 'Wormhole', 'Star gate', 'Vortex', 'Starfield'][Math.round(v)] ?? '' },
    { id: 'speed', label: 'Speed', hint: 'How fast you travel', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'streak', label: 'Streaks', hint: 'From points of light to long lines', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'stars', label: 'Stars', hint: 'How many stars there are', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'clouds', label: 'Dust', hint: 'How thick the clouds are', min: 0, max: 1, step: 0.01, default: 0.5, when: is(0, 1, 2, 3, 5, 6) },
    { id: 'notes', label: 'Notes', hint: 'How bright the streak of a struck note is', min: 0, max: 1, step: 0.01, default: 0.6, when: is(0, 1, 2, 3, 5, 6) },
    { id: 'bend', label: 'Bend', hint: 'How much the bass bends space and the road curves', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'zoom', label: 'Zoom', hint: 'A wide view, or closer to the light ahead', min: 0, max: 1, step: 0.01, default: 0.4, group: 'camera' },
  ],
  finish: { grain: 0.04, bloom: 0.12, vignette: 0.22, lift: [0.002, 0.002, 0.004], gain: [1, 1, 1], gamma: 1, saturation: 1.03 },
  ambientFps: 30,
  create: (ctx) => new Warp(ctx),
  draggable: true,
  variants: [
    { name: 'Starfield', params: { scene: 6 }, palette: 'star' },
    { name: 'Nebula', params: { scene: 0 }, palette: 'nebula' },
    { name: 'Star Drift', params: { scene: 1 }, palette: 'deep' },
    { name: 'Hyperspace', params: { scene: 2 }, palette: 'ion' },
    { name: 'Wormhole', params: { scene: 3 }, palette: 'deep' },
    { name: 'Star Gate', params: { scene: 4 }, palette: 'gold' },
    { name: 'Vortex', params: { scene: 5 }, palette: 'star' },
  ],
};
