/**
 * Painting on a grid of cells: plain functions over numbers, with no screen in them. A cell is a number, and what it
 * means is not known here: a colour, or the place of a value in a palette (`PictureLayer`). Each function gives new
 * cells and leaves the ones it got, or gives the same ones back if nothing would change.
 */
export type Cells = Uint32Array;
export interface Size { w: number; h: number }
export interface Rect { x: number; y: number; w: number; h: number }
export type Point = [x: number, y: number];
/** Cells cut out of a picture, or to be put in one. */
export interface Piece extends Size { cells: Cells }

/** What is done on the other side too: left and right, top and bottom, all four corners, or the picture turned half round. */
export type Mirror = 'none' | 'across' | 'down' | 'both' | 'turn';

export interface Stroke {
  tool: 'brush' | 'line' | 'rectangle' | 'fill';
  /** Where the brush went, from where to where, corner to corner, or where to fill. */
  points: Point[];
  value: number;
  /** How wide the brush, the line or the edge is, in cells. 1 if left out. */
  size?: number;
  /** A square brush. Else it is as round as its size allows. */
  square?: boolean;
  /** A rectangle with everything in it, and not only its edge. */
  filled?: boolean;
  /** Fill every cell that is like the one at the point, also those that do not hang together with it. */
  everywhere?: boolean;
  mirror?: Mirror;
  /** Nothing outside this is painted. */
  within?: Rect;
}

export const inside = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
/** The rectangle with these two cells at its corners. */
export const between = ([ax, ay]: Point, [bx, by]: Point): Rect => ({ x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(ax - bx) + 1, h: Math.abs(ay - by) + 1 });
/** The part of it that is in a picture of this size; undefined if none is. */
export function clipped(r: Rect, { w, h }: Size): Rect | undefined {
  const x = Math.max(0, r.x), y = Math.max(0, r.y), x1 = Math.min(w, r.x + r.w), y1 = Math.min(h, r.y + r.h);
  return x1 > x && y1 > y ? { x, y, w: x1 - x, h: y1 - y } : undefined;
}

/** The cells of a straight line, both ends included. */
export function line([ax, ay]: Point, [bx, by]: Point): Point[] {
  const dx = Math.abs(bx - ax), dy = -Math.abs(by - ay), sx = Math.sign(bx - ax), sy = Math.sign(by - ay), out: Point[] = [];
  for (let x = ax, y = ay, e = dx + dy; ; ) {
    out.push([x, y]);
    if (x === bx && y === by) return out;
    const twice = 2 * e;
    if (twice >= dy) (e += dy), (x += sx);
    if (twice <= dx) (e += dx), (y += sy);
  }
}

/** The end of a line that is straight across, straight down or at 45 degrees, nearest to where it was drawn to. */
export function straight([ax, ay]: Point, [bx, by]: Point): Point {
  const dx = bx - ax, dy = by - ay, a = Math.abs(dx), b = Math.abs(dy), far = Math.max(a, b);
  return a > 2 * b ? [bx, ay] : b > 2 * a ? [ax, by] : [ax + Math.sign(dx) * far, ay + Math.sign(dy) * far];
}
/** The same corner to corner: a square. */
export function squared([ax, ay]: Point, [bx, by]: Point): Point {
  const far = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  return [ax + (bx < ax ? -far : far), ay + (by < ay ? -far : far)];
}

/** What a brush of this size covers, from its middle cell. An even one goes one further up and to the left. */
const stamps = new Map<string, Point[]>();
export function stamp(size: number, square = false): Point[] {
  const n = Math.max(1, Math.round(size)), key = `${n}${square}`, had = stamps.get(key);
  if (had) return had;
  const out: Point[] = [], from = -Math.floor(n / 2), mid = (n - 1) / 2;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (square || n < 3 || Math.hypot(x - mid, y - mid) <= n / 2) out.push([from + x, from + y]);
  stamps.set(key, out);
  return out;
}

const mirrored = (m: Mirror | undefined, x: number, y: number, { w, h }: Size): Point[] => {
  const X = w - 1 - x, Y = h - 1 - y;
  return m === 'across' ? [[x, y], [X, y]] : m === 'down' ? [[x, y], [x, Y]] : m === 'both' ? [[x, y], [X, y], [x, Y], [X, Y]] : m === 'turn' ? [[x, y], [X, Y]] : [[x, y]];
};

