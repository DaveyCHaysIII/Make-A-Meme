/**
 * Encodes the finished meme off the main thread (export-worker.ts). Where a worker can't
 * run or can't draw (some Linux web views have no OffscreenCanvas in workers), it encodes
 * on the main thread: the heavy parts there are async in the browser, and the pixel loops
 * cost a few frames on a 4K canvas, once per save.
 */
import { encodeJpeg, encodePngFast, JPEG_QUALITY, type ExportFormat, type ExportReply, type ExportRequest } from "./export-encode";
import type { RgbaImage } from "../render/pixels";

/** Longest wait for the worker before encoding on the main thread instead. */
const WORKER_TIMEOUT_MS = 20_000;

let worker: Worker | null | undefined;
let nextId = 1;
const replies = new Map<number, (r: ExportReply) => void>();

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const w = new Worker(new URL("./export-worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e: MessageEvent<ExportReply>) => {
      replies.get(e.data.id)?.(e.data);
      replies.delete(e.data.id);
    };
    w.onerror = () => {
      for (const [id, reply] of replies) reply({ id, error: "export worker failed" });
      replies.clear();
      w.terminate();
      worker = null;
    };
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

function onMainThread(pixels: RgbaImage, format: ExportFormat): Promise<Blob> {
  const canvas = (w: number, h: number) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  };
  return format === "png" ? encodePngFast(pixels, canvas) : encodeJpeg(pixels, JPEG_QUALITY, canvas);
}

/** Encodes straight-alpha pixels as a PNG or JPEG file. */
export async function encodeImage(pixels: RgbaImage, format: ExportFormat): Promise<Blob> {
  const w = getWorker();
  if (w) {
    const id = nextId++;
    const reply = await new Promise<ExportReply>((resolve) => {
      const timer = setTimeout(() => {
        replies.delete(id);
        resolve({ id, error: "export worker timed out" });
      }, WORKER_TIMEOUT_MS);
      replies.set(id, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      // A copy goes to the worker: the caller may still need the pixels (the clipboard).
      w.postMessage({ id, format, pixels } satisfies ExportRequest);
    });
    if ("blob" in reply) return reply.blob;
  }
  return onMainThread(pixels, format);
}
