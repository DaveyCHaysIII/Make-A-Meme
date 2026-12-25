/**
 * Opening image files. Uses a file input, which works both in a browser and in the
 * Tauri WebView2 window, so no native code is needed yet.
 */
export function pickImageFiles(accept = "image/*"): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = true;
    input.dataset.testid = "file-input";
    input.style.display = "none";
    const done = (files: File[]) => {
      input.remove();
      resolve(files);
    };
    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("focus", onFocus);
      done(files);
    };
    // Fallback for webviews without the "cancel" event: the window regains focus when the
    // dialog closes, and "change" (if any) follows shortly after.
    const onFocus = () => setTimeout(() => finish(Array.from(input.files ?? [])), 1000);
    input.addEventListener("change", () => finish(Array.from(input.files ?? [])), { once: true });
    input.addEventListener("cancel", () => finish([]), { once: true });
    window.addEventListener("focus", onFocus);
    document.body.append(input);
    input.click();
  });
}
