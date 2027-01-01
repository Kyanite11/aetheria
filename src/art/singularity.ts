// Singularity — an Interstellar-inspired gravitationally lensed black hole
// consuming a companion star. Light bends around the Schwarzschild photon
// sphere so the incandescent accretion disk arches both over and under the
// pitch-black event horizon, with relativistic Doppler beaming, turbulent
// spectrum-sculpted plasma rings, tidal star stream, and optional polar jets.
// The music stands around the edge of the hole as fine threads of light: bass at the top, treble at the bottom,
// the same on both sides, each as long as its pitch is loud, and struck notes shoot outward along them. A drum
// or bass note also rolls outward through the disk as a bright ring. A struck note is a bright arc that starts at the front of the disk, at the radius
// of its pitch (bass inside, treble outside), and orbits the hole while it fades.

import { PRELUDE, blit, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env } from '../audio/features';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';

const FRAG = PRELUDE + TRAIL_GLSL + `
uniform float uAspect, uTime, uSpin, uTilt, uZoom, uRoll;
uniform float uKick, uEnergy, uLively, uJet, uFeast;
uniform vec3 uSpace, uHot, uWarm, uOuter, uStarCol;

float spec(float x) { return 0.5 * (trail(x, 0.02).x + trail(x, 0.12).x); }

// The low end, rolling outward from the hole: about 1.2 seconds from the inner edge to the rim
float wave(float u) {
  float w = 0.0, ago = u * 1.2;
  for (int i = 0; i < 3 + uZero_; i++) { float t = ago + 0.035 * float(i); w += max(trail(0.05, t).y, max(trail(0.13, t).y, 0.8 * trail(0.22, t).y)); }
  return w / 3.0;
}

// The threads around the hole. q: position in the picture, 1 = the hole's edge
vec3 threads(vec2 q, float px) {
  float R = length(q), h = R - 1.02;
  if (h < 0.0 || h > 1.6) return vec3(0.0);
  float turn = atan(q.x, q.y) - 0.42 * h;                       // the spin drags them along
  turn = mod(turn + 3.14159265, 6.2831853) - 3.14159265;
  float N = 72.0, x = abs(turn) / 3.14159265 * N, id = floor(x), at = (id + 0.5) / N;
  float pitch = 0.03 + 0.80 * at;
  vec2 now = trailRound(pitch, 0.03), gone = trailRound(pitch, 0.03 + h * 0.75);
  float loud = clamp((0.75 * now.x + 0.35 * now.y) * uLively, 0.0, 1.15);
  float reach = 0.02 + 0.95 * loud * (0.82 + 0.18 * sin(id * 2.4));
  float d = abs(fract(x) - 0.5) / N * 3.14159265 * R, w = max(0.0052 + 0.004 * h, px * 0.8);
  float line = exp(-d * d / (w * w)) * min(1.0, 0.0052 / w * 1.6);
  float body = smoothstep(reach, reach * 0.25, h);
  float light = line * (body * (0.22 + 0.75 * loud) + 1.5 * gone.y * uLively * exp(-h * 1.9)) + 0.10 * body * loud;
  light *= smoothstep(0.0, 0.05, h);
  return mix(mix(uHot, uWarm, smoothstep(0.02, 0.45, h)), mix(uOuter, uWarm, 0.35) * 1.3, smoothstep(0.35, 1.1, h)) * light;
}

// Smooth azimuthal disk plasma density & spectrum modulation
vec3 sampleDisk(vec3 p, float r, float kick) {
  float rIn = 1.55, rOut = 5.4;
  float u = clamp((r - rIn) / (rOut - rIn), 0.0, 1.0);
  float radialEnv = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.12, u);
  if (radialEnv <= 0.001) return vec3(0.0);

  float ang = atan(p.z, p.x);
  // Keplerian differential rotation: inner rings whip around faster than outer rings
  float omega = 1.65 / pow(max(r * 0.62, 0.4), 1.25);
  float swirl = ang - uSpin * omega + 2.4 / max(r, 0.8);

  // Seamless periodic polar coordinates for turbulent swirling filaments
  vec2 q1 = vec2(cos(swirl), sin(swirl)) * (1.8 + r * 0.55);
  vec2 q2 = vec2(cos(swirl * 2.0 + r * 1.4), sin(swirl * 2.0 + r * 1.4)) * 2.2;
  float n1 = vnoise(q1 + vec2(r * 2.6, uTime * 0.12));
  float n2 = vnoise(q2 - vec2(uTime * 0.2, r * 3.8));
  float streaks = 0.45 + 0.55 * sin(r * 13.0 - uTime * 1.2 + n1 * 4.5);
  float filaments = smoothstep(0.18, 0.88, n1 * 0.62 + n2 * 0.38) * (0.55 + 0.45 * streaks);

  // Live spectrum drives radial plasma bands: bass inner edge, mids body, treble outer veil
  float sv = spec(pow(max(u, 1e-4), 0.88));
  // the notes, orbiting: inner ones whip around, outer ones take their time
  float from = mod(ang - 1.5707963 + 6.2831853, 6.2831853), ago = from * pow(max(r, 1.0), 0.85) * 0.34;
  float hn = 0.4 * trail(0.03 + 0.95 * u, ago).y + 0.35 * trail(0.03 + 0.95 * u, ago + 0.05).y + 0.25 * trail(0.03 + 0.95 * u, ago + 0.11).y;
  float arc = hn * hn * exp(-ago * 0.55) * smoothstep(0.0, 0.2, from) * uLively;
  float dens = radialEnv * (0.28 + 1.35 * filaments) * (0.36 + 0.8 * sv * sv * uLively + 0.8 * wave(u) * uLively + 3.0 * arc);

  // Relativistic Doppler beaming: approaching side (p.x < 0) glows hotter & brighter, receding side reddens
  float doppler = clamp(-p.x / max(r, 0.5), -1.0, 1.0);
  float beam = pow(max(1.0 + 0.46 * doppler, 0.25), 2.1);

  vec3 baseCol = mix(uHot, uWarm, smoothstep(0.0, 0.48, u));
  baseCol = mix(baseCol, uOuter, smoothstep(0.45, 0.95, u));
  // Approaching shift pushes toward incandescent white-gold; receding deepens into amber/crimson
  baseCol = mix(baseCol * vec3(1.12, 0.72, 0.58), mix(baseCol, vec3(1.0, 0.98, 0.94), 0.48), doppler * 0.5 + 0.5);

  baseCol = mix(baseCol, uHot, min(0.65, 1.2 * arc));
  return baseCol * dens * beam;
}

void main() {
  vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y - 0.5);
  float cr = cos(uRoll), sr = sin(uRoll);
  uv = mat2(cr, -sr, sr, cr) * uv;

  // Camera orbiting smoothly around the singularity
  float dist = 9.2 / uZoom;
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

  // Relativistic null-geodesic raymarch with gravitational lensing (1/r^3 deflection)
  vec3 p = ro;
  vec3 v = rd;
  vec3 acc = vec3(0.0);
  float minR = 1e6;
  bool captured = false;

  int steps = uFeast > 0.05 ? 96 : 58;
  for (int i = 0; i < steps; i++) {
    float r = length(p);
    minR = min(minR, r);
    if (r < 1.04) { captured = true; break; }
    if (r > 22.0) break;

    // Adaptive step size: fine near the photon sphere (r ~ 1.5), fast far away
    float h = clamp((r - 0.95) * 0.16, 0.045, 0.65);

    if (uFeast > 0.05 && r > 2.2 && r < 7.6 && abs(p.y) < 1.1) h = min(h, 0.22);   // the stream is slender: small steps past it

    // Gravitational bending toward the singularity (Einsteinian light deflection)
    float r2 = r * r;
    vec3 force = -p * (1.58 / max(r2 * r2, 0.12));
    v = normalize(v + force * h);

    vec3 pNext = p + v * h;

    // the accretion disk: the crossing of its plane (y = 0), and a soft thickness around it
    float ay = abs(p.y), w = 0.0;
    vec3 at = p;
    float ra = r;
    if (ay < 0.42 && r > 1.5 && r < 5.2) w = exp(-ay * ay * (22.0 / (0.6 + 0.5 * uEnergy))) * h * 0.28;
    if (p.y * pNext.y <= 0.0) {
      vec3 hit = mix(p, pNext, ay / max(abs(p.y - pNext.y), 1e-5));
      float rh = length(hit.xz);
      if (rh > 1.45 && rh < 5.6) { at = hit; ra = rh; w += 0.72; }
    }
    if (w > 0.0005) acc += sampleDisk(at, ra, uKick) * w;

    // 3. The companion star, and the gas that falls from it into the disk
    if (uFeast > 0.05 && r > 1.6 && r < 8.2) {
      // the star itself: closest approach of this step's segment, so the core is crisp at any step size
      vec3 sp = starPos - p;
      float ts = clamp(dot(sp, v), 0.0, h);
      float ds = length(sp - v * ts);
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
      vec3 m = p + v * h * 0.5;
      float y = abs(m.y), wj = 0.075 + 0.05 * y;
      if (y > 0.9 && length(m.xz) < wj * 4.0 + h) {
        float sp = max(length(v.xz), 0.05), turn = y * 1.7 - uTime * 1.6;
        float puls = trail(0.06, y * 0.085).y + 0.6 * trail(0.35, y * 0.085).y, fallOff = exp(-y * 0.13) * smoothstep(0.9, 2.1, y);
        for (int j = 0; j < 4 + uZero_; j++) {
          // 0: the hot core, 1: a wide veil around it, 2 and 3: two threads wound around each other
          float w = j == 0 ? wj * 0.34 : j == 1 ? wj * 1.7 : wj * 0.22, amp = j == 0 ? 1.5 : j == 1 ? 0.16 : 0.75;
          vec2 c = j < 2 ? vec2(0.0) : wj * 0.95 * vec2(cos(turn + float(j) * 3.14159265), sin(turn + float(j) * 3.14159265));
          vec2 o = p.xz - c; float t0 = -dot(o, v.xz) / (sp * sp), dm = length(o + v.xz * t0);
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
    // Project final bent direction v onto spherical sky grid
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
  float photonRing = exp(-abs(minR - 1.48) * 18.0) * (captured ? 0.25 : 1.0);
  acc += mix(uHot, vec3(1.0, 0.97, 0.9), 0.55) * photonRing * (0.45 + 0.55 * uEnergy + 0.35 * uKick);

  // the hole's edge in the picture: rays that pass closer than 2.2 are caught
  float edge = 1.45 * 2.2 / sqrt(max(dist * dist - 4.84, 1.0));
  if (!captured) acc += threads(uv / edge, fwidth(uv.y) / edge);

  col += acc;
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
      .f('uAspect', f.aspect).f('uTime', f.time).f('uSpin', this.spin)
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
  blurb: 'A black hole bending the light of its own glowing disk and, if you like, tearing a star apart. Every note shoots out around its edge in fine threads of light, low ones at the top, high ones at the bottom, and the bass rolls through the disk.',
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
