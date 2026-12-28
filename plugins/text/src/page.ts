/**
 * A Markdown file as a Rich Text: what the Text Editor shows formatted, and how an edit there goes back in the file. The
 * file stays the user's: only the blocks that say something else are written again, and in those only the words that
 * changed, so the signs, the line breaks and everything else that was typed there stay as they are.
 *
 * What Markdown is read from here is the text as it is shown (text.ts), without a byte order mark and with \n only.
 */
import { DOMParser as BlockParser, type Node as PMNode } from 'prosemirror-model';
import type { Token } from 'markdown-it';
import { SETTINGS, Writer, attribute, blocksOf, codeHtml, markdownToHtml, reader } from './formats';
import { FRONT, HTML, headings, schema } from './model';

/** A block of the file: the lines it is on, and what it is in the Rich Text. */
export interface Piece { from: number; to: number; nodes: readonly PMNode[] }
export interface Page { doc: PMNode; pieces: readonly Piece[] }

// ---- pictures: a path beside the file is the reference of an attachment ----

/** The reference of a picture by its address in the file; undefined if it is somewhere else, such as on the web. */
function besideRef(address: string): string | undefined {
  if (!address || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(address)) return undefined;
  try {
    return `attachment:${decodeURIComponent(address)}`;
  } catch {
    return `attachment:${address}`;
  }
}
function pictures(dom: Document) {
  for (const img of dom.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '', ref = besideRef(src);
    img.setAttribute(ref ? 'data-attachment' : 'data-src', ref ?? src);
  }
}

// ---- HTML in the file ----

/** HTML that is something in a Rich Text too, by its attributes. Any other stays as it is written. */
const KNOWN: Record<string, string[]> = {
  a: ['href'], img: ['src', 'alt', 'width'], br: [], b: [], strong: [], i: [], em: [], u: [], s: [], strike: [], del: [], code: [],
  p: [], h1: [], h2: [], h3: [], h4: [], h5: [], h6: [], hr: [], ul: [], ol: ['start'], li: [], blockquote: [], table: [], thead: [], tbody: [], tr: [], td: ['align'], th: ['align'],
};
const known = (el: Element) => {
  const has = KNOWN[el.nodeName.toLowerCase()];
  return !!has && [...el.attributes].every(a => has.includes(a.name)) && (el.nodeName !== 'A' || el.hasAttribute('href')) && !/\D/.test(el.getAttribute('width') ?? '');
};
const parser = () => new DOMParser().parseFromString('', 'text/html');

const md = reader();
md.core.ruler.push('html-in-text', state => {
  for (const t of state.tokens) {
    const open: { tag: string; raw: boolean }[] = [];
    for (const c of t.children ?? []) {
      if (c.type !== 'html_inline') continue;
      const end = /^<\/([a-z][a-z0-9-]*)/i.exec(c.content)?.[1]?.toLowerCase();
      if (end) {
        const i = open.map(o => o.tag).lastIndexOf(end);
        c.meta = { raw: i < 0 || open.splice(i)[0]!.raw };
        continue;
      }
      const dom = parser();
      dom.body.innerHTML = c.content;
      const el = dom.body.firstElementChild, raw = !el || !known(el);
      c.meta = { raw };
      if (el && !/^(IMG|BR|HR)$/.test(el.nodeName)) open.push({ tag: el.nodeName.toLowerCase(), raw });
    }
  }
});
md.renderer.rules.html_inline = (tokens, i) => (tokens[i]!.meta?.raw ? `<span data-html="${attribute(tokens[i]!.content)}"></span>` : tokens[i]!.content);
/** A block of HTML: what it means, if a Rich Text has all of that, else the HTML itself. */
md.renderer.rules.html_block = (tokens, i) => {
  const html = tokens[i]!.content, dom = parser();
  dom.body.innerHTML = html;
  const loose = [...dom.body.childNodes].some(n => n.nodeType === 8 || (n.nodeType === 3 && /\S/.test(n.textContent!)));
  return !loose && dom.body.children.length && [...dom.body.querySelectorAll('*')].every(known) ? html : codeHtml(html.trimEnd(), HTML);
};

// ---- reading ----

/** What a block of HTML text is: most of a file is the same as before when it is read again. */
const read = new Map<string, readonly PMNode[]>();
function nodesOf(html: string): readonly PMNode[] {
  let out = read.get(html);
  if (!out) {
    const dom = new DOMParser().parseFromString(html, 'text/html');
    pictures(dom);
    out = blocksOf(dom).children;
    if (read.size > 4000) read.clear();
    read.set(html, out);
  }
  return out;
}

