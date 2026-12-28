/**
 * What a Rich Text Document holds and how it can change, without an editor: `{ content: [block, …] }`, where the blocks are
 * ProseMirror's JSON for this schema (docs/format.md §3). The names here are the ones in the files.
 */
import type { Json, OutlineItem, PropertyPanel } from '@chimerikal/plugin-api';
import { Fragment, Schema, type Attrs, type Node as PMNode } from 'prosemirror-model';
import { lift, setBlockType, wrapIn } from 'prosemirror-commands';
import { liftListItem, wrapInList } from 'prosemirror-schema-list';
import { EditorState, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { liftTarget, type Step } from 'prosemirror-transform';

/** An address a link may have: the web, mail, telephone, or a place relative to the Document. Never code. */
export function safeHref(href: unknown): string | undefined {
  // Browsers skip control characters and spaces inside a scheme, so look at it without them.
  const h = typeof href === 'string' ? href.trim() : '';
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(h.replace(/[\u0000-\u0020]/g, ''))?.[1]?.toLowerCase();
  return h && (!scheme || ['http', 'https', 'mailto', 'tel'].includes(scheme)) ? h : undefined;
}

/** The pictures' references are the host's (`attachment:…`); one from the web, which a Markdown file may have, is never fetched. */
export const isAttachment = (src: unknown): src is string => typeof src === 'string' && src.startsWith('attachment:');
/** A picture's width in pixels, or null for its own size. */
const widthOf = (w: unknown) => (Number(w) >= 1 ? Math.min(Math.round(Number(w)), 10000) : null);

/** Each paragraph finds its own direction from its text. */
const auto = { dir: 'auto' };
const levels = [1, 2, 3, 4, 5, 6];
/** Code that is not in a language: HTML of a Markdown file, as it is there, and the settings some apps put first in one. */
export const HTML = '<>', FRONT = '---';
const ALIGNS = ['left', 'center', 'right'];
const simple = (tag: string, ...others: string[]) => ({ parseDOM: [tag, ...others].map(t => ({ tag: t })), toDOM: () => [tag, 0] as const });

export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', auto, 0] },
    heading: {
      group: 'block', content: 'inline*', defining: true, attrs: { level: { default: 1, validate: 'number' } },
      parseDOM: levels.map(level => ({ tag: `h${level}`, attrs: { level } })),
      toDOM: n => [`h${levels.includes(n.attrs.level) ? n.attrs.level : 6}`, auto, 0],
    },
    codeblock: {
      group: 'block', content: 'text*', marks: '', code: true, defining: true, attrs: { language: { default: '', validate: 'string' } },
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full', getAttrs: el => ({ language: el.getAttribute('data-language') ?? /(?:^|\s)lang(?:uage)?-(\S+)/.exec(el.querySelector('code')?.className ?? '')?.[1] ?? '' }) }],
      toDOM: n => ['pre', n.attrs.language ? { 'data-language': n.attrs.language } : {}, ['code', 0]],
    },
    quote: { group: 'block', content: 'block+', defining: true, ...simple('blockquote') },
    bullets: { group: 'block', content: 'item+', ...simple('ul') },
    numbers: {
      group: 'block', content: 'item+', attrs: { start: { default: 1, validate: 'number' } },
      parseDOM: [{ tag: 'ol', getAttrs: el => ({ start: Math.max(0, (el as HTMLOListElement).start ?? 1) }) }],
      toDOM: n => ['ol', n.attrs.start === 1 ? {} : { start: n.attrs.start }, 0],
    },
    item: { content: 'paragraph block*', defining: true, parseDOM: [{ tag: 'li' }], toDOM: () => ['li', auto, 0] },
    // The first row is the head: what the columns are.
    table: { group: 'block', content: 'row+', isolating: true, parseDOM: [{ tag: 'table' }], toDOM: () => ['table', ['tbody', 0]] },
    row: { content: 'cell+', parseDOM: [{ tag: 'tr' }], toDOM: () => ['tr', 0] },
    cell: {
      content: 'inline*', isolating: true, attrs: { align: { default: null, validate: 'string|null' } },
      parseDOM: ['td', 'th'].map(tag => ({ tag, getAttrs: el => (a => ({ align: ALIGNS.includes(a) ? a : null }))((el as HTMLElement).style.textAlign || (el.getAttribute('align') ?? '').toLowerCase()) })),
      toDOM: n => ['td', { ...auto, ...(ALIGNS.includes(n.attrs.align) ? { style: `text-align:${n.attrs.align}` } : {}) }, 0],
    },
    rule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
    image: {
      group: 'inline', inline: true, draggable: true,
      attrs: { src: { validate: 'string' }, alt: { default: '', validate: 'string' }, width: { default: null, validate: 'number|null' } },
      parseDOM: [{ tag: 'img[data-attachment]', getAttrs: el => {
        const src = el.getAttribute('data-attachment');
        return isAttachment(src) ? { src, alt: el.getAttribute('alt') ?? '', width: widthOf(el.getAttribute('width')) } : false;
      } }, { tag: 'img[data-src]', getAttrs: el => ({ src: el.getAttribute('data-src')!, alt: el.getAttribute('alt') ?? '', width: widthOf(el.getAttribute('width')) }) }],
      toDOM: n => ['img', { [isAttachment(n.attrs.src) ? 'data-attachment' : 'data-src']: n.attrs.src, alt: n.attrs.alt, ...(n.attrs.width ? { width: n.attrs.width } : {}) }],
    },
    text: { group: 'inline' },
    // A sign of HTML in the text of a Markdown file that means nothing here, such as <kbd>: it stays as it is.
    html: { group: 'inline', inline: true, atom: true, attrs: { html: { validate: 'string' } }, parseDOM: [{ tag: 'span[data-html]', getAttrs: el => ({ html: el.getAttribute('data-html') }) }], toDOM: n => ['span', { class: 'fl-html', 'data-html': n.attrs.html }, n.attrs.html], leafText: () => '' },
    break: { group: 'inline', inline: true, selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'], leafText: () => '\n' },
  },
  marks: {
    link: {
      inclusive: false, attrs: { href: { validate: 'string' } },
      parseDOM: [{ tag: 'a[href]', getAttrs: el => { const href = safeHref((el as HTMLElement).getAttribute('href')); return href ? { href } : false; } }],
      toDOM: m => { const href = safeHref(m.attrs.href); return ['a', href ? { href, title: href, rel: 'noopener noreferrer' } : {}, 0]; },
    },
    bold: { ...simple('strong', 'b'), parseDOM: [{ tag: 'strong' }, { tag: 'b' }, { style: 'font-weight=bold' }, { style: 'font-weight', getAttrs: v => /^[6-9]00$/.test(v as string) && null }] },
    italic: { ...simple('em', 'i'), parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }] },
    underline: { ...simple('u'), parseDOM: [{ tag: 'u' }, { style: 'text-decoration=underline' }, { style: 'text-decoration-line=underline' }] },
    strike: { ...simple('s', 'strike', 'del'), parseDOM: [{ tag: 's' }, { tag: 'strike' }, { tag: 'del' }, { style: 'text-decoration=line-through' }, { style: 'text-decoration-line=line-through' }] },
    code: { code: true, ...simple('code') },
  },
});
const N = schema.nodes, M = schema.marks;

