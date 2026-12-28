/** The text on screen: a ProseMirror view of one Document, with the keys and shortcuts that belong to writing. */
import { baseKeymap, chainCommands, exitCode, setBlockType } from 'prosemirror-commands';
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { dropCursor } from 'prosemirror-dropcursor';
import { keymap } from 'prosemirror-keymap';
import type { Node as PMNode } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem } from 'prosemirror-schema-list';
import { EditorState, NodeSelection, Plugin, PluginKey, Selection, TextSelection, type Command } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import type { Step } from 'prosemirror-transform';
import { imageView, type ImageHost } from './image';
import { cellAt, evenRows, newRow, putTable, safeHref, schema } from './model';

const N = schema.nodes;

/** Backspace at the start of a heading or a code block makes it a paragraph first. */
const plainFirst: Command = (s, d) => {
  const { empty, $head } = s.selection;
  if (!empty || $head.parentOffset || !$head.parent.isTextblock || $head.parent.type === N.paragraph) return false;
  return setBlockType(N.paragraph!)(s, d);
};
/** Down from the last line of a code block that ends the Document: there is nowhere else to go on writing. */
const downOutOfCode: Command = (s, d, view) => {
  const { $head, empty } = s.selection;
  if (!empty || !$head.parent.type.spec.code || $head.after() !== s.doc.content.size || (view && !view.endOfTextblock('down'))) return false;
  return exitCode(s, d);
};
const tabInCode: Command = (s, d) => {
  if (!s.selection.$head.parent.type.spec.code) return false;
  d?.(s.tr.insertText('\t').scrollIntoView());
  return true;
};
/** To the next cell, or the one before. After the last one comes a new row. */
const toCell = (by: 1 | -1): Command => (s, d) => {
  const here = cellAt(s.doc, s.selection.head);
  if (!here) return false;
  const { at, table, row, column } = here, wide = table.child(0).childCount, to = row * wide + column + by;
  if (to < 0) return true;
  if (to >= table.childCount * wide) {
    const now = table.copy(table.content.addToEnd(schema.node('row', null, newRow(table))));
    d?.(putTable(s.tr, at, table, now, table.childCount, 0).scrollIntoView());
    return true;
  }
  let pos = at + 1;
  for (let i = 0; i < Math.floor(to / wide); i++) pos += table.child(i).nodeSize;
  const r = table.child(Math.floor(to / wide));
  for (let i = 0; i < to % wide; i++) pos += r.child(i).nodeSize;
  // What is in it is selected, as in a spreadsheet: typing takes its place.
  d?.(s.tr.setSelection(TextSelection.create(s.doc, pos + 2, pos + 2 + r.child(to % wide).content.size)).scrollIntoView());
  return true;
};
/** Enter in a table goes to the cell below, and from the last row out of the table, to write on. */
const belowCell: Command = (s, d) => {
  const here = cellAt(s.doc, s.selection.head);
  if (!here) return false;
  const { at, table, row, column } = here;
  if (row + 1 < table.childCount) {
    let pos = at + 1;
    for (let i = 0; i <= row; i++) pos += table.child(i).nodeSize;
    for (let i = 0; i < column; i++) pos += table.child(row + 1).child(i).nodeSize;
    d?.(s.tr.setSelection(TextSelection.create(s.doc, pos + 2)).scrollIntoView());
    return true;
  }
  const end = at + table.nodeSize, next = s.doc.resolve(end).nodeAfter;
  if (next?.isTextblock) d?.(s.tr.setSelection(TextSelection.create(s.doc, end + 1)).scrollIntoView());
  else d?.((tr => tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView())(s.tr.insert(end, N.paragraph!.create())));
  return true;
};
/** Down from the last row of a table that ends the Document. */
const downOutOfTable: Command = (s, d, view) => {
  const here = s.selection.empty ? cellAt(s.doc, s.selection.head) : undefined;
  if (!here || here.row < here.table.childCount - 1 || here.at + here.table.nodeSize < s.doc.content.size || (view && !view.endOfTextblock('down'))) return false;
  return belowCell(s, d);
};
const lineBreak: Command = (s, d) => {
  d?.(s.tr.replaceSelectionWith(N.break!.create()).scrollIntoView());
  return true;
};

/** What Find marks. Typing moves the marks along until Find has looked again. */
const found = new PluginKey<DecorationSet>('found');

