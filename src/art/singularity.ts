// Singularity — an Interstellar-inspired gravitationally lensed black hole
// consuming a companion star. Light bends around the Schwarzschild photon
// sphere so the incandescent accretion disk arches both over and under the
// pitch-black event horizon, with relativistic Doppler beaming, turbulent
// spectrum-sculpted plasma rings, tidal star stream, and optional polar jets.
// The music is in the light that gets bent. The disk is made of fine lanes of gas, one pitch each, bass inside
// and treble outside: a lane is as bright as its pitch is loud, and a struck note is a hot clump that runs around
// its lane. Gravity shows every lane again as an arch over and under the hole. Behind the hole drift stars,
// one pitch each, and the lens stretches them into arcs around it. Nothing is drawn on top of the hole.

import { PRELUDE, blit, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env } from '../audio/features';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';

const FRAG = PRELUDE + TRAIL_GLSL + `
uniform float uAspect, uTime, uSpin, uTilt, uZoom, uRoll;
uniform float uKick, uEnergy, uLively, uJet, uFeast;
uniform float uSky;
uniform vec3 uSpace, uHot, uWarm, uOuter, uStarCol;

// The low end, rolling outward from the hole: about 1.2 seconds from the inner edge to the rim
float wave(float u) {
  float w = 0.0, ago = u * 1.2;
  for (int i = 0; i < 3 + uZero_; i++) { float t = ago + 0.035 * float(i); w += max(trail(0.05, t).y, max(trail(0.13, t).y, 0.8 * trail(0.22, t).y)); }
  return w / 3.0;
}

const float R_IN = 1.9, R_OUT = 6.4, LANES = 22.0;

// Light of the disk at a point. d: the way the ray looks, fine: how much of the lanes this view can resolve
vec3 sampleDisk(vec3 p, vec3 d, float r, float fine) {
  float ang = atan(p.z, p.x);

  // A bass note swells the disk: a smooth bulge that runs around the hole with the gas, and over it in the arch
  float lap = mod(ang - uSpin * 0.12, 6.2831853), late = lap * 0.30, low = 0.0;
  for (int i = 0; i < 4 + uZero_; i++) { float t = late + 0.07 * float(i); low += max(trail(0.06, t).x, max(trail(0.14, t).x, trail(0.22, t).x)); }
  float s2 = sin(lap * 0.5);
  r -= 0.24 * low * s2 * s2 * uLively * smoothstep(R_IN, R_OUT, r);

  float u = clamp((r - R_IN) / (R_OUT - 0.9 - R_IN), 0.0, 1.0);
  float radialEnv = smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.3, u);
  if (radialEnv <= 0.001) return vec3(0.0);

  // Inner gas orbits faster than outer gas. The shear would wind up for ever, so two copies take turns.
  float omega = 1.5 / pow(r * 0.55, 1.5), wind = uSpin / 9.0, gas = 0.0;
  for (int i = 0; i < 2 + uZero_; i++) {
    float k = fract(wind + 0.5 * float(i)), seed = 17.0 * floor(wind + 0.5 * float(i)) + 7.0 * float(i);
    float a = ang - uSpin * 0.55 - (omega - 0.55) * 9.0 * (k - 0.5);
    vec2 c = vec2(cos(a), sin(a));
    float n = 0.6 * vnoise(c * (1.6 + r * 0.5) + vec2(r * 2.4 + seed, uTime * 0.1)) + 0.4 * vnoise(c * 3.4 + vec2(seed, r * 5.0 - uTime * 0.15));
    gas += n * (1.0 - abs(2.0 * k - 1.0));
  }
  float cloud = smoothstep(0.2, 0.8, gas);

  // the lanes, and the pitch of this one
  float x = u * LANES + (gas - 0.5) * 2.2, id = floor(x), f = x - id, pitch = 0.02 + 0.9 * (id + 0.5) / LANES;
  float odd = fract(id * 0.61803), body = 0.5 - 0.5 * cos(f * 6.2831853);         // no two lanes alike, or they look like grooves
  float lane = mix(0.62, pow(body, 0.8 + 1.8 * odd) * (0.95 + 0.6 * odd), fine);
  float loud = trail(pitch, 0.02).x * uLively;
  // a struck note starts somewhere on its lane and runs around with the gas
  float from = mod(ang - 2.39996 * id, 6.2831853), ago = from * pow(r, 0.9) * 0.16;
  float hit = (0.5 * trail(pitch, ago).y + 0.5 * trail(pitch, ago + 0.06).y) * exp(-ago * 0.9) * smoothstep(0.0, 0.12, from) * uLively;

  float dens = radialEnv * ((0.05 + 0.17 * cloud) * (0.72 + 0.28 * lane * odd) + lane * (1.7 * loud * loud * (0.4 + 0.8 * cloud) + 4.2 * hit * hit) + 0.45 * wave(u) * uLively * (0.3 + cloud));

  // the side that comes toward us is brighter and whiter, the other one dimmer and redder
  float doppler = dot(vec2(p.z, -p.x), d.xz) / r, beam = pow(1.0 + 0.40 * doppler, 2.0);
  vec3 c = mix(mix(uHot, uWarm, smoothstep(0.0, 0.4, u)), uOuter, smoothstep(0.35, 0.95, u));
  c = mix(c * vec3(1.12, 0.74, 0.6), mix(c, vec3(1.0, 0.98, 0.94), 0.36), doppler * 0.5 + 0.5);
  c = mix(c, uHot, min(0.7, 1.1 * hit));
  return c * dens * beam * 1.5;
}

// The stars behind the hole, one pitch each. d: where a ray ends up, seen along the line through the hole
vec3 notes(vec2 d) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 26 + uZero_; i++) {
    float k = float(i), pitch = 0.04 + 0.86 * fract(k * 0.61803 + 0.1);
    float x = fract(k * 0.7549 + uSky), y = fract(k * 0.5698 + 0.37) - 0.5;
    vec2 at = vec2((x - 0.5) * 1.5, y * 0.9 + 0.05 * sin(uSky * 9.0 + k));
    vec2 m = trail(pitch, 0.02);
    float light = (0.08 + 1.5 * m.x * m.x * uLively + 2.4 * m.y * m.y * uLively) * smoothstep(0.0, 0.12, x) * smoothstep(1.0, 0.88, x);
    vec2 o = d - at; float q = dot(o, o);
    sum += mix(uStarCol, uWarm, 0.75 * fract(k * 0.381)) * light * (1.3 * exp(-q / 0.000022) + 0.10 * exp(-q / 0.0005));
  }
  return sum;
}

void main() {
  vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  float cr = cos(uRoll), sr = sin(uRoll);
  uv = mat2(cr, -sr, sr, cr) * uv;
  uv.x = -uv.x;                                // the gas comes toward us on the right

  // Camera orbiting smoothly around the singularity
  float dist = 10.8 / uZoom;
  float ct = cos(uTilt), st = sin(uTilt);
  vec3 ro = vec3(0.0, dist * st, dist * ct);
  vec3 fwd = normalize(-ro);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 up = cross(fwd, right);
  vec3 rd = normalize(fwd * 1.45 + right * uv.x + up * uv.y);

  // The companion star, being tidally stripped: it hangs at the left, a little
  // behind the hole, and what it loses falls the way the disk turns: across the front, then into it
  float starAng = -0.42 + 0.16 * sin(uTime * 0.035);
  vec3 starPos = vec3(cos(starAng) * 6.7, 0.55, sin(starAng) * 6.7);

  // Follow the light backward around the hole
  vec3 p = ro + rd * max(0.0, dist - 14.0);   // nothing bends noticeably farther out
  vec3 v = rd;
  vec3 hv = cross(p, v);
  float bend = 1.5 * dot(hv, hv);              // Schwarzschild: a = -3/2 h^2 p / r^5, with the horizon at r = 1
  float fine = 1.0, clear = 1.0;               // clear: how much gets through the gas in front
  vec3 acc = vec3(0.0);
  float minR = 1e6;
  bool captured = false;

  int steps = uFeast > 0.05 ? 110 : 76;
  for (int i = 0; i < steps; i++) {
    float r = length(p);
    minR = min(minR, r);
    if (r < 1.04) { captured = true; break; }
    if (r > 14.5 && dot(p, v) > 0.0) break;

    // Adaptive step size: fine near the photon sphere (r ~ 1.5), fast far away
    float h = clamp((r - 0.95) * 0.16, 0.045, 0.65);

    if (uFeast > 0.05 && r > 2.2 && r < 7.6 && abs(p.y) < 1.1) h = min(h, 0.22);   // the stream is slender: small steps past it

    // v: the exact equation's velocity, d: its direction, h: the length of this step
    float r2 = r * r, sp0 = length(v);
    v -= p * (bend / (r2 * r2 * r)) * (h / sp0);
    vec3 d = normalize(v);

    vec3 pNext = p + d * h;

    // the accretion disk: the crossing of its plane (y = 0), and a soft thickness around it
    float ay = abs(p.y), w = 0.0;
    bool crossed = false;
    vec3 at = p;
    float ra = r;
    if (ay < 0.36 && r > R_IN && r < R_OUT) w = exp(-ay * ay * 40.0) * h * 0.22;
    if (p.y * pNext.y <= 0.0) {
      vec3 hit = mix(p, pNext, ay / max(abs(p.y - pNext.y), 1e-5));
      float rh = length(hit.xz);
      if (rh > R_IN && rh < R_OUT) { at = hit; ra = rh; w += 0.8; crossed = true; }
    }
    if (w > 0.0005) {
      vec3 gas = sampleDisk(at, d, ra, crossed ? fine : 0.0) * w;
      acc += gas * clear;
      clear *= 1.0 - 0.9 * smoothstep(0.0, 0.5, max(gas.r, gas.b));
    }
    if (crossed) fine *= 0.6;                    // each further image is squeezed thinner

    // 3. The companion star, and the gas that falls from it into the disk
    if (uFeast > 0.05 && r > 1.6 && r < 8.2) {
      // the star itself: closest approach of this step's segment, so the core is crisp at any step size
      vec3 sp = starPos - p;
      float ts = clamp(dot(sp, d), 0.0, h);
      float ds = length(sp - d * ts);
      if (ds < 1.6) {
        acc += mix(uStarCol, vec3(1.0, 0.98, 0.94), 0.55) * smoothstep(0.30, 0.24, ds) * 1.1 * uFeast * step(0.001, ts) * step(ts, h - 0.001);
        acc += uStarCol * exp(-ds * 5.0) * h * 1.1 * uFeast;
      }
      // one unbroken stream: it leaves the star as a wide drop, narrows, and spreads out flat where it meets the disk
      float a = mod(atan(p.z, p.x) - starAng + 6.2831853 + 0.5, 6.2831853) - 0.5, k = clamp(a / 3.9, 0.0, 1.0);
      if (a > -0.25 && a < 3.9) {
        float R = mix(6.7, 3.0, pow(k, 0.8)), Y = 0.55 * (1.0 - smoothstep(0.0, 0.55, k));
        float wide = mix(0.30, 0.13, smoothstep(0.0, 0.16, k)) + 0.55 * k * k, tall = mix(0.30, 0.11, smoothstep(0.0, 0.16, k));
        float dr = (r - R) / wide, dy = (p.y - Y) / tall, q = dr * dr + dy * dy;
        if (q < 9.0) {
          // threads that run along it, and struck notes that fall down it
          float grain = 0.6 + 0.8 * vnoise(vec2(dr * 2.2 + 7.0, a * 1.6 - uTime * 0.7)) * (0.5 + 0.5 * vnoise(vec2(dr * 5.0, a * 3.0 - uTime * 1.1)) * 1.6);
          float note = 0.5 * trail(0.15, k * 1.7).y + 0.5 * trail(0.45, k * 1.7).y;
          float light = exp(-q) * smoothstep(-0.25, 0.02, a) * smoothstep(1.0, 0.55, k);
          acc += mix(uStarCol, uHot, smoothstep(0.0, 0.7, k)) * light * grain * (0.30 + 2.0 * note * uLively) * h * 1.9 * uFeast;
        }
      }
    }

    // 4. Jets from both poles. The ray's light through each strand is worked out exactly for this step, so a
    //    thin, bright core stays smooth however long the step is.
    if (uJet > 0.05) {
      vec3 m = p + d * h * 0.5;
      float y = abs(m.y), wj = 0.075 + 0.05 * y;
      if (y > 0.9 && length(m.xz) < wj * 4.0 + h) {
        float sp = max(length(d.xz), 0.05), turn = y * 1.7 - uTime * 1.6;
        float puls = trail(0.06, y * 0.085).y + 0.6 * trail(0.35, y * 0.085).y, fallOff = exp(-y * 0.13) * smoothstep(0.9, 2.1, y);
        for (int j = 0; j < 4 + uZero_; j++) {
          // 0: the hot core, 1: a wide veil around it, 2 and 3: two threads wound around each other
          float w = j == 0 ? wj * 0.34 : j == 1 ? wj * 1.7 : wj * 0.22, amp = j == 0 ? 1.5 : j == 1 ? 0.16 : 0.75;
          vec2 c = j < 2 ? vec2(0.0) : wj * 0.95 * vec2(cos(turn + float(j) * 3.14159265), sin(turn + float(j) * 3.14159265));
          vec2 o = p.xz - c; float t0 = -dot(o, d.xz) / (sp * sp), dm = length(o + d.xz * t0);
          float part = 0.5 * (tanh(clamp((h - t0) * sp / w * 1.2, -9.0, 9.0)) - tanh(clamp(-t0 * sp / w * 1.2, -9.0, 9.0)));
          vec3 cj = j == 0 ? mix(uHot, vec3(1.0), 0.4) : mix(uWarm, uOuter, j == 1 ? 0.45 : 0.1);
          acc += cj * exp(-dm * dm / (w * w)) * part * amp * fallOff * (0.38 + 2.0 * puls * uLively) * min(1.0 / sp, 1.6) * uJet;
        }
      }
    }

    p = pNext;
  }

  // Gravitationally lensed background starfield (distorted naturally by bent ray direction v!)
  vec3 col = uSpace;
  if (!captured) {
    v = normalize(v);
    if (dot(v, fwd) > 0.0) col += notes(vec2(dot(v, right), dot(v, up)));
    float cs = cos(uSky * 1.5), ss = sin(uSky * 1.5);
    v.xz = mat2(cs, -ss, ss, cs) * v.xz;       // the sky drifts past, so you can watch it bend
    vec2 skyUv = vec2(atan(v.z, v.x), asin(clamp(v.y, -0.999, 0.999)));
    // stars never fall between pixels, however hard the lens squeezes the sky
    vec2 fw = min(fwidth(skyUv), vec2(0.02));
    float foot = max(fw.x, fw.y) * 1.2;
    vec2 s1 = skyUv * 120.0;
    vec2 s2 = skyUv * 55.0 + 19.0;
    float st1 = step(0.9965, hash12(floor(s1))) * (1.0 - smoothstep(0.05, max(0.36, foot * 120.0), length(fract(s1) - 0.5))) * smoothstep(0.012, 0.005, foot);
    float st2 = step(0.9978, hash12(floor(s2))) * (1.0 - smoothstep(0.04, max(0.32, foot * 55.0), length(fract(s2) - 0.5))) * smoothstep(0.02, 0.009, foot);
    float band = exp(-pow(v.y * 2.8 + v.x * 0.7, 2.0));
    float neb = fbm(v.xy * vec2(2.6, 3.4) + v.z * vec2(1.9, -1.3) + 4.0, 3);   // from the direction itself: angles have a seam
    col += mix(uOuter, uWarm, 0.35) * band * smoothstep(0.35, 0.78, neb) * 0.085;
    col += vec3(0.96, 0.95, 1.0) * (st1 * 0.55 + st2 * 0.95);
  }

  // Razor-sharp glowing Einstein photon ring hugging the Schwarzschild shadow edge
  float photonRing = exp(-abs(minR - 1.5) * 16.0) * (captured ? 0.25 : 1.0);
  acc += mix(uHot, vec3(1.0, 0.97, 0.9), 0.55) * photonRing * clear * (0.35 + 0.35 * uEnergy + 0.25 * uKick);

  col = col * mix(0.15, 1.0, clear) + acc;
  // Filmic shoulder rolloff so the incandescent photon ring & Doppler limb glow photographically
  col = col / (1.0 + max(col - 0.72, 0.0) * 0.78);
  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}`;

