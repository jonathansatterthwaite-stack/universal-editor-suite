/**
 * Documents and their Selections (docs/PLAN.md §3, §7.2): the data lives here, outside every editor, so closing an
 * Area never loses it and every editor showing a Document sees the same data and Selection. Each change replaces
 * the Document's data with a new value and pushes one Undo step.
 */
import type { DataEvent, DocumentInfo, Json, Selection } from '@chimerikal/plugin-api';
import type { UndoStack } from './undo';

interface Doc {
  info: DocumentInfo;
  data: Json;
  selection: Selection;
}

export class DataStore {
  private docs = new Map<string, Doc>();
  private activeDoc: string | undefined;
  private subs = new Set<(e: DataEvent) => void>();
  private nextId = 1;

  constructor(private undo?: UndoStack) {}

  /** Add a Document and return its id. */
  add(doc: { id?: string; kind: string; name: string }, data: Json): string {
    let id = doc.id;
    while (!id || this.docs.has(id)) id = `doc${this.nextId++}`;
    this.docs.set(id, { info: { id, kind: doc.kind, name: doc.name }, data: structuredClone(data), selection: { items: [] } });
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
    const d = this.need(doc);
    const before = d.data;
    const draft = structuredClone(before);
    const out = edit(draft);
    const after = out === undefined ? draft : (structuredClone(out) as Json);
    if (JSON.stringify(after) === JSON.stringify(before)) return;
    this.put(doc, after, 'change', label);
    this.undo?.push({ label, doc, undo: () => this.put(doc, before, 'undo', label), redo: () => this.put(doc, after, 'redo', label) });
  }

  set(doc: string, pointer: string, value: Json, label?: string) {
    const tokens = parsePointer(pointer);
    if (!tokens.length) throw new Error('Cannot set the whole Document; use change().');
    this.change(doc, label ?? `Change ${tokens.at(-1)}`, draft => setAt(draft, pointer, value));
  }

  /** Replace the data from its source (a folder on disk). Not an Undo step. */
  reload(doc: string, data: Json) {
    const d = this.need(doc);
    if (JSON.stringify(data) === JSON.stringify(d.data)) return;
    this.put(doc, structuredClone(data), 'reload', 'Reload');
  }

  rename(doc: string, name: string) {
    const d = this.need(doc);
    const before = d.info.name;
    if (!name || name === before) return;
    const put = (n: string) => {
      this.need(doc).info.name = n;
      this.emit({ type: 'documents' });
    };
    put(name);
    this.undo?.push({ label: 'Rename Document', doc, undo: () => put(before), redo: () => put(name) });
  }

  /** Add a Document as one Undo step (New, Duplicate): undoing it closes the Document again. */
  create(doc: { id?: string; kind: string; name: string }, data: Json, label = 'New Document'): string {
    const id = this.add(doc, data);
    const info = { ...this.need(id).info };
    const copy = structuredClone(data);
    this.undo?.push({ label, doc: id, undo: () => this.remove(id), redo: () => void this.add(info, copy) });
    return id;
  }

  /** Delete a Document as one Undo step: undoing it brings it back with its id, data and Selection. */
  delete(doc: string, label = 'Delete Document') {
    const d = this.need(doc);
    const was = { info: { ...d.info }, data: d.data, selection: { ...d.selection, items: [...d.selection.items] } };
    const active = this.activeDoc === doc;
    const back = () => {
      this.docs.set(was.info.id, { info: { ...was.info }, data: was.data, selection: { ...was.selection, items: [...was.selection.items] } });
      this.emit({ type: 'documents' });
      if (active) this.setActive(was.info.id);
    };
    this.remove(doc);
    this.undo?.push({ label, doc, undo: back, redo: () => this.remove(doc) });
  }

  /** Close a Document. Not an Undo step: the caller clears Undo steps that would bring it back (opening a Project does). */
  remove(doc: string) {
    if (!this.docs.delete(doc)) return;
    if (this.activeDoc === doc) {
      this.activeDoc = undefined;
      this.emit({ type: 'active', doc: undefined });
    }
    this.emit({ type: 'documents' });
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
  private put(doc: string, data: Json, cause: 'change' | 'undo' | 'redo' | 'reload', label: string) {
    this.need(doc).data = data;
    this.emit({ type: 'data', doc, cause, label });
  }
  /**
   * Say that what is known about the Documents changed though they did not: a kind's code loaded, so their Items
   * can now be named and listed.
   */
  kindsChanged() {
    if (this.docs.size) this.emit({ type: 'documents' });
  }

  private emit(e: DataEvent) {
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

/** Set a value inside `data` in place. The parent must exist; `-` appends to an array. */
export function setAt(data: Json, p: string, value: Json) {
  const tokens = parsePointer(p);
  const last = tokens.pop();
  if (last === undefined) throw new Error('Cannot set the root.');
  const parent = getAt(data, joinPointer(tokens));
  if (Array.isArray(parent)) {
    if (last === '-') parent.push(value);
    else if (/^\d+$/.test(last) && Number(last) <= parent.length) parent[Number(last)] = value;
    else throw new Error(`No index ${last} in ${joinPointer(tokens) || 'the root'}.`);
  } else if (parent && typeof parent === 'object') parent[last] = value;
  else throw new Error(`Nothing at ${joinPointer(tokens) || 'the root'} to set ${last} on.`);
}