export type MarkName = keyof typeof MARKS;
export const MARKS = { bold: 'Bold', italic: 'Italic', underline: 'Underline', strike: 'Strikethrough', code: 'Code', link: 'Link' };
/** What a paragraph can be. */
export type StyleName = keyof typeof STYLES;
export const STYLES = { paragraph: 'Paragraph', heading1: 'Heading 1', heading2: 'Heading 2', heading3: 'Heading 3', codeblock: 'Code block' };
/** What paragraphs can be in. */
export type WrapName = keyof typeof WRAPS;
export const WRAPS = { bullets: 'Bulleted list', numbers: 'Numbered list', quote: 'Quote' };

export type Blocks = Json[];
export const emptyRich = (): Json => ({ content: [{ type: 'paragraph' }] });

/** A Document's data as a ProseMirror document. Throws, saying what is wrong, when it does not fit the schema. */
export function parse(data: Json | undefined): PMNode {
  const content = (data as { content?: unknown } | null | undefined)?.content;
  if (!Array.isArray(content)) throw new Error('it has no list of blocks');
  const doc = schema.nodeFromJSON({ type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] });
  doc.check();
  return doc;
}

/** What a file may leave out: for each type, the attributes that have a default. */
const DEFAULTS = new Map(Object.entries(schema.spec.nodes.toObject() as Record<string, { attrs?: Record<string, { default?: Json }> }>).flatMap(([type, { attrs }]) => {
  const own = Object.entries(attrs ?? {}).flatMap(([k, a]) => (a.default === undefined ? [] : [[k, a.default] as const]));
  return own.length ? [[type, own] as const] : [];
}));
/** The data with what a file left out filled in, so that a Field for it has a place. Blocks that were there before (`was`) have been seen to. */
export function settle(data: Json, { was }: { was?: Json }): Json {
  const listOf = (d: unknown) => (d as { content?: unknown } | null | undefined)?.content;
  const old = listOf(was), had = new Set<unknown>(Array.isArray(old) ? old : []);
  const fill = (n: Json): Json => {
    if (typeof n !== 'object' || !n || Array.isArray(n) || had.has(n)) return n;
    const attrs = (n.attrs ?? {}) as Record<string, Json>;
    const missing = typeof attrs === 'object' && !Array.isArray(attrs) ? (DEFAULTS.get(n.type as string) ?? []).filter(([k]) => attrs[k] === undefined) : [];
    const content = Array.isArray(n.content) ? n.content.map(fill) : undefined;
    const inside = !!content && content.some((c, i) => c !== (n.content as Json[])[i]);
    if (!missing.length && !inside) return n;
    return { ...n, ...(missing.length ? { attrs: { ...Object.fromEntries(missing), ...attrs } } : {}), ...(inside ? { content: content! } : {}) };
  };
  return fill(data);
}