const palettes: Palette[] = [
  // space, hot inner, warm mid, outer crimson/cool, companion star
  { id: 'gargantua', name: 'Gargantua', colors: ['#030307', '#fff0cf', '#f59a42', '#7a2b1d', '#cfe4ff'], dark: true },
  { id: 'quasar', name: 'Quasar', colors: ['#02040a', '#e8f7ff', '#6cb8ff', '#5e38c4', '#ffd8a8'], dark: true },
  { id: 'ember', name: 'Crimson', colors: ['#060204', '#ffe4c4', '#f05a3c', '#5e1428', '#ffcf88'], dark: true },
  { id: 'silver', name: 'Event', colors: ['#040406', '#ffffff', '#c8c4bc', '#4a5260', '#e6e8f0'], dark: true },
];

class Singularity implements ArtworkInstance {
  private p: Program;
  private hear = new Hear(0.3, 0.32);
  private trail: Trail;
  private spin = 0;
  private cam = 0;
  private sky = 0;
  private kickEnv = 0;
  private pal = palettes[0];
  constructor(private ctx: ArtContext) { this.p = ctx.program('singularity', FRAG); this.trail = new Trail(ctx.gl, 512); }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const a = f.audio;
    const lively = 0.45 + f.shared.lively * 1.15;
    this.hear.update(f);
    this.trail.push(this.hear, f.dt);
    this.kickEnv = env(this.kickEnv, a.kick * lively, f.realDt, 0.04, 0.32);

