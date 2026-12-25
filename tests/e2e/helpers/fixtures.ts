import { expect, type Page } from "@playwright/test";
import type { Cutout } from "../../../src/model/cutout";
import type { LayerProps, RawImage, StrokeReplay, TestHooks } from "../../../src/app/test-hooks";

export type { RawImage };

/** Deterministic test images, straight-alpha RGBA. */
export function gradient(width: number, height: number, alpha = 255): RawImage {
  const data: number[] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      data.push(Math.round((x / Math.max(1, width - 1)) * 255), Math.round((y / Math.max(1, height - 1)) * 255), 128, alpha);
  return { width, height, data };
}

export function solid(width: number, height: number, rgba: [number, number, number, number]): RawImage {
  return { width, height, data: Array.from({ length: width * height }, () => rgba).flat() };
}

/** Concentric rings with a transparent outside: exercises alpha edges and blending. */
export function rings(size: number): RawImage {
  const data: number[] = [];
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - c, y - c) / c;
      const band = Math.floor(d * 4) % 2;
      data.push(band ? 240 : 30, band ? 200 : 60, band ? 40 : 220, d > 1 ? 0 : band ? 255 : 160);
    }
  return { width: size, height: size, data };
}

/**
 * Opens the app and waits until it's ready. `waitUntil: "domcontentloaded"` doesn't wait for
 * the page's fonts, for tests that hold a font back (the tool bar's app name uses Anton).
 */
export async function openApp(page: Page, opts: { waitUntil?: "load" | "domcontentloaded" } = {}): Promise<void> {
  await page.goto("/", { waitUntil: opts.waitUntil ?? "load" });
  await expect(page.getByTestId("status")).toHaveAttribute("data-gl", "ok");
  // The status bar is drawn before the keyboard shortcuts are attached; a Ctrl+O sent in
  // between was lost and the test timed out waiting for the file dialog.
  await expect(page.locator("html")).toHaveAttribute("data-ready", "true");
}

export function hooks(page: Page) {
  const call = <K extends keyof TestHooks>(name: K, ...args: Parameters<TestHooks[K]>) =>
    page.evaluate(
      ([n, a]) => {
        const h = (window as unknown as { __makeAMeme: Record<string, (...x: unknown[]) => unknown> }).__makeAMeme;
        return h[n as string]!(...(a as unknown[]));
      },
      [name, args] as const,
    ) as Promise<ReturnType<TestHooks[K]>>;
  return {
    newDocument: (w: number, h: number) => call("newDocument", w, h),
    addRawLayer: (img: RawImage, props?: LayerProps) => call("addRawLayer", img, props),
    readPixels: (preview?: boolean, ghost?: { layerId: string; alpha: number }, region?: { x: number; y: number; width: number; height: number }) =>
      call("readPixels", preview, ghost, region),
    readViewPixels: () => call("readViewPixels"),
    crop: () => call("crop"),
    readOutput: () => call("readOutput"),
    readMask: (cutout: Cutout, w: number, h: number) => call("readMask", cutout, w, h),
    layerNames: () => call("layerNames"),
    layerXs: () => call("layerXs"),
    layer: (name: string) => call("layer", name),
    selectedName: () => call("selectedName"),
    view: () => call("view"),
    fileNames: () => call("fileNames"),
    undoDepth: () => call("undoDepth"),
    undoLabel: () => call("undoLabel"),
    render: () => call("render"),
    replayStroke: (stroke: StrokeReplay) => call("replayStroke", stroke),
    paintPixels: (name: string, mask?: boolean) => call("paintPixels", name, mask),
    brushColor: () => call("brushColor"),
    selectLayer: (name: string | null) => call("selectLayer", name),
    imageCounts: () => call("imageCounts"),
    renderTargets: () => call("renderTargets"),
    checkImages: () => call("checkImages"),
    jpegSettled: () => call("jpegSettled"),
    jpegPixels: (name: string) => call("jpegPixels", name),
    jpegInWorker: () => call("jpegInWorker"),
    addTextLayer: (spec: Parameters<TestHooks["addTextLayer"]>[0]) => call("addTextLayer", spec),
    addFont: (family: string, base64: string) => call("addFont", family, base64),
    listFont: (family: string, refresh?: boolean) => call("listFont", family, refresh),
    textEditing: () => call("textEditing"),
    fontReads: () => call("fontReads"),
    installFontWhileOpen: (family: string, base64: string) => call("installFontWhileOpen", family, base64),
    pickFonts: (families: string[]) => call("pickFonts", families),
    answerNextSave: (name: string | null) => call("answerNextSave", name),
    setClipboardStamp: (stamp: number | null) => call("setClipboardStamp", stamp),
    addNoiseLayer: (w: number, h: number, name: string) => call("addNoiseLayer", w, h, name),
    timeExport: (format: "png" | "jpeg") => call("timeExport", format),
  };
}

/** Encodes straight-alpha RGBA as PNG in the page (for snapshots). */
export async function toPng(page: Page, img: RawImage): Promise<Buffer> {
  const b64 = await page.evaluate(async ({ width, height, data }) => {
    const c = new OffscreenCanvas(width, height);
    c.getContext("2d")!.putImageData(new ImageData(Uint8ClampedArray.from(data), width, height), 0, 0);
    const blob = await c.convertToBlob({ type: "image/png" });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  }, img);
  return Buffer.from(b64, "base64");
}

export interface UploadFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export async function pngFile(page: Page, name: string, w: number, h: number, img?: RawImage): Promise<UploadFile> {
  return { name, mimeType: "image/png", buffer: await toPng(page, img ?? gradient(w, h)) };
}

/** Opens files through Ctrl+O and the file dialog. */
export async function openWithDialog(page: Page, files: UploadFile[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Control+o");
  await (await chooser).setFiles(files);
}

/** Simulates dropping OS files onto an element. */
export async function dropFiles(page: Page, testId: string, files: UploadFile[], at?: { x: number; y: number }): Promise<void> {
  const payload = files.map((f) => ({ name: f.name, type: f.mimeType, b64: f.buffer.toString("base64") }));
  await page.evaluate(
    ({ testId, payload, at }) => {
      const dt = new DataTransfer();
      for (const f of payload) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      const target = document.querySelector(`[data-testid="${testId}"]`)!;
      const r = target.getBoundingClientRect();
      const clientX = at ? r.left + at.x : r.left + r.width / 2;
      const clientY = at ? r.top + at.y : r.top + r.height / 2;
      target.dispatchEvent(new DragEvent("dragenter", { dataTransfer: dt, bubbles: true, clientX, clientY }));
      target.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true, clientX, clientY }));
      target.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true, clientX, clientY }));
    },
    { testId, payload, at },
  );
}
