/**
 * `when` clauses (docs/PLAN.md §7.1): small boolean expressions over context keys, such as
 * `editor == text && !inputFocused`. Supported: `||`, `&&`, `!`, parentheses, `key == value`, `key != value`,
 * and a bare `key` (true when the key's value is truthy). The right side of `==` is a literal: a word, a number,
 * `true`/`false`, or a quoted string.
 */
export type WhenContext = Record<string, unknown>;
export type WhenFn = (ctx: WhenContext) => boolean;

const cache = new Map<string, WhenFn>();

export function compileWhen(src: string | undefined): WhenFn {
  if (!src || !src.trim()) return () => true;
  let fn = cache.get(src);
  if (!fn) {
    fn = parse(src);
    cache.set(src, fn);
  }
  return fn;
}

export const evalWhen = (src: string | undefined, ctx: WhenContext) => compileWhen(src)(ctx);

type Tok = { t: 'op' | 'word' | 'str'; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s*(?:(\|\||&&|==|!=|!|\(|\))|'([^']*)'|"([^"]*)"|([\w.\-:]+))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new SyntaxError(`Unexpected "${src.slice(i).trim()[0]}" in when clause "${src}".`);
    if (m[1]) out.push({ t: 'op', v: m[1] });
    else if (m[2] !== undefined || m[3] !== undefined) out.push({ t: 'str', v: (m[2] ?? m[3])! });
    else out.push({ t: 'word', v: m[4]! });
    i = re.lastIndex;
  }
  return out;
}

function literal(tok: Tok): unknown {
  if (tok.t === 'str') return tok.v;
  if (tok.v === 'true') return true;
  if (tok.v === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(tok.v)) return Number(tok.v);
  return tok.v;
}

function parse(src: string): WhenFn {
  const toks = tokenize(src);
  let i = 0;
  const peek = () => toks[i];
  const eat = (v: string) => {
    if (peek()?.t === 'op' && peek()!.v === v) {
      i++;
      return true;
    }
    return false;
  };
  const fail = (what: string): never => {
    throw new SyntaxError(`Expected ${what} in when clause "${src}".`);
  };

  function or(): WhenFn {
    let l = and();
    while (eat('||')) {
      const a = l, b = and();
      l = c => a(c) || b(c);
    }
    return l;
  }
  function and(): WhenFn {
    let l = unary();
    while (eat('&&')) {
      const a = l, b = unary();
      l = c => a(c) && b(c);
    }
    return l;
  }
  function unary(): WhenFn {
    if (eat('!')) {
      const f = unary();
      return c => !f(c);
    }
    if (eat('(')) {
      const f = or();
      if (!eat(')')) fail('")"');
      return f;
    }
    const k = peek();
    if (!k || k.t !== 'word') return fail('a context key');
    i++;
    const key = k.v;
    const op = peek();
    if (op?.t === 'op' && (op.v === '==' || op.v === '!=')) {
      i++;
      const neg = op.v === '!=';
      const r = peek();
      if (!r || r.t === 'op') return fail('a value');
      i++;
      const val = literal(r);
      return neg ? c => c[key] !== val : c => c[key] === val;
    }
    return c => !!c[key];
  }

  const fn = or();
  if (i < toks.length) fail('the end');
  return fn;
}
