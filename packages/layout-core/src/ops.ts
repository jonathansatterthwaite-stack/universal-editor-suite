/**
 * Layout operations (docs/PLAN.md §4.2). Every operation is pure: it returns a new Layout, or a
 * LayoutError and leaves the input untouched.
 */
import { EPS, allIds, editorKeys, lineOfEdge, lines, nextId, rectOf, same, sharedSide } from './geometry';
import type { Area, AreaId, EdgeRef, Layout, MinSize, SplitDir, VertId } from './types';
import { LayoutError } from './types';

export const LAYOUT_VERSION = 1;

const clone = <T>(v: T): T => structuredClone(v);
const minOf = (min: MinSize | undefined, a: Area) => (typeof min === 'function' ? min(a) : min ?? { w: 0, h: 0 });
const err = (code: LayoutError['code'], msg: string) => new LayoutError(code, msg);

export function createLayout(editor: { type: string; state?: unknown }): Layout {
  const v = (id: string, x: number, y: number) => ({ id, x, y });
  return {
    version: LAYOUT_VERSION,
    verts: { v1: v('v1', 0, 1), v2: v('v2', 0, 0), v3: v('v3', 1, 0), v4: v('v4', 1, 1) },
    areas: {
      a1: {
        id: 'a1', v1: 'v1', v2: 'v2', v3: 'v3', v4: 'v4',
        editor: { type: editor.type, state: editor.state ?? null, key: 'e1' },
        editorHistory: {},
        regions: {},
      },
    },
  };
}

/** A vert at (x, y): the existing one if any, else a new one added to `l`. */
function vertAt(l: Layout, x: number, y: number): VertId {
  for (const v of Object.values(l.verts)) if (same(v.x, x) && same(v.y, y)) return v.id;
  const id = nextId('v', allIds(l, k => Object.keys(k.verts)));
  l.verts[id] = { id, x, y };
  return id;
}

/** Snap a split position to an existing vert on either of the edges it crosses, so lines stay connected. */
function snapSplit(l: Layout, dir: SplitDir, pos: number, a: number, b: number): number {
  for (const v of Object.values(l.verts)) {
    if (dir === 'vertical' && Math.abs(v.x - pos) <= 1e-7 && (same(v.y, a) || same(v.y, b))) return v.x;
    if (dir === 'horizontal' && Math.abs(v.y - pos) <= 1e-7 && (same(v.x, a) || same(v.x, b))) return v.y;
  }
  return pos;
}

export interface SplitOptions {
  /** Which part becomes the new Area: 'start' (left or top) or 'end' (right or bottom, the default). */
  side?: 'start' | 'end';
  min?: MinSize;
}

/** Split an Area in two at `factor` (0..1 across it). The new Area starts with a copy of the editor. */
export function splitArea(l0: Layout, id: AreaId, dir: SplitDir, factor: number, opts: SplitOptions = {}): Layout | LayoutError {
  if (l0.maximized) return err('maximized', 'Restore the maximized Area first.');
  const src = l0.areas[id];
  if (!src) return err('no-area', `No Area ${id}.`);
  const l = clone(l0);
  const a = l.areas[id]!;
  const r = rectOf(l, a);
  const m = minOf(opts.min, a);
  const vertical = dir === 'vertical';
  const lo = vertical ? r.x0 : r.y0, hi = vertical ? r.x1 : r.y1;
  const pos = snapSplit(l, dir, lo + factor * (hi - lo), vertical ? r.y0 : r.x0, vertical ? r.y1 : r.x1);
  const need = vertical ? m.w : m.h;
  if (!(pos - lo >= need - EPS && hi - pos >= need - EPS) || pos - lo <= EPS || hi - pos <= EPS)
    return err('too-small', 'The Area is too small to split there.');

  const newId = nextId('a', allIds(l, k => Object.keys(k.areas)));
  const key = nextId('e', allIds(l, editorKeys));
  const b: Area = { ...clone(a), id: newId, editor: { ...clone(a.editor), key } };
  if (vertical) {
    const top = vertAt(l, pos, r.y0), bot = vertAt(l, pos, r.y1);
    const left = { v1: a.v1, v2: a.v2, v3: top, v4: bot };
    const right = { v1: bot, v2: top, v3: a.v3, v4: a.v4 };
    Object.assign(a, opts.side === 'start' ? right : left);
    Object.assign(b, opts.side === 'start' ? left : right);
  } else {
    const lv = vertAt(l, r.x0, pos), rv = vertAt(l, r.x1, pos);
    const top = { v1: lv, v2: a.v2, v3: a.v3, v4: rv };
    const bottom = { v1: a.v1, v2: lv, v3: rv, v4: a.v4 };
    Object.assign(a, opts.side === 'start' ? bottom : top);
    Object.assign(b, opts.side === 'start' ? top : bottom);
  }
  l.areas[newId] = b;
  return l;
}

