import { describe, expect, it } from "vitest";
import { FRAME_WINDOW, FrameStats, formatFrameSummary, RATE_GAP_MS } from "../../src/app/frame-stats";

describe("FrameStats", () => {
  it("gives the rate of frames drawn back to back, and the average times", () => {
    const s = new FrameStats();
    for (let i = 0; i <= 20; i++) s.record(1000 + i * 20, 2);
    s.recordGpu(4);
    s.recordGpu(6);
    const r = s.summary();
    expect(r.fps).toBeCloseTo(50);
    expect(r.cpuMs).toBe(2);
    expect(r.gpuMs).toBe(5);
  });

  it("gives no rate when idle: too few frames, or a pause before the latest", () => {
    const s = new FrameStats();
    for (let i = 0; i < 3; i++) s.record(i * 16, 1);
    expect(s.summary().fps).toBeUndefined();
    for (let i = 0; i < 10; i++) s.record(100 + i * 16, 1);
    s.record(100 + 9 * 16 + RATE_GAP_MS + 1, 1);
    expect(s.summary().fps).toBeUndefined();
  });

  it("averages only the latest frames", () => {
    const s = new FrameStats();
    for (let i = 0; i < FRAME_WINDOW; i++) s.record(i * 16, 100);
    for (let i = 0; i < FRAME_WINDOW; i++) s.record(1000 + i * 16, 1);
    expect(s.summary().cpuMs).toBe(1);
  });

  it("has no GPU time when the GPU can't time itself", () => {
    const s = new FrameStats();
    s.record(0, 1);
    expect(s.summary().gpuMs).toBeUndefined();
    s.clear();
    expect(s.summary()).toEqual({ fps: undefined, cpuMs: 0, gpuMs: undefined });
  });
});

describe("formatFrameSummary", () => {
  it("reads as a short status bar line", () => {
    expect(formatFrameSummary({ fps: 59.6, cpuMs: 2.14, gpuMs: 4.81 })).toBe("60 fps · CPU 2.1 ms · GPU 4.8 ms");
    expect(formatFrameSummary({ fps: undefined, cpuMs: 0.5, gpuMs: undefined })).toBe("idle · CPU 0.5 ms · GPU n/a");
  });
});
