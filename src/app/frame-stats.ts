/**
 * Frame timing for the speed pass (M7): what the status bar shows while frame timing is
 * on (Ctrl+Shift+F), so a person can check the 60 fps target on their own PC. Pure: the
 * editor feeds it times.
 */

/** How many frames the averages cover. */
export const FRAME_WINDOW = 30;
/** Frames further apart than this aren't one continuous interaction, so give no rate. */
export const RATE_GAP_MS = 250;

export interface FrameSummary {
  /** Frames drawn per second while drawing continuously (a drag, a slider); undefined when idle. */
  fps: number | undefined;
  /** Main-thread time a frame took, on average. */
  cpuMs: number;
  /** GPU time a frame took, on average; undefined if the GPU can't time itself. */
  gpuMs: number | undefined;
}

export class FrameStats {
  private readonly cpu: number[] = [];
  private readonly gpu: number[] = [];
  private readonly at: number[] = [];

  /** A frame drawn at `time` (ms) that took `cpuMs` on the main thread. */
  record(time: number, cpuMs: number): void {
    push(this.at, time);
    push(this.cpu, cpuMs);
  }

  /** A GPU timing that came back (a few frames after its frame). */
  recordGpu(ms: number): void {
    push(this.gpu, ms);
  }

  clear(): void {
    this.cpu.length = 0;
    this.gpu.length = 0;
    this.at.length = 0;
  }

  summary(): FrameSummary {
    return { fps: this.rate(), cpuMs: average(this.cpu) ?? 0, gpuMs: average(this.gpu) };
  }

  /** The rate over the latest run of frames that follow each other closely. */
  private rate(): number | undefined {
    const t = this.at;
    let first = t.length - 1;
    while (first > 0 && t[first]! - t[first - 1]! <= RATE_GAP_MS) first--;
    const frames = t.length - 1 - first;
    if (frames < 5) return undefined;
    return (frames * 1000) / (t[t.length - 1]! - t[first]!);
  }
}

/** "60 fps · CPU 2.1 ms · GPU 4.8 ms", or with "GPU n/a" if the GPU can't time itself. */
export function formatFrameSummary(s: FrameSummary): string {
  const fps = s.fps === undefined ? "idle" : `${Math.round(s.fps)} fps`;
  const gpu = s.gpuMs === undefined ? "GPU n/a" : `GPU ${s.gpuMs.toFixed(1)} ms`;
  return `${fps} · CPU ${s.cpuMs.toFixed(1)} ms · ${gpu}`;
}

function push(list: number[], v: number): void {
  list.push(v);
  if (list.length > FRAME_WINDOW) list.shift();
}

function average(list: readonly number[]): number | undefined {
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : undefined;
}
