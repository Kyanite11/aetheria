// Light on a painting. The painting itself is never touched: these are extra brush dashes, drawn fresh over it
// every frame, that are only there while the music lights them. Like real ones they are pulled from one end to the other,
// and when the sound is gone they break up into bristles. Each dash sits still, follows the same currents
// as the paint, and asks "how loud was my pitch when the sound passed here?", so a note can be seen travelling.
//
// `light` is GLSL, a function in the painting's own scene code:
//   vec4 light(inout vec2 p, float id, vec2 rnd)   → color, and how strong it may get (0..1)
// It sets `ask` to the pitch and how many seconds ago, and `ramp` to where loud begins and where it is full. It may move p
// to where it is needed, and set `big` to scale the dash and `slim` to draw it out. It runs once per dash and the trail is
// read for it afterwards: asking inside of it, for three moments, took Direct3D seconds to build.

import { TRAIL_GLSL } from './hear';

export const lightVert = (scene: string, light: string) => `#version 300 es
precision highp float;
uniform highp int uZero_;
uniform float uSize, uLively, uClock;
${scene}
${TRAIL_GLSL}
out vec2 vLocal;
out vec3 vCol;
out float vSeed;
out float vA;
out vec2 vPull;      // how far the dash is drawn, how dry it has become
flat out float vFam;
float lh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// loud pitches and struck ones, some seconds ago. Two samples, so a front has a soft edge
float heard(float pitch, float ago) {
  vec2 a = trailRound(pitch, ago), b = trailRound(pitch, ago + 0.05);
  vec2 v = 0.5 * (a + b);
  return clamp((0.95 * v.y + 0.4 * v.x * v.x) * uLively, 0.0, 1.0);
}
float big = 1.0, slim = 1.0, under = 0.0;   // under: how much of the paint beneath is mixed into the dash
vec2 ask = vec2(0.0), ramp = vec2(0.0, 1.0);
${light}
void main() {
  int k = gl_VertexID % 6;
  vec2 c = vec2(k == 1 || k == 2 || k == 4 ? 1.0 : -1.0, k == 2 || k == 4 || k == 5 ? 1.0 : -1.0);
  float id = float(gl_InstanceID);
  // a dash stays for a few seconds, fades, and comes back somewhere else
  float age = uClock / 5.0 + lh(vec2(id, 5.7)), turn = floor(age), t = fract(age);
  float stay = smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.88, t);
  vec2 rnd = vec2(lh(vec2(id, turn + 1.3)), lh(vec2(turn * 1.7 + 2.9, id * 1.37)));
  vec2 p = vec2(rnd.x * uAspect, rnd.y);
  // the same place a moment ago and a moment before that: the strokes that have just begun are still short
  vec4 l = light(p, id, rnd);
  if (under > 0.0) l.rgb = mix(l.rgb, scene(p), under);
  vec3 v = vec3(0.0);
  for (int i = 0; i < 3 + uZero_; i++) v[i] = l.a * smoothstep(ramp.x, ramp.y, heard(ask.x, ask.y + 0.10 * float(i)));
  l.a = v.x; float a1 = v.y, a2 = v.z;
  a1 = max(a1, a2); float now = l.a; l.a = max(l.a, a1);
  vPull = vec2(clamp((0.12 * l.a + 0.34 * a1 + 0.54 * a2) / max(l.a, 1e-3), 0.0, 1.0), 1.0 - now / max(l.a, 1e-3));
  vA = l.a * (1.35 - 0.35 * l.a) * stay;
  vLocal = c; vFam = 1.0; vSeed = rnd.x * 50.0;
  vCol = max(l.rgb * (0.88 + 0.24 * lh(vec2(id, 9.1))), 0.0);
  if (vA < 0.012) { gl_Position = vec4(2.0, 2.0, 0.0, 1.0); return; }
  float s = uSize * big / slim * mix(0.7, 1.3, lh(vec2(id, 3.3))) * (0.75 + 0.35 * l.a);
  float ang = flowAngle(p) + (lh(vec2(id, 7.9)) - 0.5) * 0.16;
  vec2 dir = vec2(cos(ang), sin(ang)), nrm = vec2(-dir.y, dir.x);
  float len = s * slim * slim * mix(2.2, 3.8, lh(vec2(id, 6.1))), bend = (lh(vec2(id, 4.4)) - 0.5) * 0.8;
  vec2 pos = p + dir * c.x * len * 0.5 + nrm * (c.y * s * 0.5 + (c.x * c.x - 0.4) * bend * s * 0.5);
  gl_Position = vec4(pos.x / uAspect * 2.0 - 1.0, pos.y * 2.0 - 1.0, 0.0, 1.0);
}`;

/** The painting's own brush, with a strength for each dash. */
export const lightFrag = (frag: string) => frag
  .replace('in vec2 vLocal;', 'in vec2 vLocal;\nin float vA;\nin vec2 vPull;')
  .replace('a * uAlpha)', 'a * uAlpha * vA * smoothstep(0.0, 0.25, vPull.x * 2.5 - 1.15 - l.x + 0.25 * (br - 0.5)) * mix(1.0, smoothstep(0.25, 0.7, br), vPull.y))');
