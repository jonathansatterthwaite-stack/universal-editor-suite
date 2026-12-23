import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DataStore, UndoStack, getAt, joinPointer, parsePointer, setAt } from '../src';
import type { DataEvent, Json } from '@chimerikal/plugin-api';

describe('JSON Pointer', () => {
  it('parses and joins with escapes', () => {
    expect(parsePointer('')).toEqual([]);
    expect(parsePointer('/a~1b/~0c/0')).toEqual(['a/b', '~c', '0']);
    expect(joinPointer(['a/b', '~c', 0])).toBe('/a~1b/~0c/0');
    expect(() => parsePointer('a')).toThrow(/start with/);
  });
  it('gets and sets', () => {
    const d = { shapes: [{ x: 1 }, { x: 2 }], name: 'n' };
    expect(getAt(d, '/shapes/1/x')).toBe(2);
    expect(getAt(d, '/shapes/9/x')).toBeUndefined();
    expect(getAt(d, '/toString')).toBeUndefined();
    setAt(d, '/shapes/0/x', 5);
    setAt(d, '/shapes/-', { x: 3 });
    expect(d.shapes.map(s => s.x)).toEqual([5, 2, 3]);
    expect(() => setAt(d, '/nope/x', 1)).toThrow(/Nothing at/);
  });
});

