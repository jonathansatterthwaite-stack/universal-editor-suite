// PROTOTYPE: the Flow editor on ProseMirror.
import { Schema, Node as PMNode } from 'prosemirror-model';
import { EditorState, NodeSelection, Selection } from 'prosemirror-state';
import { EditorView, type NodeView } from 'prosemirror-view';
import { baseKeymap, setBlockType, toggleMark, chainCommands } from 'prosemirror-commands';
import { keymap } from 'prosemirror-keymap';
import { inputRules, textblockTypeInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { wrapInList, splitListItem, liftListItem, sinkListItem } from 'prosemirror-schema-list';
import { IMG, type MakeEngine } from './engine';
import { gridView } from './grid';

const auto = { dir: 'auto' };
export const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', auto, 0] },
    heading: { group: 'block', content: 'inline*', attrs: { level: { default: 1 } }, defining: true, parseDOM: [1, 2, 3].map(level => ({ tag: `h${level}`, attrs: { level } })), toDOM: n => [`h${n.attrs.level}`, auto, 0] },
    blockquote: { group: 'block', content: 'block+', parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
    bullet_list: { group: 'block', content: 'list_item+', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
    list_item: { content: 'paragraph block*', parseDOM: [{ tag: 'li' }], toDOM: () => ['li', 0] },
    grid: { group: 'block', atom: true, attrs: { rows: {} }, toDOM: n => ['div', { 'data-grid': JSON.stringify(n.attrs.rows) }], parseDOM: [{ tag: 'div[data-grid]', getAttrs: el => ({ rows: JSON.parse((el as HTMLElement).dataset.grid!) }) }] },
    image: { group: 'inline', inline: true, atom: true, attrs: { src: {}, alt: { default: '' } }, parseDOM: [{ tag: 'img[src]', getAttrs: el => ({ src: (el as HTMLElement).getAttribute('src'), alt: (el as HTMLElement).getAttribute('alt') ?? '' }) }], toDOM: n => ['img', n.attrs] },
    text: { group: 'inline' },
  },
  marks: {
    strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b' }], toDOM: () => ['strong', 0] },
    em: { parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: () => ['em', 0] },
  },
});
const N = schema.nodes, M = schema.marks;

class GridNode implements NodeView {
  dom: HTMLElement;
  private view: ReturnType<typeof gridView>;
  constructor(private node: PMNode, view: EditorView, getPos: () => number | undefined) {
    this.view = gridView(view.dom.ownerDocument, node.attrs.rows,
      rows => view.dispatch(view.state.tr.setNodeMarkup(getPos()!, null, { rows })),
      dir => { const p = getPos()!; view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(dir < 0 ? p : p + this.node.nodeSize), dir)).scrollIntoView()); view.focus(); });
    this.dom = this.view.dom;
    this.dom.contentEditable = 'false';
  }
  update(n: PMNode) { if (n.type !== N.grid) return false; this.node = n; this.view.update(n.attrs.rows); return true; }
  stopEvent(e: Event) { return (e.target as HTMLElement).tagName === 'INPUT'; }
  ignoreMutation() { return true; }
}

/** Enter on a selected grid goes into its first cell. */
const intoGrid = (_s: EditorState, _d: unknown, view?: EditorView) => {
  const sel = view?.state.selection;
  if (!view || !(sel instanceof NodeSelection) || sel.node.type !== N.grid) return false;
  (view.nodeDOM(sel.from) as HTMLElement).querySelector('input')?.focus();
  return true;
};

export const makePM: MakeEngine = (el, data, host) => {
  const view: EditorView = new EditorView(el, {
    state: EditorState.create({
      doc: schema.nodeFromJSON(data),
      plugins: [
        inputRules({ rules: [textblockTypeInputRule(/^(#{1,3})\s$/, N.heading!, m => ({ level: m[1]!.length })), wrappingInputRule(/^\s*([-*])\s$/, N.bullet_list!)] }),
        keymap({ 'Mod-b': toggleMark(M.strong!), 'Mod-i': toggleMark(M.em!), Enter: chainCommands(intoGrid, splitListItem(N.list_item!)), Tab: sinkListItem(N.list_item!), 'Shift-Tab': liftListItem(N.list_item!) }),
        keymap(baseKeymap),
      ],
    }),
    attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Document text', spellcheck: 'true' },
    nodeViews: { grid: (n, v, p) => new GridNode(n, v, p) },
    dispatchTransaction(tr) {
      view.updateState(view.state.apply(tr));
      if (tr.docChanged && !tr.getMeta('host')) host.changed();
    },
  });
  return {
    raw: view,
    getDoc: () => view.state.doc.toJSON(),
    setDoc(next, cause) {
      const to = schema.nodeFromJSON(next), from = view.state.doc;
      const start = from.content.findDiffStart(to.content);
      if (start === null) return;
      let { a, b } = from.content.findDiffEnd(to.content)!;
      const over = start - Math.min(a, b);
      if (over > 0) { a += over; b += over; }
      const tr = view.state.tr.replace(start, a, to.slice(start, b)).setMeta('host', true);
      if (cause === 'undo' || cause === 'redo') if (view.hasFocus()) tr.setSelection(Selection.near(tr.doc.resolve(Math.min(b, tr.doc.content.size)), -1)).scrollIntoView();
      view.dispatch(tr);
    },
    run(c) {
      const { state } = view;
      if (c === 'bold') toggleMark(M.strong!)(state, view.dispatch);
      if (c === 'italic') toggleMark(M.em!)(state, view.dispatch);
      if (c === 'h1') setBlockType(N.heading!, { level: 1 })(state, view.dispatch);
      if (c === 'p') setBlockType(N.paragraph!)(state, view.dispatch);
      if (c === 'list') wrapInList(N.bullet_list!)(state, view.dispatch);
      if (c === 'image') view.dispatch(state.tr.replaceSelectionWith(N.image!.create({ src: IMG, alt: 'A sun on blue' })));
      if (c === 'grid') view.dispatch(state.tr.replaceSelectionWith(N.grid!.create({ rows: [['', ''], ['', '']] })));
      view.focus();
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
};
