// Horizon: an airbrushed dusk with a cut sun, faded print colours and heavy grain. The land is the
// music: each note lifts a mountain in the front range, low notes at the sides and high ones under
// the sun. The peak then echoes back from range to range into the haze, and at the same time rolls
// toward you over the plain. The sun's slats open with the same notes.

import { PRELUDE, blit, type Program, type Target } from '../gl/core';
import { lin, type ArtContext, type ArtworkDef, type ArtworkInstance, type Frame, type Palette } from './types';
import { env, SPEC_N } from '../audio/features';
import { Hear } from './lib/hear';

const W = 384, ROWS = 300, LAYERS = 6, SW = 1024;
const LAND = { range: 0, mesa: 1, city: 2, dunes: 3 } as const;
const GROUND = { grid: 0, water: 1, sand: 2, clouds: 3 } as const;

const frag = (city: boolean, sea = false) => PRELUDE + `
uniform float uAspect, uTime, uPx, uScroll, uStripe, uReact;
uniform float uGrid, uSun, uHaze, uSunY, uClouds, uRoad, uStars;
uniform int uLand, uGround;
uniform vec3 uSkyHi, uSkyLo, uSunCol, uLandCol, uLines;
uniform vec4 uMoon2;                    // a second, smaller disc: x, y, radius, on
uniform vec4 uMeteor;
uniform vec2 uHead;                     // newest row, rows
uniform vec4 uRange[${LAYERS}];         // foot, height of the notes, seconds ago, height of the land itself
uniform sampler2D uPeaks;               // r: mountains drawn from the spectrum, g: struck just now
uniform sampler2D uRelief;              // the land itself, one row per range

const float HZ = 0.36;
uniform sampler2D uNoise;
/** Value noise from a texture: one fetch, so the shader stays small. */
float vn(vec2 p) { vec2 i = floor(p), f = p - i; return textureLod(uNoise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0, 0.0).r; }
/** The music at a place (0 at the sun .. 1 at the edge of the picture), some seconds ago. */
vec2 peaks(float sx, float ago) {
  float u = 1.0 - pow(clamp(sx, 0.0001, 1.0), 0.86);
  float r = (uHead.x - 1.5 - max(ago, 0.0) * 60.0 + 0.5) / uHead.y;
  return textureLod(uPeaks, vec2((u * 0.94 * ${(W - 1).toFixed(1)} + 0.5) / ${W.toFixed(1)}, r), 0.0).rg * uReact;
}
float side(float x) { float d = (x - uAspect * 0.5) / (uAspect * 0.5); return sqrt(d * d + 0.0009) - 0.03; }
/** Room for the sun: the notes under it stay low. */
float valley(float sx) { return 0.24 + 0.76 * smoothstep(0.10, 0.62, sx); }

float landAt(float x, int i, vec4 g) {
  float fi = float(i), sx = side(x);
  // no two ranges stand exactly behind each other, and left never mirrors right
  float bend = 0.042 * sin(x * 4.3 + fi * 1.9 + 0.6) + 0.018 * sin(x * 10.7 - fi * 2.3), tall = 0.88 + 0.26 * sin(x * 3.1 + fi * 1.3 + 2.0);
  vec2 rel = textureLod(uRelief, vec2(x * 0.42 + 0.137 * float(i), (float(i) + 0.5) / ${LAYERS.toFixed(1)}), 0.0).rg;
  float m = peaks(clamp(sx + bend * smoothstep(0.05, 0.3, sx), 0.0, 1.0), g.z).x * tall;
  if (uLand == ${LAND.dunes}) return g.x + g.w * rel.r + g.y * m * (0.55 + 0.45 * rel.r);
  return g.x + g.w * (0.35 + rel.r) * (0.55 + 0.45 * valley(sx)) + g.y * m * valley(sx) * (0.84 + 0.27 * rel.g);
}
/** Blocks of a city: x → height, and where we are inside the block. */
vec4 blockAt(float x, int i, vec4 g) {
  float w = 0.062 - 0.0066 * float(i), c = x / w + float(i) * 7.31, k = floor(c), f = c - k;
  // two blocks of uneven width share a plot
  float cut = 0.38 + 0.24 * hash12(vec2(k, float(i) + 40.0)), h2 = step(cut, f);
  float id = k * 2.0 + h2, ctr = (k + (h2 > 0.5 ? 0.5 + cut * 0.5 : cut * 0.5) - float(i) * 7.31) * w;
  float r = hash12(vec2(id, float(i) + 3.0)), sx = side(ctr);
  float h = g.x + g.w * (0.25 + 1.0 * r) + g.y * peaks(sx, g.z).x * valley(sx) * (0.7 + 0.5 * r);
  // some step back near the top
  float in_ = h2 > 0.5 ? (f - cut) / (1.0 - cut) : f / cut;
  h -= (h - g.x) * 0.16 * step(0.55, r) * step(0.27, abs(in_ - 0.5));
  return vec4(h, in_, id, sx);
}

vec3 hazeCol() { return mix(uSkyLo, uSunCol, 0.30); }

/** Everything above the horizon. The ground looks at the same picture upside down. */
vec3 scene(vec2 p, float soft) {
  float cx = uAspect * 0.5, t = clamp((p.y - HZ) / (1.0 - HZ), 0.0, 1.0);
  float wob = (vn(vec2(p.x * 0.8, p.y * 3.0) + 3.1) * 0.6 + vn(vec2(p.x * 1.9, p.y * 7.0) + 9.0) * 0.3 - 0.45) * 0.08;
  float g = pow(max(clamp(t + wob, 0.0, 1.0), 1e-4), 0.75);
  vec3 col = mix(uSkyLo, uSkyHi, g);
  col = mix(col, mix(uSkyLo, uSunCol, 0.4), exp(-max(p.y - HZ, 0.0) * 11.0) * (0.25 + 0.4 * uHaze));
  // stars, high up only
  vec2 sp = p * 95.0, si = floor(sp), sh = hash22(si);
  vec2 sd = fract(sp) - 0.2 - 0.6 * sh;
  col += uSunCol * step(0.965, hash12(si + 3.7)) * exp(-dot(sd, sd) * 90.0) * (0.25 + 0.75 * sh.x * sh.x) * uStars * smoothstep(0.25, 0.8, t) * (0.7 + 0.3 * sin(uTime * (0.5 + sh.y) + sh.x * 40.0));

  // the sun: a flat disc cut by slats. Each slat is a pitch, low at the bottom, and opens with it
  vec2 sc = vec2(cx, HZ + 0.17 + uSunY);
  float R = (0.17 + 0.09 * uSun) * min(1.0, 0.45 + 0.55 * uAspect), d = length(p - sc);
  float edge = uPx * 1.2 + soft * 0.006, disc = smoothstep(R + edge, R - edge, d);
  float vy = (p.y - HZ) / max(sc.y + R * 0.62 - HZ, 0.02), n = 8.0;
  float bandY = (floor(vy * n - uStripe) + uStripe + 0.5) / n;
  float open = peaks(clamp(1.0 - 0.80 * clamp(bandY, 0.0, 1.0), 0.0, 1.0), 0.0).x;
  float top = 1.0 - smoothstep(0.55, 1.05, vy);
  float gap = clamp((1.0 - smoothstep(0.0, 1.0, vy)) * 0.36 + 0.80 * open * top, 0.0, 0.86) * step(vy, 1.1);
  float bf = fract(vy * n - uStripe), aaB = (uPx * 1.4 + soft * 0.0085) * n / max(sc.y + R * 0.62 - HZ, 0.02);
  float slat = smoothstep(gap * 0.5 - aaB, gap * 0.5 + aaB, abs(bf - 0.5) < 0.5 ? min(bf, 1.0 - bf) : 0.0);
  if (gap < 0.02) slat = 1.0;
  slat = mix(1.0, slat, smoothstep(0.0, 0.06, gap));
  vec3 sunc = mix(uSunCol * 0.90, mix(uSunCol, vec3(1.0), 0.16), clamp((p.y - sc.y) / R * 0.5 + 0.5, 0.0, 1.0));
  col += mix(uSunCol, uSkyLo, 0.4) * exp(-max(d - R, 0.0) * 7.0) * 0.17;
  col = mix(col, sunc, disc * slat);
  if (uMoon2.w > 0.5) {
    float e = length(p - vec2(cx + uMoon2.x, uMoon2.y));
    col += mix(uSunCol, uSkyLo, 0.5) * exp(-max(e - uMoon2.z, 0.0) * 16.0) * 0.10;
    col = mix(col, mix(uSunCol, uSkyLo, 0.18), smoothstep(uMoon2.z + edge, uMoon2.z - edge, e));
  }
  // long flat clouds, lit from below: the light runs outward from the sun with the music
  if (uClouds > 0.01) {
    float sx = side(p.x);
    float under = 0.0, a = 0.0;
    for (int i = 0; i < 3 + uZero_; i++) {
      float fi = float(i), cy = HZ + 0.235 + 0.115 * fi + 0.008 * sin(uTime * 0.03 + fi * 2.0);
      float x = p.x * (1.0 - 0.12 * fi) + uTime * (0.0045 + 0.002 * fi) + fi * 3.7;
      float body = smoothstep(0.28, 0.66, vn(vec2(x * 0.95, fi * 3.1 + 0.5)) * 0.75 + 0.25 * vn(vec2(x * 2.6, fi * 7.0)));
      float th = (0.012 + 0.042 * body) * body, y = p.y - cy - 0.012 * vn(vec2(x * 3.1, 4.0 + fi));
      // flat underneath, billowing softly on top
      float up = th * (0.55 + 0.75 * vn(vec2(x * 4.2, 11.0 + fi)) + 0.35 * vn(vec2(x * 10.0, 21.0 + fi)));
      float s = 0.0025 + 0.004 * fi + soft * 0.005;
      float m = smoothstep(-s * 1.5, s, y) * smoothstep(up + s * 3.0, up - th * 0.6, y) * body;
      float lit = exp(-max(y, 0.0) / max(th * 0.42, 0.002));
      under = mix(under, lit, m); a = max(a, m * (0.95 - 0.16 * fi));
    }
    vec2 k = peaks(sx, 0.15 + sx * 0.7);
    vec3 cc = mix(mix(uSkyLo, uSkyHi, 0.42 + 0.35 * t), mix(uSunCol, uSkyLo, 0.15), under * clamp(0.38 + 0.55 * k.x + 0.6 * k.y, 0.0, 1.0));
    col = mix(col, cc, a * uClouds * 0.85);
  }
  if (uMeteor.w > 0.5) {
    vec2 dir = normalize(vec2(-1.0, -0.42)), q = p - uMeteor.xy - dir * uMeteor.z * 0.45;
    float along = dot(q, -dir), across = abs(q.x * dir.y - q.y * dir.x);
    col += mix(uSunCol, vec3(1.0), 0.6) * step(0.0, along) * exp(-along * 18.0) * smoothstep(0.0022, 0.0, across) * sin(3.14159 * uMeteor.z) * 0.7;
  }

  // the ranges, far to near. The front one is now; each one behind is the same music a moment later
  vec3 hz = hazeCol();
  float mist = 0.0;
  for (int k = 0; k < ${LAYERS} + uZero_; k++) {
    int i = ${LAYERS - 1} - k;
    vec4 G = uRange[i];
    float fi = float(i), far = fi / ${(LAYERS - 1).toFixed(1)}, sx = side(p.x);
    if (p.y > G.x + (G.y + G.w) * 1.5 + 0.02) continue;
    vec3 body = mix(uLandCol, mix(uSkyLo, uSkyHi, 0.10), mix(0.05, 0.86, pow(far, 0.85)) * (0.80 + 0.28 * uHaze));
    vec2 now = peaks(sx, G.z);
    float e = uPx * 1.1 + soft * (0.003 + 0.004 * far), cover, h;
${city ? `
      vec4 b = blockAt(p.x, i, G), b1 = blockAt(p.x - uPx * 0.5, i, G), b2 = blockAt(p.x + uPx * 0.5, i, G);
      h = b.x;
      cover = 0.5 * (clamp((b1.x - p.y) / (e * 2.0) + 0.5, 0.0, 1.0) + clamp((b2.x - p.y) / (e * 2.0) + 0.5, 0.0, 1.0));
      // windows come on up to where the note reached
      vec2 wn = vec2(b.y * 5.0, (p.y - G.x) * (118.0 + 14.0 * fi)), wi = floor(wn), wf = abs(fract(wn) - 0.5);
      float th = 0.92 - 0.66 * now.x, lit = smoothstep(th, th + 0.09, hash12(wi + vec2(b.z * 3.1, fi * 17.0)));
      float up = (p.y - G.x) / max(h - G.x, 1e-3);
      float wv = (0.20 + 0.90 * now.x * smoothstep(1.02, 0.6, up) + 0.5 * now.y) * smoothstep(0.36, 0.24, wf.x) * smoothstep(0.42, 0.22, wf.y) * step(0.004, h - p.y);
      body = mix(body, mix(uSunCol, uSkyLo, 0.12 + 0.35 * far), clamp(lit * wv * (1.0 - 0.72 * far) * (1.0 - 0.75 * min(soft, 1.0)), 0.0, 0.9));
