// Tools for drawing objects the way a product photographer would light them:
// lathed, extruded and swept shapes with exact normals on every bevel, and GLSL
// for soft area lights at real positions (their reflections slide over metal and
// glass as the camera moves), brushed metal, and shadows that soften with height.

import { type V3 } from './solid';

/** A profile point: distance outward, height, and the outward normal there. */
export interface PP { o: number; y: number; no: number; ny: number }

/**
 * Turn corner points [outward, height, bevel radius] into a profile whose bevels are true arcs.
 * Walk from the top centre outward and down; the normal points to the left of the walk.
 */
export function profile(pts: [number, number, number?][], steps = 6): PP[] {
  const out: PP[] = [];
  const dir = (i: number): [number, number] => { const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
  const n = pts.length;
  let d = dir(0);
  out.push({ o: pts[0][0], y: pts[0][1], no: -d[1], ny: d[0] });
  for (let i = 1; i < n - 1; i++) {
    const e = dir(i), [x, y, rr = 0] = pts[i];
    const turn = Math.acos(Math.min(1, Math.max(-1, d[0] * e[0] + d[1] * e[1])));
    if (rr <= 0 || turn < 0.02) {
      out.push({ o: x, y, no: -d[1], ny: d[0] }, { o: x, y, no: -e[1], ny: e[0] });
    } else {
      const l0 = Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]), l1 = Math.hypot(pts[i + 1][0] - x, pts[i + 1][1] - y);
      const t = Math.min(rr * Math.tan(turn / 2), l0 * 0.499, l1 * 0.499), r = t / Math.tan(turn / 2);
      const side = d[0] * e[1] - d[1] * e[0] > 0 ? 1 : -1;   // left turn: the centre lies left
      const ax = x - d[0] * t, ay = y - d[1] * t, cx = ax - d[1] * r * side, cy = ay + d[0] * r * side;
      const m = Math.max(2, Math.ceil(steps * turn / 1.2));
      for (let k = 0; k <= m; k++) {
        const a = side * turn * k / m, c = Math.cos(a), s = Math.sin(a);
        const nx = -d[1] * c - d[0] * s, ny = d[0] * c - d[1] * s;   // the left normal, turned
        out.push({ o: cx - nx * r * side, y: cy - ny * r * side, no: nx, ny });
      }
    }
    d = e;
  }
  out.push({ o: pts[n - 1][0], y: pts[n - 1][1], no: -d[1], ny: d[0] });
  return out;
}

/** An outline seen from above: position and outward normal. */
export interface OP { x: number; z: number; nx: number; nz: number }
export function circlePlan(segs: number): OP[] {
  const o: OP[] = [];
  for (let i = 0; i <= segs; i++) { const a = i / segs * Math.PI * 2; o.push({ x: 0, z: 0, nx: Math.cos(a), nz: Math.sin(a) }); }
  return o;
}
export function rectPlan(w: number, d: number, r: number, steps = 10): OP[] {
  const o: OP[] = [], hw = w / 2 - r, hd = d / 2 - r;
  for (let c = 0; c < 4; c++) {
    const cx = c === 0 || c === 3 ? hw : -hw, cz = c < 2 ? hd : -hd;
    for (let i = 0; i <= steps; i++) { const a = (c + i / steps) * Math.PI / 2; o.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) }); }
  }
  o.push({ ...o[0] });
  return o;
}

export type Xf = (p: V3, isNormal: boolean) => V3;
/** Turn about x, then y, then z, then move. */
export function place(at: V3, rx = 0, ry = 0, rz = 0): Xf {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  return (p, isN) => {
    let [x, y, z] = p, t = y * cx - z * sx; z = y * sx + z * cx; y = t;
    t = x * cy + z * sy; z = -x * sy + z * cy; x = t;
    t = x * cz - y * sz; y = x * sz + y * cz; x = t;
    return isN ? [x, y, z] : [x + at[0], y + at[1], z + at[2]];
  };
}

