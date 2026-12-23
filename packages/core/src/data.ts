/**
 * Documents and their Selections (docs/PLAN.md §3, §7.2): the data lives here, outside every editor, so closing an
 * Area never loses it and every editor showing a Document sees the same data and Selection. Each change replaces
 * the Document's data with a new value and pushes one Undo step, which holds only what changed (patch.ts).
 */
import type { DataEvent, DocumentInfo, Json, Selection } from '@chimerikal/plugin-api';
import { apply, diff, frozen, invert, plain, type Patch } from './patch';
import type { UndoStack } from './undo';

/** A kind's `settle` (see DocumentKind), or the data as it is for a kind that has none. */
export type Settle = (kind: string, data: Json, o: { was?: Json; name: string }) => Json;

/**
 * One value a Document had. Undo steps know the two they go between. A Patch only fits its own value, so when a
 * Document leaves one any other way than by such a step (`reload`, closing), the State keeps the value itself, for
 * the steps that come back to it. A State no step knows is garbage.
 */
interface State {
  data?: Json;
}

interface Doc {
  info: DocumentInfo;
  /** Plain JSON, frozen. */
  data: Json;
  state: State;
  selection: Selection;
}

export class DataStore {
  private docs = new Map<string, Doc>();
  private activeDoc: string | undefined;
  private subs = new Set<(e: DataEvent) => void>();
  private nextId = 1;
  /** Edits still going on, by the function that finishes them. */
  private going = new Map<() => void, { doc: string; timer: ReturnType<typeof setTimeout> }>();

  constructor(
    private undo?: UndoStack,
    private settle: Settle = (_, data) => data,
  ) {
    undo?.beforeMove(() => this.flush());
  }

  /**
   * An edit is going on that is not in the Document yet, such as typing: `commit` puts it there as one Undo step. The
   * store calls it once, after a pause without another call, or as soon as anything is about to need the Document as
   * it really is: a change from elsewhere, Undo or Redo, or `flush`.
   */
  defer(doc: string, commit: () => void, pause = 700) {
    clearTimeout(this.going.get(commit)?.timer);
    this.going.set(commit, { doc, timer: setTimeout(() => this.finish(commit), pause) });
  }

  /** Put what is still going on in the Document now (in every Document, without `doc`). */
  flush(doc?: string) {
    for (const id of [...this.previews.keys()]) if (doc === undefined || id === doc) this.endPreview(id);
    for (const [commit, g] of [...this.going]) if (doc === undefined || g.doc === doc) this.finish(commit);
  }

  /** Whether an edit is going on: Undo has something to take back, even if no step says so yet. */
  get editing() {
    return this.going.size > 0;
  }

  private finish(commit: () => void) {
    const g = this.going.get(commit);
    if (!g) return;
    clearTimeout(g.timer);
    // First, since the commit is itself a change.
    this.going.delete(commit);
    try {
      commit();
    } catch (e) {
      console.error('An edit could not be put in its Document', e);
    }
  }

  /** Do something to many Documents. Listeners hear once, at the end, that there are others now: each may look at them all. */
  together<T>(f: () => T): T {
    this.holding++;
    try {
      return f();
    } finally {
      if (!--this.holding && this.held) {
        const { held } = this;
        this.held = undefined;
        this.emit(held);
      }
    }
  }

  /** Add a Document and return its id. */
  add(doc: { id?: string; kind: string; name: string }, data: Json): string {
    let id = doc.id;
    while (!id || this.docs.has(id)) id = `doc${this.nextId++}`;
    let own = plain(data);
    try {
      own = this.settled(doc, own);
    } catch (e) {
      console.error(`“${doc.name}” is left as it is`, e);
    }
    this.docs.set(id, { info: { id, kind: doc.kind, name: doc.name }, data: frozen(own), state: {}, selection: { items: [] } });
    this.emit({ type: 'documents' });
    return id;
  }

