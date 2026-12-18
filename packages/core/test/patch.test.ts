import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Json } from '@chimerikal/plugin-api';
import { DataStore, UndoStack, apply, diff, frozen, invert, plain } from '../src';

const text = (v: unknown) => JSON.stringify(v);
/** Few keys and values, so that two random values often have parts in common. */
const key = fc.constantFrom('a', 'b', 'c', '1', '2', '10', '__proto__', 'a/b', '');
const { json } = fc.letrec<{ json: Json }>(tie => ({
  json: fc.oneof(
    { maxDepth: 4, withCrossShrink: true },
    fc.constantFrom<Json[]>(null, true, 0, 1, 'x', 'xy', 'yx', '', '日本語', '🙂🙃'),
    fc.array(tie('json'), { maxLength: 6 }),
    fc.uniqueArray(fc.tuple(key, tie('json')), { maxLength: 6, selector: e => e[0] }).map(e => Object.fromEntries(e) as Json),
  ),
}));
/** A value and the same value after a few edits. */
const edited = fc.tuple(json, fc.array(fc.tuple(fc.nat(), fc.nat(), fc.nat(3), json), { maxLength: 5 })).map(([v, edits]) => {
  const root = { v: plain(v) };
  for (const [where, which, how, x] of edits) {
    const all: object[] = [];
    const visit = (o: unknown) => { if (o && typeof o === 'object') all.push(o), Object.values(o).forEach(visit); };
    visit(root);
    const o = all[where % all.length]! as Record<string, unknown>;
    if (o === root) root.v = plain(x);
    else if (Array.isArray(o)) how === 0 ? o.splice(which % (o.length + 1), 1) : how === 1 ? o.splice(which % (o.length + 1), 0, plain(x)) : how === 2 ? o.reverse() : (o[which % (o.length || 1)] = plain(x));
    else { const k = Object.keys(o)[which % (Object.keys(o).length || 1)] ?? 'k'; if (k === '__proto__') continue; if (how === 3) { const v = o[k]; delete o[k]; o[k] = v; } else how === 0 ? delete o[k] : (o[how === 1 ? k + 'n' : k] = plain(x)); }
  }
  return [plain(v), plain(root.v)] as const;
});

describe('patches', () => {
  it('go from any value to any other and back, key order included, as JSON', () => {
    fc.assert(
      fc.property(fc.oneof(edited, fc.tuple(json.map(plain), json.map(plain))), ([a, b]) => {
        const was = text(a);
        const p = plain(diff(a, b)) as never;
        const there = apply(frozen(a), p);
        expect(text(there)).toBe(text(b));
        expect(text(apply(frozen(there), invert(p)))).toBe(was);
        expect(diff(a, b).length === 0).toBe(was === text(b));
      }),
      { numRuns: 5000 },
    );
  });

  it('see the order of keys, also inside a list', () => {
    const a = plain([{ x: 1, y: 2 }, 3]), b = plain([{ y: 2, x: 1 }, 3]);
    expect(text(apply(a, diff(a, b)))).toBe(text(b));
  });

  it('share what did not change', () => {
    const a = plain({ big: { x: [1, 2] }, list: [{ n: 1 }, { n: 2 }] }) as any;
    const b = apply(a, diff(a, plain({ big: { x: [1, 2] }, list: [{ n: 1 }, { n: 3 }] }))) as any;
    expect(b.big).toBe(a.big);
    expect(b.list[0]).toBe(a.list[0]);
    expect(a.list[1].n).toBe(2);
  });

  it('hold only what changed', () => {
    const rows = Array.from({ length: 1000 }, (_, id) => ({ id, name: `Row ${id}` }));
    const ops = (b: unknown) => diff(plain({ rows }), plain({ rows: b }));
    expect(ops(rows.map(r => (r.id === 500 ? { ...r, name: 'Row five 500' } : r)))).toEqual([{ path: ['rows', 500, 'name'], op: 'splice', at: 4, del: '', ins: 'five ' }]);
    // Three rows deleted in different places are three edits, not everything between the first and the last.
    expect(ops(rows.filter(r => ![3, 4, 900].includes(r.id))).map(o => [o.op === 'splice' && o.at, o.del])).toEqual([[900, [rows[900]]], [3, [rows[3], rows[4]]]]);
    expect(ops([...rows, { id: 1000, name: 'new' }])).toHaveLength(1);
  });

  it('are never much bigger than the two values', () => {
    const a = Array.from({ length: 2000 }, (_, i) => i), b = a.map(i => -i - 1);
    expect(text(diff(a, b)).length).toBeLessThan(text([a, b]).length + 100);
  });

  it('refuse a value they do not fit', () => {
    const p = diff({ a: 'one' }, { a: 'two' });
    expect(() => apply({ b: 1 }, p)).toThrow(/does not fit/);
    expect(() => apply({ a: 'x' }, p)).toThrow(/does not fit/);
  });
});