/** The blocks that differ between two documents: take `remove` out at `at`, and put `insert` there. */
export function changedBlocks(a: PMNode, b: PMNode): { at: number; remove: number; insert: Blocks } | undefined {
  let s = 0, e = 0;
  // Nodes are shared between versions, so most comparisons are of the same object.
  while (s < a.childCount && s < b.childCount && a.child(s).eq(b.child(s))) s++;
  while (e < a.childCount - s && e < b.childCount - s && a.child(a.childCount - 1 - e).eq(b.child(b.childCount - 1 - e))) e++;
  if (s + e === a.childCount && s + e === b.childCount) return undefined;
  return { at: s, remove: a.childCount - s - e, insert: b.content.content.slice(s, b.childCount - e).map(n => n.toJSON() as Json) };
}

// ---- What the Commands do ----

/** Run ProseMirror commands one after another on a range; what they did comes out as steps an open editor can take too. */
class Work {
  steps: Step[] = [];
  state: EditorState;
  constructor(doc: PMNode, from: number, to: number) {
    const inside = (p: number) => doc.resolve(Math.max(0, Math.min(doc.content.size, Math.trunc(p) || 0)));
    this.state = EditorState.create({ doc, selection: TextSelection.between(inside(from), inside(to)) });
  }
  run(c: Command): boolean {
    return c(this.state, tr => {
      this.steps.push(...tr.steps);
      this.state = this.state.apply(tr);
    });
  }
}

export type Edit = (w: Work) => void;

/** The document after `edit` on the text between two positions (counted as ProseMirror does), and the steps there. */
export function edited(doc: PMNode, from: number, to: number, edit: Edit): { doc: PMNode; steps: Step[]; caret: { from: number; to: number } } {
  const w = new Work(doc, from, to);
  edit(w);
  return { doc: w.state.doc, steps: w.steps, caret: { from: w.state.selection.from, to: w.state.selection.to } };
}

export const isMark = (m: unknown): m is MarkName => typeof m === 'string' && Object.hasOwn(MARKS, m);

