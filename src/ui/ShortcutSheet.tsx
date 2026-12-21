import { useEffect, useRef } from "preact/hooks";
import { TOOLS, type Editor } from "../app/editor";
import { SHORTCUTS } from "../app/shortcuts";

/** Every keyboard shortcut on one sheet: the tool keys, then SHORTCUTS. */
export function ShortcutSheet({ editor }: { editor: Editor }) {
  const close = useRef<HTMLButtonElement>(null);
  const open = editor.shortcutsOpen;
  useEffect(() => {
    if (open) close.current?.focus({ preventScroll: true });
  }, [open]);
  if (!open) return null;
  const tools = TOOLS.filter((t) => !t.comingIn);
  return (
    <div class="sheet-backdrop" data-testid="shortcut-sheet-backdrop" onPointerDown={(e) => e.target === e.currentTarget && editor.showShortcuts(false)}>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" data-testid="shortcut-sheet">
        <header>
          <h2 id="sheet-title">Keyboard shortcuts</h2>
          <button ref={close} class="link" data-testid="shortcut-sheet-close" title="Close (Escape)" onClick={() => editor.showShortcuts(false)}>
            Close
          </button>
        </header>
        <div class="sheet-cols">
          <section>
            <h3>Tools</h3>
            <dl>
              {tools.map((t) => (
                <div key={t.id}>
                  <dt>
                    <kbd>{t.key}</kbd>
                  </dt>
                  <dd>{t.label}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section>
            <h3>Keys</h3>
            <dl data-testid="shortcut-list">
              {SHORTCUTS.map((s) => (
                <div key={s.keys}>
                  <dt>
                    <kbd>{s.keys}</kbd>
                  </dt>
                  <dd>{s.action}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  );
}
