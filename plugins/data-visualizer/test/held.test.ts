import { beforeEach, describe, expect, it } from 'vitest';
import { DataStore, UndoStack } from '@chimerikal/core';
import type { DocumentKind, Json } from '@chimerikal/plugin-api';
import { itemAt, type Coll, type Data, type Item } from '../src/code';
import { clipboardOf, forget, hold, type Held } from '../src/held';

const TEXT = `// The rules of a game.
{
  "units": [
    { "id": "scout", "hp": 40 }, // cheap
    { "id": "tank", "hp": 170 }
  ]
}
`;
/** Another Plugin's kind: its Items are the units, and of its text it only knows where those are. */
const rules: DocumentKind = {
  id: 'rules',
  settle: d => {
    if (String((d as { text: string }).text).includes('forbidden')) throw new Error('the rules forbid it');
    return { read: true, ...(d as object) } as unknown as Json;
  },
  place: (d, item) => [...(d as { text: string }).text.matchAll(/\{ "id": "(\w+)"[^}]*\}/g)].filter(m => m[1] === item).map(m => ({ from: m.index, to: m.index + m[0].length }))[0],
  itemAt: (d, at) => [...(d as { text: string }).text.matchAll(/\{ "id": "(\w+)"[^}]*\}/g)].find(m => m.index <= at && at <= m.index + m[0].length)?.[1],
};
function open(text = TEXT, name = 'game.rules.json') {
  const undo = new UndoStack(), store = new DataStore(undo, (_, d, o) => rules.settle!(d, o));
  const id = store.add({ kind: 'rules', name }, { text });
  const host = Object.assign(Object.create(store) as DataStore, {
    place: (d: string, item: string) => rules.place!(store.get(d)!, item),
    itemAt: (d: string, at: number) => rules.itemAt!(store.get(d)!, at),
    kinds: () => [{ id: 'rules', title: 'Rules', plain: true, extension: '.rules.json', templates: [], formats: [], editors: [] }],
  });
  const h = hold(host, id, 'dataviz.data');
  return { undo, store, id, host, h, file: () => (store.get(id) as { text: string }).text };
}
const units = (h: Held) => (h.now().vars[0] as Coll).items;
const field = (it: Item, k: string) => (it.v as Coll).items.find(f => f.k === k)!;
const put = (h: Held, f: (d: Data) => void) => h.change('Change', d => {
  const next = structuredClone(d);
  f(next);
  return next;
});
beforeEach(() => forget(() => false));