export const markEdit = (mark: MarkName, on: boolean, href?: string): Edit => w => {
  const type = M[mark]!;
  let attrs: Attrs | undefined;
  if (mark === 'link' && on) {
    const safe = safeHref(href);
    if (!safe) throw new Error('A link needs an address that starts with https://, http://, mailto: or tel:.');
    attrs = { href: safe };
  }
  w.run((s, d) => {
    const { from, to } = s.selection;
    d!(on ? s.tr.addMark(from, to, type.create(attrs)) : s.tr.removeMark(from, to, type));
    return true;
  });
};

/** Whether all the text in a range has a mark. False where there is no text. */
export function hasMark(doc: PMNode, from: number, to: number, mark: MarkName): boolean {
  let text = false, all = true;
  doc.nodesBetween(from, to, n => {
    if (n.isText) {
      text = true;
      if (!M[mark]!.isInSet(n.marks)) all = false;
    }
  });
  return text && all;
}

const typeOf = (style: StyleName) => {
  const h = /^heading([1-3])$/.exec(style);
  return h ? { type: N.heading!, attrs: { level: Number(h[1]) } } : { type: N[style]!, attrs: null };
};
export const styleEdit = (style: StyleName): Edit => {
  if (!Object.hasOwn(STYLES, style)) throw new Error(`There is no style called “${style}”.`);
  const { type, attrs } = typeOf(style);
  return w => void w.run(setBlockType(type, attrs));
};

/** The style of the paragraph at a position, or undefined for one with no name here (a level 4 heading). */
export function styleAt(doc: PMNode, pos: number): StyleName | undefined {
  const n = doc.resolve(pos).parent;
  const name = n.type === N.heading ? `heading${n.attrs.level}` : n.type.name;
  return Object.hasOwn(STYLES, name) ? (name as StyleName) : undefined;
}

/** How deep the nearest list or quote of this kind around a position is, or undefined. */
function depthOf(doc: PMNode, pos: number, ...names: string[]): number | undefined {
  const $p = doc.resolve(pos);
  for (let d = $p.depth; d > 0; d--) if (names.includes($p.node(d).type.name)) return d;
  return undefined;
}
/** What the text at a position is in: the nearest list, and whether a quote is around it. */
export function wrapsAt(doc: PMNode, pos: number): Set<WrapName> {
  const out = new Set<WrapName>();
  const list = depthOf(doc, pos, ...LISTS);
  if (list !== undefined) out.add(doc.resolve(pos).node(list).type.name as WrapName);
  if (depthOf(doc, pos, 'quote') !== undefined) out.add('quote');
  return out;
}

/** Take each paragraph of the selection out of what it is in (`names`), however deep, with `out` on one at a time. */
function takeOut(w: Work, names: string[], out: Command) {
  let { from, to } = w.state.selection;
  for (;;) {
    let at: number | undefined;
    w.state.doc.nodesBetween(from, to, (n, pos) => {
      if (at === undefined && n.isTextblock && depthOf(w.state.doc, pos + 1, ...names) !== undefined) at = pos + 1;
      return at === undefined;
    });
    if (at === undefined) return;
    w.state = w.state.apply(w.state.tr.setSelection(TextSelection.create(w.state.doc, at)));
    const done = w.steps.length;
    if (!w.run(out)) return;
    for (const s of w.steps.slice(done)) {
      from = s.getMap().map(from, 1);
      to = s.getMap().map(to, -1);
    }
    to = Math.max(from, to);
  }
}

const outOfQuote: Command = (s, d) => {
  const { $from, $to } = s.selection;
  const range = $from.blockRange($to, n => n.type === N.quote);
  const target = range && liftTarget(range);
  if (!range || target == null) return lift(s, d);
  d?.(s.tr.lift(range, target));
  return true;
};