/** The cells that hang together with the one at (x, y) and hold the same, by the four sides. */
function flood(cells: Cells, { w, h }: Size, x: number, y: number, put: (i: number) => void, within: Rect) {
  const what = cells[y * w + x], seen = new Uint8Array(w * h), open = [y * w + x];
  seen[open[0]!] = 1;
  while (open.length) {
    const i = open.pop()!, cx = i % w, cy = (i - cx) / w;
    put(i);
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]] as Point[]) {
      const n = ny * w + nx;
      if (inside(within, nx, ny) && !seen[n] && cells[n] === what) (seen[n] = 1), open.push(n);
    }
  }
}

export function draw(cells: Cells, size: Size, s: Stroke): Cells {
  const { w, h } = size, all = { x: 0, y: 0, w, h }, within = s.within ? clipped(s.within, size) : all;
  if (!within) return cells;
  let out = cells;
  const put = (i: number) => {
    if (out[i] === s.value) return;
    if (out === cells) out = cells.slice();
    out[i] = s.value;
  };
  if (s.tool === 'fill') {
    for (const [px, py] of s.points)
      for (const [x, y] of mirrored(s.mirror, px, py, size)) {
        if (!inside(within, x, y)) continue;
        if (!s.everywhere) flood(cells, size, x, y, put, within);
        else for (let i = 0, what = cells[y * w + x]; i < cells.length; i++) if (cells[i] === what && inside(within, i % w, Math.floor(i / w))) put(i);
      }
    return out;
  }
  const at = (px: number, py: number) => {
    for (const [x, y] of mirrored(s.mirror, px, py, size)) if (inside(within, x, y)) put(y * w + x);
  };
  if (s.tool === 'rectangle') {
    const r = between(s.points[0]!, s.points.at(-1)!), edge = Math.max(1, s.size ?? 1), c = clipped(r, size);
    if (c) for (let y = c.y; y < c.y + c.h; y++) for (let x = c.x; x < c.x + c.w; x++) if (s.filled || Math.min(x - r.x, y - r.y, r.x + r.w - 1 - x, r.y + r.h - 1 - y) < edge) at(x, y);
    return out;
  }
  const tip = stamp(s.size ?? 1, s.square), ways = s.tool === 'line' ? [s.points[0]!, s.points.at(-1)!] : s.points;
  const dab = ([x, y]: Point) => tip.forEach(([dx, dy]) => at(x + dx, y + dy));
  if (ways.length === 1) dab(ways[0]!);
  for (let i = 1; i < ways.length; i++) for (const p of line(ways[i - 1]!, ways[i]!).slice(i > 1 ? 1 : 0)) dab(p);
  return out;
}

/** A part of a picture on its own. */
export function copy(cells: Cells, size: Size, part: Rect): Piece | undefined {
  const r = clipped(part, size);
  if (!r) return undefined;
  const out = new Uint32Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) out.set(cells.subarray((r.y + y) * size.w + r.x, (r.y + y) * size.w + r.x + r.w), y * r.w);
  return { w: r.w, h: r.h, cells: out };
}

type Side = ('across' | 'down')[];
/** What turns a piece round for each of the sides that a mirror paints. The one itself comes last, so it is on top. */
const SIDES: Record<Mirror, Side[]> = { none: [[]], across: [['across'], []], down: [['down'], []], both: [['across', 'down'], ['down'], ['across'], []], turn: [['across', 'down'], []] };
/**
 * Put a piece in, with its corner at `at`; what is over the edge is lost. `cut`: where it was taken out, which becomes
 * `blank` first. A cell for which `skip` is true leaves what is under it. `mirror`: the same on the other side, turned round.
 */
