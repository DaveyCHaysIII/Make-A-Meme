/**
 * JPEG-ify ("needs more JPEG") for layers. Encoding takes a while, so it happens off the
 * main thread and the result is cached per image and amount. Until it is ready the layer
 * draws with the last JPEG made from the same pixels, or plain if there is none.
 */
import { jpegPlan } from "../model/adjust";
import type { ImageId, Layer } from "../model/document";
import type { RgbaImage } from "../render/pixels";
import { encodeJpeg, MISSING_PIXELS, type JpegJob, type WorkerReply, type WorkerRequest } from "./jpeg-encode";

/** Amounts are rounded to this, so tiny slider moves don't start new encodes. */
const STEP = 100;

/** A worker job that hasn't answered in this long is given up on, and the worker restarted. */
export const JOB_TIMEOUT_MS = 30_000;

/** How many times a stuck or failed worker is restarted before encoding moves to the main thread. */
const WORKER_RESTARTS = 1;

/** The worker couldn't do a job; it is retried (on the main thread if the worker is gone). */
class WorkerUnavailable extends Error {}

/** The pixels couldn't be read just now (e.g. the GPU is resetting): ask again later. */
class NoPixels extends Error {}

export interface JpegHost {
  /** Changes when the image's pixels do; undefined if the image is gone. */
  revisionOf(imageId: ImageId): number | undefined;
  /** The image's pixels, premultiplied, read without stalling the main thread. */
  readPixels(imageId: ImageId): Promise<RgbaImage | undefined>;
  /** True while this image is being painted: its pixels change every frame. */
  busy(imageId: ImageId): boolean;
  /** Frees the GPU copy of a JPEG image that is no longer used. */
  release(id: ImageId): void;
  /** A JPEG became ready (or failed): draw again. */
  changed(error?: string): void;
}

interface Entry {
  readonly id: ImageId;
  readonly imageId: ImageId;
  readonly revision: number;
  readonly bitmap: ImageBitmap;
}

interface Wanted {
  readonly imageId: ImageId;
  readonly level: number;
}

const imageOfPixelsKey = (key: string) => key.slice(0, key.lastIndexOf("#"));

export class JpegFilter {
  /** Ready JPEGs by `${imageId}@${level}`. */
  private readonly entries = new Map<string, Entry>();
  private readonly byId = new Map<ImageId, Entry>();
  private readonly wanted = new Map<string, Wanted>();
  /** Keys looked up since the last sweep; the rest are freed. */
  private readonly used = new Set<string>();
  /** Keys asked for since the last sweep. */
  private readonly asked = new Set<string>();
  private readonly failed = new Set<string>();
  private running = false;
  private worker: Worker | null | undefined;
  private readonly replies = new Map<number, (reply: WorkerReply) => void>();
  private serial = 0;
  private restarts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  /** Which pixels the worker holds (`${imageId}#${revision}`). */
  private workerPixels: string | undefined;
  private waiters: (() => void)[] = [];

  constructor(private readonly host: JpegHost) {}

  /** The JPEG image to draw for a layer, if one is ready. Starts making it if not. */
  lookup(layer: Layer): ImageId | undefined {
    const amount = layer.filters?.jpeg ?? 0;
    if (amount <= 0) return undefined;
    const revision = this.host.revisionOf(layer.imageId);
    if (revision === undefined) return undefined;
    // Mid-stroke the pixels change every frame, and a JPEG of the old ones would hide the
    // stroke: draw the layer plain until the stroke ends (its revision changes then).
    if (this.host.busy(layer.imageId)) return undefined;
    const level = Math.max(1, Math.round(amount * STEP));
    const key = `${layer.imageId}@${level}`;
    const exact = this.entries.get(key);
    if (exact && exact.revision === revision) {
      this.used.add(key);
      return exact.id;
    }
    this.asked.add(key);
    if (!this.failed.has(`${key}#${revision}`)) {
      // Re-inserted so the newest request is last.
      this.wanted.delete(key);
      this.wanted.set(key, { imageId: layer.imageId, level });
      queueMicrotask(() => this.pump());
    }
    // Meanwhile, the nearest JPEG made from the same pixels.
    let best: [string, Entry] | undefined;
    for (const [k, e] of this.entries) {
      if (e.imageId !== layer.imageId || e.revision !== revision) continue;
      const d = Math.abs(Number(k.slice(k.lastIndexOf("@") + 1)) - level);
      if (!best || d < Math.abs(Number(best[0].slice(best[0].lastIndexOf("@") + 1)) - level)) best = [k, e];
    }
    if (!best) return undefined;
    this.used.add(best[0]);
    return best[1].id;
  }