describe('DataStore', () => {
  const setup = () => {
    const undo = new UndoStack();
    const store = new DataStore(undo);
    const events: DataEvent[] = [];
    store.onChange(e => events.push(e));
    const id = store.add({ kind: 'scene', name: 'Scene' }, { shapes: [{ id: 's1', x: 1 }] });
    return { undo, store, events, id };
  };

  it('changes data as one Undo step and never mutates the old value', () => {
    const { undo, store, events, id } = setup();
    const before = store.get(id);
    store.set(id, '/shapes/0/x', 9, 'Move');
    expect(getAt(store.get(id), '/shapes/0/x')).toBe(9);
    expect(getAt(before, '/shapes/0/x')).toBe(1);
    expect(undo.labels.done).toEqual(['Move']);
    undo.undo();
    expect(store.get(id)).toEqual(before);
    undo.redo();
    expect(getAt(store.get(id), '/shapes/0/x')).toBe(9);
    expect(events.filter(e => e.type === 'data').map(e => e.type === 'data' && `${e.cause}:${e.label}`)).toEqual(['change:Move', 'undo:Move', 'redo:Move']);
  });

  it('replaces the data when the edit returns a value', () => {
    const { undo, store, id } = setup();
    store.change(id, 'Load', () => ({ shapes: [] }));
    expect(store.get(id)).toEqual({ shapes: [] });
    undo.undo();
    expect(getAt(store.get(id), '/shapes/0/id')).toBe('s1');
  });

  it('skips changes that change nothing', () => {
    const { undo, store, id } = setup();
    store.set(id, '/shapes/0/x', 1);
    expect(undo.canUndo).toBe(false);
  });

  it('keeps a Selection per Document, outside Undo', () => {
    const { undo, store, events, id } = setup();
    store.select(id, ['s1', 's2', 's1']);
    expect(store.selection(id)).toEqual({ items: ['s1', 's2'], active: 's2' });
    store.select(id, ['s1', 's2'], 's1');
    expect(store.selection(id).active).toBe('s1');
    const n = events.length;
    store.select(id, ['s1', 's2'], 's1');
    expect(events.length).toBe(n);
    expect(undo.canUndo).toBe(false);
  });

  it('tracks the active Document and renames as an Undo step', () => {
    const { undo, store, id } = setup();
    store.setActive('missing');
    expect(store.active()).toBeUndefined();
    store.setActive(id);
    expect(store.active()).toBe(id);
    store.rename(id, 'Board');
    expect(store.info(id)?.name).toBe('Board');
    undo.undo();
    expect(store.info(id)?.name).toBe('Scene');
  });

  it('gives unique ids', () => {
    const { store, id } = setup();
    const b = store.add({ id, kind: 'k', name: 'b' }, null);
    expect(b).not.toBe(id);
    expect(store.documents().map(d => d.id)).toEqual([id, b]);
  });

  it('creates and deletes Documents as Undo steps, bringing back id, data and Selection', () => {
    const { undo, store, id } = setup();
    const n = store.create({ kind: 'scene', name: 'Two' }, { shapes: [] });
    expect(undo.labels.done).toEqual(['New Document']);
    undo.undo();
    expect(store.info(n)).toBeUndefined();
    undo.redo();
    expect(store.info(n)?.name).toBe('Two');
    store.select(id, ['s1']);
    store.setActive(id);
    store.delete(id);
    expect(store.info(id)).toBeUndefined();
    expect(store.active()).toBeUndefined();
    undo.undo();
    expect(store.get(id)).toEqual({ shapes: [{ id: 's1', x: 1 }] });
    expect(store.selection(id).items).toEqual(['s1']);
    expect(store.active()).toBe(id);
    undo.redo();
    expect(store.info(id)).toBeUndefined();
  });

  it('says why a Document is gone: deleted, undone, or closed', () => {
    const { undo, store, id } = setup();
    const heard: unknown[] = [];
    store.onChange(e => e.type === 'documents' && heard.push(e.cause));
    const n = store.create({ kind: 'k', name: 'n' }, null);
    undo.undo();
    expect(store.wasDeleted(n)).toBe(false);
    store.delete(id);
    expect(store.wasDeleted(id)).toBe(true);
    undo.undo();
    expect(store.wasDeleted(id)).toBe(false);
    store.remove(id);
    expect(heard).toEqual([undefined, 'undo', undefined, undefined, undefined]);
  });

  it('makes a Document one of another kind as one Undo step, between other steps', () => {
    const { undo, store } = setup();
    const id = store.create({ kind: 'text', name: 'Notes' }, { text: 'a' });
    store.change(id, 'Type', () => ({ text: 'ab' }));
    store.select(id, ['x']);
    store.convert(id, 'rich', { content: ['ab'] }, 'Make Rich');
    expect([store.info(id), store.get(id), store.selection(id).items]).toEqual([{ id, kind: 'rich', name: 'Notes' }, { content: ['ab'] }, []]);
    store.change(id, 'Type', d => void d.content.push('c'));
    const seen: unknown[] = [];
    for (let i = 0; i < 3; i++) undo.undo(), seen.push([store.info(id)?.kind, store.get(id)]);
    expect(seen).toEqual([['rich', { content: ['ab'] }], ['text', { text: 'ab' }], ['text', { text: 'a' }]]);
    for (let i = 0; i < 3; i++) undo.redo();
    expect([store.info(id)?.kind, store.get(id)]).toEqual(['rich', { content: ['ab', 'c'] }]);
    // Deleted and brought back, it is still what it was made.
    store.delete(id);
    undo.undo();
    undo.undo();
    undo.undo();
    expect([store.info(id)?.kind, store.get(id)]).toEqual(['text', { text: 'ab' }]);
  });

  it('adds many Documents as one Undo step', () => {
    const { undo, store, id } = setup();
    const ids = store.createAll(['a', 'b', 'c'].map(name => ({ kind: 'k', name, data: { name } })), 'Add 3 Documents');
    expect(undo.labels.done).toEqual(['Add 3 Documents']);
    let told = 0;
    store.onChange(() => told++);
    undo.undo();
    expect(told).toBe(1);
    expect(store.documents().map(d => d.id)).toEqual([id]);
    undo.redo();
    expect(store.documents().map(d => d.id)).toEqual([id, ...ids]);
    expect(ids.map(d => store.get(d))).toEqual([{ name: 'a' }, { name: 'b' }, { name: 'c' }]);
    expect(store.createAll([])).toEqual([]);
    expect(undo.labels.done).toHaveLength(1);
  });
});

