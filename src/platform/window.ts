/**
 * The window title. In the browser build that is the page title; in the desktop app it is
 * also the native title bar, which Tauri doesn't take from the page by itself.
 */
export async function setWindowTitle(title: string): Promise<void> {
  document.title = title;
  if (!("__TAURI_INTERNALS__" in window)) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().setTitle(title);
  } catch (err) {
    // The title is a convenience; never let it stop the app.
    console.warn("Couldn't set the window title:", err);
  }
}
