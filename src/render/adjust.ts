/**
 * Colour adjustments and fun filters, shared by the GPU shader (as GLSL) and the CPU
 * reference (as TS). Keep the two in step: tests compare them.
 *
 * Everything works on straight (unpremultiplied) sRGB values in 0..1, in this order:
 * 1. deep-fry sharpening (needs the layer's neighbouring pixels),
 * 2. brightness, contrast, hue, saturation / black & white,
 * 3. deep-fry colour (more contrast and saturation, a warm cast, noise),
 * 4. posterize.
 * JPEG-ify happens before all of this, on the layer's pixels (see app/jpeg.ts).
 */
import type { Adjustments, Filters } from "../model/adjust";

export type Rgb = [number, number, number];

const LUMA: Rgb = [0.2126, 0.7152, 0.0722];

const luma = (c: Rgb) => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function contrastFactor(contrast: number): number {
  return contrast >= 0 ? 1 + 3 * contrast : 1 + contrast;
}

/** Hue rotation about the grey axis (the CSS hue-rotate() matrix), row-major 3×3. */
export function hueMatrix(degrees: number): number[] {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [
    0.213 + c * 0.787 - s * 0.213,
    0.715 - c * 0.715 - s * 0.715,
    0.072 - c * 0.072 + s * 0.928,
    0.213 - c * 0.213 + s * 0.143,
    0.715 + c * 0.285 + s * 0.14,
    0.072 - c * 0.072 - s * 0.283,
    0.213 - c * 0.213 - s * 0.787,
    0.715 - c * 0.715 + s * 0.715,
    0.072 + c * 0.928 + s * 0.072,
  ];
}

/** A hash of a whole-pixel position, 0..1: the same noise grain for a pixel every frame. */
export function pixelNoise(x: number, y: number): number {
  const qx = (Math.floor(x) + 65536) >>> 0;
  const qy = (Math.floor(y) + 65536) >>> 0;
  return pcg((qx + pcg(qy)) >>> 0) / 4294967295;
}

function pcg(v: number): number {
  const state = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
  return ((word >>> 22) ^ word) >>> 0;
}

export interface FilterInput {
  /** The pixel, straight. */
  color: Rgb;
  /** Mean of the four neighbours one layer pixel away, straight (for sharpening). */
  neighbours: Rgb;
  /** pixelNoise() at the pixel's layer position. */
  noise: number;
}

/** Steps 1-4 above. */
export function adjustPixel(input: FilterInput, adj: Adjustments, f: Filters): Rgb {
  const k = f.deepFry;
  let c: Rgb = [...input.color];
  if (k > 0) c = c.map((v, i) => v + 1.5 * k * (v - input.neighbours[i]!)) as Rgb;

  c = c.map((v) => v + adj.brightness) as Rgb;
  const cf = contrastFactor(adj.contrast);
  c = c.map((v) => (v - 0.5) * cf + 0.5) as Rgb;
  if (adj.hue !== 0) {
    const m = hueMatrix(adj.hue);
    c = [0, 1, 2].map((r) => m[r * 3]! * c[0] + m[r * 3 + 1]! * c[1] + m[r * 3 + 2]! * c[2]) as Rgb;
  }
  const sat = adj.bw ? 0 : adj.saturation;
  let l = luma(c);
  c = c.map((v) => l + (v - l) * sat) as Rgb;

  if (k > 0) {
    c = c.map((v) => (clamp01(v) - 0.5) * (1 + 1.5 * k) + 0.5) as Rgb;
    l = luma(c);
    c = c.map((v) => l + (v - l) * (1 + 1.5 * k)) as Rgb;
    const warm: Rgb = [0.12, 0.02, -0.12];
    c = c.map((v, i) => v + warm[i]! * k + (input.noise - 0.5) * 0.3 * k) as Rgb;
  }
  c = c.map(clamp01) as Rgb;

  if (f.posterize >= 2) {
    const n = f.posterize - 1;
    c = c.map((v) => Math.floor(v * n + 0.5) / n) as Rgb;
  }
  return c;
}

/** The GLSL version of the above. Needs `straightAt(vec2 local)` defined by the shader. */
export const ADJUST_GLSL = /* glsl */ `
uniform float u_brightness;
uniform float u_contrast;   // contrastFactor()
uniform mat3 u_hue;         // hueMatrix(), column-major
uniform bool u_hasHue;
uniform float u_saturation; // 0 for black & white
uniform float u_deepFry;
uniform float u_posterize;  // levels, 0 for off

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

uint pcg(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

float pixelNoise(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p)) + 65536);
  return float(pcg(q.x + pcg(q.y))) / 4294967295.0;
}

vec3 adjustPixel(vec3 color, vec2 local) {
  float k = u_deepFry;
  vec3 c = color;
  if (k > 0.0) {
    vec3 nb = (straightAt(local + vec2(1.0, 0.0)) + straightAt(local - vec2(1.0, 0.0)) +
               straightAt(local + vec2(0.0, 1.0)) + straightAt(local - vec2(0.0, 1.0))) * 0.25;
    c += 1.5 * k * (c - nb);
  }
  c += u_brightness;
  c = (c - 0.5) * u_contrast + 0.5;
  if (u_hasHue) c = u_hue * c;
  float l = dot(c, LUMA);
  c = l + (c - l) * u_saturation;
  if (k > 0.0) {
    c = (clamp(c, 0.0, 1.0) - 0.5) * (1.0 + 1.5 * k) + 0.5;
    l = dot(c, LUMA);
    c = l + (c - l) * (1.0 + 1.5 * k);
    c += vec3(0.12, 0.02, -0.12) * k + (pixelNoise(local) - 0.5) * 0.3 * k;
  }
  c = clamp(c, 0.0, 1.0);
  if (u_posterize >= 2.0) {
    float n = u_posterize - 1.0;
    c = floor(c * n + 0.5) / n;
  }
  return c;
}
`;