const docOf = (nodes: readonly PMNode[]) => schema.node('doc', null, nodes.length ? [...nodes] : [schema.node('paragraph')]);
let last: { text: string; page: Page }[] = [];
/** A file's text as a Rich Text, with the lines each block is on. The last few are kept. */
export function pageOf(text: string): Page {
  const had = last.find(x => x.text === text);
  if (had) return had.page;
  const front = SETTINGS.exec(text), lines = text.split('\n');
  const skip = front ? front[0].replace(/\n$/, '').split('\n').length : 0;
  const pieces: Piece[] = front ? [{ from: 0, to: skip, nodes: nodesOf(codeHtml(front[1]!, FRONT)) }] : [];
  const env = {}, tokens = md.parse(front ? lines.slice(skip).join('\n') : text, env);
  for (let i = 0; i < tokens.length; i++) {
    const start = i;
    if (tokens[i]!.nesting === 1) while (tokens[i]!.level !== 0 || tokens[i]!.nesting !== -1) i++;
    const [from, end] = tokens[start]!.map!;
    let to = end;
    // The map of a list goes on over the empty lines after it.
    while (to > from + 1 && !lines[skip + to - 1]?.trim()) to--;
    const nodes = nodesOf(md.renderer.render(tokens.slice(start, i + 1) as Token[], md.options, env));
    if (nodes.length) pieces.push({ from: skip + from, to: skip + to, nodes: blank(nodes) ? [] : nodes });
  }
  const page = { doc: docOf(pieces.flatMap(p => p.nodes)), pieces: pieces.filter(p => p.nodes.length) };
  last = [{ text, page }, ...last].slice(0, 6);
  return page;
}
const blank = (n: readonly PMNode[]) => n.length === 1 && unseen(n[0]!);

/** The same to read only: also what HTML says that spans several blocks, or has a look of its own. */
export function previewOf(text: string): PMNode {
  const dom = new DOMParser().parseFromString(markdownToHtml(text), 'text/html');
  pictures(dom);
  return blocksOf(dom);
}

// ---- writing ----

/** A paragraph with nothing to see: Markdown has none. Only a Rich Text being edited has it, until something is written there. */
export const unseen = (n: PMNode) => n.type.name === 'paragraph' && n.children.every(c => c.type.name === 'break' || (c.isText && !c.marks.some(m => m.type.name === 'code') && !c.text!.trim()));
const seen = (doc: PMNode) => doc.children.filter(n => !unseen(n));
const same = (a: readonly PMNode[], b: readonly PMNode[]) => a.length === b.length && a.every((n, i) => n.eq(b[i]!));

/** A Rich Text as the text of a file. */
export const fileOf = (doc: PMNode): string => {
  const out = new Writer({ file: true, even: true }).serialize(docOf(seen(doc)), { tightLists: true }).trimEnd();
  return out ? `${out}\n` : '';
};
/** Blocks as they are written, from a list of them: what is before one says which sign its list gets. */
const written = (nodes: readonly PMNode[], o: { bullet?: string; even?: boolean }) => new Writer({ file: true, ...o }).serialize(docOf(nodes), { tightLists: true }).trimEnd();

/**
 * Where two lists have different things: take `a[from, to)` out, and put `b[start, end)` there. Each part of `a` that has
 * as many in `b` goes by pairs. The shortest way from one to the other (Myers), as far as `most` steps.
 */
