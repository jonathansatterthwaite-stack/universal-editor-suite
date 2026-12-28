/**
 * The Text Editor (docs/SUITE.md §4, Phase 1). Its base is plain text (text.ts), in a field that shows it as it is
 * written. Rich Text is text with more to it, such as headings, formats and pictures: plain JSON, which ProseMirror edits
 * here and which stays inside this Plugin (docs/adr/0005). It is shown formatted, or as its Markdown in the same field as
 * plain text, and each kind can be made into the other. In a Markdown file (markdown.ts), which is what a new Rich Text
 * is, it is read from the file's text and every edit goes back in it (page.ts). Every change is a Command with full arguments, so the
 * Undo History can name it and it can run again, with or without an editor open.
 */
import type { DocumentFormat, DocumentKind, EditorContext, EditorType, FindMatch, FindTarget, Json, PluginContext } from '@chimerikal/plugin-api';
import type { Node as PMNode } from 'prosemirror-model';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { Step } from 'prosemirror-transform';
import { measure } from './image';
import * as convert from './formats';
import { MARKDOWN, edit as editIn, isMarkdown, markdownFormats, markdownKind, richIn, setIn } from './markdown';
import { fileOf, pageOf, previewOf, rewrite, sameItem } from './page';
import {
  TABLE, cellAt, tableEdit, type TableDo,
  IMAGE_TYPES, MARKS, STYLES, WRAPS, changedBlocks, count, describe, edited, emptyRich, hasMark, headings, imageEdit, images, isAttachment, isMark, markEdit, numberedAt, numberedLists, outline, parse,
  pointerAt, positionOf, safeHref, settle, schema, styleAt, styleEdit, textEdit, textRuns, wrapEdit, wrapsAt, type Blocks, type Edit, type MarkName, type Picture, type StyleName, type WrapName,
} from './model';
import { addressAt, createSource, formatted, type Format, type Source } from './source';
import { style } from './style';
import { TEXT, placeIn, shown, textFormat, textKind, textOf, typed, withEndings } from './text';
import { createView, type RichView } from './view';

const RICH = 'richtext';
/** The widest the text gets (style.ts: 760 without its margins). */
const COLUMN = 664;

export const richKind: DocumentKind = {
  id: RICH,
  create: emptyRich,
  items: outline,
  settle,
  // Only of the whole Document: a heading or a list is lost and made again as the text is edited.
  custom: (_data, item) => (item === undefined ? '/properties' : undefined),
  itemName: (data, item) => headings(data).find(h => h.item === item)?.text ?? images(data).find(p => p.item === item)?.name ?? (numberedLists(data).includes(item) ? WRAPS.numbers : undefined),
  describe,
};

export type View = 'formatted' | 'markdown' | 'preview';
export interface TextState {
  /** `null`: none, because the one shown was deleted. */
  doc?: string | null;
  /** How a Rich Text is shown. A plain Text is always as it is written. */
  view?: View;
  /** Wrap long lines of text as it is written. */
  wrap?: boolean;
  /** The text the Text Editor had before it edited Documents (0.10.1): it becomes one the first time. */
  text?: string;
}

/** An open Text Editor, for the Commands. */
interface Live {
  doc(): string | undefined;
  /** The rich text, where it can be edited. */
  rich(): RichView | undefined;
  /** It shows a Document that can be read here and not edited. */
  reading(): boolean;
  /** The caret or a selection in this editor is where the keys go. */
  focused(): boolean;
  /** Where the text is being edited as it is written; undefined in the rich text. */
  source(): Source | undefined;
  focus(): void;
  /** Put a format on the text as it is written, by Markdown's signs. */
  format(f: Format): void;
  /** Without a view: from writing in one way to the other. */
  view(as?: View): void;
  /** Steps a Command made, already in the Document (or about to be). `text`: what a Markdown file says after them. */
  take(steps: readonly Step[], text?: string, caret?: { from: number; to: number }): void;
  askLink(): void;
  /** Open the link at the caret. */
  openLink(): void;
  /** Go to a line of the text as it is written, counted from 1. */
  goToLine(line: number): void;
  askImage(): void;
}
/** What Ctrl+click is called here. */
const CLICK = /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘-click' : 'Ctrl+click';
/** A heading as links to it name it, on GitHub and elsewhere: `#open-a-folder`. */
const slug = (text: string) => text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
/** The one focused last first: a Command without arguments means that one. */
const live: Live[] = [];
/** The one a Command without arguments means. */
const using = () => live.find(x => x.rich() || x.source() || x.reading());
/** A line to go to in the next Text Editor that shows the Document. */
let lineTo: { doc: string; line: number } | undefined;
const showing = (doc: string) => live.filter(e => e.doc() === doc && e.rich());

const toLine = () => {
  const to = lineTo && live.find(x => x.doc() === lineTo!.doc && x.source());
  if (!to) return;
  const { line } = lineTo!;
  lineTo = undefined;
  // Once it is in its Area: a field that is not on screen cannot scroll.
  setTimeout(() => to.goToLine(line));
};

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: { className?: string; type?: string; textContent?: string; placeholder?: string; value?: string; spellcheck?: boolean } = {}, ...kids: (Node | string)[]) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
};

/** The link around the caret, or the selection itself. */
function linkRange(doc: PMNode, from: number, to: number): { from: number; to: number; href?: string } {
  const type = schema.marks.link!;
  const $p = doc.resolve(from);
  const here = [$p.nodeAfter, $p.nodeBefore].map(n => n && type.isInSet(n.marks)).find(Boolean) || undefined;
  if (from !== to || !here) return { from, to, ...(here ? { href: here.attrs.href as string } : {}) };
  let a = $p.index(), b = a;
  const has = (i: number) => i >= 0 && i < $p.parent.childCount && here.isInSet($p.parent.child(i).marks);
  while (has(a - 1)) a--;
  while (has(b)) b++;
  let start = $p.start(), end = start;
  for (let i = 0; i < b; i++) {
    const size = $p.parent.child(i).nodeSize;
    if (i < a) start += size;
    end += size;
  }
  return { from: start, to: end, href: here.attrs.href as string };
}