export function paste(cells: Cells, size: Size, piece: Piece, at: Point, o: { cut?: Rect; blank?: number; skip?: (value: number) => boolean; mirror?: Mirror } = {}): Cells {
  const out = cells.slice(), sides = SIDES[o.mirror ?? 'none'];
  const across = (r: Rect, side: Side): Rect => ({ ...r, x: side.includes('across') ? size.w - r.x - r.w : r.x, y: side.includes('down') ? size.h - r.y - r.h : r.y });
  if (o.cut)
    for (const side of sides) {
      const hole = clipped(across(o.cut, side), size);
      if (hole) for (let y = hole.y; y < hole.y + hole.h; y++) out.fill(o.blank ?? 0, y * size.w + hole.x, y * size.w + hole.x + hole.w);
    }
  for (const side of sides) {
    const p = side.reduce(turned, piece), to = across({ x: at[0], y: at[1], w: piece.w, h: piece.h }, side), r = clipped(to, size);
    if (r)
      for (let y = r.y; y < r.y + r.h; y++)
        for (let x = r.x; x < r.x + r.w; x++) {
          const v = p.cells[(y - to.y) * p.w + x - to.x]!;
          if (!o.skip?.(v)) out[y * size.w + x] = v;
        }
  }
  return same(out, cells) ? cells : out;
}
export const same = (a: Cells, b: Cells) => a.length === b.length && a.every((v, i) => v === b[i]);

/** A piece the other way round: left for right, top for bottom, or a quarter turn to the right. */
export function turned(p: Piece, how: 'across' | 'down' | 'right'): Piece {
  const [w, h] = how === 'right' ? [p.h, p.w] : [p.w, p.h], cells = new Uint32Array(w * h);
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const [nx, ny] = how === 'across' ? [p.w - 1 - x, y] : how === 'down' ? [x, p.h - 1 - y] : [p.h - 1 - y, x];
      cells[ny * w + nx] = p.cells[y * p.w + x]!;
    }
  return { w, h, cells };
}

/** The same picture with other edges: `from` is what becomes its first cell. New cells are `blank`. */
export function resized(cells: Cells, size: Size, to: Size, from: Point = [0, 0], blank = 0): Cells {
  return paste(new Uint32Array(to.w * to.h).fill(blank), to, { ...size, cells }, [-from[0], -from[1]]);
}

// ---- Colours ----

/** A colour as one number, as the pixels of a canvas hold it: red in the lowest byte, then green, blue and opacity. */
export const colorOf = (r: number, g: number, b: number, a = 255) => (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;
export const partsOf = (c: number): [r: number, g: number, b: number, a: number] => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24];
const hex = (n: number) => n.toString(16).padStart(2, '0');
/** `#rrggbb`, with the opacity behind it if it is not all there. */
export const hexOf = (c: number) => (([r, g, b, a]) => `#${hex(r)}${hex(g)}${hex(b)}${a === 255 ? '' : hex(a)}`)(partsOf(c));
/** From `#rgb`, `#rrggbb` or `#rrggbbaa`; undefined if it is none of them. */
export function readColor(s: string): number | undefined {
  const t = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s.trim())?.[1];
  if (!t) return undefined;
  const full = t.length === 3 ? [...t].map(x => x + x).join('') : t, at = (i: number) => parseInt(full.slice(i, i + 2), 16);
  return colorOf(at(0), at(2), at(4), full.length === 8 ? at(6) : 255);
}

/** Which of these colours is most like it. For a picture that is put in a layer of named values, such as a map of heights. */
export function nearest(palette: readonly number[]): (color: number) => number {
  const parts = palette.map(partsOf), known = new Map<number, number>();
  return color => {
    let best = known.get(color);
    if (best === undefined) {
      const [r, g, b] = partsOf(color);
      let least = Infinity;
      best = 0;
      parts.forEach(([pr, pg, pb], i) => {
        // The eye sees a step of green best and one of blue least.
        const far = 3 * (r - pr) ** 2 + 6 * (g - pg) ** 2 + (b - pb) ** 2;
        if (far < least) (least = far), (best = i);
      });
      known.set(color, best);
    }
    return best;
  };
}
/** The colours there are, the most used first, to pick from: not what is see-through, nor one that looks like another. */
export function colorsIn(cells: Cells, most = 24, apart = 40): number[] {
  const n = new Map<number, number>(), out: number[] = [];
  let last = 0, run = 0;
  // Many cells in a row are the same, and counting each in the map is slow.
  const add = () => run && last >>> 24 === 255 && n.set(last, (n.get(last) ?? 0) + run);
  for (const c of cells) c === last ? run++ : (add(), (last = c), (run = 1));
  add();
  const far = (a: number, b: number) => (p => partsOf(b).reduce((s, v, i) => s + Math.abs(v - p[i]!), 0))(partsOf(a));
  for (const [c] of [...n].sort((a, b) => b[1] - a[1]).slice(0, 2000)) {
    if (out.every(o => far(o, c) >= apart)) out.push(c);
    if (out.length === most) break;
  }
  return out;
}