  /** The decoded JPEG for an id lookup() returned. */
  image(id: ImageId): ImageBitmap | undefined {
    return this.byId.get(id)?.bitmap;
  }

  /**
   * Frees JPEGs no layer looked up since the last sweep, and forgets requests nobody made
   * again (a slider dragged past them). Call after each composite of the document.
   */
  sweep(): void {
    for (const [key, e] of this.entries) {
      if (this.used.has(key)) continue;
      this.drop(key, e);
    }
    // Requests nobody asked for again were made by a slider that has moved on. The newest
    // one per image still matters (a frame may not have been drawn since): keep that.
    const newest = new Map<ImageId, string>();
    for (const [key, w] of this.wanted) newest.set(w.imageId, key);
    for (const [key, w] of [...this.wanted]) if (!this.asked.has(key) && newest.get(w.imageId) !== key) this.wanted.delete(key);
    this.used.clear();
    this.asked.clear();
    this.releaseWorkerPixels();
  }

  /** True once a JPEG has been made in the worker (false if it fell back to the main thread). */
  get usesWorker(): boolean {
    return !!this.worker && this.workerPixels !== undefined;
  }

  /** True when nothing is being encoded or waiting to be. */
  get idle(): boolean {
    return !this.running && this.wanted.size === 0;
  }

