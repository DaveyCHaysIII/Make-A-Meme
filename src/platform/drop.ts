/**
 * Files dropped from the desktop where the webview can't read them itself.
 *
 * On Linux, WebKitGTK reports a file manager drop as a bare link list with no file data,
 * so the page can't import it. There, native drag-and-drop is on
 * (src-tauri/tauri.linux.conf.json): Tauri reports the drop with file paths, and Rust
 * reads each file for us (`read_dropped_file`, which reads only dropped paths). On
 * Windows and in the browser, ordinary HTML drop events carry the files and this does
 * nothing.
 *
 * Positions are used as given. Tauri labels them physical pixels, but on Linux (the only
 * place this runs) wry passes GTK widget coordinates through unscaled, which are CSS
 * pixels, so dividing by devicePixelRatio would be wrong on a scaled display.
 */
import { rememberPath } from "./project";

export interface NativeDropHandlers {
  /** A desktop drag is over the window at (x, y), in CSS pixels from the window's top-left. */
  over(x: number, y: number): void;
  /** The drag left the window, was cancelled or was dropped. */
  leave(): void;
  /** Whether a dropped file is worth reading, by name. Others are passed empty without being read. */
  wants(name: string): boolean;
  /** Files were dropped at (x, y). A file that couldn't be read is passed empty, so the import reports it by name. */
  drop(files: File[], x: number, y: number): void;
}

interface FilesDropped {
  paths: string[];
  /** From the webview's top-left, as Tauri reports it. */
  x: number;
  y: number;
}

export interface NativeHoverHandlers {
  /** A desktop drag is over the window at (x, y), in CSS pixels from the window's top-left. */
  over(x: number, y: number): void;
  /** The drag left the window, was cancelled or was dropped. */
  leave(): void;
}

/**
 * Follows a desktop drag over the window without handling its drop, for highlights such
 * as the Files panel's. Returns a function that stops listening.
 */
export function onNativeFileHover(handlers: NativeHoverHandlers): () => void {
  if (!("__TAURI_INTERNALS__" in window)) return () => {};
  let stop: (() => void) | undefined;
  let stopped = false;
  void (async () => {
    try {
      const { getCurrentWebview } = await import("@tauri-apps/api/webview");
      const unlisten = await getCurrentWebview().onDragDropEvent(({ payload }) => {
        if (payload.type === "enter" || payload.type === "over") handlers.over(payload.position.x, payload.position.y);
        else handlers.leave();
      });
      if (stopped) unlisten();
      else stop = unlisten;
    } catch (err) {
      console.warn("Native file drag is unavailable:", err);
    }
  })();
  return () => {
    stopped = true;
    stop?.();
  };
}

/** Starts listening for native drops. Returns a function that stops listening. */
export function onNativeFileDrop(handlers: NativeDropHandlers): () => void {
  if (!("__TAURI_INTERNALS__" in window)) return () => {};
  const stops: (() => void)[] = [];
  let stopped = false;
  const keep = (stop: () => void) => (stopped ? stop() : stops.push(stop));

  void (async () => {
    try {
      keep(onNativeFileHover(handlers));
      const [{ listen }, { invoke }] = await Promise.all([import("@tauri-apps/api/event"), import("@tauri-apps/api/core")]);
      keep(
        await listen<FilesDropped>("make-a-meme://files-dropped", async ({ payload }) => {
          const files = await Promise.all(
            payload.paths.map(async (path) => {
              const name = path.split(/[\\/]/).pop() ?? path;
              if (!handlers.wants(name)) return new File([], name);
              try {
                // Raw bytes arrive as an ArrayBuffer, or, where Tauri falls back to its JSON
                // message channel (seen on Linux), as an array of numbers.
                const bytes = await invoke<ArrayBuffer | number[]>("read_dropped_file", { path });
                const file = new File([bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes)], name);
                rememberPath(file, path);
                return file;
              } catch (err) {
                console.warn(`Couldn't read dropped file ${path}:`, err);
                return new File([], name);
              }
            }),
          );
          if (stopped) return;
          handlers.drop(files, payload.x, payload.y);
        }),
      );
    } catch (err) {
      console.warn("Native file drop is unavailable:", err);
    }
  })();

  return () => {
    stopped = true;
    for (const stop of stops.splice(0)) stop();
  };
}
