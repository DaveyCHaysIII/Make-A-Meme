import { h, render } from "preact";
import { appTitle } from "./app/app-info";
import { Editor } from "./app/editor";
import { installTestHooks } from "./app/test-hooks";
import { App } from "./ui/App";
import { setWindowTitle } from "./platform/window";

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
  render(h(App, { editor }), root);
}

boot(document.getElementById("app")!);