` : `
      float hx = 0.0016, below = 0.0, slope = 0.0, wide = 0.0, wd = 0.0; h = 0.0;
      // light falls across whole flanks: the further below the crest, the wider the slope it follows
      for (int j = 0; j < 4 + uZero_; j++) {
        float a = landAt(p.x + (j == 0 ? 0.0 : j == 1 ? hx : j == 2 ? wd : -wd), i, G);
        if (j == 0) { h = a; below = max(h - p.y, 0.0); wd = 0.005 + below * (uLand == ${LAND.dunes} ? 1.1 : 0.62); }
        else if (j == 1) slope = (a - h) / hx;
        else wide += (j == 2 ? a : -a) / (2.0 * wd);
      }
      cover = clamp((h - p.y) / (e * 1.8 * sqrt(1.0 + slope * slope)) + 0.5, 0.0, 1.0);
      // slopes turned to the sun hold its light, strongest near the crest and where a note has just struck
      float standing = smoothstep(0.0, 0.05, h - G.x);
      float toSun = clamp(-wide * clamp((p.x - cx) * 14.0, -1.0, 1.0) * (uLand == ${LAND.dunes} ? 2.6 : 0.8), -1.0, 1.0);
      float reach = uLand == ${LAND.dunes} ? 0.085 : 0.060;
      float glow = (uLand == ${LAND.mesa} ? 0.45 : 1.0) * standing * smoothstep(-0.25, 0.9, toSun) * exp(-below / reach) * exp(-sx * 0.9);
      body = mix(body, mix(uSunCol, uSkyLo, 0.42), glow * (0.16 + 0.16 * now.x) * (1.0 - 0.45 * far));
      body = mix(body, uLandCol, smoothstep(0.1, 1.0, -toSun) * exp(-below / (reach * 1.6)) * 0.30 * (1.0 - far));
      // a struck note sets its summit alight, here and then in range after range
      float struck = smoothstep(0.35, 0.95, now.y);
      body = mix(body, mix(uSunCol, uSkyLo, 0.38), struck * (0.30 + 0.70 * smoothstep(-0.2, 0.6, toSun)) * standing * exp(-below / (0.012 + 0.030 * struck)) * (0.85 - 0.40 * far));
      float rim = exp(-below / (0.0022 + soft * 0.004)) * smoothstep(0.05, 0.4, now.x + now.y);
      body = mix(body, uSunCol, clamp(rim * smoothstep(0.06, 0.30, sx) * (0.12 + 0.88 * now.y) * (1.0 - 0.65 * far) * (0.35 + 0.65 * exp(-sx * 1.2)), 0.0, 0.85));
      if (uLand == ${LAND.mesa}) {
        // strata, nearly level, wavering a little
        float st = (p.y - G.x) * 92.0 + 1.2 * vn(vec2(p.x * 5.0, fi * 3.0));
        body *= 1.0 - 0.16 * (1.0 - far) * smoothstep(0.25, 0.75, vn(vec2(st, fi * 9.0))) * smoothstep(0.0, 0.01, below);
      }
