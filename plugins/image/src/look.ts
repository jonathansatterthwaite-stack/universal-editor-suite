/** How a Picture's layers look together, and pieces on their way from one layer to another. Plain functions. */
import type { PictureLayer, PictureValue } from '@chimerikal/plugin-api';
import { colorOf, nearest, partsOf, readColor, type Cells, type Piece } from './cells';
import { packRow, unpackRow } from './text';

const clear = (v: PictureValue) => !!v.empty;
export const colorOfValue = (v: PictureValue) => readColor(v.color) ?? colorOf(128, 128, 128);

/** What every cell looks like. `alone`: only this layer, with nothing of it see-through that is not so by itself. */
export function looks(layers: readonly PictureLayer[], alone?: string): Cells {
  const shown = alone === undefined ? layers : layers.filter(l => l.id === alone), n = layers[0]?.cells.length ?? 0;
  if (shown.length === 1 && !shown[0]!.values) return shown[0]!.cells;
  const out = new Uint32Array(n);
  for (const l of shown) {
    const by = alone === undefined ? (l.opacity ?? 1) : 1;
    // Alone, also what is nothing has its colour: else there would be no telling it from the edge of the picture.
    const table = l.values?.map(v => (clear(v) && alone === undefined ? 0 : colorOfValue(v)));
    for (let i = 0; i < n; i++) {
      const c = table ? (table[l.cells[i]!] ?? 0) : l.cells[i]!, a = ((c >>> 24) / 255) * by;
      if (a >= 1) out[i] = c;
      else if (a > 0) out[i] = over(c, a, out[i]!);
    }
  }
  return out;
}
function over(c: number, a: number, under: number): number {
  const [r, g, b] = partsOf(c), [ur, ug, ub, ua] = partsOf(under), low = (ua / 255) * (1 - a), all = a + low, mix = (x: number, y: number) => Math.round((x * a + y * low) / all);
  return colorOf(mix(r, ur), mix(g, ug), mix(b, ub), Math.round(all * 255));
}

// ---- Pieces ----

/** A Piece with what its cells mean: colours, or places in a list of values. */
export interface Cut extends Piece { values?: { id: string; color: string; empty?: boolean }[] }

export const cutOf = (piece: Piece, layer: Pick<PictureLayer, 'values'>): Cut => ({ ...piece, ...(layer.values ? { values: layer.values.map(({ id, color, empty }) => ({ id, color, ...(empty ? { empty } : {}) })) } : {}) });

/** In a piece for a layer of values: this cell leaves what is under it. */
export const LEAVE = 0xffffffff;
/** The same for every layer: in one of colours, what cannot be seen does so. */
export const leaves = (layer: Pick<PictureLayer, 'values'>) => (layer.values ? (v: number) => v === LEAVE : (c: number) => c >>> 24 === 0);

/**
 * The piece in the values of another layer: by the ids, if they are the same ones, and else by the colours. So a grey
 * picture becomes a map of heights, and a map a picture.
 */
export function fitted(cut: Cut, layer: Pick<PictureLayer, 'values'>): Piece {
  const { w, h, values } = cut, to = layer.values;
  if (!to) return { w, h, cells: values ? cut.cells.map(v => (values[v] && !values[v]!.empty ? (readColor(values[v]!.color) ?? 0) : 0)) : cut.cells };
  const near = nearest(to.map(colorOfValue));
  if (values) {
    const known = values.every(v => to.some(t => t.id === v.id)), place = values.map(v => (known ? to.findIndex(t => t.id === v.id) : near(readColor(v.color) ?? 0)));
    return { w, h, cells: cut.cells.map(v => place[v] ?? 0) };
  }
  return { w, h, cells: cut.cells.map(c => (c >>> 24 < 128 ? LEAVE : near(c))) };
}

// ---- The clipboard: text, so it can go to another window of the app, and through other apps ----

const SIGN = 'chimerikal cells';
export function textOfCut(c: Cut): string {
  return [`${SIGN} ${c.w} ${c.h}`, JSON.stringify(c.values ?? null), ...rowsOf(c)].join('\n');
}
export function readCut(text: string): Cut | undefined {
  const [head = '', values = '', ...rows] = text.replace(/\r/g, '').trimEnd().split('\n'), m = new RegExp(`^${SIGN} (\\d+) (\\d+)$`).exec(head);
  if (!m) return undefined;
  try {
    const list = JSON.parse(values) as Cut['values'] | null, piece = pieceOf({ width: Number(m[1]), height: Number(m[2]), rows });
    if (list && !(Array.isArray(list) && list.every(v => typeof v?.id === 'string' && typeof v.color === 'string'))) return undefined;
    return { ...piece, ...(list ? { values: list } : {}) };
  } catch {
    return undefined;
  }
}
const rowsOf = (p: Piece) => Array.from({ length: p.h }, (_, y) => packRow(p.cells.subarray(y * p.w, (y + 1) * p.w)));

/** A Piece as plain data, for a Command's arguments. */
export interface Packed { width: number; height: number; rows: string[] }
export const packed = (p: Piece): Packed => ({ width: p.w, height: p.h, rows: rowsOf(p) });
export function pieceOf({ width: w, height: h, rows }: Packed): Piece {
  if (!(w > 0 && h > 0) || rows.length !== h) throw new Error('These cells are damaged');
  const cells = new Uint32Array(w * h);
  rows.forEach((r, y) => cells.set(unpackRow(r, w), y * w));
  return { w, h, cells };
}
