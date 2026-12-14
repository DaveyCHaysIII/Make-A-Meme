import { useRef, useState } from "preact/hooks";

export interface ValueFieldProps {
  /** The value, in the slider's own units (e.g. 0..100 for a percentage). */
  value: number;
  min: number;
  max: number;
  /** How the value reads when not being edited, e.g. "40%". */
  format: (v: number) => string;
  /** Called with each value tried with ↑ / ↓ before it is applied. */
  onPreview: (v: number) => void;
  /** The typed value, clamped and rounded: one undo step where the setting has undo. */
  onCommit: (v: number) => void;
  /** Escape (or nothing valid typed): put back `start`, the value before editing began. */
  onCancel: (start: number) => void;
  testid: string;
  /** The value typing "off" means (e.g. the slider's minimum for posterize). */
  off?: number;
  disabled?: boolean;
}

/**
 * Parses what was typed: a number, optionally signed and with a unit ("50", "50%", "-90°",
 * "+30", "12px"), or "off". Undefined for anything else.
 */
export function parseValue(text: string, off?: number): number | undefined {
  const t = text.trim();
  if (off !== undefined && /^off$/i.test(t)) return off;
  const m = /^([-+]?(?:\d+\.?\d*|\.\d+))\s*(%|°|px)?$/i.exec(t);
  return m ? Number(m[1]) : undefined;
}

export function clampValue(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(v)));
}

/**
 * The number next to a slider. Click it to type an exact value: Enter or clicking away
 * applies it, Escape cancels, ↑ / ↓ step by 1 (Shift: 10).
 */
export function ValueField(p: ValueFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const start = useRef(p.value);
  // Enter applies, then the input goes away and may also report a blur: apply once.
  const done = useRef(false);
  // Whether ↑ / ↓ showed a value that is not applied yet.
  const previewed = useRef(false);

  const finish = (apply: boolean) => {
    if (done.current || draft === null) return;
    done.current = true;
    const v = parseValue(draft, p.off);
    setDraft(null);
    const next = v === undefined ? undefined : clampValue(v, p.min, p.max);
    // Leaving the value as it was is not an edit: no undo step.
    if (apply && next !== undefined && next !== start.current) p.onCommit(next);
    else if (previewed.current || !apply || next === undefined) p.onCancel(start.current);
  };

  if (draft === null) {
    return (
      <button
        type="button"
        class="value-btn"
        title="Click to type a value"
        data-testid={p.testid}
        disabled={p.disabled}
        onClick={(e) => {
          e.preventDefault();
          start.current = p.value;
          done.current = false;
          previewed.current = false;
          setDraft(p.off !== undefined && p.value === p.off ? "off" : String(p.value));
        }}
      >
        {p.format(p.value)}
      </button>
    );
  }
  return (
    <input
      type="text"
      class="value-input"
      inputMode="numeric"
      data-testid={`${p.testid}-input`}
      value={draft}
      ref={(el) => {
        // Focus and select once, when the field opens.
        if (el && document.activeElement !== el) {
          el.focus();
          el.select();
        }
      }}
      onInput={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        // Keys typed here are for the field, not shortcuts.
        e.stopPropagation();
        if (e.key === "Enter") {
          e.preventDefault();
          finish(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          finish(false);
        } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          const step = (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1);
          const v = clampValue((parseValue(draft, p.off) ?? start.current) + step, p.min, p.max);
          setDraft(String(v));
          previewed.current = true;
          p.onPreview(v);
        }
      }}
    />
  );
}
