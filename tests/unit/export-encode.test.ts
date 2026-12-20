import { inflateSync, crc32 as nodeCrc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { crc32, encodePng, filterRows, flattenOnWhite, formatOfName, isOpaque } from "../../src/app/export-encode";

/** Reads a PNG's chunks back, checking each CRC. */
function chunks(png: Uint8Array): { type: string; data: Uint8Array }[] {
  expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const out: { type: string; data: Uint8Array }[] = [];
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + length);
    expect(view.getUint32(at + 8 + length)).toBe(nodeCrc32(png.subarray(at + 4, at + 8 + length)));
    out.push({ type, data });
    at += 12 + length;
  }
  return out;
}

/** Undoes filter 1 (Sub) row by row. */
function unfilter(raw: Uint8Array, width: number, height: number): Uint8Array {
  const stride = width * 4;
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (stride + 1)]).toBe(1);
    for (let i = 0; i < stride; i++) {
      const left = i >= 4 ? out[y * stride + i - 4]! : 0;
      out[y * stride + i] = (raw[y * (stride + 1) + 1 + i]! + left) & 0xff;
    }
  }
  return out;
}

describe("PNG export", () => {
  it("writes the exact straight-alpha pixels, nearly transparent ones included", async () => {
    const width = 5;
    const height = 3;
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < data.length; i++) data[i] = (i * 37 + 11) & 0xff;
    data[3] = 1; // a nearly transparent pixel keeps its colour
    const png = new Uint8Array(await (await encodePng({ width, height, data })).arrayBuffer());
    const [ihdr, idat, iend] = chunks(png);
    expect(ihdr!.type).toBe("IHDR");
    const v = new DataView(ihdr!.data.buffer, ihdr!.data.byteOffset);
    expect([v.getUint32(0), v.getUint32(4), ...ihdr!.data.subarray(8)]).toEqual([width, height, 8, 6, 0, 0, 0]);
    expect(idat!.type).toBe("IDAT");
    expect(iend).toEqual({ type: "IEND", data: new Uint8Array(0) });
    expect([...unfilter(inflateSync(idat!.data), width, height)]).toEqual([...data]);
  });

  it("filters a one-pixel-wide image", () => {
    expect([...filterRows({ width: 1, height: 2, data: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]) })]).toEqual([1, 1, 2, 3, 4, 1, 5, 6, 7, 8]);
  });

  it("computes the standard CRC-32", () => {
    const bytes = new TextEncoder().encode("IEND");
    expect((crc32(bytes) ^ 0xffffffff) >>> 0).toBe(nodeCrc32(bytes));
  });
});

describe("JPEG export", () => {
  it("puts transparent pixels over white and makes everything opaque", () => {
    const out = flattenOnWhite({ width: 3, height: 1, data: new Uint8Array([0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 128]) });
    expect([...out]).toEqual([255, 255, 255, 255, 255, 0, 0, 255, 127, 127, 127, 255]);
  });

  it("picks the format from the file name", () => {
    expect(formatOfName("meme.jpg")).toBe("jpeg");
    expect(formatOfName("C:\\memes\\Meme.JPEG")).toBe("jpeg");
    expect(formatOfName("meme.png")).toBe("png");
    expect(formatOfName("meme")).toBe("png");
  });
});

it("isOpaque is true only when every alpha is 255", () => {
  const img = (alphas: number[]) => ({ width: alphas.length, height: 1, data: Uint8Array.from(alphas.flatMap((a) => [9, 9, 9, a])) });
  expect(isOpaque(img([255, 255, 255]))).toBe(true);
  expect(isOpaque(img([255, 254, 255]))).toBe(false);
  expect(isOpaque(img([0]))).toBe(false);
});
