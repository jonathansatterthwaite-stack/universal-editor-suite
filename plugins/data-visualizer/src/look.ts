/**
 * How a graph looks: the part of its Graph schema that Properties edits. Plain functions, so the rules can be tested
 * without drawing anything.
 */
type Obj = Record<string, any>;

/**
 * The schema with `value` at `path`. `undefined`, `null` or `''` takes it away, so the automatic one is back, and a list
 * of colours or names with nothing left in it goes too.
 */
export function withLook<T extends Obj>(schema: T, path: readonly (string | number)[], value: unknown): T {
  const [key, ...rest] = path;
  if (key === undefined) return schema;
  const none = value === undefined || value === null || value === '';
  const out: Obj = Array.isArray(schema) ? [...schema] : { ...schema };
  const inner = Object.hasOwn(out, key) ? out[key] : undefined;
  if (rest.length) {
    if (none && typeof inner !== 'object') return schema;
    const next = withLook((inner ?? {}) as Obj, rest, value);
    if (Object.keys(next).length || Array.isArray(next)) set(out, key, next);
    else delete out[key];
  } else if (none) delete out[key];
  else set(out, key, value);
  return out as T;
}
/** A group can be called anything, `__proto__` too. */
const set = (o: Obj, key: string | number, value: unknown) => void Object.defineProperty(o, key, { value, enumerable: true, configurable: true, writable: true });

export interface LookChange {
  at: (string | number)[];
  /** Absent: the automatic one is back. */
  to?: unknown;
}
/** What is different, place by place: an Undo step keeps this and not all the settings. */
export function lookChanges(was: unknown, now: unknown, at: (string | number)[] = []): LookChange[] {
  if (JSON.stringify(was) === JSON.stringify(now)) return [];
  const both = (f: (v: unknown) => boolean) => f(was) && f(now);
  if (both(v => !!v && typeof v === 'object' && !Array.isArray(v))) {
    const a = was as Obj, b = now as Obj;
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => lookChanges(Object.hasOwn(a, k) ? a[k] : undefined, Object.hasOwn(b, k) ? b[k] : undefined, [...at, k]));
  }
  // A list that has other things in it is another list.
  if (both(Array.isArray)) {
    const a = was as unknown[], b = now as unknown[];
    const key = (v: unknown) => (v && typeof v === 'object' ? (v as Obj).key : undefined);
    if (a.length === b.length && b.every((v, i) => key(v) !== undefined && key(v) === key(a[i]))) return b.flatMap((v, i) => lookChanges(a[i], v, [...at, i]));
  }
  return [now === undefined ? { at } : { at, to: now }];
}
export const applyLook = <T extends Obj>(schema: T, changes: readonly LookChange[]): T => changes.reduce((s, c) => withLook(s, c.at, c.to), schema);

export interface Quality {
  key: string;
  label: string;
  type: 'choice' | 'number' | 'percent' | 'text' | 'bool';
  options?: string[];
  default?: unknown;
  [more: string]: unknown;
}

/** The one option that got another name, or undefined: so the connections that have it can follow. */
export function renamedOption(was: readonly string[], now: readonly string[]): [string, string] | undefined {
  if (was.length !== now.length) return undefined;
  const at = was.flatMap((o, i) => (o === now[i] ? [] : [i]));
  const i = at[0];
  return at.length === 1 && i !== undefined && !was.includes(now[i]!) ? [was[i]!, now[i]!] : undefined;
}

/** `low, normal, high` as options: no empty ones, none twice. */
export const optionsOf = (text: string): string[] => [...new Set(text.split(',').map(s => s.trim()).filter(Boolean))];

/** What a quality is for a connection that does not say. */
export const defaultOf = (type: Quality['type'], options: readonly string[] = []): unknown =>
  type === 'number' ? 0 : type === 'bool' ? false : type === 'percent' ? 1 : type === 'choice' ? (options[0] ?? '') : '';

/** A group as typed: one that is there already keeps its type, and among numbers a number is one. */
export function groupValue(text: string, there: readonly unknown[]): unknown {
  const s = text.trim(), same = there.find(g => String(g) === s);
  if (same !== undefined) return same;
  return s && there.length && there.every(g => typeof g === 'number') && Number.isFinite(Number(s)) ? Number(s) : s;
}
