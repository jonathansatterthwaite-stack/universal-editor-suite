/**
 * Undo (docs/PLAN.md §7.2): one history of Undo steps. Layout changes and data changes both push steps,
 * each with its own undo and redo.
 *
 * A change made after an Undo does not take the place of what was undone: the history splits there. What was undone
 * is another **timeline**, which the user can go back to. So the steps are a tree. Each step only ever runs its undo
 * and redo between the same two states, whichever way the user gets there.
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

/** The state after a step. The first one, Start, is what is left when the steps before it are forgotten. */
interface Node {
  id: number;
  step?: UndoStep;
  parent?: Node;
  /** The steps made from here, oldest first: more than one where the history splits. */
  next: Node[];
  /** Where Redo goes: the one the app was on last. */
  redo?: Node;
  picture?: string;
}

export class UndoStack {
  private root: Node = { id: 0, next: [] };
  /** The steps that are applied, oldest first. */
  private done: Node[] = [];
  private lastId = 0;
  private subs = new Set<() => void>();
  private before: () => void = () => {};

  /** `running` says which Command call is making the change, if any. */
  constructor(private limit = 200, private running: () => CommandCall | undefined = () => undefined) {}

  /** Keep at most `n` steps to undo (the oldest go first), and as many that are on other timelines. */
  setLimit(n: number) {
    this.limit = Math.max(1, Math.floor(n));
    this.trim();
    this.emit();
  }

  /** Run `f` before steps are undone or redone: it may still push one (an edit that was going on). */
  beforeMove(f: () => void) {
    this.before = f;
  }

  /** Forget every step, as when a Project is opened. */
  clear() {
    this.root = { id: 0, next: [] };
    this.done = [];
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

  private get here(): Node {
    return this.done.at(-1) ?? this.root;
  }
  /** The steps Redo would do, one after the other. */
  private get ahead(): Node[] {
    const out: Node[] = [];
    for (let n = this.here.redo; n; n = n.redo) out.push(n);
    return out;
  }

  /** Record a change that has already been applied. What was undone before it stays, on a timeline of its own. */
  push(t: UndoStep) {
    if (this.gathered) return void this.gathered.push(t);
    const from = this.here, node: Node = { id: ++this.lastId, step: { ...t, call: t.call ?? this.running() }, parent: from, next: [] };
    from.next.push(node);
    from.redo = node;
    this.done.push(node);
    this.trim();
    this.emit();
  }

  /** Forget the oldest steps past the limit, and the oldest ends of other timelines past as many again. */
  private trim() {
    while (this.done.length > this.limit) {
      // What split off before the new Start cannot be reached any more.
      this.root = this.done.shift()!;
      this.root.parent = this.root.step = undefined;
    }
    const mine = new Set([...this.done, ...this.ahead]);
    const others = this.nodes().filter(n => !mine.has(n));
    for (let over = others.length - this.limit; over > 0; over--) this.cut(others.splice(others.findIndex(n => !n.next.length), 1)[0]!);
  }
  /** Every step, oldest first. */
  private nodes(): Node[] {
    const out: Node[] = [], todo = [...this.root.next];
    for (let n = todo.pop(); n; n = todo.pop()) {
      out.push(n);
      todo.push(...n.next);
    }
    return out.sort((a, b) => a.id - b.id);
  }
  private cut(n: Node) {
    const from = n.parent!;
    from.next = from.next.filter(x => x !== n);
    if (from.redo === n) from.redo = from.next.at(-1);
  }

  private back(): UndoStep {
    const { step } = this.done.pop()!;
    step!.undo();
    return step!;
  }
  private forth(n: Node): UndoStep {
    n.step!.redo();
    this.here.redo = n;
    this.done.push(n);
    return n.step!;
  }

  undo(): UndoStep | undefined {
    this.before();
    if (!this.done.length) return undefined;
    const t = this.back();
    this.emit();
    return t;
  }

  redo(): UndoStep | undefined {
    this.before();
    const n = this.here.redo;
    if (!n) return undefined;
    const t = this.forth(n);
    this.emit();
    return t;
  }

  /** How many steps are applied: 0 is the oldest state kept. */
  get position() {
    return this.done.length;
  }
  private told = (n: Node): HistoryStep => {
    const { label, doc, project, call } = n.step!;
    return { id: n.id, after: n.parent === this.root ? 0 : n.parent!.id, label, doc, ...(project ? { project } : {}), call };
  };
  /** The steps of the timeline the app is on, oldest first: the first `position` are applied, the rest can be redone. */
  steps(): HistoryStep[] {
    return [...this.done, ...this.ahead].map(this.told);
  }
  /** The steps of every timeline, in the order they were made. */
  all(): HistoryStep[] {
    return this.nodes().map(this.told);
  }

  /** Undo or redo until `position` steps are applied. Listeners hear about it once. */
  goTo(position: number) {
    this.before();
    const line = [...this.done, ...this.ahead], to = Math.max(0, Math.min(line.length, Math.trunc(position)));
    this.move(line.slice(0, to));
  }
  /** Go to the state after a step on any timeline, by its `id`; 0 is Start. False if that step is gone. */
  goToStep(id: number): boolean {
    this.before();
    const to = this.find(id);
    if (!to) return false;
    const line: Node[] = [];
    for (let n = to; n.parent; n = n.parent) line.unshift(n);
    this.move(line);
    return true;
  }
  /** Undo to where the way to there leaves the way to here, then redo along it. */
  private move(line: Node[]) {
    let same = 0;
    while (same < line.length && line[same] === this.done[same]) same++;
    if (same === this.done.length && same === line.length) return;
    while (this.done.length > same) this.back();
    for (const n of line.slice(same)) this.forth(n);
    this.emit();
  }
  private find(id: number): Node | undefined {
    return id === 0 ? this.root : this.nodes().find(n => n.id === id);
  }

  /** The id of the step the app is at; 0 at Start. */
  get at() {
    return this.done.at(-1)?.id ?? 0;
  }
  /** What the app looked like after a step, as an image address. It goes when the step does. */
  picture(id: number): string | undefined {
    return this.find(id)?.picture;
  }
  setPicture(id: number, picture: string) {
    const n = this.find(id);
    if (n) n.picture = picture;
  }

  get canUndo() {
    return this.done.length > 0;
  }
  get canRedo() {
    return !!this.here.redo;
  }
  /** Labels only, oldest first. */
  get labels() {
    return { done: this.done.map(n => n.step!.label), undone: this.ahead.map(n => n.step!.label) };
  }

  onChange(f: () => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }

  private emit() {
    this.subs.forEach(f => f());
  }
}
