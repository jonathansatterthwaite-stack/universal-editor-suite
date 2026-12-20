/**
 * The Flow editor (docs/SUITE.md §4, Phase 1): the word processor's text, as rich text or as its Markdown. A Flow
 * Document is plain JSON; ProseMirror edits it here and stays inside this Plugin (docs/adr/0005). It also edits Text
 * Documents (text.ts), which have no formatting, in the same field as the Markdown. Every change is a Command with full arguments, so the
 * Undo History can name it and it can run again, with or without an editor open.
 */
import type { DocumentFormat, DocumentKind, EditorContext, EditorType, FindMatch, FindTarget, PluginContext } from '@chimerikal/plugin-api';
import type { Node as PMNode } from 'prosemirror-model';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { Step } from 'prosemirror-transform';
import { IMAGE_TYPES, measure } from './image';
import {
  MARKS, STYLES, WRAPS, changedBlocks, count, describe, edited, emptyFlow, hasMark, headings, imageEdit, images, isMark, markEdit, outline, parse,
  pointerAt, positionOf, safeHref, schema, styleAt, styleEdit, textEdit, textRuns, wrapEdit, wrapsAt, type Blocks, type Edit, type MarkName, type Picture, type StyleName, type WrapName,
} from './model';
import { createSource, formatted, type Format, type Source } from './source';
import { style } from './style';
import { TEXT, textFormat, textKind, textOf } from './text';
import { createView, type FlowView } from './view';

const KIND = 'flow';
/** The widest the text gets (style.ts: 760 without its margins). */
const COLUMN = 664;

export const flowKind: DocumentKind = {
  id: KIND,
  create: emptyFlow,
  items: outline,
  itemName: (data, item) => headings(data).find(h => h.item === item)?.text ?? images(data).find(p => p.item === item)?.name,
  describe,
};

export type View = 'rich' | 'markdown';
export interface FlowState {
  doc?: string;
  /** How a Flow is shown. A Text is always as it is written. */
  view?: View;
  /** Wrap long lines of text as it is written. */
  wrap?: boolean;
  /** The text the Text Editor had before it edited Documents (0.10.1): it becomes one the first time. */
  text?: string;
}

/** An open Flow editor, for the Commands. */
interface Live {
  doc(): string | undefined;
  flow(): FlowView | undefined;
  /** Where the text is being edited as it is written; undefined in the rich text. */
  source(): Source | undefined;
  /** Put a format on the text as it is written, by Markdown's signs. */
  format(f: Format): void;
  view(as: View): void;
  /** Steps a Command made, already in the Document (or about to be). */
  take(steps: readonly Step[]): void;
  askLink(): void;
  askImage(): void;
}
/** The one focused last first: a Command without arguments means that one. */
const live: Live[] = [];
const showing = (doc: string) => live.filter(e => e.doc() === doc && e.flow());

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

