// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { DataStore, UndoStack } from '@chimerikal/core';
import type { Json } from '@chimerikal/plugin-api';
import { dataKind } from '../src/index';
import { type Binding, type Coll, type Data } from '../src/code';

const { copy, paste, remove } = dataKind.clipboard!;
/** A Data Document in the app: every change goes through the text of its file. */
function open(text: string, name = 'a.py', beside?: object) {
  const store = new DataStore(new UndoStack(), (_, data, o) => dataKind.settle!(data, o));
  const id = store.create({ kind: 'dataviz.data', name }, { text, ...(beside ? { beside } : {}) } as Json);
  const data = () => store.get(id) as unknown as Data;
  const coll = (n: string) => data().vars.find(v => v.name === n) as Binding;
  return {
    data, coll,
    text: () => data().text.trim(),
    /** The id of one value: its Collection, then the place in it, and so on. */
    id: (n: string, ...path: number[]) => path.reduce<{ id: string; v: unknown }>((at, i) => (at.v as Coll).items[i]!, { id: coll(n).id, v: coll(n) }).id,
    copy: (...ids: string[]) => copy(data() as unknown as Json, ids)!,
    paste(from: { data: Json } | { text: string }, at?: string) {
      let items: string[] = [];
      store.change(id, 'Paste', d => {
        const done = paste(d as Json, from, at);
        items = done.items;
        return done.data;
      });
      return items;
    },
    remove: (...ids: string[]) => store.change(id, 'Delete', d => remove(d as Json, ids)),
  };
}