const LISTS = ['bullets', 'numbers'];
export const wrapEdit = (name: WrapName, on: boolean): Edit => {
  if (!Object.hasOwn(WRAPS, name)) throw new Error(`There is no list or quote called “${name}”.`);
  const type = N[name]!;
  return w => {
    const from = w.state.selection.from;
    if (!on) return name === 'quote' ? takeOut(w, ['quote'], outOfQuote) : takeOut(w, LISTS, liftListItem(N.item!));
    if (wrapsAt(w.state.doc, from).has(name)) return;
    if (name === 'quote') return void w.run(wrapIn(type));
    const other = depthOf(w.state.doc, from, ...LISTS);
    if (other === undefined) {
      // A list item starts with a paragraph: a heading becomes one.
      if (!w.run(wrapInList(type)) && w.run(setBlockType(N.paragraph!))) w.run(wrapInList(type));
      return;
    }
    // In the other kind of list: that list becomes this kind.
    w.run((s, d) => {
      d!(s.tr.setNodeMarkup(s.selection.$from.before(other), type));
      return true;
    });
  };
};

/**
 * Other text in place of each range: what Replace does. Each keeps the formats of the text it replaces, and no range
 * takes a paragraph's end with it, so one that loses all its text stays as an empty one.
 */
export const textEdit = (ranges: readonly (readonly [number, number])[], text: string): Edit => w => {
  w.run((s, d) => {
    const tr = s.tr;
    // From the end, so the places still to do are where they were.
    for (const [from, to] of [...ranges].sort((a, b) => b[0] - a[0])) {
      const $from = s.doc.resolve(from), $to = s.doc.resolve(to);
      if (!$from.sameParent($to) || !$from.parent.isTextblock || from > to) throw new Error(`There is no text from ${from} to ${to}.`);
      if (text) tr.insertText(text, from, to);
      else tr.delete(from, to);
    }
    if (tr.docChanged) d!(tr);
    return true;
  });
};

// ---- tables ----