const flowEditor: EditorType<FlowState> = {
  id: 'flow',
  create(ctx: EditorContext, initial) {
    const docs = () => [KIND, TEXT].flatMap(k => ctx.data.documents().filter(d => d.kind === k));
    let doc = docs().find(d => d.id === initial?.doc)?.id ?? docs()[0]?.id;
    let flow: FlowView | undefined;
    /** The text as it is in the Document: what differs from it on screen is still being typed. */
    let saved: PMNode | undefined;
    let hasHeader = false;
    let as: View = initial?.view === 'markdown' ? 'markdown' : 'rich';
    let wrapOn = initial?.wrap ?? true;
    const isText = () => !!doc && ctx.data.info(doc)?.kind === TEXT;
    /** The text is shown as it is written, not as rich text. */
    const raw = () => isText() || as === 'markdown';
    /** The Flow whose Markdown is in the field. */
    let base: PMNode | undefined;
    let convert: typeof import('./formats') | undefined;
    const host = h('div', { className: 'fl' });
    const problem = h('div', { className: 'fl-problem' });
    const words = h('span', { className: 'fl-words' });

    const commitSource = () => {
      if (!doc || !ctx.data.info(doc)) return;
      const text = source.value();
      if (isText()) return void (text !== textOf(ctx.data.get(doc)) && ctx.data.change(doc, 'Type Text', () => ({ text })));
      if (!base || !convert) return;
      const now = convert.fromSource(text, base), diff = changedBlocks(base, now);
      base = now;
      if (diff) ctx.commands.run('flow.blocks', { doc, ...diff });
    };
    const commit = () => {
      if (!doc || !flow || !saved || !ctx.data.info(doc)) return;
      const now = flow.view.state.doc;
      const diff = changedBlocks(saved, now);
      saved = now;
      if (diff) ctx.commands.run('flow.blocks', { doc, ...diff });
    };
    const flush = () => doc && ctx.data.flush(doc);

    // ---- header: what the text at the caret is, and how to change it ----
    const run = (command: string, args: object) => () => {
      ctx.commands.run(command, args);
      find.focus();
    };
    const buttons: { el: HTMLButtonElement; on(doc: PMNode, from: number, to: number): boolean }[] = [];
    const button = (text: string, name: string, command: string, args: object | undefined, on: (doc: PMNode, from: number, to: number) => boolean, css = '') => {
      const el = h('button', { className: 'fl-hbtn', type: 'button', textContent: text });
      el.style.cssText = css;
      el.setAttribute('aria-label', name);
      el.addEventListener('click', args ? run(command, args) : () => void ctx.commands.run(command));
      ctx.tooltips.set(el, { title: name, command, ...(args ? { args } : {}) });
      buttons.push({ el, on });
      return el;
    };
    const stored = (m: MarkName) => {
      const s = flow!.view.state;
      return !!schema.marks[m]!.isInSet(s.storedMarks ?? s.selection.$from.marks());
    };
    const mark = (m: MarkName, text: string, css?: string) =>
      button(text, MARKS[m], 'flow.mark', { mark: m }, (d, a, b) => (a === b ? stored(m) : hasMark(d, a, b, m)), css);
    const inList = (w: WrapName, text: string) => button(text, WRAPS[w], 'flow.wrap', { in: w }, (d, a) => wrapsAt(d, a).has(w));
    const styleBtn = h('button', { className: 'fl-hbtn fl-style', type: 'button' });
    styleBtn.setAttribute('aria-haspopup', 'menu');
    styleBtn.addEventListener('click', () => {
      const s = flow?.view.state;
      const now = s && styleAt(s.doc, s.selection.from);
      ctx.menu.open(styleBtn, (Object.keys(STYLES) as StyleName[]).map(k => ({ label: STYLES[k], checked: k === now, run: run('flow.style', { style: k }) })));
    });
    ctx.tooltips.set(styleBtn, { title: 'Style', text: 'What this paragraph is.' });
    const tools = [
      styleBtn,
      mark('bold', 'B', 'font-weight:700'), mark('italic', 'I', 'font-style:italic'), mark('underline', 'U', 'text-decoration:underline'),
      mark('strike', 'S', 'text-decoration:line-through'), mark('code', '<>', 'font-family:var(--mono)'),
      button('Link', 'Link', 'flow.link', undefined, (d, a, b) => linkRange(d, a, b).href !== undefined),
      button('Image', 'Image', 'flow.image', undefined, (d, a) => d.nodeAt(a)?.type.name === 'image' && flow!.view.state.selection instanceof NodeSelection),
      inList('bullets', '•'), inList('numbers', '1.'), inList('quote', '❝'),
    ];
    const views = h('span', { className: 'fl-views' });
    views.setAttribute('role', 'group');
    views.setAttribute('aria-label', 'Show as');
    const viewButtons = (Object.entries({ rich: ['Rich Text', 'The text as it looks.'], markdown: ['Markdown', 'The same text as it is written in Markdown, the signs for headings, lists and the rest with it.'] }) as [View, [string, string]][]).map(([v, [title, text]]) => {
      const el = h('button', { className: 'fl-hbtn', type: 'button', textContent: title });
      el.addEventListener('click', () => ctx.commands.run('flow.view', { as: v }));
      ctx.tooltips.set(el, { title, text, command: 'flow.view' });
      views.append(el);
      return [v, el] as const;
    });
    const wrapBtn = h('button', { className: 'fl-hbtn', type: 'button', textContent: 'Wrap' });
    ctx.tooltips.set(wrapBtn, { title: 'Wrap', text: 'Go on with a long line on the next one, instead of past the edge.' });
    wrapBtn.addEventListener('click', () => {
      wrapOn = !wrapOn;
      source.wrap(wrapOn);
      refresh();
    });
    // A press must not take the focus, and with it the selection, out of the text.
    for (const b of tools) b.addEventListener('mousedown', e => e.preventDefault());

    const refresh = () => {
      const ready = !!flow || (raw() && !!doc && (isText() || !!base));
      for (const el of tools) el.hidden = !ready || isText();
      words.hidden = !ready;
      views.hidden = !doc || isText();
      wrapBtn.hidden = !ready || !!flow;
      wrapBtn.setAttribute('aria-pressed', String(wrapOn));
      for (const [v, el] of viewButtons) el.setAttribute('aria-pressed', String(v === as));
      if (!flow) {
        styleBtn.textContent = 'Style ▾';
        for (const b of buttons) b.el.setAttribute('aria-pressed', 'false');
        return;
      }
      const { doc: d, selection: s } = flow.view.state;
      const block = s instanceof NodeSelection ? undefined : styleAt(d, s.from);
      styleBtn.textContent = `${block ? STYLES[block] : s.$from.parent.type.name === 'heading' ? `Heading ${s.$from.parent.attrs.level}` : 'Style'} ▾`;
      for (const b of buttons) b.el.setAttribute('aria-pressed', String(b.on(d, s.from, s.to)));
    };
    const recount = () => {
      if (isText()) {
        const t = source.value(), lines = t.split('\n').length;
        words.textContent = `${lines.toLocaleString()} ${lines === 1 ? 'line' : 'lines'} · ${t.length.toLocaleString()} ${t.length === 1 ? 'character' : 'characters'}`;
        return;
      }
      const n = doc ? count(ctx.data.get(doc)).words : 0;
      words.textContent = `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`;
    };

    // ---- the Selection: the picture selected, or the section the caret is in ----
    const pushSelection = () => {
      // While something is still being typed, places in the text are not the Document's yet.
      if (!doc || !flow || flow.view.state.doc !== saved || !flow.view.hasFocus()) return;
      const d = flow.view.state.doc, s = flow.view.state.selection;
      if (s instanceof NodeSelection && s.node.type.name === 'image') return ctx.data.select(doc, [pointerAt(d, s.from)]);
      let i = s.$head.index(0);
      if (i >= d.childCount) i = d.childCount - 1;
      while (i >= 0 && d.child(i).type.name !== 'heading') i--;
      ctx.data.select(doc, i < 0 ? [] : [`/content/${i}`]);
    };
    /** The same from the text as it is written: the caret's section. */
    let marks: { text: string; at: number[] } | undefined;
    const headingsNow = () => {
      const text = source.value();
      return (marks?.text === text ? marks : (marks = { text, at: convert!.headingsIn(text) })).at;
    };
    const sections = () => base!.children.flatMap((n, i) => (n.type.name === 'heading' ? [i] : []));
    const pushFromSource = () => {
      if (!doc || !base || !convert || isText() || !source.focused()) return;
      const at = headingsNow(), list = sections();
      // Not the same headings: it is still being typed, or it has some in HTML.
      if (at.length !== list.length) return;
      const n = at.filter(p => p <= source.place().from).length;
      ctx.data.select(doc, n ? [`/content/${list[n - 1]}`] : []);
    };
    const goToSource = (item: string) => {
      if (!base || !convert || isText()) return;
      const pos = positionOf(base, item), node = pos === undefined ? null : base.nodeAt(pos);
      if (node?.type.name === 'image') {
        const at = source.value().indexOf(String(node.attrs.src));
        return void (at >= 0 && source.select(at, at + String(node.attrs.src).length));
      }
      const at = headingsNow(), list = sections(), n = list.indexOf(Number(/^\/content\/(\d+)$/.exec(item)?.[1] ?? NaN));
      if (n >= 0 && at.length === list.length) source.select(at[n]!, at[n]!, true);
    };
    const goToItem = (item: string | undefined) => {
      if (item && raw()) return goToSource(item);
      const pos = flow && item ? positionOf(flow.view.state.doc, item) : undefined;
      if (!flow || pos === undefined) return;
      const { state } = flow.view, image = state.doc.nodeAt(pos)?.type.name === 'image';
      if (image) flow.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
      (flow.view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: image ? 'nearest' : 'start' });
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
      if (!flow || !doc) return;
      closeLink();
      const { view } = flow;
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
        if (from !== to) return void ctx.commands.run('flow.mark', { doc, from, to, mark: 'link', on: true, href });
        // No text to make a link of: the address itself becomes the text.
        view.dispatch(view.state.tr.replaceSelectionWith(schema.text(href, [schema.marks.link!.create({ href })]), false));
        flush();
      };
      const form = h('form', { className: 'fl-link' }, input, h('button', { type: 'submit', textContent: was.href ? 'Change' : 'Link' }));
      if (was.href) {
        const off = h('button', { type: 'button', textContent: 'Remove' });
        off.addEventListener('click', () => {
          const { from, to } = range();
          done();
          ctx.commands.run('flow.mark', { doc, from, to, mark: 'link', on: false });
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

    // ---- pictures ----
    const insertImages = async (files: File[]) => {
      const into = doc, pictures: Picture[] = [], not: string[] = [];
      for (const f of files) {
        try {
          if (!IMAGE_TYPES.test(f.type)) throw new Error('another type');
          const width = await measure(f);
          // No wider than the column, so its width is what is seen; an SVG may have no size of its own.
          pictures.push({ src: await ctx.attachments.add(f, f.name), alt: '', width: width ? Math.min(width, COLUMN) : null });
        } catch {
          not.push(f.name || 'the file');
        }
      }
      if (not.length) ctx.notify(`Not an image this editor can show: ${not.join(', ')}.`, { kind: 'error', area: true });
      if (!pictures.length || doc !== into) return;
      if (raw()) return self.format({ insert: pictures.map(p => `![](<${p.src}>)`).join('\n') });
      if (!flow) return;
      flush();
      const { from, to } = flow.view.state.selection;
      ctx.commands.run('flow.image', { doc, from, to, images: pictures });
      flow.view.focus();
    };
    const askImage = () => {
      // In this editor's own window: the browser opens a picker only for the one that was clicked.
      const input = host.ownerDocument.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = 'image/*';
      input.addEventListener('change', () => void insertImages([...(input.files ?? [])]));
      input.click();
    };
    /** Pictures that were not found, to look again when files arrive. */
    const retry = new Set<() => void>();

    // ---- Find and Replace ----
    let runs: { of: PMNode; list: ReturnType<typeof textRuns> } | undefined;
    const textsNow = () => {
      const d = flow?.view.state.doc;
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
        if (!flow) return undefined;
        const { from, to } = flow.view.state.selection, list = textsNow();
        // The last run that starts before the selection, or the next one if it is in none.
        let i = list.findIndex(t => t.start + t.text.length >= from);
        if (i < 0) i = list.length - 1;
        const t = list[i]!, at = Math.max(0, Math.min(from - t.start, t.text.length)), end = to - t.start;
        return { text: i, from: at, to: from >= t.start && end >= at && end <= t.text.length ? end : at };
      },
      show: (matches, active) => (raw() ? source.mark(matches, active) : flow?.mark(matches.map(rangeOf), active)),
      select(m) {
        if (raw()) return source.select(m.from, m.to);
        const { from, to } = rangeOf(m), { view } = flow!;
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)).scrollIntoView());
      },
      replace(matches, by) {
        if (!raw()) return void ctx.commands.run('flow.replace', { doc, ranges: matches.map(rangeOf).map(r => [r.from, r.to]), text: by });
        let t = '', end = 0;
        const old = source.value(), label = matches.length > 1 ? `Replace ${matches.length} Matches` : 'Replace';
        for (const m of matches) {
          t += old.slice(end, m.from) + by;
          end = m.to;
        }
        t += old.slice(end);
        if (isText()) return ctx.data.change(doc!, label, () => ({ text: t }));
        const now = convert!.fromSource(t, base!), diff = changedBlocks(base!, now);
        if (diff) ctx.commands.run('flow.blocks', { doc, ...diff, label });
      },
      focus: () => (raw() ? source.focus() : flow?.view.focus()),
    };

    // ---- the Document ----
    const source: Source = createSource({
      typed() {
        if (doc) ctx.data.defer(doc, commitSource);
        if (isText()) recount();
      },
      moved: () => pushFromSource(),
      focus: () => front(),
      blur: () => flush(),
      undo: () => ctx.commands.run('screen.undo'),
      redo: () => ctx.commands.run('screen.redo'),
      files: f => !isText() && (void insertImages(f), true),
    });
    source.wrap(wrapOn);
    const load = (cause = '') => {
      let next: PMNode | undefined;
      problem.remove();
      if (isText()) source.set(textOf(ctx.data.get(doc!)));
      else if (doc) {
        try {
          next = parse(ctx.data.get(doc));
        } catch (e) {
          problem.replaceChildren(h('b', { textContent: 'This Flow cannot be shown' }), `${e instanceof Error ? e.message : String(e)}. It is left as it is.`);
          host.parentElement?.append(problem);
        }
      }
      if (next && as === 'markdown') {
        const to = next;
        // The code that reads and writes Markdown comes when it is first needed.
        if (!convert) void code().then(c => ((convert = c), raw() && !base && live.includes(self) && (load(), takeFocus && source.focus(), (takeFocus = false))), e => ctx.notify(`The Markdown cannot be shown: ${e instanceof Error ? e.message : String(e)}`, { kind: 'error', area: true }));
        // What was typed here comes back as it was typed. A change from elsewhere is written out again.
        else if (!base || changedBlocks(base, to)) {
          source.set(convert.toSource(to));
          base = to;
          if (goTo) goToSource(goTo);
          goTo = undefined;
        }
        next = undefined;
      } else base = undefined;
      source.hide(!doc || !(isText() || base));
      host.hidden = !next;
      if (!next) {
        closeLink();
        flow?.view.destroy();
        flow = undefined;
      } else if (flow) flow.show(next, cause);
      else {
        flow = createView(host, next, {
          typed: () => doc && ctx.data.defer(doc, commit),
          moved: () => {
            if (!flow) return;
            refresh();
            pushSelection();
          },
          focus: front,
          blur: flush,
          undo: () => ctx.commands.run('screen.undo'),
          redo: () => ctx.commands.run('screen.redo'),
          files: f => void insertImages(f),
          images: {
            get: src => (doc ? ctx.attachments.get(doc, src) : Promise.resolve(undefined)),
            onChange: f => (retry.add(f), () => void retry.delete(f)),
            resize(pos, width) {
              if (!doc || !flow) return;
              flush();
              ctx.commands.run('data.set', { doc, path: `${pointerAt(flow.view.state.doc, pos)}/attrs/width`, value: width, label: 'Resize Image' });
            },
          },
        });
      }
      saved = flow?.view.state.doc;
      ctx.area.setTitle(doc && !hasHeader ? (ctx.data.info(doc)?.name ?? '') : '');
      refresh();
      recount();
      pushSelection();
    };
    /** A place to go to once the Markdown is there. */
    let goTo: string | undefined;
    let takeFocus = false;
    const show = (d: string | undefined) => {
      if (d !== doc) {
        flush();
        base = undefined;
        // Another Document: a new view, with its own caret and scroll.
        flow?.view.destroy();
        flow = undefined;
        host.scrollTop = 0;
      }
      doc = d;
      ctx.data.show(doc);
      load();
    };
    /** Go to what is selected in the Document. */
    const goToSelected = () => {
      const item = doc && ctx.data.selection(doc).active;
      if (raw() && !base) goTo = item;
      else goToItem(item);
    };
    /** Show a Document where it was left, or at what was picked in it elsewhere. */
    const open = (d: string | undefined) => {
      show(d);
      goToSelected();
    };

    const self: Live = {
      doc: () => doc,
      flow: () => flow,
      take(steps) {
        flow!.take(steps);
        saved = flow!.view.state.doc;
      },
      askLink: () => (raw() ? self.format({ mark: 'link' }) : askLink()),
      askImage,
      source: () => (doc && raw() ? source : undefined),
      format(f) {
        if (isText()) return ctx.notify('A Text has no formatting. Make a Flow for that.', { area: true });
        if (base) source.edit(formatted(source.place(), f));
      },
      view(v) {
        if (isText()) return ctx.notify('A Text is only shown as it is written.', { area: true });
        if (v === as) return;
        flush();
        closeLink();
        as = v;
        load();
        goToSelected();
        takeFocus = raw() && !base;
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
        r.header?.append(picker, views, ...tools, wrapBtn, words);
        show(doc);
        const offSelector = r.header ? ctx.data.selector(picker, { kind: [KIND, TEXT], pick: open, empty: r.main }) : () => {};
        live.push(self);
        const offData = ctx.data.onChange(e => {
          if (e.type === 'documents') {
            if (!doc || !ctx.data.info(doc)) {
              const next = docs()[0]?.id;
              if (next !== doc) show(next);
            } else if (!hasHeader) ctx.area.setTitle(ctx.data.info(doc)?.name ?? '');
          } else if (e.type === 'data' && e.doc === doc) load(e.cause);
          // Picked somewhere else, such as the Outliner: go there. The caret in a Flow editor also sets it.
          else if (e.type === 'selection' && e.doc === doc && !live.some(x => x.doc() === doc && (x.flow()?.view.hasFocus() || x.source()?.focused()))) goToItem(ctx.data.selection(doc).active);
        });
        const offFiles = ctx.attachments.onChange(() => [...retry].forEach(f => f()));
        off = () => {
          flush();
          offData();
          offFiles();
          offSelector();
          closeLink();
          live.splice(live.indexOf(self), 1);
          flow?.view.destroy();
          flow = undefined;
        };
      },
      activate: front,
      find,
      resize: () => source.resize(),
      getState: () => ({ doc, ...(as === 'markdown' ? { view: as } : {}), ...(wrapOn ? {} : { wrap: false }) }),
      dispose: () => off(),
    };
  },
};