function pruneVerts(l: Layout) {
  const used = new Set<VertId>();
  for (const a of Object.values(l.areas)) used.add(a.v1).add(a.v2).add(a.v3).add(a.v4);
  for (const id of Object.keys(l.verts)) if (!used.has(id)) delete l.verts[id];
}

/** Merge verts that ended up at the same position (Blender's "remove doubles"), so the lines through them connect. */
function mergeDoubles(l: Layout) {
  const vs = Object.values(l.verts);
  const map = new Map<VertId, VertId>();
  for (let i = 0; i < vs.length; i++) {
    if (map.has(vs[i]!.id)) continue;
    for (let j = i + 1; j < vs.length; j++) {
      if (!map.has(vs[j]!.id) && same(vs[i]!.x, vs[j]!.x) && same(vs[i]!.y, vs[j]!.y)) map.set(vs[j]!.id, vs[i]!.id);
    }
  }
  if (!map.size) return;
  for (const a of Object.values(l.areas)) for (const k of ['v1', 'v2', 'v3', 'v4'] as const) a[k] = map.get(a[k]) ?? a[k];
  for (const id of map.keys()) delete l.verts[id];
}

/** `keep` grows over `remove`. Only allowed when they share one full side. */
export function joinAreas(l0: Layout, keep: AreaId, remove: AreaId): Layout | LayoutError {
  if (l0.maximized) return err('maximized', 'Restore the maximized Area first.');
  if (keep === remove) return err('same-area', 'Pick two different Areas.');
  if (!l0.areas[keep] || !l0.areas[remove]) return err('no-area', 'No such Area.');
  const side = sharedSide(l0, keep, remove);
  if (!side) return err('not-adjacent', 'Areas can only be joined when they share a full edge.');
  const l = clone(l0);
  const k = l.areas[keep]!, r = l.areas[remove]!;
  if (side === 'right') Object.assign(k, { v3: r.v3, v4: r.v4 });
  else if (side === 'left') Object.assign(k, { v1: r.v1, v2: r.v2 });
  else if (side === 'top') Object.assign(k, { v2: r.v2, v3: r.v3 });
  else Object.assign(k, { v1: r.v1, v4: r.v4 });
  delete l.areas[remove];
  pruneVerts(l);
  return l;
}

/**
 * Move the line holding `edge` by `delta` (normalized, along x for vertical lines, along y for horizontal ones).
 * Every connected, collinear side moves with it. The move is clamped so no Area goes below `min`.
 */