`}
    // mist lies in the valley in front of each range
    float foot = uGround == ${GROUND.clouds} ? 0.050 : 0.026;
    if (uLand != ${LAND.dunes}) body = mix(body, mix(hz, uSkyLo, 0.35), exp(-max(p.y - G.x, 0.0) / foot) * (0.18 + 0.50 * uHaze) * mix(0.45, 1.0, far));
    else body = mix(body, mix(hz, uSkyLo, 0.35), far * 0.25 * uHaze);
    col = mix(col, body, cover);
  }
  return col;
}

void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  float cx = uAspect * 0.5, depth = HZ - p.y, sx = side(p.x);
  bool below = uGround == ${GROUND.clouds} ? p.y < HZ + 0.10 : p.y < HZ && uGround != ${GROUND.sand};
  float nd = clamp(depth / HZ, 0.0, 1.0), z = 0.12 / max(depth, 1e-4), ago = 2.6 * pow(max(nd, 1e-4), 0.62);
  vec2 q = p; float soft = 0.0, ripple = 0.0; vec2 wv = vec2(0.0); float rise = 0.0;
  if (below && uGround != ${GROUND.clouds}) {
    // a note's swell: born at the foot of the range, rolling toward us
    float spread = sx * mix(1.0, 0.74, nd);
    wv = peaks(spread, ago);
    float before = peaks(spread, max(ago - 0.16, 0.0)).x;
    rise = (wv.x - before) * smoothstep(0.0, 0.10, nd);
    float X = (p.x - cx) * z, Z = z * 1.6;
    float a = vn(vec2(X * 5.0 + 3.0, Z * 13.0 + uTime * 0.55)) - 0.5, b = vn(vec2(X * 1.7 - 7.0, Z * 5.0 + uTime * 0.28)) - 0.5;
    float wet = uGround == ${GROUND.water} ? 1.0 : 0.22;
    ripple = (a * 0.6 + b) * smoothstep(0.0, 0.25, nd) * wet;
    q.y = HZ + depth * 0.96 + ripple * 0.055 * (0.35 + nd) + rise * 0.07;
    q.x += (b * 0.010 + a * 0.004) * wet * nd;
    q.y = max(q.y, HZ + 0.0005);
    soft = 0.35 + 1.3 * nd;
  }
  vec3 col = scene(q, soft);
  if (below) {
    ${sea ? `{
      // a sea of cloud: soft banks, one behind the other, lit along their backs
      for (int i = 0; i < 6 + uZero_; i++) {
        float fi = float(i), near = (fi + 0.6) / 6.0, y0 = HZ + 0.020 - 0.42 * pow(near, 1.45), s = mix(5.0, 1.25, near);
        float x = p.x * s + uTime * (0.006 + 0.010 * near) + fi * 5.3, ax = sx * mix(1.0, 0.74, near), aa = 2.6 * pow(near, 0.62);
        float w = 0.0;
        for (int j = -2; j <= 2 + uZero_; j++) w += peaks(max(ax + 0.032 * float(j), 0.0), aa).x * (0.33 - 0.09 * abs(float(j)));
        float puff = 0.62 * vn(vec2(x, fi)) + 0.27 * vn(vec2(x * 2.3, fi + 9.0)) + 0.11 * vn(vec2(x * 5.1, fi + 20.0));
        float h = y0 + (0.030 + 0.085 * near) * puff + 0.085 * w * valley(sx) * (0.5 + 0.7 * near), dy = h - p.y;
        float m = smoothstep(-0.002 - 0.007 * near, 0.006 + 0.018 * near, dy);
        float crown = exp(-max(dy, 0.0) / (0.016 + 0.035 * near));
        vec3 shade = mix(mix(uSkyLo, uSkyHi, 0.20 + 0.52 * near), uLandCol, 0.10 * near);
        vec3 lit = mix(uSunCol, uSkyLo, 0.22 + 0.30 * sx);
        col = mix(col, mix(shade, lit, crown * (0.42 + 0.50 * w) * exp(-sx * 0.7)), m);
      }
    }` : `{
      vec3 deep = mix(uLandCol, uSkyHi, uGround == ${GROUND.water} ? 0.30 : 0.10);
      float mirror = uGround == ${GROUND.water} ? mix(0.92, 0.46, pow(nd, 0.8)) : mix(0.74, 0.20, pow(nd, 0.6));
      col = mix(mix(deep, uSkyLo, 0.22 * (1.0 - nd)), col, mirror);
      // the backs of the swells catch the sun
      float lift = max(rise, 0.0) * 3.4;
      vec3 lc = mix(uLines, uSunCol, 0.75);
      col = mix(col, lc, clamp(lift * (0.40 + 0.35 * exp(-sx * 2.0)) * (1.0 - 0.35 * nd), 0.0, 0.75));
      if (uGround == ${GROUND.water}) {
        // the sun's path, broken into strokes as wide as the notes make them
        float path = exp(-abs(p.x - cx) * mix(13.0, 4.2, nd) / (0.7 + 0.8 * wv.x));
        float gl = vn(vec2((p.x - cx) * z * 2.4, z * 21.0 + uTime * 0.9)) * 0.6 + 0.4 * vn(vec2((p.x - cx) * z * 5.0 + 5.0, z * 34.0 - uTime * 0.7));
        gl = mix(0.5, gl, smoothstep(0.0, 0.10, nd));
        col = mix(col, mix(uSunCol, vec3(1.0), 0.12), clamp(path * smoothstep(0.50, 0.74, gl) * 0.85 * smoothstep(0.0, 0.05, nd), 0.0, 1.0));
        col = mix(col, lc, smoothstep(0.62, 0.86, gl) * (0.10 + 0.55 * wv.x) * smoothstep(0.02, 0.2, nd) * 0.55);
      } else {
        // the grid walks with the tempo and rides the swells; every lane carries its pitch toward us
        vec2 w = vec2((p.x - cx) * z * 7.0 + 0.5, z * 1.6 + uScroll);
        vec2 gw = vec2(z * 7.0 * uPx + abs(p.x - cx) * 7.0 * 0.12 / max(depth * depth, 1e-6) * uPx, 1.6 * 0.12 / max(depth * depth, 1e-6) * uPx);
        w.y += rise * 0.06 * smoothstep(0.0, 0.2, nd);
        vec2 l = abs(fract(w - 0.5) - 0.5) / max(gw, vec2(1e-5));
        vec2 keep = 1.0 - smoothstep(0.16, 0.5, gw);
        keep *= 1.0 - uRoad * step(abs(w.x - 0.5), 1.45);
        vec2 ln = (1.0 - min(l / 1.15, 1.0)) * keep;
        float lines = max(ln.x, ln.y), fade = smoothstep(0.0, 0.07, depth);
        col = mix(col, uLines, lines * fade * (0.16 + 0.38 * uGrid));
        float halo = exp(-l.x * 0.14) * 0.35 * keep.x;
        col = mix(col, lc, clamp((ln.x + halo) * smoothstep(0.08, 0.60, wv.x + 0.7 * wv.y) * uGrid * 1.5 * smoothstep(0.004, 0.05, depth) * (1.0 - 0.3 * nd), 0.0, 0.95));
        col = mix(col, lc, clamp(ln.y * lift * 1.6 * uGrid, 0.0, 0.8));
        if (uRoad > 0.01) {
          float rx = abs(w.x - 0.5), lane = clamp((1.5 - rx) / gw.x + 0.5, 0.0, 1.0);
          col = mix(col, mix(uLandCol, col, 0.30), lane * uRoad * 0.88);
          float edgeL = clamp((0.035 - abs(rx - 1.42)) / gw.x + 0.5, 0.0, 1.0) * min(1.0, 0.07 / gw.x + 0.35);
          float da = abs(fract(w.y * 0.5) - 0.5) * 2.0, dash = clamp((0.45 - da) / max(gw.y, 1e-4) + 0.5, 0.0, 1.0);
          float mid = clamp((0.045 - rx) / gw.x + 0.5, 0.0, 1.0) * min(1.0, 0.09 / gw.x + 0.35) * mix(dash, 0.45, smoothstep(0.3, 1.0, gw.y));
          float run = peaks(0.9, ago).x;
          col = mix(col, lc, clamp((edgeL * (0.45 + 0.6 * run) + mid * (0.6 + 0.4 * run)) * fade * uRoad, 0.0, 0.95));
        }
      }
      col = mix(col, hazeCol(), exp(-depth * 46.0) * (0.35 + 0.35 * uHaze));
    }`}
  }
  fragColor = vec4(max(col, vec3(0.0)), 1.0);
}`;

