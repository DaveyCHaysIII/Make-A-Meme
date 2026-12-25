import { appTitle, versionLabel } from "../app/app-info";
import type { Editor } from "../app/editor";
import { formatFrameSummary } from "../app/frame-stats";
import { isEmpty } from "../model/document";
import { isCropped, outputRect } from "../model/crop";

export function StatusBar({ editor }: { editor: Editor }) {
  const doc = editor.doc;
  const empty = isEmpty(doc);
  // What Copy and Save take: the crop frame when it's on (#102).
  const out = outputRect(doc);
  const cropped = isCropped(doc);
  const frames = editor.frameSummary;
  const extra = [
    editor.history.undoLabel && `Ctrl+Z: undo ${editor.history.undoLabel.toLowerCase()}`,
    editor.message,
    editor.statusError,
  ].filter(Boolean);
  return (
    <footer class="status" data-testid="status" data-layers={doc.layers.length} data-gl="ok">
      {empty ? (
        <span>No image</span>
      ) : (
        <>
          <span data-testid="doc-size" title={cropped ? `Canvas ${doc.width} × ${doc.height}; Copy and Save take the crop frame` : "Canvas size"}>
            {out.width} × {out.height}
            {cropped && (
              <span class="cropped" data-testid="crop-status">
                {" "}
                (cropped)
              </span>
            )}
          </span>
          <span class="zoom">
            <span data-testid="zoom-value">{formatZoom(editor.view.zoom)}</span>
            <button class="link" data-testid="zoom-fit" title="Fit to window (Ctrl+0)" onClick={() => editor.fitToWindow()}>
              Fit
            </button>
            <button class="link" data-testid="zoom-100" title="Actual size (Ctrl+1)" onClick={() => editor.actualSize()}>
              100%
            </button>
          </span>
          <span>
            {doc.layers.length} layer{doc.layers.length === 1 ? "" : "s"}
          </span>
          <span class="actions">
            <button class="link" data-testid="copy-meme" title="Copy the finished meme (Ctrl+Shift+C)" onClick={() => void editor.copyImage()}>
              Copy
            </button>
            <button class="link" data-testid="save-meme" title="Save as PNG or JPEG (Ctrl+S)" onClick={() => void editor.save()}>
              Save…
            </button>
            <button
              class="link"
              data-testid="save-project"
              title="Save the project as a .meme file, to keep working on it later (Ctrl+Shift+S)"
              onClick={() => void editor.saveProject()}
            >
              Save project…
            </button>
          </span>
        </>
      )}
      {extra.map((t) => (
        <span key={t} class="msg" title={t}>
          {t}
        </span>
      ))}
      {frames && (
        <span class="frame-timing" data-testid="frame-timing" title="Frame timing (Ctrl+Shift+F to hide): frames a second while something moves, and the time each frame takes">
          {formatFrameSummary(frames)}
        </span>
      )}
      <button class="link help" data-testid="shortcuts-button" title="Keyboard shortcuts (? or F1)" onClick={() => editor.showShortcuts(true)}>
        Shortcuts
      </button>
      <span class="version" data-testid="app-version" title={appTitle()}>
        {versionLabel()}
      </span>
    </footer>
  );
}

export function formatZoom(z: number): string {
  const pct = z * 100;
  return `${pct < 10 ? pct.toFixed(1) : Math.round(pct)}%`;
}
