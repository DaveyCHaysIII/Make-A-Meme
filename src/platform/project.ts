/**
 * Project files on disk (M8). The desktop app goes through Rust (src-tauri/src/project.rs):
 * the system Open and Save dialogs, writing the open project's own file, the project a
 * double-click opened, and the window's close button. The browser build uses a file input
 * and downloads; tests set what the "dialogs" answer.
 */
import { pickImageFiles } from "./files";
import { answerNextSave, pickSavePath, writeSavedFile } from "./save";

const isTauri = () => "__TAURI_INTERNALS__" in window;

/** Where each file the user opened came from, when the desktop app knows. */
const paths = new WeakMap<File, string>();

/** The path a file was opened from, if known (the desktop app's dialog, drop or double-click). */
export function pathOf(file: File): string | undefined {
  return paths.get(file);
}

/** Records where a file the desktop app read came from (a native drop). */
export function rememberPath(file: File, path: string): void {
  paths.set(file, path);
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

async function readPath(path: string): Promise<File> {
  const { invoke } = await import("@tauri-apps/api/core");
  const bytes = await invoke<ArrayBuffer | number[]>("read_dropped_file", { path });
  const file = new File([bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes)], fileName(path));
  paths.set(file, path);
  return file;
}

/** Ctrl+O: images and projects. The desktop app uses the system dialog, so it knows each path. */
export async function pickOpenFiles(): Promise<File[]> {
  if (!isTauri()) return pickImageFiles("image/*,.meme");
  const { invoke } = await import("@tauri-apps/api/core");
  const picked = await invoke<string[]>("pick_open_paths");
  return Promise.all(picked.map(readPath));
}

/** The project the app was opened with by a double-click, once; null if none. */
export async function takeLaunchFile(): Promise<File | null> {
  if (!isTauri()) return null;
  const { invoke } = await import("@tauri-apps/api/core");
  const path = await invoke<string | null>("take_launch_file");
  return path ? readPath(path) : null;
}

/** Browser build only (tests): the name the next Save project "dialog" picks, or null to cancel. */
export function answerNextProjectSave(name: string | null): void {
  answerNextSave(name);
}

/**
 * Saves the packed project. With `path` (the project's own file), writes over it; without,
 * asks where first. Resolves to the path written, or null if the dialog was cancelled.
 */
export async function saveProjectFile(data: Blob, defaultName: string, path?: string): Promise<string | null> {
  if (!isTauri()) {
    const picked = path ?? (await pickSavePath(defaultName));
    return picked ? writeSavedFile(picked, data) : null;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  if (!path) {
    const picked = await invoke<string | null>("pick_project_path", { defaultName });
    if (!picked) return null;
  }
  return invoke<string>("write_project_file", new Uint8Array(await data.arrayBuffer()));
}

/** Makes an opened project's path the one saving writes to. False if the app can't. */
export async function useProjectPath(path: string): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("use_project_path", { path });
    return true;
  } catch (err) {
    console.warn("Can't save back to the opened project:", err);
    return false;
  }
}

/** A new or unsaved project: the next save asks where. */
export async function forgetProjectPath(): Promise<void> {
  if (!isTauri()) return;
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke("forget_project_path");
}

/**
 * Asks `canClose` before the window closes. In the desktop app it decides (it may ask the
 * user first); in the browser, leaving with unsaved work shows the browser's own warning.
 */
export function onCloseRequested(canClose: () => Promise<boolean>, unsaved: () => boolean): () => void {
  if (!isTauri()) {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }
  let stop: (() => void) | undefined;
  let stopped = false;
  void (async () => {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      const unlisten = await win.onCloseRequested(async (event) => {
        event.preventDefault();
        if (await canClose()) await win.destroy();
      });
      if (stopped) unlisten();
      else stop = unlisten;
    } catch (err) {
      console.warn("Can't ask before closing:", err);
    }
  })();
  return () => {
    stopped = true;
    stop?.();
  };
}
