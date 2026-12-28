import { createLayout, isError, splitArea, toPixels, switchEditor, toggleMaximize, type Layout, type LayoutError } from '@chimerikal/layout-core';
import { describe, expect, it } from 'vitest';
import { canShow, divide, editorsFor, reads, roomFor } from '../src/opening';

const EDITORS = [
  { id: 'text', plugin: 'core.text', shows: ['text', 'richtext', '*'] },
  { id: 'cards', plugin: 'data', shows: ['data'] },
  { id: 'other', plugin: 'other', shows: ['scene', 'data'] },
  { id: 'drawing', plugin: 'drawing', shows: ['scene'] },
  { id: 'outliner', plugin: 'core.outliner' },
];

const editorFor = (...a: Parameters<typeof editorsFor>) => editorsFor(...a)[0];

describe('the editor for a Document', () => {
  it('is the one made for its kind', () => {
    expect(editorFor(EDITORS, { id: 'richtext', plugin: 'core.text' })?.id).toBe('text');
    expect(editorFor(EDITORS, { id: 'data', plugin: 'data', plain: true })?.id).toBe('cards');
  });
  it('comes with the kind, if several are made for it', () => expect(editorFor(EDITORS, { id: 'scene', plugin: 'drawing' })?.id).toBe('drawing'));
  it('shows the text of a plain one that has none of its own', () => {
    expect(editorFor(EDITORS, { id: 'rules', plugin: 'game', plain: true })?.id).toBe('text');
    expect(editorFor(EDITORS, { id: 'rules', plugin: 'game' })).toBeUndefined();
  });
  it('shows the text where that is all there is', () => {
    expect(editorFor(EDITORS, { id: 'data', plugin: 'data', plain: true }, true)?.id).toBe('text');
    expect(editorFor(EDITORS, { id: 'scene', plugin: 'drawing' }, true)?.id).toBe('drawing');
  });
  it('shows the pictures in it, before its text and after what reads it', () => {
    const paint = { id: 'paint', plugin: 'image', shows: ['image', ':pictures'] }, cards = { id: 'cards', plugin: 'data', shows: ['data', '*.json'] }, list = [EDITORS[0]!, paint, cards];
    const maps = { id: 'maps', plugin: 'game', plain: true, paintable: true, extension: '.maps.json' };
    expect(editorsFor(list, maps).map(e => e.id)).toEqual(['cards', 'paint', 'text']);
    expect(editorsFor(list, { ...maps, plain: false }).map(e => e.id)).toEqual(['paint']);
    expect(editorsFor(list, { ...maps, paintable: false }).map(e => e.id)).toEqual(['cards', 'text']);
    // A file that is no text has none to show.
    expect(editorsFor(list, { id: 'image', plugin: 'image', plain: true, binary: true, extension: '.png' }).map(e => e.id)).toEqual(['paint']);
    expect(editorsFor(list, { id: 'sound', plugin: 'x', plain: true, binary: true, extension: '.wav' })).toEqual([]);
  });
  it('reads the files of other Plugins that end as its own do', () => {
    const cards = { id: 'cards', plugin: 'data', shows: ['data', '*.json'] }, list = [EDITORS[0]!, cards];
    const rules = { id: 'rules', plugin: 'game', plain: true, extension: '.rules.json' };
    expect(editorsFor(list, rules).map(e => e.id)).toEqual(['cards', 'text']);
    expect(editorsFor(list, rules, true).map(e => e.id)).toEqual(['text', 'cards']);
    // One made for the kind is better still, and the file of a kind that is not plain belongs to that.
    expect(editorsFor([...list, { id: 'board', plugin: 'other', shows: ['rules'] }], rules).map(e => e.id)).toEqual(['board', 'cards', 'text']);
    expect(canShow(cards, { id: 'scene', extension: '.scene.json' })).toBe(false);
    expect(canShow(cards, { id: 'notes', plain: true, extension: '.txt', opens: ['*'] })).toBe(false);
    expect(canShow(cards, { id: 'log', plain: true, extension: '.log', opens: ['.log.json'] })).toBe(true);
    expect([reads(cards, rules), reads(EDITORS[0]!, rules)]).toEqual([true, false]);
  });
  it('has the others after it', () => {
    expect(editorsFor(EDITORS, { id: 'data', plugin: 'data', plain: true }).map(e => e.id)).toEqual(['cards', 'other', 'text']);
    expect(editorsFor(EDITORS, { id: 'data', plugin: 'data', plain: true }, true).map(e => e.id)).toEqual(['text', 'cards', 'other']);
  });
  it('is none of those that show no Documents', () => expect(canShow(EDITORS[4]!, { id: 'text', plain: true })).toBe(false));
});

