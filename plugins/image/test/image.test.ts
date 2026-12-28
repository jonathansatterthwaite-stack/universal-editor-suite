import type { Json, PictureLayer } from '@chimerikal/plugin-api';
import { describe, expect, it } from 'vitest';
import { colorOf, draw, type Point } from '../src/cells';
import { fewer } from '../src/index';
import { blankImage, imageKind, LAYER, pixelsOf, sized } from '../src/kind';
import { cutOf, fitted, LEAVE, looks, packed, pieceOf, readCut, textOfCut } from '../src/look';

const grey = (g: number) => colorOf(g, g, g);
const layer = (o: Partial<PictureLayer>): PictureLayer => ({ id: 'a', name: 'A', cells: new Uint32Array(4), ...o });
const heights = layer({ id: 'heights', values: [0, 85, 170, 255].map((g, i) => ({ id: String(i), name: `Height ${i}`, color: `#${g.toString(16).padStart(2, '0').repeat(3)}`, ...(i ? {} : { empty: true }) })) });

describe('the Image', () => {
  it('is painted as one picture, and the file says the same', async () => {
    const data = { ...(blankImage(4, 3) as object), beside: { properties: [] } } as Json, p = imageKind.pictures!.get(data, '')!;
    expect([p.width, p.height, p.layers.map(l => l.id)]).toEqual([4, 3, [LAYER]]);
    const cells = draw(p.layers[0]!.cells, { w: 4, h: 3 }, { tool: 'line', points: [[0, 0], [3, 0]], value: grey(9) });
    const now = imageKind.pictures!.paint(data, '', LAYER, cells) as { text: string; beside: unknown };
    expect([[...pixelsOf(now as Json).cells].slice(0, 5), now.beside]).toEqual([[grey(9), grey(9), grey(9), grey(9), 0], { properties: [] }]);
    expect(await imageKind.file!.read(await imageKind.file!.write(now.text))).toBe(now.text);
  });
  it('is no picture while its text is not one', () => {
    for (const d of [null, { text: 'hello' }, []] as Json[]) expect([imageKind.pictures!.list(d), imageKind.pictures!.get(d, ''), imageKind.describe!(d)]).toEqual([[], undefined, []]);
  });
  it('gets other edges without stretching, and refuses more than can be edited', () => {
    const data = imageKind.pictures!.paint(blankImage(2), '', LAYER, Uint32Array.of(1, 2, 3, 4));
    expect([...pixelsOf(sized(data, 1, 3, [1, 0])).cells]).toEqual([2, 4, 0]);
    expect(() => sized(data, 5000, 5000)).toThrow(/too many/);
  });
});

describe('layers together', () => {
  it('show through what is nothing, and through a layer that is only partly there', () => {
    const ground = layer({ values: [{ id: '.', name: 'Ground', color: '#646464' }, { id: '#', name: 'Rock', color: '#000000' }], cells: Uint32Array.of(0, 0, 1, 1) });
    const over = { ...heights, opacity: 0.5, cells: Uint32Array.of(0, 3, 0, 3) };
    expect([...looks([ground, over])]).toEqual([grey(100), grey(178), grey(0), grey(128)]);
    // Alone, nothing has a colour too, and there is no other to mix it with.
    expect([...looks([ground, over], 'heights')]).toEqual([grey(0), grey(255), grey(0), grey(255)]);
    const colors = layer({ cells: Uint32Array.of(1, 2, 3, 4) });
    expect(looks([colors])).toBe(colors.cells);
  });
});

describe('pieces between layers', () => {
  const photo = { w: 3, h: 1, cells: Uint32Array.of(grey(250), grey(90), 0) };
  it('turn a grey picture into heights, and heights into colours', () => {
    expect([...fitted(photo, heights).cells]).toEqual([3, 1, LEAVE]);
    expect([...fitted(cutOf({ w: 3, h: 1, cells: Uint32Array.of(0, 1, 3) }, heights), {}).cells]).toEqual([0, grey(85), grey(255)]);
  });
  it('keep the same values where they are known, in whatever order', () => {
    const turned = { values: [...heights.values!].reverse() };
    expect([...fitted(cutOf({ w: 2, h: 1, cells: Uint32Array.of(0, 3) }, heights), turned).cells]).toEqual([3, 0]);
  });
  it('go through the clipboard as text, and nothing else is taken for one', () => {
    for (const cut of [cutOf(photo, {}), cutOf({ w: 1, h: 2, cells: Uint32Array.of(1, 2) }, heights)]) expect(readCut(textOfCut(cut).replace(/\n/g, '\r\n'))).toEqual(cut);
    for (const t of ['', 'hello', 'chimerikal cells 2 2\nnull\nAA', 'chimerikal cells 1 1\n{"a":1}\n*AAAAAAA=']) expect(readCut(t), t).toBeUndefined();
    expect(pieceOf(packed(photo))).toEqual(photo);
  });
});

it('writes a stroke with only the points it needs', () => {
  const path: Point[] = [[0, 0], [1, 0], [2, 0], [2, 0], [5, 0], [5, 1], [6, 2], [7, 3], [9, 4]], size = { w: 10, h: 5 }, none = new Uint32Array(50);
  expect(fewer(path)).toEqual([[0, 0], [5, 0], [5, 1], [7, 3], [9, 4]]);
  expect(draw(none, size, { tool: 'brush', points: fewer(path), value: 1 })).toEqual(draw(none, size, { tool: 'brush', points: path, value: 1 }));
  expect(fewer([[1, 1], [1, 1]])).toEqual([[1, 1]]);
});