  documents(): DocumentInfo[] {
    return [...this.docs.values()].map(d => ({ ...d.info }));
  }
  info(doc: string): DocumentInfo | undefined {
    const d = this.docs.get(doc);
    return d && { ...d.info };
  }
  get(doc: string): Json | undefined {
    return this.docs.get(doc)?.data;
  }

  change(doc: string, label: string, edit: (draft: any) => unknown) {
    this.flush(doc);
    const { data } = this.need(doc);
    const draft = structuredClone(data);
    const out = edit(draft);
    this.step(doc, label, diff(data, plain(out === undefined ? draft : out)));
  }

  set(doc: string, pointer: string, value: Json, label?: string) {
    const tokens = parsePointer(pointer);
    const last = tokens.pop();
    if (last === undefined) throw new Error('Cannot set the whole Document; use change().');
    this.flush(doc);
    // Only the container it is in is copied and compared, however big the Document is.
    const inside = joinPointer(tokens);
    const was = getAt(this.need(doc).data, inside);
    const now = Array.isArray(was) ? [...was] : was && typeof was === 'object' ? { ...was } : was;
    setAt(now ?? null, joinPointer([last]), plain(value), inside);
    this.step(doc, label ?? `Change ${last}`, diff(was!, now!, tokens));
  }

  /** Put a value in a list, as one Undo step. The index is where it goes (`-`: at the end). A list that is not there yet is made. */
  insertAt(doc: string, pointer: string, value: Json, label = 'Add') {
    const tokens = parsePointer(pointer), at = tokens.pop();
    if (at === undefined || (at !== '-' && !/^\d+$/.test(at))) throw new Error(`“${pointer}” is not a place in a list.`);
    this.change(doc, label, draft => {
      let cur = draft;
      tokens.forEach((t, i) => {
        const next = Array.isArray(cur) ? cur[Number(t)] : cur && typeof cur === 'object' && Object.hasOwn(cur, t) ? cur[t] : undefined;
        if (next !== undefined) cur = next;
        else if (cur && typeof cur === 'object' && !Array.isArray(cur)) cur = cur[t] = i === tokens.length - 1 ? [] : {};
        else throw new Error(`Nothing at ${joinPointer(tokens.slice(0, i)) || 'the root'} to add to.`);
      });
      if (!Array.isArray(cur)) throw new Error(`There is no list at ${joinPointer(tokens) || 'the root'}.`);
      cur.splice(at === '-' ? cur.length : Math.min(Number(at), cur.length), 0, plain(value));
    });
  }

  /** Take a value out of a list, as one Undo step. `tidy`: when it was the last one, the list goes too, and what only held that. */
  removeAt(doc: string, pointer: string, label = 'Remove', tidy = false) {
    this.change(doc, label, draft => {
      const tokens = parsePointer(pointer), i = Number(tokens.pop());
      const list = getAt(draft, joinPointer(tokens));
      if (!Array.isArray(list) || !(i in list)) throw new Error(`There is nothing at ${pointer}.`);
      list.splice(i, 1);
      for (let empty: Json = list; tidy && tokens.length && !Object.keys(empty as object).length; ) {
        const k = tokens.pop()!, holder = getAt(draft, joinPointer(tokens));
        if (!holder || typeof holder !== 'object' || Array.isArray(holder)) break;
        delete holder[k];
        empty = holder;
      }
    });
  }

  /** Give a value in a list another place in it, as one Undo step. */
  moveAt(doc: string, pointer: string, to: number, label = 'Move') {
    this.change(doc, label, draft => {
      const tokens = parsePointer(pointer), i = Number(tokens.pop());
      const list = getAt(draft, joinPointer(tokens));
      if (!Array.isArray(list) || !(i in list) || !(to in list)) throw new Error(`Nothing can move from ${pointer} to ${to}.`);
      list.splice(to, 0, ...list.splice(i, 1));
    });
  }

