/**
 * Patches (docs/PLAN.md §7.2): what changed between two values of a Document, kept instead of both values. A Patch is
 * plain JSON, goes both ways (`invert`), and works for any kind of Document, because it knows JSON and nothing else.
 *
 * Applying one copies only the containers on the way to what changed; everything else is shared with the old value.
 * So values are never changed in place: the DataStore freezes them (`frozen`).
 */
import type { Json } from '@chimerikal/plugin-api';

type Key = string | number;
type Entry = [string, Json];
type Obj = { [k: string]: Json };

/**
 * One edit, at the value `path` leads to:
 * - `splice`: at index `at`, take `del` out and put `ins` in. Text takes strings, a list its elements, and an object
 *   its `[key, value]` entries, so the order of the keys comes back too.
 * - `put`: one value for another.
 */
export type PatchOp =
  | { path: Key[]; op: 'splice'; at: number; del: string | Json[]; ins: string | Json[] }
  | { path: Key[]; op: 'put'; del: Json; ins: Json };

/** Edits in the order they are applied. */
export type Patch = PatchOp[];

const isObj = (v: Json): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A copy that is only JSON: no `undefined`, no NaN, nothing shared with what the caller holds. */
export function plain(v: unknown): Json {
  return JSON.parse(JSON.stringify(v) ?? 'null') as Json;
}

/** Equal as JSON text, the order of the keys included: a saved file would be the same. */
function same(a: Json, b: Json): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]!));
  if (!isObj(a) || !isObj(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same(a[k]!, b[k]!));
}

/** A run that differs: `n` elements from `i` became `m` elements from `j`. Everything outside the runs is equal. */
interface Run { i: number; n: number; j: number; m: number }

/**
 * Where two lists differ: one run in the middle or, when one list is the other with elements taken out here and
 * there (several Items deleted at once), a run for each place.
 */
function runs(la: number, lb: number, eq: (i: number, j: number) => boolean): Run[] {
  let s = 0, e = 0;
  while (s < la && s < lb && eq(s, s)) s++;
  while (e < la - s && e < lb - s && eq(la - 1 - e, lb - 1 - e)) e++;
  const n = la - s - e, m = lb - s - e;
  if (!n && !m) return [];
  const one = [{ i: s, n, j: s, m }];
  if (!n || !m || n === m) return one;
  const out: Run[] = [];
  const shrinks = n > m;
  let i = s, j = s;
  while (i < s + n || j < s + m) {
    if (i < s + n && j < s + m && eq(i, j)) {
      i++;
      j++;
      continue;
    }
    if (shrinks ? i === s + n : j === s + m) return one;
    let r = out.at(-1);
    if (!r || r.i + r.n !== i || r.j + r.m !== j) out.push((r = { i, n: 0, j, m: 0 }));
    if (shrinks) r.n++, i++;
    else r.m++, j++;
  }
  return out;
}

/** `path` is where `a` and `b` are now; it is the same list all the way down. */
function walk(a: Json, b: Json, path: Key[], out: Patch) {
  if (a === b) return;
  const splice = (r: Run, del: string | Json[], ins: string | Json[]) => out.push({ path: [...path], op: 'splice', at: r.i, del, ins });
  const into = (k: Key, x: Json, y: Json) => {
    path.push(k);
    walk(x, y, path, out);
    path.pop();
  };
  if (typeof a === 'string' && typeof b === 'string') {
    // One run, so no need to look for more; a long text is compared by its character codes.
    const r = runs(a.length, b.length, (i, j) => a.charCodeAt(i) === b.charCodeAt(j));
    const first = r[0]!, last = r.at(-1)!;
    const whole = { i: first.i, n: last.i + last.n - first.i, j: first.j, m: last.j + last.m - first.j };
    splice(whole, a.slice(whole.i, whole.i + whole.n), b.slice(whole.j, whole.j + whole.m));
  } else if (Array.isArray(a) && Array.isArray(b)) {
    // From the end, so the places before a run still hold when it is applied.
    for (const r of runs(a.length, b.length, (i, j) => same(a[i]!, b[j]!)).reverse()) {
      if (r.n === r.m) for (let k = 0; k < r.n; k++) into(r.i + k, a[r.i + k]!, b[r.j + k]!);
      else splice(r, a.slice(r.i, r.i + r.n), b.slice(r.j, r.j + r.m));
    }
  } else if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    const rs = runs(ka.length, kb.length, (i, j) => ka[i] === kb[j]);
    const gone = new Set(rs.flatMap(r => ka.slice(r.i, r.i + r.n)));
    for (const k of ka) if (!gone.has(k)) into(k, a[k]!, b[k]!);
    const entries = (o: Obj, keys: string[]): Entry[] => keys.map(k => [k, o[k]!]);
    for (const r of rs.reverse()) splice(r, entries(a, ka.slice(r.i, r.i + r.n)), entries(b, kb.slice(r.j, r.j + r.m)));
  } else out.push({ path: [...path], op: 'put', del: a, ins: b });
}

/** Many small edits can take more room than the values they change. */
const MANY = 200;

/** What turns `a` into `b`; empty when they are the same. `path` says where they are in the Document. */
export function diff(a: Json, b: Json, path: Key[] = []): Patch {
  const out: Patch = [];
  walk(a, b, [...path], out);
  if (out.length > MANY && JSON.stringify(out).length > JSON.stringify([a, b]).length) return [{ path, op: 'put', del: a, ins: b }];
  return out;
}

/** The Patch that takes this one back. */
export function invert(p: Patch): Patch {
  return p.map(o => ({ ...o, del: o.ins, ins: o.del }) as PatchOp).reverse();
}

/** The value after `patch`; `data` stays as it is. Throws when the Patch does not fit it. */
export function apply(data: Json, patch: Patch): Json {
  // Containers copied by this call: changed in place from then on.
  const mine = new Set<Json>();
  const at = (v: Json, o: PatchOp, i: number): Json => {
    if (i === o.path.length) return edit(v, o);
    const k = o.path[i]!;
    if (typeof v !== 'object' || v === null || !Object.hasOwn(v, k)) throw misfit(o);
    const next = at((v as Obj)[k]!, o, i + 1);
    let copy = v;
    if (!mine.has(v)) mine.add((copy = Array.isArray(v) ? v.slice() : { ...v }));
    // Not an assignment: a key may be called `__proto__`.
    Object.defineProperty(copy, k, { value: next, writable: true, enumerable: true, configurable: true });
    return copy;
  };
  return patch.reduce((d, o) => at(d, o, 0), data);
}

function edit(v: Json, o: PatchOp): Json {
  if (o.op === 'put') return o.ins;
  const { at, del, ins } = o, end = at + del.length;
  if (typeof v === 'string' && v.slice(at, end) === del) return v.slice(0, at) + ins + v.slice(end);
  if (Array.isArray(v) && end <= v.length) return v.slice(0, at).concat(ins, v.slice(end));
  if (isObj(v)) {
    const had = Object.entries(v);
    if ((del as Entry[]).every((d, i) => d[0] === had[at + i]?.[0])) return Object.fromEntries(had.slice(0, at).concat(ins as Entry[], had.slice(end)));
  }
  throw misfit(o);
}

const misfit = (o: PatchOp) => new Error(`This change does not fit the Document at /${o.path.join('/')}.`);

/** Freeze a value all the way down, so changing it in place fails where it is tried. What is frozen already is skipped. */
export function frozen(v: Json): Json {
  if (typeof v === 'object' && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v)) frozen(x as Json);
  }
  return v;
}
