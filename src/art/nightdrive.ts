// Night Drive: a road through the city at night, in true 3D. The road is a path with bends and
// hills; buildings, lamps, cars, bridges and the tunnel stand along it and are drawn as real
// geometry, then once more upside down for the reflections in the wet asphalt and the water.
// The city is the equalizer: each building has a pitch (low near us, high far away, or low to high
// along a skyline) and fills with light from the street up. Bass runs out along the wet road,
// snares run along the lamps, struck notes light signs, cables and drops on the glass.

import { blit, Target, type GL, type Program } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env } from '../audio/features';
import { Hear, Trail } from './lib/hear';
import { Mesh, SmoothTarget, lookAt, mul, perspective, norm, cross, sub, setM4, type M4, type V3 } from './lib/solid';
import * as G from './lib/nightgl';

const { PN, PBACK } = G;
const BN = 128;
const MAXB = 620, MAXT = 90, MAXC = 20, MAXG = 700, MAXL = 260, MAXD = 110;
const S = { city: 0, high: 1, bay: 2, bridge: 3, tunnel: 4, coast: 5 } as const;

const rnd = (i: number, k: number) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const palettes: Palette[] = [
  // night, haze, windows, signs, lamps, tail lights
  { id: 'sodium', name: 'Sodium', colors: ['#0c1526', '#5b4a5c', '#ffd9a3', '#5fc4c9', '#ff9f4f', '#ff3b26'], dark: true },
  { id: 'neon', name: 'Midnight', colors: ['#100c26', '#5c3569', '#ffd8c4', '#ff74b4', '#ffb07c', '#ff3350'], dark: true },
  { id: 'teal', name: 'Rain', colors: ['#081c21', '#3a6a66', '#f6e7bd', '#ffb35f', '#cfe8b4', '#ff5136'], dark: true },
  { id: 'dusk', name: 'Dusk', colors: ['#1f1d3a', '#b5686c', '#ffdca4', '#ff8f6c', '#ffc27a', '#ff4430'], dark: true },
  { id: 'harbor', name: 'Harbor', colors: ['#07101f', '#2c4f73', '#d5e6ff', '#ff6a5e', '#ffdcae', '#ff3030'], dark: true },
  { id: 'mono', name: 'Noir', colors: ['#121214', '#5a5753', '#f3ead6', '#d9d0be', '#fff1d6', '#d8402f'], dark: true },
];

// ------------------------------------------------------------------ meshes
function boxMesh(gl: GL) {
  const v: number[] = [], ix: number[] = [];
  const face = (n: V3, a: V3, b: V3, c: V3, d: V3) => { const o = v.length / 6; for (const p of [a, b, c, d]) v.push(...p, ...n); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  face([1, 0, 0], [1, 0, -1], [1, 1, -1], [1, 1, 1], [1, 0, 1]);
  face([-1, 0, 0], [-1, 0, 1], [-1, 1, 1], [-1, 1, -1], [-1, 0, -1]);
  face([0, 0, 1], [1, 0, 1], [1, 1, 1], [-1, 1, 1], [-1, 0, 1]);
  face([0, 0, -1], [-1, 0, -1], [-1, 1, -1], [1, 1, -1], [1, 0, -1]);
  face([0, 1, 0], [-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]);
  face([0, -1, 0], [-1, 0, 1], [-1, 0, -1], [1, 0, -1], [1, 0, 1]);
  return new Mesh(gl, new Float32Array(v), [3, 3], new Uint16Array(ix), [4, 4, 4], MAXB);
}

/** A street lamp as one bent tube: a tapering mast, an arm curving out over the road, a flat head. */
function lampMesh(gl: GL) {
  const path: [number, number, number][] = [[0, -3, 0.12]];
  for (let i = 0; i <= 4; i++) path.push([0, i * 1.9, 0.11 - i * 0.01]);
  for (let i = 1; i <= 8; i++) { const a = i / 8 * Math.PI * 0.46; path.push([1.7 * (1 - Math.cos(a)), 7.6 + 1.5 * Math.sin(a), 0.065 - i * 0.002]); }
  path.push([2.5, 9.24, 0.05], [2.62, 9.25, 0.13], [3.25, 9.25, 0.12], [3.35, 9.25, 0.02]);
  const v: number[] = [], ix: number[] = [], M = 7;
  path.forEach(([x, y, r], i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], t = norm([b[0] - a[0], b[1] - a[1], 0]), n: V3 = [-t[1], t[0], 0];
    for (let j = 0; j < M; j++) {
      const p = j / M * Math.PI * 2, c = Math.cos(p), s = Math.sin(p);
      v.push(x, y, 0, n[0] * c, n[1] * c, s, r);
      if (i) { const o = i * M, k = (j + 1) % M; ix.push(o + j, o - M + j, o + k, o + k, o - M + j, o - M + k); }
    }
  });
  return new Mesh(gl, new Float32Array(v), [3, 4], new Uint16Array(ix), [4, 4], MAXT);
}

const crom = (p: number[][], t: number, k: number) => {
  const n = p.length - 1; let i = 0; while (i < n - 1 && t > p[i + 1][0]) i++;
  const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(n, i + 2)], u = clamp((t - b[0]) / (c[0] - b[0]));
  const m1 = (c[k] - a[k]) / Math.max(1e-3, c[0] - a[0]) * (c[0] - b[0]), m2 = (d[k] - b[k]) / Math.max(1e-3, d[0] - b[0]) * (c[0] - b[0]);
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * b[k] + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * c[k] + (u3 - u2) * m2;
};
/** A low coupe: a body with haunches, cabin glass set into it, open wheel arches, tires on spoked rims.
 *  Every vertex says which part it belongs to: 0 flank, 1 tire, 2 rim, 3 dark insides, 4..4.9 cabin (how far up and over), 5 mirror, 6 tail, 7 nose, 8 deck and hood. */
