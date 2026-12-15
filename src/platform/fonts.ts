/**
 * The installed font families, from the operating system (docs/adr/0006).
 *
 * In the desktop app Rust lists them on a background thread (`list_fonts`). The browser
 * build can't list system fonts, so it offers the fonts the app bundles plus any a test
 * registered with `addBrowserFont`.
 */
import { DEFAULT_FONT } from "../model/text";

const browserFonts = new Set<string>([DEFAULT_FONT]);

/** Browser build only: offer another font family in the picker (tests load fixtures this way). */
export function addBrowserFont(family: string): void {
  browserFonts.add(family);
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
