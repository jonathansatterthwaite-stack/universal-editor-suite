/**
 * What the user changed in the Project's folder and has not saved yet (docs/PLAN.md §8.1): folders made, and files and
 * folders moved, renamed (a move to another name) or deleted. The disk stays as it is until Save carries the list
 * out, in order. Each change says where things are after the ones before it.
 *
 * Plain functions over paths, so they can be tested alone. A path is either where something is on the disk now, or
 * where it is for the user, with every change applied: `forward` goes from the first to the second, `back` the other way.
 */
import type { FolderEntry } from '@chimerikal/plugin-api';

type Kind = FolderEntry['kind'];
export type FolderChange = (
  | { op: 'make'; path: string }
  | { op: 'move'; from: string; to: string; kind: Kind }
  | { op: 'delete'; path: string; kind: Kind }
) & {
  /** A save has begun to carry it out: if the app died meanwhile, it may be half done, and what is at `to` is ours. */
  started?: true;
};

/** Where `path` is inside `dir`: '' for the folder itself, undefined if it is elsewhere. */
export const inside = (path: string, dir: string) => (path === dir ? '' : path.startsWith(`${dir}/`) ? path.slice(dir.length + 1) : undefined);
const moved = (path: string, from: string, to: string) => {
  const rest = inside(path, from);
  return rest === undefined ? undefined : rest ? `${to}/${rest}` : to;
};

/** Where something is after one change; undefined if it is deleted. */
export function after(c: FolderChange, path: string): string | undefined {
  if (c.op === 'move') return moved(path, c.from, c.to) ?? path;
  return c.op === 'delete' && inside(path, c.path) !== undefined ? undefined : path;
}

export function forward(list: readonly FolderChange[], path: string): string | undefined {
  let p: string | undefined = path;
  for (const c of list) if (p !== undefined) p = after(c, p);
  return p;
}

/** Where on the disk something is that the user sees at `path`; undefined if it is not there yet. */
export function back(list: readonly FolderChange[], path: string): string | undefined {
  let p = path;
  for (const c of [...list].reverse()) {
    if (c.op === 'move') {
      const was = moved(p, c.to, c.from);
      if (was !== undefined) p = was;
      else if (inside(p, c.from) !== undefined) return undefined;
    } else if (inside(p, c.path) !== undefined) return undefined;
  }
  return p;
}

const places = (c: FolderChange) => (c.op === 'move' ? [c.from, c.to] : [c.path]);
/** Whether two places have to do with each other, also on a disk where `a` and `A` are one. */
const overlap = (a: string, b: string) => {
  const [x, y] = [a, b].map(p => p.normalize('NFC').toLowerCase()) as [string, string];
  return inside(x, y) !== undefined || inside(y, x) !== undefined;
};

/**
 * The list with one more change. What cancels out or runs on is made one: moving something back leaves nothing to
 * save, and so does deleting a folder that was never on the disk.
 */
export function withChange(list: readonly FolderChange[], c: FolderChange): FolderChange[] {
  const out = [...list];
  if (c.op === 'make') return [...out, c];
  const at = c.op === 'move' ? c.from : c.path;
  // What was only done inside a folder that goes now need not be done.
  if (c.op === 'delete') while (out.length && !out.at(-1)!.started && places(out.at(-1)!).every(p => inside(p, at))) out.pop();
  const i = out.map(x => (x.op === 'move' ? x.to : x.op === 'make' ? x.path : undefined)).lastIndexOf(at);
  const was = out[i];
  if (!was || was.started) return [...out, c];
  // Only if nothing since has to do with the same places: then this change could have come right after that one.
  const since = out.slice(i + 1).flatMap(places);
  if (since.some(p => overlap(p, at) || (c.op === 'move' && overlap(p, c.to)))) return [...out, c];
  const one: FolderChange | undefined =
    c.op === 'move'
      ? was.op === 'make' ? { op: 'make', path: c.to } : was.op === 'move' && was.from !== c.to ? { ...was, to: c.to } : undefined
      : was.op === 'move' ? { ...c, path: was.from } : undefined;
  out.splice(i, 1, ...(one ? [one] : []));
  return out;
}

/** What each change did, by where that is now: a folder made, or something moved from elsewhere. */
export function results(list: readonly FolderChange[]): Map<string, { kind: Kind; change: 'new' | 'moved' }> {
  const out = new Map<string, { kind: Kind; change: 'new' | 'moved' }>();
  list.forEach((c, i) => {
    const now = c.op === 'delete' ? undefined : forward(list.slice(i + 1), c.op === 'move' ? c.to : c.path);
    if (now === undefined) return;
    // A folder made here and then renamed is still new.
    const made = c.op === 'make' || out.get(now)?.change === 'new';
    out.set(now, { kind: c.op === 'move' ? c.kind : 'folder', change: made ? 'new' : 'moved' });
  });
  return out;
}

/** What is deleted, by where it would be now. */
export function deletions(list: readonly FolderChange[]): { path: string; kind: Kind }[] {
  return list.flatMap((c, i) => {
    if (c.op !== 'delete') return [];
    const cut = c.path.lastIndexOf('/');
    const dir = cut < 0 ? '' : forward(list.slice(i + 1), c.path.slice(0, cut));
    return dir === undefined ? [] : [{ path: `${dir}${dir ? '/' : ''}${c.path.slice(cut + 1)}`, kind: c.kind }];
  });
}

/** Read a saved list: anything that is not a change ends it, since later ones build on earlier ones. */
export function readChanges(v: unknown): FolderChange[] {
  const out: FolderChange[] = [];
  const str = (x: unknown): x is string => typeof x === 'string' && x !== '';
  for (const x of Array.isArray(v) ? (v as Record<string, unknown>[]) : []) {
    const kind: Kind = x?.kind === 'folder' ? 'folder' : 'file';
    const started = x?.started === true ? { started: true as const } : {};
    if (x?.op === 'make' && str(x.path)) out.push({ op: 'make', path: x.path, ...started });
    else if (x?.op === 'move' && str(x.from) && str(x.to)) out.push({ op: 'move', from: x.from, to: x.to, kind, ...started });
    else if (x?.op === 'delete' && str(x.path)) out.push({ op: 'delete', path: x.path, kind, ...started });
    else break;
  }
  return out;
}
