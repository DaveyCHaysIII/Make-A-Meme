import type { Editor } from "../app/editor";
import { MAX_FONT_SIZE, MAX_OUTLINE_WIDTH, MIN_FONT_SIZE, TEXT_ALIGNS, type TextAlign, type TextStyle } from "../model/text";
import { FontPicker } from "./FontPicker";
import { Icon } from "./icons";
import { ValueField } from "./ValueField";

const ALIGN_ICONS = { left: "alignLeft", center: "alignCenter", right: "alignRight" } as const;
const ALIGN_NAMES: Record<TextAlign, string> = { left: "Align left", center: "Centre", right: "Align right" };

/** The Text tool's options: they change the text being edited or selected, and new text. */
export function TextOptions({ editor }: { editor: Editor }) {
  const text = editor.text;
  const style = text.style;
  const set = (patch: Partial<TextStyle>, commit: boolean) => text.setStyle(patch, commit);
  const px = (v: number) => `${v}px`;
  const next = TEXT_ALIGNS[(TEXT_ALIGNS.indexOf(style.align) + 1) % TEXT_ALIGNS.length]!;
  return (
    <>
      <FontPicker editor={editor} />
      <label class="opt-field" title="Font size, in canvas pixels (click to type)">
        <span class="wide-only">Size</span>
        <ValueField
          value={style.size}
          min={MIN_FONT_SIZE}
          max={MAX_FONT_SIZE}
          format={px}
          testid="text-size"
          onPreview={(v) => set({ size: v }, false)}
          onCommit={(v) => set({ size: v }, true)}
          onCancel={(v) => set({ size: v }, true)}
        />
      </label>
      <label class="opt-field" title="Text colour">
        <input
          type="color"
          value={style.fill}
          data-testid="text-fill"
          onInput={(e) => set({ fill: e.currentTarget.value }, false)}
          onChange={(e) => set({ fill: e.currentTarget.value }, true)}
        />
      </label>
      <label class="opt-field" title="Outline colour and width (click the width to type)">
        <span class="wide-only">Outline</span>
        <input
          type="color"
          value={style.outline}
          data-testid="text-outline"
          onInput={(e) => set({ outline: e.currentTarget.value }, false)}
          onChange={(e) => set({ outline: e.currentTarget.value }, true)}
        />
        <ValueField
          value={style.outlineWidth}
          min={0}
          max={MAX_OUTLINE_WIDTH}
          format={(v) => (v === 0 ? "none" : px(v))}
          off={0}
          testid="text-outline-width"
          onPreview={(v) => set({ outlineWidth: v }, false)}
          onCommit={(v) => set({ outlineWidth: v }, true)}
          onCancel={(v) => set({ outlineWidth: v }, true)}
        />
      </label>
      <button
        class="opt"
        title={`${ALIGN_NAMES[style.align]} (click for ${ALIGN_NAMES[next].toLowerCase()})`}
        data-testid="text-align"
        data-align={style.align}
        onClick={() => set({ align: next }, true)}
      >
        <Icon name={ALIGN_ICONS[style.align]} />
      </button>
      <span class="opt-sep" />
      <button class="opt text" title="Top text: a caption across the top of the canvas" data-testid="preset-top" onClick={() => text.startCaption("top")}>
        Top text
      </button>
      <button class="opt text" title="Bottom text: a caption across the bottom of the canvas" data-testid="preset-bottom" onClick={() => text.startCaption("bottom")}>
        Bottom text
      </button>
    </>
  );
}
