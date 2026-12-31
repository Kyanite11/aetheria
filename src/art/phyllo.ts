// Sunflower: phyllotaxis, the golden-angle spiral every flower head is built on.
//
// Seed number k (0 = just born) sits at distance c·√k and turns by the golden angle
// from the one before it. New ones are born in the center and everything moves
// outward for ever. The music starts in the center too and runs outward through the
// flower as a wave: bass toward the bottom, treble toward the top (mirrored), so a
// note is an arc of raised, lit seeds you can follow to the rim. When the angle
// drifts by thousandths of a degree the spirals regroup.
//
// Real instanced meshes with multisampled edges and a soft shadow map.

import { PRELUDE, blit, type GL, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { Hear, Trail, TRAIL_GLSL } from './lib/hear';
import { Mesh, SmoothTarget, add, lookAt, mul, norm, perspective, scale, setM4, type V3 } from './lib/solid';

const GOLD = Math.PI * (3 - Math.sqrt(5));

// kind: 0 seed, 1 bead, 2 petal, 3 leaf (thick, succulent), 4 scale (cone), 5 print
const VERT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location=0) in vec2 aP;                 // blob: radius 0..1, angle; petal: across -1..1, along 0..1
layout(location=1) in float aK;                // instance: seed number
uniform highp int uZero_;
${TRAIL_GLSL}
uniform mat4 uVP, uLightVP;
uniform int uKind, uRay;
uniform float uFlat;                           // 1 for the picture, 0 for the shadow map
uniform float uFrac, uBase, uPhase, uAngle, uC, uCurv, uN, uWave, uReach, uSize, uOpen, uFirst;
uniform vec3 uC1, uC2, uC3;
out vec3 vN, vW, vCol, vAcc;
out vec4 vS;
out vec4 vM;                                   // local coords, energy, along the disc
float h11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec3 ramp(float x) { return x < 0.5 ? mix(uC1, uC2, smoothstep(0.0, 1.0, x * 2.0)) : mix(uC2, uC3, smoothstep(0.0, 1.0, x * 2.0 - 1.0)); }