const palettes: Palette[] = [
  // sky high, sky low, sun, land, lines
  { id: 'faded', name: 'Faded print', colors: ['#2e2a45', '#dc9b7c', '#f2d3a0', '#1d1a26', '#b88a8e'], dark: true },
  { id: 'desert', name: 'Desert', colors: ['#5f8295', '#e7c79d', '#f7efe0', '#5e4334', '#d9a87e'], dark: true },
  { id: 'teal', name: 'Teal hour', colors: ['#163640', '#94b8a6', '#f0dcb1', '#10232a', '#6f9f97'], dark: true },
  { id: 'rose', name: 'Afterglow', colors: ['#3b2346', '#d9786f', '#ffd6a6', '#23142a', '#d08f86'], dark: true },
  { id: 'night', name: 'Moonrise', colors: ['#10152e', '#56628f', '#efe6d2', '#0c0f20', '#8089b4'], dark: true },
  { id: 'mono', name: 'Mono', colors: ['#1d1d1c', '#8c8981', '#ebe6db', '#131313', '#77746d'], dark: true },
];

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Smooth periodic noise on a line. */
function wave(seed: number) {
  const v = Array.from({ length: 512 }, (_, i) => { const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453; return x - Math.floor(x); });
  return (x: number, per: number) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f), a = v[((i % per) + per) % per], b = v[(((i + 1) % per) + per) % per]; return a + (b - a) * u; };
}
/** The land itself: ridged and weathered for mountains, stepped for mesas, long folds for dunes. */
function relief(land: number) {
  const d = new Float32Array(SW * LAYERS * 2);
  for (let l = 0; l < LAYERS; l++) {
    const n = [wave(l + 1), wave(l + 21), wave(l + 41), wave(l + 61), wave(l + 81), wave(l + 101)];
    for (let i = 0; i < SW; i++) {
      const x = i / SW; let h = 0, rough = 0;
      if (land === LAND.dunes) {
        // a long windward back and a steeper lee side: skewed waves
        const p = x * 3 + 0.25 * n[0](x * 4, 4) + l * 0.37, f = p - Math.floor(p), s = f < 0.68 ? smooth(0, 0.68, f) : 1 - smooth(0.68, 1.0, f);
        h = 0.15 + 0.62 * s * (0.6 + 0.4 * n[1](x * 3, 3)) + 0.2 * n[2](x * 5, 5); rough = 0.5;
      } else if (land === LAND.mesa) {
        const a = n[0](x * 7, 7), b = n[1](x * 13, 13), butte = smooth(0.52, 0.58, a), spire = smooth(0.70, 0.74, b);
        h = 0.10 * n[2](x * 11, 11) + 0.30 * smooth(0.36, 0.56, a) + 0.50 * butte + 0.22 * spire * (1 - butte); rough = 0.45 + 0.1 * n[3](x * 60, 60);
      } else {
        let a = 0.5, fr = 5;
        for (let o = 0; o < 6; o++) { const v = 1 - Math.abs(2 * n[o](x * fr, fr) - 1); h += a * v; if (o > 1) rough += a * 2.6 * v; a *= 0.47; fr *= o < 4 ? 2 : 2; }
        h = Math.pow(h, 1.25); rough = Math.min(1, rough);
      }
      d[(l * SW + i) * 2] = h; d[(l * SW + i) * 2 + 1] = rough;
    }
  }
  return d;
}

