import { describe, expect, it } from 'vitest';
import { DataStore, UndoStack, getAt, joinPointer, parsePointer, setAt } from '../src';
import type { DataEvent } from '@chimerikal/plugin-api';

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
