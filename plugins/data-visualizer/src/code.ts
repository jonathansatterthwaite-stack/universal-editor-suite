/**
 * Data as code (docs/format.md): the values in a Python, JSON or JavaScript file, and the file again after a change.
 * The text is read and **never run**. Three parts:
 *
 * - `read`: the collections given to a name at the top level of the text, each with where everything in it stands. What
 *   is not a plain value (`os.getcwd()`) is kept as the code it is; a name given something else is left alone.
 * - `rewrite`: the same text with other values. Only what changed is written again: comments, spacing and the rest of
 *   the program stay. The result is read once more, so it always says what was asked for.
 * - `settle`: what a Data Document holds, with its text and its values made to agree after one of them changed.
 */
import type { Json } from '@chimerikal/plugin-api';

export type Lang = 'py' | 'json' | 'js';
export type Kind = 'list' | 'tuple' | 'set' | 'dict' | 'record' | 'linked';
/** A value that only the program knows: shown as its code, and never changed. */
export type Code = { $code: string };
export type Value = string | number | boolean | null | Code | Coll;
export interface Item {
  id: string;
  k?: Value;
  v: Value;
}
export interface Coll {
  id: string;
  kind: Kind;
  items: Item[];
  /** A Binding's name. */
  name?: string;
  /** A Record's type. A JavaScript object has none. */
  type?: string;
}
export type Binding = Coll & { name: string };

export const LANGS: Record<Lang, { title: string; ending: string }> = {
  py: { title: 'Python', ending: '.py' },
  json: { title: 'JSON', ending: '.json' },
  js: { title: 'JavaScript', ending: '.js' },
};
/** A file's name says what it is written in; a name without a known ending is Python, the default. */
export const langOf = (name: string): Lang => (Object.keys(LANGS) as Lang[]).find(l => name.toLowerCase().endsWith(LANGS[l].ending)) ?? 'py';
/** More text than this is not read: every value in it becomes an object here. */
export const MOST = 256 * 1024;

export const isColl = (v: unknown): v is Coll => !!v && typeof v === 'object' && Array.isArray((v as Coll).items);
export const isCode = (v: unknown): v is Code => !!v && typeof v === 'object' && typeof (v as Code).$code === 'string';

const SESSION = Math.random().toString(36).slice(2, 6);
let count = 0;
const uid = () => `c${SESSION}${(++count).toString(36)}`;

// ---- what is in the text ----

/** A value and where it stands. `open` and `close`: just inside its brackets, if it has any that Items can go in. */
interface Node {
  from: number;
  to: number;
  value: string | number | boolean | null | Code | undefined;
  kind?: Kind;
  type?: string;
  items?: Entry[];
  open?: number;
  close?: number;
}
/**
 * One Item with what is around it, `from` one comma `to` past the next: `lead` starts at `start`, the Item is
 * `from`–`to`, then up to its comma, and the rest of that line if only a comment is on it, until `end`.
 */
interface Entry {
  k?: Node;
  v: Node;
  start: number;
  from: number;
  to: number;
  comma: boolean;
  end: number;
}
interface Statement {
  name: string;
  from: number;
  to: number;
  node: Node;
}
export interface Parsed {
  lang: Lang;
  text: string;
  list: Statement[];
  /** JSON only: the object its Bindings are the keys of. */
  root?: Node;
  /** Why (some of) it cannot be shown. */
  problem?: { line: number; message: string };
  /** Something is in it besides the Bindings: comments, imports, other code. */
  more: boolean;
}