function differ<T>(a: readonly T[], b: readonly T[], eq: (x: T, y: T) => boolean, most = 600): { from: number; to: number; start: number; end: number }[] {
  let s = 0, e = 0;
  while (s < a.length && s < b.length && eq(a[s]!, b[s]!)) s++;
  while (e < a.length - s && e < b.length - s && eq(a[a.length - 1 - e]!, b[b.length - 1 - e]!)) e++;
  const n = a.length - s - e, m = b.length - s - e;
  if (!n && !m) return [];
  const whole = [{ from: s, to: s + n, start: s, end: s + m }];
  if (!n || !m) return whole;
  const trace: Int32Array[] = [];
  let v = new Int32Array(2 * most + 3).fill(-1), found = -1;
  const o = most + 1;
  v[o + 1] = 0;
  for (let d = 0; d <= most && found < 0; d++) {
    trace.push(v.slice(o - d - 1, o + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[o + k - 1]! < v[o + k + 1]!) ? v[o + k + 1]! : v[o + k - 1]! + 1;
      while (x < n && x - k < m && x - k >= 0 && eq(a[s + x]!, b[s + x - k]!)) x++;
      v[o + k] = x;
      if (x >= n && x - k >= m) { found = d; break; }
    }
  }
  if (found < 0) return whole;
  // Back from the end: every step is one thing taken out or put in.
  const steps: { x: number; y: number; out: boolean }[] = [];
  let x = n, y = m;
  for (let d = found; d > 0; d--) {
    const row = trace[d]!, at = (k: number) => row[k + d + 1] ?? -1, k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1)), before = down ? k + 1 : k - 1;
    const px = at(before), py = px - before;
    steps.push({ x: px, y: py, out: !down });
    x = px;
    y = py;
  }
  const out: { from: number; to: number; start: number; end: number }[] = [];
  for (const t of steps.reverse()) {
    const p = out.at(-1), from = s + t.x, start = s + t.y;
    if (p && p.to === from && p.end === start) t.out ? p.to++ : p.end++;
    else out.push({ from, to: from + (t.out ? 1 : 0), start, end: start + (t.out ? 0 : 1) });
  }
  return out;
}

/** The words, the spaces and the signs of a text. */
const wordsOf = (t: string) => t.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];
/** The same word, or a space where the other has one or more: also at the end of a line, but not where a block ends. */
const sameWord = (x: string, y: string) => x === y || (/^\s/.test(x) && /^\s/.test(y) && !/\n\s*\n/.test(x) === !/\n\s*\n/.test(y));

/**
 * What was typed in the file, after an edit: `source` is its text for something that is written as `was`, which is `now`
 * after the edit. Only what differs between those two is changed in it. Undefined if there is no telling where that is.
 */
export function carry(source: string, was: string, now: string): string | undefined {
  if (source === was) return now;
  const a = wordsOf(was), b = wordsOf(now), s = wordsOf(source);
  const change = differ(a, b, (x, y) => x === y);
  if (!change.length) return source;
  /** For each word of `was`, which one of the source it is. */
  const at: (number | undefined)[] = [];
  let i = 0, k = 0;
  for (const h of [...differ(a, s, sameWord), { from: a.length, to: a.length, start: s.length, end: s.length }]) {
    while (i < h.from) at[i++] = k++;
    while (i < h.to) at[i++] = undefined;
    k = h.end;
  }
  let out = '', done = 0;
  for (const c of change) {
    const size = c.to - c.from, own = at.slice(c.from, c.to);
    let before = c.from ? at[c.from - 1] : -1, after = c.to < a.length ? at[c.to] : s.length;
    // The words themselves, if they are there one after another; else what is between the same two neighbours as in `was`.
    if (size && own.every((x, i) => x !== undefined && x === own[0]! + i)) [before, after] = [own[0]! - 1, own[0]! + size];
    // Something new goes with the word before it, where other signs follow in the file.
    else if (!size && before !== undefined) after = before + 1;
    else if (!size && after !== undefined) before = after - 1;
    if (before === undefined || after === undefined || before + 1 < done || after - before - 1 !== size) return undefined;
    out += s.slice(done, before + 1).join('') + b.slice(c.start, c.end).join('');
    done = after;
  }
  return out + s.slice(done).join('');
}

const isList = (n: PMNode | undefined) => n?.type.name === 'bullets';
/** Two lists of one kind in a row: only another sign keeps them apart. */
const twoLists = (a: PMNode | undefined, b: PMNode | undefined) => !!a && !!b && a.type === b.type && /^(bullets|numbers)$/.test(a.type.name);
/** Blocks that come after a list like the first of them, whose sign is `sign`. */
function writtenAfter(nodes: readonly PMNode[], sign: string | undefined): string {
  const { item, paragraph } = schema.nodes, before = nodes[0]!.type.create(null, item!.create(null, paragraph!.create(null, schema.text('x'))));
  return written([before, ...nodes], { even: true, bullet: sign ?? '-' }).replace(/^.*\n+/, '');
}
/**
 * The text of the file after it was edited as a Rich Text. Blocks that say the same stay as they are, and what is no block,
 * such as the address of a link further down, does too.
 */