function carMesh(gl: GL) {
  // z from the rear bumper: half width, belt height, floor
  const st = [[0, 0.915, 0.895, 0.30], [0.3, 0.945, 0.90, 0.25], [0.86, 0.975, 0.905, 0.20], [1.5, 0.945, 0.89, 0.18], [2.3, 0.93, 0.865, 0.18], [3.0, 0.945, 0.84, 0.18], [3.45, 0.95, 0.79, 0.19], [4.0, 0.92, 0.69, 0.20], [4.5, 0.84, 0.57, 0.23]];
  const flank = [[0, 0.90], [0.12, 0.955], [0.35, 0.99], [0.52, 1], [0.70, 0.985], [0.84, 0.955], [0.94, 0.91], [1, 0.86]];
  // how far the tail and the nose stand back at each height
  const tail = [[0.28, 0.20], [0.37, 0.07], [0.44, 0.0], [0.60, 0.0], [0.655, 0.035], [0.685, 0.07], [0.80, 0.075], [0.835, 0.03], [0.87, 0.0], [0.92, 0.0]];
  const nose = [[0.2, 0.10], [0.32, 0.0], [0.44, 0.02], [0.58, 0.12], [0.7, 0.2]];
  const L = 4.5, v: number[] = [], ix: number[] = [];
  const shape = (x: number, y: number, z: number, w: number): V3 => {
    const a = clamp(1 - z / 1.25), b = clamp(1 - (L - z) / 1.5), e = Math.abs(x) / w;
    return [x, y, z + a * a * (crom(tail, y, 1) + 0.24 * Math.pow(e, 4)) - b * b * (crom(nose, y, 1) + 0.42 * Math.pow(e, 2.6))];
  };
  const surf = (n: number, m: number, at: (a: number, b: number) => V3, part: (a: number, b: number) => number, out: V3) => {
    const o = v.length / 7, P: V3[] = [];
    for (let a = 0; a <= n; a++) for (let b = 0; b <= m; b++) P.push(at(a / n, b / m));
    for (let a = 0; a <= n; a++) for (let b = 0; b <= m; b++) {
      const g = (x: number, y: number) => P[clamp(x, 0, n) * (m + 1) + clamp(y, 0, m)], p = g(a, b);
      let q = norm(cross(sub(g(a, b + 1), g(a, b - 1)), sub(g(a + 1, b), g(a - 1, b))));
      const c: V3 = out[0] === 9 ? [p[0], p[1] - 0.8, (p[2] - 2.1) * 0.4] : out;
      if (q[0] * c[0] + q[1] * c[1] + q[2] * c[2] < 0) q = [-q[0], -q[1], -q[2]];
      v.push(...p, ...q, part(a / n, b / m));
      if (a && b) { const k = o + a * (m + 1) + b; ix.push(k - m - 2, k - m - 1, k, k - m - 2, k, k - 1); }
    }
  };
  const W = (z: number) => crom(st, z, 1), B = (z: number) => crom(st, z, 2), Y = (z: number) => crom(st, z, 3);
  // stations closer together at both ends
  const along = (t: number) => L * (t - 0.11 * Math.sin(t * Math.PI * 2));
  for (const sd of [-1, 1]) surf(44, 16, (a, b) => { const z = along(a), w = W(z), y = Y(z) + (B(z) - Y(z)) * b; return shape(sd * w * crom(flank, b, 1), y, z, w); }, () => 0, [sd, 0, 0]);
  surf(44, 14, (a, b) => { const z = along(a), w = W(z), e = b * 2 - 1; return shape(e * w * 0.86, B(z) + 0.022 * (1 - e * e), z, w); }, () => 8, [0, 1, 0]);
  surf(12, 2, (a, b) => { const z = along(a), w = W(z); return shape((b * 2 - 1) * w * 0.9, Y(z), z, w); }, () => 3, [0, -1, 0]);
  for (const [z, part] of [[0, 6], [L, 7]]) surf(32, 28, (a, b) => { const w = W(z), y = Y(z) + (B(z) - Y(z)) * a, e = b * 2 - 1; return shape(e * w * crom(flank, a, 1), y + 0.022 * (1 - e * e) * smooth(0.8, 1, a), z, w); }, () => part, [0, 0, z ? 1 : -1]);
  // the cabin
  const cb = [[0.42, 0.70, 0.0, 0.62], [0.75, 0.755, 0.115, 0.60], [1.15, 0.79, 0.27, 0.575], [1.5, 0.80, 0.365, 0.56], [1.95, 0.80, 0.415, 0.555], [2.35, 0.795, 0.42, 0.555], [2.75, 0.785, 0.345, 0.565], [3.15, 0.75, 0.185, 0.585], [3.55, 0.69, 0.0, 0.60]];
  surf(48, 32, (a, b) => {
    const z = 0.42 + 3.13 * a, e = b * 2 - 1, t = 1 - Math.abs(e), bw = crom(cb, z, 1), h = Math.max(0, crom(cb, z, 2)), tw = crom(cb, z, 3), y0 = B(z) + 0.004;
    // up the side window, round the corner, over the roof
    const u = Math.min(1, t / 0.46), over = Math.max(0, (t - 0.46) / 0.54), rnd1 = smooth(0, 1, Math.min(1, over * 2.2));
    const x = over > 0 ? tw * (1 - over) * (1 + 0.10 * over * (1 - over)) : bw + (tw - bw) * u, y = y0 + h * (over > 0 ? 0.90 + 0.10 * Math.sin(Math.min(1, over * 1.6) * Math.PI / 2) : 0.90 * u) + 0.02 * rnd1;
    const ez = x / bw; return [Math.sign(e || 1) * x, y, z + ez * ez * (0.17 * smooth(1.7, 0.6, z) - 0.26 * smooth(2.5, 3.4, z))];
  }, (_, b) => 4 + 0.9 * (1 - Math.abs(b * 2 - 1)), [9, 0, 0]);
  // mirrors
  for (const sd of [-1, 1]) surf(8, 12, (a, b) => { const p = a * Math.PI, q = b * Math.PI * 2; return [sd * (0.965 + 0.10 * Math.sin(p) * Math.cos(q)), 0.935 + 0.060 * Math.cos(p), 2.72 + 0.075 * Math.sin(p) * Math.sin(q)]; }, () => 5, [0, 0, -1]);
  for (const sd of [-1, 1]) surf(3, 8, (a, b) => { const q = b * Math.PI * 2; return [sd * (0.72 + 0.20 * a), 0.875 + 0.045 * a + 0.018 * Math.sin(q), 2.76 + 0.03 * Math.cos(q)]; }, () => 3, [0, 1, 0]);
  // wheels: a turned profile (distance out from the car, radius, part), and the dark well around each
  const M = 36, turned = (sd: number, z: number, prof: number[][]) => {
    for (let k = 1; k < prof.length; k++) {
      const p = prof[k - 1], q = prof[k], o = v.length / 7, dx = q[0] - p[0], dr = q[1] - p[1], l = Math.hypot(dx, dr) || 1;
      for (let j = 0; j <= M; j++) { const a = j / M * Math.PI * 2, c = Math.cos(a), n = Math.sin(a); for (const r of [p, q]) v.push(sd * r[0], 0.335 + n * r[1], z + c * r[1], sd * -dr / l, n * dx / l, c * dx / l, q[2]); if (j) { const e = o + j * 2; ix.push(e - 2, e - 1, e, e, e - 1, e + 1); } }
    }
  };
  for (const sd of [-1, 1]) for (const z of [0.88, 3.44]) {
    turned(sd, z, [[0.665, 0.2, 1], [0.665, 0.30, 1], [0.682, 0.325, 1], [0.70, 0.335, 1], [0.905, 0.335, 1], [0.925, 0.325, 1], [0.94, 0.30, 1], [0.94, 0.245, 1], [0.935, 0.238, 2], [0.915, 0.228, 2], [0.885, 0.215, 2], [0.90, 0.06, 2], [0.915, 0.05, 2], [0.915, 0.0, 2]]);
    turned(sd, z, [[0.60, 0.0, 3], [0.60, 0.40, 3], [0.93, 0.40, 3]]);
  }
  return new Mesh(gl, new Float32Array(v), [3, 4], new Uint16Array(ix), [4, 4], MAXC);
}

type Prof = [number, number, number, number?][]; // u, h, material of the strip that ends here, distance
/** Profiles pulled along the road: asphalt, sidewalks, parapets, the tunnel, hillsides. */
function sweepMesh(gl: GL, profs: Prof[], far: number) {
  const v: number[] = [], ix: number[] = [], NS = 150;
  for (const pr of profs) for (let i = 1; i < pr.length; i++) {
    const a = pr[i - 1], b = pr[i], nx = -(b[1] - a[1]), ny = b[0] - a[0], l = Math.hypot(nx, ny) || 1, o = v.length / 7;
    // smooth normals inside curved profiles (tunnel)
    const nn = (k: number) => { if (b[2] !== 3) return [nx / l, ny / l]; const p = pr[Math.max(0, k - 1)], q = pr[Math.min(pr.length - 1, k + 1)], x = -(q[1] - p[1]), y = q[0] - p[0], m = Math.hypot(x, y) || 1; return [x / m, y / m]; };
    const na = nn(i - 1), nb = nn(i);
    for (let j = 0; j <= NS; j++) {
      const s = -14 + (far + 14) * Math.pow(j / NS, 2.0);
      v.push(a[0], a[1], s, b[2], na[0], na[1], a[3] ?? 0, b[0], b[1], s, b[2], nb[0], nb[1], b[3] ?? 0);
      if (j) { const k = o + j * 2; ix.push(k - 2, k - 1, k, k, k - 1, k + 1); }
    }
  }
  return new Mesh(gl, new Float32Array(v), [4, 3], new Uint32Array(ix));
}
function lineMesh(gl: GL) {
  const v: number[] = [], N = 72; for (let i = 0; i <= N; i++) v.push(i / N, -1, i / N, 1);
  return new Mesh(gl, new Float32Array(v), [2], undefined, [4, 4, 4, 4], MAXL);
}
const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);

