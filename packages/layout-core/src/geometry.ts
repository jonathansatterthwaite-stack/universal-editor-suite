/** Derived geometry: rects, sides, lines (Dividers), pixel conversion. Everything here reads a Layout; nothing writes one. */
import type { Area, AreaId, Divider, Layout, Rect, Side, VertId } from './types';

/** Positions closer than this are the same position. */
export const EPS = 1e-9;
export const same = (a: number, b: number) => Math.abs(a - b) <= EPS;

export function rectOf(l: Layout, a: Area): Rect {
  const bl = l.verts[a.v1]!, tr = l.verts[a.v3]!;
  return { x0: bl.x, y0: tr.y, x1: tr.x, y1: bl.y };
}

export const areaRect = (l: Layout, id: AreaId): Rect | undefined => {
  const a = l.areas[id];
  return a && rectOf(l, a);
};

export interface SideSeg {
  area: AreaId;
  side: Side;
  orient: 'vertical' | 'horizontal';
  pos: number;
  from: number;
  to: number;
  a: VertId;
  b: VertId;
}

export function sidesOf(l: Layout, a: Area): SideSeg[] {
  const r = rectOf(l, a);
  return [
    { area: a.id, side: 'left', orient: 'vertical', pos: r.x0, from: r.y0, to: r.y1, a: a.v2, b: a.v1 },
    { area: a.id, side: 'right', orient: 'vertical', pos: r.x1, from: r.y0, to: r.y1, a: a.v3, b: a.v4 },
    { area: a.id, side: 'top', orient: 'horizontal', pos: r.y0, from: r.x0, to: r.x1, a: a.v2, b: a.v3 },
    { area: a.id, side: 'bottom', orient: 'horizontal', pos: r.y1, from: r.x0, to: r.x1, a: a.v1, b: a.v4 },
  ];
}

/** A line component: connected collinear sides. Border lines (pos 0 or 1) are included and flagged. */
export interface Line {
  orient: 'vertical' | 'horizontal';
  pos: number;
  from: number;
  to: number;
  border: boolean;
  sides: SideSeg[];
  verts: Set<VertId>;
}

/** Every line in the layout, of one or both orientations. Sides that touch end to end are one line. */
export function lines(l: Layout, orient?: 'vertical' | 'horizontal'): Line[] {
  const all: SideSeg[] = [];
  for (const a of Object.values(l.areas)) for (const s of sidesOf(l, a)) if (!orient || s.orient === orient) all.push(s);
  all.sort((p, q) => (p.orient === q.orient ? 0 : p.orient < q.orient ? -1 : 1) || p.pos - q.pos || p.from - q.from);
  const out: Line[] = [];
  let cur: Line | null = null;
  for (const s of all) {
    if (cur && cur.orient === s.orient && same(cur.pos, s.pos) && s.from <= cur.to + EPS) {
      cur.to = Math.max(cur.to, s.to);
    } else {
      cur = { orient: s.orient, pos: s.pos, from: s.from, to: s.to, border: same(s.pos, 0) || same(s.pos, 1), sides: [], verts: new Set() };
      out.push(cur);
    }
    cur.sides.push(s);
    cur.verts.add(s.a).add(s.b);
  }
  return out;
}

/** The lines the user can drag: every line not on the window border. */
export function dividers(l: Layout): Divider[] {
  return lines(l)
    .filter(ln => !ln.border)
    .map(ln => ({
      orient: ln.orient,
      pos: ln.pos,
      from: ln.from,
      to: ln.to,
      edge: { a: ln.sides[0]!.a, b: ln.sides[0]!.b },
      verts: [...ln.verts],
    }));
}

/** The line holding the side named by `a`–`b`. */
export function lineOfEdge(l: Layout, a: VertId, b: VertId): Line | undefined {
  return lines(l).find(ln => ln.sides.some(s => (s.a === a && s.b === b) || (s.a === b && s.b === a)));
}

/** Which side of `a` the area `b` is on, if they share one full side (identical corners). */
export function sharedSide(l: Layout, aId: AreaId, bId: AreaId): Side | null {
  const a = l.areas[aId], b = l.areas[bId];
  if (!a || !b || a === b) return null;
  if (a.v3 === b.v2 && a.v4 === b.v1) return 'right';
  if (a.v1 === b.v4 && a.v2 === b.v3) return 'left';
  if (a.v2 === b.v1 && a.v3 === b.v4) return 'top';
  if (a.v1 === b.v2 && a.v4 === b.v3) return 'bottom';
  return null;
}

/** Every pair of Areas that can be joined, each pair once. */
export function joinablePairs(l: Layout): [AreaId, AreaId][] {
  const ids = Object.keys(l.areas);
  const out: [AreaId, AreaId][] = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (sharedSide(l, ids[i]!, ids[j]!)) out.push([ids[i]!, ids[j]!]);
  return out;
}

/** The Area under a normalized point. */
export function areaAt(l: Layout, x: number, y: number): AreaId | undefined {
  for (const a of Object.values(l.areas)) {
    const r = rectOf(l, a);
    if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return a.id;
  }
  return undefined;
}

/** The one rounding function: shared verts become identical pixel edges. */
export const toPx = (n: number, total: number) => Math.round(n * total);

export interface PxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function toPixels(l: Layout, size: { w: number; h: number }): Record<AreaId, PxRect> {
  const out: Record<AreaId, PxRect> = {};
  for (const a of Object.values(l.areas)) {
    const r = rectOf(l, a);
    const x = toPx(r.x0, size.w), y = toPx(r.y0, size.h);
    out[a.id] = { x, y, w: toPx(r.x1, size.w) - x, h: toPx(r.y1, size.h) - y };
  }
  return out;
}

/** Smallest unused id of the form prefix + n, above every id already taken. Deterministic, so operations stay pure. */
export function nextId(prefix: string, taken: Iterable<string>): string {
  let max = 0;
  for (const t of taken) {
    if (t.startsWith(prefix)) {
      const n = Number(t.slice(prefix.length));
      if (Number.isInteger(n) && n > max) max = n;
    }
  }
  return prefix + (max + 1);
}

/** Every id in use, including inside a maximized layout's saved copy. */
export function allIds(l: Layout, pick: (l: Layout) => Iterable<string>): string[] {
  const out = [...pick(l)];
  if (l.maximized) out.push(...allIds(l.maximized.saved, pick));
  return out;
}

export const editorKeys = (l: Layout) => Object.values(l.areas).map(a => a.editor.key);