export type TableDo = keyof typeof TABLE;
export const TABLE = {
  insert: 'Insert Table', rowAbove: 'Insert Row Above', rowBelow: 'Insert Row Below', columnBefore: 'Insert Column Before', columnAfter: 'Insert Column After',
  deleteRow: 'Delete Row', deleteColumn: 'Delete Column', deleteTable: 'Delete Table', left: 'Align Left', center: 'Align Center', right: 'Align Right',
};
/** The cell a position is in, and the table around it. */
export function cellAt(doc: PMNode, pos: number): { at: number; table: PMNode; row: number; column: number } | undefined {
  const d = depthOf(doc, pos, 'table'), $p = doc.resolve(pos);
  return d === undefined ? undefined : { at: $p.before(d), table: $p.node(d), row: $p.index(d), column: $p.index(d + 1) };
}
const cells = (t: PMNode) => t.children.map(r => [...r.children]);
const tableOf = (rows: PMNode[][]) => N.table!.create(null, rows.map(r => N.row!.create(null, r)));
/** Where the text of a cell starts, in a table at `at`. */
function inCell(t: PMNode, at: number, row: number, column: number): number {
  let pos = at + 1;
  for (let i = 0; i < row; i++) pos += t.child(i).nodeSize;
  for (let i = 0; i < column; i++) pos += t.child(row).child(i).nodeSize;
  return pos + 2;
}
/** Put another table in the place of one, with the caret in a cell. */
export function putTable(tr: Transaction, at: number, was: PMNode, now: PMNode, row: number, column: number): Transaction {
  tr.replaceWith(at, at + was.nodeSize, now);
  return tr.setSelection(TextSelection.create(tr.doc, inCell(now, at, row, column)));
}
/** A cell like another, with nothing in it. */
const emptyCell = (like?: PMNode) => N.cell!.create(like ? { align: like.attrs.align } : null);
export const newRow = (t: PMNode) => t.child(0).children.map(emptyCell);
export const tableEdit = (what: TableDo): Edit => {
  if (!Object.hasOwn(TABLE, what)) throw new Error(`There is nothing called “${what}” to do to a table.`);
  return w => {
    const { from } = w.state.selection, here = cellAt(w.state.doc, from);
    if (what === 'insert') {
      if (here) throw new Error('A table cannot be inside another.');
      const made = tableOf([0, 1, 2].map(() => [0, 1, 2].map(() => emptyCell())));
      return void w.run((s, d) => {
        const { $from } = s.selection, empty = $from.parent.type === N.paragraph && !$from.parent.content.size;
        // An empty paragraph gives its place to it, but the first one of a list's item has to stay.
        const swap = empty && $from.depth > 0 && $from.node(-1).canReplaceWith($from.index(-1), $from.index(-1) + 1, N.table!);
        const at = $from.depth ? (swap ? $from.before() : $from.after()) : s.selection.to;
        const tr = swap ? s.tr.replaceWith(at, $from.after(), made) : s.tr.insert(at, made);
        d!(tr.setSelection(TextSelection.create(tr.doc, inCell(made, at, 0, 0))));
        return true;
      });
    }
    if (!here) throw new Error('The caret is not in a table.');
    const { at, table, row, column } = here, rows = cells(table);
    const put = (now: PMNode[][], r: number, c: number) => void w.run((s, d) => (d!(putTable(s.tr, at, table, tableOf(now), r, c)), true));
    if (what === 'deleteTable' || (what === 'deleteRow' && rows.length === 1) || (what === 'deleteColumn' && rows[0]!.length === 1)) {
      return void w.run((s, d) => {
        // Where it was the only thing, an empty paragraph stays.
        const $t = s.doc.resolve(at), alone = !$t.parent.canReplace($t.index(), $t.index() + 1);
        d!(alone ? s.tr.replaceWith(at, at + table.nodeSize, N.paragraph!.create()) : s.tr.delete(at, at + table.nodeSize));
        return true;
      });
    }
    if (what === 'rowAbove' || what === 'rowBelow') {
      const r = row + (what === 'rowBelow' ? 1 : 0);
      return put([...rows.slice(0, r), newRow(table), ...rows.slice(r)], r, column);
    }
    if (what === 'columnBefore' || what === 'columnAfter') {
      const c = column + (what === 'columnAfter' ? 1 : 0);
      return put(rows.map(r => [...r.slice(0, c), emptyCell(), ...r.slice(c)]), row, c);
    }
    if (what === 'deleteRow') return put(rows.filter((_, i) => i !== row), Math.min(row, rows.length - 2), column);
    if (what === 'deleteColumn') return put(rows.map(r => r.filter((_, i) => i !== column)), row, Math.min(column, rows[0]!.length - 2));
    // A column has one side that its text is on.
    const now = rows[row]![column]!.attrs.align === what ? null : what;
    put(rows.map(r => r.map((c, i) => (i === column ? N.cell!.create({ align: now }, c.content) : c))), row, column);
  };
};
/** What makes every row of every table as long as the longest: a selection over cells can be deleted, or pasted over. */
export function evenRows(doc: PMNode, tr: Transaction): Transaction | undefined {
  const at: { pos: number; more: number; like: PMNode }[] = [];
  doc.descendants((n, pos) => {
    if (n.type !== N.table) return !n.isTextblock;
    const most = Math.max(...n.children.map(r => r.childCount)), long = n.children.find(r => r.childCount === most)!;
    let end = pos + 1;
    for (const r of n.children) {
      end += r.nodeSize;
      if (r.childCount < most) at.push({ pos: end - 1, more: most - r.childCount, like: long });
    }
    return false;
  });
  if (!at.length) return undefined;
  for (const { pos, more, like } of at.reverse()) tr.insert(pos, like.children.slice(like.childCount - more).map(c => emptyCell(c)));
  return tr;
}

/** Each run of text as Find sees it: a paragraph, a heading, a cell, a code block. A place in it is `start` and that many more. */
export function textRuns(doc: PMNode): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    // One character for anything that is not text, so places in the string and in the document agree.
    out.push({ text: n.textBetween(0, n.content.size, '', l => (l.type.name === 'break' ? '\n' : '\ufffc')), start: pos + 1 });
    return false;
  });
  return out;
}

/** The files that can be pictures. */
export const IMAGE_TYPES = ['png', 'jpeg', 'gif', 'webp', 'avif', 'svg+xml', 'bmp'].map(t => `image/${t}`);