// the element in its own frame: x across, y outward along the disc, z up
vec3 shape(vec2 q, float open, float e, float r1, float r2) {
  if (uKind <= 1 || uKind == 5) {
    float b = q.x * (uKind == 1 ? 2.5 : 1.75), a = q.y;
    float s = sin(b), taper = uKind == 1 ? 0.0 : 0.3;
    // a seed: narrow toward the center, full toward the rim
    float yy = -cos(a) * s;
    vec3 p = vec3(sin(a) * s * (1.0 + taper * yy) * (uKind == 1 ? 1.0 : 0.78), yy * (uKind == 1 ? 1.0 : 1.12), cos(b) * (uKind == 1 ? 1.0 : 0.72));
    return p;
  }
  float u = q.x, v = q.y;
  float L, W, lift, curl, cup, sharp;
  if (uRay == 1) { L = 5.3; W = 0.8; lift = 0.42 - 0.36 * r1; curl = 0.25 + 0.5 * r2; cup = 0.5; sharp = 0.95; }
  else if (uKind == 2) { L = 3.5; W = 0.98; lift = mix(0.95, 0.42, open); curl = mix(-1.7, 0.62, open); cup = mix(0.75, 0.42, open); sharp = 0.62; }
  else if (uKind == 3) { L = 3.0; W = 1.15; lift = mix(0.6, 0.34, open); curl = mix(-0.45, -0.6, open); cup = 0.36; L *= mix(0.8, 1.0, open); W *= mix(1.25, 1.0, open); sharp = 0.78; }
  else { L = 2.5; W = 1.16; lift = mix(1.1, 0.5, open); curl = mix(-0.5, 0.45, open); cup = 0.2; sharp = 0.55; }
  lift += 0.32 * e;
  // outline: narrow foot, widest beyond the middle, a soft point
  float w = pow(max(sin(3.14159 * pow(v, uKind == 2 ? 1.18 : 1.35) * 0.985 + 0.02), 0.0), sharp) * W;
  if (uKind == 4) w = W * smoothstep(-0.12, 0.35, v) * pow(max(1.0 - pow(v, 5.0), 0.0), 0.6);
  // bend along the length: an arc of constant curvature
  float c = abs(curl) < 0.02 ? 0.02 : curl, a1 = lift - c * v;
  float y = L * (sin(lift) - sin(a1)) / c, z = L * (cos(a1) - cos(lift)) / c;
  vec3 up = vec3(0.0, -sin(a1), cos(a1));
  float hollow = uKind == 3 ? -cup * (1.0 - u * u) * -1.0 : cup * u * u;
  vec3 p = vec3(u * w, y, z) + up * hollow * w;
  if (uKind == 2) p += up * 0.05 * sin(v * 5.0 + r1 * 6.28) * u * w;
  p.x += (r2 - 0.5) * 0.22 * v * v;
  return p;
}
// position on the flower (a plane, a dome or a globe) and the outward and up directions there
void place(float s, float th, out vec3 o, out vec3 out_, out vec3 up) {
  vec3 d = vec3(sin(th), 0.0, cos(th));
  if (uCurv < 0.01) { o = d * s; out_ = d; up = vec3(0.0, 1.0, 0.0); return; }
  float ph = 2.0 * asin(clamp(s * uCurv * 0.5, 0.0, 0.985));
  o = d * sin(ph) / uCurv - vec3(0.0, (1.0 - cos(ph)) / uCurv, 0.0);
  out_ = d * cos(ph) - vec3(0.0, sin(ph), 0.0);
  up = d * sin(ph) + vec3(0.0, cos(ph), 0.0);
}
void main() {
  if (uRay == 2) {
    // what everything grows on, so no gap shows through
    float R = uC * sqrt(uN), S = aP.x * R * 0.93; vec3 bo, bd, bu;
    place(S, aP.y, bo, bd, bu);
    vN = bu; vW = bo - bu * uC * 0.7; vM = vec4(aP, 0.0, aP.x); vS = uLightVP * vec4(vW, 1.0); vCol = mix(uC1, uC2, aP.x) * 0.16; vAcc = vec3(0.0, 0.0, 1.0);
    gl_Position = uVP * vec4(vW, 1.0);
    if ((uKind == 2 || uKind == 3) && uFlat > 0.5) gl_Position.z = 0.995 * gl_Position.w;
    return;
  }
  float k = aK + uFrac + uFirst;
  float id = uBase - aK - uFirst, r1 = h11(mod(id, 1024.0) + 0.5), r2 = h11(mod(id, 1024.0) + 77.5);
  float s = uC * sqrt(max(k, 0.0)), rim = uC * sqrt(uN), t = clamp(s / rim, 0.0, 1.0);
  float th = uPhase - k * uAngle;
  float sR = s;
  if (uRay == 1) { sR = rim * (0.985 - 0.035 * r1); t = 1.0; }
  // which way it points decides the pitch: bottom = bass, top = treble, mirrored
  float a = abs(mod(th + 3.14159265, 6.2831853) - 3.14159265) / 3.14159265;
  if (uKind == 5) { float b = mod(th + 1.1 * t, 2.0943951) / 2.0943951; a = 1.0 - abs(2.0 * b - 1.0); } // the print: three leaves of the same music
  vec2 m = trail(a, t * uWave + (uRay == 1 ? r1 * 0.9 : 0.0));
  float near = smoothstep(0.0, 0.12, t);
  float e = (m.x * 0.7 + m.y * 0.8) * mix(0.6, 1.0, near) * (1.0 - 0.3 * t) * (uRay == 1 ? 0.5 : 1.0);
  // born small and closed, gone by shrinking into the dark
  bool blobby = uKind <= 1 || uKind == 5;
  float grow = blobby ? 0.66 + 0.34 * smoothstep(0.0, uN * 0.4, k) : 0.72 + 0.28 * smoothstep(0.0, uN * 0.45, k);
  grow *= smoothstep(-0.5, 5.0, k);
  float leave = 1.0 - smoothstep(uN * 0.86, uN, k);
  if (uRay == 1) { float j = k - uN; leave = smoothstep(0.0, 14.0, j) * (1.0 - smoothstep(uFirstRay(), uFirstRay() + 14.0, j)); grow = 1.0; }
  float open = clamp(mix(smoothstep(0.02, 0.85, t), 1.0, uRay == 1 ? 1.0 : 0.0) + (uOpen - 0.5) * 1.1 + 0.25 * e, 0.0, 1.25);
  float size = uC * uSize * grow * leave * (1.0 + 0.32 * e * uReach * 1.6) * (0.96 + 0.08 * r1);
  if (uKind == 5) size *= 0.62 + 0.75 * e;
  if (uRay == 1) size = rim * (0.118 + 0.03 * r1) * leave * (0.92 + 0.16 * r2) * (1.0 + 0.3 * e);
  vec3 o, dir, up;
  place(sR, th, o, dir, up);
  vec3 side = cross(up, dir);
  vec2 q = aP;
  vec3 p = shape(q, open, e, r1, r2);
  // normal by differences
  vec2 h = uKind <= 1 || uKind == 5 ? vec2(0.04, 0.06) : vec2(0.06, 0.03);
  vec2 q0 = uKind <= 1 || uKind == 5 ? vec2(max(q.x, 0.05), q.y) : vec2(q.x, clamp(q.y, 0.04, 0.95));
  vec3 du = shape(q0 + vec2(h.x, 0.0), open, e, r1, r2) - shape(q0 - vec2(h.x, 0.0), open, e, r1, r2);
  vec3 dv = shape(q0 + vec2(0.0, h.y), open, e, r1, r2) - shape(q0 - vec2(0.0, h.y), open, e, r1, r2);
  vec3 n = normalize(cross(du, dv) + vec3(0.0, 0.0, 1e-5));
  if (uKind <= 1 || uKind == 5) { if (dot(n, p) < 0.0) n = -n; } else if (n.z < 0.0) n = -n;
  float lift = uC * uReach * 3.4 * e * mix(0.35, 1.0, near) - uC * 1.6 * (1.0 - leave) * (uRay == 1 ? 0.35 : 1.0);
  if (uKind == 5) { lift = 0.0; p.z *= 0.02; }
  if (uRay == 1) lift = uC * (-0.6 - 0.5 * r1 + 1.2 * e);
  vec3 w = o + up * lift + (side * p.x + dir * p.y + up * p.z) * size;
  vN = side * n.x + dir * n.y + up * n.z;
  vW = w;
  // petals lie on each other like shingles, the inner one always on top: ordered by age, so none cuts through its neighbor
  float layer = -1.0;
  if (uRay == 1) layer = 0.9 + 0.08 * r1;
  else if (uKind == 2 || uKind == 3) layer = 0.05 + 0.8 * clamp(k / (uN + 1.0), 0.0, 1.0) + 0.0002 * (1.0 - q.y);
  vM = vec4(q, clamp(e, 0.0, 1.4), t);
  vS = uLightVP * vec4(w, 1.0);
  vCol = uRay == 1 ? uC3 : ramp(clamp(t * (uRayN > 0.0 ? 0.7 : 1.02) + (r1 - 0.5) * 0.12, 0.0, 1.0));
  vAcc = vec3(m.y, r1, leave);
  gl_Position = uVP * vec4(w, 1.0);
  if (layer > 0.0 && uFlat > 0.5) gl_Position.z = layer * gl_Position.w;
}`;
const FRAG = PRELUDE.replace('in vec2 vUv;', 'in vec3 vN, vW, vCol, vAcc; in vec4 vS, vM;') + `
uniform highp sampler2DShadow uShadow;
uniform vec3 uEye, uLight, uBg, uAcc;
uniform int uKind, uRay;
uniform float uGlow, uGlass, uShadowOn, uTexel, uHaze;
float shade() {
  vec3 s = vS.xyz * 0.5 + 0.5;
  if (uShadowOn < 0.5 || s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0) return 1.0;
  float a = ign(gl_FragCoord.xy) * 6.2831853, sum = 0.0;
  for (int i = 0; i < 8 + uZero_; i++) {
    float r = sqrt((float(i) + 0.5) / 8.0) * 3.4 * uTexel, th = a + float(i) * 2.39996;
    sum += textureLod(uShadow, vec3(s.xy + r * vec2(cos(th), sin(th)), s.z - 0.0022), 0.0);
  }
  return sum / 8.0;
}
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vW), l = uLight;
  if (uRay == 2) { fragColor = vec4(vCol * (0.5 + 0.5 * shade()), 1.0); return; }
  bool petal = uKind >= 2 && uKind <= 4;
  if (petal && dot(n, v) < 0.0) n = -n;
  float e = vM.z, hit = vAcc.x, along = vM.y;
  vec3 base = vCol, c;
  if (uKind == 5 && uRay == 0) {
    c = mix(base, uAcc, smoothstep(0.2, 0.7, hit));
    fragColor = vec4(mix(uBg, c, vAcc.z), 1.0);
    return;
  }
  float sh = shade();
  float nl = dot(n, l), wrap = clamp((nl + 0.35) / 1.35, 0.0, 1.0);
  vec3 h = normalize(l + v);
  float nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 0.0), fres = pow(1.0 - nv, 4.0);
  if (petal) {
    float edge = abs(vM.x);
    // color deepens toward the foot and lifts at the lip; fine veins run the length
    float vein = 0.5 + 0.5 * cos(vM.x * 21.0 + sin(along * 3.0) * 0.6);
    vein = mix(0.5, vein, 1.0 - smoothstep(0.2, 0.7, fwidth(vM.x * 21.0) * 0.5));
    base *= mix(vec3(0.34, 0.27, 0.3), vec3(1.06), smoothstep(0.05, 0.8, along)) * (0.94 + 0.1 * vein * (1.0 - edge));
    if (uKind == 3) base = mix(base, uAcc * 0.8, smoothstep(0.8, 1.0, along) * 0.55 + 0.25 * smoothstep(0.8, 1.0, edge) * smoothstep(0.3, 0.9, along));
    if (uKind == 4) base *= mix(0.72, 1.2, smoothstep(0.45, 0.98, along));
    float occ = smoothstep(-0.05, 0.62, along + 0.22 * e + 0.12 * (1.0 - vM.w)) * 0.84 + 0.16;
    float through = pow(clamp(dot(-v, l) * 0.5 + 0.5, 0.0, 1.0), 2.0) * 0.5 + 0.12 * (1.0 - nl);
    c = base * (wrap * mix(0.3, 1.0, sh) * 1.25 + 0.2 * (0.6 + 0.4 * n.y) + through * 0.32 * smoothstep(0.3, 1.0, along)) * occ;
    c += (uKind == 3 ? 0.14 : 0.055) * pow(nh, uKind == 3 ? 34.0 : 14.0) * sh * vec3(1.0, 0.96, 0.9);
    c += base * fres * 0.16 * occ;
    c += mix(base, uAcc, 0.65) * uGlow * (1.5 * hit * hit + 0.55 * e * e) * smoothstep(0.1, 0.95, along) * occ;
  } else {
    float rho = vM.x;
    float occ = mix(1.0, 0.16, smoothstep(0.42, 1.0, rho));
    if (uKind == 0) {
      // a seed's stripes, and a paler ridge
      float st = 0.5 + 0.5 * cos(vM.y * 6.0);
      base *= mix(1.0, 0.62 + 0.6 * st, 0.55 * smoothstep(0.12, 0.5, rho));
      base *= 1.0 + 0.25 * (1.0 - smoothstep(0.0, 0.35, rho));
      c = base * (wrap * mix(0.28, 1.0, sh) * 1.3 + 0.2) * occ + 0.17 * pow(nh, 38.0) * sh * vec3(1.0, 0.95, 0.88);
      c += base * fres * 0.22;
      c += mix(base, uAcc, 0.72) * uGlow * (1.5 * hit * hit + 0.28 * e * e) * occ;
    } else {
      // glass: dark toward the light, a pool of light on the far side, a crisp glint, a bright rim
      float pool = pow(clamp(dot(n, normalize(vec3(-l.x, 0.55 * l.y, -l.z))) * 0.5 + 0.5, 0.0, 1.0), 5.0);
      float body = 0.16 + 0.95 * pool + 0.3 * wrap;
      c = base * body * mix(0.5, 1.0, sh) + base * base * 0.4 * pool;
      c += vec3(1.0, 0.97, 0.92) * (0.75 * smoothstep(0.965, 0.992, nh) + 0.12 * pow(nh, 24.0)) * mix(0.35, 1.0, sh);
      c += mix(base, vec3(1.0), 0.35) * fres * 0.5;
      c *= mix(1.0, 0.35, smoothstep(0.55, 1.0, rho));
      c += mix(base, uAcc, 0.6) * uGlow * (1.25 * hit * hit + 0.3 * e) * (0.35 + 0.65 * nv);
    }
  }
  // dissolves into the background at the rim and far away
  float away = clamp(1.0 - vAcc.z, 0.0, 1.0) * 0.85;
  c = mix(c, uBg, away);
  c = c / (1.0 + max(c - 0.55, 0.0) * 0.75);
  fragColor = vec4(c, 1.0);
}`;
const DEPTH = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(1.0); }`;
const BACK = PRELUDE + `
uniform sampler2D uSrc;
uniform vec3 uBg, uC1, uC2;
uniform float uAspect, uPrint, uWarm;
uniform vec2 uAt;
void main() {
  vec2 p = (vUv - uAt) * vec2(uAspect, 1.0);
  vec3 bg = uBg;
  if (dot(uBg, vec3(1.0)) > 1.0) bg = uBg * (1.0 - 0.12 * smoothstep(0.2, 0.9, length(p)));
  else if (uPrint < 0.5) bg = uBg * (1.5 - 1.0 * smoothstep(0.0, 0.9, length(p))) + uC1 * 0.02 * exp(-dot(p, p) * 5.0);
  vec4 s = texture(uSrc, vUv);
  fragColor = vec4(bg * (1.0 - s.a) + s.rgb, 1.0);
}`;