it('copies a value after the one selected, or into the collection selected', () => {
  const d = open('a = [1, 2, 3]');
  const one = d.copy(d.id('a', 0));
  expect(one.text).toBe('1');
  expect(d.paste(one, d.id('a', 1))).toEqual([d.id('a', 2)]);
  expect(d.text()).toBe('a = [1, 2, 1, 3]');
  d.paste({ text: '7, "x"' }, d.id('a'));
  expect(d.text()).toBe("a = [1, 2, 1, 3, 7, 'x']".replace(/'/g, d.text().includes('"') ? '"' : "'"));
  d.remove(d.id('a', 0), d.id('a', 5));
  expect(d.text()).toBe('a = [2, 1, 3, 7]');
});
it('puts what was cut back where it was when nothing else is selected', () => {
  const d = open('a = [1, 2, 3]\nb = [4]'), was = d.text(), got = d.copy(d.id('a', 1));
  d.remove(d.id('a', 1));
  d.paste(got);
  expect(d.text()).toBe(was);
  // In another Document there is no such place: a collection of its own.
  const e = open('c = [1]');
  e.paste(got);
  expect(e.text()).toBe('c = [1]\ndata = [2]');
});
it('copies whole collections under a name of their own, and keeps the rest of the file', () => {
  const d = open('# mine\nsun = [1, [2, 3]]\n\nprint(sun)');
  const [id] = d.paste(d.copy(d.id('sun')), d.id('sun'));
  expect(d.data().vars.map(v => v.name)).toEqual(['sun', 'sun2']);
  expect(d.coll('sun2').id).toBe(id);
  expect(d.text()).toContain('# mine\nsun = [1, [2, 3]]');
  expect(d.text()).toContain('sun2 = [1, [2, 3]]');
  // A copy, not the same one twice.
  d.paste({ text: '9' }, id);
  expect(d.text()).toContain('sun = [1, [2, 3]]\n');
  d.remove(d.id('sun2'));
  expect(d.data().vars.map(v => v.name)).toEqual(['sun']);
});
it('gives keys and ids of their own', () => {
  const d = open("ages = {'ana': 31, 1: 2}\nrows = [{'id': 1, 'n': 'a'}, {'id': 2, 'n': 'b'}]");
  d.paste(d.copy(d.id('ages', 0)), d.id('ages', 0));
  d.paste(d.copy(d.id('ages', 2)), d.id('ages'));
  expect(d.text()).toMatch(/ages = \{'ana': 31, 'ana2': 31, 1: 2, 2: 2\}/);
  d.paste(d.copy(d.id('rows', 0)), d.id('rows'));
  expect(d.text()).toContain("{'id': 3, 'n': 'a'}");
});
it('says no where the language does', () => {
  const d = open('p = (1, 2)\ns = {1, 2}'), was = d.text();
  expect(() => d.paste({ text: '3' }, d.id('p'))).toThrow('a tuple cannot be changed');
  expect(() => d.remove(d.id('p', 0))).toThrow('a tuple cannot be changed');
  expect(() => d.paste({ text: '[1]' }, d.id('s'))).toThrow('a set cannot hold a list');
  expect(() => d.paste({ text: '2' }, d.id('s'))).toThrow('has that already');
  expect(() => d.paste({ text: '  ' })).toThrow('nothing on the clipboard');
  expect(d.text()).toBe(was);
});
it('reads text from anywhere', () => {
  const list = (text: string, name?: string) => {
    const d = open(name?.endsWith('.json') ? '{"a": []}' : 'a = []', name);
    d.paste({ text }, d.id('a'));
    return d.coll('a').items.map(it => it.v);
  };
  expect(list('red')).toEqual(['red']);
  expect(list('hello there, you')).toEqual(['hello there, you']);
  // A column and a table of a spreadsheet.
  expect(list('1\r\n2\r\nx y\r\n')).toEqual([1, 2, 'x y']);
  expect(list('a\t1\nb\t2')).toMatchObject([{ kind: 'list', items: [{ v: 'a' }, { v: 1 }] }, { kind: 'list', items: [{ v: 'b' }, { v: 2 }] }]);
  expect(list('true, null', 'a.json')).toEqual([true, null]);
  expect(list('{"b": [1]}')).toMatchObject([{ kind: 'dict', items: [{ k: 'b' }] }]);
  // Whole collections, from another language too.
  const d = open('a = [1]');
  d.paste({ text: '{"b": [1, true], "c": {"x": 1}}' });
  expect(d.data().vars.map(v => v.name)).toEqual(['a', 'b', 'c']);
  d.paste({ text: 'const t = [5];' });
  expect(d.coll('t').items[0]!.v).toBe(5);
});
it('copies each thing once, in the order they are in', () => {
  const d = open('a = [1, [2, 3], 4]');
  expect(d.copy(d.id('a', 2), d.id('a', 1, 0), d.id('a', 1)).text).toBe('[2, 3], 4');
  expect(d.copy(d.id('a', 0), d.id('a')).text).toBe('a = [1, [2, 3], 4]');
  expect(copy(d.data() as unknown as Json, ['gone'])).toBeUndefined();
});
it('goes from one language to another as it can', () => {
  const py = open("a = {'x': None, 'y': (1, 2)}"), js = open('{"b": []}', 'b.json');
  js.paste(py.copy(py.id('a')));
  expect(JSON.parse(js.text())).toEqual({ b: [], a: { x: null, y: [1, 2] } });
});
it('takes the connections of a node along', () => {
  const beside = { schemas: { 'n|e': { bind: { nodes: 'n', connections: 'e', key: 'id', from: 'a', to: 'b' } } } };
  const d = open("n = [{'id': 'x'}, {'id': 'y'}, {'id': 'z'}]\ne = [{'a': 'x', 'b': 'y'}, {'a': 'y', 'b': 'z'}]", 'a.py', beside);
  d.remove(d.id('n', 0));
  expect(d.coll('e').items).toHaveLength(1);
  // A copy of a node is another node.
  d.paste(d.copy(d.id('n', 0)), d.id('n', 0));
  expect(d.text()).toContain("'y2'");
  expect(d.data().beside).toEqual(beside);
  d.remove(d.id('e'));
  expect(d.data().beside).toBeUndefined();
});
