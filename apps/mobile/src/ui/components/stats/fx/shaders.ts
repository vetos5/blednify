/**
 * SkSL sources for the Wrapped textures (plain strings, no Skia import, so this module is safe to evaluate anywhere).
 *
 * Shared uniforms: uRes (canvas size in local units), uTime (seconds, already scaled by `speed`), uIntro (0..1 sweep-in
 * after mount), uSeed, uIntensity, uCount + uCol[6] (palette, core first). Every shader paints an opaque near-black
 * ground. Coordinates are in "screen heights" (p.y -0.5..0.5) so the look doesn't depend on the canvas resolution;
 * the components render at a reduced resolution and scale up (the fields are soft anyway).
 *
 * Cost per pixel stays at a handful of 2D simplex lookups (no fbm deeper than 2 octaves, no loops past 6).
 */

const COMMON = /* glsl */ `
uniform float2 uRes;
uniform float uTime;
uniform float uIntro;
uniform float uSeed;
uniform float uIntensity;
uniform float uCount;
uniform float3 uCol[6];

const float3 GROUND = float3(0.047, 0.047, 0.055);

float2 hash22(float2 p) {
  float3 p3 = fract(float3(p.xyx) * float3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float hash12(float2 p) {
  float3 p3 = fract(float3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

// 2D simplex noise, about -1..1.
float snoise(float2 p) {
  const float K1 = 0.366025404;
  const float K2 = 0.211324865;
  float2 i = floor(p + (p.x + p.y) * K1);
  float2 a = p - i + (i.x + i.y) * K2;
  float m = step(a.y, a.x);
  float2 o = float2(m, 1.0 - m);
  float2 b = a - o + K2;
  float2 c = a - 1.0 + 2.0 * K2;
  float3 h = max(0.5 - float3(dot(a, a), dot(b, b), dot(c, c)), 0.0);
  float3 n = h * h * h * h * float3(
    dot(a, hash22(i) * 2.0 - 1.0),
    dot(b, hash22(i + o) * 2.0 - 1.0),
    dot(c, hash22(i + 1.0) * 2.0 - 1.0));
  return dot(n, float3(90.0));
}

// Palette slot x (0 = core .. uCount-1 = outer glow), blending smoothly between neighbouring bands.
float3 palAt(float x) {
  float3 c = float3(0.0);
  for (int i = 0; i < 6; i++) {
    c += uCol[i] * max(0.0, 1.0 - abs(x - float(i)));
  }
  return c;
}

// Thermal-camera mapping. heat 0 = ground .. 1 = core; above 1 the bands run back outward, so the hottest spots get
// a cooler hole inside (contour cycling). The outermost band fades into the ground.
float3 thermal(float h) {
  float last = uCount - 1.0;
  float x = abs(1.0 - h) * (last + 0.75);
  x = x > last + 0.75 ? 2.0 * (last + 0.75) - x : x;   // very hot: past the outer band again, bounce back inward
  float3 c = palAt(clamp(x, 0.0, last));
  return c * smoothstep(0.0, 0.16, h);
}

// p in screen heights: x -aspect/2..aspect/2, y -0.5 (top)..0.5 (bottom).
float2 screenP(float2 xy) {
  return (xy - 0.5 * uRes) / uRes.y;
}

float easeOut(float x) {
  float k = 1.0 - clamp(x, 0.0, 1.0);
  return 1.0 - k * k * k;
}

half4 finish(float3 c, float2 xy) {
  c += (hash12(xy) - 0.5) / 128.0;    // dither: no banding in the dark gradients
  return half4(half3(c), 1.0);
}
`;

/** Iridescent thermal ribbons that drift in from the edges and leave the middle dark. uVariant: 0 edges (top +
 *  bottom), 1 top, 2 bottom, 3 diagonal (top-right + bottom-left corners). */
