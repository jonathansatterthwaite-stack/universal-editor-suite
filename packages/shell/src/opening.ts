/**
 * Opening a Document that no editor on screen can show (docs/PLAN.md §6.2): which editor is for it, and which Area
 * gets it. Plain functions over the manifests and the Layout; the Preference `app.openIn` says which way is used.
 */
import { isError, rectOf, splitArea, toPixels, toggleMaximize, type Area, type Layout } from '@chimerikal/layout-core';

/** What an Editor type can show, as its manifest says: ids of Document kinds, and `*` for every plain one. */
export interface Shower {
  id: string;
  plugin: string;
  shows?: readonly string[];
}

export const canShow = (e: Pick<Shower, 'shows'>, kind: { id: string; plain?: boolean }) => !!e.shows && (e.shows.includes(kind.id) || (!!kind.plain && e.shows.includes('*')));

/**
 * The editors that can show a Document, the best one first: one made for its kind before one that shows the text of any,
 * unless text is all there is to see in it (`onlyText`). Of several, the one that comes with the kind.
 */
export function editorsFor<E extends Shower>(editors: readonly E[], kind: { id: string; plugin: string; plain?: boolean }, onlyText = false): E[] {
  const rank = (e: E) => (e.shows!.includes(kind.id) !== onlyText ? 2 : 0) + (e.plugin === kind.plugin ? 1 : 0);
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
