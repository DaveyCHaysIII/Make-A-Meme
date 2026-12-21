/**
 * Fonts for text layers (docs/adr/0006): the list of installed families, and loading a
 * family before text is drawn in it.
 *
 * System fonts are drawn by the webview by name, and the bundled Anton is an @font-face
 * that loads on first use. Either way `document.fonts.load` makes sure the glyphs are
 * ready. A family that isn't installed would silently fall back to another font, so it is
 * detected by measuring: text in a missing family measures exactly like its fallback.
 */
import { DEFAULT_FONT } from "../model/text";
import { listFonts, readFontFile } from "../platform/fonts";
import { cssFont, quoteFamily } from "../render/text";

/** Letters whose widths differ a lot between fonts. */
const PROBE = "mmmmmmmmmmlliWWwQ@#0123456789";
const GENERICS = ["monospace", "serif", "sans-serif"] as const;

export type FontState = "ready" | "missing";

export class Fonts {
  private _list: readonly string[] = [DEFAULT_FONT];
  private listing: Promise<readonly string[]> | null = null;
  private listError = "";
  private readOnce = false;
  private readCount = 0;
  private readonly states = new Map<string, FontState>();
  private readonly listeners = new Set<() => void>();
  private ctx: CanvasRenderingContext2D | null | undefined;
  /** Font files loaded into the page (or loading), by family. */
  private readonly files = new Map<string, Promise<boolean>>();

  /** Installed families, sorted. Only the bundled font until the first listing finishes. */
  get list(): readonly string[] {
    return this._list;
  }

  /** True once the list has been read at least once. */
  get listed(): boolean {
    return this.readOnce;
  }

  /** How many times the list has been read, for tests. */
  get reads(): number {
    return this.readCount;
  }

  /** True while the list is being read. */
  get refreshing(): boolean {
    return this.listing !== null;
  }

  /** Why the last listing failed, or "". */
  get error(): string {
    return this.listError;
  }

  /** Called when the list or a font's state changes. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l();
  }

  /**
   * Reads the installed fonts again (in Rust, off the main thread). Every font is
   * checked again on next use, since fonts may have been installed or removed meanwhile.
   */
  refresh(): Promise<readonly string[]> {
    if (this.listing) return this.listing;
    this.listing = listFonts()
      .then((names) => {
        this._list = names.length ? names : [DEFAULT_FONT];
        this.readOnce = true;
        this.readCount += 1;
        this.listError = "";
        // Fonts may have been installed or removed since: check each again on next use.
        // A missing font stays reported unless it is listed now (just installed).
        const listed = new Set(this._list);
        for (const [name, state] of this.states) if (state === "ready" || listed.has(name)) this.states.delete(name);
        return this._list;
      })
      .catch((err: unknown) => {
        this.listError = `Couldn't list fonts: ${err instanceof Error ? err.message : String(err)}`;
        return this._list;
      })
      .finally(() => {
        this.listing = null;
        this.emit();
      });
    this.emit();
    return this.listing;
  }

  /** What is known about a family: undefined until it has been loaded once. */
  state(family: string): FontState | undefined {
    return this.states.get(family);
  }

  /** The family text in `family` is actually drawn in: itself, or the bundled font if it is missing. */
  drawnAs(family: string): string {
    return this.states.get(family) === "missing" ? DEFAULT_FONT : family;
  }

  /** True when `text` can be drawn in `family` right now, with no glyphs left to load. */
  isReady(family: string, text: string): boolean {
    const state = this.states.get(family);
    if (!state) return false;
    return document.fonts.check(cssFont(this.drawnAs(family), 32), text || "A");
  }

  /**
   * Loads `family` with the glyphs `text` needs (bundled fonts load in parts by script),
   * and finds out whether it is installed at all.
   */
  async load(family: string, text = ""): Promise<FontState> {
    const sample = text || "A";
    try {
      await document.fonts.load(`32px ${quoteFamily(family)}`, sample);
      if (family !== DEFAULT_FONT) await document.fonts.load(cssFont(DEFAULT_FONT, 32), sample);
    } catch {
      // A bad family name: it is reported as missing below.
    }
    let state: FontState = family === DEFAULT_FONT || this.installed(family) ? "ready" : "missing";
    // Listed but not drawable: installed after the window started. Load its file ourselves.
    if (state === "missing" && this._list.includes(family) && (await this.loadFile(family))) {
      state = this.installed(family) ? "ready" : "missing";
    }
    if (this.states.get(family) !== state) {
      this.states.set(family, state);
      this.emit();
    }
    return state;
  }

  /** Loads a font's file (read by Rust) into the page as a web font. True if that worked. */
  private loadFile(family: string): Promise<boolean> {
    let loading = this.files.get(family);
    if (!loading) {
      loading = readFontFile(family)
        .then(async (data) => {
          if (!data) return false;
          const face = new FontFace(family, data);
          await face.load();
          document.fonts.add(face);
          return true;
        })
        .catch(() => false);
      this.files.set(family, loading);
      // A failure may be fixed by reinstalling the font: let a later load try again.
      void loading.then((ok) => {
        if (!ok) this.files.delete(family);
      });
    }
    return loading;
  }

  /** A family is there if text in it measures differently from every generic fallback. */
  private installed(family: string): boolean {
    if (this.ctx === undefined) this.ctx = document.createElement("canvas").getContext("2d");
    const ctx = this.ctx;
    if (!ctx) return true;
    return GENERICS.some((generic) => {
      ctx.font = `40px ${generic}`;
      const fallback = ctx.measureText(PROBE).width;
      ctx.font = `40px ${quoteFamily(family)}, ${generic}`;
      return ctx.measureText(PROBE).width !== fallback;
    });
  }
}