describe('a file of another Plugin', () => {
  it('is read from its text, and only the value that changes is written', () => {
    const t = open();
    expect(t.h.foreign).toBe(true);
    const was = units(t.h).map(u => u.id);
    put(t.h, d => void (field((d.vars[0] as Coll).items[1]!, 'hp').v = 200));
    expect(t.file()).toBe(TEXT.replace('170', '200'));
    expect(t.undo.position).toBe(1);
    // The Plugin's own data stays, and nothing of this editor's goes in.
    expect(Object.keys(t.store.get(t.id) as object).sort()).toEqual(['read', 'text']);
    t.undo.undo();
    expect(t.file()).toBe(TEXT);
    // A value is the same one after a change here, Undo, and a change of the text elsewhere.
    t.store.change(t.id, 'Typing', d => ({ ...(d as object), text: TEXT.replace('40', '45') }));
    expect(units(t.h).map(u => u.id)).toEqual(was);
    expect(field(units(t.h)[0]!, 'hp').v).toBe(45);
  });
  it('shares its values between editors, and keeps the open cards out of the file', () => {
    const t = open(), other = hold(t.host, t.id, 'dataviz.data');
    expect(other.now()).toBe(t.h.now());
    put(t.h, d => void (d.pins = [d.vars[0]!.id]));
    expect([other.now().pins.length, t.undo.position]).toEqual([1, 0]);
  });
  it('keeps the settings of a graph beside it', () => {
    const t = open(), schemas = { 'units|links': { bind: { nodes: 'units' } } };
    t.h.change('Set Up', ({ lang: _, ...d }) => ({ ...d, beside: { schemas } }));
    expect(t.store.get(t.id)).toMatchObject({ text: TEXT, beside: { schemas } });
    expect(t.h.now().beside).toEqual({ schemas });
  });
  it('stays as it was if the Plugin refuses the change', () => {
    const t = open();
    expect(() => put(t.h, d => void (field((d.vars[0] as Coll).items[0]!, 'id').v = 'forbidden'))).toThrow('the rules forbid it');
    expect(field(units(t.h)[0]!, 'id').v).toBe('scout');
    expect(t.file()).toBe(TEXT);
  });
  it('selects the Item that a value is in, and stays on that value', () => {
    const t = open(), [scout, tank] = units(t.h), hp = field(tank!, 'hp').id;
    t.h.select(hp);
    expect([t.store.selection(t.id).active, t.h.selected()]).toEqual(['tank', hp]);
    put(t.h, d => void (field((d.vars[0] as Coll).items[1]!, 'hp').v = 1));
    expect(t.h.selected()).toBe(hp);
    // Picked elsewhere, such as in the Outliner: the whole of it.
    t.store.select(t.id, ['scout']);
    expect([(scout!.v as Coll).id, scout!.id]).toContain(t.h.selected());
    t.h.select(t.h.now().vars[0]!.id);
    expect([t.store.selection(t.id).active, t.h.selected()]).toEqual([undefined, t.h.now().vars[0]!.id]);
  });
  it('copies, cuts, pastes and duplicates one value', () => {
    let [, tank] = [] as Item[];
    const t = open(), [scout] = units(t.h), done: (string | undefined)[] = [], no: string[] = [];
    const clip = (id?: string) => clipboardOf(t.h, id, (what, e) => (e ? no.push((e as Error).message) : done.push(what)));
    tank = units(t.h)[1];
    expect(clip(field(tank!, 'hp').id).copy()).toBe('"hp": 170');
    clip(field(scout!, 'id').id).paste('"hp": 170');
    expect(t.file()).toBe(TEXT.replace('"scout", "hp": 40', '"scout", "hp2": 170, "hp": 40'));
    expect(done.at(-1)).toBe(field(units(t.h)[0]!, 'hp2').id);
    clip(done.at(-1)!).remove(true);
    expect(t.file()).toBe(TEXT);
    // Nothing is selected after a Cut: it goes back to where it was, and what is not from here is for the kind.
    const none = clip(undefined);
    expect([none.empty, none.copy(), none.paste('"hp": 7')]).toEqual([true, undefined, false]);
    const hp = clip(field(units(t.h)[1]!, 'hp').id), text = hp.copy()!;
    hp.remove(true);
    expect(t.file()).toBe(TEXT.replace('"tank", "hp": 170', '"tank"'));
    none.paste(text);
    expect(t.file()).toBe(TEXT);
    const other = open(TEXT.replace('scout', 'spy'));
    forget(() => false);
    expect(clipboardOf(other.h, undefined, () => {}).paste(text)).toBe(false);
    forget(() => false);
    [tank] = units(t.h).slice(1);
    clip(tank!.id).duplicate();
    expect(units(t.h).map(u => field(u, 'id').v)).toEqual(['scout', 'tank', 'tank2']);
    expect([t.undo.position, no]).toEqual([5, []]);
  });
  it('goes by the ending of its kind until it is saved', () => {
    const t = open(TEXT, 'New rules');
    expect([t.h.name(), t.h.now().lang, units(t.h).length]).toEqual(['New rules.rules.json', 'json', 2]);
    expect(itemAt(t.h.now(), TEXT.indexOf('170'))).toBe(field(units(t.h)[1]!, 'hp').id);
  });
});