interface SceneDef { half: number; step: number; fog: number; sea: number; water: number; gap: number; lampU: number; lamps: number; bend: number; long: number; hill: number; moon: V3 | null; moonSize: number; stars: number; clouds: number; lanes: number; }
const SCENES: SceneDef[] = [
  { half: 7.2, step: 6, fog: 0.0036, sea: 0, water: -40, gap: 36, lampU: 5.6, lamps: 1, bend: 1, long: 1, hill: 1, moon: null, moonSize: 0, stars: 0.1, clouds: 0.9, lanes: 4 },
  { half: 7.2, step: 6, fog: 0.0034, sea: 0, water: -40, gap: 36, lampU: 5.4, lamps: 1, bend: 1.5, long: 1.15, hill: 0.8, moon: null, moonSize: 0, stars: 0.1, clouds: 0.9, lanes: 4 },
  { half: 7.2, step: 14, fog: 0.00075, sea: 0.00055, water: -13, gap: 44, lampU: 5.4, lamps: 1, bend: 1.6, long: 2.9, hill: 0.6, moon: [0.42, 0.30, -1], moonSize: 0, stars: 0.5, clouds: 0.8, lanes: 4 },
  { half: 7.2, step: 12, fog: 0.0009, sea: 0.0006, water: -34, gap: 48, lampU: 5.4, lamps: 0, bend: 0.5, long: 3, hill: 1.1, moon: [0.3, 0.32, -1], moonSize: 0, stars: 0.5, clouds: 0.7, lanes: 4 },
  { half: 7.2, step: 5, fog: 0.0022, sea: 0, water: -40, gap: 24, lampU: 4, lamps: 0, bend: 1.3, long: 1.2, hill: 0.7, moon: null, moonSize: 0, stars: 0, clouds: 0, lanes: 4 },
  { half: 3.8, step: 9, fog: 0.0012, sea: 0.0004, water: -24, gap: 60, lampU: 2.4, lamps: 0.8, bend: 2.0, long: 1.5, hill: 1.6, moon: [0.44, 0.235, -1], moonSize: 0.046, stars: 1, clouds: 0.55, lanes: 2 },
];

function profiles(k: number): Prof[] {
  const h = SCENES[k].half, road: Prof = [[-h - 0.02, 0, 0], [h + 0.02, 0, 0]];
  const rail = (s: number, u: number, top: number, w: number, down: number): Prof => {
    const p: Prof = [[s * u, -0.1, 2], [s * u, top, 2], [s * (u + w), top, 2], [s * (u + w), down, 2]];
    return p;
  };
  if (k === S.city) return [road, [[-h, 0, 1], [-h - 0.12, 0.16, 1], [-14, 0.18, 1], [-190, 0.2, 1]], [[h, 0, 1], [h + 0.12, 0.16, 1], [14, 0.18, 1], [190, 0.2, 1]]];
  if (k === S.high || k === S.bay || k === S.bridge) {
    const e = h + (k === S.bridge ? 0.9 : 0.7), top = k === S.high ? 0.95 : 0.72;
    return [[[-e, 0, 0], [e, 0, 0]], rail(-1, e, top, 0.3, -2.4), rail(1, e, top, 0.3, -2.4)];
  }
  if (k === S.tunnel) {
    const arch: Prof = []; const M = 44;
    for (let i = 0; i <= M; i++) { const t = i / M, a = Math.abs(t * 2 - 1), th = Math.PI * (1 - t); arch.push([8.7 * Math.sign(Math.cos(th)) * Math.pow(Math.abs(Math.cos(th)), 0.62), 6.9 * Math.pow(Math.max(0, Math.sin(th)), 0.72), 3, 1 - a]); }
    return [[[-8.8, 0, 0], [8.8, 0, 0]], arch];
  }
  const cliff: Prof = []; for (let i = 0; i <= 26; i++) { const x = 170 * Math.pow(i / 26, 2.2); cliff.push([-h - 0.9 - x, 62 * (1 - Math.exp(-x / 34)) + 0.8 * Math.min(x, 1), 5]); }
  return [[[-h - 0.9, 0, 0], [h + 0.9, 0, 0]], cliff, rail(1, h + 0.9, 0.7, 0.25, -1), [[h + 1.1, -0.4, 5], [8, -4, 5], [13, -12, 5], [22, -26, 5]]];
}

interface Car { s: number; lane: number; v: number; seed: number; }
interface Drop { x: number; y: number; r: number; v: number; age: number; life: number; seed: number; light: number; wob: number; on: boolean; }

class NightDrive implements ArtworkInstance {
  private pSky: Program; private pBox: Program; private pSweep: Program; private pWater: Program; private pTube: Program; private pCar: Program;
  private pGlow: Program; private pLine: Program; private pSmear: Program; private pLens: Program; private pFinal: Program; private pDrop: Program;
  private box: Mesh; private lamp: Mesh; private car: Mesh; private line: Mesh; private glow: Mesh; private water: Mesh; private drop: Mesh; private sweep: Mesh | null = null;
  private sweepFor = -1;
  private bA = new Float32Array(MAXB * 12); private nB = 0;
  private tA = new Float32Array(MAXT * 8); private nT = 0;
  private cA = new Float32Array(MAXC * 8); private nC = 0;
  private gA = new Float32Array(MAXG * 12); private nG = 0;
  private lA = new Float32Array(MAXL * 16); private nL = 0;
  private dA = new Float32Array(MAXD * 8);
  private scene: SmoothTarget | null = null; private mirror: SmoothTarget | null = null;
  private sm1: Target | null = null; private sm2: Target | null = null; private smT: Target | null = null; private lens: Target | null = null; private lensIn: Target | null = null;
  private hear = new Hear(0.3, 0.55); private trail: Trail;
  private beatTex: WebGLTexture; private beats = new Float32Array(BN * 2); private beatAcc = 0; private kick = 0; private snap = 0;
  private path = new Float32Array(PN * 4);
  private s0: number; private v = 14; private wx = 0; private wz = 0; private roll = 0;
  private ours: Car[] = []; private theirs: Car[] = []; private trafficFor = -1;
  private drops: Drop[] = []; private dropWait = new Float32Array(64); private dropGap = 0;
  private lead = 16; private t = 0;
  private pal = palettes[0];
  private vp: M4 = new Float32Array(16); private eye: V3 = [0, 0, 0]; private right: V3 = [1, 0, 0]; private up: V3 = [0, 1, 0]; private fwd: V3 = [0, 0, -1];
  private tan: [number, number] = [1, 1]; private px = 0.001; private H0 = 0;
  private react = 1;