export interface Picture { src: string; alt?: string; width?: number | null }
/** Put pictures in place of the selection: in the text, or in a paragraph of their own after a code block. */
export const imageEdit = (pictures: Picture[]): Edit => {
  for (const p of pictures) if (!isAttachment(p.src)) throw new Error('A picture needs the reference of an attachment.');
  const nodes = pictures.map(p => N.image!.create({ src: p.src, alt: p.alt ?? '', width: widthOf(p.width) }));
  return w => {
    if (!nodes.length) return;
    w.run((s, d) => {
      const tr = s.tr;
      if (!s.selection.empty) tr.deleteSelection();
      const $p = tr.selection.$from;
      if ($p.parent.inlineContent && $p.parent.canReplaceWith($p.index(), $p.index(), N.image!)) tr.insert($p.pos, Fragment.from(nodes));
      // With no text left there, what is selected is a whole block, such as a rule.
      else tr.insert($p.parent.isTextblock ? $p.after() : tr.selection.to, N.paragraph!.create(null, nodes));
      d!(tr);
      return true;
    });
  };
};

// ---- Places: an Item's JSON Pointer is the way to a node through the lists of children ----

export function pointerAt(doc: PMNode, pos: number): string {
  const $p = doc.resolve(pos);
  let out = '';
  for (let k = 0; k <= $p.depth; k++) out += `/content/${$p.index(k)}`;
  return out;
}
/** Where the node at a pointer starts, or undefined if there is none. */
export function positionOf(doc: PMNode, pointer: string): number | undefined {
  if (!/^(\/content\/\d+)+$/.test(pointer)) return undefined;
  let node = doc, pos = -1;
  for (const i of pointer.slice(9).split('/content/').map(Number)) {
    if (i >= node.childCount) return undefined;
    pos++;
    for (let k = 0; k < i; k++) pos += node.child(k).nodeSize;
    node = node.child(i);
  }
  return pos;
}

// ---- What the Outliner and Properties see ----

/** The text of a block's JSON. */
function textOf(n: Json): string {
  const x = n as { type?: string; text?: string; content?: Json[] } | null;
  if (typeof x !== 'object' || !x) return '';
  const inside = Array.isArray(x.content) ? x.content : [];
  return x.text ?? (x.type === 'break' ? ' ' : inside.map(textOf).join(inside.some(c => ['text', 'html'].includes((c as { type?: string } | null)?.type ?? '')) ? '' : ' '));
}
interface Heading { item: string; text: string; level: number }
/** The headings, whose place in the list of blocks is their Item id. */
export function headings(data: Json | undefined): Heading[] {
  const content = (data as { content?: Json[] } | null | undefined)?.content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((n, i) => {
    const x = n as { type?: string; attrs?: { level?: number } } | null;
    return x?.type === 'heading' ? [{ item: `/content/${i}`, text: textOf(n).trim() || 'Heading', level: x.attrs?.level ?? 1 }] : [];
  });
}

interface Found { item: string; attrs: Record<string, unknown>; children: number }
/** What is of this type in one block, or in all of them, however deep. */
function allOf(type: string, data: Json | undefined, block?: number): Found[] {
  const out: Found[] = [];
  const walk = (n: Json | undefined, item: string) => {
    const x = n as { type?: string; attrs?: Record<string, unknown>; content?: Json[] } | null | undefined;
    if (typeof x !== 'object' || !x) return;
    const inside = Array.isArray(x.content) ? x.content : [];
    if (x.type === type) out.push({ item, attrs: x.attrs ?? {}, children: inside.length });
    inside.forEach((c, i) => walk(c, `${item}/content/${i}`));
  };
  if (block === undefined) walk(data, '');
  else walk((data as { content?: Json[] }).content?.[block], `/content/${block}`);
  return out;
}
interface Image { item: string; name: string; file: string }
export const images = (data: Json | undefined, block?: number): Image[] =>
  allOf('image', data, block).map(({ item, attrs: { src, alt } }) => {
    const file = isAttachment(src) ? src.slice('attachment:'.length) : typeof src === 'string' && !src.startsWith('data:') ? src : '';
    // Without the fingerprint the host gives it.
    const own = file.slice(file.lastIndexOf('/') + 1).replace(/-[0-9a-f]{12}(?=\.\w+$)/, '');
    return { item, file, name: (typeof alt === 'string' && alt.trim()) || own || 'Image' };
  });