// ---- The Plugin (plugin.json declares the rest) ----

export const editors = [flowEditor];
export const documentKinds = [flowKind, textKind];
/** The code that reads and writes them is a file of its own: most sessions never need it. */
const code = () => import('./formats');
export const formats: DocumentFormat[] = [
  { id: 'flow.markdown', read: async (f, h) => (await code()).readMarkdown(f, h), write: async (d, h) => (await code()).writeMarkdown(d, h) },
  { id: 'flow.html', read: async (f, h) => (await code()).readHtml(f, h), write: async (d, h) => (await code()).writeHtml(d, h) },
  { id: 'flow.text', read: async (f, h) => (await code()).readText(f, h), write: async d => (await code()).writeText(d) },
  textFormat,
];

/** Where a Command works: a Document, and two places in its text as ProseMirror counts them. */
interface Range {
  doc: string;
  from: number;
  to: number;
}

export function activate(ctx: PluginContext) {
  /** Change the text between two places, as one Undo step: in the Document, and in every editor that shows it. */
  function change(a: Range, label: string, edit: Edit) {
    ctx.data.flush(a.doc);
    const open = showing(a.doc);
    const doc = open[0]?.flow()!.view.state.doc ?? parse(ctx.data.get(a.doc));
    const r = edited(doc, a.from, a.to, edit);
    if (r.doc.eq(doc)) return;
    for (const e of open) e.take(r.steps);
    ctx.data.change(a.doc, label, d => void (d.content = r.doc.toJSON().content));
  }
  /** Without a Document in its arguments, a Command means the selection in the Flow editor focused last. */
  function here(): Range & { text: PMNode; view: FlowView['view']; editor: Live } {
    const editor = live.find(e => e.flow());
    if (!editor) throw new Error('No Flow editor is open.');
    const view = editor.flow()!.view;
    const { from, to } = view.state.selection;
    return { doc: editor.doc()!, from, to, text: view.state.doc, view, editor };
  }

  /** The same, where the text is being edited as it is written: its signs change, and what that makes is one step of typing. */
  const written = (f: Format) => {
    const e = live.find(x => x.flow() || x.source());
    if (!e?.source()) return false;
    e.format(f);
    return true;
  };
  // Not an Undo step: it changes what is seen, not the text.
  ctx.commands.register<{ as?: View }>({
    id: 'flow.view',
    run(a) {
      const e = live.find(x => x.flow() || x.source());
      if (!e) throw new Error('No Flow editor is open.');
      e.view(a?.as === 'rich' || a?.as === 'markdown' ? a.as : e.source() ? 'rich' : 'markdown');
    },
  });

  ctx.commands.register<Partial<Range> & { mark: MarkName; on?: boolean; href?: string }>({
    id: 'flow.mark',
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
        return ctx.commands.run('flow.mark', { doc: at.doc, from: at.from, to: at.to, mark, on: a.on ?? !hasMark(at.text, at.from, at.to, mark) });
      }
      const on = a.on ?? true;
      change(a as Range, on ? MARKS[mark] : `Remove ${MARKS[mark]}`, markEdit(mark, on, a.href));
    },
  });
  ctx.commands.register<Partial<Range> & { style: StyleName }>({
    id: 'flow.style',
    run(a) {
      if (a.doc !== undefined) return change(a as Range, STYLES[a.style] ?? 'Style', styleEdit(a.style));
      if (written({ style: a.style })) return;
      const at = here();
      return ctx.commands.run('flow.style', { doc: at.doc, from: at.from, to: at.to, style: a.style });
    },
  });
  ctx.commands.register<Partial<Range> & { in: WrapName; on?: boolean }>({
    id: 'flow.wrap',
    run(a) {
      const on = a.on ?? true;
      if (a.doc !== undefined) return change(a as Range, on ? WRAPS[a.in] : `Remove ${WRAPS[a.in]}`, wrapEdit(a.in, on));
      if (written({ wrap: a.in })) return;
      const at = here();
      return ctx.commands.run('flow.wrap', { doc: at.doc, from: at.from, to: at.to, in: a.in, on: a.on ?? !wrapsAt(at.text, at.from).has(a.in) });
    },
  });
  ctx.commands.register({ id: 'flow.link', run: () => written({ mark: 'link' }) || here().editor.askLink() });
  ctx.commands.register<Partial<Range> & { images?: Picture[] }>({
    id: 'flow.image',
    run(a) {
      if (a?.doc === undefined) return (live.find(x => x.flow() || x.source()) ?? here().editor).askImage();
      const images = a.images ?? [];
      change(a as Range, images.length > 1 ? `Insert ${images.length} Images` : 'Insert Image', imageEdit(images));
    },
  });
  // Replace in the Find bar: the places, not what was looked for, so running it again does the same.
  ctx.commands.register<{ doc: string; ranges: [number, number][]; text: string }>({
    id: 'flow.replace',
    run: a => change({ doc: a.doc, from: 0, to: 0 }, a.ranges.length > 1 ? `Replace ${a.ranges.length} Matches` : 'Replace', textEdit(a.ranges, a.text)),
  });
  // What typing does, once it pauses. It needs no editor and no places in the text, only blocks.
  ctx.commands.register<{ doc: string; at: number; remove: number; insert: Blocks; label?: string }>({
    id: 'flow.blocks',
    run(a) {
      for (const b of a.insert) schema.nodeFromJSON(b).check();
      ctx.data.change(a.doc, a.label ?? 'Type Text', d => void d.content.splice(a.at, a.remove, ...a.insert));
    },
  });
}