export function moveEdge(l0: Layout, edge: EdgeRef, delta: number, opts: { min?: MinSize } = {}): Layout | LayoutError {
  if (l0.maximized) return err('maximized', 'Restore the maximized Area first.');
  const ln = lineOfEdge(l0, edge.a, edge.b);
  if (!ln) return err('no-edge', 'No such edge.');
  if (ln.border) return err('border', 'The window border cannot be moved.');
  const d = clampMove(l0, ln.verts, ln.orient, delta, opts.min);
  if (d === 0) return l0;
  const l = clone(l0);
  for (const id of ln.verts) {
    const v = l.verts[id]!;
    if (ln.orient === 'vertical') v.x = ln.pos + d;
    else v.y = ln.pos + d;
  }
  mergeDoubles(l);
  return l;
}

/** The largest part of `delta` the line can move without any Area going below its minimum size. */
export function clampMove(l: Layout, verts: Set<VertId>, orient: 'vertical' | 'horizontal', delta: number, min?: MinSize): number {
  let lo = -Infinity, hi = Infinity;
  for (const a of Object.values(l.areas)) {
    const r = rectOf(l, a), m = minOf(min, a);
    // A tiny floor keeps every Area at a positive size even with no minimum.
    const need = Math.max(orient === 'vertical' ? m.w : m.h, 1e-6);
    const size = orient === 'vertical' ? r.x1 - r.x0 : r.y1 - r.y0;
    const startMoves = verts.has(orient === 'vertical' ? a.v1 : a.v2); // left or top side
    const endMoves = verts.has(orient === 'vertical' ? a.v4 : a.v1); // right or bottom side
    if (endMoves && !startMoves) lo = Math.max(lo, need - size);
    if (startMoves && !endMoves) hi = Math.min(hi, size - need);
  }
  lo = Math.min(lo, 0);
  hi = Math.max(hi, 0);
  return Math.min(hi, Math.max(lo, delta));
}

/** Swap two Areas' editors (with their history and regions). The geometry stays put. */
export function swapAreas(l0: Layout, a: AreaId, b: AreaId): Layout | LayoutError {
  if (l0.maximized) return err('maximized', 'Restore the maximized Area first.');
  if (a === b) return err('same-area', 'Pick two different Areas.');
  if (!l0.areas[a] || !l0.areas[b]) return err('no-area', 'No such Area.');
  const l = clone(l0);
  const A = l.areas[a]!, B = l.areas[b]!;
  [A.editor, B.editor] = [B.editor, A.editor];
  [A.editorHistory, B.editorHistory] = [B.editorHistory, A.editorHistory];
  [A.regions, B.regions] = [B.regions, A.regions];
  return l;
}

/** A temporary one-Area layout. The original is kept in `maximized.saved` and comes back on restore. */
export function maximizeArea(l0: Layout, id: AreaId): Layout | LayoutError {
  if (l0.maximized) return err('maximized', 'An Area is already maximized.');
  const a = l0.areas[id];
  if (!a) return err('no-area', `No Area ${id}.`);
  const base = createLayout({ type: a.editor.type });
  const only = base.areas.a1!;
  return {
    version: LAYOUT_VERSION,
    verts: base.verts,
    areas: { [id]: { ...clone(a), id, v1: only.v1, v2: only.v2, v3: only.v3, v4: only.v4 } },
    maximized: { area: id, saved: clone(l0) },
  };
}

/** Back from a maximized layout. The maximized Area's editor and its state go back to its place. */
export function restoreLayout(l0: Layout): Layout | LayoutError {
  if (!l0.maximized) return err('not-maximized', 'No Area is maximized.');
  const { area, saved } = l0.maximized;
  const l = clone(saved);
  const cur = l0.areas[area], dst = l.areas[area];
  if (cur && dst) {
    dst.editor = clone(cur.editor);
    dst.editorHistory = clone(cur.editorHistory);
    dst.regions = clone(cur.regions);
  }
  return l;
}

export const toggleMaximize = (l: Layout, id: AreaId) => (l.maximized ? restoreLayout(l) : maximizeArea(l, id));

