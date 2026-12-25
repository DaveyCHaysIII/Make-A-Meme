/**
 * The system clipboard. The desktop app goes through Rust (src-tauri/src/clipboard.rs), so
 * it works the same on Windows and on Linux (X11 and Wayland) with no permission prompt.
 * The browser build uses the async Clipboard API, which Playwright can grant.
 */
import type { RgbaImage } from "../render/pixels";

const isTauri = () => "__TAURI_INTERNALS__" in window;

/** What Ctrl+V found: an image's pixels, image files, or nothing to paste. */
export type ClipboardContent =
  | { kind: "pixels"; image: ImageData }
  | { kind: "files"; files: File[] }
  | { kind: "none" };

/**
 * Raw bytes from Rust arrive as an ArrayBuffer, or as numbers where Tauri falls back to its
 * JSON channel (it did everywhere while the CSP blocked its IPC protocol, #129).
 */
function bytesOf(data: ArrayBuffer | number[]): Uint8Array<ArrayBuffer> {
  return data instanceof ArrayBuffer ? new Uint8Array(data) : Uint8Array.from(data);
}

/** Unpacks `clipboard::pack_image`: width and height (u32, little-endian), then RGBA. */
export function unpackImage(bytes: Uint8Array<ArrayBuffer>): ImageData | null {
  if (bytes.byteLength < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(0, true);
  const height = view.getUint32(4, true);
  if (!width || !height || bytes.byteLength !== 8 + width * height * 4) return null;
  const rgba = new Uint8ClampedArray(bytes.buffer, bytes.byteOffset + 8, width * height * 4);
  return new ImageData(rgba, width, height);
}

/** Reads what can be pasted. Text is never returned: only a text box being edited takes it. */
export async function readClipboard(): Promise<ClipboardContent> {
  if (!isTauri()) return readBrowserClipboard();
  const { invoke } = await import("@tauri-apps/api/core");
  const image = unpackImage(bytesOf(await invoke<ArrayBuffer | number[]>("read_clipboard_image")));
  if (image) return { kind: "pixels", image };
  const paths = await invoke<string[]>("read_clipboard_files");
  if (paths.length === 0) return { kind: "none" };
  const files = await Promise.all(
    paths.map(async (path) => {
      const name = path.split(/[\\/]/).pop() ?? path;
      try {
        return new File([bytesOf(await invoke<ArrayBuffer | number[]>("read_dropped_file", { path }))], name);
      } catch (err) {
        console.warn(`Couldn't read pasted file ${path}:`, err);
        return new File([], name);
      }
    }),
  );
  return { kind: "files", files };
}

async function readBrowserClipboard(): Promise<ClipboardContent> {
  const items = await navigator.clipboard.read();
  const files: File[] = [];
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith("image/"));
    if (type) files.push(new File([await item.getType(type)], `Pasted image.${type.slice(6).replace("jpeg", "jpg")}`, { type }));
  }
  return files.length ? { kind: "files", files } : { kind: "none" };
}

/**
 * Puts the finished meme on the clipboard. `png` encodes it for the browser build, which
 * can only copy encoded images; the desktop app sends the raw pixels to Rust.
 */
export async function writeClipboardImage(image: RgbaImage, png: () => Promise<Blob>): Promise<ClipboardStamp> {
  if (!isTauri()) {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png() })]);
    return browserStamp;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  const body = image.data instanceof Uint8Array ? image.data : new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength);
  return invoke<ClipboardStamp>("write_clipboard_image", body, { headers: { width: String(image.width), height: String(image.height) } });
}

/**
 * A number that changes whenever anything is put on the clipboard (Windows' clipboard
 * sequence number), or null where there is none (Linux, the browser build). Cheap: nothing
 * is read from the clipboard.
 */
export type ClipboardStamp = number | null;

/** Browser build only: the stamp tests make the clipboard report (none by default). */
let browserStamp: ClipboardStamp = null;

/** Browser build only (tests): what the clipboard's stamp reads, as a Windows PC would report it. */
export function setBrowserClipboardStamp(stamp: ClipboardStamp): void {
  browserStamp = stamp;
}

export async function clipboardStamp(): Promise<ClipboardStamp> {
  if (!isTauri()) return browserStamp;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<ClipboardStamp>("clipboard_stamp");
  } catch {
    return null;
  }
}
