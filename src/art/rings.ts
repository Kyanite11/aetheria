// Rings: a ringed gas giant whose rings are the spectrum, bass on the inner ringlets,
// treble on the outer. A struck note lights its own ringlet at the point nearest to
// you, and that arc of light then orbits the planet and fades. Bass notes also send
// a density wave outward. Two moons orbit in the same plane; the planet shades the
// rings and the rings shade the planet.

import { PRELUDE, blit, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';

const FRAG = PRELUDE + TRAIL_GLSL + `
uniform float uAspect, uTilt, uSpin, uZoom, uRoll, uAzim, uPx;
uniform vec2 uPan;
uniform vec4 uMoons;   // moon1 (angle, orbitR), moon2 (angle, orbitR)
uniform vec3 uSpace, uPlanet, uBand, uRingLo, uRingHi, uSun;

// rings in their own plane: r in planet radii, az the angle, from = angle travelled since the point nearest
// to the viewer, fine = how many planet radii one pixel covers; returns color (rgb) and opacity (a)
vec4 ringAt(float r, float az, float from, float foot) {
  float r0 = 1.32, r1 = 2.62;
  if (r < r0 || r > r1) return vec4(0.0);
  float u = (r - r0) / (r1 - r0), pitch = 0.02 + 0.96 * u;    // 0 inner (bass) .. 1 outer (treble)
  // ringlets, melting into their average where the plane is seen so flat that they'd fall between pixels
  float f1 = mix(vnoise(vec2(r * 92.0, 1.7)), 0.5, smoothstep(0.007, 0.022, foot));
  float f2 = mix(vnoise(vec2(r * 24.0, 4.1)), 0.5, smoothstep(0.02, 0.07, foot));
  float fine = 0.5 + 0.52 * f1 * f2 + 0.12 * f2;
  float shimmer = 0.9 + 0.1 * sin(az * 6.0 + r * 14.0 - uSpin * 4.0);
  float gap = smoothstep(0.0, 0.015 + foot, abs(u - 0.62)) * smoothstep(0.0, 0.008 + foot, abs(u - 0.31));
  float edge = smoothstep(0.0, 0.025 + foot, u) * smoothstep(1.0, 0.96 - foot, u);
  float v = 0.5 * trail(pitch, 0.02).x + 0.5 * trail(pitch, 0.14).x;
  // the struck note, orbiting: inner ringlets run faster
  float w = 1.75 / pow(max(r * 0.72, 0.5), 0.9), ago = from / w;
  float h = 0.4 * trail(pitch, ago).y + 0.35 * trail(pitch, ago + 0.05).y + 0.25 * trail(pitch, ago + 0.1).y;
  float arc = h * h * exp(-ago * 0.42) * smoothstep(0.0, 0.12, from);
  // a bass note rolls outward through all of them
  float t = (r - r0) / 0.95, wave = trail(0.09, t).y + trail(0.09, t + 0.06).y;
  wave = 0.25 * wave * wave * (1.0 - u) * (1.0 - u);
  float dens = fine * shimmer * gap * edge * (0.27 + 0.8 * v * v + 1.5 * arc + 0.5 * wave);
  vec3 col = mix(uRingLo, uRingHi, u) * (0.4 + 0.95 * v + 1.3 * arc) + uSun * (0.95 * arc + 0.35 * wave);
  return vec4(col * dens, clamp(dens * 1.4, 0.0, 0.95));
}

// a sunlit moon at m = (angle, orbit radius), size s; drawn in the pass (behind or in front) it belongs to
vec3 moon(vec3 col, vec2 q, vec2 m, float s, float sinT, float cosT, vec3 L, float front) {
  float y = sin(m.x) * m.y, z = y * cosT;
  if ((z >= 0.0 ? 1.0 : 0.0) != front) return col;
  vec2 d = (q - vec2(cos(m.x) * m.y, y * sinT)) / s;
  float md = length(d), aa = uPx / s;
  col += uSun * exp(-md * 2.6) * 0.055;
  if (md > 1.0 + aa) return col;
  vec3 n = vec3(d, sqrt(max(1.0 - md * md, 0.0)));
  float lam = max(dot(n, L), 0.0), mott = 0.88 + 0.24 * vnoise(d * 3.0 + m.y * 9.0);
  return mix(col, mix(uPlanet, uSun, 0.45) * mott * (0.05 + 1.2 * lam), 1.0 - smoothstep(1.0 - aa, 1.0 + aa, md));
}
// stars never get smaller than a pixel, so they don't flicker as the camera drifts
float stars(vec2 q, float thr, float size, float seed) {
  vec2 c = floor(q);
  float h = hash12(c + seed);
  if (h < thr) return 0.0;
  float d = length(fract(q) - 0.5 - (hash22(c + seed) - 0.5) * 0.4);
  return (1.0 - smoothstep(0.0, size, d)) * (0.4 + 0.6 * fract(h * 7919.0));
}

void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec2 c = vec2(uAspect * 0.5, 0.5) + uPan;
  float R = 0.20 * uZoom;
  vec2 q = (p - c) / R;                          // in planet radii
  float cr = cos(uRoll), sr = sin(uRoll);
  q = mat2(cr, -sr, sr, cr) * q;

  // Deep space backdrop with gentle parallax starfield & distant nebula wash
  vec3 col = uSpace;
  vec2 sp1 = (p - uPan * 0.45 + vec2(uAzim * 0.06, 0.0)) * 280.0;
  vec2 sp2 = (p - uPan * 0.2 + vec2(uAzim * 0.025, 0.0)) * 130.0;
  float px = uPx * 0.2 * uZoom;     // frame heights per pixel
  col += vec3(0.95, 0.94, 1.0) * (stars(sp1 * 0.7, 0.998, max(0.2, px * 196.0 * 1.4), 0.0) * 0.5 + stars(sp2 * 0.7, 0.9975, max(0.14, px * 91.0 * 1.6), 31.0) * 0.95);
  col += mix(uBand, uRingHi, 0.4) * 0.045 * exp(-length(q) * 0.48);

  // Orbiting sun light shifts subtly with camera azimuth so 3D rotation is unmistakably felt
  vec3 L = normalize(vec3(-0.76 * cos(uAzim * 0.35) - 0.25 * sin(uAzim * 0.35), 0.42, 0.55));
  vec2 sunDir = normalize(L.xy);

  // Ring plane coordinates: smooth continuous plane crossing with glowing edge-on knife-edge
  float sinT = sin(uTilt);
  float cosT = cos(uTilt);
  float st = (sinT >= 0.0 ? 1.0 : -1.0) * max(abs(sinT), 0.024);
  vec2 rp = vec2(q.x, q.y / st);
  float r = length(rp);
  float az = atan(rp.y, rp.x) + uAzim;
  float from = mod(atan(rp.y, rp.x) * sign(st) + 1.5707963 + 6.2831853, 6.2831853);   // 0 at the point nearest to the viewer
  float foot = uPx / abs(st) * abs(rp.y) / max(r, 1e-3) + uPx * 0.4;
  vec4 ring = ringAt(r, az, from, foot);
  float edgeFade = smoothstep(0.014, 0.055, abs(sinT));
  ring.a *= edgeFade;

  // Planet's shadow cast across the rings
  float along = dot(rp, -sunDir);
  float perp = abs(rp.x * sunDir.y - rp.y * sunDir.x);
  float inShadow = step(0.0, along) * (1.0 - smoothstep(0.96, 1.04, perp));
  ring.rgb *= 1.0 - 0.86 * inShadow;
  bool front = (q.y * sinT) < 0.0;

  // 1. Back half of the ring, then back-hemisphere moons (behind the planet)
  if (!front) col = mix(col, ring.rgb / max(ring.a, 1e-3), ring.a);
  col = moon(col, q, uMoons.xy, 0.075, sinT, cosT, L, 0.0);
  col = moon(col, q, uMoons.zw, 0.052, sinT, cosT, L, 0.0);

  // 2. The planet sphere: cloud bands, ring shadow on clouds, and sunlit atmospheric rim
  float pd = length(q);
  float halo = exp(-max(pd - 0.98, 0.0) * 14.0) * max(dot(normalize(q + 1e-5), L.xy), 0.0);
  col += mix(uRingHi, uSun, 0.4) * halo * 0.22;

  if (pd < 1.0) {
    float z = sqrt(max(1.0 - pd * pd, 0.0));
    vec3 n = vec3(q, z);
    float lam = max(dot(n, L), 0.0);
    float lon = atan(q.x, z) + uSpin + uAzim * 0.85;
    float lat = q.y + 0.045 * sin(lon * 3.0) + 0.02 * cos(lon * 7.0 - uSpin * 1.5);
    float turb = vnoise(vec2(lon * 2.6, lat * 9.0)) * 1.6 + vnoise(vec2(lon * 6.0 - uSpin, lat * 18.0)) * 0.5;
    float bands = 0.5 + 0.5 * sin(lat * 17.0 + turb);
    vec3 surf = mix(uPlanet, uBand, bands * 0.62);

    // Smooth continuous ring shadow cast across the planet's sunlit hemisphere
    float ringY = q.y + 0.28 * sinT;
    float shadowBand = smoothstep(0.0, 0.085, abs(ringY)) * 0.48 + 0.52;
    float shadowMask = mix(1.0, shadowBand, smoothstep(0.06, 0.38, abs(sinT)) * smoothstep(0.1, 0.6, lam));

    float specHit = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 1e-4), 22.0);
    float fresnel = pow(max(1.0 - z, 1e-4), 3.2) * (0.25 + 0.75 * lam);
    vec3 pc = surf * (0.045 + 1.08 * lam * shadowMask) + uSun * specHit * 0.1 + mix(uRingHi, uSun, 0.5) * fresnel * 0.42;
    float limb = 1.0 - smoothstep(1.0 - 2.0 * uPx, 1.0, pd);
    col = mix(col, pc, limb);
  }

  // 3. Front half of the ring (plus crisp edge-on knife-edge sheen when crossing ring plane) & front moons
  if (front) col = mix(col, ring.rgb / max(ring.a, 1e-3), ring.a);
  float knife = (1.0 - edgeFade) * exp(-abs(q.y) * 90.0) * smoothstep(2.65, 1.15, abs(q.x)) * (pd > 0.98 ? 1.0 : 0.75);
  col += mix(uRingLo, uSun, 0.5) * knife * (0.45 + 0.6 * trail(clamp((abs(q.x) - 1.32) / 1.3, 0.0, 1.0), 0.05).x);
  col = moon(col, q, uMoons.xy, 0.075, sinT, cosT, L, 1.0);
  col = moon(col, q, uMoons.zw, 0.052, sinT, cosT, L, 1.0);

  col = col / (1.0 + max(col - 0.85, 0.0) * 0.6);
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
  private hear = new Hear(0.35, 0.3);
  private trail: Trail;
  private spin = 0;
  private cam = 0;
  private azim = 0;
  private moon = [0.6, 3.8];
  private pal = palettes[0];
  constructor(private ctx: ArtContext) { this.p = ctx.program('rings', FRAG); this.trail = new Trail(ctx.gl, 512); }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }
  render(f: Frame, out: Target) {
    const a = f.audio;
    this.hear.update(f);
    this.trail.push(this.hear, f.dt);
    const orbit = f.params.orbit ?? 0.55;
    this.spin += f.dt * (0.09 + 0.08 * a.energySlow);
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

    this.p.use()
      .f('uAspect', f.aspect).f('uTilt', tilt).f('uSpin', this.spin)
      .f('uZoom', zoom).f('uRoll', roll).f('uAzim', this.azim + f.orbit.yaw).f('uPan', panX, panY)
      .f('uMoons', this.moon[0], 2.95, this.moon[1], 3.55)
      .f('uPx', 1 / out.h / (0.2 * zoom)).tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head)
      .v3('uSpace', c[0]).v3('uPlanet', c[1]).v3('uBand', c[2]).v3('uRingLo', c[3]).v3('uRingHi', c[4]).v3('uSun', c[5]);
    blit(this.ctx.gl, out);
  }
  dispose() { this.trail.dispose(); }
}

export const rings: ArtworkDef = {
  id: 'rings',
  name: 'Rings',
  collection: 'Cosmos',
  blurb: 'A ringed planet whose rings are the spectrum: bass on the inside, treble on the outside. Each note lights up its own ring, and that arc of light travels around the planet.',
  palettes,
  roles: ['Space', 'Planet', 'Bands', 'Inner ring', 'Outer ring', 'Sunlight'],
  tint: 3,
  controls: [
    { id: 'zoom', label: 'Zoom', hint: 'Pull back to frame both moons, or zoom close into the rings', min: 0, max: 1, step: 0.01, default: 0.45, group: 'camera' },
    { id: 'orbit', label: 'Orbit', hint: 'How actively the camera orbits around and across the ring plane', min: 0, max: 1, step: 0.01, default: 0.55, group: 'camera' },
    { id: 'tilt', label: 'Tilt', group: 'camera', hint: 'How open the rings are to your view', min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  finish: { grain: 0.05, bloom: 0.08, vignette: 0.22, lift: [0.003, 0.003, 0.005], gain: [1, 1, 1], gamma: 1, saturation: 0.95 },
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