class Horizon implements ArtworkInstance {
  private p: Program; private pCity: Program; private pSea: Program;
  private hear = new Hear(0.42, 0.6);
  private lvl = new Float32Array(SPEC_N);
  private row = new Float32Array(W * 2); private tmp = new Float32Array(W);
  private peaksTex: WebGLTexture; private reliefTex: WebGLTexture; private noiseTex: WebGLTexture; private reliefFor = -1;
  private clock60 = 0; private wrote = -1;
  private ranges = new Float32Array(LAYERS * 4);
  private scroll = 0; private stripe = 0; private clock = 0;
  private meteor = -1; private meteorNext = 14; private mx = 0; private my = 0;
  private pal = palettes[0];
  constructor(private ctx: ArtContext) {
    this.p = ctx.program('horizon', frag(false)); this.pCity = ctx.program('horizon.city', frag(true)); this.pSea = ctx.program('horizon.sea', frag(false, true));
    const gl = ctx.gl, tex = (w: number, h: number, d: Float32Array, wrapS: number, wrapT: number) => {
      const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, w, h, 0, gl.RG, gl.FLOAT, d);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapS); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapT);
      return t;
    };
    this.peaksTex = tex(W, ROWS, new Float32Array(W * ROWS * 2), gl.CLAMP_TO_EDGE, gl.REPEAT);
    const nz = new Float32Array(256 * 256 * 2); let s = 7; for (let i = 0; i < nz.length; i++) { s = (s * 16807) % 2147483647; nz[i] = s / 2147483647; }
    this.noiseTex = tex(256, 256, nz, gl.REPEAT, gl.REPEAT);
    this.reliefTex = tex(SW, LAYERS, new Float32Array(SW * LAYERS * 2), gl.REPEAT, gl.CLAMP_TO_EDGE);
  }
  resize() {}
  setPalette(p: Palette) { this.pal = p; }

  /** Turns the 64 pitches into a mountain range: every loud pitch raises a peak with sloping flanks. */
  private raise(f: Frame, land: number) {
    const h = this.hear, dt = f.realDt, n = SPEC_N, T = this.tmp, R = this.row, wide = land === LAND.dunes ? 2.1 : land === LAND.mesa ? 0.9 : 1;
    for (let k = 0; k < n; k++) this.lvl[k] = env(this.lvl[k], Math.min(1, Math.pow(h.spec[k], 1.25) * 0.86 + h.hit[k] * 0.32), dt, 0.05, 0.38);
    for (let j = 0; j < W; j++) {
      const u = j / (W - 1) * (n - 1); let a = 0, b = 0;
      const half = (5.0 - 2.4 * u / n) * wide, k0 = Math.max(0, Math.ceil(u - half)), k1 = Math.min(n - 1, Math.floor(u + half));
      for (let k = k0; k <= k1; k++) {
        const x = 1 - Math.abs(u - k) / half;
        const s = land === LAND.dunes ? x * x * (3 - 2 * x) : land === LAND.mesa ? Math.min(1, 0.45 * smooth(0, 0.55, x) + 0.55 * smooth(0.50, 0.66, x)) : Math.pow(x, 1.55);
        a = Math.max(a, this.lvl[k] * s); b = Math.max(b, h.hit[k] * x * x);
      }
      T[j] = a; R[j * 2 + 1] = b;
    }
    const passes = land === LAND.dunes ? 10 : land === LAND.mesa ? 1 : 2;
    for (let q = 0; q < passes; q++) { let prev = T[0]; for (let j = 0; j < W; j++) { const c = T[j], nx = T[Math.min(W - 1, j + 1)]; T[j] = (prev + 2 * c + nx) / 4; prev = c; } }
    for (let j = 0; j < W; j++) R[j * 2] = T[j];
  }

  render(f: Frame, out: Target) {
    const gl = this.ctx.gl, a = f.audio, P = f.params, land = Math.round(P.land ?? 0), ground = Math.round(P.ground ?? 0), rest = f.rest ?? 0;
    this.hear.update(f);
    if (this.reliefFor !== land) { this.reliefFor = land; gl.bindTexture(gl.TEXTURE_2D, this.reliefTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SW, LAYERS, gl.RG, gl.FLOAT, relief(land)); }
    this.raise(f, land);
    this.clock60 += Math.min(f.realDt, 0.1) * 60;
    const to = Math.floor(this.clock60);
    if (to !== this.wrote) { gl.bindTexture(gl.TEXTURE_2D, this.peaksTex); for (let r = Math.max(this.wrote + 1, to - 12); r <= to; r++) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r % ROWS, W, 1, gl.RG, gl.FLOAT, this.row); this.wrote = to; }

    const bpm = a.tempoConfidence > 0.3 ? a.tempo : 84;
    this.scroll += f.dt * (bpm / 60) * (0.05 + 0.42 * this.hear.energy) * (1 - 0.6 * rest) * f.motion;
    this.stripe += f.dt * (0.02 + 0.05 * this.hear.energy) * f.motion;
    this.clock += f.dt;
    const sunY = (P.sunset ?? 0.5) * (-0.07 + 0.05 * Math.cos(this.clock * 0.02));
    this.meteorNext -= f.dt;
    if (this.meteor < 0 && (this.meteorNext <= 0 || (a.bigMoment && this.meteorNext < 15))) { this.meteor = 0; this.mx = f.aspect * (0.55 + 0.4 * Math.random()); this.my = 0.78 + 0.18 * Math.random(); this.meteorNext = 30 + Math.random() * 40; }
    if (this.meteor >= 0) { this.meteor += f.realDt / 1.1; if (this.meteor > 1) this.meteor = -1; }

    const tall = (0.35 + 1.3 * (P.peaks ?? 0.5)) * Math.min(1, 0.32 + 0.56 * f.aspect), R = this.ranges;
    for (let i = 0; i < LAYERS; i++) {
      const t = i / (LAYERS - 1), dunes = land === LAND.dunes, city = land === LAND.city;
      R[i * 4] = dunes ? 0.36 + 0.03 * t - 0.40 * Math.pow(1 - t, 1.35) : 0.358 + 0.045 * t;
      R[i * 4 + 1] = (dunes ? 0.24 - 0.13 * t : 0.40 - 0.13 * t) * tall;
      R[i * 4 + 2] = i * 0.30;
      R[i * 4 + 3] = dunes ? 0.13 - 0.085 * t : city ? 0.035 + 0.02 * t : land === LAND.mesa ? 0.055 + 0.05 * t : 0.030 + 0.065 * t;
    }
    const c = this.pal.colors.map(lin), two = (P.moons ?? 0) > 0.5;
    const q = (ground === GROUND.clouds ? this.pSea : land === LAND.city ? this.pCity : this.p).use(); const l = q.loc('uRange[0]'); if (l) gl.uniform4fv(l, R);
    q.tex('uPeaks', this.peaksTex).tex('uRelief', this.reliefTex).tex('uNoise', this.noiseTex).f('uHead', this.clock60 % ROWS, ROWS)
      .f('uAspect', f.aspect).f('uTime', f.time).f('uPx', 1 / f.height).f('uScroll', this.scroll).f('uStripe', this.stripe).f('uReact', 0.75 + 0.5 * f.shared.lively)
      .f('uGrid', P.grid ?? 0.5).f('uSun', P.sun ?? 0.5).f('uHaze', P.haze ?? 0.5).f('uSunY', sunY + (two ? 0.05 : 0)).f('uClouds', P.clouds ?? 0.6).f('uRoad', P.road ?? 0).f('uStars', this.pal.id === 'night' || two ? 1 : 0.35)
      .i('uLand', land).i('uGround', ground)
      .f('uMoon2', Math.min(0.46, f.aspect * 0.30), 0.80, 0.052, two ? 1 : 0).f('uMeteor', this.mx, this.my, Math.max(0, this.meteor), this.meteor >= 0 ? 1 : 0)
      .v3('uSkyHi', c[0]).v3('uSkyLo', c[1]).v3('uSunCol', c[2]).v3('uLandCol', c[3]).v3('uLines', c[4]);
    blit(gl, out);
  }
  dispose() { this.ctx.gl.deleteTexture(this.peaksTex); this.ctx.gl.deleteTexture(this.reliefTex); this.ctx.gl.deleteTexture(this.noiseTex); }
}

