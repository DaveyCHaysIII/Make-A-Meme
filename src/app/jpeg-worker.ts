/** Worker side of JPEG-ify (see jpeg.ts): one job in, one decoded JPEG out. */
import { encodeJpeg, MISSING_PIXELS, type WorkerReply, type WorkerRequest } from "./jpeg-encode";
import type { RgbaImage } from "../render/pixels";

// Typed by hand: the app's tsconfig has the DOM lib, not WebWorker.
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerReply, transfer?: Transferable[]): void;
};

/** The last pixels sent, kept for the next job on the same pixels. */
let held: { key: string; pixels: RgbaImage } | undefined;

scope.onmessage = (e) => {
  if ("release" in e.data) {
    held = undefined;
    return;
  }
  const { id, pixelsKey, quality, rounds } = e.data;
  if (e.data.pixels) held = { key: pixelsKey, pixels: e.data.pixels };
  if (!held || held.key !== pixelsKey) {
    scope.postMessage({ id, error: MISSING_PIXELS });
    return;
  }
  encodeJpeg({ pixels: held.pixels, quality, rounds }, (w, h) => new OffscreenCanvas(w, h)).then(
    (bitmap) => scope.postMessage({ id, bitmap }, [bitmap]),
    (err: unknown) => scope.postMessage({ id, error: String(err) }),
  );
};
