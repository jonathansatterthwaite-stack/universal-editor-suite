import { describe, expect, it } from 'vitest';
import { between, colorOf, colorsIn, copy, draw, hexOf, line, nearest, paste, readColor, resized, squared, straight, turned, type Cells, type Stroke } from '../src/cells';

/** Cells from a drawing: a digit is a value, and a dot is 0. */
const of = (...rows: string[]) => ({ size: { w: rows[0]!.length, h: rows.length }, cells: Uint32Array.from(rows.join(''), c => (c === '.' ? 0 : Number(c))) });
const show = (cells: Cells, w: number) => Array.from({ length: cells.length / w }, (_, y) => [...cells.subarray(y * w, (y + 1) * w)].map(v => v || '.').join(''));
const blank = (w: number, h: number) => of(...Array.from({ length: h }, () => '.'.repeat(w)));
const does = (from: ReturnType<typeof of>, s: Omit<Stroke, 'value'> & { value?: number }) => show(draw(from.cells, from.size, { value: 1, ...s }), from.size.w);

describe('painting', () => {
  it('leaves the cells it got, and gives them back if nothing changes', () => {
    const p = blank(3, 1);
    expect(draw(p.cells, p.size, { tool: 'brush', points: [[1, 0]], value: 2 })).not.toBe(p.cells);
    expect(show(p.cells, 3)).toEqual(['...']);
    expect(draw(p.cells, p.size, { tool: 'brush', points: [[1, 0]], value: 0 })).toBe(p.cells);
    expect(draw(p.cells, p.size, { tool: 'brush', points: [[9, 9]], value: 1 })).toBe(p.cells);
  });
  it('leaves no gaps where the brush went fast', () => {
    expect(does(blank(5, 1), { tool: 'brush', points: [[0, 0], [4, 0], [2, 0]] })).toEqual(['11111']);
    const pts = line([0, 0], [7, 3]);
    expect(pts).toHaveLength(8);
    expect(pts.every((p, i) => !i || Math.max(Math.abs(p[0] - pts[i - 1]![0]), Math.abs(p[1] - pts[i - 1]![1])) === 1)).toBe(true);
  });
  it('has round and square brushes, also at the edge', () => {
    expect(does(blank(5, 5), { tool: 'brush', points: [[2, 2]], size: 5 })).toEqual(['.111.', '11111', '11111', '11111', '.111.']);
    expect(does(blank(4, 4), { tool: 'brush', points: [[2, 2]], size: 4, square: true })).toEqual(['1111', '1111', '1111', '1111']);
    expect(does(blank(3, 3), { tool: 'brush', points: [[0, 0]], size: 3 })).toEqual(['11.', '11.', '...']);
  });
  it('draws an edge or a whole rectangle, whichever corner is first', () => {
    expect(does(blank(4, 4), { tool: 'rectangle', points: [[3, 3], [0, 0]] })).toEqual(['1111', '1..1', '1..1', '1111']);
    expect(does(blank(4, 3), { tool: 'rectangle', points: [[1, 0], [2, 1]], filled: true })).toEqual(['.11.', '.11.', '....']);
    expect(does(blank(5, 5), { tool: 'rectangle', points: [[0, 0], [4, 4]], size: 2 })).toEqual(['11111', '11111', '11.11', '11111', '11111']);
    // Its edge is where it was drawn, though that is not in the picture.
    expect(does(blank(3, 3), { tool: 'rectangle', points: [[1, 1], [9, 9]] })).toEqual(['...', '.11', '.1.']);
  });
  it('fills what hangs together, or all that is like it', () => {
    const p = of('..2.', '222.', '...2');
    expect(does(p, { tool: 'fill', points: [[0, 0]] })).toEqual(['112.', '222.', '...2']);
    expect(does(p, { tool: 'fill', points: [[0, 0]], everywhere: true })).toEqual(['1121', '2221', '1112']);
  });
  it('paints the other side too', () => {
    for (const [mirror, rows] of [['across', ['1..1', '....', '....']], ['down', ['1...', '....', '1...']], ['both', ['1..1', '....', '1..1']], ['turn', ['1...', '....', '...1']]] as const)
      expect(does(blank(4, 3), { tool: 'brush', points: [[0, 0]], mirror }), mirror).toEqual(rows);
    expect(does(of('.2.2.'), { tool: 'fill', points: [[0, 0]], mirror: 'across' })).toEqual(['12.21']);
  });
  it('stays in what is selected', () => {
    const within = { x: 1, y: 0, w: 2, h: 9 };
    expect(does(blank(4, 2), { tool: 'line', points: [[0, 0], [3, 0]], within })).toEqual(['.11.', '....']);
    expect(does(blank(4, 2), { tool: 'fill', points: [[1, 1]], within })).toEqual(['.11.', '.11.']);
    expect(does(blank(4, 2), { tool: 'fill', points: [[0, 0]], within })).toEqual(['....', '....']);
  });
  it('holds lines straight and rectangles square', () => {
    expect([straight([0, 0], [9, 2]), straight([0, 0], [1, -7]), straight([5, 5], [2, 7])]).toEqual([[9, 0], [0, -7], [2, 8]]);
    expect(squared([5, 5], [2, 6])).toEqual([2, 8]);
    expect(between([3, 4], [1, 9])).toEqual({ x: 1, y: 4, w: 3, h: 6 });
  });
});