  constructor(private ctx: ArtContext) {
    const gl = ctx.gl, P = (n: string, f: string, v?: string) => ctx.program('night.' + n, f, v);
    this.pSky = P('sky', G.SKY_F); this.pBox = P('box', G.BOX_F, G.BOX_V); this.pSweep = P('sweep', G.SWEEP_F, G.SWEEP_V); this.pWater = P('water', G.WATER_F, G.WATER_V);
    this.pTube = P('tube', G.TUBE_F, G.TUBE_V); this.pCar = P('car', G.CAR_F, G.CAR_V); this.pGlow = P('glow', G.GLOW_F, G.GLOW_V); this.pLine = P('line', G.LINE_F, G.LINE_V);
    this.pSmear = P('smear', G.SMEAR_F); this.pLens = P('lens', G.LENS_F); this.pFinal = P('final', G.FINAL_F); this.pDrop = P('drop', G.DROP_F, G.DROP_V);
    this.box = boxMesh(gl); this.lamp = lampMesh(gl); this.car = carMesh(gl); this.line = lineMesh(gl);
    this.glow = new Mesh(gl, quad, [2], undefined, [4, 4, 4], MAXG);
    this.drop = new Mesh(gl, quad, [2], undefined, [4, 4], MAXD);
    const wv: number[] = [], wi: number[] = [], M = 24; // finer near us, so the horizon stays straight
    for (let j = 0; j <= M; j++) for (let i = 0; i <= 8; i++) { wv.push(i / 4 - 1, Math.pow(j / M, 3), 0); if (i && j) { const o = j * 9 + i; wi.push(o - 10, o - 9, o, o - 10, o, o - 1); } }
    this.water = new Mesh(gl, new Float32Array(wv), [3], new Uint16Array(wi));
    this.trail = new Trail(gl, 256);
    this.beatTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.beatTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, BN, 1, 0, gl.RG, gl.FLOAT, this.beats);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    this.s0 = 400 + Math.floor(ctx.seed * 40) * 144;
    for (let i = 0; i < 70; i++) this.drops.push({ x: 0, y: 0, r: 0, v: 0, age: 0, life: 1, seed: 0, light: 0, wob: 0, on: false });
  }

  resize(w: number, h: number) {
    if (this.scene && this.scene.w === w && this.scene.h === h) return;
    this.free();
    const gl = this.ctx.gl, fl = this.ctx.caps.floatRT, q = (x: number, d: number) => Math.max(2, Math.round(x / d));
    this.scene = new SmoothTarget(gl, w, h, fl, this.ctx.preview || this.ctx.tier < 1 ? 2 : 4);
    this.mirror = new SmoothTarget(gl, q(w, 2), q(h, 2), fl, 0);
    this.smT = new Target(gl, q(w, 4), q(h, 4), fl); this.sm1 = new Target(gl, q(w, 4), q(h, 4), fl); this.sm2 = new Target(gl, q(w, 4), q(h, 4), fl);
    this.lens = new Target(gl, q(w, 3), q(h, 3), fl); this.lensIn = new Target(gl, q(w, 3), q(h, 3), fl);
  }
  private free() { for (const t of [this.scene, this.mirror, this.smT, this.sm1, this.sm2, this.lens, this.lensIn]) t?.dispose(); this.scene = this.mirror = null; }
  setPalette(p: Palette) { this.pal = p; }

  // ---------------------------------------------------------------- the road's shape
  private heading(s: number, d: SceneDef, b: number) {
    const k = d.long * 1;
    return b * d.bend * (0.30 * Math.sin(s / (210 * k) + 0.4) + 0.17 * Math.sin(s / (97 * k) + 2.1) + 0.09 * Math.sin(s / (331 * k) + 5));
  }
  private height(s: number, d: SceneDef) { return d.hill * (4.6 * Math.sin(s / 150 / Math.sqrt(d.long) + 1) + 2.0 * Math.sin(s / 67 / Math.sqrt(d.long))); }
  private layPath(d: SceneDef, bend: number) {
    const P = this.path, h0 = this.heading(this.s0, d, bend), y0 = this.height(this.s0, d);
    this.H0 = h0;
    const sub = 3, ds = d.step / sub;
    const put = (i: number, x: number, z: number, h: number, s: number) => { P[i * 4] = x; P[i * 4 + 1] = this.height(this.s0 + s, d) - y0; P[i * 4 + 2] = z; P[i * 4 + 3] = h; };
    let x = 0, z = 0; put(PBACK, 0, 0, 0, 0);
    for (let i = PBACK + 1; i < PN; i++) { for (let j = 0; j < sub; j++) { const s = ((i - 1 - PBACK) * sub + j + 0.5) * ds, h = this.heading(this.s0 + s, d, bend) - h0; x += Math.sin(h) * ds; z -= Math.cos(h) * ds; } const s = (i - PBACK) * d.step; put(i, x, z, this.heading(this.s0 + s, d, bend) - h0, s); }
    x = 0; z = 0;
    for (let i = PBACK - 1; i >= 0; i--) { const s = (i - PBACK) * d.step, h = this.heading(this.s0 + s + d.step / 2, d, bend) - h0; x -= Math.sin(h) * d.step; z += Math.cos(h) * d.step; put(i, x, z, this.heading(this.s0 + s, d, bend) - h0, s); }
  }
  /** Road coordinates → space (the same as road() in the shaders). */
  private at(u: number, h: number, s: number, d: SceneDef): V3 {
    const i = clamp(s / d.step + PBACK, 0, PN - 1.001), k = Math.floor(i), t = i - k, P = this.path, L = (j: number) => P[k * 4 + j] + (P[k * 4 + 4 + j] - P[k * 4 + j]) * t;
    const a = L(3); return [L(0) + Math.cos(a) * u, L(1) + h, L(2) + Math.sin(a) * u];
  }

  // ---------------------------------------------------------------- what stands along it
  private addBox(u: number, s: number, y0: number, y1: number, hu: number, hs: number, seed: number, pitch: number, style: number, H: number, world = 0, lamp = -1) {
    if (this.nB >= MAXB) return; const o = this.nB++ * 12, A = this.bA;
    A[o] = u; A[o + 1] = s; A[o + 2] = y0; A[o + 3] = y1; A[o + 4] = hu; A[o + 5] = hs; A[o + 6] = seed; A[o + 7] = pitch; A[o + 8] = style; A[o + 9] = H; A[o + 10] = world; A[o + 11] = lamp;
  }
  private addGlow(u: number, h: number, s: number, size: number, c: number[], k: number, world = 0, bias = 0.6, soft = 1, haze = 1) {
    if (this.nG >= MAXG || k < 0.002) return; const o = this.nG++ * 12, A = this.gA;
    A[o] = u; A[o + 1] = h; A[o + 2] = s; A[o + 3] = size; A[o + 4] = c[0]; A[o + 5] = c[1]; A[o + 6] = c[2]; A[o + 7] = k; A[o + 8] = world; A[o + 9] = bias; A[o + 10] = soft; A[o + 11] = haze;
  }
  private addLine(u: number, h: number, s0: number, s1: number, c: number[], k: number, w: number, pitch: number, mode: number, detail = 1, u1 = u, h1 = h, sag = 0) {
    if (this.nL >= MAXL) return; const o = this.nL++ * 16, A = this.lA;
    A[o] = u; A[o + 1] = h; A[o + 2] = s0; A[o + 3] = s1; A[o + 4] = c[0]; A[o + 5] = c[1]; A[o + 6] = c[2]; A[o + 7] = k; A[o + 8] = w; A[o + 9] = pitch; A[o + 10] = mode; A[o + 11] = detail; A[o + 12] = u1; A[o + 13] = h1; A[o + 14] = sag; A[o + 15] = 0;
  }
  private beatAt(ago: number, k: 0 | 1) { const p = clamp(ago * 60, 0, BN - 1.01), i = Math.floor(p), t = p - i; return this.beats[i * 2 + k] * (1 - t) + this.beats[i * 2 + 2 + k] * t; }

  private city(base: number, c: number[][], high: boolean) {
    const L = 24, far = 640, i0 = Math.floor((this.s0 - 40) / L), pitch = (s: number) => 0.02 + 0.84 * clamp(Math.log(Math.max(s, 9) / 9) / Math.log(420 / 9));
    for (let j = 0; j * L < far; j++) {
      const i = i0 + j, s = (i + 0.5) * L - this.s0;
      const cross = ((i % 7) + 7) % 7 === 3;
      for (const sd of [-1, 1]) {
        const id = i * 2 + (sd > 0 ? 1 : 0), r = (k: number) => rnd(id, k), edge = high ? 15 + 9 * r(1) : 14 + 3 * r(1) * r(2);
        if (!cross) {
          const tall = r(3), H = high ? 5 + 26 * tall * tall : 13 + 46 * tall * tall * (0.6 + 0.8 * r(4)), hu = 8 + 5 * r(5), hs = L / 2 - (r(6) < 0.3 ? 0.9 : 0.05), st = Math.floor(r(7) * 4), sd2 = r(8);
          const whole = r(9) < (high ? 0.22 : 0.42) ? H + 18 + 70 * r(10) : H;
          this.addBox(sd * (edge + hu), s, base, H, hu, hs, sd2, pitch(s), st, whole, 0, high ? -1 : (((i * L) % 36) + 36) % 36);
          if (whole > H) { const q = 2.5 + 3 * r(11); this.addBox(sd * (edge + hu + 1), s, H, whole, hu - q, hs - q * 0.8, sd2, pitch(s), st, whole, 0, -1); if (whole > 66) this.beacon(sd * (edge + hu + 1), whole + 2.5, s, id, c); }
          if (r(12) < (high ? 0.45 : 0.62) && s < 420) {
            const w = 0.8 + 0.7 * r(13), y0 = (high ? H - 1 : 5.5 + 5 * r(14)), y1 = high ? y0 + 6 + 6 * r(15) : Math.min(H - 1, y0 + 5 + 9 * r(15));
            if (y1 - y0 > 4) this.addBox(sd * (edge - w - 0.25), s + (r(16) - 0.5) * 12, y0, y1, w, 0.16, r(17), clamp(pitch(s) + 0.3 * (r(18) - 0.4), 0.03, 0.88), 10 + (r(19) < 0.5 ? 0 : r(19) < 0.8 ? 1 : 2), y1 - y0);
          }
        } else if (!high) {
          // a side street: its own light spills out
          this.addGlow(sd * 17, 3.2, s - 5, 0.4, c[2], 0.35, 0, 0.5, 0.4); this.addGlow(sd * 21, 5.5, s + 4, 0.3, c[4], 0.6, 0, 0.5, 0.4);
        }
      }
    }
    // the second row and the towers behind, seen over the roofs
    for (const [len, u0, du, h0, dh, seed, keep] of [[40, high ? 52 : 46, 16, 34, 74, 5000, 0.85], [72, 88, 50, 80, 170, 9000, 0.8]] as const) {
      const k0 = Math.floor((this.s0 - 20) / len);
      for (let j = 0; j * len < far + 40; j++) for (const sd of [-1, 1]) {
        const id = seed + (k0 + j) * 2 + (sd > 0 ? 1 : 0), r = (k: number) => rnd(id, k); if (r(0) > keep) continue;
        const s = (k0 + j + 0.5) * len - this.s0 + (r(1) - 0.5) * 8, H = h0 + dh * r(2) * (0.5 + 0.5 * r(3)), hu = 10 + 9 * r(4), hs = Math.min(len * 0.42, 10 + 10 * r(5)), u = sd * (u0 + du * r(6)), st = r(7) < 0.4 ? 0 : r(7) < 0.7 ? 2 : 3;
        const cap = r(8) < 0.5 ? H * (0.72 + 0.12 * r(9)) : H;
        this.addBox(u, s, base, cap, hu, hs, r(10), pitch(s + 30), st, H);
        if (cap < H) this.addBox(u, s, cap, H, hu * 0.66, hs * 0.66, r(10), pitch(s + 30), st, H);
        if (H > 95) this.beacon(u, H + 3, s, id, c);
      }
    }
  }
  private beacon(u: number, h: number, s: number, id: number, c: number[][], world = 0) {
    const b = Math.pow(0.5 + 0.5 * Math.sin(this.t * 1.7 + rnd(id, 30) * 40), 3);
    this.addGlow(u, h, s, world ? 1.5 : 0.35, c[5], 0.25 + 0.75 * b, world, 1, 0, world ? 0.25 : 0.7);
  }
  /** The far city: towers that keep their place on the horizon while the road turns. */
  private skyline(water: number, c: number[][], az: number, dist: number, size: number, dense: number) {
    const N = 150;
    for (let i = 0; i < N; i++) {
      const r = (k: number) => rnd(i + 20000, k), t = (i + 0.5) / N, a = (t * 2 - 1) * 1.45 + (r(0) - 0.5) * 0.03;
      const hump = 0.20 + 0.95 * Math.exp(-Math.pow((a + 0.20) / 0.16, 2)) + 0.62 * Math.exp(-Math.pow((a - 0.30) / 0.12, 2)) + 0.45 * Math.exp(-Math.pow((a + 0.80) / 0.2, 2)) + 0.5 * Math.exp(-Math.pow((a - 0.95) / 0.22, 2));
      const layer = i % 3, D = dist * (0.86 + 0.16 * layer + 0.08 * r(1)), H = size * (0.12 + hump * (0.30 + 0.70 * r(2) * r(2) + (r(3) < 0.10 ? 0.35 : 0))) * (0.8 + 0.2 * layer);
      if (r(4) > dense) continue;
      const w = 11 + 15 * r(5), rel = a - this.H0, pitch = clamp(0.5 + rel / az * 0.5) * 0.86 + 0.02, x = Math.sin(a) * D, z = Math.cos(a) * D, st = r(6) < 0.45 ? 0 : r(6) < 0.7 ? 2 : 3;
      if (Math.abs(rel) > az + 0.12) continue;
      const cap = H > size * 0.35 ? H * (0.70 + 0.18 * r(7)) : H, sd = r(8);
      this.addBox(x, z, water, cap + water, w, w, sd, pitch, st, H, 1);
      if (cap < H) { this.addBox(x, z, cap + water, H + water, w * (0.5 + 0.2 * r(9)), w * 0.6, sd, pitch, st, H, 1); this.addBox(x, z, H + water, H + water + size * (0.05 + 0.09 * r(12)), 1.1, 1.1, sd, pitch, 20, 0, 1); this.beacon(x, H + water + size * (0.05 + 0.09 * r(12)) + 3, z, i, c, 1); }
    }
    // lights along the shore
    for (let i = 0; i < 110; i++) {
      const a = (i / 110 * 2 - 1) * 1.45 + (rnd(i, 60) - 0.5) * 0.02, rel = a - this.H0; if (Math.abs(rel) > az + 0.1) continue;
      const p = clamp(0.5 + rel / az * 0.5) * 0.86 + 0.02, D = dist * 0.83;
      this.addGlow(Math.sin(a) * D, water + 5 + 5 * rnd(i, 61), Math.cos(a) * D, 1.7, rnd(i, 62) < 0.7 ? c[4] : c[2], 0.5 + 0.7 * rnd(i, 63) + 2.4 * this.hear.hitAt(p) * this.react, 1, 4, 0, 0.3);
    }
  }
  private lampRow(d: SceneDef, k: number, c: number[][], far: number) {
    const gap = d.gap, i0 = Math.floor((this.s0 - 14) / gap);
    for (let j = 0; ; j++) {
      const i = i0 + j, s = (i + 0.5) * gap - this.s0; if (s > far) break;
      const wave = this.beatAt(Math.max(s, 0) / 220, 1) * this.react, lit = 0.62 + 1.5 * wave;
      for (const sd of k === S.city || k === S.bay ? [-1, 1] : k === S.high ? [i & 1 ? 1 : -1] : [-1]) {
        const mast = d.lampU + 2.95, u = sd * (k === S.coast ? 5.4 : mast);
        if (this.nT < MAXT) { const o = this.nT++ * 8, A = this.tA; A[o] = u; A[o + 1] = s; A[o + 2] = -sd; A[o + 3] = 1; A[o + 4] = lit; A[o + 5] = 0; A[o + 6] = 0; A[o + 7] = 0; }
        this.addGlow(u - sd * 2.95, 9.12, s, 0.23, c[4], (1.15 + 2.3 * wave) * smooth(-9, 2, s), 0, 0.5, 1, 0.75);
      }
    }
  }

  // ---------------------------------------------------------------- traffic
  private drive(f: Frame, d: SceneDef, k: number, c: number[][], far: number) {
    const tr = f.params.traffic ?? 0.6, streak = f.params.streaks ?? 0.25, ribbons = (f.params.lapse ?? 0) > 0.5, dt = f.dt * f.motion;
    if (this.trafficFor !== k) {
      this.trafficFor = k; this.ours = []; this.theirs = [];
      for (let i = 0; i < 8; i++) this.ours.push({ s: 40 + i * far / 8 + rnd(i, 1) * 30, lane: d.lanes === 2 ? 1.9 : 5.4, v: 0, seed: rnd(i, 2) });
      for (let i = 0; i < 10; i++) this.theirs.push({ s: 30 + i * far / 10 + rnd(i, 3) * 30, lane: d.lanes === 2 ? -1.9 : -5.4, v: 0, seed: rnd(i, 5) });
    }
    const carAt = (u: number, s: number, dir: number, light: number, seed: number, turn = 0) => {
      if (this.nC >= MAXC || s > 260) return; const o = this.nC++ * 8, A = this.cA;
      A[o] = u; A[o + 1] = s; A[o + 2] = dir; A[o + 3] = light; A[o + 4] = seed; A[o + 5] = this.roll * 0.5; A[o + 6] = turn; A[o + 7] = 0.010 * Math.sin(this.t * 5.3 + seed * 40) * Math.sin(this.t * 1.9 + seed * 9) - 0.012 * this.kick * this.react;
    };
    const kick = this.kick * this.react;
    if (!ribbons && (f.params.lead ?? 1) > 0.5) {
      const t = this.t, u = 1.8 + 0.85 * Math.sin(t * 0.23) * Math.sin(t * 0.071 + 1) + 0.16 * Math.sin(t * 0.53), s = this.lead, b = 0.6 + 0.9 * kick;
      const drift = this.leadB >= 0 ? clamp((u - this.leadU) / Math.max(dt, 1e-3) * 0.05, -0.06, 0.06) : 0;
      this.steer = env(this.steer, drift, f.realDt, 0.3, 0.3);
      carAt(u, s, 1, b, 0.1, this.steer);
      for (const x of [-0.74, 0.74]) { this.addGlow(u + x, 0.725, s - 0.06, 0.085, c[5], 1.1 * b, 0, 0.5, 0.0); if (streak > 0.02) this.addLine(u + x, 0.725, s, s - streak * 10, c[5], 0.4 * streak * b, 0.045, 0, 0); }
      this.leadU = u; this.leadB = b;
    } else this.leadB = -1;
    const move = (list: Car[], own: boolean) => {
      const n = ribbons ? 0 : Math.round(list.length * tr);
      list.forEach((q, i) => {
        const v = own ? -(3.2 + 1.4 * q.seed) * (this.v / 16) : -(this.v + 19 + (q.lane < -4 ? 2.5 : 0));
        q.s += v * dt; q.v = v;
        if (q.s < -16) {
          // back in line, far out in the haze
          let m = far * 0.86; for (const o of list) if (o !== q && Math.abs(o.lane - q.lane) < 1) m = Math.max(m, o.s + 26 + 60 * Math.random());
          q.s = Math.max(m, far); q.seed = Math.random();
        }
        if (i >= n || (own && d.lanes === 2)) return;
        const a = smooth(far, far * 0.8, q.s) * smooth(-14, -4, q.s); if (a <= 0) return;
        if (own) {
          const b = 0.55 + 0.35 * kick;
          carAt(q.lane, q.s, 1, b, q.seed);
          for (const x of [-0.74, 0.74]) { this.addGlow(q.lane + x, 0.725, q.s - 0.06, 0.09, c[5], 1.35 * b * a, 0, 0.5, 0, 0.6); if (streak > 0.02) this.addLine(q.lane + x, 0.725, q.s, q.s - streak * 26, c[5], 0.55 * b * a, 0.05, 0, 0); }
        } else {
          carAt(q.lane, q.s, -1, 1, q.seed);
          for (const x of [-0.70, 0.70]) { this.addGlow(q.lane + x, 0.54, q.s - 4.5, 0.13, [1, 0.93, 0.8], 2.0 * a * smooth(1, 9, q.s), 0, 0.6, 0, 0.55); if (streak > 0.02) this.addLine(q.lane + x, 0.54, q.s - 4.5, q.s - 4.5 + streak * 46, [1, 0.9, 0.74], 0.75 * a, 0.06, 0, 0); }
        }
      });
    };
    move(this.ours, true); move(this.theirs, false);
    if (ribbons) {
      // long exposure: every lamp that ever passed, drawn as one line, and the music running along it
      const own = [[4.9, 0.72, 0.02], [5.9, 0.78, 0.10], [1.2, 0.70, 0.20], [2.5, 0.80, 0.28], [6.4, 1.1, 0.36], [3.2, 0.62, 0.42]], on = [[-1.2, 0.62, 0.34], [-2.4, 0.68, 0.44], [-4.8, 0.60, 0.54], [-6.0, 0.70, 0.64], [-3.3, 0.9, 0.74], [-6.6, 1.0, 0.82]];
      const w = d.lanes === 2 ? 0.52 : 1;
      for (const [u, h, p] of own) this.addLine(u * w, h, -8, far, c[5], 1.9, 0.055, p, 1, 2.6);
      for (const [u, h, p] of on) this.addLine(u * w, h, -8, far, [1, 0.88, 0.7], 1.7, 0.06, p, 1, 2.6);
    }
  }
  private steer = 0; private leadU = 1.8; private leadB = -1;

  private bridge(c: number[][], far: number) {
    const span = 420, top = 66, low = 7, i0 = Math.floor((this.s0 - 30) / span);
    const pitch = (s: number) => 0.03 + 0.85 * clamp(Math.log(Math.max(s, 8) / 8) / Math.log(480 / 8));
    for (let j = 0; j < 5; j++) {
      const a = (i0 + j) * span + 200 - this.s0; if (a > far) break;
      const lit = 0.25 + 0.75 * this.beatAt(Math.max(a, 0) / 240, 1) * this.react;
      for (const sd of [-1, 1]) {
        // a tower leg in three narrowing steps, washed with light from below
        this.addBox(sd * 10.4, a, -34, 24, 1.7, 2.4, 0.1, lit, 20, lit); this.addBox(sd * 10.2, a, 24, 48, 1.45, 2.0, 0.1, lit, 20, lit * 0.8); this.addBox(sd * 10.0, a, 48, top + 2, 1.2, 1.7, 0.1, lit, 20, lit * 0.6);
        if (a > -30) { const L = span; this.addLine(sd * 9.6, top, a, a + L, c[4], 0.55, 0.13, 0, 3, 1, sd * 9.6, top, top - low); if (j === 0) this.addLine(sd * 9.6, top, a - L, a, c[4], 0.55, 0.13, 0, 3, 1, sd * 9.6, top, top - low); }
        this.addGlow(sd * 10, top + 3.4, a, 0.4, c[5], 0.5 + 0.8 * Math.pow(0.5 + 0.5 * Math.sin(this.t * 1.5 + j), 2), 0, 1, 0, 0.5);
      }
      for (const [y, h] of [[17, 1.5], [43, 1.3], [top - 2, 1.6]]) this.addBox(0, a, y, y + h * 1.6, 10, 1.3, 0.1, lit, 20, lit);
    }
    // hangers: each one a string with its own pitch
    const g = 14, k0 = Math.ceil((this.s0 - 10) / g);
    for (let j = 0; j < 84; j++) {
      const sa = (k0 + j) * g, s = sa - this.s0, t = ((((sa - 200) % span) + span) % span) / span, y = top - (top - low) * 4 * t * (1 - t); if (s > far || y > top - 3) continue;
      const p = pitch(s), hit = this.hear.hitAt(p) * this.react, sp = this.hear.at(p) * this.react, mix = clamp(p * 1.1), col = [0, 1, 2].map((q) => c[4][q] + (c[2][q] - c[4][q]) * mix + (c[3][q] - c[4][q]) * hit * 0.4);
      for (const sd of [-1, 1]) {
        this.addLine(sd * 9.6, 0.7, s, s, col, 0.75, 0.045, p, 2, 1, sd * 9.6, y);
        this.addGlow(sd * 9.6, y + 0.2, s, 0.17, col, 0.8 + 1.0 * sp + 2.0 * hit, 0, 0.5, 1, 0.55);
      }
    }
  }
  private tunnelLines(c: number[][], far: number) {
    const N = 9, w = 8.55, h = 6.75;
    for (let i = 0; i < N; i++) for (const sd of i === N - 1 ? [1] : [-1, 1]) {
      const a = 0.10 + 0.90 * i / (N - 1), th = a * Math.PI / 2, u = sd * w * Math.pow(Math.max(Math.cos(th), 0), 0.62), y = h * Math.pow(Math.sin(th), 0.72), m = clamp((a - 0.1) * 1.2);
      const col = [0, 1, 2].map((q) => c[4][q] * (1 - m) + (c[2][q] * 0.55 + c[3][q] * 0.45) * m);
      this.addLine(i === N - 1 ? 0 : u, y, -10, far, col, 1.35, 0.05, 0.02 + 0.9 * a, 1, 2.6);
    }
    // an arch of lamps every so often gives the speed
    const gap = 24, i0 = Math.floor((this.s0 - 8) / gap);
    for (let j = 0; j * gap < far; j++) { const s = (i0 + j + 0.5) * gap - this.s0, wv = this.beatAt(Math.max(s, 0) / 220, 1) * this.react; for (const sd of [-1, 1]) this.addGlow(sd * 4.6, 6.15, s, 0.2, c[2], (0.7 + 2.0 * wv) * smooth(-7, 1, s), 0, 0.5, 1, 0.8); }
  }
  private town(c: number[][], water: number) {
    // villages across the bay, low lights in clusters, each a pitch
    for (let i = 0; i < 90; i++) {
      const cl = i % 3, a0 = [0.62, 0.98, 0.30][cl], a = a0 + (rnd(i, 70) + rnd(i, 71) - 1) * [0.20, 0.24, 0.10][cl], D = 1900 + 500 * rnd(i, 72), up = Math.pow(rnd(i, 73), 2) * 60 * (1 - Math.min(1, Math.abs(a - a0) * 5));
      const p = clamp(0.5 + (a - this.H0) * 0.62); this.addGlow(Math.sin(a) * D, water + 5 + up, Math.cos(a) * D, 1.7, rnd(i, 74) < 0.6 ? c[4] : c[2], 0.35 + 0.7 * rnd(i, 75) + 2.6 * this.hear.hitAt(p) * this.react, 1, 4, 0, 0.25);
    }
  }

  // ---------------------------------------------------------------- rain on the glass
  private rainDrops(f: Frame, amt: number) {
    const dt = f.dt, W = f.aspect;
    let n = 0;
    this.dropGap -= f.realDt;
    for (let k = 1; k < 62; k++) {
      this.dropWait[k] -= f.realDt;
      const h = this.hear.hit[k];
      if (h > 0.42 && this.dropWait[k] <= 0 && h >= this.hear.hit[k - 1] && h >= this.hear.hit[k + 1] && Math.random() < 0.5 + amt * 0.5) {
        this.dropWait[k] = 0.35;
        const q = this.drops.find((x) => !x.on); if (!q || this.dropGap > 0) break;
        const low = 1 - k / 63, r = (0.010 + 0.020 * low * low) * (0.75 + 0.5 * h) * Math.min(1, 0.55 + 0.45 * W), x = W * (0.03 + 0.94 * (k + Math.random() * 1.4 - 0.7) / 63), y = 0.24 + 0.70 * Math.random();
        if (this.drops.some((p) => p.on && Math.hypot(p.x - x, p.y - y) < (p.r + r) * 1.7)) continue;
        this.dropGap = 0.05;
        Object.assign(q, { on: true, x, y, r, v: 0, age: 0, life: 5 + 6 * Math.random(), seed: Math.random(), light: h, wob: Math.random() * 9 });
      }
    }
    for (const q of this.drops) {
      if (!q.on) continue;
      q.age += dt; q.light *= Math.exp(-f.realDt / 0.5);
      // it sits, then lets go: heavy drops sooner, in little runs
      const heavy = q.r / 0.024, go = smooth(1.2, 3.5, q.age * (0.5 + heavy));
      const want = go * heavy * (0.05 + 0.10 * Math.max(0, Math.sin(q.age * 1.9 + q.wob)));
      q.v += (want - q.v) * (1 - Math.exp(-dt / 0.25)); q.y -= q.v * dt; q.x += Math.sin(q.y * 60 + q.wob) * q.v * dt * 0.12;
      if (q.y < -0.06 || q.age > q.life + 5) { q.on = false; continue; }
      const born = q.age < 0.5 ? 1 - Math.exp(-q.age * 14) * Math.cos(q.age * 30) : 1, fade = smooth(0, 0.07, q.age) * smooth(q.life + 5, q.life + 3, q.age);
      const o = n++ * 8, A = this.dA; A[o] = q.x; A[o + 1] = q.y; A[o + 2] = q.r * born * (1 - 0.0 * go); A[o + 3] = 1.04 + 5.5 * q.v; A[o + 4] = fade * Math.min(1, amt * 2.5); A[o + 5] = q.seed; A[o + 6] = q.light * this.react; A[o + 7] = 0;
    }
    return n;
  }

  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, a = f.audio, k = clamp(Math.round(P.scene ?? 0), 0, 5), d = SCENES[k], c = this.pal.colors.map(lin), rest = f.rest ?? 0;
    if (!this.scene || !this.mirror) return;
    this.t += f.dt;
    this.hear.update(f); this.trail.push(this.hear, f.realDt);
    this.react = (0.35 + 1.3 * (P.react ?? 0.5)) * (1 - 0.4 * (P.rain ?? 0));
    const lively = 0.5 + f.shared.lively;
    this.kick = env(this.kick, a.kick * lively * (1 - rest), f.realDt, 0.03, 0.22); this.snap = env(this.snap, a.snap * lively * (1 - rest), f.realDt, 0.025, 0.2);
    this.beatAcc = Math.min(this.beatAcc + f.realDt * 60, 12);
    while (this.beatAcc >= 1) { this.beatAcc -= 1; this.beats.copyWithin(2, 0, BN * 2 - 2); this.beats[0] = this.kick; this.beats[1] = this.snap; }
    gl.bindTexture(gl.TEXTURE_2D, this.beatTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BN, 1, gl.RG, gl.FLOAT, this.beats);

    const far = (PN - PBACK - 3) * d.step, bend = (P.bends ?? 0.5) * 1.5;
    const want = (12 + 66 * (P.speed ?? 0.5)) * (0.74 + 0.6 * this.hear.energy) * (1 - 0.45 * rest);
    this.v = env(this.v, want, f.realDt, 1.6, 2.2);
    const go = this.v * f.dt * f.motion;
    this.s0 += go;
    this.lead = env(this.lead, 10.6 + 1.5 * Math.sin(this.t * 0.083) - 1.2 * this.hear.energy, f.realDt, 2.5, 2.5);
    this.layPath(d, bend);
    this.wx += Math.sin(this.H0) * go; this.wz -= Math.cos(this.H0) * go;

    // ---- the camera: just behind and above the car in front of us, looking down the road
    const lift = P.height ?? 0.25, eyeH = 1.35 + 5.2 * lift * lift + 1.6 * lift, look = 52;
    const eu = 1.8 - 0.35 * lift + 0.12 * Math.sin(this.t * 0.17);
    const eye = this.at(eu, eyeH, 0, d), to = this.at(eu * 0.55, 0, look, d);
    const zoom = P.zoom ?? 0.5, base = f.aspect >= 1.15 ? 50 : Math.min(74, 2 * Math.atan(Math.tan(27 * Math.PI / 180) / f.aspect) * 180 / Math.PI * 0.94);
    const fov = base * (1.28 - 0.56 * zoom) * Math.PI / 180;
    const yaw = Math.max(-1.1, Math.min(1.1, f.orbit.yaw * 0.6)), pit = clamp(-f.orbit.pitch * 0.35, -0.16, 0.32);
    const h = Math.atan2(to[0] - eye[0], -(to[2] - eye[2])) * 0.8 - yaw, p = Math.atan2(to[1] + eyeH * 0.9 - eye[1], look) * 0.75 + (k === S.tunnel ? 0.0 : 0.055) + pit;
    const curv = (this.heading(this.s0 + 14, d, bend) - this.heading(this.s0 - 2, d, bend)) / 16;
    this.roll = env(this.roll, clamp(curv * 11, -0.07, 0.07), f.realDt, 0.6, 0.6);
    const fw: V3 = [Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p)];
    const view = lookAt(eye, [eye[0] + fw[0], eye[1] + fw[1], eye[2] + fw[2]], [Math.sin(this.roll) * Math.cos(h), Math.cos(this.roll), Math.sin(this.roll) * Math.sin(h)]);
    this.vp = mul(perspective(fov, f.aspect, 0.25, 9000), view); this.eye = eye;
    this.right = [view[0], view[4], view[8]]; this.up = [view[1], view[5], view[9]]; this.fwd = [-view[2], -view[6], -view[10]];
    this.tan = [Math.tan(fov / 2) * f.aspect, Math.tan(fov / 2)]; this.px = 2 * Math.tan(fov / 2) / f.height;
    const az = Math.atan(this.tan[0]) * 1.05;

    // ---- set the scene
    this.nB = this.nT = this.nC = this.nG = this.nL = 0;
    if (this.sweepFor !== k) { this.sweep?.dispose(); this.sweep = sweepMesh(gl, profiles(k), far); this.sweepFor = k; }
    if (k === S.city) { this.city(0, c, false); this.skyline(-6, c, az, 1500, 380, 0.8); }
    if (k === S.high) { this.city(-18, c, true); this.skyline(-18, c, az, 1500, 330, 0.8); }
    if (k === S.bay) this.skyline(d.water, c, az, 1900, 520, 1);
    if (k === S.bridge) { this.skyline(d.water, c, az, 2300, 560, 1); this.bridge(c, far); }
    if (k === S.tunnel) this.tunnelLines(c, far);
    if (k === S.coast) this.town(c, d.water);
    if (d.lamps > 0) this.lampRow(d, k, c, far * 0.8);
    this.drive(f, d, k, c, Math.min(far * 0.9, 900));
    this.box.setInstances(this.bA, this.nB); this.lamp.setInstances(this.tA, this.nT); this.car.setInstances(this.cA, this.nC); this.glow.setInstances(this.gA, this.nG); this.line.setInstances(this.lA, this.nL);

    const cityAz = -0.12 - this.H0, glowDir: V3 = [Math.sin(cityAz), 0, -Math.cos(cityAz)];
    const moon = d.moon && d.moonSize ? norm([Math.sin(d.moon[0] - this.H0 * 0.35), d.moon[1], -Math.cos(d.moon[0] - this.H0 * 0.35)]) : ([0, 1, 0] as V3);
    const wet = P.wet ?? 0.7, rain = P.rain ?? 0;
    const air = (q: Program) => q.v3('uNight', c[0]).v3('uHaze', c[1]).v3('uWin', c[2]).v3('uNeon', c[3]).v3('uLamp', c[4]).v3('uTail', c[5]).f('uFog', d.fog * (0.6 + 0.8 * (P.haze ?? 0.5))).f('uSeaFog', d.sea * (0.6 + 0.8 * (P.haze ?? 0.5))).v3('uGlow', glowDir);
    const cam = (q: Program, flip: number) => { q.use(); setM4(gl, q.loc('uVP'), this.vp); const l = q.loc('uPath[0]'); if (l) gl.uniform4fv(l, this.path); air(q); return q.f('uStep', d.step).f('uFlip', flip).f('uWater', d.water).f('uRot', Math.cos(this.H0), Math.sin(this.H0)).v3('uEye', this.eye).f('uPx', this.px).f('uTime', this.t).f('uReact', this.react).f('uS0b', this.s0); };
    const mus = (q: Program) => q.tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head).tex('uBeat', this.beatTex);
    const solids = (flip: number) => {
      if (this.nB) { mus(cam(this.pBox, flip)).f('uDens', P.windows === undefined ? 1 : 0.25 + 1.5 * P.windows); this.box.draw(this.nB); }
      if (this.nC) { cam(this.pCar, flip).f('uLampGap', d.gap).f('uLampU', d.lampU).f('uLampOn', d.lamps || (k === S.tunnel ? 0.6 : 0.15)).f('uTunnel', k === S.tunnel ? 1 : 0); this.car.draw(this.nC); }
    };
    const lights = (flip: number) => {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      const fogV = d.fog * (0.5 + 0.7 * (P.haze ?? 0.5));
      if (this.nL) { mus(cam(this.pLine, flip)).f('uFogV', fogV); this.line.draw(this.nL, gl.TRIANGLE_STRIP); }
      if (this.nG) { cam(this.pGlow, flip).f('uFogV', fogV).f('uBokeh', flip < 0 ? 0 : 0.055).v3('uRight', this.right).v3('uUp', this.up); this.glow.draw(this.nG, gl.TRIANGLE_STRIP); }
      gl.depthMask(true); gl.disable(gl.BLEND);
    };

    // ---- the mirror world, smeared into streaks
    this.mirror.begin(0, 0, 0, 0); solids(-1); lights(-1); this.mirror.end();
    const smear = (src: WebGLTexture, to: Target, x: number, y: number) => { this.pSmear.use().tex('uSrc', src).f('uDir', x, y); blit(gl, to); };
    smear(this.mirror.tex, this.sm1!, 0, 0.035); smear(this.sm1!.tex, this.smT!, 0.0035 / f.aspect, 0.10); smear(this.smT!.tex, this.sm2!, 0, 0.17);

    // ---- the picture
    this.scene.begin(0, 0, 0, 1);
    gl.disable(gl.DEPTH_TEST);
    air(this.pSky.use()).v3('uRight', this.right).v3('uUp', this.up).v3('uFwd', this.fwd).f('uTan', ...this.tan).f('uTime', this.t).f('uStars', d.stars).f('uClouds', d.clouds).f('uMoon', moon[0], moon[1], moon[2], d.moonSize).f('uMoonGlow', 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);
    if (d.water > -39) {
      mus(cam(this.pWater, 1)).tex('uSmear', this.sm1!.tex).tex('uSmear2', this.sm2!.tex).f('uRes', this.scene.w, this.scene.h).f('uOff', this.wx, this.wz).f('uRot2', Math.cos(this.H0), Math.sin(this.H0)).f('uAz', az).f('uMoon', moon[0], moon[1], moon[2], d.moonSize);
      this.water.draw();
    }
    solids(1);
    mus(cam(this.pSweep, 1)).tex('uSmear', this.sm1!.tex).tex('uSmear2', this.sm2!.tex).tex('uMirror', this.mirror.tex).f('uRes', this.scene.w, this.scene.h).f('uS0', this.s0).f('uCliff', 0.8)
      .f('uWet', 0.12 + 0.95 * wet).f('uHalf', d.half).f('uLampU', d.lampU).f('uLampOn', d.lamps).f('uLampGap', d.gap).f('uTunnel', k === S.tunnel ? 1 : 0).f('uSingle', d.lanes === 2 ? 1 : 0)
      .f('uLead', this.leadU, this.lead, Math.max(0, this.leadB), this.leadB >= 0 ? 1 : 0);
    this.sweep!.draw();
    if (this.nT) { cam(this.pTube, 1); this.lamp.draw(this.nT); }
    lights(1);
    this.scene.end();

    // ---- develop it, behind a wet windshield if it rains
    if (rain > 0.001) {
      this.pLens.use().tex('uSrc', this.scene.tex).f('uAspect', f.aspect).f('uR', 0.012 + 0.012 * rain); blit(gl, this.lensIn!);
      this.pLens.use().tex('uSrc', this.lensIn!.tex).f('uAspect', f.aspect).f('uR', 0.005); blit(gl, this.lens!);
    }
    this.pFinal.use().tex('uScene', this.scene.tex).tex('uLens', rain > 0.001 ? this.lens!.tex : this.scene.tex).f('uRain', rain).f('uAspect', f.aspect).f('uTime', this.t);
    blit(gl, out);
    if (rain > 0.001) {
      const n = this.rainDrops(f, rain);
      if (n) {
        this.drop.setInstances(this.dA, n);
        this.pDrop.use().tex('uLens', this.lensIn!.tex).f('uAspect', f.aspect).v3('uNeon', c[3]).v3('uWin', c[2]);
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); this.drop.draw(n, gl.TRIANGLE_STRIP); gl.disable(gl.BLEND);
      }
    }
  }
  dispose() {
    this.free(); this.trail.dispose(); this.ctx.gl.deleteTexture(this.beatTex);
    for (const m of [this.box, this.lamp, this.car, this.line, this.glow, this.water, this.drop, this.sweep]) m?.dispose();
  }
}