describe('a kind that says one thing in two ways', () => {
  /** `text` holds numbers, `list` has them: whichever changes, the other follows. A name that ends in `!` doubles them. */
  type D = { text: string; list?: number[]; loud?: boolean };
  const settle = (_: string, data: Json, { was, name }: { was?: Json; name: string }): Json => {
    const d = data as unknown as D, old = was as unknown as D | undefined, loud = name.endsWith('!');
    if (d.list?.some(n => n < 0)) throw new Error('no place for that');
    const same = (a?: number[], b?: number[]) => a?.join() === b?.join();
    if (old && old.text === d.text && !same(old.list, d.list)) return { text: d.list!.join(' '), list: d.list!, loud };
    const list = (d.text.match(/\d+/g) ?? []).map(Number);
    return same(list, d.list) && d.loud === loud ? data : { text: d.text, list, loud };
  };
  function settling() {
    const undo = new UndoStack();
    let on = true;
    const store = new DataStore(undo, (k, d, o) => (on ? settle(k, d, o) : d));
    const id = store.add({ kind: 'n', name: 'a' }, { text: '1 2' });
    const now = () => ({ ...(store.get(id) as unknown as D) });
    return { undo, store, id, now, off: (f: () => void) => ((on = false), f(), (on = true)) };
  }

  it('makes the other part of a change part of the same Undo step', () => {
    const { undo, store, id, now } = settling();
    expect(now()).toEqual({ text: '1 2', list: [1, 2], loud: false });
    store.change(id, 'Type', d => void (d.text += ' 3'));
    store.set(id, '/list/0', 9);
    expect([now(), undo.steps().length]).toEqual([{ text: '9 2 3', list: [9, 2, 3], loud: false }, 2]);
    undo.undo();
    expect(now()).toEqual({ text: '1 2 3', list: [1, 2, 3], loud: false });
    undo.undo();
    undo.redo();
    undo.redo();
    expect(now().text).toBe('9 2 3');
    store.reload(id, { text: '7' });
    expect([now().list, undo.steps().length]).toEqual([[7], 2]);
    undo.undo();
    expect(now().text).toBe('1 2 3');
  });
  it('refuses a change it has no place for, and leaves everything as it was', () => {
    const { undo, store, id, now } = settling();
    const was = store.get(id);
    expect(() => store.change(id, 'Edit', d => void d.list.push(-1))).toThrow('no place');
    expect([store.get(id) === was, undo.steps().length, now().text]).toEqual([true, 0, '1 2']);
  });
  it('follows its name, in the step that changed it', () => {
    const { undo, store, id, now } = settling();
    store.rename(id, 'a!');
    expect([store.info(id)?.name, now().loud, undo.steps().length]).toEqual(['a!', true, 1]);
    undo.undo();
    expect([store.info(id)?.name, now().loud]).toEqual(['a', false]);
    undo.redo();
    expect([store.info(id)?.name, now().loud]).toEqual(['a!', true]);
    store.convert(id, 'n', { text: '4' }, 'Convert', 'b');
    expect([store.info(id)?.name, now()]).toEqual(['b', { text: '4', list: [4], loud: false }]);
    undo.undo();
    expect([store.info(id)?.name, now().loud]).toEqual(['a!', true]);
  });
  it('sees to what was there before its code was', () => {
    const { undo, store, id, now, off } = settling();
    let other = '';
    off(() => {
      other = store.add({ kind: 'n', name: 'b' }, { text: '5' });
      store.change(id, 'Type', d => void (d.text = '8'));
    });
    expect([store.get(other), now().list]).toEqual([{ text: '5' }, [1, 2]]);
    const heard: string[] = [];
    store.onChange(e => heard.push(e.type === 'data' ? e.cause : e.type));
    store.kindsChanged();
    expect([store.get(other), now().list, heard]).toEqual([{ text: '5', list: [5], loud: false }, [8], ['reload', 'reload', 'documents']]);
    undo.undo();
    expect(now()).toEqual({ text: '1 2', list: [1, 2], loud: false });
    undo.redo();
    expect(now().list).toEqual([8]);
  });
});