  private previews = new Map<string, { data: Json; state: State }>();
  /**
   * Show what a value would be, such as while a number is dragged. It is no Undo step, and gone at `endPreview` or as soon
   * as anything else needs the Document; then `set` the value to keep it.
   */
  preview(doc: string, pointer: string, value: Json) {
    if (!this.previews.has(doc)) this.flush(doc);
    const d = this.need(doc), was = this.previews.get(doc) ?? { data: d.data, state: d.state };
    const tokens = parsePointer(pointer), last = tokens.pop();
    if (last === undefined) throw new Error('Cannot set the whole Document.');
    const inside = joinPointer(tokens), old = getAt(was.data, inside);
    const now = Array.isArray(old) ? [...old] : old && typeof old === 'object' ? { ...old } : null;
    setAt(now, joinPointer([last]), plain(value), inside);
    const data = this.settled(d.info, apply(was.data, diff(old!, now!, tokens)), was.data);
    this.previews.set(doc, was);
    this.put(doc, {}, frozen(data), 'reload', 'Preview');
  }
  /** Back to how the Document really is. */
  endPreview(doc: string) {
    const was = this.previews.get(doc);
    if (!was) return;
    this.previews.delete(doc);
    if (this.docs.get(doc)) this.put(doc, was.state, was.data, 'reload', 'Preview');
  }

  /** Replace the data from its source (a folder on disk). Not an Undo step. */
  reload(doc: string, data: Json) {
    this.flush(doc);
    const d = this.need(doc);
    const patch = diff(d.data, this.settled(d.info, plain(data), d.data));
    if (patch.length) this.put(doc, {}, frozen(apply(d.data, patch)), 'reload', 'Reload');
  }

  rename(doc: string, name: string) {
    this.flush(doc);
    const d = this.need(doc);
    const before = d.info.name;
    if (!name || name === before) return;
    // The name may say something about the data, as the ending of a file does.
    this.become(doc, { name }, diff(d.data, this.settled({ kind: d.info.kind, name }, d.data, d.data)), 'Rename Document');
  }
  /** Another name or kind, with the data that goes with it, as one Undo step. */
  private become(doc: string, as: { kind?: string; name: string }, patch: Patch, label: string) {
    const d = this.need(doc);
    const from = { kind: d.info.kind, name: d.info.name, state: d.state }, to = { kind: d.info.kind, ...as, state: patch.length ? ({} as State) : d.state };
    const go = (a: typeof from, b: typeof from, p: Patch, cause: 'change' | 'undo' | 'redo') => {
      const now = this.need(doc);
      // Items of one kind mean nothing in another.
      if (a.kind !== b.kind) now.selection = { items: [] };
      now.info.kind = b.kind;
      now.info.name = b.name;
      if (p.length) this.put(doc, b.state, frozen(apply(now.state === a.state ? now.data : a.state.data!, p)), cause, label, now.state === a.state);
      this.emit({ type: 'documents' });
      if (cause !== 'change') this.check(doc);
    };
    go(from, to, patch, 'change');
    this.undo?.push({ label, doc, undo: () => go(to, from, invert(patch), 'undo'), redo: () => go(from, to, patch, 'redo') });
  }

  /** Give a Document the name its file got. Not an Undo step: what moved the file is one. */
  retitle(doc: string, name: string) {
    this.need(doc).info.name = name;
    this.emit({ type: 'documents' });
  }

  /** Add a Document as one Undo step (New, Duplicate): undoing it closes the Document again. */
  create(doc: { id?: string; kind: string; name: string }, data: Json, label = 'New Document'): string {
    return this.createAll([{ ...doc, data }], label)[0]!;
  }

  /** Add Documents as one Undo step, however many. */
  createAll(docs: readonly { id?: string; kind: string; name: string; data: Json }[], label = 'New Documents'): string[] {
    const ids = this.together(() => docs.map(d => this.add(d, d.data)));
    const was = ids.map(id => ({ ...this.need(id), info: { ...this.need(id).info } }));
    const back = () => {
      for (const { info, data, state } of was) this.docs.set(info.id, { info: { ...info }, data, state, selection: { items: [] } });
      this.emit({ type: 'documents' });
    };
    if (ids.length) this.undo?.push({ label, ...(ids.length === 1 ? { doc: ids[0]! } : {}), undo: () => this.together(() => ids.forEach(id => this.remove(id, true))), redo: back });
    return ids;
  }