    const speed = 0.45 + (f.params.spin ?? 0.55) * 1.25;
    this.spin += f.dt * (0.55 + 0.95 * a.energySlow * lively) * speed * f.motion;
    this.cam += f.dt * (0.14 + 0.24 * (f.params.orbit ?? 0.45)) * f.motion;

    this.sky += f.dt * (0.0035 + 0.006 * a.energySlow) * f.motion;

    const baseTilt = 0.04 + 0.44 * (f.params.tilt ?? 0.24);
    const orbit = f.params.orbit ?? 0.45;
    // dragging: up and down changes the elevation, side to side rolls the view
    const tilt = Math.max(-0.5, Math.min(1.2, baseTilt + orbit * 0.18 * Math.sin(this.cam * 0.7) + f.orbit.pitch * 0.8));
    const roll = -0.14 + orbit * 0.22 * Math.sin(this.cam * 0.45 + 1.1) + 0.6 * Math.tanh(f.orbit.yaw / 0.6);
    // the slider spans the range that looks right: from the whole scene to just inside the companion's orbit
    const userZoom = 0.5 + 0.6 * (f.params.zoom ?? 0.35);
    const zoom = userZoom * (1.0 + orbit * 0.12 * Math.sin(this.cam * 0.52));

    const c = this.pal.colors.map(lin);
    this.p.use()
      .f('uAspect', f.aspect).f('uTime', f.time).f('uSpin', this.spin).f('uSky', this.sky)
      .f('uTilt', tilt).f('uZoom', zoom).f('uRoll', roll)
      .f('uKick', this.kickEnv).f('uEnergy', a.energySlow * lively).f('uLively', lively)
      .f('uJet', f.params.jet ?? 0).f('uFeast', f.params.feast ?? 0)
      .tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head)
      .v3('uSpace', c[0]).v3('uHot', c[1]).v3('uWarm', c[2]).v3('uOuter', c[3]).v3('uStarCol', c[4]);
    blit(this.ctx.gl, out);
  }
  dispose() { this.trail.dispose(); }
}