function blob(rings: number, segs: number) {
  const v: number[] = [], ix: number[] = [];
  for (let r = 0; r <= rings; r++) for (let s = 0; s <= segs; s++) v.push(r / rings, (s / segs) * Math.PI * 2);
  for (let r = 0; r < rings; r++) for (let s = 0; s < segs; s++) { const a = r * (segs + 1) + s, b = a + segs + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  return { v: new Float32Array(v), ix: new Uint16Array(ix) };
}
function strip(nu: number, nv: number) {
  const v: number[] = [], ix: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) v.push((i / nu) * 2 - 1, 1 - Math.pow(1 - j / nv, 1.5)); // finer toward the tip
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + nu + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  return { v: new Float32Array(v), ix: new Uint16Array(ix) };
}

/** A depth texture the light looks through. */
class Shadow {
  tex: WebGLTexture; fbo: WebGLFramebuffer;
  constructor(private gl: GL, public n: number) {
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, n, n);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    this.fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.tex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  begin() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo); gl.viewport(0, 0, this.n, this.n);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.clear(gl.DEPTH_BUFFER_BIT);
  }
  end() { const gl = this.gl; gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
  dispose() { this.gl.deleteTexture(this.tex); this.gl.deleteFramebuffer(this.fbo); }
}

const palettes: Palette[] = [
  // background, heart, middle, rim (petals), struck light
  { id: 'august', name: 'August', colors: ['#12100c', '#5f7a2e', '#5a3418', '#f0a81e', '#ffd27a'], dark: true },
  { id: 'dahlia', name: 'Dahlia', colors: ['#150a10', '#5c1030', '#c22f4e', '#f59a86', '#ffd9b0'], dark: true },
  { id: 'agave', name: 'Agave', colors: ['#0c1413', '#b7d6b0', '#6fa89a', '#3f6f78', '#f59aa0'], dark: true },
  { id: 'lagoon', name: 'Lagoon', colors: ['#071018', '#ffd59a', '#2fa8a4', '#2b4fa8', '#fff0c8'], dark: true },
  { id: 'plum', name: 'Plum', colors: ['#100c18', '#f2b8a0', '#a052a0', '#4a3a9a', '#ffd48a'], dark: true },
  { id: 'poster', name: 'Poster', colors: ['#f0e6d2', '#26303c', '#e8a33a', '#2f6670', '#d8432a'], dark: false },
];