/** This is not a plain value. */
class No extends Error {
  constructor(
    message: string,
    readonly at: number,
    /** The brackets around it cannot be read either. */
    readonly all = false,
  ) {
    super(message);
  }
}
const DEEPEST = 100;
const WORD = /[\p{L}\p{N}_$]/u;
const NAME = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
const PY_NUMBER = /(?:0[xX](?:_?[\da-fA-F])+|0[oO](?:_?[0-7])+|0[bB](?:_?[01])+|(?:(?:0(?:_?0)*|[1-9](?:_?\d)*)(?:\.(?:\d(?:_?\d)*)?)?|\d(?:_?\d)*\.(?:\d(?:_?\d)*)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?)/y;
const JS_NUMBER = /(?:0[xX](?:_?[\da-fA-F])+|0[oO](?:_?[0-7])+|0[bB](?:_?[01])+|(?:(?:0|[1-9](?:_?\d)*)(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?)/y;
const JSON_NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

class Reader {
  at = 0;
  /** A comment was gone past. */
  commented = false;
  private named?: Set<string>;
  constructor(
    readonly t: string,
    readonly lang: Lang,
  ) {}
  /** The classes in the text. Not looked for until one is asked for: some only read a comma. */
  private get classes(): Set<string> {
    return (this.named ??= new Set([...this.t.matchAll(/^[ \t]*class[ \t]+([\p{L}_$][\p{L}\p{N}_$]*)/gmu)].map(m => m[1]!)));
  }
  private match(re: RegExp): string | undefined {
    re.lastIndex = this.at;
    return re.exec(this.t)?.[0];
  }
  private no(message: string, all = false): never {
    throw new No(message, this.at, all);
  }
  /** Go back to a place outside all brackets. */
  again(at: number) {
    this.at = at;
    this.depth = 0;
  }
  /** Go past spaces, and inside brackets (`lines`) also past new lines and comments. */
  space(lines = true) {
    const { t, lang } = this;
    for (;;) {
      const c = t[this.at];
      if (c === ' ' || c === '\t' || c === '\f' || c === '\ufeff' || c === '\u00a0' || (lines && (c === '\n' || c === '\r'))) this.at++;
      else if (lang === 'py' && c === '\\' && /^\r?\n/.test(t.slice(this.at + 1, this.at + 3))) this.at += t[this.at + 1] === '\r' ? 3 : 2;
      else if (lines && this.comment()) continue;
      else return;
    }
  }
  /** Go past a comment, if one starts here. JSON has none by its rules, but many programs allow those of JavaScript. */
  comment(): boolean {
    const { t, lang } = this;
    if (lang === 'py' ? t[this.at] === '#' : t.startsWith('//', this.at)) {
      while (this.at < t.length && t[this.at] !== '\n' && t[this.at] !== '\r') this.at++;
      return (this.commented = true);
    }
    if (lang !== 'py' && t.startsWith('/*', this.at)) {
      const end = t.indexOf('*/', this.at + 2);
      this.at = end < 0 ? t.length : end + 2;
      return (this.commented = true);
    }
    return false;
  }
  private is(word: string) {
    if (!this.t.startsWith(word, this.at) || WORD.test(this.t[this.at + word.length] ?? '')) return false;
    this.at += word.length;
    return true;
  }
  private expect(c: string) {
    if (this.t[this.at] !== c) this.no(this.at >= this.t.length ? `a “${c}” is missing at the end` : `there should be a “${c}” here`);
    this.at++;
  }

  /** A plain value. Throws `No` if there is something else. */
  value(depth = 0): Node {
    if (depth > DEEPEST) this.no('it goes too deep', true);
    const { t, lang } = this, from = this.at, c = t[from];
    const plain = (value: Node['value']): Node => ({ from, to: this.at, value });
    if (c === undefined) this.no('something is missing at the end');
    if (c === '[') return this.series('list', ']', from, depth);
    if (c === '{') return lang === 'py' ? this.braces(from, depth) : this.object(from, depth);
    if (c === '"' || c === "'" || c === '`') return plain(this.string());
    if (lang === 'json') {
      if (this.is('true')) return plain(true);
      if (this.is('false')) return plain(false);
      if (this.is('null')) return plain(null);
      return plain(this.number());
    }
    if (lang === 'py' && c === '(') return this.parens(from, depth);
    if (/[\d.+-]/.test(c)) return plain(this.number());
    const word = this.match(NAME);
    if (!word) this.no('this is not a value');
    if (lang === 'py') {
      if (/^[rRuUbBfFtT]{1,2}$/.test(word) && /['"]/.test(t[from + word.length] ?? '')) return plain(this.string());
      if (this.is('True')) return plain(true);
      if (this.is('False')) return plain(false);
      if (this.is('None')) return plain(null);
    } else {
      if (this.is('true')) return plain(true);
      if (this.is('false')) return plain(false);
      if (this.is('null')) return plain(null);
    }
    return this.call(word, from, depth);
  }

  private number(): number | Code {
    const { t, lang } = this, from = this.at;
    let sign = 1;
    if (lang !== 'json' && (t[this.at] === '-' || t[this.at] === '+')) {
      if (t[this.at] === '-') sign = -1;
      this.at++;
    }
    const s = this.match(lang === 'json' ? JSON_NUMBER : lang === 'py' ? PY_NUMBER : JS_NUMBER);
    if (!s || WORD.test(t[this.at + s.length] ?? '') || (/[.]/.test(t[this.at + s.length] ?? '') && lang !== 'py')) {
      this.at = from;
      this.no('this is not a value');
    }
    this.at += s.length;
    const n = sign * Number(s.replace(/_/g, ''));
    // One that cannot be told apart from its neighbours here keeps its digits.
    if (!Number.isFinite(n) || (Number.isInteger(n) && !Number.isSafeInteger(n) && /^[+-]?[\da-fA-FxXoObB_]+$/.test(s))) return { $code: t.slice(from, this.at) };
    return n === 0 ? 0 : n;
  }

  private string(): string {
    let s = this.one();
    if (this.lang !== 'py') return s;
    // Two next to each other are one, also on the next line inside brackets.
    for (;;) {
      const was = this.at;
      this.space(this.depth > 0);
      if (!/^[rRuUbBfFtT]{0,2}['"]/.test(this.t.slice(this.at, this.at + 3))) return (this.at = was), s;
      s += this.one();
    }
  }
  /** How many brackets the place read now is in. */
  private depth = 0;
  private one(): string {
    const { t, lang } = this;
    let raw = false;
    if (lang === 'py') {
      const p = this.match(/[rRuUbBfFtT]{0,2}/y)!;
      if (/[bBfFtT]/.test(p)) this.no('this is not plain text');
      raw = /[rR]/.test(p);
      this.at += p.length;
    }
    const q = t[this.at]!;
    if (lang === 'json' && q !== '"') this.no('text goes between double quotes');
    const three = lang === 'py' && t.startsWith(q.repeat(3), this.at);
    const end = three ? q.repeat(3) : q;
    this.at += end.length;
    let out = '';
    for (;;) {
      const c = t[this.at];
      if (c === undefined) this.no('the text has no end');
      if (t.startsWith(end, this.at)) return (this.at += end.length), out;
      if ((c === '\n' || c === '\r') && !three && q !== '`') this.no('the text has no end on its line');
      if (lang === 'json' && c < ' ') this.no('a tab in text is written \\t');
      if (q === '`' && t.startsWith('${', this.at)) this.no('this is not plain text');
      if (c === '\r') {
        // A line end in the text is \n, whatever the file has.
        out += '\n';
        this.at += t[this.at + 1] === '\n' ? 2 : 1;
      } else if (c !== '\\') (out += c), this.at++;
      else if (raw) {
        out += c + (t[this.at + 1] ?? '');
        this.at += 2;
      } else out += this.escape();
    }
  }
  private escape(): string {
    const { t, lang } = this, c = t[this.at + 1] ?? '';
    const hex = (n: number) => {
      const s = t.slice(this.at + 2, this.at + 2 + n);
      if (s.length !== n || !/^[\da-fA-F]+$/.test(s)) this.no('there is a \\ in the text that says nothing');
      this.at += 2 + n;
      return parseInt(s, 16);
    };
    const simple: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\\': '\\', '"': '"', ...(lang === 'json' ? { '/': '/' } : { "'": "'", v: '\v' }), ...(lang === 'py' ? { a: '\x07' } : {}) };
    if (c === 'u' && lang === 'js' && t[this.at + 2] === '{') {
      const s = /^\{([\da-fA-F]{1,6})\}/.exec(t.slice(this.at + 2, this.at + 10));
      if (!s || parseInt(s[1]!, 16) > 0x10ffff) this.no('there is a \\ in the text that says nothing');
      this.at += 2 + s[0].length;
      return String.fromCodePoint(parseInt(s[1]!, 16));
    }
    if (c === 'u') return String.fromCharCode(hex(4));
    if (lang === 'json') {
      if (!(c in simple)) this.no('there is a \\ in the text that says nothing');
    } else {
      if (c === 'x') return String.fromCharCode(hex(2));
      if (c === 'U' && lang === 'py') {
        const n = hex(8);
        if (n > 0x10ffff) this.no('there is a \\ in the text that says nothing');
        return String.fromCodePoint(n);
      }
      if (c === 'N' && lang === 'py') this.no('this is not plain text');
      if (c === '\n' || c === '\r') return (this.at += c === '\r' && t[this.at + 2] === '\n' ? 3 : 2), '';
      if (/[0-7]/.test(c)) {
        const s = /^[0-7]{1,3}/.exec(t.slice(this.at + 1, this.at + 4))![0];
        if (lang === 'js' && (s !== '0' || /\d/.test(t[this.at + 2] ?? ''))) this.no('this is not plain text');
        this.at += 1 + s.length;
        return String.fromCharCode(parseInt(s, 8));
      }
    }
    this.at += 2;
    return simple[c] ?? (lang === 'py' ? `\\${c}` : c);
  }

  /** The Items up to a closing bracket. `item` reads one; what it cannot read is kept as code, but for JSON. */
  private entries(close: string, item: () => { k?: Node; v: Node }): { items: Entry[]; open: number; close: number } {
    const { t } = this, open = this.at, items: Entry[] = [];
    this.depth++;
    for (;;) {
      const start = this.at;
      this.space();
      if (t[this.at] === close) {
        if (items.length && this.lang === 'json' && items.at(-1)!.comma) this.no('there is a comma too many before this');
        const end = this.at;
        // What is after the last Item and has no comma of its own is the rest, up to the bracket.
        if (!items.length || items.at(-1)!.comma || items.at(-1)!.end <= start) {
          this.at++;
          this.depth--;
          return { items, open, close: end };
        }
      }
      if (this.at >= t.length) this.no(`a “${close}” is missing at the end`);
      if (items.length && !items.at(-1)!.comma) this.no('there should be a comma before this', true);
      const from = this.at;
      if (t[from] === ',') this.no('there is a comma too many here', true);
      const read = item();
      const to = this.at;
      this.space();
      const comma = t[this.at] === ',';
      if (comma) this.at++;
      else this.at = to;
      // A comment on the same line is about this one.
      const after = this.at;
      this.space(false);
      if (!this.comment() || !/^(?:\r|\n|$)/.test(t.slice(this.at, this.at + 1))) this.at = after;
      items.push({ ...read, start, from, to, comma, end: this.at });
    }
  }
  /** A value, or else the code up to the next comma or closing bracket. */
  private any(depth: number): Node {
    const from = this.at, brackets = this.depth;
    try {
      const v = this.value(depth + 1), to = this.at;
      this.space();
      if (/[,)\]}]/.test(this.t[this.at] ?? '')) return (this.at = to), v;
      if (this.at >= this.t.length) this.no('a closing bracket is missing at the end');
      this.no(this.lang === 'json' ? 'there should be a comma before this' : 'this is not a value');
    } catch (e) {
      if (this.lang === 'json' || !(e instanceof No) || this.at >= this.t.length) throw e;
      if (/too deep/.test(e.message)) throw e;
    }
    this.at = from;
    this.depth = brackets;
    this.code();
    const code = this.t.slice(from, this.at).trimEnd();
    this.at = from + code.length;
    // `for` makes many Items of it and `*` or `...` puts others in: how many there are is not known.
    if (!code || /^(?:\*|\.\.\.|yield\b|lambda\b|async\b|function\b)/.test(code) || (this.lang === 'py' && /(?<![\p{L}\p{N}_.])(?:for|lambda)(?![\p{L}\p{N}_])/u.test(bare(code)))) this.no('this is not a list of values', true);
    return { from, to: this.at, value: { $code: code } };
  }
  /** Go past code, up to a comma or bracket that is not its own, or (`line`) the end of the statement. */
  code(line = false) {
    const { t, lang } = this;
    let depth = 0, last = '';
    while (this.at < t.length) {
      const c = t[this.at]!;
      if (!depth && (line ? c === '\n' || c === '\r' || c === ';' : /[,)\]}]/.test(c))) return;
      const was = this.at;
      if (this.comment()) continue;
      if (lang === 'py' && c === '\\') {
        this.at += t[this.at + 1] === '\r' && t[this.at + 2] === '\n' ? 3 : 2;
        continue;
      }
      if (c === '"' || c === "'" || (c === '`' && lang === 'js')) this.skipString();
      else if (c === '/' && lang === 'js' && !/[\p{L}\p{N}_$)\]}]/u.test(last)) this.skipRegex();
      else {
        if (/[([{]/.test(c)) depth++;
        else if (/[)\]}]/.test(c)) depth = Math.max(0, depth - 1);
        this.at++;
      }
      if (!/\s/.test(c)) last = t[this.at - 1] ?? c;
      if (this.at === was) this.at++;
    }
  }
  private skipString() {
    const { t } = this, q = t[this.at]!;
    const end = this.lang === 'py' && t.startsWith(q.repeat(3), this.at) ? q.repeat(3) : q;
    this.at += end.length;
    while (this.at < t.length && !t.startsWith(end, this.at)) {
      const c = t[this.at];
      if (c === '\\') this.at += 2;
      // Without an end: what follows is not in it.
      else if (end.length === 1 && q !== '`' && (c === '\n' || c === '\r')) return;
      else if (q === '`' && t.startsWith('${', this.at)) {
        this.at += 2;
        for (let n = 1; this.at < t.length && n; ) {
          const x = t[this.at]!;
          if (x === '"' || x === "'" || x === '`') this.skipString();
          else (n += x === '{' ? 1 : x === '}' ? -1 : 0), this.at++;
        }
      } else this.at++;
    }
    this.at = Math.min(t.length, this.at + end.length);
  }
  private skipRegex() {
    const { t } = this;
    let set = false;
    for (this.at++; this.at < t.length && !/[\r\n]/.test(t[this.at]!); this.at++) {
      const c = t[this.at];
      if (c === '\\') this.at++;
      else if (c === '[') set = true;
      else if (c === ']') set = false;
      else if (c === '/' && !set) return void this.at++;
    }
  }

  /** Two of one key or Set Item: which counts is for the program to say. */
  private once(items: { k?: Node; v: Node }[], of: (e: { k?: Node; v: Node }) => Node) {
    const seen = new Set<string>();
    for (const e of items) {
      const s = canon(toValue(of(e)));
      if (seen.has(s)) throw new No('something is in there twice', of(e).from, true);
      seen.add(s);
    }
  }
  private series(kind: Kind, close: string, from: number, depth: number): Node {
    this.at++;
    const r = this.entries(close, () => ({ v: this.any(depth) }));
    if (kind === 'set') this.once(r.items, e => e.v);
    return { from, to: this.at, value: undefined, kind, ...r };
  }
  /** `( … )` in Python: a Tuple if there is a comma in it, else what is in it. */
  private parens(from: number, depth: number): Node {
    const r = this.series('tuple', ')', from, depth);
    if (r.items!.length !== 1 || r.items![0]!.comma) return r;
    const { v } = r.items![0]!;
    return { ...v, from, to: this.at };
  }
  /** `{ … }` in Python: a dict or a Set. */
  private braces(from: number, depth: number): Node {
    this.at++;
    const start = this.at;
    this.depth++;
    this.space();
    this.depth--;
    let dict = this.t[this.at] === '}';
    if (!dict && this.t[this.at] !== '*') {
      // The first thing is a key if a colon comes after it.
      this.depth++;
      try {
        this.value(depth + 1);
        this.space();
        dict = this.t[this.at] === ':';
      } catch (e) {
        if (!(e instanceof No)) throw e;
      } finally {
        this.depth--;
      }
    }
    this.at = start;
    if (!dict) {
      this.at = from;
      return this.series('set', '}', from, depth);
    }
    const r = this.entries('}', () => this.pair(depth));
    this.once(r.items, e => e.k!);
    return { from, to: this.at, value: undefined, kind: 'dict', ...r };
  }
  /** `key: value` */
  private pair(depth: number): { k: Node; v: Node } {
    const at = this.at;
    let k: Node;
    try {
      k = this.value(depth + 1);
      if (k.kind && k.kind !== 'tuple') this.no('this cannot be a key');
      if (isCode(k.value)) this.no('this cannot be a key');
      this.space();
      this.expect(':');
    } catch (e) {
      if (e instanceof No) throw new No(this.lang === 'json' ? 'there should be a "name": here' : e.message, this.lang === 'json' ? at : e.at, true);
      throw e;
    }
    this.space();
    return { k, v: this.any(depth) };
  }
  /** `{ … }` in JSON and JavaScript. */
  private object(from: number, depth: number): Node {
    this.at++;
    const { lang, t } = this;
    const r = this.entries('}', () => {
      if (lang === 'json' || t[this.at] === '"' || t[this.at] === "'") {
        if (lang === 'json' && t[this.at] !== '"') this.no('there should be a name between double quotes here');
        const p = this.pair(depth);
        return p;
      }
      const at = this.at, word = this.match(NAME) ?? this.match(/\d+(?=\s*:)/y);
      if (!word) this.no('this is not a plain object', true);
      this.at += word.length;
      const k: Node = { from: at, to: this.at, value: word };
      this.space();
      // `{ a }`, `{ a() {} }` and `{ get a() {} }` take more than reading.
      if (t[this.at] !== ':') this.no('this is not a plain object', true);
      this.at++;
      this.space();
      return { k, v: this.any(depth) };
    });
    if (r.items.some(e => e.k!.value === '__proto__')) throw new No('this is not a plain object', from, true);
    this.once(r.items, e => e.k!);
    return { from, to: this.at, value: undefined, kind: lang === 'json' ? 'dict' : 'record', ...r };
  }

  /** The calls that are only another way to write a value. */
  private call(word: string, from: number, depth: number): Node {
    const { lang, t } = this;
    const start = this.at;
    const bail = (): never => ((this.at = start), this.no('this is not a value'));
    /** The brackets in the brackets: `set([ … ])`. */
    const within = (kind: Kind, close: string, read?: () => { k?: Node; v: Node }): Node => {
      this.depth++;
      this.space();
      if (t[this.at] === ')') return this.at++, this.depth--, { from, to: this.at, value: undefined, kind, items: [] };
      if (t[this.at] !== '[') bail();
      this.at++;
      const r = this.entries(close, read ?? (() => ({ v: this.any(depth) })));
      this.space();
      this.expect(')');
      this.depth--;
      return { from, to: this.at, value: undefined, kind, ...r };
    };
    if (lang === 'js') {
      const fresh = this.is('new');
      if (fresh) this.space();
      const name = fresh ? this.match(NAME) : word;
      if (!fresh) {
        if (!/^Object\s*\.\s*freeze\s*\(/.test(t.slice(this.at, this.at + 40))) bail();
        this.at = t.indexOf('(', this.at) + 1;
        return within('tuple', ']');
      }
      this.at += name?.length ?? 0;
      this.space();
      if (t[this.at] !== '(') bail();
      if (name === 'LinkedList') return this.series('linked', ')', from, depth);
      this.at++;
      if (name === 'Set') {
        const r = within('set', ']');
        this.once(r.items!, e => e.v);
        return r;
      }
      if (name !== 'Map') bail();
      const r = within('dict', ']', () => {
        if (t[this.at] !== '[') this.no('this is not a plain Map', true);
        this.at++;
        const two = this.entries(']', () => ({ v: this.any(depth) })).items;
        if (two.length !== 2 || isCode(two[0]!.v.value) || (two[0]!.v.kind && two[0]!.v.kind !== 'tuple')) this.no('this is not a plain Map', true);
        return { k: two[0]!.v, v: two[1]!.v };
      });
      this.once(r.items!, e => e.k!);
      return r;
    }
    this.at += word.length;
    if (t[this.at] !== '(') bail();
    if (word === 'LinkedList') return this.series('linked', ')', from, depth);
    if (word === 'set') {
      this.at++;
      const r = within('set', ']');
      this.once(r.items!, e => e.v);
      return r;
    }
    // A Record: `Creature(name='Sprig', level=12)`, not any call there could be.
    if (!/^\p{Lu}/u.test(word)) bail();
    this.at++;
    const r = this.entries(')', () => {
      const at = this.at, field = this.match(NAME);
      if (!field) return bail();
      this.at += field.length;
      const k: Node = { from: at, to: this.at, value: field };
      this.space();
      if (t[this.at] !== '=' || t[this.at + 1] === '=') bail();
      this.at++;
      this.space();
      return { k, v: this.any(depth) };
    });
    if (!r.items.length && !this.classes.has(word)) bail();
    this.once(r.items, e => e.k!);
    return { from, to: this.at, value: undefined, kind: 'record', type: word, ...r };
  }
}
/** Code without what is in its strings and brackets. */
function bare(code: string): string {
  const r = new Reader(code, 'py');
  let out = '', depth = 0;
  while (r.at < code.length) {
    const c = code[r.at]!;
    if (c === '"' || c === "'") {
      const at = r.at;
      (r as unknown as { skipString(): void }).skipString();
      if (r.at <= at) r.at = at + 1;
      out += '_';
      continue;
    }
    if (/[([{]/.test(c)) depth++;
    if (!depth) out += c;
    if (/[)\]}]/.test(c)) depth--;
    r.at++;
  }
  return out;
}

