/** Worker side of exporting (see export.ts): one image in, one encoded file out. */
import { encodeJpeg, encodePngFast, JPEG_QUALITY, type ExportReply, type ExportRequest } from "./export-encode";

// Typed by hand: the app's tsconfig has the DOM lib, not WebWorker.
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<ExportRequest>) => void) | null;
  postMessage(message: ExportReply): void;
};

scope.onmessage = (e) => {
  const { id, format, pixels } = e.data;
  const canvas = (w: number, h: number) => new OffscreenCanvas(w, h);
  const job = format === "png" ? encodePngFast(pixels, canvas) : encodeJpeg(pixels, JPEG_QUALITY, canvas);
  job.then(
    (blob) => scope.postMessage({ id, blob }),
    (err: unknown) => scope.postMessage({ id, error: String(err) }),
  );
};