const MAXN = 1500;

class Phyllo implements ArtworkInstance {
  private pDraw: Program; private pDepth: Program; private pBack: Program;
  private blob: Mesh; private petal: Mesh;
  private tgt: SmoothTarget | null = null;
  private shadow: Shadow;
  private hear = new Hear(0.3, 0.42);
  private trail: Trail;
  private born = 2000; private phase = 0; private last = 0; private turn = 0;
  private w = 0; private h = 0;
  private pal = palettes[0].colors.map(lin);
  constructor(private ctx: ArtContext) {
    const ray = (s: string) => s.replace('void main() {', 'float uFirstRay() { return uRayN; }\nvoid main() {').replace('uniform vec3 uC1, uC2, uC3;', 'uniform vec3 uC1, uC2, uC3; uniform float uRayN;');
    this.pDraw = ctx.program('phyllo', FRAG, ray(VERT));
    this.pDepth = ctx.program('phyllo.depth', DEPTH, ray(VERT));
    this.pBack = ctx.program('phyllo.back', BACK);
    const hi = !ctx.preview && ctx.tier >= 1, top = hi && ctx.tier >= 2, b = hi ? blob(9, 22) : blob(6, 14), p = top ? strip(10, 18) : hi ? strip(8, 13) : strip(6, 9);
    const ks = new Float32Array(MAXN); for (let i = 0; i < MAXN; i++) ks[i] = i;
    this.blob = new Mesh(ctx.gl, b.v, [2], b.ix, [1], MAXN); this.blob.setInstances(ks, MAXN);
    this.petal = new Mesh(ctx.gl, p.v, [2], p.ix, [1], MAXN); this.petal.setInstances(ks, MAXN);
    this.shadow = new Shadow(ctx.gl, ctx.preview ? 512 : [768, 1024, 1536, 2048][ctx.tier]);
    this.trail = new Trail(ctx.gl, 512);
  }
  resize(w: number, h: number) {
    if (w === this.w && h === this.h && this.tgt) return;
    this.w = w; this.h = h;
    this.tgt?.dispose();
    this.tgt = new SmoothTarget(this.ctx.gl, w, h, this.ctx.caps.floatRT, 4);
  }
  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, P = f.params, hear = this.hear, m = f.motion;
    hear.update(f); this.trail.push(hear, f.dt);
    const kind = Math.round(P.kind ?? 0), N = Math.min(MAXN - 80, Math.round((P.count ?? 700) * (this.ctx.preview ? 0.6 : 1)));
    const step = (hear.travel - this.last) * (1 + 11 * (P.bloom ?? 0.35)) * m;
    this.last = hear.travel;
    // two slow sways that never line up; the rim answers most
    const t = f.time * m, unwind = (P.unwind ?? 0.4);
    const sway = 0.62 * Math.sin(t * 0.071 + 0.6) + 0.38 * Math.sin(t * 0.043 + 2.0);
    const ang = GOLD + (unwind * 0.0021 * sway) * (700 / N);
    this.born += step; this.phase = (this.phase + ang * step) % (Math.PI * 2);
    if (this.born > 60000) this.born -= 1024 * 50;
    this.turn = (this.turn + f.dt * m * (0.012 + 0.02 * hear.energy)) % (Math.PI * 2);

