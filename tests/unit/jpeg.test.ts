import { describe, expect, it, vi } from "vitest";
import { JpegFilter, type JpegHost } from "../../src/app/jpeg";
import type { ImageLayer } from "../../src/model/document";

const layer = (imageId: string, jpeg: number): ImageLayer => ({
  kind: "image",
  id: `L-${imageId}`,
  name: imageId,
  imageId,
  width: 4,
  height: 4,
  visible: true,
  opacity: 1,
  blendMode: "normal",
  transform: { x: 2, y: 2, scaleX: 1, scaleY: 1, rotation: 0 },
  filters: { deepFry: 0, jpeg, posterize: 0 },
});

function host(over: Partial<JpegHost> = {}): JpegHost {
  return {
    revisionOf: () => 0,
    readPixels: () => Promise.resolve(undefined),
    busy: () => false,
    release: () => {},
    changed: vi.fn(),
    ...over,
  };
}

describe("JpegFilter", () => {
  it("asks for nothing for a layer that is being painted", async () => {
    const readPixels = vi.fn(() => Promise.resolve(undefined));
    const f = new JpegFilter(host({ busy: (id) => id === "a", readPixels }));
    expect(f.lookup(layer("a", 0.5))).toBeUndefined();
    expect(f.idle).toBe(true);
    await f.settled();
    expect(readPixels).not.toHaveBeenCalled();
  });

  it("waits only for the image being painted, not for others", async () => {
    const readPixels = vi.fn(() => Promise.resolve(undefined));
    const f = new JpegFilter(host({ busy: (id) => id === "a", readPixels }));
    f.lookup(layer("b", 0.5));
    await f.settled();
    expect(readPixels).toHaveBeenCalledWith("b");
  });

  it("pixels that can't be read right now are asked for again later, without an error", async () => {
    const h = host();
    const f = new JpegFilter(h);
    f.lookup(layer("a", 0.5));
    expect(f.idle).toBe(false);
    await f.settled();
    expect(h.changed).not.toHaveBeenCalled();
    // Not marked as failed: the next frame asks again.
    f.lookup(layer("a", 0.5));
    expect(f.idle).toBe(false);
    await f.settled();
  });

  it("does nothing for layers without JPEG", () => {
    const f = new JpegFilter(host());
    expect(f.lookup(layer("a", 0))).toBeUndefined();
    expect(f.idle).toBe(true);
  });
});