/** The Item ids of the numbered lists. They have no row in the Outliner: the section they are in stands for them. */
export const numberedLists = (data: Json | undefined, block?: number): string[] => allOf('numbers', data, block).map(x => x.item);
/** The numbered list that the text at a position is in, if that is the nearest list. */
export function numberedAt(doc: PMNode, pos: number): string | undefined {
  const d = depthOf(doc, pos, ...LISTS), $p = doc.resolve(pos);
  return d !== undefined && $p.node(d).type === N.numbers ? pointerAt(doc, $p.before(d)) : undefined;
}

/** Headings as a tree: each one holds the deeper ones after it, and the pictures in its section. */
export function outline(data: Json): OutlineItem[] {
  const top: OutlineItem[] = [];
  const open: { level: number; item: OutlineItem }[] = [];
  const blocks = (data as { content?: Json[] } | null)?.content;
  const heads = new Map(headings(data).map(h => [h.item, h]));
  for (let i = 0; Array.isArray(blocks) && i < blocks.length; i++) {
    const h = heads.get(`/content/${i}`);
    if (h) {
      const item: OutlineItem = { id: h.item, name: h.text, type: `heading ${h.level}`, children: [] };
      while (open.length && open.at(-1)!.level >= h.level) open.pop();
      (open.at(-1)?.item.children ?? top).push(item);
      open.push({ level: h.level, item });
    }
    for (const p of images(data, i)) (open.at(-1)?.item.children ?? top).push({ id: p.item, name: p.name, type: 'image' });
    const lists = open.length ? numberedLists(data, i) : [];
    if (lists.length) (open.at(-1)!.item.holds ??= []).push(...lists);
  }
  return top;
}

export function count(data: Json | undefined): { words: number; characters: number } {
  const content = (data as { content?: Json[] } | null | undefined)?.content;
  const text = (Array.isArray(content) ? content : []).map(textOf).join('\n');
  // By the rules of each language, where the browser knows them: Chinese and Japanese have no spaces between words.
  const spaced = text.match(/[\p{L}\p{N}]+(?:['’.,-][\p{L}\p{N}]+)*/gu) ?? [];
  const words = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(text) && typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)].filter(s => s.isWordLike).length
    : spaced.length;
  return { words, characters: text.replace(/\n/g, '').length };
}

const at = (data: Json, item: string): unknown => item.split('/').slice(1).reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], data);
export function describe(data: Json, item?: string): PropertyPanel[] {
  if (item === undefined) {
    const c = count(data);
    return [{ title: 'Text', fields: [{ label: 'Words', value: c.words }, { label: 'Characters', value: c.characters }, { label: 'Headings', value: headings(data).length }, { label: 'Images', value: images(data).length }] }];
  }
  const p = images(data).find(x => x.item === item);
  if (p)
    return [{ title: 'Image', fields: [
      { path: `${item}/attrs/alt`, label: 'Description', type: 'text' },
      { path: `${item}/attrs/width`, label: 'Width', type: 'number', min: 16, max: 10000, step: 1, unit: 'px', optional: true, description: 'Empty: as wide as the picture is.' },
      { path: `${item}/attrs/src`, label: 'File', type: 'file', accept: IMAGE_TYPES.join(), description: 'Another file keeps the description and the width.' },
    ] }];
  const list = allOf('numbers', data).find(x => x.item === item);
  if (list) return [{ title: 'Numbering', fields: [{ path: `${item}/attrs/start`, label: 'First number', type: 'number', min: 0, max: 99999, step: 1, whole: true }, { label: 'Items', value: list.children }] }];
  const h = headings(data).find(x => x.item === item);
  if (!h) return [];
  // Of one piece, it can be typed here. With formats in it, only in the text.
  const inside = (at(data, item) as { content?: { type?: string }[] } | undefined)?.content;
  const whole = inside?.length === 1 && inside[0]?.type === 'text';
  return [{ title: 'Heading', fields: [whole ? { path: `${item}/content/0/text`, label: 'Text', type: 'text', required: true } : { label: 'Text', value: h.text }, { path: `${item}/attrs/level`, label: 'Level', type: 'number', min: 1, max: 6, step: 1, whole: true }] }];
}