  /** Resolves once nothing is being encoded or waiting to be. */
  settled(): Promise<void> {
    if (this.idle) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  dispose(): void {
    for (const [key, e] of this.entries) this.drop(key, e);
    this.wanted.clear();
    clearTimeout(this.retryTimer);
    this.worker?.terminate();
    this.worker = null;
  }

  private drop(key: string, e: Entry): void {
    this.entries.delete(key);
    this.byId.delete(e.id);
    this.host.release(e.id);
    e.bitmap.close();
  }

  private pump(): void {
    if (this.running) return;
    if (this.wanted.size === 0) {
      const waiters = this.waiters;
      this.waiters = [];
      waiters.forEach((w) => w());
      return;
    }
    // The newest request first: that is what the user is looking at. Images being painted
    // wait for their stroke to end.
    const ready = [...this.wanted.entries()].filter(([, w]) => !this.host.busy(w.imageId));
    if (ready.length === 0) {
      this.retryTimer ??= setTimeout(() => {
        this.retryTimer = undefined;
        this.pump();
      }, 100);
      return;
    }
    const [key, want] = ready[ready.length - 1]!;
    this.wanted.delete(key);
    const revision = this.host.revisionOf(want.imageId);
    if (revision === undefined) {
      this.pump();
      return;
    }
    const plan = jpegPlan(want.level / STEP);
    this.running = true;
    this.encode(`${want.imageId}#${revision}`, want.imageId, plan.quality, plan.rounds).then(
      (bitmap) => {
        this.running = false;
        if (this.host.revisionOf(want.imageId) === undefined) {
          bitmap.close();
        } else {
          const old = this.entries.get(key);
          if (old) this.drop(key, old);
          const entry: Entry = { id: `jpeg:${++this.serial}`, imageId: want.imageId, revision, bitmap };
          this.entries.set(key, entry);
          this.byId.set(entry.id, entry);
          this.host.changed();
        }
        this.pump();
      },
      (err: unknown) => {
        this.running = false;
        if (err instanceof WorkerUnavailable) {
          // Try again (on the main thread if the worker is gone).
          if (!this.wanted.has(key)) this.wanted.set(key, want);
        } else if (!(err instanceof NoPixels)) {
          // NoPixels is dropped quietly: the next frame that needs this JPEG asks again.
          this.failed.add(`${key}#${revision}`);
          this.host.changed(`Couldn't JPEG-ify: ${err instanceof Error ? err.message : String(err)}`);
        }
        this.pump();
      },
    );
  }

  /**
   * In the worker if it can draw there, else here. The worker keeps the last pixels it was
   * sent, so trying amounts on the same pixels (a slider drag) reads nothing back again.
   */
  private async encode(pixelsKey: string, imageId: ImageId, quality: number, rounds: number): Promise<ImageBitmap> {
    const worker = this.getWorker();
    const send = !worker || this.workerPixels !== pixelsKey;
    const pixels = send ? await this.host.readPixels(imageId) : undefined;
    if (send && !pixels) throw new NoPixels("the layer's pixels can't be read right now");
    if (worker && this.worker === worker) {
      const id = ++this.serial;
      const message: WorkerRequest = { id, pixelsKey, pixels, quality, rounds };
      this.workerPixels = pixelsKey;
      const reply = await new Promise<WorkerReply>((resolve) => {
        const timer = setTimeout(() => {
          // Stuck (e.g. the worker ran out of memory without an error event).
          this.replies.delete(id);
          this.restartWorker();
          resolve({ id, error: "JPEG worker timed out" });
        }, JOB_TIMEOUT_MS);
        this.replies.set(id, (r) => {
          clearTimeout(timer);
          resolve(r);
        });
        worker.postMessage(message, pixels ? [pixels.data.buffer] : []);
      });
      if ("bitmap" in reply) return reply.bitmap;
      this.workerPixels = undefined;
      if (reply.error !== MISSING_PIXELS) this.restartWorker();
      throw new WorkerUnavailable(reply.error);
    }
    if (!pixels) throw new NoPixels("the layer's pixels can't be read right now");
    // The fallback where workers can't draw: the encode itself is async in the browser, but
    // preparing the canvas costs a frame or two on a 4K layer.
    const job: JpegJob = { pixels, quality, rounds };
    return encodeJpeg(job, (w, h) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      return c;
    });
  }

  /** Ends the worker. It is started again for the next job, or, after too many restarts, not at all. */
  private restartWorker(): void {
    for (const [id, reply] of this.replies) reply({ id, error: "JPEG worker failed" });
    this.replies.clear();
    this.worker?.terminate();
    this.workerPixels = undefined;
    this.worker = this.restarts++ < WORKER_RESTARTS ? undefined : null;
  }

  /** Tells the worker to let go of pixels nothing will encode again (up to 64 MB). */
  private releaseWorkerPixels(): void {
    const held = this.workerPixels;
    if (!held || this.running || !this.worker) return;
    const imageId = imageOfPixelsKey(held);
    for (const e of this.entries.values()) if (e.imageId === imageId) return;
    for (const w of this.wanted.values()) if (w.imageId === imageId) return;
    this.worker.postMessage({ id: 0, release: true } satisfies WorkerRequest);
    this.workerPixels = undefined;
  }

  private getWorker(): Worker | null {
    if (this.worker !== undefined) return this.worker;
    try {
      const worker = new Worker(new URL("./jpeg-worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (e: MessageEvent<WorkerReply>) => {
        const reply = this.replies.get(e.data.id);
        this.replies.delete(e.data.id);
        reply?.(e.data);
      };
      // The worker didn't load or crashed: fail what it holds, so those encodes retry.
      worker.onerror = () => this.restartWorker();
      this.worker = worker;
    } catch {
      this.worker = null;
    }
    return this.worker;
  }
}
