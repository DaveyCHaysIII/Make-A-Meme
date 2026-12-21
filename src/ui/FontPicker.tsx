import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Editor } from "../app/editor";
import { missingFontMessage } from "../app/text-editing";
import { DEFAULT_FONT } from "../model/text";
import { quoteFamily } from "../render/text";
import { Icon } from "./icons";

const ROW_HEIGHT = 28;
const LIST_HEIGHT = 320;
/** Rows drawn above and below the visible ones, so scrolling doesn't show blanks. */
const OVERSCAN = 4;

/** The font family button, and the searchable list it opens. */
export function FontPicker({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const font = editor.text.style.font;
  const missing = editor.text.fonts.state(font) === "missing";
  return (
    <>
      <button
        ref={button}
        class={`opt text font-button${missing ? " missing" : ""}`}
        title={missing ? missingFontMessage(font) : "Font"}
        data-testid="font-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        style={{ fontFamily: `${quoteFamily(font)}, ${quoteFamily(DEFAULT_FONT)}, sans-serif` }}
        onClick={() => setOpen(!open)}
      >
        {font}
        {missing && <span class="font-missing">!</span>}
      </button>
      {open && <FontList editor={editor} anchor={button.current!} close={() => setOpen(false)} />}
    </>
  );
}

function FontList({ editor, anchor, close }: { editor: Editor; anchor: HTMLElement; close: () => void }) {
  const fonts = editor.text.fonts;
  const current = editor.text.style.font;
  const [query, setQuery] = useState("");
  const [scroll, setScroll] = useState(0);
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const q = query.trim().toLowerCase();
  const names = q ? fonts.list.filter((n) => n.toLowerCase().includes(q)) : fonts.list;

  // The list is read again each time it opens, so fonts installed meanwhile show up.
  useEffect(() => void fonts.refresh(), [fonts]);
  // Start scrolled to the current font.
  useLayoutEffect(() => {
    const i = fonts.list.indexOf(current);
    if (i >= 0 && list.current) list.current.scrollTop = Math.max(0, i * ROW_HEIGHT - LIST_HEIGHT / 2);
  }, []);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!root.current?.contains(t) && !anchor.contains(t)) close();
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [anchor, close]);

  const choose = (name: string) => {
    close();
    editor.text.setStyle({ font: name }, true);
    // Back to typing, if text was being edited.
    document.querySelector<HTMLTextAreaElement>("[data-text-editor]")?.focus();
  };
  const moveActive = (to: number) => {
    const i = Math.max(0, Math.min(names.length - 1, to));
    setActive(i);
    const el = list.current;
    if (!el) return;
    if (i * ROW_HEIGHT < el.scrollTop) el.scrollTop = i * ROW_HEIGHT;
    else if ((i + 1) * ROW_HEIGHT > el.scrollTop + LIST_HEIGHT) el.scrollTop = (i + 1) * ROW_HEIGHT - LIST_HEIGHT;
  };

  // Only the rows in view are drawn, each in its own font: drawing every installed font at
  // once would load them all.
  const first = Math.max(0, Math.floor(scroll / ROW_HEIGHT) - OVERSCAN);
  const last = Math.min(names.length, Math.ceil((scroll + LIST_HEIGHT) / ROW_HEIGHT) + OVERSCAN);
  const r = anchor.getBoundingClientRect();

  return (
    <div class="font-list" ref={root} data-testid="font-list" style={{ left: `${r.left}px`, top: `${r.bottom + 4}px` }}>
      <div class="font-search">
        <input
          type="text"
          placeholder="Search fonts"
          value={query}
          data-testid="font-search"
          ref={(el) => {
            if (el && document.activeElement !== el) el.focus();
          }}
          onInput={(e) => {
            setQuery(e.currentTarget.value);
            setActive(0);
            if (list.current) list.current.scrollTop = 0;
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") {
              e.preventDefault();
              close();
              document.querySelector<HTMLTextAreaElement>("[data-text-editor]")?.focus();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              moveActive(active + (e.key === "ArrowDown" ? 1 : -1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              const name = names[Math.max(0, active)];
              if (name) choose(name);
            }
          }}
        />
        <button
          class="opt"
          title="Read the installed fonts again"
          data-testid="font-refresh"
          disabled={fonts.refreshing}
          onClick={() => void fonts.refresh()}
        >
          <Icon name="refresh" />
        </button>
      </div>
      <div
        class="font-rows"
        ref={list}
        role="listbox"
        aria-label="Fonts"
        style={{ height: `${LIST_HEIGHT}px` }}
        onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
      >
        <div style={{ height: `${names.length * ROW_HEIGHT}px`, position: "relative" }}>
          {names.slice(first, last).map((name, k) => {
            const i = first + k;
            return (
              <button
                key={name}
                type="button"
                role="option"
                aria-selected={name === current}
                class={`font-row${name === current ? " current" : ""}${i === active ? " active" : ""}`}
                data-testid="font-row"
                data-font={name}
                style={{ top: `${i * ROW_HEIGHT}px`, height: `${ROW_HEIGHT}px`, fontFamily: `${quoteFamily(name)}, sans-serif` }}
                onClick={() => choose(name)}
              >
                {name}
              </button>
            );
          })}
        </div>
        {names.length === 0 && <p class="font-empty">{fonts.refreshing ? "Reading fonts…" : "No fonts match"}</p>}
      </div>
      {fonts.error && <p class="font-error">{fonts.error}</p>}
    </div>
  );
}