const ok = (l: Layout | LayoutError): Layout => {
  if (isError(l)) throw new Error(l.message);
  return l;
};
const SIZE = { w: 1000, h: 600 };
const tool = (a: { editor: { type: string } }) => a.editor.type === 'outliner' || a.editor.type === 'properties';
/** a1 the big one | a2 beside it. */
const two = (big: string, small: string, factor = 0.7) => ok(switchEditor(ok(splitArea(createLayout({ type: big }), 'a1', 'vertical', factor)), 'a2', small));

describe('splitting an Area for another editor', () => {
  const one = createLayout({ type: 'drawing' });
  const parts = (size: { w: number; h: number }, keep: { w: number; h: number }, give: { w: number; h: number }) => {
    const r = divide(one, 'a1', size, keep, give);
    const px = r && toPixels(r.layout, size);
    return px && [px.a1, px[r.area]].map(p => [Math.round(p!.w), Math.round(p!.h)]);
  };
  const small = { w: 100, h: 80 };
  it('goes across the longer side, in half', () => {
    expect(parts({ w: 1000, h: 600 }, small, small)).toEqual([[500, 600], [500, 600]]);
    expect(parts({ w: 400, h: 600 }, small, small)).toEqual([[400, 300], [400, 300]]);
  });
  it('moves the line until both editors have room', () => {
    expect(parts({ w: 1000, h: 600 }, { w: 700, h: 80 }, small)).toEqual([[700, 600], [300, 600]]);
    expect(parts({ w: 1000, h: 600 }, small, { w: 700, h: 80 })).toEqual([[300, 600], [700, 600]]);
  });
  it('goes the other way where that has the room', () => expect(parts({ w: 1000, h: 600 }, { w: 600, h: 80 }, { w: 600, h: 80 })).toEqual([[1000, 300], [1000, 300]]));
  it('is not done without room for two', () => expect(parts({ w: 300, h: 200 }, { w: 200, h: 150 }, { w: 200, h: 150 })).toBeUndefined());
});

describe('the Area a Document is opened in', () => {
  it('is the largest', () => expect(roomFor(two('drawing', 'outliner'), SIZE, 'a2', tool)).toMatchObject({ area: 'a1', alone: false }));
  it('leaves the tool it is opened from, however large', () => expect(roomFor(two('outliner', 'drawing'), SIZE, 'a1', tool)).toMatchObject({ area: 'a2', alone: false }));
  it('takes the place of another tool', () => expect(roomFor(two('properties', 'outliner'), SIZE, 'a2', tool)).toMatchObject({ area: 'a1', alone: false }));
  it('takes the place of the Document a link was followed in', () => expect(roomFor(two('drawing', 'properties'), SIZE, 'a1', tool).area).toBe('a1'));
  it('splits a tool that is alone', () => expect(roomFor(createLayout({ type: 'outliner' }), SIZE, 'a1', tool)).toMatchObject({ area: 'a1', alone: true }));
  it('brings the others back from behind a maximized tool, and stays in a maximized Document', () => {
    const l = two('drawing', 'outliner');
    const r = roomFor(ok(toggleMaximize(l, 'a2')), SIZE, 'a2', tool);
    expect(r.area).toBe('a1');
    expect(r.layout.maximized).toBeFalsy();
    const big = roomFor(ok(toggleMaximize(l, 'a1')), SIZE, 'a1', tool);
    expect(big.area).toBe('a1');
    expect(big.layout.maximized).toBeTruthy();
  });
});
