/**
 * Undo (docs/PLAN.md §7.2): one stack of Undo steps. Layout changes and data changes both push steps,
 * each with its own undo and redo.
 */
import type { CommandCall, HistoryStep } from '@chimerikal/plugin-api';

export interface UndoStep {
  label: string;
  /** The Document it changed; none for a change to the layout or to the Project's folder. */
  doc?: string;
  /** It changed the Project's folder. */
  project?: boolean;
  /** The Command call that made the change. Filled in when the step is pushed while a Command runs. */
  call?: CommandCall;
  undo(): void;
  redo(): void;
}

export class UndoStack {
  private done: UndoStep[] = [];
  private undone: UndoStep[] = [];
  private subs = new Set<() => void>();
  private before: () => void = () => {};

  /** `running` says which Command call is making the change, if any. */
  constructor(private limit = 200, private running: () => CommandCall | undefined = () => undefined) {}

  /** Keep at most `n` steps to undo (the oldest go first). */
  setLimit(n: number) {
    this.limit = Math.max(1, Math.floor(n));
    if (this.done.length > this.limit) this.done.splice(0, this.done.length - this.limit);
    this.emit();
  }

  /** Run `f` before steps are undone or redone: it may still push one (an edit that was going on). */
  beforeMove(f: () => void) {
    this.before = f;
  }

  /** Forget every step, as when a Project is opened. */
  clear() {
    this.done = [];
    this.undone = [];
    this.emit();
  }

  private gathered: UndoStep[] | undefined;
  /** Every step `f` pushes becomes one. */
  together<T>(label: string, f: () => T): T {
    if (this.gathered) return f();
    const steps: UndoStep[] = (this.gathered = []);
    try {
      return f();
    } finally {
      this.gathered = undefined;
      if (steps.length) this.push({ label, ...(steps.some(s => s.project) ? { project: true } : {}), undo: () => [...steps].reverse().forEach(s => s.undo()), redo: () => steps.forEach(s => s.redo()) });
    }
  }

  /** Record a change that has already been applied. Clears the redo branch. */
  push(t: UndoStep) {
    if (this.gathered) return void this.gathered.push(t);
    this.done.push({ ...t, call: t.call ?? this.running() });
    if (this.done.length > this.limit) this.done.shift();
    this.undone = [];
    this.emit();
  }

  undo(): UndoStep | undefined {
    this.before();
    const t = this.done.pop();
    if (!t) return undefined;
    t.undo();
    this.undone.push(t);
    this.emit();
    return t;
  }

  redo(): UndoStep | undefined {
    this.before();
    const t = this.undone.pop();
    if (!t) return undefined;
    t.redo();
    this.done.push(t);
    this.emit();
    return t;
  }

  /** How many steps are applied: 0 is the oldest state kept. */
  get position() {
    return this.done.length;
  }
  /** Every step, oldest first: the first `position` are applied, the rest can be redone. */
  steps(): HistoryStep[] {
    return [...this.done, ...[...this.undone].reverse()].map(({ label, doc, project, call }) => ({ label, doc, ...(project ? { project } : {}), call }));
  }
  /** Undo or redo until `position` steps are applied. Listeners hear about it once. */
  goTo(position: number) {
    this.before();
    const to = Math.max(0, Math.min(this.done.length + this.undone.length, Math.trunc(position)));
    if (to === this.done.length) return;
    while (this.done.length > to) {
      const t = this.done.pop()!;
      t.undo();
      this.undone.push(t);
    }
    while (this.done.length < to) {
      const t = this.undone.pop()!;
      t.redo();
      this.done.push(t);
    }
    this.emit();
  }

  get canUndo() {
    return this.done.length > 0;
  }
  get canRedo() {
    return this.undone.length > 0;
  }
  /** Labels only, oldest first. */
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
