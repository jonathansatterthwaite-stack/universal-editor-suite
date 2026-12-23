// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { Json, PropertyPanel, PropertyRow } from '@chimerikal/plugin-api';
import { DataStore, UndoStack, getAt } from '@chimerikal/core';
import { canon, ofType, settle, translated, type Coll, type Data, type Lang, type ValueType } from '../src/code';
import { DATA_KIND, dataKind } from '../src/index';

const PY = `from collections import deque
a = [1, "two", True, None, [3, 4]]
b = {"x": 1, "y": {"z": [1]}}
c = {1, 2}
d = (1, 2)
e = {1: "one", 2: "two"}
g = []
h = {(1, 2), 3}
k = [Creature(name='Sprig', level=2)]
`;
const FILES: Record<Lang, string> = {
  py: PY,
  js: `const a = [1, "two", null, { x: 1 }];\nconst b = new Map([["k", 1]]);\nconst c = new Set([1, 2]);\n`,
  json: `{\n  "a": [1, "two", null],\n  "b": { "x": { "y": 2 } }\n}\n`,
};
function open(lang: Lang, text = FILES[lang]) {
  const undo = new UndoStack(), store = new DataStore(undo, (_, data, o) => dataKind.settle!(data, o));
  const id = store.add({ kind: DATA_KIND, name: `f.${lang}` }, { text });
  const data = () => store.get(id) as unknown as Data;
  return { store, undo, id, data, panels: (item?: string) => dataKind.describe!(store.get(id)!, item) };
}
/** Every Item, at any depth. */
const all = (list: readonly Coll[]): string[] => list.flatMap(c => [c.id, ...c.items.flatMap(it => [it.id, ...(typeof it.v === 'object' && it.v && 'items' in it.v ? all([it.v as Coll]) : [])])]);
const lists = (p: PropertyPanel[]) => p.flatMap(x => x.list ?? []);
const typeOf = (r: PropertyRow) => r.fields!.find(f => f.label === 'Type')!;
const readVars = (text: string, lang: Lang) => (settle({ text }, { name: `f.${lang}` }) as unknown as Data).vars;
const same = (d: Data, lang: Lang) => expect(readVars(d.text, lang).map(v => `${v.name}=${canon(v)}`)).toEqual(d.vars.map(v => `${v.name}=${canon(v)}`));