/** Collects triangles: position, normal, (u, v, material). Layout for Mesh: [3, 3, 3]. */
export class Geo {
  v: number[] = [];
  idx: number[] = [];
  static readonly LAYOUT = [3, 3, 3];
  private vert(p: V3, n: V3, u: number, w: number, mat: number, xf?: Xf) {
    if (xf) { p = xf(p, false); n = xf(n, true); }
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    this.v.push(p[0], p[1], p[2], n[0] / l, n[1] / l, n[2] / l, u, w, mat);
    return this.v.length / 9 - 1;
  }
  /** Sweep a profile round an outline. `cap` closes the first (top) and last (bottom) rings of a non-lathed shape. */
  extrude(plan: OP[], prof: PP[], mat: number, xf?: Xf, cap = true) {
    const m = prof.length, n = plan.length, base = this.v.length / 9;
    let len = 0;
    for (let j = 0; j < m; j++) {
      const p = prof[j];
      if (j) len += Math.hypot(p.o - prof[j - 1].o, p.y - prof[j - 1].y);
      for (let i = 0; i < n; i++) {
        const q = plan[i];
        this.vert([q.x + q.nx * p.o, p.y, q.z + q.nz * p.o], [q.nx * p.no, p.ny, q.nz * p.no], i / (n - 1), len, mat, xf);
      }
    }
    for (let j = 0; j < m - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = base + j * n + i, b = a + 1, c = a + n, d = c + 1;
      this.idx.push(a, b, c, b, d, c);
    }
    if (cap) for (const j of [0, m - 1]) {
      const p = prof[j], up = j === 0 ? 1 : -1, r0 = Math.abs(p.o) < 1e-6 && Math.abs(plan[0].x) < 1e-6 && Math.abs(plan[0].z) < 1e-6;
      if (r0) continue;
      const b0 = this.v.length / 9;
      this.vert([0, p.y, 0], [0, up, 0], 0, 0, mat, xf);
      for (const q of plan) this.vert([q.x + q.nx * p.o, p.y, q.z + q.nz * p.o], [0, up, 0], 0, 0, mat, xf);
      for (let i = 1; i < n; i++) this.idx.push(b0, b0 + i, b0 + i + 1);
    }
    return this;
  }
  lathe(prof: PP[], mat: number, xf?: Xf, segs = 48, cap = false) { return this.extrude(circlePlan(segs), prof, mat, xf, cap); }
  /** A box with rounded corners (rc, seen from above) and bevelled edges (rb), centred on x and z, its top at y = h. */
  box(w: number, h: number, d: number, rc: number, rb: number, mat: number, xf?: Xf) {
    const b = Math.min(rb, rc * 0.98, h * 0.49);
    return this.extrude(rectPlan(w, d, rc, 8), profile([[-rc * 0.99, h], [0, h, b], [0, 0, b], [-rc * 0.99, 0]], 5), mat, xf);
  }
  /** A round bar along a path; `rad` may change along it (0..1). Ends are domed. */
  tube(path: V3[], rad: number | ((t: number) => number), mat: number, segs = 20, xf?: Xf) {
    const n = path.length, R = typeof rad === 'number' ? () => rad : rad;
    const tan = path.map((_, i): V3 => { const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)], d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l, d[2] / l]; });
    // a frame carried along the path, so the bar never twists
    let u: V3 = Math.abs(tan[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const rings: { c: V3; t: V3; r: number; ns: number }[] = [];
    const dome = 4;
    for (let k = 0; k < dome; k++) { const a = Math.PI / 2 * k / dome, r = R(0); rings.push({ c: path[0].map((v, i) => v - tan[0][i] * r * Math.cos(a)) as V3, t: tan[0], r: r * Math.sin(a), ns: -Math.cos(a) }); }
    for (let i = 0; i < n; i++) rings.push({ c: path[i], t: tan[i], r: R(i / (n - 1)), ns: 0 });
    for (let k = dome - 1; k >= 0; k--) { const a = Math.PI / 2 * k / dome, r = R(1); rings.push({ c: path[n - 1].map((v, i) => v + tan[n - 1][i] * r * Math.cos(a)) as V3, t: tan[n - 1], r: r * Math.sin(a), ns: Math.cos(a) }); }
    const base = this.v.length / 9;
    rings.forEach((g, j) => {
      const d = u[0] * g.t[0] + u[1] * g.t[1] + u[2] * g.t[2];
      u = [u[0] - g.t[0] * d, u[1] - g.t[1] * d, u[2] - g.t[2] * d];
      const l = Math.hypot(...u) || 1; u = [u[0] / l, u[1] / l, u[2] / l];
      const w: V3 = [g.t[1] * u[2] - g.t[2] * u[1], g.t[2] * u[0] - g.t[0] * u[2], g.t[0] * u[1] - g.t[1] * u[0]];
      const cn = Math.sqrt(1 - g.ns * g.ns);
      for (let i = 0; i <= segs; i++) {
        const a = i / segs * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), nn: V3 = [u[0] * c + w[0] * s, u[1] * c + w[1] * s, u[2] * c + w[2] * s];
        this.vert([g.c[0] + nn[0] * g.r, g.c[1] + nn[1] * g.r, g.c[2] + nn[2] * g.r], [nn[0] * cn + g.t[0] * g.ns, nn[1] * cn + g.t[1] * g.ns, nn[2] * cn + g.t[2] * g.ns], i / segs, j, mat, xf);
      }
    });
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < segs; i++) { const a = base + j * (segs + 1) + i, b = a + 1, c = a + segs + 1, e = c + 1; this.idx.push(a, b, c, b, e, c); }
    return this;
  }
  get verts() { return new Float32Array(this.v); }
  get index() { return new Uint32Array(this.idx); }
}

/** Points along a cubic Bezier. */
export function bezier(a: V3, b: V3, c: V3, d: V3, n: number): V3[] {
  const o: V3[] = [];
  for (let i = 0; i <= n; i++) { const t = i / n, s = 1 - t; o.push([0, 1, 2].map((k) => s * s * s * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t * t * t * d[k]) as V3); }
  return o;
}

