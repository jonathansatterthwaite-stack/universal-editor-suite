import { describe, expect, it } from 'vitest';
// @ts-expect-error jsdom has no types of its own, and one constructor is all this needs.
import { JSDOM } from 'jsdom';
import type { CustomProperty, DocumentKind, Json, MenuItemSpec, PropertyTarget } from '@chimerikal/plugin-api';
import { DataStore, Settings, UndoStack } from '@chimerikal/core';
import { PROPERTY_TYPES, customList, retyped } from '../src/customprops';
import { accepts, dragged } from '../src/fields';
import { createProperties } from '../src/properties';

describe('dragging a number', () => {
  const go = (f: object, start: number, ...moves: [dx: number, fine?: boolean][]) => {
    let raw = start, value = start;
    for (const [dx, fine = false] of moves) ({ raw, value } = dragged({ raw, start, dx, width: 200, fine }, f));
    return value;
  };
  it('a bar follows the pointer from end to end, and stops at round numbers and at its ends', () => {
    expect(go({ type: 'percent' }, 20, [100])).toBe(70);
    expect(go({ type: 'percent' }, 20, [500])).toBe(100);
    expect(go({ type: 'percent' }, 20, [500], [-500])).toBe(20);
    expect(go({ type: 'factor' }, 0.333, [2])).toBe(0.34);
    expect(go({ type: 'percent', min: 50, max: 150 }, 100, [-20])).toBe(90);
  });
  it('another number goes by its step, or by its last decimal, and keeps what is behind it', () => {
    expect(go({ type: 'number', step: 10 }, 105, [30])).toBe(205);
    expect(go({ type: 'number' }, 7, [-30])).toBe(-3);
    expect(go({ type: 'number' }, 0.1, [6])).toBe(0.3);
    expect(go({ type: 'number', whole: true, min: 1 }, 3, [-300])).toBe(1);
  });
  it('Shift is finer', () => {
    expect(go({ type: 'percent' }, 20, [10, true])).toBe(20.5);
    expect(go({ type: 'number', step: 1 }, 4, [3, true])).toBe(4.1);
    expect(go({ type: 'number', whole: true }, 4, [15, true])).toBe(5);
  });
});

describe('custom properties', () => {
  const p = (type: CustomProperty['type'], value: Json, more: Partial<CustomProperty> = {}): CustomProperty => ({ name: 'P', type, value, ...more });
  it('as another type say the same as far as they can', () => {
    expect(retyped(p('factor', 0.35, { max: 2 }), 'percent')).toEqual(p('percent', 35));
    expect(retyped(p('percent', 7), 'factor')).toEqual(p('factor', 0.07));
    expect(retyped(p('number', 250), 'percent').value).toBe(100);
    expect(retyped(p('text', '12.5'), 'number').value).toBe(12.5);
    expect(retyped(p('text', 'soon'), 'number').value).toBe(0);
    expect(retyped(p('text', 'yes'), 'boolean').value).toBe(true);
    expect(retyped(p('text', 'Red'), 'choice')).toEqual(p('choice', 'Red', { choices: ['Red', 'One', 'Two', 'Three'] }));
    expect(retyped(p('choice', 'Red', { choices: ['Red'] }), 'text')).toEqual(p('text', 'Red'));
    const same = p('text', 'x');
    expect(retyped(same, 'text')).toBe(same);
  });
  it('have names of their own, and what is not one can only be taken out', () => {
    const l = customList([{ ...p('text', 'a') } as unknown as Json, { name: 'Text', type: 'text', value: '' }, 7, { name: 'old', type: 'hologram' }], '/properties', () => {});
    expect(l.rows.map(r => [r.name, !!r.field, r.detail])).toEqual([['P', true, undefined], ['Text', true, undefined], ['?', false, 'cannot be shown'], ['old', false, 'cannot be shown']]);
    expect(l.add!.map(a => (a.value as { name: string }).name)).toEqual(['Number', 'Factor', 'Percentage', 'Text 2', 'Choice', 'Checkbox', 'Colour', 'Date']);
    expect(l.add).toHaveLength(Object.keys(PROPERTY_TYPES).length);
    for (const bad of [undefined, null, 3, {}] as (Json | undefined)[]) expect(customList(bad, '/x', () => {}).rows).toEqual([]);
  });
});