  private deleted = new Set<string>();
  /** Whether a Document that is not there was deleted, rather than closed with its Project. */
  wasDeleted(doc: string) {
    return this.deleted.has(doc) && !this.docs.has(doc);
  }

  /** Delete a Document as one Undo step: undoing it brings it back with its id, data and Selection. */
  delete(doc: string, label = 'Delete Document') {
    this.flush(doc);
    const d = this.need(doc);
    const was = { info: { ...d.info }, data: d.data, state: d.state, selection: { ...d.selection, items: [...d.selection.items] } };
    const active = this.activeDoc === doc;
    const back = () => {
      this.docs.set(was.info.id, { ...was, info: { ...was.info }, selection: { ...was.selection, items: [...was.selection.items] } });
      this.emit({ type: 'documents' });
      if (active) this.setActive(was.info.id);
    };
    this.deleted.add(doc);
    this.remove(doc);
    this.undo?.push({ label, doc, undo: back, redo: () => this.remove(doc) });
  }

  /** Close a Document. Not an Undo step: the caller clears Undo steps that would bring it back (opening a Project does). `undone`: it is gone because making it was undone. */
  remove(doc: string, undone = false) {
    const d = this.docs.get(doc);
    if (!d) return;
    d.state.data = d.data;
    this.docs.delete(doc);
    if (this.activeDoc === doc) {
      this.activeDoc = undefined;
      this.emit({ type: 'active', doc: undefined });
    }
    this.emit({ type: 'documents', ...(undone ? { cause: 'undo' as const } : {}) });
  }

  /** Make a Document one of another kind, with the data that kind has, as one Undo step. It keeps its id, and its name unless there is another for it. */
  convert(doc: string, kind: string, data: Json, label: string, name = this.need(doc).info.name) {
    this.flush(doc);
    const d = this.need(doc);
    this.become(doc, { kind, name }, diff(d.data, this.settled({ kind, name }, plain(data))), label);
  }

  selection(doc: string): Selection {
    const s = this.docs.get(doc)?.selection ?? { items: [] };
    return { items: [...s.items], active: s.active };
  }

  select(doc: string, items: string[], active?: string) {
    const d = this.need(doc);
    const uniq = [...new Set(items)];
    const act = active !== undefined && uniq.includes(active) ? active : uniq.at(-1);
    if (act === d.selection.active && uniq.join('\n') === d.selection.items.join('\n')) return;
    d.selection = { items: uniq, active: act };
    this.emit({ type: 'selection', doc });
  }

  active(): string | undefined {
    return this.activeDoc;
  }
  setActive(doc: string | undefined) {
    if (doc !== undefined && !this.docs.has(doc)) return;
    if (doc === this.activeDoc) return;
    this.activeDoc = doc;
    this.emit({ type: 'active', doc });
  }

  onChange(f: (e: DataEvent) => void): () => void {
    this.subs.add(f);
    return () => this.subs.delete(f);
  }