describe('Undo steps of a Document', () => {
  it('reach every state again, with reloads, deleting and other Documents in between', () => {
    const step = fc.oneof(
      { weight: 4, arbitrary: fc.record({ do: fc.constant('change' as const), doc: fc.nat(), v: json }) },
      { weight: 1, arbitrary: fc.record({ do: fc.constant('reload' as const), doc: fc.nat(), v: json }) },
      { weight: 1, arbitrary: fc.record({ do: fc.constant('delete' as const), doc: fc.nat(), v: json }) },
      { weight: 1, arbitrary: fc.record({ do: fc.constant('create' as const), doc: fc.nat(), v: json }) },
      { weight: 4, arbitrary: fc.record({ do: fc.constant('go' as const), doc: fc.nat(), v: json }) },
    );
    fc.assert(
      fc.property(fc.array(step, { maxLength: 30 }), steps => {
        const undo = new UndoStack(), store = new DataStore(undo);
        store.add({ kind: 'k', name: 'a' }, { a: [1] });
        // What each step found and left in the Document it changed: the whole values, as the store used to keep.
        let model: { doc: string; before: string | undefined; after: string | undefined }[] = [];
        const see = (d: string) => (store.info(d) ? text(store.get(d)) : undefined);
        const docs = () => store.documents().map(d => d.id);
        const record = (doc: string, before: string | undefined, at: number) => {
          if (undo.position > at) model = [...model.slice(0, at), { doc, before, after: see(doc) }];
        };
        for (const s of steps) {
          const id = docs()[s.doc % (docs().length || 1)], at = undo.position;
          if (s.do === 'create') record(store.create({ kind: 'k', name: 'n' }, s.v), undefined, at);
          else if (s.do === 'go') {
            const to = s.doc % (undo.steps().length + 1);
            while (undo.position > to) { const m = model[undo.position - 1]!; undo.undo(); expect(see(m.doc)).toBe(m.before); }
            while (undo.position < to) { const m = model[undo.position]!; undo.redo(); expect(see(m.doc)).toBe(m.after); }
          } else if (id && s.do === 'reload') store.reload(id, s.v);
          else if (id) {
            const before = see(id);
            s.do === 'delete' ? store.delete(id) : store.change(id, 'x', () => s.v);
            record(id, before, at);
          }
        }
      }),
      { numRuns: 3000 },
    );
  });

  it('go past a reload of a Document they also made', () => {
    const undo = new UndoStack(), store = new DataStore(undo);
    const id = store.create({ kind: 'k', name: 'n' }, { n: 0 });
    store.reload(id, { n: 1, from: 'disk' });
    store.change(id, 'x', d => void d.n++);
    undo.goTo(0);
    expect(store.info(id)).toBeUndefined();
    undo.goTo(2);
    expect(store.get(id)).toEqual({ n: 2, from: 'disk' });
    undo.undo();
    expect(store.get(id)).toEqual({ n: 1, from: 'disk' });
  });

  it('keep data from being changed in place', () => {
    const store = new DataStore(new UndoStack());
    const mine = { list: [{ n: 1 }] };
    const id = store.add({ kind: 'k', name: 'a' }, mine);
    expect(() => ((store.get(id) as any).list[0].n = 2)).toThrow();
    const row = { n: 5 };
    store.change(id, 'Add', d => void d.list.push(row));
    expect(() => (store.get(id) as any).list.push(1)).toThrow();
    // What the caller passed in stays the caller's.
    mine.list[0]!.n = row.n = 9;
    expect(store.get(id)).toEqual({ list: [{ n: 1 }, { n: 5 }] });
  });
});
