/**
 * Formulas: a number worked out from the time, such as `sin(t * 2) * 15`. They come from Documents, which may be from
 * anywhere, so they are read by this small parser and never run as code.
 */

export interface Formula {
  /** Its value; 0 where there is none, such as 1/0. A name that `vars` does not have counts as 0. */
  at(vars: Readonly<Record<string, number>>): number;
  /** The names in it that are not functions or constants: `t`, `i` and the user's own properties. */
  names: readonly string[];
}

const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);
const ease = (x: number) => (x = clamp(x, 0, 1)) * x * (3 - 2 * x);
/** A number from -1 to 1 for each whole number, always the same one. */
const roll = (n: number, seed: number) => {
  let h = Math.imul(n | 0, 0x27d4eb2d) ^ Math.imul((seed * 1000) | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x7fffffff - 1;
};
const noise = (x: number, seed = 0) => {
  const n = Math.floor(x), a = roll(n, seed);
  return a + (roll(n + 1, seed) - a) * ease(x - n);
};
const mod = (a: number, b: number) => a - b * Math.floor(a / b);

/** Each function, with how many values it takes: at least and at most. */
const FUNCTIONS: Record<string, [least: number, most: number, f: (...v: number[]) => number]> = {
  sin: [1, 1, Math.sin], cos: [1, 1, Math.cos], tan: [1, 1, Math.tan], abs: [1, 1, Math.abs], sign: [1, 1, Math.sign], sqrt: [1, 1, Math.sqrt],
  floor: [1, 1, Math.floor], round: [1, 1, Math.round], pow: [2, 2, Math.pow], mod: [2, 2, mod], min: [2, 9, Math.min], max: [2, 9, Math.max],
  clamp: [3, 3, clamp], mix: [3, 3, (a, b, f) => a + (b - a) * f], ease: [1, 1, ease], step: [2, 2, (edge, x) => (x < edge ? 0 : 1)], noise: [1, 2, noise],
};
const CONSTANTS: Record<string, number> = { pi: Math.PI };
export const FUNCTION_NAMES = Object.keys(FUNCTIONS);

type Node = (v: Readonly<Record<string, number>>) => number;
const DEEPEST = 50;

/** Throws an Error with a sentence that says what is wrong. */
export function parseFormula(src: string): Formula {
  const toks = [...src.matchAll(/\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|([\p{L}_][\p{L}\p{N}_]*)|(.))/giuy)].map(m => ({ num: m[1], name: m[2], op: m[3] }));
  while (toks.length && toks.at(-1)!.op?.trim() === '') toks.pop();
  const names = new Set<string>();
  let i = 0, depth = 0;
  const op = (...of: string[]) => (toks[i]?.op !== undefined && of.includes(toks[i]!.op!) ? toks[i++]!.op! : undefined);
  const said = () => {
    const t = toks[i];
    return t ? `“${t.num ?? t.name ?? t.op}”` : 'the end';
  };
  const need = (c: string) => {
    if (!op(c)) throw new Error(`“${c}” is missing before ${said()}.`);
  };
  const deeper = (f: () => Node): Node => {
    if (++depth > DEEPEST) throw new Error('That has too many brackets in each other.');
    const n = f();
    depth--;
    return n;
  };
  const sum = (): Node => {
    let a = product();
    for (let o; (o = op('+', '-')); ) {
      const l = a, r = product();
      a = o === '+' ? v => l(v) + r(v) : v => l(v) - r(v);
    }
    return a;
  };
  const product = (): Node => {
    let a = signed();
    for (let o; (o = op('*', '/', '%')); ) {
      const l = a, r = signed();
      a = o === '*' ? v => l(v) * r(v) : o === '/' ? v => l(v) / r(v) : v => mod(l(v), r(v));
    }
    return a;
  };
  const signed = (): Node =>
    deeper(() => {
      const o = op('-', '+');
      if (!o) return power();
      const a = signed();
      return o === '-' ? v => -a(v) : a;
    });
  const power = (): Node => {
    const a = value();
    if (!op('^')) return a;
    const b = signed();
    return v => a(v) ** b(v);
  };
  const value = (): Node => {
    const t = toks[i];
    if (t?.num !== undefined) {
      i++;
      const n = Number(t.num);
      return () => n;
    }
    if (t?.name !== undefined) {
      i++;
      const name = t.name;
      if (op('(')) {
        const f = Object.hasOwn(FUNCTIONS, name) ? FUNCTIONS[name]! : undefined;
        if (!f) throw new Error(`There is no function called “${name}”. There are ${FUNCTION_NAMES.join(', ')}.`);
        const args: Node[] = [];
        if (!op(')')) {
          do args.push(sum());
          while (op(','));
          need(')');
        }
        const [least, most, run] = f;
        if (args.length < least || args.length > most) throw new Error(`“${name}” takes ${least === most ? least : `${least} to ${most}`} value${most === 1 ? '' : 's'}, not ${args.length}.`);
        return v => run(...args.map(a => a(v)));
      }
      if (Object.hasOwn(CONSTANTS, name)) {
        const n = CONSTANTS[name]!;
        return () => n;
      }
      names.add(name);
      return v => (Object.hasOwn(v, name) ? v[name]! : 0);
    }
    if (op('(')) {
      const a = sum();
      need(')');
      return a;
    }
    throw new Error(`A number or a name is missing before ${said()}.`);
  };
  if (!toks.length) return { at: () => 0, names: [] };
  const all = sum();
  if (i < toks.length) throw new Error(`${said()} is not expected there.`);
  return {
    names: [...names],
    at: v => {
      const n = all(v);
      return Number.isFinite(n) ? n : 0;
    },
  };
}

const known = new Map<string, Formula | Error>();
/** The same, kept: a formula runs many times a second. */
export function formula(src: string): Formula | Error {
  let f = known.get(src);
  if (!f) {
    try {
      f = parseFormula(src);
    } catch (e) {
      f = e as Error;
    }
    // While one is typed or an app runs for days they add up.
    if (known.size > 2000) known.clear();
    known.set(src, f);
  }
  return f;
}

/** A property's name as a formula has it: `Walk speed` is `Walk_speed`. */
export const nameInFormula = (name: string) => name.trim().replace(/[^\p{L}\p{N}_]+/gu, '_').replace(/^(?=\p{N})/u, '_');
