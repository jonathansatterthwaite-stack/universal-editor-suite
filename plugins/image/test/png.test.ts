import { describe, expect, it } from 'vitest';
import { colorOf, draw } from '../src/cells';
import { decode, encode } from '../src/png';
import { MOST, packRow, read, repaint, textOf, unpackRow, type Pixels } from '../src/text';

const some = (n: number, f: (i: number) => number) => Uint32Array.from({ length: n }, (_, i) => f(i));
/** Numbers that look like chance, the same every time. */
const noise = (i: number) => Math.imul(i + 1, 2654435761) >>> 0;
const plain = (p: Pixels) => ({ w: p.w, h: p.h, cells: [...p.cells], chunks: p.chunks ?? [] });

/** A PNG made by hand, as other programs write them (but for the check sums, which are not looked at). */
async function made(w: number, h: number, depth: number, type: number, raw: number[], more: [string, number[]][] = [], laced = 0) {
  const big = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const part = (t: string, b: Iterable<number>) => (body => [...big(body.length), ...[...t].map(c => c.charCodeAt(0)), ...body, 0, 0, 0, 0])([...b]);
  const packed = new Uint8Array(await new Response(new Blob([Uint8Array.from(raw)]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  return Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...part('IHDR', [...big(w), ...big(h), depth, type, 0, 0, laced]), ...more.flatMap(([t, b]) => part(t, b)), ...part('IDAT', packed), ...part('IEND', [])]);
}

describe('a picture as text', () => {
  it('packs a row the shorter way', () => {
    const flat = some(300, () => 0xff0000ff), wild = some(300, noise);
    expect(packRow(flat)).toMatch(/^\*/);
    expect(packRow(flat).length).toBeLessThan(20);
    expect(packRow(wild)).toMatch(/^=/);
    for (const r of [flat, wild, some(1, () => 5)]) expect([...unpackRow(packRow(r), r.length)]).toEqual([...r]);
  });
  it('comes back the same, and a stroke changes only its rows', () => {
    const p = { w: 40, h: 30, cells: some(1200, noise), chunks: [{ type: 'pHYs', data: 'AAAA' }] }, text = textOf(p);
    expect(plain(read(text))).toEqual(plain(p));
    const cells = draw(p.cells, p, { tool: 'line', points: [[3, 4], [9, 5]], value: 1 }), now = repaint(text, cells), was = text.split('\n');
    expect(now).toBe(textOf({ ...p, cells }));
    expect(now.split('\n').flatMap((l, i) => (l === was[i] ? [] : [i - 2]))).toEqual([4, 5]);
  });
  it('refuses what is no picture, or too big', () => {
    for (const t of ['', 'hello', 'image 2 2\n*AA==\n', 'image 0 4\n']) expect(() => read(t), t).toThrow();
    expect(() => read(`image ${MOST} 2\n`)).toThrow(/too many/);
  });
});

describe('PNG', () => {
  it('comes back the same, whatever is see-through', async () => {
    for (const p of [{ w: 17, h: 9, cells: some(153, noise) }, { w: 5, h: 5, cells: some(25, i => noise(i) | 0xff000000) }, { w: 1, h: 1, cells: Uint32Array.of(0) }]) {
      const file = await encode(p);
      expect(plain(await decode(file))).toEqual(plain(p));
      expect([...(await encode(await decode(file)))]).toEqual([...file]);
    }
  });
  it('is written without an opacity if there is none, and keeps what else was in the file', async () => {
    const p = { w: 3, h: 2, cells: some(6, i => colorOf(i, 9, 200)), chunks: [{ type: 'pHYs', data: 'AAALEwAACxMB' }] }, file = await encode(p);
    expect([file[24], file[25]]).toEqual([8, 2]);
    // The last twelve bytes of every PNG are the same, its check sum too.
    expect([...file.slice(-12)]).toEqual([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
    expect(plain(await decode(file))).toEqual(plain(p));
  });
  it('reads what other programs write', async () => {
    const red = colorOf(255, 0, 0), clear = colorOf(0, 0, 255, 0), black = colorOf(0, 0, 0), white = colorOf(255, 255, 255);
    const cells = async (f: Promise<Uint8Array>) => [...(await decode(await f)).cells];
    // A palette of two colours at one bit each, the second see-through.
    expect(await cells(made(3, 2, 1, 3, [0, 0b01000000, 0, 0b10100000], [['PLTE', [255, 0, 0, 0, 0, 255]], ['tRNS', [255, 0]]]))).toEqual([red, clear, red, clear, red, clear]);
    expect(await cells(made(2, 1, 4, 0, [0, 0x0f]))).toEqual([black, white]);
    expect(await cells(made(2, 1, 8, 4, [0, 255, 128, 0, 0]))).toEqual([colorOf(255, 255, 255, 128), colorOf(0, 0, 0, 0)]);
    // One grey of a picture without an opacity stands for nothing at all.
    expect(await cells(made(2, 1, 8, 0, [0, 7, 9], [['tRNS', [0, 7]]]))).toEqual([colorOf(7, 7, 7, 0), colorOf(9, 9, 9)]);
    // The four ways a row is written as what differs from what is beside it.
    expect(await cells(made(2, 5, 8, 0, [0, 1, 2, 1, 1, 1, 2, 1, 1, 3, 1, 1, 4, 1, 1]))).toEqual([1, 2, 1, 2, 2, 3, 2, 3, 3, 4].map(g => colorOf(g, g, g)));
    // Interlaced: 3 × 3 pixels in the order 0; 2 (pass 4), 6 and 8 (5), 1, 7 (6) and 3 to 5 (7).
    expect(await cells(made(3, 3, 8, 0, [0, 0, 0, 2, 0, 6, 8, 0, 1, 0, 7, 0, 3, 4, 5], [], 1))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8].map(g => colorOf(g, g, g)));
  });
  it('says why it cannot read one', async () => {
    for (const [file, why] of [[Uint8Array.of(1, 2, 3), /not a PNG/], [made(1, 1, 16, 0, [0, 0, 0]), /16 bits/], [made(1, 1, 8, 0, [0, 0], [['acTL', [0]]]), /animation/], [made(9, 9, 8, 0, [0, 1]), /damaged/], [made(5000, 5000, 8, 0, []), /too many/], [made(1, 1, 8, 0, [0, 0]).then(f => f.slice(0, 50)), /missing|damaged/]] as const)
      await expect(decode(await file), String(why)).rejects.toThrow(why);
  });
});