const kind: DocumentKind = {
  id: 'box',
  itemName: (d, item) => (d as { parts: { id: string; name: string }[] }).parts.find(x => x.id === item)?.name,
  describe: (d, item) => item === undefined
    ? [{ title: 'Box', fields: [{ path: '/full', label: 'Full', type: 'percent' }, { path: '/size', label: 'Size', type: 'number', optional: true }, { path: '/title', label: 'Title', type: 'text', required: true }, { path: '/tags', label: 'Tags', type: 'lines' }, { path: '/file', label: 'File', type: 'file', accept: 'text/plain' }] },
       { title: 'Parts', fields: [], list: { path: '/parts', noun: 'part', rows: (d as { parts: { id: string; name: string; on: boolean }[] }).parts.map((x, i) => ({ name: x.name, rename: `/parts/${i}/name`, item: x.id, field: { path: `/parts/${i}/on`, label: 'On' }, fields: [{ path: `/parts/${i}/id`, label: 'Id', readonly: true }] })), add: [{ label: 'part', value: { id: 'new', name: 'New', on: false } }] } }]
    : [{ title: 'Part', fields: [{ label: 'Id', value: item }] }],
  custom: (_, item) => (item === undefined ? '/more/own' : undefined),
};
const START = { full: 40, size: 3, title: 'T', tags: ['a', 'b'], parts: [{ id: 'x', name: 'X', on: true }, { id: 'y', name: 'Y', on: false }, { id: 'z', name: 'Z', on: false }] };

function setup(target: PropertyTarget = 'document') {
  const dom = new JSDOM('<div></div>', { pretendToBeVisual: true });
  const win = dom.window as unknown as Window & typeof globalThis, { document } = win;
  globalThis.document = document;
  const undo = new UndoStack(), store = new DataStore(undo), errors: string[] = [];
  let menu: MenuItemSpec[] = [];
  const id = store.add({ kind: 'box', name: 'B' }, structuredClone(START));
  store.setActive(id);
  const run = (c: string, a: any) => ({
    'data.set': () => store.set(a.doc, a.path, a.value, a.label), 'data.insert': () => store.insertAt(a.doc, a.path, a.value, a.label),
    'data.remove': () => store.removeAt(a.doc, a.path, a.label, a.tidy), 'data.move': () => store.moveAt(a.doc, a.path, a.to, a.label),
  })[c]!();
  const props = createProperties(store, () => new Map([['box', kind]]), new Settings(), m => errors.push(m), run, undefined, undefined, (_, items) => (menu = items), async f => `attachment:${f.name}`);
  const el = document.querySelector('div')!;
  props.mount(el, target);
  const panel = (t: string) => [...el.querySelectorAll('details')].find(d => d.querySelector('summary')!.textContent === t)!;
  const field = (t: string) => [...el.querySelectorAll('.ck-field')].find(f => f.querySelector('.ck-flabel')!.textContent === t)?.querySelector<HTMLInputElement>('input,select,textarea');
  const type = (i: HTMLInputElement, v: string) => ((i.value = v), i.dispatchEvent(new win.Event('change')));
  const names = (t = 'Parts') => [...panel(t).querySelectorAll<HTMLElement>('.ck-list-row')].map(r => (r.classList.contains('on') ? '*' : '') + r.querySelector('.ck-list-name')!.textContent);
  const row = (n: number, t = 'Parts') => panel(t).querySelectorAll<HTMLElement>('.ck-list-name')[n]!;
  const press = (n: number, t = 'Parts') => panel(t).querySelectorAll<HTMLButtonElement>('.ck-list-btn')[n]!.click();
  const mouse = (e: Element, k: string, x: number) => e.dispatchEvent(Object.assign(new win.MouseEvent(k, { bubbles: true, cancelable: true, clientX: x, button: 0 }), { pointerId: 1 }));
  const key = (e: Element, k: string, o = {}) => e.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  return { store, undo, id, errors, el, data: () => store.get(id) as unknown as typeof START & { more?: { own: CustomProperty[] } }, panel, field, type, names, row, press, mouse, key, menu: () => menu, settle: () => new Promise(r => setTimeout(r)) };
}

it('knows which files are of a type', () => {
  expect([accepts('image/png, image/gif', 'image/gif'), accepts('image/*', 'image/webp'), accepts('image/png', 'image/webp'), accepts('image/png', ''), accepts(undefined, '')]).toEqual([true, true, false, false, true]);
});

