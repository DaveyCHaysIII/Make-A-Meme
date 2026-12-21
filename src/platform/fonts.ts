/**
 * The installed font families, from the operating system (docs/adr/0006).
 *
 * In the desktop app Rust lists them on a background thread (`list_fonts`). The browser
 * build can't list system fonts, so it offers the fonts the app bundles plus any a test
 * registered with `addBrowserFont`.
 */
import { DEFAULT_FONT } from "../model/text";

const browserFonts = new Set<string>([DEFAULT_FONT]);
const browserFontFiles = new Map<string, ArrayBuffer>();

/** Browser build only: offer another font family in the picker (tests load fixtures this way). */
export function addBrowserFont(family: string): void {
  browserFonts.add(family);
}

/**
 * Browser build only: the file for a listed font that the page doesn't have yet, as the
 * desktop app has for a font installed while it is open (tests use this).
 */
export function addBrowserFontFile(family: string, data: ArrayBuffer): void {
  browserFonts.add(family);
  browserFontFiles.set(family, data);
}

/**
 * The font file of an installed family, for the page to load itself. The desktop window
 * (WebView2 on Windows) only knows the fonts installed when it started, so one installed
 * while the app is open has to be loaded this way. Null if there is no such file to read.
 */
export async function readFontFile(family: string): Promise<ArrayBuffer | null> {
  if (!("__TAURI_INTERNALS__" in window)) return browserFontFiles.get(family) ?? null;
  const { invoke } = await import("@tauri-apps/api/core");
  try {
    const data = await invoke<ArrayBuffer | number[]>("read_font", { family });
    // Raw bytes normally arrive as an ArrayBuffer; older IPC paths send a number array.
    return data instanceof ArrayBuffer ? data : Uint8Array.from(data).buffer;
  } catch {
    return null;
  }
}

function sorted(names: Iterable<string>): string[] {
  return [...new Set(names)].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

/** Font family names, sorted, without duplicates. Never includes generic names like "serif". */
export async function listFonts(): Promise<string[]> {
  if (!("__TAURI_INTERNALS__" in window)) return sorted(browserFonts);
  const { invoke } = await import("@tauri-apps/api/core");
  const names = await invoke<string[]>("list_fonts");
  // The bundled font is always there, installed or not.
  return sorted([DEFAULT_FONT, ...names]);
}
