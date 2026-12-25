import { h, render } from "preact";
// The bundled meme font (SIL Open Font License), loaded on first use.
import "@fontsource/anton/400.css";
import { appTitle } from "./app/app-info";
import { Editor } from "./app/editor";
import { installTestHooks } from "./app/test-hooks";
import { App } from "./ui/App";
import { setWindowTitle } from "./platform/window";
import { onCloseRequested, takeLaunchFile } from "./platform/project";

function boot(root: HTMLElement): void {
  void setWindowTitle(appTitle());
  let editor: Editor;
  try {
    editor = new Editor();
  } catch (err) {
    root.innerHTML = `<footer class="status" data-testid="status" data-gl="error"></footer>`;
    root.querySelector(".status")!.textContent = `${appTitle()} · ${(err as Error).message}`;
    return;
  }
  installTestHooks(editor);
  // Read the installed fonts in the background, so the font picker is ready when opened.
  // Skipped if the picker was opened first and already read it.
  setTimeout(() => {
    if (!editor.text.fonts.listed) void editor.text.fonts.refresh();
  }, 1000);
  render(h(App, { editor }), root);
  // Project files (M8): unsaved changes are asked about before the window closes, and a
  // double-clicked .meme opens once the editor is up.
  onCloseRequested(
    () => editor.canClose(),
    () => editor.unsavedChanges,
  );
  void takeLaunchFile()
    .then((file) => file && editor.openProject(file))
    .catch((err) => console.warn("Couldn't open the project the app was started with:", err));
}

boot(document.getElementById("app")!);