/** Show another editor type in an Area. The current editor's state is remembered for when the user switches back. */
export function switchEditor(l0: Layout, id: AreaId, type: string): Layout | LayoutError {
  const a0 = l0.areas[id];
  if (!a0) return err('no-area', `No Area ${id}.`);
  if (a0.editor.type === type) return l0;
  const l = clone(l0);
  const a = l.areas[id]!;
  a.editorHistory[a.editor.type] = a.editor.state;
  const state = type in a.editorHistory ? a.editorHistory[type] : null;
  delete a.editorHistory[type];
  a.editor = { type, state, key: nextId('e', allIds(l, editorKeys)) };
  return l;
}

/** Store an editor's current state (does not change which instance shows it). */
export function setEditorState(l0: Layout, id: AreaId, state: unknown): Layout | LayoutError {
  if (!l0.areas[id]) return err('no-area', `No Area ${id}.`);
  const l = clone(l0);
  l.areas[id]!.editor.state = clone(state);
  return l;
}

/**
 * Fit a layout to a window size: every Area gets at least its minimum size in pixels where it can. Lines are pushed
 * forwards, then backwards, so the fewest move. When the window is too small for the minimums along some chain of
 * Areas, every minimum on that axis is scaled down by the same factor so the chain just fits.
 */
export function resolveWindowResize(
  l0: Layout,
  size: { w: number; h: number },
  minPx: { w: number; h: number } | ((a: Area) => { w: number; h: number }),
): Layout {
  const l = clone(l0);
  const px = typeof minPx === 'function' ? minPx : () => minPx;
  fitAxis(l, 'vertical', a => px(a).w / Math.max(size.w, 1));
  fitAxis(l, 'horizontal', a => px(a).h / Math.max(size.h, 1));
  mergeDoubles(l);
  if (l.maximized) l.maximized.saved = resolveWindowResize(l.maximized.saved, size, minPx);
  return l;
}

function fitAxis(l: Layout, orient: 'vertical' | 'horizontal', need: (a: Area) => number) {
  const ls = lines(l, orient).sort((p, q) => p.pos - q.pos);
  const lineOf = new Map<VertId, number>();
  ls.forEach((ln, i) => ln.verts.forEach(v => lineOf.set(v, i)));
  // Each Area is a constraint between the line at its start side and the line at its end side: end - start >= m.
  // Lines sorted by position are already in an order where every constraint points forwards.
  const succ: { to: number; m: number }[][] = ls.map(() => []), pred: { from: number; m: number }[][] = ls.map(() => []);
  for (const a of Object.values(l.areas)) {
    const s = lineOf.get(orient === 'vertical' ? a.v1 : a.v2)!, e = lineOf.get(orient === 'vertical' ? a.v4 : a.v1)!;
    const m = need(a);
    succ[s]!.push({ to: e, m });
    pred[e]!.push({ from: s, m });
  }
  // The heaviest chain of minimums across the window; if it exceeds the window, scale every minimum to fit.
  const dist = ls.map(() => 0);
  for (let i = 0; i < ls.length; i++) for (const { to, m } of succ[i]!) dist[to] = Math.max(dist[to]!, dist[i]! + m);
  const heaviest = Math.max(0, ...dist);
  const scale = heaviest > 1 ? 1 / heaviest : 1;
  const pos = ls.map(ln => ln.pos);
  const fixed = (i: number) => ls[i]!.border;
  for (let i = 0; i < ls.length; i++) if (!fixed(i)) for (const { from, m } of pred[i]!) pos[i] = Math.max(pos[i]!, pos[from]! + m * scale);
  for (let i = ls.length - 1; i >= 0; i--) if (!fixed(i)) for (const { to, m } of succ[i]!) pos[i] = Math.min(pos[i]!, pos[to]! - m * scale);
  ls.forEach((ln, i) => {
    if (pos[i] === ln.pos) return;
    for (const id of ln.verts) {
      const v = l.verts[id]!;
      if (orient === 'vertical') v.x = pos[i]!;
      else v.y = pos[i]!;
    }
  });
}