describe('Properties', () => {
  it('takes another file, but not one of another type, nor for something that has changed since', async () => {
    const t = setup();
    const choose = (name: string, type: string) => {
      const i = t.panel('Box').querySelector<HTMLInputElement>('input[type=file]')!;
      Object.defineProperty(i, 'files', { value: [new File(['x'], name, { type })], configurable: true });
      i.dispatchEvent(new (t.el.ownerDocument.defaultView as unknown as typeof globalThis).Event('change'));
    };
    const file = () => (t.data() as { file?: string }).file;
    choose('a.txt', 'text/plain');
    await t.settle();
    expect([file(), t.undo.labels.done, t.panel('Box').querySelector('.ck-ffile')!.textContent]).toEqual(['attachment:a.txt', ['Change File'], 'a.txtReplace…']);
    choose('b.png', 'image/png');
    await t.settle();
    expect([file(), t.errors]).toEqual(['attachment:a.txt', ['“b.png” cannot be used here.']]);
    choose('c.txt', 'text/plain');
    t.store.set(t.id, '/file', 'attachment:other');
    await t.settle();
    expect(file()).toBe('attachment:other');
  });
  it('sets a value as one Undo step, and refuses what does not fit', async () => {
    const t = setup();
    t.type(t.field('Full')!, '250');
    t.type(t.field('Size')!, '');
    t.type(t.field('Title')!, '  ');
    t.type(t.field('Tags')!, ' one \n\ntwo');
    expect(t.data()).toMatchObject({ full: 100, size: null, title: 'T', tags: ['one', 'two'] });
    t.store.set(t.id, '/more', { own: [{ name: 'P', type: 'choice', value: 'Gone', choices: ['A', 'B'] }] });
    await t.settle();
    // One that is no choice any more is still told.
    expect([...t.el.querySelectorAll<HTMLSelectElement>('.ck-list-row select')].map(s => [s.value, s.textContent])).toEqual([['Gone', 'GoneAB']]);
    t.undo.undo();
    expect([t.field('Title')!.value, t.undo.labels.done]).toEqual(['T', ['Change Full', 'Change Size', 'Change Tags']]);
  });
  it('shows a number as it is dragged, and keeps it as one step; Esc does not', () => {
    const t = setup(), box = t.field('Size')!.parentElement!;
    t.mouse(box, 'pointerdown', 0);
    t.mouse(box, 'pointermove', 9);
    t.mouse(box, 'pointermove', 15);
    expect([t.data().size, t.undo.labels.done]).toEqual([8, []]);
    t.mouse(box, 'pointerup', 15);
    expect([t.data().size, t.undo.labels.done]).toEqual([8, ['Change Size']]);
    t.mouse(box, 'pointerdown', 0);
    t.mouse(box, 'pointermove', 60);
    t.key(t.el, 'Escape');
    t.mouse(box, 'pointerup', 60);
    expect([t.data().size, t.field('Size')!.value, t.undo.labels.done.length]).toEqual([8, '8', 1]);
    t.undo.undo();
    expect(t.data().size).toBe(3);
    // A press without moving is to type in it.
    t.mouse(box, 'pointerdown', 0);
    t.mouse(box, 'pointerup', 0);
    expect(t.el.ownerDocument.activeElement).toBe(t.field('Size'));
  });
  it('a list: pick, add, move, rename and remove, after which none is picked', async () => {
    const t = setup();
    expect(t.names()).toEqual(['X', 'Y', 'Z']);
    t.row(1).click();
    expect([t.names(), t.panel('Parts').querySelector('.ck-listbox > .ck-fields')!.textContent, t.store.selection(t.id).active]).toEqual([['X', '*Y', 'Z'], 'Idy', 'y']);
    t.press(2);
    expect(t.names()).toEqual(['*Y', 'X', 'Z']);
    t.key(t.row(0), 'ArrowDown', { altKey: true });
    expect(t.names()).toEqual(['X', '*Y', 'Z']);
    t.key(t.row(1), 'F2');
    const input = t.panel('Parts').querySelector<HTMLInputElement>('input.ck-list-name')!;
    input.value = 'Why';
    t.key(input, 'Enter');
    expect(t.names()).toEqual(['X', '*Why', 'Z']);
    t.press(1);
    expect([t.names(), t.store.selection(t.id).items]).toEqual([['X', 'Z'], []]);
    t.press(1);
    expect(t.names()).toEqual(['X', 'Z']);
    t.press(0);
    expect(t.names()).toEqual(['X', 'Z', '*New']);
    expect(t.undo.labels.done).toEqual(['Move Y', 'Move Y', 'Change part name', 'Remove Why', 'Add part']);
    // Selected somewhere else, such as in the Drawing.
    t.store.select(t.id, ['x']);
    await t.settle();
    expect(t.names()).toEqual(['*X', 'Z', 'New']);
  });
  it('the user’s own properties: made where there were none, and gone without a trace', async () => {
    const t = setup(), own = 'Custom Properties';
    t.press(0, own);
    const pick = (label: string) => (t.menu().find(x => typeof x === 'object' && 'label' in x && x.label === label) as { run(): void }).run();
    pick('Percentage');
    expect([t.data().more, t.names(own)]).toEqual([{ own: [{ name: 'Percentage', type: 'percent', value: 50 }] }, ['*Percentage']]);
    t.type(t.panel(own).querySelector<HTMLInputElement>('.ck-list-row input')!, '80');
    t.type(t.field('Maximum')!, '200');
    t.type(t.field('Type')!, 'factor');
    expect(t.data().more!.own).toEqual([{ name: 'Percentage', type: 'factor', value: 0.8 }]);
    t.press(1, own);
    expect(t.data()).toEqual(START);
    t.undo.undo();
    await t.settle();
    expect(t.names(own)).toEqual(['Percentage']);
  });
  it('shows the Document while nothing in it is selected, and stays at the list when a row is picked', async () => {
    const t = setup('selection');
    t.row(0).click();
    expect([t.names(), t.store.selection(t.id).items]).toEqual([['*X', 'Y', 'Z'], []]);
    t.store.select(t.id, ['y']);
    await t.settle();
    expect(t.el.querySelector('.ck-props-head b')!.textContent).toBe('Y');
  });
});