export const THERMAL_SKSL = `${COMMON}
uniform float uVariant;

// Heat of one ribbon: a blurred tube that swells into hot lumps travelling along it, its centre line drifting a
// little. o = a point on its edge, ang = the direction it runs, c0 = centre line's offset from o along the normal
// (dir rotated +90deg), w0 = half width (to zero heat).
float ribbon(float2 p, float2 o, float ang, float c0, float w0, float k, float t) {
  float2 dir = float2(cos(ang), sin(ang));
  float2 nrm = float2(-dir.y, dir.x);
  float a = dot(p - o, dir);
  float s = dot(p - o, nrm);
  float n1 = snoise(float2(a * 1.3 + k, t * 0.09 + k * 1.3));
  float n2 = snoise(float2(a * 4.4 - t * 0.3 + k * 2.1, t * 0.14 - k));
  float c = c0 + 0.04 * n1;
  float w = w0 * max(0.12, 0.66 + 0.62 * n2);
  float d = abs(s - c) / w;
  float peak = 1.0 + 0.45 * n2 + 0.12 * n1;
  return peak * (1.0 - smoothstep(0.0, 1.0, d));
}

half4 main(float2 xy) {
  float2 p = screenP(xy);
  float aspect = uRes.x / uRes.y;
  float t = uTime;
  float k = uSeed * 1.618;
  float intro = easeOut(uIntro);

  // One low-frequency warp for the whole field, so ribbons bend and pinch organically.
  float2 wq = p * 1.7 + float2(t * 0.04, -t * 0.03) + k;
  p += 0.055 * float2(snoise(wq), snoise(wq + float2(7.1, 3.3)));

  // Ribbons slide in from off-screen during the intro.
  float inset = (1.0 - intro) * 0.3;
  float hx = 0.5 * aspect;
  float tilt = 0.06 * sin(k * 2.3);
  float h = 0.0;
  if (uVariant < 0.5) {
    h += ribbon(p, float2(-hx, -0.5), 0.17 + tilt, 0.085 - inset, 0.13, k, t);
    h += 0.72 * ribbon(p, float2(-hx, -0.5), 0.05 + tilt, 0.25 - inset, 0.05, k + 3.7, t);
    h += ribbon(p, float2(-hx, 0.5), -0.2 - tilt, -0.09 + inset, 0.14, k + 7.3, t);
    h += 0.66 * ribbon(p, float2(-hx, 0.5), -0.08 - tilt, -0.255 + inset, 0.05, k + 11.9, t);
  } else if (uVariant < 1.5) {
    h += 1.08 * ribbon(p, float2(-hx, -0.5), 0.14 + tilt, 0.1 - inset, 0.16, k, t);
    h += 0.8 * ribbon(p, float2(-hx, -0.5), -0.02 + tilt, 0.3 - inset, 0.06, k + 3.7, t);
    h += 0.6 * ribbon(p, float2(-hx, -0.5), 0.26 + tilt, 0.0 - inset, 0.06, k + 5.9, t);
  } else if (uVariant < 2.5) {
    h += 1.08 * ribbon(p, float2(-hx, 0.5), -0.14 - tilt, -0.1 + inset, 0.16, k + 7.3, t);
    h += 0.8 * ribbon(p, float2(-hx, 0.5), 0.02 - tilt, -0.3 + inset, 0.06, k + 11.9, t);
    h += 0.6 * ribbon(p, float2(-hx, 0.5), -0.26 - tilt, 0.0 + inset, 0.06, k + 2.3, t);
  } else {
    // Across the top-left and bottom-right corners.
    h += 1.05 * ribbon(p, float2(-hx, -0.5), -0.75 + tilt, 0.09 - inset, 0.13, k, t);
    h += 0.7 * ribbon(p, float2(-hx, -0.5), -0.6 + tilt, 0.2 - inset, 0.045, k + 3.7, t);
    h += 1.05 * ribbon(p, float2(hx, 0.5), -0.75 - tilt, -0.09 + inset, 0.13, k + 7.3, t);
    h += 0.7 * ribbon(p, float2(hx, 0.5), -0.9 - tilt, -0.2 + inset, 0.045, k + 11.9, t);
  }
  h *= uIntensity * (0.4 + 0.6 * intro);
  return finish(GROUND + thermal(h), xy);
}
`;