describe('pieces', () => {
  const p = of('12..', '34..', '....');
  it('are copied and put elsewhere, with a hole where they were', () => {
    const part = copy(p.cells, p.size, { x: -1, y: 0, w: 3, h: 2 })!;
    expect([part.w, part.h, ...part.cells]).toEqual([2, 2, 1, 2, 3, 4]);
    expect(show(paste(p.cells, p.size, part, [3, 1], { cut: { x: 0, y: 0, w: 2, h: 2 }, blank: 5 }), 4)).toEqual(['55..', '55.1', '...3']);
    expect(show(paste(p.cells, p.size, { w: 2, h: 1, cells: Uint32Array.of(0, 9) }, [0, 0], { skip: v => v === 0 }), 4)).toEqual(['19..', '34..', '....']);
    expect(copy(p.cells, p.size, { x: 4, y: 0, w: 1, h: 1 })).toBeUndefined();
    expect(paste(p.cells, p.size, part, [0, 0])).toBe(p.cells);
    // The same on the other side, turned round: what was there is taken away on both.
    const two = { w: 2, h: 1, cells: Uint32Array.of(8, 9) };
    expect(show(paste(p.cells, p.size, two, [0, 2], { mirror: 'turn' }), 4)).toEqual(['1298', '34..', '89..']);
    expect(show(paste(p.cells, p.size, two, [0, 0], { mirror: 'both', cut: { x: 0, y: 1, w: 1, h: 1 }, blank: 0 }), 4)).toEqual(['8998', '.4..', '8998']);
  });
  it('turn and flip', () => {
    const q = { w: 3, h: 1, cells: Uint32Array.of(1, 2, 3) };
    expect([...turned(q, 'across').cells]).toEqual([3, 2, 1]);
    const r = turned({ w: 2, h: 2, cells: Uint32Array.of(1, 2, 3, 4) }, 'right');
    expect([...r.cells]).toEqual([3, 1, 4, 2]);
    expect(turned(q, 'right')).toMatchObject({ w: 1, h: 3 });
  });
  it('get other edges', () => {
    expect(show(resized(p.cells, p.size, { w: 3, h: 2 }, [1, 0]), 3)).toEqual(['2..', '4..']);
    expect(show(resized(p.cells, p.size, { w: 5, h: 4 }, [-1, -1], 7), 5)).toEqual(['77777', '712..', '734..', '7....']);
  });
});

describe('colours', () => {
  it('are written and read', () => {
    expect(hexOf(colorOf(255, 128, 0))).toBe('#ff8000');
    expect(hexOf(colorOf(1, 2, 3, 4))).toBe('#01020304');
    expect([readColor('#fff'), readColor('ff8000'), readColor('#01020304'), readColor('red')]).toEqual([0xffffffff, colorOf(255, 128, 0), colorOf(1, 2, 3, 4), undefined]);
  });
  it('find the one most like them, so a grey picture becomes heights', () => {
    const grey = nearest([0, 85, 170, 255].map(g => colorOf(g, g, g)));
    expect([0, 40, 50, 130, 250].map(g => grey(colorOf(g, g, g)))).toEqual([0, 0, 1, 2, 3]);
  });
  it('are listed, the most used first', () => expect(colorsIn(Uint32Array.of(0, 0, 0, 0xff0000f1, 0xff000002, 0x80aaaaaa, 0xff000002, 0xff000004))).toEqual([0xff000002, 0xff0000f1]));
});