    // the flower is about one unit in radius
    const c = 1 / Math.sqrt(N), rayN = P.rays ?? 0, curv = Math.min(P.dome ?? 0, rayN > 0 ? 0.75 : 9);
    const asp = f.aspect, fov = 0.55, tilt = Math.max(-0.2, Math.min(1.45, (P.tilt ?? 0.3) * 1.25 + f.orbit.pitch));
    const yaw = f.orbit.yaw + this.turn, fit = Math.min(1, asp * 0.95);
    const wide = (rayN > 0 ? 1.8 : curv > 0.9 ? 1.08 : kind >= 2 && kind < 5 ? 1.36 : 1.16) - 0.14 * Math.min(1, curv);
    const dist = (wide / Math.tan(fov / 2)) / Math.pow(fit, 0.9) / ((0.8 + 0.8 * (P.zoom ?? 0.35)) * (f.orbit.zoom ?? 1));
    const sy = Math.sin(yaw), cy = Math.cos(yaw), st = Math.sin(tilt), ct = Math.cos(tilt);
    const at: V3 = [0, curv > 0.9 ? -0.5 : -0.24 * Math.min(1, curv), 0];
    for (let i = 0; i < 3; i++) at[i] -= [-sy * ct, st, -cy * ct][i] * wide * (curv > 0.9 ? 0 : rayN > 0 ? 0.15 : 0.09) * st;
    const eye = add(at, scale([sy * st, ct, cy * st], dist)), up: V3 = [-sy * ct, st, -cy * ct];
    const vp = mul(perspective(fov, asp, 0.1, 40), lookAt(eye, at, up));
    // the light stays at the upper left of the picture
    const right: V3 = [cy, 0, -sy];
    const L = norm(add(add(scale(right, -0.62), scale(up, 0.5)), scale(norm([sy * st, ct, cy * st]), 0.8)));
    const reach = 1.45, lp = add(at, scale(L, 4)), lv = lookAt(lp, at, up);
    const ort = new Float32Array(16); ort[0] = 1 / reach; ort[5] = 1 / reach; ort[10] = -2 / 6; ort[14] = -(7 + 1) / 6; ort[15] = 1;
    const lvp = mul(ort, lv);