/** Concentric wavy banded rings pulsing outward from uOrigin (0..1 of the view). Inner rings run hot, outer ones
 *  cool off and fade, so the far side of the view stays dark. */
export const RINGS_SKSL = `${COMMON}
uniform float2 uOrigin;

half4 main(float2 xy) {
  float2 p = screenP(xy);
  float aspect = uRes.x / uRes.y;
  float2 o = float2((uOrigin.x - 0.5) * aspect, uOrigin.y - 0.5);
  float t = uTime;
  float k = uSeed * 1.618;
  float2 d = p - o;
  // Rings from an edge read as wide ellipses (a floor seen at an angle); from the middle they're rounder.
  d.y *= 1.1 + 0.45 * abs(uOrigin.y - 0.5) * 2.0;
  float r = length(d);
  float2 dir = d / max(r, 1e-4);
  // Lobes: the radius wobbles with the angle, and the wobble slowly turns.
  float wob = snoise(dir * 1.2 + float2(t * 0.06 + k, k)) * 0.05 + snoise(dir * 2.4 + float2(-t * 0.09, k + 4.0)) * 0.02;
  float rr = r + wob * smoothstep(0.0, 0.3, r);
  float spacing = 0.15;
  float phase = rr / spacing - t * 0.38;
  float idx = floor(phase);
  float f = abs(fract(phase) - 0.5);
  float ring = 1.0 - smoothstep(0.04, 0.44, f);
  // Hot beads travel around each ring.
  float lump = 0.8 + 0.26 * snoise(dir * 2.0 + float2(idx * 1.37 + k, t * 0.1));
  // Inner rings hot, outer ones cool off and fade; the field grows out from the origin during the intro.
  float reach = 0.72 * mix(0.2, 1.0, easeOut(uIntro));
  float env = (1.15 - 0.8 * smoothstep(0.0, reach, rr)) * smoothstep(0.02, 0.14, rr);
  env *= 1.0 - smoothstep(0.62 * reach, reach, rr);
  float h = ring * lump * env * uIntensity;
  return finish(GROUND + thermal(h), xy);
}
`;

/** Rainbow orbit rings: thick prismatic bands arcing in past the top and the bottom-right corner, slowly turning,
 *  the colours sliding along each band; the middle stays dark. */
export const SWIRL_SKSL = `${COMMON}

// One orbit band of radius rad and half width wid; palette across the band (core inside, outer colour outside,
// which also glows softly outward).
float3 orbit(float2 p, float2 c, float rad, float wid, float spin, float k) {
  float2 d = p - c;
  float r = length(d);
  float2 dir = d / max(r, 1e-4);
  float rr = rad + 0.028 * snoise(dir * 1.4 + float2(spin * 0.3, k)) + 0.01 * (dir.x * sin(spin) + dir.y * cos(spin));
  float u = (r - rr) / wid;               // -1 inner edge .. 1 outer edge
  float last = uCount - 1.0;
  float slide = 0.5 * snoise(dir * 0.9 + float2(-spin * 0.5, k + 2.0));
  float x = (u * 0.5 + 0.5) * last + slide;
  float3 col = palAt(clamp(x, 0.0, last));
  float inner = smoothstep(-1.3, -0.8, u);
  float outer = u < 0.9 ? 1.0 : exp(-(u - 0.9) * 2.8) * mix(0.22, 1.0, exp(-(u - 0.9) * 9.0));
  // Thin bright filaments riding along the band.
  float fil = 1.0 - abs(fract(u * 1.5 + 0.25 + 0.1 * slide) * 2.0 - 1.0);
  float3 glint = palAt(clamp(x - 1.5, 0.0, last)) * pow(fil, 10.0) * 0.5 * smoothstep(-1.0, -0.7, u) * (1.0 - smoothstep(0.5, 0.8, u));
  return col * inner * outer + glint;
}

half4 main(float2 xy) {
  float2 p = screenP(xy);
  float hx = 0.5 * uRes.x / uRes.y;
  float t = uTime * 0.2;
  float k = uSeed * 1.913;
  float grow = mix(0.8, 1.0, easeOut(uIntro));
  float3 c = float3(0.0);
  // Two orbits whose centres sit off the top-left and bottom-right corners: a dark corridor runs between them.
  float2 c1 = float2(-hx - 0.04 + 0.03 * sin(t * 0.7 + k), -0.63 + 0.025 * cos(t * 0.5 + k));
  float2 c2 = float2(hx + 0.12 + 0.03 * cos(t * 0.6 + k), 0.64 + 0.02 * sin(t * 0.8));
  c += orbit(p, c1, 0.44 * grow, 0.085, t + k, k + 1.3);
  c += orbit(p, c2, 0.42 * grow, 0.08, -t * 1.2 + k, k + 4.1);
  c *= uIntensity * smoothstep(0.0, 0.5, uIntro);
  c = c / (1.0 + 0.3 * c);     // soft shoulder where bands overlap
  return finish(GROUND + c, xy);
}
`;