const textEditor: EditorType<TextState> = {
  id: 'text',
  create(ctx: EditorContext, initial) {
    let doc = ctx.data.initial([MARKDOWN, TEXT, RICH], initial?.doc, { plain: true });
    let rich: RichView | undefined;
    /** The text as it is in the Document: what differs from it on screen is still being typed. */
    let saved: PMNode | undefined;
    let hasHeader = false;
    let as: View = initial?.view === 'markdown' || initial?.view === 'preview' ? initial.view : 'formatted';
    let wrapOn = initial?.wrap ?? true;
    const kindNow = () => (doc ? ctx.data.info(doc)?.kind : undefined);
    /** A Markdown file: a Rich Text whose Document is the text of the file. */
    const inFile = () => isMarkdown(doc ? ctx.data.info(doc) : undefined);
    /** What is shown is only the text of a file. Some of those have an editor of their own too, such as Data. */
    const plain = () => !inFile() && (k => k === TEXT || (!!k && k !== RICH && !!ctx.data.kinds().find(x => x.id === k)?.plain))(kindNow());
    /** What the Document has is text, as it is in its file. */
    const isText = () => plain() || inFile();
    const textNow = () => shown(textOf(ctx.data.get(doc!)));
    /** What is shown can be read and not edited. */
    const reading = () => as === 'preview' && !!doc && !plain();
    /** The text is shown as it is written, not as rich text. */
    const raw = () => !reading() && (plain() || as === 'markdown');
    /** The view that is chosen in the header. */
    const now = (): View => (reading() ? 'preview' : raw() ? 'markdown' : 'formatted');
    /** The Rich Text whose Markdown is in the field. */
    let base: PMNode | undefined;
    /** The text of the file that the rich text on screen stands for: what it says more, such as an empty paragraph, is not in it. */
    let fileText: string | undefined;
    const host = h('div', { className: 'fl' });
    const problem = h('div', { className: 'fl-problem' });
    const words = h('span', { className: 'fl-words' });

    const commitSource = () => {
      if (!doc || !ctx.data.info(doc)) return;
      const text = source.value();
      if (isText()) {
        const was = textOf(ctx.data.get(doc));
        return void (text !== shown(was) && ctx.data.change(doc, 'Type Text', d => void (d.text = typed(was, text))));
      }
      if (!base) return;
      const now = convert.fromSource(text, base), diff = changedBlocks(base, now);
      base = now;
      if (diff) ctx.commands.run('text.blocks', { doc, ...diff });
    };
    const commit = () => {
      if (!doc || !rich || !saved || reading() || !ctx.data.info(doc)) return;
      const now = rich.view.state.doc;
      if (inFile()) {
        if (now === saved) return;
        saved = now;
        const was = textOf(ctx.data.get(doc)), text = rewrite(shown(was), now);
        fileText = text;
        return void (text !== shown(was) && ctx.data.change(doc, 'Type Text', d => void (d.text = typed(was, text))));
      }
      const diff = changedBlocks(saved, now);
      saved = now;
      if (diff) ctx.commands.run('text.blocks', { doc, ...diff });
    };
    const flush = () => doc && ctx.data.flush(doc);

    // ---- header: what the text at the caret is, and how to change it ----
    const run = (command: string, args: object) => () => {
      ctx.commands.run(command, args);
      find.focus();
    };
    const buttons: { el: HTMLButtonElement; on(doc: PMNode, from: number, to: number): boolean }[] = [];
    const button = (text: string, name: string, command: string, args: object | undefined, on: (doc: PMNode, from: number, to: number) => boolean, css = '', more = '') => {
      const el = h('button', { className: 'fl-hbtn', type: 'button', textContent: text });
      el.style.cssText = css;
      el.setAttribute('aria-label', name);
      el.addEventListener('click', args ? run(command, args) : () => void ctx.commands.run(command));
      ctx.tooltips.set(el, { title: name, command, ...(more ? { text: more } : {}), ...(args ? { args } : {}) });
      buttons.push({ el, on });
      return el;
    };
    const stored = (m: MarkName) => {
      const s = rich!.view.state;
      return !!schema.marks[m]!.isInSet(s.storedMarks ?? s.selection.$from.marks());
    };
    const mark = (m: MarkName, text: string, css?: string) =>
      button(text, MARKS[m], 'text.mark', { mark: m }, (d, a, b) => (a === b ? stored(m) : hasMark(d, a, b, m)), css);
    const inList = (w: WrapName, text: string, more?: string) => button(text, WRAPS[w], 'text.wrap', { in: w }, (d, a) => wrapsAt(d, a).has(w), '', more);
    const styleBtn = h('button', { className: 'fl-hbtn fl-style', type: 'button' });
    styleBtn.setAttribute('aria-haspopup', 'menu');
    styleBtn.addEventListener('click', () => {
      const s = rich?.view.state;
      const now = s && styleAt(s.doc, s.selection.from);
      ctx.menu.open(styleBtn, [...(Object.keys(STYLES) as StyleName[]).map(k => ({ label: STYLES[k], checked: k === now, run: run('text.style', { style: k }) })), 'separator',
        ...(inFile() ? [] : [{ label: 'Make It a Markdown File', run: () => void ctx.commands.run('text.markdown', { doc }) }]), { label: 'Make Plain Text', run: () => void ctx.commands.run('text.plain', { doc }) }]);
    });
    const tableBtn = h('button', { className: 'fl-hbtn', type: 'button', textContent: 'Table' });
    tableBtn.setAttribute('aria-haspopup', 'menu');
    const tableNow = () => (s => s && cellAt(s.doc, s.selection.from))(rich?.view.state);
    tableBtn.addEventListener('click', () => {
      const at = tableNow();
      if (!at) return run('text.table', { do: 'insert' })();
      const align = at.table.child(at.row).child(at.column).attrs.align;
      const of = (...what: TableDo[]) => what.map(k => ({ label: TABLE[k], ...(k === align ? { checked: true } : {}), run: run('text.table', { do: k }) }));
      ctx.menu.open(tableBtn, [...of('rowAbove', 'rowBelow', 'columnBefore', 'columnAfter'), 'separator', ...of('left', 'center', 'right'), 'separator', ...of('deleteRow', 'deleteColumn', 'deleteTable')]);
    });
    ctx.tooltips.set(tableBtn, () => ({ title: 'Table', text: tableNow() ? 'Rows, columns and what side the text is on.' : 'Puts a table here. With the caret in one, its rows and columns.' }));
    ctx.tooltips.set(styleBtn, { title: 'Style', text: 'What this paragraph is.' });
    const tools = [
      styleBtn,
      mark('bold', 'B', 'font-weight:700'), mark('italic', 'I', 'font-style:italic'), mark('underline', 'U', 'text-decoration:underline'),
      mark('strike', 'S', 'text-decoration:line-through'), mark('code', '<>', 'font-family:var(--mono)'),
      button('Link', 'Link', 'text.link', undefined, (d, a, b) => linkRange(d, a, b).href !== undefined),
      button('Image', 'Image', 'text.image', undefined, () => picked(), '', 'Adds pictures here. With one selected, replaces its file.'),
      inList('bullets', '•'), inList('numbers', '1.', 'Click in a numbered list to set its first number in Properties.'), inList('quote', '❝'), tableBtn,
    ];
    const views = h('span', { className: 'fl-views' });
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'Show as');
    const viewButtons = (Object.entries({
      formatted: ['Formatted', 'The text as it looks, to write in.'],
      markdown: ['Markdown', 'The text as it is written in Markdown, the signs for headings, lists and the rest with it.'],
      preview: ['Preview', 'The text to read. Nothing here can change it, and a click opens a link.'],
    }) as [View, [string, string]][]).map(([v, [title, text]]) => {
      const el = h('button', { className: 'fl-hbtn', type: 'button', textContent: title });
      el.addEventListener('click', () => ctx.commands.run('text.view', { as: v }));
      ctx.tooltips.set(el, { title, text, command: 'text.view' });
      views.append(el);
      return [v, el] as const;
    });
    const richBtn = h('button', { className: 'fl-hbtn', type: 'button', textContent: 'Make Rich Text' });
    richBtn.style.cssText = 'color:var(--text);background:var(--button-bg)';
    ctx.tooltips.set(richBtn, { title: 'Make Rich Text', text: 'For headings, bold, lists, links and pictures. Markdown signs in the text, such as # and **, become formatting.', command: 'text.rich' });
    richBtn.addEventListener('click', () => {
      ctx.commands.run('text.rich', { doc });
    });
    const wrapBtn = h('button', { className: 'fl-hbtn', type: 'button', textContent: 'Wrap' });
    ctx.tooltips.set(wrapBtn, { title: 'Wrap', text: 'Go on with a long line on the next one, instead of past the edge.' });
    wrapBtn.addEventListener('click', () => {
      wrapOn = !wrapOn;
      source.wrap(wrapOn);
      refresh();
    });
    // Text as it is written has no links to see. This one is there while the caret is in an address.
    const linkBtn = h('button', { className: 'fl-hbtn', type: 'button', textContent: 'Open Link' });
    ctx.tooltips.set(linkBtn, () => ({ title: 'Open Link', text: `${linkHere() ?? ''}\nOr ${CLICK} it in the text.`, command: 'text.openLink' }));
    linkBtn.addEventListener('click', () => self.openLink());
    linkBtn.addEventListener('mousedown', e => e.preventDefault());
    // A press must not take the focus, and with it the selection, out of the text.
    for (const b of tools) b.addEventListener('mousedown', e => e.preventDefault());

    const refresh = () => {
      const ready = !!rich || (raw() && !!doc && (isText() || !!base));
      for (const el of tools) el.hidden = !ready || plain() || reading();
      words.hidden = !ready;
      views.hidden = !doc || plain();
      wrapBtn.hidden = !ready || !!rich;
      richBtn.hidden = kindNow() !== TEXT || !plain();
      linkBtn.hidden = !ready || !raw() || !linkHere();
      wrapBtn.setAttribute('aria-pressed', String(wrapOn));
      for (const [v, el] of viewButtons) el.setAttribute('aria-pressed', String(v === now()));
      tableBtn.setAttribute('aria-pressed', String(!!tableNow()));
      if (!rich) {
        styleBtn.textContent = 'Style ▾';
        for (const b of buttons) b.el.setAttribute('aria-pressed', 'false');
        return;
      }
      const { doc: d, selection: s } = rich.view.state;
      const block = s instanceof NodeSelection ? undefined : styleAt(d, s.from);
      styleBtn.textContent = `${block ? STYLES[block] : s.$from.parent.type.name === 'heading' ? `Heading ${s.$from.parent.attrs.level}` : 'Style'} ▾`;
      for (const b of buttons) b.el.setAttribute('aria-pressed', String(b.on(d, s.from, s.to)));
    };
    const recount = () => {
      if (plain()) {
        const t = source.value(), lines = t.split('\n').length;
        words.textContent = `${lines.toLocaleString()} ${lines === 1 ? 'line' : 'lines'} · ${t.length.toLocaleString()} ${t.length === 1 ? 'character' : 'characters'}`;
        return;
      }
      const n = doc ? count(rich ? (rich.view.state.doc.toJSON() as Json) : inFile() ? (pageOf(textNow()).doc.toJSON() as Json) : ctx.data.get(doc)).words : 0;
      words.textContent = `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`;
    };

    // ---- the Selection: the picture selected, or the numbered list or else the section the caret is in ----
    const pushSelection = () => {
      // While something is still being typed, places in the text are not the Document's yet.
      if (!doc || plain() || !rich || rich.view.state.doc !== saved || !rich.view.hasFocus()) return;
      const d = rich.view.state.doc, s = rich.view.state.selection;
      if (s instanceof NodeSelection && s.node.type.name === 'image') return pick(pointerAt(d, s.from));
      const list = numberedAt(d, s.head);
      if (list) return pick(list);
      let i = s.$head.index(0);
      if (i >= d.childCount) i = d.childCount - 1;
      while (i >= 0 && d.child(i).type.name !== 'heading') i--;
      pick(i < 0 ? undefined : `/content/${i}`);
    };
    /** An Item as the Document has it: what is on screen can have an empty paragraph more. */
    const itemOf = (item: string) => (inFile() ? sameItem(item, rich!.view.state.doc, pageOf(textNow()).doc) : item);
    const pick = (item: string | undefined) => (to => ctx.data.select(doc!, to === undefined ? [] : [to]))(item && itemOf(item));
    /** The same from the text as it is written: the caret's section. */
    let marks: { text: string; at: number[] } | undefined;
    const headingsNow = () => {
      const text = source.value();
      return (marks?.text === text ? marks : (marks = { text, at: convert.headingsIn(text) })).at;
    };
    const sections = () => base!.children.flatMap((n, i) => (n.type.name === 'heading' ? [i] : []));
    const pushFromSource = () => {
      if (!doc || !source.focused()) return;
      if (isText()) {
        const text = textOf(ctx.data.get(doc));
        // Not while something is still being typed: places in the text are not the Document's yet.
        if (shown(text) !== source.value()) return;
        const item = ctx.data.itemAt(doc, placeIn(text, source.place().from));
        const now = ctx.data.selection(doc);
        // The caret beside every Item leaves what is selected: a Text has none at all.
        if (item !== undefined && !(now.items.length === 1 && now.active === item)) ctx.data.select(doc, [item]);
        return;
      }
      if (!base) return;
      const at = headingsNow(), list = sections();
      // Not the same headings: it is still being typed, or it has some in HTML.
      if (at.length !== list.length) return;
      const n = at.filter(p => p <= source.place().from).length;
      ctx.data.select(doc, n ? [`/content/${list[n - 1]}`] : []);
    };
    const goToSource = (item: string) => {
      const place = doc && isText() && ctx.data.place(doc, item);
      if (place) {
        // The field has one character for each line ending, and no mark in front.
        const t = textOf(ctx.data.get(doc!)), at = (n: number) => shown(t.slice(0, n)).length;
        if (inFile()) return source.select(at(place.from), at(place.from), true);
        return source.select(at(place.from), at(place.to));
      }
      if (!base) return;
      const pos = positionOf(base, item), node = pos === undefined ? null : base.nodeAt(pos);
      if (node?.type.name === 'image') {
        const at = source.value().indexOf(String(node.attrs.src));
        return void (at >= 0 && source.select(at, at + String(node.attrs.src).length));
      }
      const at = headingsNow(), list = sections();
      // A list goes by the section it is in.
      const block = Number(/^\/content\/(\d+)/.exec(item)?.[1] ?? NaN), n = /^\/content\/\d+$/.test(item) && node?.type.name === 'heading' ? list.indexOf(block) : list.filter(i => i < block).length - 1;
      if (n >= 0 && at.length === list.length) source.select(at[n]!, at[n]!, true);
    };
    const goToItem = (item: string | undefined) => {
      if (item && raw()) return goToSource(item);
      scrollTo(item && rich && inFile() ? sameItem(item, pageOf(textNow()).doc, rich.view.state.doc) : item);
    };
    const scrollTo = (item: string | undefined) => {
      const pos = rich && item ? positionOf(rich.view.state.doc, item) : undefined;
      if (!rich || pos === undefined) return;
      const { state } = rich.view, image = state.doc.nodeAt(pos)?.type.name === 'image';
      if (image) rich.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
      (rich.view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: image ? 'nearest' : 'start' });
    };

    // ---- the link box ----
    let box: HTMLElement | undefined;
    const closeLink = () => {
      const was = box;
      // First: taking it out moves the focus, which closes it too.
      box = undefined;
      was?.remove();
    };
    const askLink = () => {
      if (!rich || !doc) return;
      closeLink();
      const { view } = rich;
      const range = () => linkRange(view.state.doc, view.state.selection.from, view.state.selection.to);
      const was = range();
      const input = h('input', { type: 'text', placeholder: 'https://…', value: was.href ?? '', spellcheck: false });
      input.setAttribute('aria-label', 'Link address');
      const done = () => {
        closeLink();
        view.focus();
      };
      const apply = () => {
        const typed = input.value.trim();
        // "example.com/page" is meant as a web address.
        const href = safeHref(/^[\w-]+(\.[\w-]+)+([/?#:]|$)/.test(typed) ? `https://${typed}` : typed);
        if (!href) return ctx.notify('A link needs an address, such as https://example.com.', { kind: 'error', area: true });
        const { from, to } = range();
        done();
        if (from !== to) return void ctx.commands.run('text.mark', { doc, from, to, mark: 'link', on: true, href });
        // No text to make a link of: the address itself becomes the text.
        view.dispatch(view.state.tr.replaceSelectionWith(schema.text(href, [schema.marks.link!.create({ href })]), false));
        flush();
      };
      const form = h('form', { className: 'fl-link' }, input, h('button', { type: 'submit', textContent: was.href ? 'Change' : 'Link' }));
      if (was.href) {
        const open = h('button', { type: 'button', textContent: 'Open' });
        ctx.tooltips.set(open, { title: 'Open Link', text: `Or ${CLICK} it in the text.`, command: 'text.openLink' });
        open.addEventListener('click', () => {
          done();
          self.openLink();
        });
        form.append(open);
        const off = h('button', { type: 'button', textContent: 'Remove' });
        off.addEventListener('click', () => {
          const { from, to } = range();
          done();
          ctx.commands.run('text.mark', { doc, from, to, mark: 'link', on: false });
        });
        form.append(off);
      }
      form.addEventListener('submit', e => (e.preventDefault(), apply()));
      form.addEventListener('keydown', e => e.key === 'Escape' && (e.stopPropagation(), done()));
      form.addEventListener('focusout', e => !form.contains(e.relatedTarget as Node | null) && closeLink());
      box = form;
      host.parentElement!.append(form);
      const at = view.coordsAtPos(view.state.selection.from), r = host.getBoundingClientRect();
      form.style.left = `${Math.max(6, Math.min(at.left - r.left, r.width - form.offsetWidth - 6))}px`;
      form.style.top = `${Math.max(6, Math.min(at.bottom - r.top + 4, r.height - form.offsetHeight - 6))}px`;
      input.focus();
      input.select();
    };

    const followLink = (href: string | undefined) => {
      if (!href) return ctx.notify('There is no link here.', { area: true });
      if (!href.startsWith('#')) return void ctx.commands.run('app.openLink', { url: href, doc });
      flush();
      let name = href.slice(1);
      try {
        name = decodeURIComponent(name);
      } catch {} // It has a % that is only a %.
      name = slug(name);
      const text = rich ? (rich.view.state.doc.toJSON() as Json) : plain() ? undefined : inFile() ? (pageOf(textNow()).doc.toJSON() as Json) : ctx.data.get(doc!);
      const to = text && headings(text).find(x => slug(x.text) === name);
      if (to) rich ? scrollTo(to.item) : goToItem(to.item);
      else ctx.notify(`There is no heading here for “${href}”.`, { area: true });
    };
    // The pointer says that a click would open a link, while the key is held.
    for (const e of ['mousemove', 'keydown', 'keyup'] as const) host.addEventListener(e, x => host.classList.toggle('fl-follow', x.ctrlKey || x.metaKey));

    // ---- pictures ----
    /** Whether what is selected is a picture. */
    const picked = () => {
      const s = rich?.view.state.selection;
      return s instanceof NodeSelection && s.node.type.name === 'image';
    };
    const insertImages = async (files: File[]) => {
      const into = doc, pictures: Picture[] = [], not: string[] = [];
      for (const f of files) {
        try {
          if (!IMAGE_TYPES.includes(f.type)) throw new Error('another type');
          const width = await measure(f);
          // No wider than the column, so its width is what is seen; an SVG may have no size of its own. A Markdown file
          // says no width: there, every app shows a picture as wide as it is, if it fits.
          pictures.push({ src: await ctx.attachments.add(f, f.name), alt: '', width: width && !inFile() ? Math.min(width, COLUMN) : null });
        } catch {
          not.push(f.name || 'the file');
        }
      }
      if (not.length) ctx.notify(`Not an image this editor can show: ${not.join(', ')}.`, { kind: 'error', area: true });
      if (!pictures.length || doc !== into) return;
      if (raw()) return self.format({ insert: pictures.map(p => (inFile() ? `![](${convert.addressOf(p.src)})` : `![](<${p.src}>)`)).join('\n') });
      if (!rich) return;
      flush();
      const { from, to } = rich.view.state.selection;
      // One for the picture that is selected takes its place, and keeps its description and width.
      if (pictures.length === 1 && picked()) setImage(from, 'src', pictures[0]!.src, 'Replace Image');
      else ctx.commands.run('text.image', { doc, from, to, images: pictures });
      rich.view.focus();
    };
    const setImage = (pos: number, name: 'src' | 'width', value: Json, label: string) => {
      const item = itemOf(pointerAt(rich!.view.state.doc, pos));
      if (item) ctx.commands.run(inFile() ? 'text.set' : 'data.set', { doc, path: `${item}/attrs/${name}`, value, label });
    };
    const askImage = () => {
      if (plain()) return self.format({ insert: '' });
      // In this editor's own window: the browser opens a picker only for the one that was clicked.
      const input = host.ownerDocument.createElement('input');
      input.type = 'file';
      input.multiple = raw() || !picked();
      input.accept = IMAGE_TYPES.join();
      input.addEventListener('change', () => void insertImages([...(input.files ?? [])]));
      input.click();
    };
    /** Pictures that were not found, to look again when files arrive. */
    const retry = new Set<() => void>();

    // ---- Find and Replace ----
    let runs: { of: PMNode; list: ReturnType<typeof textRuns> } | undefined;
    const textsNow = () => {
      const d = rich?.view.state.doc;
      if (!d) return [];
      return (runs?.of === d ? runs : (runs = { of: d, list: textRuns(d) })).list;
    };
    const rangeOf = (m: FindMatch) => {
      const { start } = textsNow()[m.text]!;
      return { from: start + m.from, to: start + m.to };
    };
    const find: FindTarget = {
      texts: () => (raw() ? (doc ? [source.value()] : []) : textsNow().map(t => t.text)),
      at() {
        if (raw()) return doc ? { text: 0, from: source.place().from, to: source.place().to } : undefined;
        if (!rich) return undefined;
        const { from, to } = rich.view.state.selection, list = textsNow();
        // The last run that starts before the selection, or the next one if it is in none.
        let i = list.findIndex(t => t.start + t.text.length >= from);
        if (i < 0) i = list.length - 1;
        const t = list[i]!, at = Math.max(0, Math.min(from - t.start, t.text.length)), end = to - t.start;
        return { text: i, from: at, to: from >= t.start && end >= at && end <= t.text.length ? end : at };
      },
      show: (matches, active) => (raw() ? source.mark(matches, active) : rich?.mark(matches.map(rangeOf), active)),
      select(m) {
        if (raw()) return source.select(m.from, m.to);
        const { from, to } = rangeOf(m), { view } = rich!;
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)).scrollIntoView());
      },
      get replace() {
        return reading() ? undefined : replace;
      },
      focus: () => (raw() ? source.focus() : rich && reading() ? rich.view.dom.focus({ preventScroll: true }) : rich?.view.focus()),
    };
    function replace(matches: readonly FindMatch[], by: string) {
      if (!raw()) return void ctx.commands.run('text.replace', { doc, ranges: matches.map(rangeOf).map(r => [r.from, r.to]), text: by });
      let t = '', end = 0;
      const old = source.value(), label = matches.length > 1 ? `Replace ${matches.length} Matches` : 'Replace';
      for (const m of matches) {
        t += old.slice(end, m.from) + by;
        end = m.to;
      }
      t += old.slice(end);
      if (isText()) return ctx.data.change(doc!, label, d => void (d.text = typed(textOf(ctx.data.get(doc!)), t)));
      const now = convert.fromSource(t, base!), diff = changedBlocks(base!, now);
      if (diff) ctx.commands.run('text.blocks', { doc, ...diff, label });
    }

    // ---- the Document ----
    const source: Source = createSource({
      typed() {
        if (doc) ctx.data.defer(doc, commitSource);
        if (plain()) recount();
      },
      moved: () => {
        linkBtn.hidden = !linkHere();
        pushFromSource();
      },
      focus: () => front(),
      blur: () => flush(),
      undo: () => ctx.commands.run('screen.undo'),
      redo: () => ctx.commands.run('screen.redo'),
      files: f => !plain() && (void insertImages(f), true),
      follow: () => {
        const href = linkHere();
        if (href) followLink(href);
      },
    });
    const linkHere = () => {
      if (raw()) return addressAt(source.value(), source.place().from, !plain());
      const s = rich?.view.state;
      return s && linkRange(s.doc, s.selection.from, s.selection.to).href;
    };
    source.wrap(wrapOn);
    const load = (cause = '') => {
      let next: PMNode | undefined;
      problem.remove();
      const was = fileText;
      fileText = undefined;
      if (isText() && raw()) source.set(textNow());
      else if (doc && inFile()) {
        const text = textNow();
        if (reading()) next = previewOf(text);
        else {
          // What was edited here is there as it was typed. A change from elsewhere is read again.
          next = was === text && rich ? rich.view.state.doc : pageOf(text).doc;
          fileText = text;
        }
      } else if (doc) {
        try {
          next = parse(ctx.data.get(doc));
        } catch (e) {
          problem.replaceChildren(h('b', { textContent: 'This Rich Text cannot be shown' }), `${e instanceof Error ? e.message : String(e)}. It is left as it is.`);
          host.parentElement?.append(problem);
        }
      }
      if (next && as === 'markdown') {
        const to = next;
        // What was typed here comes back as it was typed. A change from elsewhere is written out again.
        if (!base || changedBlocks(base, to)) {
          source.set(convert.toSource(to));
          base = to;
        }
        next = undefined;
      } else base = undefined;
      source.hide(!doc || !raw() || !(isText() || base));
      host.hidden = !next;
      if (!next) {
        closeLink();
        rich?.view.destroy();
        rich = undefined;
      } else if (rich) {
        rich.show(next, cause);
        rich.relock();
      }
      else {
        rich = createView(host, next, {
          typed: () => doc && ctx.data.defer(doc, commit),
          moved: () => {
            if (!rich) return;
            refresh();
            pushSelection();
          },
          focus: front,
          blur: flush,
          undo: () => ctx.commands.run('screen.undo'),
          redo: () => ctx.commands.run('screen.redo'),
          files: f => void insertImages(f),
          links: { open: followLink, tip: (el, href) => void ctx.tooltips.set(el, () => ({ title: href, text: `${reading() ? 'Click' : CLICK} to open it.` })) },
          locked: reading,
          images: {
            get: async src => (isAttachment(src) ? (doc ? ctx.attachments.get(doc, src) : undefined) : convert.pictureIn(src)),
            onChange: f => (retry.add(f), () => void retry.delete(f)),
            resize(pos, width) {
              if (!doc || !rich || reading()) return;
              flush();
              setImage(pos, 'width', width, 'Resize Image');
            },
          },
        });
      }
      saved = rich?.view.state.doc;
      ctx.area.setTitle(doc && !hasHeader ? (ctx.data.info(doc)?.name ?? '') : '');
      refresh();
      recount();
      pushSelection();
    };
    const show = (d: string | undefined) => {
      if (d !== doc) {
        flush();
        base = undefined;
        // Another Document: a new view, with its own caret and scroll.
        rich?.view.destroy();
        rich = undefined;
        host.scrollTop = 0;
      }
      doc = d;
      ctx.data.show(doc);
      load();
    };
    /** Go to what is selected in the Document. */
    const goToSelected = () => goToItem(doc && ctx.data.selection(doc).active);
    /** Show a Document where it was left, or at what was picked in it elsewhere. */
    const open = (d: string | undefined) => {
      show(d);
      goToSelected();
    };

    const self: Live = {
      doc: () => doc,
      rich: () => (reading() ? undefined : rich),
      reading,
      focused: () => !!(rich ? rich.view.hasFocus() : source.focused()),
      take(steps, text, caret) {
        rich!.take(steps, caret);
        saved = rich!.view.state.doc;
        fileText = text;
      },
      focus: () => find.focus(),
      askLink: () => (raw() || reading() ? self.format({ mark: 'link' }) : askLink()),
      openLink: () => followLink(linkHere()),
      goToLine(line) {
        if (!raw()) return;
        const lines = source.value().split('\n'), n = Math.max(1, Math.min(line, lines.length));
        const from = lines.slice(0, n - 1).reduce((at, l) => at + l.length + 1, 0);
        source.focus();
        source.select(from, from + lines[n - 1]!.length);
      },
      askImage: () => (reading() ? self.format({ insert: '' }) : askImage()),
      source: () => (doc && raw() ? source : undefined),
      format(f) {
        if (reading()) return ctx.notify(`This is a preview, to read. To change the text, choose “Formatted” in the header.`, { area: true });
        if (plain()) return ctx.notify(kindNow() === TEXT ? 'This is plain text. To format it, click “Make Rich Text” in the header.' : 'This is the text of a file, which has no formats.', { area: true });
        if (base || inFile()) source.edit(formatted(source.place(), f));
      },
      view(to) {
        if (plain()) return ctx.notify(kindNow() === TEXT ? 'This is plain text, which has no other view. “Make Rich Text” in the header changes that.' : 'This is the text of a file, which has no other view.', { area: true });
        const was = now(), v = to ?? (was === 'formatted' ? 'markdown' : 'formatted');
        if (v === was) return;
        flush();
        closeLink();
        as = v;
        const same = rich;
        load();
        // The same text in the same place: it stays where it was scrolled to.
        if (!rich || rich !== same) goToSelected();
        // Find looks in what is shown now.
        ctx.data.show(doc);
        find.focus();
      },
    };
    /** The caret or a press in this Area: Commands mean this editor from now on. */
    const front = () => {
      const i = live.indexOf(self);
      if (i > 0) live.unshift(...live.splice(i, 1));
    };
    let off = () => {};
    return {
      mount(r) {
        style();
        r.main.append(host, ...source.els);
        // Text the Text Editor kept itself before 0.10.1 becomes a Document, so nothing the user wrote is lost.
        if (initial?.text !== undefined && !ctx.data.info(initial.doc ?? '')) doc = ctx.data.add({ kind: TEXT, name: 'Notes' }, { text: initial.text });
        const picker = h('span');
        hasHeader = !!r.header;
        r.header?.append(picker, views, ...tools, richBtn, wrapBtn, linkBtn, words);
        show(doc);
        const offSelector = r.header ? ctx.data.selector(picker, { kind: [MARKDOWN, TEXT, RICH], plain: true, pick: open, empty: r.main }) : () => {};
        live.push(self);
        toLine();
        const offData = ctx.data.onChange(e => {
          if (e.type === 'documents') {
            if (doc && !ctx.data.info(doc)) show(undefined);
            else if (doc && !hasHeader) ctx.area.setTitle(ctx.data.info(doc)?.name ?? '');
          } else if (e.type === 'data' && e.doc === doc) load(e.cause);
          // Picked somewhere else, such as the Outliner: go there. The caret in a Text Editor also sets it.
          else if (e.type === 'selection' && e.doc === doc && !live.some(x => x.doc() === doc && x.focused())) goToItem(ctx.data.selection(doc).active);
        });
        const offFiles = ctx.attachments.onChange(() => [...retry].forEach(f => f()));
        off = () => {
          flush();
          offData();
          offFiles();
          offSelector();
          closeLink();
          live.splice(live.indexOf(self), 1);
          rich?.view.destroy();
          rich = undefined;
        };
      },
      activate: front,
      find,
      resize: () => source.resize(),
      getState: () => ({ doc: doc ?? null, ...(as === 'formatted' ? {} : { view: as }), ...(wrapOn ? {} : { wrap: false }) }),
      dispose: () => off(),
    };
  },
};

