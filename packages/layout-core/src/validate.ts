/** Invariant checks and (de)serialization with migrations (docs/PLAN.md §4.2, §7.3). */
import { EPS, rectOf, same } from './geometry';
import { LAYOUT_VERSION } from './ops';
import type { Layout } from './types';
import { LayoutError } from './types';

/** Every problem found, as readable sentences. An empty list means the layout is valid. */
export function validate(l: Layout): string[] {
  const out: string[] = [];
  const areas = Object.values(l.areas);
  if (!areas.length) out.push('The layout has no Areas.');
  const used = new Set<string>();
  const keys = new Set<string>();
  let total = 0;
  const rects = [];
  for (const a of areas) {
    const vs = [a.v1, a.v2, a.v3, a.v4].map(id => l.verts[id]);
    if (vs.some(v => !v)) {
      out.push(`Area ${a.id} names a missing vert.`);
      continue;
    }
    [a.v1, a.v2, a.v3, a.v4].forEach(id => used.add(id));
    const [bl, tl, tr, br] = vs as NonNullable<(typeof vs)[number]>[];
    if (!same(bl!.x, tl!.x) || !same(tr!.x, br!.x) || !same(tl!.y, tr!.y) || !same(bl!.y, br!.y))
      out.push(`Area ${a.id} is not a rectangle.`);
    const r = rectOf(l, a);
    if (!(r.x1 - r.x0 > EPS && r.y1 - r.y0 > EPS)) out.push(`Area ${a.id} has no size.`);
    if (r.x0 < -EPS || r.y0 < -EPS || r.x1 > 1 + EPS || r.y1 > 1 + EPS) out.push(`Area ${a.id} is outside the window.`);
    if (keys.has(a.editor.key)) out.push(`Editor key ${a.editor.key} is used twice.`);
    keys.add(a.editor.key);
    total += (r.x1 - r.x0) * (r.y1 - r.y0);
    rects.push({ id: a.id, r });
  }
  if (areas.length && Math.abs(total - 1) > 1e-6) out.push(`The Areas cover ${total.toFixed(6)} of the window, not all of it.`);
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++) {
      const p = rects[i]!.r, q = rects[j]!.r;
      const w = Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0), h = Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0);
      if (w > EPS && h > EPS) out.push(`Areas ${rects[i]!.id} and ${rects[j]!.id} overlap.`);
    }
  const verts = Object.values(l.verts);
  for (const v of verts) {
    if (!used.has(v.id)) out.push(`Vert ${v.id} is not used by any Area.`);
    if (l.verts[v.id] !== v) out.push(`Vert ${v.id} is stored under another id.`);
  }
  for (let i = 0; i < verts.length; i++)
    for (let j = i + 1; j < verts.length; j++)
      if (same(verts[i]!.x, verts[j]!.x) && same(verts[i]!.y, verts[j]!.y)) out.push(`Verts ${verts[i]!.id} and ${verts[j]!.id} are at the same place.`);
  for (const [id, a] of Object.entries(l.areas)) if (a.id !== id) out.push(`Area ${a.id} is stored under ${id}.`);
  if (l.maximized) {
    if (areas.length !== 1 || !l.areas[l.maximized.area]) out.push('A maximized layout must show exactly the maximized Area.');
    if (!l.maximized.saved.areas[l.maximized.area]) out.push('The maximized Area is missing from the saved layout.');
    if (l.maximized.saved.maximized) out.push('The saved layout is itself maximized.');
    out.push(...validate(l.maximized.saved).map(s => 'Saved layout: ' + s));
  }
  return out;
}

/** Each entry upgrades a layout from version n to n + 1. */
export const migrations: Record<number, (old: any) => any> = {};

export const serialize = (l: Layout) => JSON.stringify(l);

export function deserialize(text: string): Layout | LayoutError {
  let l: any;
  try {
    l = JSON.parse(text);
  } catch (e) {
    return new LayoutError('invalid', 'The layout is not valid JSON.');
  }
  if (!l || typeof l.version !== 'number') return new LayoutError('invalid', 'The layout has no version.');
  if (l.version > LAYOUT_VERSION) return new LayoutError('version', `The layout is from a newer version (${l.version}).`);
  while (l.version < LAYOUT_VERSION) {
    const up = migrations[l.version];
    if (!up) return new LayoutError('version', `No migration from layout version ${l.version}.`);
    l = { ...up(l), version: l.version + 1 };
  }
  const problems = validate(l);
  return problems.length ? new LayoutError('invalid', problems.join(' ')) : (l as Layout);
}
