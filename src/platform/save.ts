/**
 * Saving a file the user names. The desktop app shows the system Save dialog (Rust, see
 * src-tauri/src/save.rs) and writes only the path picked there. The browser build downloads
 * the file instead; tests set the name the "dialog" returns.
 */
const isTauri = () => "__TAURI_INTERNALS__" in window;

/** Browser build only: what the next Save "dialog" answers; null cancels it. */
let browserAnswer: string | null | undefined;

/** Browser build only (tests): the name the next save picks, or null to cancel. */
export function answerNextSave(name: string | null): void {
  browserAnswer = name;
}

/** Shows the Save dialog. Resolves to the picked path, or null if it was cancelled. */
export async function pickSavePath(defaultName: string): Promise<string | null> {
  if (!isTauri()) {
    const answer = browserAnswer === undefined ? defaultName : browserAnswer;
    browserAnswer = undefined;
    return answer;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string | null>("pick_save_path", { defaultName });
}

/** Writes `data` to the path pickSavePath just returned. Resolves to the path written. */
export async function writeSavedFile(path: string, data: Blob): Promise<string> {
  if (!isTauri()) {
    const url = URL.createObjectURL(data);
    const a = document.createElement("a");
    a.href = url;
    a.download = path.split(/[\\/]/).pop() ?? path;
    a.dataset.testid = "download";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return path;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<string>("write_saved_file", new Uint8Array(await data.arrayBuffer()));
}