// ---- The Plugin (plugin.json declares the rest) ----

export const editors = [textEditor];
export const documentKinds = [markdownKind, textKind, richKind];
export const formats: DocumentFormat[] = [
  textFormat,
  ...markdownFormats,
  { id: 'richtext.markdown', write: convert.writeMarkdown },
  { id: 'richtext.html', write: convert.writeHtml },
  { id: 'richtext.text', write: convert.writeText },
];

/** Where a Command works: a Document, and two places in its text as ProseMirror counts them. */
interface Range {
  doc: string;
  from: number;
  to: number;
}

export function activate(ctx: PluginContext) {
  /** What a Document says, as rich text. */
  const contentOf = (doc: string) => (isMarkdown(ctx.data.info(doc)) ? richIn(ctx.data.get(doc)) : parse(ctx.data.get(doc)));
  /**
   * Change the text between two places, as one Undo step: in the Document, and in every editor that shows it.
   * `go`: the caret of the editor used last goes where the edit has it, such as in a cell of a new table.
   */
  function change(a: Range, label: string, edit: Edit, go = false) {
    ctx.data.flush(a.doc);
    const open = showing(a.doc);
    const doc = open[0]?.rich()!.view.state.doc ?? contentOf(a.doc);
    const r = edited(doc, a.from, a.to, edit);
    if (r.doc.eq(doc)) return;
    if (isMarkdown(ctx.data.info(a.doc))) {
      const was = ctx.data.get(a.doc), text = editIn(was, r.doc);
      // One that shows something else, such as an empty paragraph more, reads the file again.
      for (const [i, e] of open.entries()) if (e.rich()!.view.state.doc.eq(doc)) e.take(r.steps, shown(text), go && !i ? r.caret : undefined);
      return void (text !== textOf(was) && ctx.data.change(a.doc, label, d => void (d.text = text)));
    }
    for (const [i, e] of open.entries()) e.take(r.steps, undefined, go && !i ? r.caret : undefined);
    ctx.data.change(a.doc, label, d => void (d.content = r.doc.toJSON().content));
  }
  /** Without a Document in its arguments, a Command means the selection in the Text Editor focused last. */
  function here(): Range & { text: PMNode; view: RichView['view']; editor: Live } {
    const editor = live.find(e => e.rich());
    if (!editor) throw new Error('No Document is open in a Text Editor.');
    const view = editor.rich()!.view;
    const { from, to } = view.state.selection;
    return { doc: editor.doc()!, from, to, text: view.state.doc, view, editor };
  }

  /** The same, where the text is being edited as it is written: its signs change, and what that makes is one step of typing. */
  const written = (f: Format) => {
    const e = using();
    if (!e || e.rich()) return false;
    e.format(f);
    return true;
  };
  /** Make a Text a Rich Text, or the other way round: the Document stays the same one, in every editor. */
  const become = (id: string, kind: string, label: string, ending: string, to: (doc: string) => Json) =>
    ctx.commands.register<{ doc?: string }>({
      id,
      run(a) {
        const e = a?.doc === undefined ? using() : undefined;
        // To be read here: it says how to change it.
        if (e?.reading()) return e.format({ insert: '' });
        const doc = a?.doc ?? e?.doc();
        const info = doc && ctx.data.info(doc);
        if (!info) throw new Error('No Document is open in a Text Editor.');
        if (![TEXT, RICH, MARKDOWN].includes(info.kind)) return ctx.notify(`“${info.name}” stays as it is: its file is for another editor too.`);
        const now = isMarkdown(info) ? MARKDOWN : info.kind;
        if (now === kind || (now === RICH && id === 'text.rich')) return ctx.notify(`“${info.name}” is ${kind === TEXT ? 'plain text' : id === 'text.rich' ? 'Rich Text' : 'a Markdown file'} already.`);
        ctx.data.flush(doc);
        // The user's own properties come along: a plain file has them beside it.
        const was = ctx.data.get(doc) as { properties?: Json; beside?: { properties?: Json } };
        const own = was.properties ?? was.beside?.properties;
        // The file says by its ending what is in it.
        const name = now === RICH ? undefined : info.name.replace(/(?<=[^.\s])\.[a-z][a-z0-9]{0,11}$/i, ending);
        ctx.data.convert(doc, kind, { ...(to(doc) as object), ...(own ? { beside: { properties: own } } : {}) }, label, name);
        // To go on writing: the button that was pressed is gone.
        if (live[0]?.doc() === doc) live[0].focus();
      },
    });
  become('text.rich', MARKDOWN, 'Make Rich Text', '.md', doc => ({ text: fileOf(parse(convert.richOf(shown(textOf(ctx.data.get(doc)))))) }));
  become('text.markdown', MARKDOWN, 'Make It a Markdown File', '.md', doc => ({ text: fileOf(contentOf(doc)) }));
  become('text.plain', TEXT, 'Make Plain Text', '.txt', doc => ({ text: convert.plainText(contentOf(doc), true) }));
  // One value of a Markdown file, by its place in what the file says: a picture's width, or the text of a heading.
  ctx.commands.register<{ doc: string; path: string; value: Json; label?: string }>({
    id: 'text.set',
    run: a => ctx.data.change(a.doc, a.label ?? 'Change Text', d => void (d.text = setIn(ctx.data.get(a.doc), a.path, a.value))),
  });
  ctx.commands.register<Partial<Range> & { do: TableDo }>({
    id: 'text.table',
    run(a) {
      if (a.doc !== undefined) return change(a as Range, TABLE[a.do] ?? 'Table', tableEdit(a.do), true);
      // As it is written, a table is typed: one to start from.
      if (written({ insert: '\n| Column | Column | Column |\n| --- | --- | --- |\n|  |  |  |\n' })) return;
      const at = here();
      return ctx.commands.run('text.table', { doc: at.doc, from: at.from, to: at.to, do: a.do });
    },
  });
  ctx.commands.register<{ doc: string; ending: string }>({
    id: 'text.endings',
    run: a => a.ending !== 'mixed' && ctx.data.change(a.doc, 'Change Line Endings', d => void (d.text = withEndings(textOf(d), a.ending))),
  });
  // Not an Undo step: it changes what is seen, not the text.
  ctx.commands.register<{ as?: View }>({
    id: 'text.view',
    run(a) {
      const e = using();
      if (!e) throw new Error('No Document is open in a Text Editor.');
      e.view(a?.as === 'formatted' || a?.as === 'markdown' || a?.as === 'preview' ? a.as : undefined);
    },
  });

  ctx.commands.register<Partial<Range> & { mark: MarkName; on?: boolean; href?: string }>({
    id: 'text.mark',
    run(a) {
      if (!isMark(a?.mark)) throw new Error(`There is no format called “${String(a?.mark)}”.`);
      const { mark } = a;
      if (a.doc === undefined) {
        if (written({ mark })) return;
        const at = here();
        if (mark === 'link') return at.editor.askLink();
        if (at.from === at.to) {
          // Nothing selected: it holds for what is typed next, which is not a change yet.
          const type = schema.marks[mark]!, s = at.view.state;
          const on = a.on ?? !type.isInSet(s.storedMarks ?? s.selection.$from.marks());
          return at.view.dispatch(on ? s.tr.addStoredMark(type.create()) : s.tr.removeStoredMark(type));
        }
        return ctx.commands.run('text.mark', { doc: at.doc, from: at.from, to: at.to, mark, on: a.on ?? !hasMark(at.text, at.from, at.to, mark) });
      }
      const on = a.on ?? true;
      change(a as Range, on ? MARKS[mark] : `Remove ${MARKS[mark]}`, markEdit(mark, on, a.href));
    },
  });
  ctx.commands.register<Partial<Range> & { style: StyleName }>({
    id: 'text.style',
    run(a) {
      if (a.doc !== undefined) return change(a as Range, STYLES[a.style] ?? 'Style', styleEdit(a.style));
      if (written({ style: a.style })) return;
      const at = here();
      return ctx.commands.run('text.style', { doc: at.doc, from: at.from, to: at.to, style: a.style });
    },
  });
  ctx.commands.register<Partial<Range> & { in: WrapName; on?: boolean }>({
    id: 'text.wrap',
    run(a) {
      const on = a.on ?? true;
      if (a.doc !== undefined) return change(a as Range, on ? WRAPS[a.in] : `Remove ${WRAPS[a.in]}`, wrapEdit(a.in, on));
      if (written({ wrap: a.in })) return;
      const at = here();
      return ctx.commands.run('text.wrap', { doc: at.doc, from: at.from, to: at.to, in: a.in, on: a.on ?? !wrapsAt(at.text, at.from).has(a.in) });
    },
  });
  ctx.commands.register({ id: 'text.link', run: () => written({ mark: 'link' }) || here().editor.askLink() });
  ctx.commands.register<{ doc: string; line: number }>({
    id: 'text.goToLine',
    run: a => {
      if (!a || !ctx.data.info(a.doc)) return false;
      lineTo = a;
      if (!ctx.commands.run('data.show', { doc: a.doc, editor: 'text' })) return void (lineTo = undefined);
      // Lines are of the text as it is written.
      const e = live.find(x => x.doc() === a.doc);
      if (e && !e.source()) e.view('markdown');
      toLine();
    },
  });
  // It looks up the link, then runs `app.openLink` with its address.
  ctx.commands.register({ id: 'text.openLink', run: () => (using() ?? here().editor).openLink() });
  ctx.commands.register<Partial<Range> & { images?: Picture[] }>({
    id: 'text.image',
    run(a) {
      if (a?.doc === undefined) return (using() ?? here().editor).askImage();
      const images = a.images ?? [];
      change(a as Range, images.length > 1 ? `Insert ${images.length} Images` : 'Insert Image', imageEdit(images));
    },
  });
  // Replace in the Find bar: the places, not what was looked for, so running it again does the same.
  ctx.commands.register<{ doc: string; ranges: [number, number][]; text: string }>({
    id: 'text.replace',
    run: a => change({ doc: a.doc, from: 0, to: 0 }, a.ranges.length > 1 ? `Replace ${a.ranges.length} Matches` : 'Replace', textEdit(a.ranges, a.text)),
  });
  // What typing does, once it pauses. It needs no editor and no places in the text, only blocks.
  ctx.commands.register<{ doc: string; at: number; remove: number; insert: Blocks; label?: string }>({
    id: 'text.blocks',
    run(a) {
      for (const b of a.insert) schema.nodeFromJSON(b).check();
      if (isMarkdown(ctx.data.info(a.doc))) {
        const blocks = [...(contentOf(a.doc).toJSON() as { content: Json[] }).content];
        blocks.splice(a.at, a.remove, ...a.insert);
        return ctx.data.change(a.doc, a.label ?? 'Type Text', d => void (d.text = editIn(ctx.data.get(a.doc), parse({ content: blocks }))));
      }
      ctx.data.change(a.doc, a.label ?? 'Type Text', d => void d.content.splice(a.at, a.remove, ...a.insert));
    },
  });
}