    const setup = (p: Program, light: boolean) => {
      p.use().tex('uTrail', this.trail.tex).f('uTrailHead', ...this.trail.head);
      if (!light) p.tex('uShadow', this.shadow.tex);
      setM4(gl, p.loc('uVP'), light ? lvp : vp); setM4(gl, p.loc('uLightVP'), lvp);
      p.f('uFlat', light ? 0 : 1).f('uFrac', this.born % 1).f('uBase', Math.floor(this.born) + 4096).f('uPhase', this.phase).f('uAngle', ang)
        .f('uC', c).f('uCurv', curv).f('uN', N).f('uWave', 1.8 + 4.8 * (P.wave ?? 0.4)).f('uReach', (P.reach ?? 0.5) * 1.6)
        .f('uSize', P.size ?? 0.95).f('uOpen', P.open ?? 0.5).f('uRayN', rayN)
        .v3('uC1', this.pal[1]).v3('uC2', this.pal[2]).v3('uC3', this.pal[3]).v3('uAcc', this.pal[4]).v3('uBg', this.pal[0])
        .v3('uEye', eye).v3('uLight', L).f('uGlow', 0.35 + 0.9 * (P.glow ?? 0.5)).f('uShadowOn', kind === 5 ? 0 : 1).f('uTexel', 1 / this.shadow.n);
    };
    const mesh = kind <= 1 || kind === 5 ? this.blob : this.petal;
    const all = (p: Program) => {
      if (kind !== 5) { p.i('uKind', 0).i('uRay', 2); this.blob.draw(1); }
      p.i('uKind', kind).i('uRay', 0).f('uFirst', 0); mesh.draw(N);
      if (rayN > 0) { p.i('uKind', 2).i('uRay', 1).f('uFirst', N); this.petal.draw(Math.min(80, Math.ceil(rayN) + 15)); }
    };
    if (kind !== 5) { this.shadow.begin(); setup(this.pDepth, true); all(this.pDepth); this.shadow.end(); }
    this.tgt!.begin(0, 0, 0, 0); setup(this.pDraw, false); all(this.pDraw); this.tgt!.end();
    this.pBack.use().tex('uSrc', this.tgt!.tex).v3('uBg', this.pal[0]).v3('uC1', this.pal[3]).f('uAspect', asp).f('uPrint', kind === 5 ? 1 : 0).f('uAt', 0.5, 0.5);
    blit(gl, out);
  }
  setPalette(p: Palette) { this.pal = p.colors.map(lin); }
  dispose() { this.tgt?.dispose(); this.shadow.dispose(); this.blob.dispose(); this.petal.dispose(); this.trail.dispose(); }
}

