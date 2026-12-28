// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { DataStore, UndoStack } from '@chimerikal/core';
import type { DocumentKind, EditorClipboard, Json } from '@chimerikal/plugin-api';
import { createClipboard } from '../src/clipboard';

// A kind whose Items are words, and one whose Items cannot be copied.
type Words = { id: string; w: string }[];
let n = 0;
const words: DocumentKind = {
  id: 'words',
  itemName: (d, id) => (d as Words).find(x => x.id === id)?.w,
  clipboard: {
    many: true,
    copy(d, ids) {
      const got = (d as Words).filter(x => ids.includes(x.id)).map(x => x.w);
      return got.length ? { data: got, text: got.join(' ') } : undefined;
    },
    paste(d, from, at) {
      const list = d as Words, put = ('data' in from ? (from.data as string[]).map(w => `${w}*`) : from.text.split(' ')).map(w => ({ id: `n${++n}`, w }));
      if (put.some(x => x.w === 'no')) throw new Error('it says no');
      list.splice(at ? list.findIndex(x => x.id === at) + 1 : list.length, 0, ...put);
      return { data: list, items: put.map(x => x.id) };
    },
    remove: (d, ids) => (d as Words).filter(x => !ids.includes(x.id)),
  },
};
const kinds: Record<string, DocumentKind> = { words, plain: { id: 'plain' } };

function setup(own?: EditorClipboard) {
  const undo = new UndoStack(), store = new DataStore(undo), said: string[] = [];
  let system = '', refuse = false;
  const doc = store.create({ kind: 'words', name: 'W' }, [{ id: 'a', w: 'one' }, { id: 'b', w: 'two' }, { id: 'c', w: 'three' }] as Json);
  const plain = store.create({ kind: 'plain', name: 'P' }, {});
  store.setActive(doc);
  const at = {
    store, undo, said, doc, plain,
    list: () => (store.get(doc) as Words).map(x => x.w).join(' '),
    names: () => store.selection(doc).items.map(id => (store.get(doc) as Words).find(x => x.id === id)!.w),
    refuse: () => (refuse = true),
    system: () => system,
    put: (t: string) => (system = t),
    clip: createClipboard({
      store,
      own: () => own,
      kind: id => kinds[id],
      items: d => (store.get(d) as Words).map(x => ({ id: x.id, name: x.w })),
      run: (id, a) => (id.startsWith('items.') ? (({ 'items.delete': at.clip.items.remove, 'items.paste': at.clip.items.paste, 'items.duplicate': at.clip.items.duplicate }) as Record<string, (a: never) => unknown>)[id]!(a as never) : undefined),
      can: () => true,
      keys: () => undefined,
      notify: m => void said.push(m),
      writing: () => (document.activeElement instanceof HTMLInputElement ? document.activeElement : undefined),
      system: { read: async () => (refuse ? Promise.reject(new Error('denied')) : system), write: async t => (refuse ? Promise.reject(new Error('denied')) : void (system = t)) },
    }),
  };
  return at;
}
/** One of the browser's events, with what is on the clipboard. */
function fire(type: string, text = '') {
  let held = text;
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { getData: () => held, setData: (_: string, t: string) => (held = t) } });
  document.activeElement!.dispatchEvent(e);
  return { text: held, took: e.defaultPrevented };
}

beforeEach(() => document.body.replaceChildren());