const toValue = (n: Node): Value => {
  if (!n.kind) return n.value as Value;
  return { id: '', kind: n.kind, ...(n.type ? { type: n.type } : {}), items: n.items!.map(e => ({ id: '', ...(e.k ? { k: toValue(e.k) } : {}), v: toValue(e.v) })) };
};

const lineOf = (text: string, at: number) => (text.slice(0, at).match(/\r\n?|\n/g)?.length ?? 0) + 1;

/** What can be shown of a text. */
function parse(text: string, lang: Lang): Parsed {
  const out: Parsed = { lang, text, list: [], more: false };
  if (!text.trim()) return out;
  if (text.length > MOST) return { ...out, more: true, problem: { line: 1, message: `it is too long to show here (${Math.round(text.length / 1024)} KB, and ${MOST / 1024} KB is the most)` } };
  const r = new Reader(text, lang);
  if (lang === 'json') {
    try {
      r.space();
      const node = r.value();
      r.space();
      if (r.at < text.length) throw new No('there is something after the end', r.at);
      out.more = r.commented;
      if (!node.kind) return { ...out, problem: { line: 1, message: 'it holds one value, not a list or an object' } };
      // Its Bindings are its keys, if each of them holds a collection. Else it is all one.
      if (node.kind === 'dict' && node.items!.length && node.items!.every(e => e.v.kind)) {
        out.root = node;
        out.list = node.items!.map(e => ({ name: String(e.k!.value), from: e.from, to: e.to, node: e.v }));
      } else if (node.kind !== 'dict' || node.items!.length) out.list = [{ name: 'data', from: node.from, to: node.to, node }];
      else out.root = node;
    } catch (e) {
      if (!(e instanceof No)) throw e;
      out.more = true;
      out.problem = { line: lineOf(text, e.at), message: e.message };
    }
    return out;
  }
  const decl = lang === 'py' ? /([\p{L}_][\p{L}\p{N}_]*)[ \t]*(:[^=\n'"#]*)?=(?!=)/uy : /(?:export[ \t]+)?(?:const|let|var)[ \t]+([\p{L}_$][\p{L}\p{N}_$]*)[ \t]*=(?![=>])/uy;
  const byName = new Map<string, Statement>();
  while (r.at < text.length) {
    // Only what is at the start of a line is at the top level; in JavaScript also after spaces, outside brackets.
    const line = r.at;
    r.space(false);
    const indented = r.at > line && text[line] !== '\ufeff' && lang === 'py';
    const c = text[r.at];
    if (c === undefined) break;
    if (c === '\n' || c === '\r' || c === ';') {
      r.at++;
      continue;
    }
    if (r.comment()) {
      out.more = true;
      continue;
    }
    const from = r.at;
    decl.lastIndex = from;
    const m = indented ? null : decl.exec(text);
    let no: No | undefined;
    if (m) {
      r.at = from + m[0].length;
      r.space(false);
      if (lang === 'js') r.space();
      const at = r.at;
      try {
        const node = r.value();
        const to = r.at;
        r.space(false);
        if (text[r.at] === ';') r.at++;
        const end = r.at;
        r.space(false);
        const next = r.at;
        if (r.comment()) out.more = true;
        if (!/^(?:\r|\n|$)/.test(text.slice(r.at, r.at + 1)) && text[end - 1] !== ';') throw new No('this is not a value', to);
        if (text[end - 1] === ';') r.at = next;
        // The last one counts, as when it runs.
        byName.delete(m[1]!);
        if (node.kind) byName.set(m[1]!, { name: m[1]!, from, to: end, node });
        else out.more = true;
        continue;
      } catch (e) {
        if (!(e instanceof No)) throw e;
        no = e;
        r.again(at);
        byName.delete(m[1]!);
      }
    }
    out.more = true;
    const start = r.at;
    r.code(true);
    // A bracket that never closes takes the rest with it: say where it began.
    if (m && no && /missing at the end|has no end/.test(no.message) && !out.problem) out.problem = { line: lineOf(text, start), message: `${m[1]} cannot be read: ${no.message}` };
  }
  out.list = [...byName.values()].sort((a, b) => a.from - b.from);
  return out;
}

let lastRead: Parsed | undefined;
/** The same text is asked about several times in a row. */
export function read(text: string, lang: Lang): Parsed {
  if (lastRead?.text === text && lastRead.lang === lang) return lastRead;
  return (lastRead = parse(text, lang));
}

/** Equal text for equal values, whatever their ids. */
export function canon(v: Value | undefined): string {
  if (!isColl(v)) return isCode(v) ? `<${v.$code}>` : JSON.stringify(v ?? null);
  return `${v.kind}${v.type ?? ''}(${v.items.map(it => (it.k === undefined ? canon(it.v) : `${canon(it.k)}:${canon(it.v)}`)).join()})`;
}
const canonAll = (vars: readonly Coll[]) => vars.map(v => `${v.name}=${canon(v)}`).join('\n');

// ---- values that keep who they are ----

const fresh = (v: Value): Value => (isColl(v) ? { ...v, id: uid(), items: v.items.map(it => ({ id: uid(), ...(it.k === undefined ? {} : { k: fresh(it.k) }), v: fresh(it.v) })) } : v);

/**
 * `now` with the ids `was` has, where it is the same thing: an equal Item that moved, or another value in its place. So
 * a change typed as text moves and flashes as one made by hand does, and what was selected stays it.
 */
function keepIds(was: Value | undefined, now: Value): Value {
  if (!isColl(now)) return now;
  if (!isColl(was)) return fresh(now);
  const left = new Map<string, Item[]>();
  const keyed = now.kind === 'dict' || now.kind === 'record';
  const keyOf = (it: Item) => (keyed ? canon(it.k ?? null) : canon(it.v));
  for (const it of was.items) left.set(keyOf(it), [...(left.get(keyOf(it)) ?? []), it]);
  const same = now.items.map(it => left.get(keyOf(it))?.shift());
  const used = new Set(same);
  // The others, in the order they are in: 7 became 8.
  const rest = keyed ? [] : was.items.filter(it => !used.has(it));
  const others = now.items.length - same.filter(Boolean).length;
  let n = 0;
  return {
    id: was.id, kind: now.kind, ...(now.type ? { type: now.type } : {}),
    items: now.items.map((it, i) => {
      // As many as were lost: each is one of them. Else only the first ones could be, and any of them may be new.
      const old = same[i] ?? (rest.length >= others ? rest[n++] : undefined);
      return { id: old?.id ?? uid(), ...(it.k === undefined ? {} : { k: keepIds(old?.k, it.k) }), v: keepIds(old?.v, it.v) };
    }),
  };
}
function keepAll(was: readonly Coll[], now: Parsed): Binding[] {
  const old = new Map(was.map(v => [v.name, v]));
  // One that was renamed holds what one that is gone held.
  const gone = was.filter(v => !now.list.some(s => s.name === v.name));
  return now.list.map(s => {
    const v = toValue(s.node) as Coll;
    const i = old.has(s.name) ? -1 : gone.findIndex(g => canon(g) === canon(v));
    const from = old.get(s.name) ?? (i >= 0 ? gone.splice(i, 1)[0] : undefined);
    const { id, ...c } = keepIds(from, v) as Coll;
    return { id, name: s.name, ...c };
  });
}

// ---- writing ----

const WIDE = 88;
interface Style {
  lang: Lang;
  quote: string;
  /** One more level in. */
  tab: string;
  newline: string;
}
function styleOf(text: string, lang: Lang): Style {
  const single = text.split("'").length, double = text.split('"').length;
  const tab = /^(\t| {2,8})\S/m.exec(text)?.[1];
  return { lang, quote: lang === 'json' || (double > single && lang === 'py') ? '"' : single > double || lang === 'py' ? "'" : '"', tab: tab ?? (lang === 'py' ? '    ' : '  '), newline: /\r\n|\n|\r/.exec(text)?.[0] ?? '\n' };
}
function quoted(s: string, st: Style): string {
  if (st.lang === 'json') return JSON.stringify(s);
  // The other quotes where that saves a backslash.
  const q = s.includes(st.quote) && !s.includes(st.quote === '"' ? "'" : '"') ? (st.quote === '"' ? "'" : '"') : st.quote;
  const named: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t', '\\': '\\\\', [q]: `\\${q}` };
  // eslint-disable-next-line no-control-regex
  return q + s.replace(/[\\'"\u0000-\u001f\u007f-\u009f\u2028\u2029]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, c => (c === '"' || c === "'" ? (c === q ? named[q]! : c) : (named[c] ?? (c < '\u0100' ? `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}` : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)))) + q;
}
const IDENT = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;
function keyText(k: Value, st: Style, kind: Kind, ind: string): string {
  if (kind !== 'record') return print(k, st, ind);
  const s = String(k);
  return st.lang === 'py' || IDENT.test(s) ? s : quoted(s, st);
}
/** One Item as code. */
function itemText(it: Item, st: Style, kind: Kind, ind: string): string {
  const v = print(it.v, st, ind);
  if (it.k === undefined) return v;
  const k = keyText(it.k, st, kind, ind);
  if (kind === 'record' && st.lang === 'py') return `${k}=${v}`;
  return kind === 'dict' && st.lang === 'js' ? `[${k}, ${v}]` : `${k}: ${v}`;
}
function brackets(c: Coll, st: Style): [string, string] {
  const { lang } = st;
  switch (c.kind) {
    case 'list': return ['[', ']'];
    case 'tuple': return lang === 'py' ? ['(', ')'] : ['Object.freeze([', '])'];
    case 'set': return lang !== 'py' ? ['new Set([', '])'] : c.items.length ? ['{', '}'] : ['set(', ')'];
    case 'linked': return [`${lang === 'py' ? '' : 'new '}LinkedList(`, ')'];
    case 'dict': return lang === 'js' ? ['new Map([', '])'] : ['{', '}'];
    case 'record': return lang === 'py' ? [`${c.type}(`, ')'] : ['{', '}'];
  }
}
/** A value as code, broken over lines when it is long. `ind`: how far in its line is. */
function print(v: Value, st: Style, ind = ''): string {
  if (isCode(v)) return v.$code;
  if (typeof v === 'string') return quoted(v, st);
  // A whole number this big would be read as one whose last digits do not fit.
  if (typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v)) return v.toExponential();
  if (!isColl(v)) return st.lang === 'py' ? (v === null ? 'None' : v === true ? 'True' : v === false ? 'False' : String(v)) : String(v);
  const [open, close] = brackets(v, st);
  if (!v.items.length) return open + close;
  const inner = ind + st.tab;
  const pad = open === '{' && st.lang !== 'py' ? ' ' : '';
  // A list of Records reads best with one on each line.
  const rows = v.items.length > 1 && v.items.every(it => isColl(it.v) && it.v.items.length > 1 && (it.v.kind === 'record' || it.v.kind === 'dict'));
  const parts = v.items.map(it => itemText(it, st, v.kind, inner));
  const one = `${open}${pad}${parts.join(', ')}${v.kind === 'tuple' && st.lang === 'py' && parts.length === 1 ? ',' : ''}${pad}${close}`;
  if (!rows && !one.includes('\n') && ind.length + one.length <= WIDE) return one;
  return `${open}${st.newline}${parts.map(p => inner + p).join(`,${st.newline}`)}${st.lang === 'json' ? '' : ','}${st.newline}${ind}${close}`;
}

/** What a language can hold of these values: JSON has only lists and dicts, and a JavaScript object no type. */
function fit(v: Value, lang: Lang, from: Lang): Value {
  // Code means something only in its own language. A number that is too long is one in each.
  if (isCode(v)) return lang === from ? v : /^[+-]?\d+$/.test(v.$code) ? { $code: v.$code.replace(/^\+/, '') } : v.$code;
  if (!isColl(v)) return v;
  const kind: Kind = lang === 'json' ? (v.kind === 'dict' || v.kind === 'record' ? 'dict' : 'list') : v.kind === 'record' && !v.type && lang === 'py' ? 'dict' : v.kind;
  const { type: _, ...rest } = v;
  const named = (k: Value) => (typeof k === 'string' ? k : isColl(k) ? print(k, styleOf('', 'py')) : String(k));
  const seen = new Map<string, Item>();
  const items = v.items.map(it => ({ ...it, ...(it.k === undefined ? {} : { k: lang === 'json' || kind === 'record' ? named(it.k) : fit(it.k, lang, from) }), v: fit(it.v, lang, from) }));
  // 1 and "1" are one key in JSON.
  if (kind === 'dict') for (const it of items) seen.set(canon(it.k ?? null), it);
  return { ...rest, kind, ...(kind === 'record' && lang === 'py' && v.type ? { type: IDENT.test(v.type) ? v.type : 'Record' } : {}), items: kind === 'dict' ? [...seen.values()] : items };
}
const RESERVED: Record<Lang, RegExp> = {
  json: /^$/,
  py: /^(?:False|None|True|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield)$/,
  js: /^(?:arguments|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|enum|eval|export|extends|false|finally|for|function|if|implements|import|in|instanceof|interface|let|new|null|package|private|protected|public|return|static|super|switch|this|throw|true|try|typeof|var|void|while|with|yield)$/,
};
/** A name that the language takes. */
export function nameFor(name: string, lang: Lang): string {
  if (lang === 'json') return name;
  const s = name.replace(/[^\p{L}\p{N}_$]/gu, '_').replace(lang === 'py' ? /\$/g : /(?!)/g, '_').replace(/^(?=\p{N})/u, '_') || '_';
  return RESERVED[lang].test(s) ? `${s}_` : s;
}
/** The code besides the collections that uses this name: it does not follow when the collection gets another. */
export function usedElsewhere(d: { text: string; lang: Lang }, name: string): boolean {
  return d.lang !== 'json' && wordsIn(without(d.text, read(d.text, d.lang).list), d.lang).has(name);
}
const without = (text: string, list: readonly { from: number; to: number }[]) => [...list].reverse().reduce((t, s) => t.slice(0, s.from) + ' ' + t.slice(s.to), text);

const SAID = /(?<![\p{L}\p{N}_$]|(?<!\.\.)\.)[\p{L}_$][\p{L}\p{N}_$]*/gu;
const TOKENS = {
  py: /(?<![\p{L}\p{N}_])([rbuft]{0,2})("{3}|'{3})[^]*?\2|(?<![\p{L}\p{N}_])([rbuft]{0,2})(["'])(?:\\[^]|(?!\4)[^\\\r\n])*\4|#.*/giu,
  js: /"(?:\\[^]|[^"\\\r\n])*"|'(?:\\[^]|[^'\\\r\n])*'|`(?:\\[^]|[^`\\])*`|\/\/.*|\/\*[^]*?\*\//g,
};
/** The names that code says: not what is in comments and strings, except in strings that can hold code. */
function wordsIn(code: string, lang: 'py' | 'js'): Set<string> {
  const plain = code.replace(TOKENS[lang], s => (s[0] === '`' || /^[a-z]*[ft][a-z]*["']/i.test(s) ? ` ${s.replace(/^[a-z]+/i, '')} ` : ' '));
  return new Set([...plain.matchAll(SAID)].map(m => m[0]).filter(w => !RESERVED[lang].test(w) && !/^(?:set|dict|list|tuple|frozenset|int|float|str|len|range|Map|Set|Object|Array|Math|undefined)$/.test(w)));
}

// ---- the order of the file ----

/** Why a collection cannot stand somewhere else: `first` has to stay before `then`, or before (after) other code. */
export interface Stuck {
  first?: string;
  then?: string;
  /** Other code is in the way, and says this name. */
  word?: string;
}
/** The names a value is made from. */
function madeFrom(v: Value, lang: 'py' | 'js', out = new Set<string>()): Set<string> {
  if (isCode(v)) for (const w of wordsIn(v.$code, lang)) out.add(w);
  if (isColl(v)) {
    if (v.type) out.add(v.type);
    for (const it of v.items) {
      if (it.k !== undefined) madeFrom(it.k, lang, out);
      madeFrom(it.v, lang, out);
    }
  }
  return out;
}
const lf = (s: string) => s.replace(/\r\n?/g, '\n');
const endsBlank = (s: string) => /(?:^|\n)[ \t]*\n$/.test(lf(s));
const startsBlank = (s: string) => /^[ \t]*(?:\r\n|\n|\r)/.test(s);

/** Where the comment lines right above a place start. */
function commentsAbove(t: string, at: number, lang: 'py' | 'js'): number {
  for (;;) {
    const line = /(?:^|\r\n|\n|\r)([^\r\n]*)(?:\r\n|\n|\r)$/.exec(t.slice(0, at));
    if (!line) return at;
    const start = at - line[0].length + line[0].indexOf(line[1]!, /^[\r\n]/.test(line[0]) ? 1 : 0);
    if (lang === 'py' ? /^#(?!!|.*coding[:=])/.test(line[1]!) : /^[ \t]*\/\//.test(line[1]!)) at = start;
    else if (lang === 'js' && /\*\/[ \t]*$/.test(line[1]!)) {
      const open = t.lastIndexOf('/*', at), head = Math.max(t.lastIndexOf('\n', open), t.lastIndexOf('\r', open)) + 1;
      if (t.slice(head, open).trim()) return at;
      at = head;
    } else return at;
  }
}

/** The text with its collections in this order, each with its comments; or what is against it. */
export function reordered(text: string, lang: 'py' | 'js', names: readonly string[]): { text: string } | { stuck: Stuck } {
  const has = read(text, lang).list.map(s => s.name);
  if (has.length !== names.length || has.some(n => !names.includes(n))) return { stuck: {} };
  if (has.every((n, i) => n === names[i])) return { text };
  const newline = styleOf(text, lang).newline, bom = text.startsWith('\ufeff') ? '\ufeff' : '', whole = /[\r\n]$/.test(text);
  let stuck: Stuck | undefined;
  // Two that change places: either can be the one that moves, and other code may let only one of them.
  for (const last of [false, true]) {
    const stay = staying(names.map(n => has.indexOf(n)), last);
    let t = text.slice(bom.length) + (whole ? '' : newline);
    let no: Stuck | undefined;
    for (let i = 0; i < names.length && !no; i++) {
      if (stay.has(i)) continue;
      const next = names.findIndex((_, j) => j > i && stay.has(j));
      const r = moveOne(t, names[i]!, names[i - 1], names[next]);
      if (typeof r === 'string') t = r;
      else no = r;
    }
    if (!no) return { text: bom + (whole ? t : t.replace(/(?:\r\n|\n|\r)$/, '')) };
    stuck ??= no;
  }
  return { stuck: stuck! };

  function moveOne(t: string, name: string, prev: string | undefined, next: string | undefined): string | Stuck {
    const p = parse(t, lang);
    const line = (s: Statement) => s.from - /[ \t]*$/.exec(t.slice(0, s.from))![0].length;
    const above = new Map(p.list.map(s => [s, commentsAbove(t, line(s), lang)]));
    // A comment at the top is about the whole file, unless the others have one too.
    const top = p.list[0]!;
    if (!t.slice(0, above.get(top)).replace(/^#(?:!|.*coding[:=]).*$/gm, '').trim() && !p.list.some(s => s !== top && above.get(s)! < line(s))) above.set(top, line(top));
    const block = (n: string | undefined) => {
      const s = p.list.find(x => x.name === n);
      const tail = s && (lang === 'py' ? /^[ \t]*(?:#.*)?(?:\r\n|\n|\r|$)/ : /^[ \t]*(?:\/\/.*)?(?:\r\n|\n|\r|$)/).exec(t.slice(s.to));
      return s && tail && /(?:^|[\r\n])$/.test(t.slice(0, line(s))) ? { s, from: above.get(s)!, to: s.to + tail[0].length } : undefined;
    };
    const x = block(name);
    // It shares its line with something else.
    if (!x) return { word: name };
    const made = madeFrom(toValue(x.s.node), lang);
    let no: Stuck | undefined;
    for (const at of [block(prev)?.to, block(next)?.from]) {
      if (at === undefined || (at > x.from && at < x.to)) continue;
      const up = at <= x.from, [a, b] = up ? [at, x.from] : [x.to, at];
      const against = inTheWay(up, a, b);
      if (against) {
        no ??= against;
        continue;
      }
      const X = t.slice(x.from, x.to), M = t.slice(a, b), before = t.slice(0, up ? a : x.from), after = t.slice(up ? x.to : b);
      const long = /[\r\n]/.test(t.slice(x.s.from, x.s.to)), gap = (!x.from || endsBlank(t.slice(0, x.from))) && (!t.slice(x.to).trim() || startsBlank(t.slice(x.to)));
      if (up) {
        const [l, r] = close(M, after);
        return put(before, X, l + r, gap, long);
      }
      const [l, r] = close(before, M);
      return put(l + r, X, after, gap, long);
    }
    return no ?? { word: name };

    function inTheWay(up: boolean, a: number, b: number): Stuck | undefined {
      const passed = p.list.filter(s => s.from >= a && s.to <= b);
      for (const s of passed) {
        if (!up && madeFrom(toValue(s.node), lang).has(name)) return { first: name, then: s.name };
        if (up && made.has(s.name)) return { first: s.name, then: name };
      }
      const other = without(t.slice(a, b), passed.map(s => ({ from: s.from - a, to: s.to - a })));
      const said = wordsIn(other, lang), word = [...made].find(w => said.has(w));
      if (word) return { word };
      // Code above that says the name, such as a function, does not mind; code that gives it a value does.
      const n = name.replace(/\$/g, '\\$');
      if (said.has(name) && (!up || new RegExp(`(?<![\\p{L}\\p{N}_$.])(?:${n}[ \\t]*(?::[^=\\n]*)?=(?!=)|(?:def|class|import|as|for|function|let|const|var)[ \\t]+${n}(?![\\p{L}\\p{N}_$]))`, 'u').test(other))) return { word: name };
      return undefined;
    }
  }
  /** What is left where something was taken out: one empty line, not two. */
  function close(l: string, r: string): [string, string] {
    if ((!l || endsBlank(l)) && startsBlank(r)) return [l, r.replace(/^[ \t]*(?:\r\n|\n|\r)/, '')];
    return !r.trim() && endsBlank(l) ? [l.replace(/[ \t]*(?:\r\n|\n|\r)$/, ''), r] : [l, r];
  }
  /** `x` between the two, on its own if it is long or was on its own, else with what is next to it. */
  function put(l: string, x: string, r: string, gap: boolean, long: boolean): string {
    const one = endsBlank(l), two = startsBlank(r);
    const blank = long || (one && (two || /^[ \t]*(?:#|\/[/*])/.test(r))) || (gap && (one || two || !l || !r.trim()));
    return l + (l && blank && !endsBlank(l) ? newline : '') + x + (r.trim() && blank && !startsBlank(r) ? newline : '') + r;
  }
}
/** The most that can stay where they are, when `order` is what comes next to each other. */
function staying(order: readonly number[], last: boolean): Set<number> {
  const best: { n: number; from: number }[] = [];
  order.forEach((v, i) => {
    let b = { n: 1, from: -1 };
    for (let j = 0; j < i; j++) if (order[j]! < v && best[j]!.n + 1 > b.n) b = { n: best[j]!.n + 1, from: j };
    best.push(b);
  });
  const long = best.map(b => b.n), most = Math.max(...long), out = new Set<number>();
  for (let i = last ? long.lastIndexOf(most) : long.indexOf(most); i >= 0; i = best[i]!.from) out.add(i);
  return out;
}

/** Names that the language takes, each once, and values that it can hold. */
function fitAll(vars: readonly Coll[], lang: Lang, from: Lang): Binding[] {
  const taken = new Set<string>();
  return vars.map(v => {
    let name = nameFor(v.name ?? 'data', lang);
    const base = name;
    for (let n = 2; taken.has(name); n++) name = `${base}${n}`;
    taken.add(name);
    return { ...(fit(v, lang, from) as Coll), name };
  });
}

/** Names the code uses that have to be something, for the file to run. */
function definitions(vars: readonly Coll[], text: string, st: Style): string {
  if (st.lang === 'json') return '';
  const types = new Set<string>();
  const walk = (v: Value | undefined) => {
    if (!isColl(v)) return;
    if (v.kind === 'linked') types.add('LinkedList');
    if (v.kind === 'record' && v.type) types.add(v.type);
    v.items.forEach(it => (walk(it.k), walk(it.v)));
  };
  vars.forEach(walk);
  const esc = (s: string) => s.replace(/\$/g, '\\$');
  const has = (s: string) => new RegExp(`^[^\\S\\n]*(?:export\\s+)?(?:class\\s+${esc(s)}(?![\\p{L}\\p{N}_$])|(?:from|import)\\b.*(?<![\\p{L}\\p{N}_$])${esc(s)}(?![\\p{L}\\p{N}_$])|${esc(s)}\\s*=)`, 'mu').test(text);
  const list = [...types].filter(t => !has(t));
  if (!list.length) return '';
  const records = list.filter(t => t !== 'LinkedList' || st.lang === 'js');
  if (st.lang === 'js') return records.includes('LinkedList') ? 'class LinkedList {\n  constructor(...values) {\n    this.values = values;\n  }\n}\n\n'.replace(/\n/g, st.newline) : '';
  const out = [
    ...(records.length && !has('SimpleNamespace') ? ['from types import SimpleNamespace\n'] : []),
    ...records.map(t => `class ${t}(SimpleNamespace):\n    pass\n`),
    ...(list.includes('LinkedList') ? ['class LinkedList(list):\n    def __init__(self, *values):\n        super().__init__(values)\n'] : []),
  ];
  return `${out.join('\n\n')}\n\n`.replace(/\n/g, st.newline);
}

/** New text for values alone. */
export function write(vars: readonly Coll[], lang: Lang, like = ''): string {
  const st = styleOf(like, lang);
  if (!vars.length) return '';
  if (lang === 'json') return `${rootText(vars, st)}${st.newline}`;
  return definitions(vars, '', st) + vars.map((v, i) => (i ? between(vars[i - 1]!, v, st) : '') + statement(v, st)).join('') + st.newline;
}
const rootText = (vars: readonly Coll[], st: Style) => `{${st.newline}${vars.map(v => `${st.tab}${quoted(v.name!, st)}: ${print(v, st, st.tab)}`).join(`,${st.newline}`)}${st.newline}}`;
const statement = (v: Coll, st: Style) => (st.lang === 'py' ? `${v.name} = ${print(v, st)}` : `const ${v.name} = ${print(v, st)};`);
const between = (a: Coll, b: Coll, st: Style) => st.newline.repeat([a, b].some(v => statement(v, st).includes('\n') || statement(v, st).includes('\r')) ? 2 : 1);

const SPACES = /^[ \t\r\n]*$/;
const BREAK = /^[ \t]*(?:\r|\n)/;

/** One Item of brackets that are written again: what it was, or nothing for a new one. */
interface Piece {
  old?: Entry;
  text: string;
}
/** Brackets with these Items in them, each with the spaces and comments it had. */
function rebuild(t: string, n: Node, pieces: Piece[], ind: string, st: Style): string {
  const old = n.items!, first = t.slice(old[0]!.start, old[0]!.from);
  const own = (e: Entry) => t.slice(e.start, e.from);
  const second = old[1] && own(old[1]);
  const rest = second !== undefined && SPACES.test(second) ? second : /[\r\n]/.test(first) ? (/[ \t]*$/.exec(first)![0] ? `${st.newline}${/[ \t]*$/.exec(first)![0]}` : `${st.newline}${ind}${st.tab}`) : ' ';
  const kept = new Set(pieces.map(p => p.old));
  // A comment before an Item that goes may be about more than that one.
  const carry = new Map<Entry | undefined, string>();
  let held = '';
  for (const e of old) {
    if (kept.has(e)) (held && carry.set(e, held), (held = ''));
    else if (!SPACES.test(own(e))) held = held + own(e).trimEnd();
  }
  const comment = st.lang === 'py' ? '#' : '//';
  let out = '', open = false;
  pieces.forEach((p, i) => {
    const e = p.old;
    let lead = e ? own(e) : '';
    if (!e || SPACES.test(lead)) lead = i ? (e && e !== old[0] ? lead : rest) : SPACES.test(first) ? first : '';
    lead = (e && carry.get(e) ? carry.get(e)! + (BREAK.test(lead) ? '' : st.newline + ind + st.tab) : '') + lead;
    // After a comment to the end of the line, the next thing goes on the next one.
    if (open && !BREAK.test(lead)) lead = st.newline + ind + st.tab + lead.trimStart();
    const last = i === pieces.length - 1;
    const comma = !last || old.at(-1)!.comma || (n.kind === 'tuple' && st.lang === 'py' && pieces.length === 1);
    const after = e ? t.slice(e.to, e.end) : '';
    const at = e?.comma ? commaAt(t, e, st.lang) - e.to : 0;
    const mid = e?.comma ? after.slice(0, at) : '', trail = e?.comma ? after.slice(at + 1) : after;
    out += lead + p.text + mid + (comma ? ',' : '') + trail;
    open = trail.includes(comment) || (mid.includes(comment) && !/[\r\n]\s*$/.test(mid));
  });
  let tail = held + t.slice(old.at(-1)!.end, n.close);
  if (open && !BREAK.test(tail)) tail = st.newline + ind + tail.trimStart();
  return out + (pieces.length || !SPACES.test(tail) ? tail : '');
}
/** Where the comma after an Item is: past spaces and comments. */
function commaAt(t: string, e: Entry, lang: Lang): number {
  const r = new Reader(t, lang);
  r.at = e.to;
  r.space();
  return r.at;
}
/** How far in the line is that a place is on. */
const indentAt = (t: string, at: number) => /^[ \t]*/.exec(t.slice(Math.max(t.lastIndexOf('\n', at - 1), t.lastIndexOf('\r', at - 1)) + 1, at))![0];

/** The code of a value that was `old` and is `now`, with as much of what was there as still holds. */
function patch(t: string, n: Node, old: Value, now: Value, st: Style): string {
  const was = t.slice(n.from, n.to);
  if (canon(old) === canon(now)) return was;
  const ind = indentAt(t, n.from);
  if (!isColl(old) || !isColl(now) || old.kind !== now.kind || old.type !== now.type || !n.items?.length || n.open === undefined || n.items.length !== old.items.length) return print(now, st, ind);
  // Without its Items `{}` is a dict, and a pair of brackets around one Item alone is not a Tuple.
  if (!now.items.length && now.kind === 'set' && t[n.open - 1] === '{') return print(now, st, ind);
  const at = new Map(old.items.map((it, i) => [it.id, i]));
  const inner = /[\r\n]/.test(t.slice(n.items[0]!.start, n.items[0]!.from)) ? indentAt(t, n.items[0]!.from) : ind;
  const taken = new Set<number>();
  const pieces = now.items.map((it): Piece => {
    const i = at.get(it.id), e = i === undefined || taken.has(i) ? undefined : n.items![i]!;
    const renamed = e && canon(old.items[i!]!.k ?? null) !== canon(it.k ?? null);
    if (!e || (renamed && (!e.k || it.k === undefined))) return { text: itemText(it, st, now.kind, inner) };
    taken.add(i!);
    // A key with another name: only that is written again.
    const lead = renamed ? t.slice(e.from, e.k!.from) + keyText(it.k!, st, now.kind, inner) + t.slice(e.k!.to, e.v.from) : t.slice(e.from, e.v.from);
    return { old: e, text: lead + patch(t, e.v, old.items[i!]!.v, it.v, st) + t.slice(e.v.to, e.to) };
  });
  return t.slice(n.from, n.open) + rebuild(t, n, pieces, ind, st) + t.slice(n.close, n.to);
}

/** The text with other values: `was` is what it holds now, as `read` found it. Undefined if that cannot be done. */
export function rewrite(text: string, was: readonly Coll[], now: readonly Coll[], lang: Lang): string | undefined {
  const p = read(text, lang);
  const want = canonAll(now);
  const ok = (t: string) => {
    const q = parse(t, lang);
    return canonAll(q.list.map(s => ({ ...(toValue(s.node) as Coll), name: s.name }))) === want ? t : undefined;
  };
  const st = styleOf(text, lang);
  const old = new Map(was.map(v => [v.name, v]));
  if (p.list.length !== was.length || p.list.some(s => !old.has(s.name))) return undefined;
  const value = (s: Statement, v: Coll, all: boolean) => (all && canon(old.get(s.name)) !== canon(v) ? print(v, st, indentAt(text, s.node.from)) : patch(text, s.node, old.get(s.name)!, v, st));
  // A collection that has another name now is still the one it was, by its id.
  const to = new Map<string | undefined, Coll>();
  const ids = new Map(now.map(v => [v.id, v]));
  for (const v of was) {
    const w = now.find(x => x.name === v.name) ?? ids.get(v.id);
    if (w && (w.name === v.name || !old.has(w.name))) to.set(v.name, w);
  }
  const from = new Map([...to].map(([name, v]) => [v, name]));
  const nameIn = (head: string, a: string, b: string) => head.replace(new RegExp(`(?<![\\p{L}\\p{N}_$])${a.replace(/\$/g, '\\$')}(?![\\p{L}\\p{N}_$])`, 'u'), () => b);
  for (const all of [false, true]) {
    const made = lang === 'json' ? json(all) : code(all);
    // Its values, and then the order they are in.
    const r = made === undefined || lang === 'json' ? undefined : reordered(made, lang, now.map(v => v.name!));
    if (r && 'stuck' in r && (r.stuck.first || r.stuck.word)) return undefined;
    const t = r && 'text' in r ? r.text : made;
    const good = t === undefined ? undefined : ok(t);
    if (good !== undefined) return good;
  }
  // Nothing in it but the values: then it can be written anew.
  return p.more || (lang === 'json' && !p.root && p.list.length && (now.length > 1 || (now[0] && now[0].name !== p.list[0]!.name))) ? undefined : ok(write(now, lang, text));

  function json(all: boolean): string | undefined {
    if (p.problem) return undefined;
    if (!p.root) {
      // One list, or an object that is not only collections.
      const [s] = p.list;
      if (!s) return now.length ? write(now, lang, text) : text;
      const v = to.get(s.name);
      if (now.length > 1) return undefined;
      return v ? text.slice(0, s.node.from) + value(s, v, all) + text.slice(s.node.to) : '';
    }
    const { root } = p;
    if (!root.items!.length || !now.length) return text.slice(0, root.from) + (now.length ? rootText(now, st) : '{}') + text.slice(root.to);
    const ind = indentAt(text, root.items![0]!.from);
    const pieces = now.map((v): Piece => {
      const i = p.list.findIndex(s => s.name === from.get(v)), e = root.items![i];
      if (!e) return { text: `${quoted(v.name!, st)}: ${print(v, st, ind)}` };
      const lead = from.get(v) === v.name ? text.slice(e.from, e.v.from) : quoted(v.name!, st) + text.slice(e.k!.to, e.v.from);
      return { old: e, text: lead + value(p.list[i]!, v, all) };
    });
    return text.slice(0, root.open) + rebuild(text, root, pieces, indentAt(text, root.from), st) + text.slice(root.close);
  }
  function code(all: boolean): string {
    let t = text;
    for (const s of [...p.list].reverse()) {
      const v = to.get(s.name);
      if (v) t = t.slice(0, s.from) + (v.name === s.name ? t.slice(s.from, s.node.from) : nameIn(t.slice(s.from, s.node.from), s.name, v.name!)) + value(s, v, all) + t.slice(s.node.to);
      else {
        // The whole line with the comment after it, if nothing else is on it, and one of the empty lines it was between.
        const before = t.slice(0, s.from), after = t.slice(s.to);
        const line = (lang === 'py' ? /^[ \t]*(?:#[^\r\n]*)?(?:\r\n|\n|\r|$)/ : /^[ \t]*(?:\/\/[^\r\n]*)?(?:\r\n|\n|\r|$)/).exec(after);
        if (line && /(?:^|[\r\n])$/.test(before)) {
          const cut = after.slice(line[0].length);
          t = before + (/(?:^|\r\n\r\n|\n\n|\r\r)$/.test(before) ? cut.replace(/^(?:\r\n|\n|\r)/, '') : cut);
        } else t = before + after;
      }
    }
    const added = now.filter(v => !from.has(v));
    if (added.length) {
      const bare = !t.trim();
      if (bare) t = t.startsWith('\ufeff') ? '\ufeff' : '';
      const gap = bare ? '' : /(?:\r\n|\n|\r)$/.test(t) ? '' : st.newline;
      const blank = !bare && (/(?:\r\n\r\n|\n\n|\r\r)$/.test(t) ? false : added.some(v => /[\r\n]/.test(statement(v, st))) || !p.list.length || /[\r\n]/.test(text.slice(p.list.at(-1)!.from, p.list.at(-1)!.to)));
      t += gap + (blank ? st.newline : '') + added.map((v, i) => (i ? between(added[i - 1]!, v, st) : '') + statement(v, st)).join('') + st.newline;
    }
    const defs = definitions(now, t, st);
    if (defs) {
      // Before the first value that could use them.
      const at = parse(t, lang).list[0]?.from ?? 0;
      t = t.slice(0, at) + defs + t.slice(at);
    }
    return t;
  }
}

// ---- the Document ----

/**
 * A Data Document's data. `text` is its file. `vars` is what `text` holds, kept beside it so that each Item keeps its
 * id. `beside`: what the code has no place for, which goes in a small file of its own.
 */
export interface Data {
  text: string;
  lang: Lang;
  vars: Binding[];
  /** Collections open as a card of their own, by id. Not in the file. */
  pins: string[];
  beside?: Beside;
}

/** `schemas`: the settings of the graphs. Whatever else is there, such as the user's own properties, is kept. */
export type Beside = { schemas?: Record<string, Json>; [more: string]: Json | undefined };
/** What goes beside the text: nothing, if there is nothing to say. */
export const besideOf = (was: Beside | undefined, schemas: Record<string, Json>): { beside?: Beside } => {
  const { schemas: _, ...more } = was ?? {}, all = { ...more, ...(Object.keys(schemas).length ? { schemas } : {}) };
  return Object.keys(all).length ? { beside: all } : {};
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const cleanValue = (v: unknown): Value => {
  if (isColl(v)) {
    const { id, kind, type, items } = v;
    return { id: typeof id === 'string' && id ? id : uid(), kind, ...(type ? { type } : {}), items: items.map(it => ({ id: it.id || uid(), ...(it.k === undefined ? {} : { k: cleanValue(it.k) }), v: cleanValue(it.v) })) };
  }
  return isCode(v) ? { $code: v.$code } : typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? v : null;
};
const cleanVars = (v: unknown): Binding[] =>
  (Array.isArray(v) ? v : []).filter(isColl).map(c => {
    const { id, ...rest } = cleanValue(c) as Coll;
    return { id, name: c.name ?? 'data', ...rest };
  });

/** A key that a dict has twice, as it is shown. Only the last of them would be kept. */
function twiceIn(list: readonly Coll[]): string | undefined {
  for (const c of list) {
    const seen = new Set<string>();
    for (const it of c.items) {
      const k = canon(it.k ?? null);
      if ((c.kind === 'dict' || c.kind === 'record') && (seen.size === seen.add(k).size)) return isColl(it.k) || isCode(it.k) ? 'like that' : `“${String(it.k)}”`;
      const inside = isColl(it.v) ? twiceIn([it.v]) : undefined;
      if (inside) return inside;
    }
  }
  return undefined;
}

export type ValueType = 'number' | 'text' | 'boolean' | 'none' | Kind;
/** The values with one of them, a Collection's or an Item's by its id, as another type. It says the same as far as it can. */
export function ofType(vars: readonly Binding[], id: string, type: ValueType): Binding[] {
  const to = (v: Value): Value => {
    if (isCode(v)) throw new Error('only the program knows that value');
    if (isColl(v)) {
      if (!['list', 'tuple', 'set', 'linked'].includes(v.kind) || !['list', 'tuple', 'set', 'linked'].includes(type)) throw new Error(`a ${v.kind} cannot become a ${type}`);
      if (type !== 'set') return { ...v, kind: type as Kind };
      const inside = v.items.find(it => isColl(it.v) && it.v.kind !== 'tuple');
      if (inside) throw new Error(`a set cannot hold a ${(inside.v as Coll).kind}`);
      const seen = new Set<string>();
      return { ...v, kind: 'set', items: v.items.filter(it => seen.size !== seen.add(canon(it.v)).size) };
    }
    const text = v === null ? '' : String(v);
    switch (type) {
      case 'number': return v === true ? 1 : text.trim() && Number.isFinite(Number(text)) ? Number(text) : 0;
      case 'text': return text;
      case 'boolean': return typeof v === 'string' ? !!v.trim() && !/^(false|no|off|0)$/i.test(v.trim()) : !!v;
      case 'none': return null;
      case 'list':
      case 'dict': return { id: uid(), kind: type, items: [] };
      default: throw new Error(`a single value cannot become a ${type}`);
    }
  };
  let done = false;
  const walk = <T extends Coll>(c: T): T => {
    if (c.id === id) return (done = true), to(c) as T;
    let any = false;
    const items = c.items.map(it => {
      const v: Value = it.id === id ? ((done = true), to(it.v)) : isColl(it.v) ? walk(it.v) : it.v;
      if (v !== it.v) any = true;
      return v === it.v ? it : { ...it, v };
    });
    return any ? { ...c, items } : c;
  };
  const out = vars.map(walk);
  if (!done) throw new Error('that value is not there any more');
  return out;
}

/** Graph settings name the Bindings they are about: they follow when those get other names. */
function renameSchemas(schemas: Record<string, Json>, names: Map<string, string>): Record<string, Json> {
  if ([...names].every(([a, b]) => a === b)) return schemas;
  const to = (n: unknown) => (typeof n === 'string' ? (names.get(n) ?? n) : n) as Json;
  return Object.fromEntries(
    Object.entries(schemas).map(([key, s]) => {
      if (!isObj(s) || !isObj(s.bind)) return [key, s];
      const { progress, bind } = s;
      const b = { ...bind, nodes: to(bind.nodes), connections: to(bind.connections) };
      return [`${String(b.nodes)}|${String(b.connections)}`, { ...s, bind: b, ...(isObj(progress) ? { progress: { ...progress, bind: to(progress.bind) } } : {}) } as Json];
    }),
  );
}

/** A node of a graph that gets another key keeps its connections: what says the old key says the new one. */
function followKeys(was: readonly Coll[], now: Binding[], schemas: Record<string, Json>): Binding[] {
  let out = now;
  for (const s of Object.values(schemas)) {
    if (!isObj(s) || !isObj(s.bind)) continue;
    const { nodes, connections, key, from, to } = s.bind, progress = isObj(s.progress) ? s.progress.bind : undefined;
    const before = was.find(v => v.name === nodes), after = before && out.find(v => v.id === before.id);
    if (!before || !after) continue;
    const field = (v: Value, k: unknown) => (isColl(v) ? v.items.find(x => x.k === k)?.v : undefined);
    const keyOf = (it: Item) => (typeof key === 'string' ? field(it.v, key) : it.k);
    const old = new Map(before.items.map(it => [it.id, keyOf(it)]));
    const still = new Set(after.items.map(keyOf));
    const renamed = new Map<unknown, Value>();
    for (const it of after.items) {
      const a = old.get(it.id), b = keyOf(it);
      if (a !== undefined && a !== null && b !== undefined && !isColl(a) && !isColl(b) && a !== b && !still.has(a)) renamed.set(a, b);
    }
    if (!renamed.size) continue;
    const swap = (v: Value): Value => (renamed.has(v) ? renamed.get(v)! : v);
    const all = (v: Value): Value => (isColl(v) ? { ...v, items: v.items.map(it => ({ ...it, v: swap(it.v) })) } : v);
    const id = (name: unknown) => was.find(v => v.name === name)?.id;
    const edges = id(connections), done = id(progress);
    out = out.map(v => {
      if (v.id === edges)
        return { ...v, items: v.items.map(it => (isColl(it.v) ? { ...it, v: { ...it.v, items: it.v.items.map(x => (x.k === from || x.k === to ? { ...x, v: swap(x.v) } : x.k === 'requires' ? { ...x, v: all(x.v) } : x)) } } : it)) };
      return v.id === done ? (all(v) as Binding) : v;
    });
  }
  return out;
}

/** Values in another language, and what was lost on the way. */
export function translated(d: Data, lang: Lang): { data: Data; lost: string[] } {
  const p = read(d.text, d.lang), vars = fitAll(d.vars, lang, d.lang);
  const lost: string[] = [];
  if (p.more) lost.push('comments and other code');
  let sets = 0, codes = 0;
  const walk = (a: Value, b: Value) => {
    if (isCode(a) && !isCode(b)) codes++;
    if (!isColl(a) || !isColl(b)) return;
    if (a.kind !== b.kind && !(a.kind === 'record' && b.kind === 'dict')) sets++;
    b.items.forEach((it, i) => a.items[i] && walk(a.items[i]!.v, it.v));
  };
  d.vars.forEach((v, i) => walk(v, vars[i]!));
  if (codes) lost.push(`${codes} ${codes === 1 ? 'value that is code (now the text of it)' : 'values that are code (now the text of them)'}`);
  if (sets) lost.push(`the kind of ${sets === 1 ? '1 collection (now a list)' : `${sets} collections (now lists)`}`);
  const schemas = renameSchemas(d.beside?.schemas ?? {}, new Map(d.vars.map((v, i) => [v.name, vars[i]!.name])));
  const text = write(vars, lang);
  return { data: { text, lang, vars: keepAll(vars, read(text, lang)), pins: d.pins, ...besideOf(d.beside, schemas) }, lost };
}
/** The file is its values, and the definitions the app wrote for them. */
const onlyValues = (d: Data) => {
  const text = d.text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'), own = definitions(d.vars, '', styleOf('', d.lang));
  const p = read(own && text.startsWith(own) ? text.slice(own.length) : text, d.lang);
  return !p.problem && !p.more;
};

/**
 * Make the text and the values of a Document agree: whichever changed, the other follows. Returns `raw` itself if they
 * do already. `name`: the Document's, whose ending says the language.
 */
export function settle(raw: Json, o: { was?: Json; name: string }): Json {
  const given: Record<string, unknown> = isObj(raw) ? raw : {};
  const was = isObj(o.was) ? (o.was as unknown as Partial<Data>) : undefined;
  const lang = langOf(o.name);
  const schemas = isObj(given.beside) && isObj(given.beside.schemas) ? given.beside.schemas : isObj(given.schemas) ? given.schemas : {};
  const own = isObj(given.beside) ? (given.beside as Beside) : undefined;
  const beside = besideOf(own, schemas as Record<string, Json>);
  const pins = Array.isArray(given.pins) ? (given.pins as string[]) : [];
  const done = (text: string, vars: Binding[], more: object = beside): Json => ({ text, lang, vars, pins, ...more }) as unknown as Json;
  // Graph settings go with a collection that gets another name, however it got it.
  const follow = (now: Binding[]) => {
    const names = new Map(cleanVars(was?.vars).map(v => [v.id, v.name]));
    const to = new Map(now.flatMap(v => (names.has(v.id) ? [[names.get(v.id)!, v.name] as const] : [])));
    return besideOf(own, renameSchemas(schemas as Record<string, Json>, to));
  };
  // Saved before its file was code, or made from values: the text is yet to come.
  if (typeof given.text !== 'string') {
    const vars = cleanVars(given.vars);
    const fits = fitAll(vars, lang, 'py'), text = write(fits, lang);
    const renamed = renameSchemas(schemas as Record<string, Json>, new Map(vars.map((v, i) => [v.name, fits[i]!.name])));
    return done(text, keepAll(fits, read(text, lang)), besideOf(own, renamed));
  }
  const { text } = given;
  const vars = cleanVars(given.vars);
  const from = given.lang === 'py' || given.lang === 'json' || given.lang === 'js' ? given.lang : lang;
  if (from !== lang) {
    // Another ending. What can come along does; a program stays the text it is, under its new name.
    const d: Data = { text, lang: from, vars, pins, ...beside };
    const to = vars.length && onlyValues(d) ? translated(d, lang) : undefined;
    if (to && !d.vars.some(hasCode)) return to.data as unknown as Json;
    return done(text, keepAll(vars, read(text, lang)));
  }
  if (was && was.text === text && canonAll(cleanVars(was.vars)) !== canonAll(vars)) {
    const twice = twiceIn(vars);
    if (twice && !twiceIn(cleanVars(was.vars))) throw new Error(`there is already a key ${twice}`);
    // What the text holds now is what the old values say.
    const wanted = fitAll(followKeys(cleanVars(was.vars), vars, schemas as Record<string, Json>), lang, lang);
    const next = rewrite(text, cleanVars(was.vars), wanted, lang);
    if (next === undefined) throw new Error(lang === 'json' ? (read(text, lang).problem ? 'there is a mistake in the file' : 'this JSON file is one value, with no place beside it') : 'the file has no place for that');
    return done(next, keepAll(wanted, read(next, lang)), follow(wanted));
  }
  const p = read(text, lang);
  const holds = p.list.map(s => ({ ...(toValue(s.node) as Coll), name: s.name }));
  if (canonAll(holds) === canonAll(vars) && given.lang === lang && !('schemas' in given) && vars.every((v, i) => v.id === (given.vars as Coll[])[i]?.id)) return raw;
  const now = keepAll(was?.vars ? cleanVars(was.vars) : vars, p);
  return done(text, now, follow(now));
}

/** One typed value, such as `[1, 2]` or `{'hp': 9}`; undefined if it is not one. */
export function readValue(text: string, lang: Lang): Value | undefined {
  const r = new Reader(text, lang);
  try {
    r.space();
    const n = r.value();
    r.space();
    const v = toValue(n);
    return r.at < text.length || hasCode(v) ? undefined : fresh(v);
  } catch (e) {
    if (e instanceof No) return undefined;
    throw e;
  }
}
const hasCode = (v: Value): boolean => isCode(v) || (isColl(v) && v.items.some(it => hasCode(it.v)));

/** Where an Item, or a collection, stands in the text. */
export function placeOf(d: Data, id: string): { from: number; to: number } | undefined {
  const walk = (n: Node, c: Coll): { from: number; to: number } | undefined => {
    for (const [i, it] of c.items.entries()) {
      const e = n.items?.[i];
      if (!e) return undefined;
      if (it.id === id) return { from: e.from, to: e.to };
      if (!isColl(it.v) || !e.v.kind) continue;
      if (it.v.id === id) return { from: e.v.from, to: e.v.to };
      const f = walk(e.v, it.v);
      if (f) return f;
    }
    return undefined;
  };
  const p = read(d.text, d.lang);
  for (const [i, v] of d.vars.entries()) {
    const s = p.list[i];
    if (!s) return undefined;
    if (v.id === id) return { from: s.from, to: s.to };
    const f = walk(s.node, v);
    if (f) return f;
  }
  return undefined;
}

/** The innermost Item at a place in the text: the inverse of `placeOf`. */
export function itemAt(d: Data, at: number): string | undefined {
  const has = (n: { from: number; to: number }) => n.from <= at && at <= n.to;
  const walk = (n: Node, c: Coll): string | undefined => {
    for (const [i, it] of c.items.entries()) {
      const e = n.items?.[i];
      if (!e || !has(e)) continue;
      return (isColl(it.v) && e.v.kind && has(e.v) ? (walk(e.v, it.v) ?? it.v.id) : undefined) ?? it.id;
    }
    return undefined;
  };
  const p = read(d.text, d.lang);
  for (const [i, v] of d.vars.entries()) {
    const s = p.list[i];
    if (s && has(s)) return walk(s.node, v) ?? v.id;
  }
  return undefined;
}

// ---- Items copied, pasted and removed ----

/** What was copied: a Collection with its name, or a value, with its key if it has one. */
export interface Copied {
  /** The Collection it was in, by id, and its place there: where a paste goes when nothing is selected, as after Cut. */
  from?: { id: string; at: number };
  name?: string;
  k?: Value;
  v: Value;
}
interface Spot {
  /** Where the Item is in: none for a Collection of its own. */
  parent?: Coll;
  item?: Item;
  coll?: Coll;
  /** The Collection of its own that it is in. */
  top: Binding;
}
function spots(vars: readonly Binding[]): Map<string, Spot> {
  const out = new Map<string, Spot>();
  const walk = (c: Coll, top: Binding) => {
    for (const item of c.items) {
      const at: Spot = { parent: c, item, top, ...(isColl(item.v) ? { coll: item.v } : {}) };
      out.set(item.id, at);
      // A Collection in an Item can be selected itself, as its card or its heading: it is the same thing.
      if (isColl(item.v)) out.set(item.v.id, at), walk(item.v, top);
    }
  };
  for (const v of vars) out.set(v.id, { coll: v, top: v }), walk(v, v);
  return out;
}

export function copied(d: Data, ids: readonly string[]): { data: Copied[]; text: string } | undefined {
  const all = spots(d.vars), want = new Set(ids), data: Copied[] = [], had = new Set<Item | Coll>();
  const inside = (c: Coll): boolean => c.items.some(it => had.has(it) || (isColl(it.v) && inside(it.v)));
  // In the order they are in; what is in something copied comes with it.
  for (const [id, s] of all) {
    const own = s.item ?? s.coll!;
    if (!want.has(id) || had.has(own)) continue;
    if ([...had].some(h => (c => c && (c === s.parent || within(c, s.parent)))(isColl(h) ? h : isColl((h as Item).v) ? ((h as Item).v as Coll) : undefined))) continue;
    if (s.coll && inside(s.coll)) continue;
    had.add(own);
    if (s.item) data.push({ from: { id: s.parent!.id, at: s.parent!.items.indexOf(s.item) }, ...(s.item.k === undefined ? {} : { k: s.item.k }), v: s.item.v });
    else {
      const { name, ...v } = s.coll as Binding;
      data.push({ name, v });
    }
  }
  return data.length ? { data, text: copiedText(data, d) } : undefined;
}
const within = (c: Coll, x: Coll | undefined): boolean => !!x && c.items.some(it => isColl(it.v) && (it.v === x || within(it.v, x)));

/** As it would be written in this file, so it can go in a program. One plain word is only that word. */
function copiedText(list: readonly Copied[], d: Data): string {
  const st = styleOf(d.text, d.lang), [one] = list;
  if (list.length === 1 && one!.name === undefined && one!.k === undefined && typeof one!.v === 'string') return one!.v;
  if (list.every(c => c.name !== undefined)) return d.lang === 'json' ? rootText(list.map(c => ({ ...(c.v as Coll), name: c.name! })), st) : list.map(c => statement({ ...(c.v as Coll), name: c.name! }, st)).join(st.newline);
  const keyed = list.every(c => c.k !== undefined);
  return list.map(c => (keyed ? itemText({ id: '', k: c.k!, v: c.v }, st, 'dict', '') : print(c.v, st))).join(', ');
}

/**
 * What pasted text holds: collections with names, values, or lines of plain words, as a spreadsheet's column is.
 * `placed`: it goes in a collection, so an object of JSON is a value there and not a file of its own.
 */
export function fromText(raw: string, lang: Lang, placed = false): Copied[] {
  const text = lf(raw).trim(), langs = [lang, ...(['py', 'json', 'js'] as const).filter(l => l !== lang)];
  if (!text || text.length > MOST) return [];
  for (const l of langs) {
    if (placed && l === 'json') continue;
    const p = read(text, l);
    if (!p.problem && !p.more && p.list.length) return p.list.map(s => ({ name: s.name, v: fresh(toValue(s.node)) }));
  }
  for (const l of langs) {
    const v = readValue(`[${text}]`, l);
    if (isColl(v) && v.items.length) return v.items.map(it => ({ v: it.v }));
    const k = readValue(`{${text}}`, l);
    if (isColl(k) && k.items.length && k.items.every(it => it.k !== undefined)) return k.items.map(it => ({ k: it.k!, v: it.v }));
  }
  const cell = (s: string): Value => {
    const v = readValue(s.trim(), lang);
    return v === undefined || isColl(v) ? s.trim() : v;
  };
  return text.split('\n').filter(l => l.trim()).map(l => ({ v: l.includes('\t') ? { id: uid(), kind: 'list', items: l.split('\t').map(c => ({ id: uid(), v: cell(c) })) } : cell(l) }));
}

/** Another like it that is not taken: 4 after 3, sun2 after sun. */
function freeKey(k: Value, taken: ReadonlySet<string>, all: readonly Value[]): Value {
  if (!taken.has(canon(k))) return k;
  if (typeof k === 'number') return Math.max(...all.filter(x => typeof x === 'number')) + 1;
  const base = (isColl(k) || isCode(k) ? 'key' : String(k)).replace(/\d+$/, '') || 'key';
  let n = 2;
  while (taken.has(canon(base + n))) n++;
  return base + n;
}
const fieldOf = (v: Value, k: Value) => (isColl(v) ? v.items.find(it => it.k === k) : undefined);
/** The field that tells the records of a list apart: what its graph goes by, or an `id` that each has its own of. */
function keyField(c: Coll, top: Binding, schemas: Record<string, Json>): string | undefined {
  for (const s of Object.values(schemas)) if (c === top && isObj(s) && isObj(s.bind) && s.bind.nodes === top.name && typeof s.bind.key === 'string') return s.bind.key;
  const ids = c.items.map(it => fieldOf(it.v, 'id')?.v);
  return ids.length && ids.every(v => v !== undefined) && new Set(ids.map(canon)).size === ids.length ? 'id' : undefined;
}

/**
 * Put values in: into the Collection `at`, or after the Item `at`. Those with names, and any if there is no `at`, become
 * collections of their own, after the others. Returns the ids of what came in.
 */
export function pasted(d: Data, list: readonly Copied[], at?: string): { vars: Binding[]; items: string[] } {
  if (!list.length) throw new Error('there is nothing on the clipboard to paste');
  const vars = structuredClone(d.vars), ids: string[] = [];
  const all = spots(vars), back = at === undefined ? list[0]!.from : undefined;
  const spot = at !== undefined ? all.get(at) : undefined, home = back && all.get(back.id)?.coll;
  const values = list.filter(c => c.name === undefined || !isColl(c.v));
  const own = list.filter(c => c.name !== undefined && isColl(c.v)) as (Copied & { v: Coll })[];
  // A Collection in a Collection is an Item too: a paste goes after it, as it does for any other.
  const into = (spot && (spot.parent ?? spot.coll)) ?? home;
  if (values.length && into) {
    if (into.kind === 'tuple') throw new Error('a tuple cannot be changed');
    if (into.type) throw new Error(`the fields of ${into.type} are set by its class`);
    const keyed = into.kind === 'dict' || into.kind === 'record', key = into.kind === 'list' || into.kind === 'linked' ? keyField(into, (spot ?? all.get(into.id))!.top, d.beside?.schemas ?? {}) : undefined;
    let i = home ? Math.min(back!.at, home.items.length) : spot!.item ? into.items.indexOf(spot!.item) + 1 : into.items.length;
    for (const c of values) {
      const item: Item = { id: uid(), v: fresh(c.v) };
      if (keyed) {
        const keys = into.items.map(it => it.k ?? null), k = c.k ?? (into.kind === 'dict' ? 'key' : 'field');
        item.k = fresh(freeKey(into.kind === 'record' ? (typeof k === 'string' ? k : String(isColl(k) || isCode(k) ? 'field' : k)) : k, new Set(keys.map(canon)), keys));
      } else if (into.kind === 'set') {
        if (isColl(item.v) && item.v.kind !== 'tuple') throw new Error(`a set cannot hold a ${item.v.kind}`);
        if (into.items.some(it => canon(it.v) === canon(item.v))) continue;
      } else if (key !== undefined) {
        const f = fieldOf(item.v, key), all = into.items.map(it => fieldOf(it.v, key)?.v ?? null);
        if (f) f.v = freeKey(f.v, new Set(all.map(canon)), all);
      }
      into.items.splice(i++, 0, item);
      ids.push(item.id);
    }
    if (!ids.length && !own.length) throw new Error('the set has that already');
  } else if (values.length) {
    // Nowhere to go: a collection of their own.
    if (values.every(c => isColl(c.v))) own.push(...values.map(c => ({ name: typeof c.k === 'string' ? c.k : 'data', v: c.v as Coll })));
    else own.push({ name: 'data', v: values.every(c => c.k !== undefined) ? { id: '', kind: 'dict', items: values.map(c => ({ id: '', k: c.k!, v: c.v })) } : { id: '', kind: 'list', items: values.map(c => ({ id: '', v: c.v })) } });
  }
  for (const c of own) {
    const names = new Set(vars.map(v => v.name)), name = nameFor(c.name!, d.lang);
    const { id, ...v } = fresh(c.v) as Coll, taken = new Set([...names].map(canon));
    vars.push({ id, ...v, name: String(freeKey(name, taken, [])) });
    ids.push(id);
  }
  return { vars, items: ids };
}

/** Without these Items. A node of a graph takes its connections along, as Delete in the Graph does. */
export function removed(d: Data, ids: readonly string[]): Pick<Data, 'vars'> & { schemas: Record<string, Json> } {
  let vars = structuredClone(d.vars), schemas = d.beside?.schemas ?? {};
  const all = spots(vars);
  for (const id of ids) {
    const s = all.get(id);
    if (!s) continue;
    if (!s.item) {
      vars = vars.filter(v => v !== s.coll);
      // Graph settings about it go too.
      schemas = Object.fromEntries(Object.entries(schemas).filter(([, x]) => !(isObj(x) && isObj(x.bind) && (x.bind.nodes === s.top.name || x.bind.connections === s.top.name))));
      continue;
    }
    const from = s.parent!, item = s.item;
    if (from.kind === 'tuple') throw new Error('a tuple cannot be changed');
    if (from.type) throw new Error(`the fields of ${from.type} are set by its class`);
    from.items = from.items.filter(it => it !== item);
    if (from !== s.top) continue;
    for (const x of Object.values(schemas)) {
      if (!isObj(x) || !isObj(x.bind) || x.bind.nodes !== s.top.name) continue;
      const { connections, key, from: a, to: b } = x.bind, gone = typeof key === 'string' ? fieldOf(item.v, key)?.v : item.k;
      if (gone === undefined) continue;
      const is = (v: Value | undefined) => v !== undefined && canon(v) === canon(gone);
      const edges = vars.find(v => v.name === connections), done = isObj(x.progress) ? vars.find(v => v.name === (x.progress as { bind?: unknown }).bind) : undefined;
      if (edges) {
        edges.items = edges.items.filter(it => !is(fieldOf(it.v, a as Value)?.v) && !is(fieldOf(it.v, b as Value)?.v));
        for (const it of edges.items) (r => r && isColl(r.v) && (r.v.items = r.v.items.filter(y => !is(y.v))))(fieldOf(it.v, 'requires'));
      }
      if (done) done.items = done.items.filter(it => !is(it.v));
    }
  }
  return { vars, schemas };
}