/** Vertex shader for a Geo, with a model matrix that only turns and moves. */
export const GEO_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP;
layout(location=1) in vec3 aN;
layout(location=2) in vec3 aU;
uniform mat4 uVP, uM;
out vec3 vP, vN, vL;
out vec3 vU;
void main() {
  vec4 w = uM * vec4(aP, 1.0);
  vP = w.xyz; vN = mat3(uM) * aN; vL = aP; vU = aU;
  gl_Position = uVP * w;
}`;

/** Inputs to match GEO_VERT; goes in place of the prelude's vUv. */
export const GEO_IN = 'in vec3 vP, vN, vL;\nin vec3 vU;';

/**
 * Two rectangular soft lights and a dim room.
 * Uniforms: uEye, uKey[4] and uRim[4] = centre, half-width vector, half-height vector, colour; uSky, uGround.
 */
export const LIGHT_GLSL = `
uniform vec3 uEye, uSky, uGround;
uniform vec3 uKey[4];
uniform vec3 uRim[4];
// how much of a soft rectangular light a reflected ray sees; rougher surfaces see it blurred and dimmer
float softRect(vec3 P, vec3 R, vec3 c, vec3 u, vec3 v, float rough) {
  vec3 n = normalize(cross(u, v));
  if (dot(P - c, n) < 0.0) n = -n;
  float dn = -dot(R, n);
  float t = dot(P - c, n) / max(dn, 0.02);
  vec3 h = P + R * t - c;
  float uu = dot(u, u), vv = dot(v, v), spread = rough * t * 1.1;
  float wu = 0.10 + spread / sqrt(uu), wv = 0.10 + spread / sqrt(vv);
  float a = abs(dot(h, u)) / uu, b = abs(dot(h, v)) / vv;
  float s = smoothstep(1.0 + wu, 1.0 - min(wu, 1.0), a) * smoothstep(1.0 + wv, 1.0 - min(wv, 1.0), b);
  return s * smoothstep(0.0, 0.12, dn) / ((1.0 + wu * 0.8) * (1.0 + wv * 0.8));
}
vec3 room(vec3 R, float rough) { return mix(uGround, uSky, smoothstep(-0.06 - rough, 0.22 + rough * 1.3, R.y)); }
vec3 reflected(vec3 P, vec3 R, float rough) {
  return room(R, rough) + uKey[3] * softRect(P, R, uKey[0], uKey[1], uKey[2], rough) + uRim[3] * softRect(P, R, uRim[0], uRim[1], uRim[2], rough);
}
// light arriving on a matte surface; sh dims the key light (shadow)
vec3 lit(vec3 P, vec3 N, float sh) {
  vec3 l = uKey[0] - P; float d2 = dot(l, l); l /= sqrt(d2);
  vec3 r = uRim[0] - P; float e2 = dot(r, r); r /= sqrt(e2);
  float area = 4.0 * length(uKey[1]) * length(uKey[2]), are2 = 4.0 * length(uRim[1]) * length(uRim[2]);
  return room(N, 0.6) * 0.9
    + uKey[3] * sh * area / (d2 + area) * max(0.0, (dot(N, l) + 0.12) / 1.12) * 0.32
    + uRim[3] * are2 / (e2 + are2) * max(0.0, (dot(N, r) + 0.2) / 1.2) * 0.32;
}
// highlight on a surface of fine parallel lines (T runs along them): narrow along T, wide across
float lines(vec3 P, vec3 N, vec3 V, vec3 T, vec3 Lp, float along, float across) {
  vec3 L = normalize(Lp - P), H = normalize(L + V), B = normalize(cross(N, T));
  float hn = max(dot(H, N), 0.05), a = dot(H, T) / (hn * along), b = dot(H, B) / (hn * across);
  return exp(-a * a - b * b) * smoothstep(-0.02, 0.2, dot(N, L));
}
// closest approach of a ray to a segment: (distance, how far along the ray)
vec2 raySeg(vec3 ro, vec3 rd, vec3 a, vec3 b) {
  vec3 ba = b - a, oa = ro - a;
  float bb = dot(ba, ba), br = dot(ba, rd), bo = dot(ba, oa), ro2 = dot(rd, oa);
  float s = clamp((bo - ro2 * br) / max(bb - br * br, 1e-5), 0.0, 1.0);
  vec3 q = a + ba * s;
  float t = max(dot(q - ro, rd), 0.0);
  return vec2(length(ro + rd * t - q), t);
}
`;

/** Generic surfaces: uMatA[i] = colour, roughness; uMatB[i] = metal 0..1, coat (gloss) 0..1. */
export const MATERIAL_GLSL = `
uniform vec4 uMatA[8];
uniform vec2 uMatB[8];
vec3 surface(vec3 P, vec3 N, vec3 V, vec3 base, float rough, float metal, float coat, float sh) {
  float nv = max(dot(N, V), 0.0);
  vec3 R = reflect(-V, N);
  float fr = pow(1.0 - nv, 5.0);
  vec3 env = reflected(P, R, rough);
  vec3 f0 = mix(vec3(0.04 * coat), base, metal);
  return base * (1.0 - metal) * lit(P, N, sh) + env * (f0 + (max(vec3(1.0 - rough), f0) - f0) * fr * mix(coat, 1.0, metal)) * mix(1.0, sh, 0.5);
}
`;