it('copies and pastes with the keys, as one Undo step, and selects what came in', async () => {
  const t = setup(), stop = t.clip.listen(document, el => el instanceof HTMLInputElement);
  t.store.select(t.doc, ['a']);
  const got = fire('copy');
  expect(got).toEqual({ text: 'one', took: true });
  t.store.select(t.doc, ['b']);
  // The Item itself, not its text, and after the one that is selected.
  expect(fire('paste', got.text).took).toBe(true);
  expect([t.list(), t.names()]).toEqual(['one two one* three', ['one*']]);
  t.undo.undo();
  await Promise.resolve();
  // Undo also selects what was, so the next paste goes to the same place.
  expect([t.list(), t.names()]).toEqual(['one two three', ['two']]);
  // Something was copied in another app since.
  fire('paste', 'four');
  expect(t.list()).toBe('one two four three');
  stop();
  expect(fire('copy').took).toBe(false);
});
it('leaves it to an editor that has something of its own selected', async () => {
  const did: unknown[] = [];
  const t = setup({ copy: () => 'hp', paste: x => void did.push(x), duplicate: () => did.push('again'), remove: cut => did.push(cut ? 'cut' : 'gone') });
  const stop = t.clip.listen(document, el => el instanceof HTMLInputElement);
  t.store.select(t.doc, ['a']);
  expect(fire('cut')).toEqual({ text: 'hp', took: true });
  fire('paste', '7');
  t.clip.edit.duplicate();
  t.clip.edit.remove();
  await t.clip.edit.copy(true);
  expect([did, t.system(), t.list()]).toEqual([['cut', '7', 'again', 'gone', 'cut'], 'hp', 'one two three']);
  // While the user writes, it is about the text.
  document.body.append(Object.assign(document.createElement('input')));
  document.querySelector('input')!.focus();
  expect(fire('paste', '8').took).toBe(false);
  // Also for a Document whose own Items cannot be copied.
  t.store.setActive(t.plain);
  expect([t.clip.menu().map(m => (typeof m === 'object' && 'label' in m ? m.label : m)).join(), did.length]).toEqual(['Cut,Copy,Paste,Duplicate,Delete', 5]);
  stop();
});
it('cuts as one step', async () => {
  const t = setup(), stop = t.clip.listen(document, () => false);
  t.store.select(t.doc, ['a', 'c']);
  expect(fire('cut').text).toBe('one three');
  expect([t.list(), t.undo.labels.done.at(-1)]).toEqual(['two', 'Cut 2 items']);
  t.undo.undo();
  await Promise.resolve();
  expect([t.list(), t.names()]).toEqual(['one two three', ['one', 'three']]);
  stop();
});
it('leaves text and other Documents to the browser', () => {
  const t = setup(), stop = t.clip.listen(document, el => el instanceof HTMLInputElement);
  t.store.select(t.doc, ['a']);
  const input = document.body.appendChild(document.createElement('input'));
  input.focus();
  for (const e of ['copy', 'cut', 'paste']) expect(fire(e, 'x')).toEqual({ text: 'x', took: false });
  input.blur();
  t.store.setActive(t.plain);
  for (const e of ['copy', 'cut', 'paste']) expect(fire(e, 'x').took).toBe(false);
  expect([t.list(), t.clip.when(), t.clip.menu()]).toEqual(['one two three', { 'edit.can': false, 'edit.canPaste': false, 'edit.canDuplicate': false, 'edit.canSelectAll': false }, []]);
  stop();
});
it('does the same from a menu, also when the clipboard is refused', async () => {
  const t = setup();
  t.store.select(t.doc, ['b']);
  await t.clip.edit.copy();
  expect(t.system()).toBe('two');
  await t.clip.edit.paste();
  expect(t.list()).toBe('one two two* three');
  t.refuse();
  await t.clip.edit.copy(true);
  expect(t.list()).toBe('one two three');
  await t.clip.edit.paste();
  expect(t.list()).toBe('one two three two**');
});
it('duplicates, deletes and selects all', () => {
  const t = setup();
  t.store.select(t.doc, ['a']);
  t.clip.edit.duplicate();
  expect([t.list(), t.undo.labels.done.at(-1)]).toEqual(['one one* two three', 'Duplicate “one”']);
  t.clip.edit.selectAll();
  t.clip.edit.remove();
  expect([t.list(), t.store.selection(t.doc).items]).toEqual(['', []]);
});
it('says why something cannot be pasted, and changes nothing', () => {
  const t = setup(), steps = t.undo.labels.done.length;
  expect(t.clip.items.paste({ doc: t.doc, text: 'no' })).toBe(false);
  expect([t.said, t.list(), t.undo.labels.done.length]).toEqual([['That was not done: it says no.'], 'one two three', steps]);
  t.clip.items.paste({ doc: t.plain, text: 'x' });
  expect(t.said[1]).toContain('nothing can be pasted into that Document');
});