export const phyllo: ArtworkDef = {
  id: 'phyllo',
  name: 'Sunflower',
  collection: 'Flow',
  blurb: 'A flower head that never stops blooming. New seeds are born in the center and every note runs outward through them as a raised, lit wave, bass toward the bottom and treble toward the top.',
  palettes,
  roles: ['Background', 'Heart', 'Middle', 'Rim', 'Struck light'],
  tint: 3,
  controls: [
    { id: 'kind', label: 'Kind', hint: 'What the flower is made of', min: 0, max: 5, step: 1, default: 0, hidden: true },
    { id: 'count', label: 'Seeds', hint: 'How many', min: 200, max: 1300, step: 10, default: 900, hidden: true },
    { id: 'rays', label: 'Rays', hint: 'Petals around the rim', min: 0, max: 64, step: 1, default: 62, hidden: true },
    { id: 'dome', label: 'Dome', hint: 'From a flat disc to a globe', min: 0, max: 1.8, step: 0.01, default: 0.35 },
    { id: 'reach', label: 'Relief', hint: 'How high a note raises the seeds it passes', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'wave', label: 'Travel', hint: 'How long a note takes from the center to the rim', min: 0, max: 1, step: 0.01, default: 0.35 },
    { id: 'bloom', label: 'Bloom', hint: 'How fast new seeds are born', min: 0, max: 1, step: 0.01, default: 0.35 },
    { id: 'unwind', label: 'Spirals', hint: 'How far the angle drifts, so the spirals regroup', min: 0, max: 1, step: 0.01, default: 0.45 },
    { id: 'size', label: 'Size', hint: 'Small and airy, or packed tight', min: 0.65, max: 1.2, step: 0.01, default: 0.95 },
    { id: 'zoom', label: 'Zoom', hint: 'Closer or further away', min: 0, max: 1, step: 0.01, default: 0.35, group: 'camera' },
    { id: 'tilt', label: 'Tilt', hint: 'Look straight down, or across it', min: 0, max: 1, step: 0.01, default: 0.35, group: 'camera' },
  ],
  finish: { grain: 0.035, bloom: 0.045, vignette: 0.16, lift: [0.002, 0.002, 0.002], gain: [1, 1, 1], gamma: 1, saturation: 1.03 },
  ambientFps: 30,
  create: (ctx) => new Phyllo(ctx),
  draggable: true,
  drift: 0.35,
  variants: [
    { name: 'Sunflower', params: { kind: 0, count: 900, rays: 62, dome: 0.4 }, palette: 'august' },
    { name: 'Dahlia', params: { kind: 2, count: 460, rays: 0, dome: 0.5, size: 1.08 }, palette: 'dahlia' },
    { name: 'Glass beads', params: { kind: 1, count: 760, rays: 0, dome: 0.3, size: 0.86 }, palette: 'lagoon' },
    { name: 'Succulent', params: { kind: 3, count: 260, rays: 0, dome: 0.35, size: 1.1 }, palette: 'agave' },
    { name: 'Cone', params: { kind: 4, count: 760, rays: 0, dome: 1.7, tilt: 0.72 }, palette: 'plum' },
    { name: 'Print', params: { kind: 5, count: 1000, rays: 0, dome: 0, tilt: 0, size: 0.9 }, palette: 'poster' },
  ],
};