export const nightdrive: ArtworkDef = {
  id: 'nightdrive',
  name: 'Night Drive',
  collection: 'Landscape',
  blurb: 'A drive through the city at night. Every building has a pitch and fills with light from the street up, bass runs out along the wet road, and snares run along the lamps.',
  palettes,
  roles: ['Night', 'Haze', 'Windows', 'Signs', 'Street lamps', 'Tail lights'],
  tint: 4,
  controls: [
    { id: 'scene', label: 'Place', hint: 'Where the road leads', min: 0, max: 5, step: 1, default: 0, hidden: true },
    { id: 'lapse', label: 'Long exposure', hint: 'Cars become lines of light', min: 0, max: 1, step: 1, default: 0, hidden: true },
    { id: 'react', label: 'Reaction', hint: 'How strongly the lights answer the music', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'speed', label: 'Speed', hint: 'How fast you drive', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'traffic', label: 'Traffic', hint: 'How many other cars are out', min: 0, max: 1, step: 0.01, default: 0.6, when: (p) => (p.lapse ?? 0) < 0.5 },
    { id: 'wet', label: 'Wet road', hint: 'From dry asphalt to a mirror after rain', min: 0, max: 1, step: 0.01, default: 0.7 },
    { id: 'streaks', label: 'Light streaks', hint: 'How long the car lights smear, like a slow shutter', min: 0, max: 1, step: 0.01, default: 0.25, when: (p) => (p.lapse ?? 0) < 0.5 },
    { id: 'rain', label: 'Rain on glass', hint: 'Look through a wet windshield. Struck notes land as drops, low on the left and high on the right', min: 0, max: 1, step: 0.01, default: 0 },
    { id: 'bends', label: 'Curves', hint: 'How much the road winds', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
    { id: 'height', label: 'Height', hint: 'From the driver’s seat to a camera above the road', min: 0, max: 1, step: 0.01, default: 0.25, group: 'camera' },
    { id: 'zoom', label: 'Zoom', hint: 'From a wide lens to a long one', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.05, bloom: 0.12, vignette: 0.22, lift: [0.004, 0.004, 0.007], gain: [1, 0.99, 0.97], gamma: 1, saturation: 0.98 },
  ambientFps: 30,
  draggable: true,
  create: (ctx) => new NightDrive(ctx),
  variants: [
    { name: 'Downtown', params: { scene: 0 }, palette: 'sodium' },
    { name: 'Expressway', params: { scene: 1, bends: 0.7, height: 0.4 }, palette: 'neon' },
    { name: 'Across the Bay', params: { scene: 2, height: 0.4 }, palette: 'teal' },
    { name: 'The Bridge', params: { scene: 3, height: 0.6 }, palette: 'harbor' },
    { name: 'Tunnel', params: { scene: 4 }, palette: 'neon' },
    { name: 'Coast Road', params: { scene: 5 }, palette: 'harbor' },
    { name: 'Rain on Glass', params: { scene: 0, rain: 0.8 }, palette: 'sodium' },
    { name: 'Long Exposure', params: { scene: 1, lapse: 1, height: 0.7 }, palette: 'dusk' },
  ],
};