export const horizon: ArtworkDef = {
  id: 'horizon',
  name: 'Horizon',
  collection: 'Landscape',
  blurb: 'A big cut sun over a valley of mountains. Every note raises a peak that echoes back from range to range and rolls toward you across the plain, low notes at the sides and high ones under the sun.',
  palettes,
  roles: ['Sky high', 'Sky low', 'Sun', 'Land', 'Lines'],
  tint: 2,
  controls: [
    { id: 'land', label: 'Land', hint: 'Mountains, mesas, a city or dunes', min: 0, max: 3, step: 1, default: 0, hidden: true },
    { id: 'ground', label: 'Ground', hint: 'Grid, water, sand or clouds', min: 0, max: 3, step: 1, default: 0, hidden: true },
    { id: 'moons', label: 'Two moons', hint: 'A second moon', min: 0, max: 1, step: 1, default: 0, hidden: true },
    { id: 'road', label: 'Road', hint: 'A road running to the sun', min: 0, max: 1, step: 1, default: 0, hidden: true },
    { id: 'peaks', label: 'Peaks', hint: 'How high the music lifts the land', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'sun', label: 'Sun', hint: 'Size of the sun', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'clouds', label: 'Clouds', hint: 'Long flat clouds, lit from below', min: 0, max: 1, step: 0.01, default: 0.6 },
    { id: 'haze', label: 'Haze', hint: 'Mist between the ranges', min: 0, max: 1, step: 0.01, default: 0.5 },
    { id: 'grid', label: 'Grid', hint: 'How strongly the lines on the plain show', min: 0, max: 1, step: 0.01, default: 0.5, when: (p) => (p.ground ?? 0) === 0 },
    { id: 'sunset', label: 'Sunset', hint: 'How far the sun sinks and rises over the minutes', min: 0, max: 1, step: 0.01, default: 0.5, group: 'camera' },
  ],
  finish: { grain: 0.06, bloom: 0.05, vignette: 0.2, lift: [0.012, 0.008, 0.014], gain: [1, 0.98, 0.95], gamma: 1, saturation: 0.9 },
  ambientFps: 30,
  create: (ctx) => new Horizon(ctx),
  variants: [
    { name: 'Faded Print', palette: 'faded' },
    { name: 'Still Lake', palette: 'teal', params: { ground: 1 } },
    { name: 'Red Mesas', palette: 'desert', params: { land: 1, ground: 1, clouds: 0.35, haze: 0.4 } },
    { name: 'Above the Clouds', palette: 'rose', params: { ground: 3, clouds: 0.3, haze: 0.75 } },
    { name: 'Dunes', palette: 'rose', params: { land: 3, ground: 2, clouds: 0.25, sun: 0.6 } },
    { name: 'City Lights', palette: 'night', params: { land: 2, ground: 1, clouds: 0.6 } },
    { name: 'Two Moons', palette: 'mono', params: { ground: 1, moons: 1, clouds: 0.3, sun: 0.35, haze: 0.7 } },
    { name: 'Outrun', palette: 'faded', params: { road: 1, grid: 0.75, sun: 0.9 } },
  ],
};