describe('what Properties offers', () => {
  for (const lang of ['py', 'js', 'json'] as const)
    it(`every add, remove, move, value and type can be done, and is what the ${lang} file says then`, () => {
      const start = open(lang);
      let done = 0;
      const items = [undefined, ...all(start.data().vars)];
      // A fresh copy for each, so that one does not stand in the way of the next. The places are the same in each.
      const each = (n: number, f: (t: ReturnType<typeof open>, item: string | undefined) => void) => {
        const t = open(lang), before = t.data().text;
        f(t, n ? all(t.data().vars)[n - 1] : undefined);
        same(t.data(), lang);
        if (t.undo.position) {
          t.undo.undo();
          expect(t.data().text).toBe(before);
        }
        done++;
      };
      items.forEach((item, n) => {
        const ps = start.panels(item);
        ps.flatMap(p => p.fields).forEach((f, k) => {
          const field = (t: ReturnType<typeof open>, i?: string) => t.panels(i).flatMap(p => p.fields)[k]!;
          if (f.command?.id === 'dataviz.type') for (const o of f.options!) each(n, (t, i) => t.store.change(t.id, 'Type', d => void ((d as unknown as Data).vars = ofType(t.data().vars, field(t, i).command!.args!.item as string, o.value as ValueType))));
          else if (f.path && !f.readonly) each(n, (t, i) => {
            const { path, type } = field(t, i), v: Json = type === 'number' ? 77 : type === 'boolean' ? !getAt(t.store.get(t.id), path!) : 'seventy';
            t.store.set(t.id, path!, v);
            expect(getAt(t.store.get(t.id), path!)).toEqual(v);
          });
        });
        lists(ps).forEach((l, k) => {
          const list = (t: ReturnType<typeof open>, i?: string) => lists(t.panels(i))[k]!;
          l.add?.forEach((_, a) => each(n, (t, i) => {
            const now = list(t, i), had = now.rows.length;
            t.store.insertAt(t.id, `${now.path}/-`, now.add![a]!.value);
            expect(list(t, i).rows).toHaveLength(had + 1);
          }));
          l.rows.forEach((r, at) => {
            if (l.remove !== false) each(n, (t, i) => {
              t.store.removeAt(t.id, `${list(t, i).path}/${at}`);
              expect(list(t, i).rows).toHaveLength(l.rows.length - 1);
            });
            if (l.move !== false && at) each(n, (t, i) => {
              t.store.moveAt(t.id, `${list(t, i).path}/${at}`, 0);
              expect(list(t, i).rows).toHaveLength(l.rows.length);
              if (r.rename) expect(list(t, i).rows[0]!.name).toBe(r.name);
            });
            if (r.rename) each(n, (t, i) => {
              t.store.set(t.id, list(t, i).rows[at]!.rename!, 'renamed');
              expect(list(t, i).rows[at]!.name).toBe('renamed');
            });
            if (r.fields) expect(typeOf(r)).toBeDefined();
          });
        });
      });
      expect(done).toBeGreaterThan(20);
    });
  it('a tuple and a class’s object are only looked at, and code the program works out is left alone', () => {
    const t = open('py', 'd = (1, 2)\nx = [f(3)]\n');
    const [d, x] = t.data().vars;
    expect(lists(t.panels(d!.id))[0]).toMatchObject({ remove: false, move: false, rows: [{ detail: '1' }, { detail: '2' }] });
    expect(lists(t.panels(d!.id))[0]!.add).toBeUndefined();
    expect(typeOf(lists(t.panels(x!.id))[0]!.rows[0]!).command).toBeUndefined();
  });
  it('a key that is there already is refused, with nothing changed', () => {
    const t = open('py'), text = t.data().text;
    expect(() => t.store.set(t.id, '/vars/1/items/0/k', 'y')).toThrow(/already a key “y”/);
    expect(t.data().text).toBe(text);
  });
});

describe('a value as another type', () => {
  const v = (text: string) => readVars(text, 'py');
  const to = (text: string, type: ValueType) => {
    const vars = v(text);
    return canon(ofType(vars, vars[0]!.items[0]!.id, type)[0]!.items[0]!.v);
  };
  it('says the same as far as it can', () => {
    expect([to('a = ["12"]', 'number'), to('a = ["x"]', 'number'), to('a = [12]', 'text'), to('a = ["no"]', 'boolean'), to('a = [3]', 'boolean'), to('a = [3]', 'none'), to('a = [3]', 'list'), to('a = [None]', 'text')]).toEqual(['12', '0', '"12"', 'false', 'true', 'null', 'list()', '""']);
  });
  it('a set holds each value once, and no list', () => {
    const vars = v('a = [1, 1, 2]\nb = [[1]]');
    expect(canon(ofType(vars, vars[0]!.id, 'set')[0])).toBe('set(1,2)');
    expect(() => ofType(vars, vars[1]!.id, 'set')).toThrow(/cannot hold a list/);
    expect(() => ofType(vars, 'gone', 'set')).toThrow(/not there any more/);
  });
});

it('the user’s own properties stay beside the file, whatever is done to the data', () => {
  const t = open('py'), own = [{ name: 'Done', type: 'percent', value: 40 }];
  for (const p of own) t.store.insertAt(t.id, '/beside/properties/-', p);
  t.store.set(t.id, '/vars/0/items/0/v', 9);
  t.store.set(t.id, '/text', 'a = [1]\n');
  expect(t.data()).toMatchObject({ vars: [{ name: 'a' }], beside: { properties: own } });
  expect(translated(t.data(), 'js').data).toMatchObject({ beside: { properties: own } });
  t.store.removeAt(t.id, '/beside/properties/0', 'Remove', true);
  expect(t.data().beside).toBeUndefined();
});