/** Soft drifting glows (lava lamp): wandering blobs in palette colours 1..4 over a deep wash of the last colour,
 *  a faint core-colour highlight, darker corners. */
export const GLOW_SKSL = `${COMMON}

half4 main(float2 xy) {
  float2 p = screenP(xy);
  float aspect = uRes.x / uRes.y;
  float t = uTime * 0.16;
  float k = uSeed * 2.37;
  float2 q = p + 0.08 * float2(snoise(p * 1.5 + float2(t, k)), snoise(p * 1.5 + float2(k, -t) + 4.3));
  float3 c = uCol[5] * 0.4 * (0.65 + 0.35 * snoise(q * 1.1 + float2(-t * 0.5, k + 9.0)));
  for (int i = 1; i < 5; i++) {
    float fi = float(i);
    float2 ctr = float2(
      0.34 * aspect * sin(t * (0.55 + 0.13 * fi) + fi * 2.4 + k),
      0.36 * cos(t * (0.42 + 0.11 * fi) + fi * 1.7 + k * 1.3));
    float rad = 0.2 + 0.05 * sin(t * 0.9 + fi * 3.1);
    float2 dd = q - ctr;
    c += uCol[i] * exp(-dot(dd, dd) / (rad * rad)) * 0.85;
  }
  float2 hc = float2(0.1 * aspect * sin(t * 0.8 + k), 0.08 * cos(t * 0.6 + k));
  float2 hd = q - hc;
  c += uCol[0] * exp(-dot(hd, hd) / 0.015) * 0.1;
  float2 v = p * float2(0.5 / max(aspect, 0.3), 1.0);
  c *= (1.0 - 0.65 * smoothstep(0.25, 0.7, length(v))) * uIntensity * smoothstep(0.0, 0.7, uIntro);
  c = c / (1.0 + 0.4 * c);
  float l = dot(c, float3(0.299, 0.587, 0.114));
  c = max(mix(float3(l), c, 1.25), 0.0);   // keep the glows saturated where they mix
  return finish(GROUND + c, xy);
}
`;

/** Animated film grain: light and dark specks, premultiplied, ~24 fps. uPx = specks per local unit. */
export const GRAIN_SKSL = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uPx;

float hash12(float2 p) {
  float3 p3 = fract(float3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

half4 main(float2 xy) {
  float frame = mod(floor(uTime * 24.0), 61.0);
  float2 cell = floor(xy * uPx) + frame * float2(37.0, 113.0);
  float n = hash12(cell) + hash12(cell + 0.5) - 1.0;
  float a = clamp(abs(n) * 1.6 * uOpacity, 0.0, 1.0);
  float v = n > 0.0 ? a : 0.0;
  return half4(half3(v), a);
}
`;

export type FxKind = 'thermal' | 'rings' | 'swirl' | 'glow';
export type EffectName = FxKind | 'grain';

export const SKSL: Record<EffectName, string> = {
  thermal: THERMAL_SKSL,
  rings: RINGS_SKSL,
  swirl: SWIRL_SKSL,
  glow: GLOW_SKSL,
  grain: GRAIN_SKSL,
};