export const singularity: ArtworkDef = {
  id: 'singularity',
  name: 'Singularity',
  collection: 'Cosmos',
  blurb: 'A black hole bending the light of its own glowing disk and of the stars behind it. Every note runs around the disk, and gravity shows it again as an arch over and under the hole. If you like, it tears a star apart.',
  palettes,
  roles: ['Space', 'Inner core', 'Accretion', 'Outer veil', 'Companion star'],
  tint: 2,
  controls: [
    { id: 'feast', label: 'Star stream', hint: 'Luminous tidal stream pulled off the orbiting companion star', min: 0, max: 1, step: 0.01, default: 0 },
    { id: 'jet', label: 'Polar jets', hint: 'Relativistic plasma jets erupting from the poles', min: 0, max: 1, step: 0.01, default: 0 },
    { id: 'spin', label: 'Spin', hint: 'Rotation speed of the glowing accretion disk', min: 0, max: 1, step: 0.01, default: 0.55 },
    { id: 'zoom', label: 'Zoom', hint: 'Pull back to see the full companion star, or push into the photon ring', min: 0, max: 1, step: 0.01, default: 0.35, group: 'camera' },
    { id: 'tilt', label: 'Elevation', hint: 'Viewing angle above the accretion disk plane', min: 0, max: 1, step: 0.01, default: 0.24, group: 'camera' },
    { id: 'orbit', label: 'Drift', hint: 'Gentle orbital camera drift around the horizon', min: 0, max: 1, step: 0.01, default: 0.45, group: 'camera' },
  ],
  finish: { grain: 0.045, bloom: 0.14, vignette: 0.24, lift: [0.002, 0.002, 0.003], gain: [1, 1, 1], gamma: 1, saturation: 1.02 },
  ambientFps: 30,
  create: (ctx) => new Singularity(ctx),
  draggable: true,
  variants: [
    { name: 'Gargantua', params: { feast: 0, jet: 0, spin: 0.55, tilt: 0.22, orbit: 0.45 }, palette: 'gargantua' },
    { name: 'Tidal Feast', params: { feast: 1.0, jet: 0, spin: 0.72, tilt: 0.42, orbit: 0.65 }, palette: 'ember' },
    { name: 'Quasar Jet', params: { feast: 0, jet: 1.0, spin: 0.8, tilt: 0.16, orbit: 0.55 }, palette: 'quasar' },
    { name: 'Edge-On', params: { feast: 0, jet: 0, spin: 0.4, tilt: 0.04, orbit: 0.2 }, palette: 'silver' },
  ],
};
