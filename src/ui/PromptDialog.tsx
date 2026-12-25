import { useEffect, useRef } from "preact/hooks";
import type { Editor } from "../app/editor";

/** A question for the user (M8: "Save the project first?"), answered by one of its buttons. */
export function PromptDialog({ editor }: { editor: Editor }) {
  const prompt = editor.prompt;
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), [prompt]);
  if (!prompt) return null;
  const primary = prompt.buttons.findIndex((b) => b.primary);
  return (
    <div class="modal-backdrop prompt-backdrop" data-testid="prompt-backdrop">
      <div
        class="modal prompt"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="prompt-title"
        aria-describedby="prompt-message"
        data-testid="prompt"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            editor.answerPrompt("cancel");
          }
        }}
      >
        <h2 id="prompt-title">{prompt.title}</h2>
        <p id="prompt-message">{prompt.message}</p>
        <footer>
          {prompt.buttons.map((b, i) => (
            <button
              key={b.value}
              ref={i === Math.max(0, primary) ? first : undefined}
              type="button"
              class={`text-btn${b.primary ? " primary" : ""}`}
              data-testid={`prompt-${b.value}`}
              onClick={() => editor.answerPrompt(b.value)}
            >
              {b.label}
            </button>
          ))}
        </footer>
      </div>
    </div>
  );
}
