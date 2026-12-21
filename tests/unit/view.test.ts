import { describe, expect, it } from "vitest";
import { docToScreen, fitView, MAX_ZOOM, MIN_ZOOM, pinchFactor, screenToDoc, wheelFactor, wheelSource, zoomAt } from "../../src/render/view";

describe("view math", () => {
  it("fit never enlarges unless asked", () => {
    expect(fitView(100, 50, 1000, 800).zoom).toBe(1);
    expect(fitView(100, 50, 1000, 800, true).zoom).toBeCloseTo((1000 - 48) / 100);
  });

  it("fit centres the document", () => {
    const v = fitView(2000, 1000, 1048, 1048);
    expect(v.zoom).toBeCloseTo(0.5);
    expect(v.offsetX).toBeCloseTo(24);
    expect(v.offsetY).toBeCloseTo(274);
  });

  it("zoomAt keeps the point under the cursor fixed", () => {
    const v = { zoom: 0.5, offsetX: 30, offsetY: 40 };
    const before = screenToDoc(v, 200, 150);
    const z = zoomAt(v, 3, 200, 150);
    expect(z.zoom).toBeCloseTo(1.5);
    const after = screenToDoc(z, 200, 150);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });

  it("zoom is clamped to 5%–3200%", () => {
    const v = { zoom: 1, offsetX: 0, offsetY: 0 };
    expect(zoomAt(v, 1000, 0, 0).zoom).toBe(MAX_ZOOM);
    expect(zoomAt(v, 0.0001, 0, 0).zoom).toBe(MIN_ZOOM);
  });

  it("screen and doc conversions are inverses", () => {
    const v = { zoom: 2.5, offsetX: -13, offsetY: 7 };
    const [x, y] = docToScreen(v, ...screenToDoc(v, 321, 123));
    expect(x).toBeCloseTo(321);
    expect(y).toBeCloseTo(123);
  });

  it("wheel up zooms in, down zooms out, about 10% per notch", () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1.1);
    expect(wheelFactor(-100)).toBeLessThan(1.13);
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(-3, 1)).toBeCloseTo(wheelFactor(-99));
  });
});

describe("touchpad or mouse wheel (#48)", () => {
  const ev = (deltaX: number, deltaY: number, deltaMode = 0) => ({ deltaX, deltaY, deltaMode });
  it("takes whole notches straight up or down for a mouse wheel", () => {
    expect(wheelSource(ev(0, 100))).toBe("mouse");
    expect(wheelSource(ev(0, -200))).toBe("mouse");
    expect(wheelSource(ev(0, -40))).toBe("mouse");
    expect(wheelSource(ev(0, 3, 1))).toBe("mouse"); // lines
  });
  it("takes small, fractional or sideways steps for a touchpad", () => {
    expect(wheelSource(ev(0, 4))).toBe("touchpad");
    expect(wheelSource(ev(0, 52.5))).toBe("touchpad");
    expect(wheelSource(ev(-12, 30))).toBe("touchpad");
    expect(wheelSource(ev(100, 0))).toBe("touchpad"); // Shift+wheel pans sideways
  });
  it("zooms about 10% for a pinch step of 10", () => {
    expect(pinchFactor(-10)).toBeCloseTo(1.105, 2);
    expect(pinchFactor(10)).toBeCloseTo(1 / 1.105, 2);
    expect(pinchFactor(0)).toBe(1);
  });
});
