/**
 * Undo (docs/PLAN.md §7.2): one stack of Undo steps. Layout changes and data changes both push steps,
 * each with its own undo and redo.
 */
export interface UndoStep {
  label: string;
  undo(): void;
  redo(): void;
}

export class UndoStack {
  private done: UndoStep[] = [];
  private undone: UndoStep[] = [];
  private subs = new Set<() => void>();

  constructor(private limit = 200) {}

  /** Record a change that has already been applied. Clears the redo branch. */
  push(t: UndoStep) {
    this.done.push(t);
    if (this.done.length > this.limit) this.done.shift();
    this.undone = [];
    this.emit();
  }

  undo(): UndoStep | undefined {
    const t = this.done.pop();
    if (!t) return undefined;
    t.undo();
    this.undone.push(t);
    this.emit();
    return t;
  }

  redo(): UndoStep | undefined {
    const t = this.undone.pop();
    if (!t) return undefined;
    t.redo();
    this.done.push(t);
    this.emit();
    return t;
  }

  get canUndo() {
    return this.done.length > 0;
  }
  get canRedo() {
    return this.undone.length > 0;
  }
  /** Labels, oldest first, for an undo history list. */
  get labels() {
    return { done: this.done.map(t => t.label), undone: this.undone.map(t => t.label).reverse() };
  }

  onChange(f: () => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }

  private emit() {
    this.subs.forEach(f => f());
  }
}