export function rewrite(text: string, now: PMNode): string {
  const page = pageOf(text), want = seen(now), had = page.pieces.flatMap(p => p.nodes);
  if (same(had, want)) return text;
  if (!had.length) return text.trim() ? `${text.trimEnd()}\n\n${fileOf(now)}` : fileOf(now);
  // What the file can say of it: a space at the end of a line, for one, is lost.
  const said = pageOf(fileOf(now)).pieces.flatMap(p => p.nodes);
  if (same(had, said)) return text;
  const lines = text.split('\n');
  /** Which piece each block is of. */
  const of = page.pieces.flatMap((p, i) => p.nodes.map(() => i)), first = page.pieces.map((_, i) => of.indexOf(i));
  let hunks = differ(had, want, (x, y) => x.eq(y)).flatMap(h => (h.to - h.from === h.end - h.start ? Array.from({ length: h.to - h.from }, (_, i) => ({ from: h.from + i, to: h.from + i + 1, start: h.start + i, end: h.start + i + 1 })) : [h]));
  // A piece that is several blocks is written as a whole.
  const wide: typeof hunks = [];
  for (const h of hunks) {
    if (h.to > h.from) {
      const a = first[of[h.from]!]!, b = page.pieces[of[h.to - 1]!]!, end = first[of[h.to - 1]!]! + b.nodes.length;
      h.start -= h.from - a;
      h.end += end - h.to;
      h.from = a;
      h.to = end;
    }
    const p = wide.at(-1);
    if (p && h.from < p.to) {
      p.end = Math.max(p.end, h.end);
      p.to = Math.max(p.to, h.to);
    } else wide.push(h);
  }
  hunks = wide;
  // What stood between two lists is gone: the second one is written with another sign.
  for (const h of hunks) {
    if (h.end > h.start || h.to >= had.length || !twoLists(want[h.start - 1], want[h.end])) continue;
    const size = page.pieces[of[h.to]!]!.nodes.length;
    h.to += size;
    h.end += size;
  }

  const make = (way: 'carry' | 'write' | 'other') => {
    const out = [...lines];
    for (const h of [...hunks].reverse()) {
      const old = had.slice(h.from, h.to), next = want.slice(h.start, h.end);
      const p = h.to > h.from ? page.pieces[of[h.from]!]! : undefined, q = h.to > h.from ? page.pieces[of[h.to - 1]!]! : undefined;
      if (!p || !q) {
        // Between two blocks, or at one of the ends.
        const prev = h.from ? page.pieces[of[h.from - 1]!]! : undefined, at = prev ? prev.to : page.pieces[0]!.from;
        const near = isList(next.at(-1)) && isList(want[h.end]) ? otherThan(lines, page.pieces[of[h.from]!]) : undefined;
        const body = (twoLists(want[h.start - 1], next[0]) ? writtenAfter(next, signIn(lines, prev)) : written(next, { even: true, ...(near ? { bullet: near } : {}) })).split('\n');
        out.splice(at, 0, ...(prev ? [''] : []), ...body, ...((prev ? out[at]?.trim() : true) ? [''] : []));
        continue;
      }
      const source = lines.slice(p.from, q.to).join('\n');
      if (!next.length) {
        // With the empty lines after it, or before it at the end.
        let from = p.from, to = q.to;
        const kept = notes(lines, page, of[h.from]!, of[h.to - 1]!);
        while (to < lines.length - 1 && !lines[to]!.trim()) to++;
        if (to >= lines.length - 1 && !lines[to]?.trim()) while (from > 0 && !lines[from - 1]!.trim()) from--;
        const apart = from > 0 && !!lines[from - 1]!.trim() && !!lines[to]?.trim();
        out.splice(from, to - from, ...(apart ? [''] : []), ...(kept.length ? [...kept, ''] : []));
        continue;
      }
      const own = signOf(source), bullet = way === 'other' ? (own === '*' ? '-' : '*') : own;
      const o = { ...(bullet ? { bullet } : {}) };
      const table = old.length === 1 && old[0]!.type.name === 'table', grid = table && new Set(source.split('\n').map(l => l.trimEnd().length)).size === 1;
      // A heading with a line of signs under it, instead of some before it.
      const under = old.length === 1 && old[0]!.type.name === 'heading' ? /\n[ \t]*(?:=+|-+)[ \t]*$/.exec(source) : null;
      const bare = (t: string) => (under ? t.replace(/^#+ /, '') : t), sameLevel = !under || (next.length === 1 && next[0]!.hasMarkup(old[0]!.type, old[0]!.attrs));
      const carried = way === 'carry' && !grid && sameLevel ? carry(under ? source.slice(0, under.index) : source, bare(written(old, o)), bare(written(next, o))) : undefined;
      const typed = carried === undefined ? undefined : carried + (under?.[0] ?? '');
      const before = way !== 'carry' && twoLists(want[h.start - 1], next[0]);
      const body = (typed ?? (before ? writtenAfter(next, signIn(lines, page.pieces[of[h.from - 1]!])) : written(next, { ...o, even: true }))).split('\n');
      const kept = notes(lines, page, of[h.from]!, of[h.to - 1]!).filter(l => !body.includes(l));
      if (kept.length) body.push('', ...kept);
      // A block that is another kind now, or more of them, needs its distance from what is right beside it.
      const like = old.length === 1 && next.length === 1 && old[0]!.type === next[0]!.type;
      if (!like && p.from && lines[p.from - 1]!.trim()) body.unshift('');
      if (!like && lines[q.to]?.trim()) body.push('');
      out.splice(p.from, q.to - p.from, ...body);
    }
    const t = out.join('\n');
    return !t.trim() ? '' : text.endsWith('\n') || !t.endsWith('\n') ? t : t.replace(/\n+$/, '');
  };
  const tries = (['carry', 'write', 'other'] as const).map(way => () => make(way));
  let best: string | undefined;
  for (const t of tries) {
    const out = t();
    if (same(pageOf(out).pieces.flatMap(p => p.nodes), said)) return out;
    best ??= out;
  }
  return make('write') ?? best;
}
/** The first sign of a bulleted list in a text. */
const signOf = (t: string) => /^\s*(?:>\s*)*([-*+])\s/m.exec(t)?.[1];
const signIn = (lines: string[], p: Piece | undefined) => p && signOf(lines.slice(p.from, p.to).join('\n'));
const otherThan = (lines: string[], p: Piece | undefined) => (signIn(lines, p) === '-' ? '*' : '-');
/** What stands between the pieces from one to another and is none of them: where links go to. */
const notes = (lines: string[], page: Page, from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => lines.slice(page.pieces[from + i]!.to, page.pieces[from + i + 1]!.from)).flat().filter(l => l.trim());

// ---- places ----

/** Where a block of the Rich Text, by its Item's id, is in the text. */
export function placeOf(text: string, item: string): { from: number; to: number } | undefined {
  const [, n] = /^\/content\/(\d+)/.exec(item) ?? [], page = pageOf(text);
  if (n === undefined) return undefined;
  let i = 0;
  const p = page.pieces.find(x => (i += x.nodes.length) > Number(n));
  if (!p) return undefined;
  const lines = text.split('\n'), start = lines.slice(0, p.from).reduce((s, l) => s + l.length + 1, 0);
  const head = page.doc.maybeChild(Number(n))?.type.name === 'heading' && item === `/content/${n}`;
  const whole = lines.slice(p.from, head ? p.from + 1 : p.to).join('\n');
  return { from: start, to: start + whole.length };
}
/** The heading of the section a place in the text is in. */
export function sectionAt(text: string, at: number): string | undefined {
  const line = text.slice(0, at).split('\n').length - 1, page = pageOf(text);
  let n = 0, out: string | undefined;
  const heads = new Set(headings(page.doc.toJSON()).map(h => h.item));
  for (const p of page.pieces) {
    if (p.from > line) break;
    for (let i = 0; i < p.nodes.length; i++) if (heads.has(`/content/${n + i}`)) out = `/content/${n + i}`;
    n += p.nodes.length;
  }
  return out;
}

/** The same thing in another version of a Rich Text: one with an empty paragraph more, or as a preview. */
export function sameItem(item: string, from: PMNode, to: PMNode): string | undefined {
  if (from === to || from.eq(to)) return item;
  const list = (doc: PMNode) => {
    const out: { item: string; node: PMNode }[] = [];
    const walk = (n: PMNode, at: string) => n.forEach((c, _, i) => { out.push({ item: `${at}/content/${i}`, node: c }); if (!c.isLeaf) walk(c, `${at}/content/${i}`); });
    walk(doc, '');
    return out;
  };
  const a = list(from), here = a.find(x => x.item === item);
  if (!here) return undefined;
  const alike = (x: { node: PMNode }) => x.node.type === here.node.type;
  const mine = a.filter(alike).filter(x => x.node.eq(here.node)).indexOf(here), b = list(to).filter(alike);
  return b.filter(x => x.node.eq(here.node))[mine]?.item ?? b[a.filter(alike).indexOf(here)]?.item;
}
