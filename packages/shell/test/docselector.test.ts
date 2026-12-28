import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error jsdom has no types of its own, and one constructor is all this needs.
import { JSDOM } from 'jsdom';
import { DataStore, UndoStack } from '@chimerikal/core';
import { mountSelector } from '../src/docselector';

/** An editor that only shows a Document's name, as every editor uses the selector. */
function setup(docs: [string, string][] = [['a', 'text'], ['b', 'text'], ['c', 'rich']], gone?: string, painted?: string[]) {
  const { document } = new JSDOM('<header></header><main></main>').window as { document: Document };
  const undo = new UndoStack();
  const store = new DataStore(undo);
  for (const [name, kind] of docs) store.add({ id: name, kind, name }, {});
  let shown: string | undefined = docs[0]?.[0];
  let menu: string[] = [];
  const heard = new Set<() => void>();
  const main = document.querySelector('main')!;
  const show = (d: string | undefined) => {
    shown = d;
    heard.forEach(f => f());
  };
  mountSelector(document.querySelector('header')!, { kind: ['text', 'rich'], ...(painted ? { pictures: true } : {}), pick: show, empty: main }, {
    store,
    title: k => ({ text: 'Text', rich: 'Rich Text', map: 'Maps' })[k]!,
    templates: () => [],
    formats: () => [],
    retired: k => k === gone,
    plain: () => [], pictures: () => ['map'], painted: doc => !!painted?.includes(doc),
    canClose: () => false,
    current: () => shown,
    onShown: f => (heard.add(f), () => void heard.delete(f)),
    run: (id, a) => {
      const { kind, doc } = a as { kind: string; doc: string };
      return id === 'data.new' ? store.create({ kind, name: 'new' }, {}) : id === 'data.delete' ? store.delete(doc) : undefined;
    },
    popup: (_a, items) => void (menu = items.flatMap(i => (typeof i === 'object' && 'label' in i ? [i.label as string] : []))),
  });
  const buttons = () => [...main.querySelectorAll('button')].map(b => b.textContent);
  const press = (label: string) => [...main.querySelectorAll('button')].find(b => b.textContent === label)!.click();
  return { store, undo, show, buttons, press, shown: () => shown, add: () => document.querySelectorAll<HTMLElement>('.ck-docsel-btn')[0]!.click(), menu: () => (document.querySelector<HTMLElement>('.ck-docsel-browse')!.click(), menu), says: () => main.querySelector('p')?.textContent };
}

describe('the Document selector', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => void (t = setup()));

  it('shows none when the Document shown is deleted, and offers the others', () => {
    t.store.delete('a');
    expect(t.shown()).toBeUndefined();
    expect(t.says()).toBe('No Text or Rich Text is open here.');
    expect(t.buttons()).toEqual(['New Text', 'New Rich Text', 'b', 'c']);
    t.press('c');
    expect(t.shown()).toBe('c');
    expect(t.buttons()).toEqual([]);
  });

  it('shows it again when Undo brings it back, and none after Redo', () => {
    t.store.delete('a');
    t.undo.undo();
    expect(t.shown()).toBe('a');
    t.undo.redo();
    expect(t.shown()).toBeUndefined();
  });

  it('leaves a Document picked since alone', () => {
    t.store.delete('a');
    t.show('b');
    t.undo.undo();
    expect(t.shown()).toBe('b');
  });

  it('does not mind that another Document is deleted or made', () => {
    t.store.delete('b');
    t.store.add({ kind: 'text', name: 'd' }, {});
    expect(t.shown()).toBe('a');
    t.store.delete('a');
    t.store.add({ kind: 'text', name: 'e' }, {});
    expect(t.shown()).toBeUndefined();
  });

  it('goes back to what was shown before when New is undone', async () => {
    t.show(t.store.create({ kind: 'text', name: 'new' }, {}));
    t.undo.undo();
    expect(t.shown()).toBe('a');
    t.store.delete('a');
    t.press('New Text');
    await Promise.resolve();
    expect(t.store.info(t.shown()!)?.name).toBe('new');
    t.undo.undo();
    expect(t.shown()).toBeUndefined();
  });

  it('shows those of a kind another has taken the place of, and offers no new one', () => {
    t = setup(undefined, 'rich');
    expect(t.menu().filter(l => l.startsWith('New'))).toEqual(['New Text']);
    t.show('c');
    expect(t.menu()).toContain('✓ c'.slice(2));
    t.store.delete('c');
    expect(t.buttons()).toEqual(['New Text', 'a', 'b']);
  });

  it('shows the first one there is when there was none at all', () => {
    t = setup([]);
    expect(t.buttons()).toEqual(['New Text', 'New Rich Text']);
    const id = t.store.create({ kind: 'rich', name: 'r' }, {});
    expect(t.shown()).toBe(id);
    t.undo.undo();
    expect(t.shown()).toBeUndefined();
  });

  it('goes to Documents with a picture in them, and makes none of their kind', () => {
    const p = setup([['m', 'map'], ['units', 'map'], ['a', 'text']], undefined, ['m']);
    expect(p.menu()).toContain('m');
    expect(p.menu()).not.toContain('units');
    p.add();
    expect(p.store.documents().map(d => d.kind)).toEqual(['map', 'map', 'text', 'text']);
  });

  it('keeps showing a Document that is made another kind it can show', () => {
    t.store.convert('a', 'rich', {}, 'Make Rich Text');
    expect(t.shown()).toBe('a');
    t.store.convert('a', 'scene', {}, 'Make a Scene');
    expect(t.shown()).toBeUndefined();
  });
});
