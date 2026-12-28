/**
 * Opening a Document that no editor on screen can show (docs/PLAN.md §6.2): which editor is for it, and which Area
 * gets it. Plain functions over the manifests and the Layout; the Preference `app.openIn` says which way is used.
 */
import { isError, rectOf, splitArea, toPixels, toggleMaximize, type Area, type Layout } from '@chimerikal/layout-core';

/**
 * What an Editor type can show, as its manifest says: ids of Document kinds, `*.json` for every plain one whose files
 * end so, `*` for every plain one, and `:pictures` for every one with pictures to paint.
 */
export interface Shower {
  id: string;
  plugin: string;
  shows?: readonly string[];
}

/** As much of a Document kind as says who can show it. */
export interface Shown {
  id: string;
  plain?: boolean;
  /** Its files are not text, so there is none to show. */
  binary?: boolean;
  /** It has pictures to paint. */
  paintable?: boolean;
  extension?: string;
  opens?: readonly string[];
}
/**
 * 4: made for the kind. 3: reads what is in such files, by their ending. 2: shows the pictures in them, which is only a
 * part of what there is. 1: shows their text. 0: cannot show one.
 */
function fit(shows: readonly string[] | undefined, kind: Shown): 0 | 1 | 2 | 3 | 4 {
  if (!shows) return 0;
  if (shows.includes(kind.id)) return 4;
  const pictures = kind.paintable && shows.includes(PICTURES);
  if (!kind.plain || kind.binary) return pictures ? 2 : 0;
  const endings = [kind.extension, ...(kind.opens ?? [])];
  return shows.some(s => s.startsWith('*.') && endings.some(e => e?.endsWith(s.slice(1)))) ? 3 : pictures ? 2 : shows.includes('*') ? 1 : 0;
}
/** What an editor that paints pictures says it shows. */
export const PICTURES = ':pictures';
export const canShow = (e: Pick<Shower, 'shows'>, kind: Shown) => fit(e.shows, kind) > 0;
/** It shows what is in it, and not only its text. */
export const reads = (e: Pick<Shower, 'shows'>, kind: Shown) => fit(e.shows, kind) > 1;

/**
 * The editors that can show a Document, the best one first: one made for its kind, then one that reads such files, then
 * one that shows the text of any. If text is all there is to see in it (`onlyText`), that one goes first. Of several,
 * the one that comes with the kind.
 */
export function editorsFor<E extends Shower>(editors: readonly E[], kind: Shown & { plugin: string }, onlyText = false): E[] {
  const rank = (e: E) => (f => (onlyText && f === 1 ? 5 : f))(fit(e.shows, kind)) * 2 + (e.plugin === kind.plugin ? 1 : 0);
  return editors.filter(e => canShow(e, kind)).sort((a, b) => rank(b) - rank(a));
}

type Size = { w: number; h: number };

/**
 * Split an Area for another editor: across its longer side if there is room, in half, or as near to that as leaves both
 * editors their minimum size (in pixels). Undefined if there is no room for two.
 */
export function divide(l: Layout, id: string, size: Size, keep: Size, give: Size): { layout: Layout; area: string } | undefined {
  const r = rectOf(l, l.areas[id]!), w = (r.x1 - r.x0) * size.w, h = (r.y1 - r.y0) * size.h;
  const across = { dir: 'vertical' as const, long: w, a: keep.w, b: give.w }, down = { dir: 'horizontal' as const, long: h, a: keep.h, b: give.h };
  for (const { dir, long, a, b } of w >= h ? [across, down] : [down, across]) {
    if (!(long > 0) || a + b > long) continue;
    const layout = splitArea(l, id, dir, Math.min(Math.max(0.5, a / long), 1 - b / long));
    if (!isError(layout)) return { layout, area: Object.keys(layout.areas).find(x => !(x in l.areas))! };
  }
  return undefined;
}

/**
 * The Area to open a Document in: the largest one. What it is opened from stays where it is if it is a tool, such as the
 * Outliner: the next thing is opened from there too. If there is nothing but that, it is to be split (`alone`).
 * With a maximized tool, the other Areas come back first.
 */
export function roomFor(l0: Layout, size: Size, from: string | undefined, tool: (a: Area) => boolean): { layout: Layout; area: string; alone: boolean } {
  const at = from === undefined ? undefined : l0.areas[from];
  const back = l0.maximized && at && tool(at) ? toggleMaximize(l0, at.id) : l0;
  const layout = isError(back) ? l0 : back;
  const px = toPixels(layout, size), much = (a: Area) => (px[a.id]?.w ?? 0) * (px[a.id]?.h ?? 0);
  const list = Object.values(layout.areas).sort((a, b) => much(b) - much(a));
  const to = list.find(a => a.id !== from || !tool(a));
  return { layout, area: (to ?? list[0]!).id, alone: !to };
}
