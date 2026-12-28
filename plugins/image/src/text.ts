/**
 * A picture as text, which is how a Document holds it: a line that says its size, a line for each piece of the file that
 * is kept as it was, and a line for each row. So a stroke changes only the rows it went over, and an Undo step holds no
 * more than those. The same picture always gives the same text (docs/format.md §3).
 */
import type { Cells, Size } from './cells';

/** What else is in the file, such as the size it is printed at: kept, and never read. */
export interface Chunk { type: string; data: string }
export interface Pixels extends Size { cells: Cells; chunks?: Chunk[] }

/** More is too much to write into the session and to compare at every stroke. */
export const MOST = 1024 * 1024;
export const LONGEST = 16384;
export function checkSize({ w, h }: Size) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) throw new Error('A picture has to be at least 1 pixel wide and high');
  if (w * h > MOST || Math.max(w, h) > LONGEST) throw new Error(`It is ${w} × ${h} pixels, and that is too many to edit here: ${MOST.toLocaleString('en')} is the most, such as 1024 × 1024`);
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** A row, by whichever is shorter: `*` runs of the same, each a length and what it holds, or `=` every cell. */
export function packRow(row: Cells): string {
  const runs: number[] = [];
  for (let i = 0; i < row.length && runs.length < row.length * 4; ) {
    const v = row[i]!;
    let n = 1;
    while (n < 256 && row[i + n] === v) n++;
    runs.push(n - 1, v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24);
    i += n;
  }
  if (runs.length < row.length * 4) return `*${toBase64(Uint8Array.from(runs))}`;
  const all = new Uint8Array(row.length * 4), view = new DataView(all.buffer);
  row.forEach((v, i) => view.setUint32(i * 4, v, true));
  return `=${toBase64(all)}`;
}
export function unpackRow(s: string, w: number): Cells {
  const b = fromBase64(s.slice(1)), view = new DataView(b.buffer), out = new Uint32Array(w), wrong = () => new Error('This picture is damaged');
  if (s[0] === '=') {
    if (b.length !== w * 4) throw wrong();
    for (let i = 0; i < w; i++) out[i] = view.getUint32(i * 4, true);
    return out;
  }
  let at = 0;
  if (s[0] !== '*' || b.length % 5) throw wrong();
  for (let i = 0; i < b.length; i += 5) {
    const n = b[i]! + 1;
    if (at + n > w) throw wrong();
    out.fill(view.getUint32(i + 1, true), at, (at += n));
  }
  if (at !== w) throw wrong();
  return out;
}

export function textOf(p: Pixels): string {
  checkSize(p);
  const rows = Array.from({ length: p.h }, (_, y) => packRow(p.cells.subarray(y * p.w, (y + 1) * p.w)));
  return [`image ${p.w} ${p.h}`, ...(p.chunks ?? []).map(c => `keep ${c.type} ${c.data}`), ...rows, ''].join('\n');
}

export function read(text: string): Pixels {
  const lines = text.split('\n'), m = /^image (\d+) (\d+)$/.exec(lines[0] ?? '');
  if (!m) throw new Error('This is not a picture');
  const w = Number(m[1]), h = Number(m[2]), cells = (checkSize({ w, h }), new Uint32Array(w * h)), chunks: Chunk[] = [];
  let at = 1;
  for (let k; (k = /^keep (\w{4}) (\S*)$/.exec(lines[at] ?? '')); at++) chunks.push({ type: k[1]!, data: k[2]! });
  if (lines.length !== at + h + 1) throw new Error('This picture is damaged');
  for (let y = 0; y < h; y++) cells.set(unpackRow(lines[at + y]!, w), y * w);
  return { w, h, cells, chunks };
}

/** The text with these cells in it instead. Rows that stay the same are not written again. */
export function repaint(text: string, now: Cells): string {
  const was = read(text), lines = text.split('\n'), first = 1 + was.chunks!.length;
  if (now.length !== was.cells.length) throw new Error('That is not the size of this picture');
  for (let y = 0; y < was.h; y++) {
    const from = y * was.w, row = now.subarray(from, from + was.w);
    if (row.some((v, x) => v !== was.cells[from + x])) lines[first + y] = packRow(row);
  }
  return lines.join('\n');
}
