/**
 * Undo/redo. Every change to the document goes through a Command.
 */
import type { Doc, ImageId } from "../model/document";

export interface Command {
  /** Shown in the UI, e.g. "Undo Import image". */
  readonly label: string;
  apply(doc: Doc): Doc;
  revert(doc: Doc): Doc;
  /** Pixel data this command brings into the document (e.g. an imported image). */
  readonly introduces?: readonly ImageId[];
}

export type HistoryListener = (doc: Doc) => void;

/** Called with images that no document state reachable by undo/redo can refer to any more. */
export type ReleaseListener = (ids: readonly ImageId[]) => void;

export function referencedImages(doc: Doc): Set<ImageId> {
  const ids = new Set<ImageId>();
  for (const l of doc.layers) {
    ids.add(l.imageId);
    if (l.maskId) ids.add(l.maskId);
  }
  return ids;
}

export class History {
  private current: Doc;
  private readonly undoStack: Command[] = [];
  /** Parallel to undoStack: the coalesce key each entry was executed with. */
  private readonly undoKeys: (string | undefined)[] = [];
  private readonly redoStack: Command[] = [];
  private readonly listeners = new Set<HistoryListener>();

  constructor(
    initial: Doc,
    private readonly limit = 200,
    private readonly onRelease: ReleaseListener = () => {},
  ) {
    this.current = initial;
  }

  get doc(): Doc {
    return this.current;
  }

  /** Number of steps that can be undone. */
  get undoDepth(): number {
    return this.undoStack.length;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /** Ends any run of coalescing, so the next command starts a new undo step. */
  breakCoalescing(): void {
    if (this.undoKeys.length) this.undoKeys[this.undoKeys.length - 1] = undefined;
  }

  get undoLabel(): string | undefined {
    return this.undoStack.at(-1)?.label;
  }

  get redoLabel(): string | undefined {
    return this.redoStack.at(-1)?.label;
  }

  /**
   * Applies `cmd` as a new undo step. With `coalesceKey`, a command executed right after
   * another with the same key joins that step instead (e.g. a run of arrow-key nudges).
   */
  execute(cmd: Command, coalesceKey?: string): void {
    this.current = cmd.apply(this.current);
    const top = this.undoStack.length - 1;
    if (coalesceKey !== undefined && top >= 0 && this.undoKeys[top] === coalesceKey) {
      const prev = this.undoStack[top]!;
      this.undoStack[top] = {
        label: prev.label,
        introduces: [...(prev.introduces ?? []), ...(cmd.introduces ?? [])],
        apply: (d) => cmd.apply(prev.apply(d)),
        revert: (d) => prev.revert(cmd.revert(d)),
      };
    } else {
      this.undoStack.push(cmd);
      this.undoKeys.push(coalesceKey);
      if (this.undoStack.length > this.limit) {
        this.undoStack.shift();
        this.undoKeys.shift();
      }
    }
    this.discardRedo();
    this.emit();
  }

  undo(): boolean {
    const cmd = this.undoStack.pop();
    if (!cmd) return false;
    this.undoKeys.pop();
    this.current = cmd.revert(this.current);
    this.redoStack.push(cmd);
    this.emit();
    return true;
  }

  redo(): boolean {
    const cmd = this.redoStack.pop();
    if (!cmd) return false;
    this.current = cmd.apply(this.current);
    this.undoStack.push(cmd);
    // A redone step never merges with what comes next.
    this.undoKeys.push(undefined);
    this.emit();
    return true;
  }

  /** Replaces the document and clears history (e.g. New / Open). */
  reset(doc: Doc): void {
    const before = this.allIntroduced();
    for (const id of referencedImages(this.current)) before.add(id);
    this.current = doc;
    this.undoStack.length = 0;
    this.undoKeys.length = 0;
    this.redoStack.length = 0;
    const keep = referencedImages(doc);
    this.release([...before].filter((id) => !keep.has(id)));
    this.emit();
  }

  /**
   * History is linear, so everything a discarded redo command introduced was created after
   * the current state and can't be referenced by it or by anything still undoable.
   */
  private discardRedo(): void {
    const ids = this.redoStack.flatMap((c) => c.introduces ?? []);
    this.redoStack.length = 0;
    const keep = referencedImages(this.current);
    this.release(ids.filter((id) => !keep.has(id)));
  }

  /** Whether the current document, or any state reachable by undo/redo, uses this image. */
  references(id: ImageId): boolean {
    return referencedImages(this.current).has(id) || this.allIntroduced().has(id);
  }

  private allIntroduced(): Set<ImageId> {
    return new Set([...this.undoStack, ...this.redoStack].flatMap((c) => c.introduces ?? []));
  }

  private release(ids: ImageId[]): void {
    if (ids.length) this.onRelease(ids);
  }

  subscribe(listener: HistoryListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const l of this.listeners) l(this.current);
  }
}