describe('lists and previews', () => {
  const setup = (data: Json) => {
    const undo = new UndoStack(), store = new DataStore(undo), id = store.add({ kind: 'k', name: 'n' }, data);
    return { undo, store, id, get: () => store.get(id) };
  };
  it('puts in, moves and takes out, each as one Undo step', () => {
    const t = setup({ l: [1, 2, 3] });
    t.store.insertAt(t.id, '/l/-', 4);
    t.store.insertAt(t.id, '/l/0', 0);
    t.store.moveAt(t.id, '/l/0', 4);
    t.store.removeAt(t.id, '/l/1');
    expect(t.get()).toEqual({ l: [1, 3, 4, 0] });
    for (let i = 0; i < 4; i++) t.undo.undo();
    expect(t.get()).toEqual({ l: [1, 2, 3] });
    for (const bad of [() => t.store.moveAt(t.id, '/l/0', 3), () => t.store.removeAt(t.id, '/l/3'), () => t.store.insertAt(t.id, '/l', 1), () => t.store.insertAt(t.id, '/l/0/x/-', 1)]) expect(bad).toThrow();
    expect([t.get(), t.undo.position]).toEqual([{ l: [1, 2, 3] }, 0]);
  });
  it('makes a list that is not there, and tidies one that is empty again', () => {
    const t = setup({ a: 1 });
    t.store.insertAt(t.id, '/b/c/-', 'x');
    expect(t.get()).toEqual({ a: 1, b: { c: ['x'] } });
    t.store.removeAt(t.id, '/b/c/0', 'Remove', true);
    expect(t.get()).toEqual({ a: 1 });
    t.undo.undo();
    t.store.set(t.id, '/b/d', 2);
    t.store.removeAt(t.id, '/b/c/0', 'Remove', true);
    expect(t.get()).toEqual({ a: 1, b: { d: 2 } });
    const e = setup({ l: [1] });
    e.store.removeAt(e.id, '/l/0');
    expect(e.get()).toEqual({ l: [] });
  });
  it('a preview is seen but is no step, and goes before anything else is done', () => {
    const t = setup({ a: 1, b: 1 }), was = t.get(), heard: string[] = [];
    t.store.onChange(e => e.type === 'data' && heard.push(e.cause));
    t.store.preview(t.id, '/a', 5);
    t.store.preview(t.id, '/a', 6);
    expect([t.get(), t.undo.position]).toEqual([{ a: 6, b: 1 }, 0]);
    t.store.endPreview(t.id);
    expect([t.get() === was, heard]).toEqual([true, ['reload', 'reload', 'reload']]);
    t.store.preview(t.id, '/a', 7);
    t.store.set(t.id, '/b', 2);
    expect(t.get()).toEqual({ a: 1, b: 2 });
    t.store.preview(t.id, '/a', 8);
    t.undo.undo();
    expect(t.get()).toEqual({ a: 1, b: 1 });
    t.undo.redo();
    expect(t.get()).toEqual({ a: 1, b: 2 });
    expect(() => t.store.preview(t.id, '/x/y', 1)).toThrow();
    t.store.preview(t.id, '/a', 9);
    t.store.delete(t.id);
    t.undo.undo();
    expect(t.get()).toEqual({ a: 1, b: 2 });
  });
});

describe('Documents on several timelines', () => {
  it('are as they were after a step, whichever way the user comes to it', () => {
    const act = fc.oneof(fc.record({ do: fc.constantFrom('set', 'push', 'delete', 'rename', 'new', 'reload', 'undo', 'redo'), n: fc.nat(9) }), fc.record({ do: fc.constant('go'), n: fc.nat(25) }));
    fc.assert(
      fc.property(fc.array(act, { maxLength: 40 }), acts => {
        const u = new UndoStack(), store = new DataStore(u);
        store.add({ id: 'a', kind: 'k', name: 'A' }, { v: 0, list: [1, 2, 3] });
        const now = () => JSON.stringify(store.documents().map(d => [d.id, d.name, store.get(d.id)]).sort());
        const was = new Map([[0, now()]]);
        // What comes from outside is not a step: after it, only that every step can still be done is certain.
        let outside = false;
        for (const { do: what, n } of acts) {
          const docs = store.documents(), doc = docs[n % Math.max(1, docs.length)]?.id;
          if (what === 'undo') u.undo();
          else if (what === 'redo') u.redo();
          else if (what === 'go') u.goToStep(n);
          else if (what === 'new') store.create({ kind: 'k', name: `N${n}` }, { v: n, list: [] });
          else if (!doc) continue;
          else if (what === 'set') store.set(doc, '/v', n);
          else if (what === 'push') store.change(doc, 'push', d => void d.list.push({ n }));
          else if (what === 'delete') store.delete(doc);
          else if (what === 'rename') store.rename(doc, `R${n}`);
          else {
            store.reload(doc, { v: -n, list: [n] });
            outside = true;
          }
          if (what === 'undo' || what === 'redo' || what === 'go') outside || expect(now()).toBe(was.get(u.at));
          else was.set(u.at, now());
        }
      }),
      { numRuns: 300 },
    );
  });
});