  private need(doc: string): Doc {
    const d = this.docs.get(doc);
    if (!d) throw new Error(`No Document called “${doc}”.`);
    return d;
  }
  /** The data with everything in it that follows from the rest, as its kind has it. Throws if the kind cannot have it so. */
  private settled(info: { kind: string; name: string }, data: Json, was?: Json): Json {
    const out = this.settle(info.kind, data, { name: info.name, ...(was === undefined ? {} : { was }) });
    return out === data ? data : plain(out);
  }
  /** The same for data that is there already: made while the kind's code was not loaded yet. */
  private check(doc: string) {
    const d = this.need(doc);
    try {
      const data = this.settled(d.info, d.data);
      if (data !== d.data) this.put(doc, {}, frozen(data), 'reload', 'Reload');
    } catch (e) {
      console.error(`“${d.info.name}” is left as it is`, e);
    }
  }
  /** Apply a change as one Undo step. An empty one is no step. */
  private step(doc: string, label: string, change: Patch) {
    if (!change.length) return;
    const d = this.need(doc), next = apply(d.data, change), data = this.settled(d.info, next, d.data);
    const patch = data === next ? change : diff(d.data, data);
    if (!patch.length) return;
    const from = this.need(doc).state, to: State = {};
    const go = (a: State, b: State, p: Patch, cause: 'change' | 'undo' | 'redo') => {
      const d = this.need(doc);
      this.put(doc, b, frozen(apply(d.state === a ? d.data : a.data!, p)), cause, label, d.state === a);
      if (cause !== 'change') this.check(doc);
    };
    go(from, to, patch, 'change');
    this.undo?.push({ label, doc, undo: () => go(to, from, invert(patch), 'undo'), redo: () => go(from, to, patch, 'redo') });
  }
  /** `patched`: a step knows the way back, so the State being left need not keep its value. */
  private put(doc: string, state: State, data: Json, cause: 'change' | 'undo' | 'redo' | 'reload', label: string, patched = false) {
    const d = this.need(doc);
    if (!patched) d.state.data = d.data;
    d.state = state;
    d.data = data;
    delete state.data;
    this.emit({ type: 'data', doc, cause, label });
  }
  /**
   * Say that what is known about the Documents changed though they did not: a kind's code loaded, so their Items
   * can now be named and listed, and their data settled.
   */
  kindsChanged() {
    for (const id of this.docs.keys()) this.check(id);
    if (this.docs.size) this.emit({ type: 'documents' });
  }

  private holding = 0;
  private held?: DataEvent & { type: 'documents' };
  private emit(e: DataEvent) {
    if (this.holding && e.type === 'documents') return void (this.held = this.held?.cause ? this.held : e);
    for (const f of this.subs) {
      try {
        f(e);
      } catch (err) {
        console.error('A data listener failed', err);
      }
    }
  }
}

// ---- JSON Pointer (RFC 6901) ----

export function parsePointer(p: string): string[] {
  if (p === '') return [];
  if (!p.startsWith('/')) throw new Error(`“${p}” is not a JSON Pointer: it must start with /.`);
  return p.slice(1).split('/').map(t => t.replace(/~1/g, '/').replace(/~0/g, '~'));
}

export function joinPointer(tokens: (string | number)[]): string {
  return tokens.map(t => '/' + String(t).replace(/~/g, '~0').replace(/\//g, '~1')).join('');
}

export function getAt(data: Json | undefined, p: string): Json | undefined {
  let cur: Json | undefined = data;
  for (const t of parsePointer(p)) {
    if (Array.isArray(cur)) cur = /^\d+$/.test(t) ? cur[Number(t)] : undefined;
    else if (cur && typeof cur === 'object') cur = Object.hasOwn(cur, t) ? cur[t] : undefined;
    else return undefined;
  }
  return cur;
}

/** Set a value inside `data` in place. The parent must exist; `-` appends to an array. `inside`: where `data` is, for messages. */
export function setAt(data: Json, p: string, value: Json, inside = '') {
  const tokens = parsePointer(p);
  const last = tokens.pop();
  if (last === undefined) throw new Error('Cannot set the root.');
  const parent = getAt(data, joinPointer(tokens));
  if (Array.isArray(parent)) {
    if (last === '-') parent.push(value);
    else if (/^\d+$/.test(last) && Number(last) <= parent.length) parent[Number(last)] = value;
    else throw new Error(`No index ${last} in ${inside + joinPointer(tokens) || 'the root'}.`);
  } else if (parent && typeof parent === 'object') parent[last] = value;
  else throw new Error(`Nothing at ${inside + joinPointer(tokens) || 'the root'} to set ${last} on.`);
}
