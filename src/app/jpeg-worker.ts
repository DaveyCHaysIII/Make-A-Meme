/** Worker side of JPEG-ify (see jpeg.ts): one job in, one decoded JPEG out. */
import { encodeJpeg, type JpegJob } from "./jpeg-encode";

// Typed by hand: the app's tsconfig has the DOM lib, not WebWorker.
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<{ id: number; job: JpegJob }>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

scope.onmessage = (e) => {
  const { id, job } = e.data;
  encodeJpeg(job, (w, h) => new OffscreenCanvas(w, h)).then(
    (bitmap) => scope.postMessage({ id, bitmap }, [bitmap]),
    (err: unknown) => scope.postMessage({ id, error: String(err) }),
  );
};