const plugins = [
  new Plugin({ appendTransaction: (trs, _old, s) => (trs.some(t => t.docChanged) ? evenRows(s.doc, s.tr) : undefined) }),
  new Plugin<DecorationSet>({
    key: found,
    state: { init: () => DecorationSet.empty, apply: (tr, marks) => (tr.getMeta(found) as DecorationSet | undefined) ?? marks.map(tr.mapping, tr.doc) },
    props: { decorations: s => found.getState(s) },
  }),
  inputRules({
    rules: [
      textblockTypeInputRule(/^(#{1,3})\s$/, N.heading!, m => ({ level: m[1]!.length })),
      textblockTypeInputRule(/^```$/, N.codeblock!),
      wrappingInputRule(/^\s*([-*])\s$/, N.bullets!),
      wrappingInputRule(/^(\d{1,4})\.\s$/, N.numbers!, m => ({ start: Number(m[1]) }), (m, n) => n.childCount + n.attrs.start === Number(m[1])),
      wrappingInputRule(/^\s*>\s$/, N.quote!),
      new InputRule(/^---$/, (s, _m, start) => {
        const $p = s.doc.resolve(start);
        if ($p.parent.type !== N.paragraph || !$p.node(-1).canReplaceWith($p.index(-1), $p.index(-1), N.rule!)) return null;
        // The line goes above, and what follows is written in the same paragraph, now empty.
        return s.tr.delete(start, s.selection.to).insert($p.before(), N.rule!.create());
      }),
    ],
  }),
  keymap({
    Enter: chainCommands(belowCell, splitListItem(N.item!)),
    Tab: chainCommands(tabInCode, toCell(1), sinkListItem(N.item!)),
    'Shift-Tab': chainCommands(toCell(-1), liftListItem(N.item!)),
    'Shift-Enter': chainCommands(exitCode, lineBreak),
    Backspace: chainCommands(undoInputRule, plainFirst),
    ArrowDown: chainCommands(downOutOfCode, downOutOfTable),
  }),
  keymap(baseKeymap),
  dropCursor({ color: 'var(--accent)', width: 2, class: 'fl-drop' }),
];

export interface RichView {
  readonly view: EditorView;
  /** Take in the steps of a Command, so the caret stays where it was in the text, or goes to `caret`. */
  take(steps: readonly Step[], caret?: { from: number; to: number }): void;
  /** Show another version of the Document, changing only what differs. */
  show(doc: PMNode, cause: string): void;
  /** `locked` may be different now. */
  relock(): void;
  /** Mark what Find found, as ranges in the text. */
  mark(ranges: readonly { from: number; to: number }[], active: number): void;
}

/** Pictures go in the text. Any other file dropped here is the app's to import, with the pictures that came with it. */
const pictures = (files: readonly { type: string }[]) => files.length > 0 && files.every(f => f.type.startsWith('image/'));

export function createView(el: HTMLElement, doc: PMNode, on: {
  /** The user changed the text. */
  typed(): void;
  /** Anything else about the text or the selection may be different. */
  moved(): void;
  focus(): void;
  blur(): void;
  undo(): void;
  redo(): void;
  /** Files pasted or dropped; the selection is where they go. */
  files(files: File[]): void;
  images: ImageHost;
  links: { open(href: string): void; tip(el: HTMLElement, href: string): void };
  /** The text is only to be read: nothing changes it, and a plain click opens a link. */
  locked(): boolean;
}): RichView {
  const HOST = 'host';
  // ProseMirror takes every drag over the text for its own. Not doing so leaves it to the app, which shows what it will do.
  const overText = (_v: EditorView, e: DragEvent) => {
    const theirs = !!e.dataTransfer?.types.includes('Files') && (on.locked() || !pictures([...e.dataTransfer.items].filter(i => i.kind === 'file')));
    el.classList.toggle('fl-nodrop', theirs);
    return theirs;
  };
  let byPointer = false;
  /**
   * Ctrl+click on a link is not ProseMirror's: it would move the caret there, which can scroll the link away from the
   * pointer. In locked text a click is enough, and so is Enter on a link that Tab came to.
   */
  const onLink = (e: MouseEvent, then?: (href: string) => void) => {
    const a = e.button === 0 && (e.ctrlKey || e.metaKey || on.locked()) ? (e.target as Element).closest?.('a[href]') : null;
    if (!a) return false;
    e.preventDefault();
    then?.(a.getAttribute('href')!);
    return true;
  };
  const view: EditorView = new EditorView(el, {
    state: EditorState.create({ doc, plugins }),
    editable: () => !on.locked(),
    attributes: s => ({
      class: `fl-doc${on.locked() ? ' fl-locked' : ''}${s.doc.childCount === 1 && s.doc.firstChild!.type === N.paragraph && !s.doc.firstChild!.content.size ? ' fl-empty' : ''}`,
      // Locked text can still have the keyboard: to scroll, to select and copy, and for the links in it.
      ...(on.locked() ? { role: 'document', tabindex: '0', spellcheck: 'false' } : { role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' }), 'aria-label': 'Document text',
      // Undo and Redo here are the app's (the shell's keys go by this).
      'data-undo': 'app',
    }),
    nodeViews: { image: (node, v, pos) => imageView(node, v, pos, on.images) },
    markViews: {
      link(mark) {
        const dom = document.createElement('a'), href = safeHref(mark.attrs.href);
        if (href) {
          dom.href = href;
          on.links.tip(dom, href);
        }
        // A tooltip marks its element while it shows: that is no change to the text.
        return { dom, contentDOM: dom, ignoreMutation: m => m.type === 'attributes' };
      },
    },
    handlePaste(_v, e) {
      const files = [...(e.clipboardData?.files ?? [])];
      // A word processor puts a picture of the text beside the text: the text is meant then.
      const html = new DOMParser().parseFromString(e.clipboardData?.getData('text/html') ?? '', 'text/html');
      if (!files.length || html.body.textContent?.trim() || e.clipboardData?.getData('text/plain').trim()) return false;
      on.files(files);
      return true;
    },
    handleDrop(v, e, _slice, moved) {
      const files = [...(e.dataTransfer?.files ?? [])];
      if (moved || !pictures(files)) return false;
      const at = v.posAtCoords({ left: e.clientX, top: e.clientY });
      if (at) v.dispatch(v.state.tr.setSelection(Selection.near(v.state.doc.resolve(at.pos))));
      v.focus();
      on.files(files);
      return true;
    },
    // Room around the caret while writing. Not for the mouse: the text would move under it, and that selects text.
    get scrollMargin() { return byPointer ? 1 : 40; },
    get scrollThreshold() { return byPointer ? 0 : 40; },
    handleDOMEvents: {
      mousedown: (_v, e) => onLink(e),
      click: (_v, e) => onLink(e, on.links.open),
      dragenter: overText,
      dragover: overText,
      focus: () => (on.focus(), false),
      blur: () => (on.blur(), false),
      // ProseMirror claims these for itself, bound or not. They are the app's: let them through to its keys.
      keydown: (_v, e) => {
        // In locked text the browser would select everything on the page.
        if (on.locked() && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'a') {
          e.preventDefault();
          e.stopPropagation();
          el.ownerDocument.getSelection()?.selectAllChildren(view.dom);
          return true;
        }
        return ((e.ctrlKey || e.metaKey) && !e.altKey && /^[biyz]$/i.test(e.key)) || (e.altKey && e.key === 'Enter') || (e.key === 'Escape' && !e.isComposing);
      },
      // The browser's own formatting and undo (its context menu, a phone's keyboard) would go around our Commands.
      beforeinput: (_v, e) => {
        const t = (e as InputEvent).inputType;
        if (!t.startsWith('format') && !t.startsWith('history')) return false;
        e.preventDefault();
        if (t === 'historyUndo') on.undo();
        if (t === 'historyRedo') on.redo();
        return true;
      },
    },
    dispatchTransaction(tr) {
      byPointer = !!tr.getMeta('pointer');
      view.updateState(view.state.apply(tr));
      byPointer = false;
      if (tr.docChanged && !tr.getMeta(HOST)) on.typed();
      on.moved();
    },
  });
  return {
    view,
    relock: () => view.setProps({ editable: () => !on.locked() }),
    take(steps, caret) {
      const tr = view.state.tr.setMeta(HOST, true);
      for (const s of steps) tr.step(s);
      if (caret) tr.setSelection(TextSelection.create(tr.doc, caret.from, caret.to)).scrollIntoView();
      view.dispatch(tr);
    },
    mark(ranges, active) {
      if (!ranges.length && found.getState(view.state) === DecorationSet.empty) return;
      const marks = ranges.map((r, i) => Decoration.inline(r.from, r.to, { class: i === active ? 'fl-found fl-found-now' : 'fl-found' }));
      view.dispatch(view.state.tr.setMeta(found, marks.length ? DecorationSet.create(view.state.doc, marks) : DecorationSet.empty));
    },
    show(to, cause) {
      const from = view.state.doc;
      const start = from.content.findDiffStart(to.content);
      if (start === null) return;
      let { a, b } = from.content.findDiffEnd(to.content)!;
      // The two ends can overlap where text repeats ("aa" from "a").
      const over = start - Math.min(a, b), first = b;
      if (over > 0) {
        a += over;
        b += over;
      }
      const was = view.state.selection, { anchor, head } = was;
      let tr = view.state.tr.replace(start, a, to.slice(start, b));
      if (!tr.doc.eq(to)) tr = view.state.tr.replaceWith(0, from.content.size, to.content);
      const at = (p: number) => tr.doc.resolve(Math.min(p, tr.doc.content.size));
      // As long as before (bold, a heading's level): every place in the text is where it was.
      if (a === b) tr.setSelection(was instanceof NodeSelection && NodeSelection.isSelectable(tr.doc.nodeAt(was.from)!) ? NodeSelection.create(tr.doc, was.from) : TextSelection.between(at(anchor), at(head)));
      else if ((cause === 'undo' || cause === 'redo') && view.hasFocus()) {
        // Where the change ends. When whole paragraphs went, that is the end of the one before them, not the next one's start.
        const gone = b === start && first < b && !at(first).parent.isTextblock;
        tr.setSelection(Selection.near(at(gone ? first : b), -1)).scrollIntoView();
      }
      view.dispatch(tr.setMeta(HOST, true));
    },
  };
}
