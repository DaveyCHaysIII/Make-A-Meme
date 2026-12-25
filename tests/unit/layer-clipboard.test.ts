import { describe, expect, it } from "vitest";
import { matchesSignature, signatureOf } from "../../src/app/layer-clipboard";

function picture(width: number, height: number, at: (x: number, y: number) => [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4);
  return { width, height, data };
}

const gradient = (x: number, y: number): [number, number, number, number] => [x % 256, y % 256, (x + y) % 256, 255];

describe("layer clipboard signature (#119)", () => {
  it("matches the picture it was taken of", () => {
    const p = picture(120, 80, gradient);
    expect(matchesSignature(signatureOf(p), p)).toBe(true);
  });

  it("still matches after a small round-trip drift or lost alpha", () => {
    const p = picture(120, 80, gradient);
    const drifted = picture(120, 80, (x, y) => {
      const [r, g, b] = gradient(x, y);
      return [Math.max(0, r - 2), Math.min(255, g + 2), b, 255];
    });
    expect(matchesSignature(signatureOf(p), drifted)).toBe(true);
  });

  it("doesn't match another picture of the same size, or a different size", () => {
    const p = picture(120, 80, gradient);
    expect(matchesSignature(signatureOf(p), picture(120, 80, () => [10, 200, 30, 255]))).toBe(false);
    expect(matchesSignature(signatureOf(p), picture(121, 80, gradient))).toBe(false);
  });

  it("ignores pixels that weren't fully opaque", () => {
    const soft = picture(50, 50, () => [255, 0, 0, 128]);
    const sig = signatureOf(soft);
    expect(sig.samples).toHaveLength(0);
    // Windows can premultiply or drop alpha: only the size can be checked then.
    expect(matchesSignature(sig, picture(50, 50, () => [128, 0, 0, 255]))).toBe(true);
  });

  it("works on a picture only 1 pixel across", () => {
    const p = picture(1, 1, () => [1, 2, 3, 255]);
    expect(matchesSignature(signatureOf(p), p)).toBe(true);
  });
});
