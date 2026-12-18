// PROTOTYPE: the Flow editor on Lexical.
import { $createParagraphNode, $isEventFromEmbeddedInput, $isTextNode, COMMAND_PRIORITY_CRITICAL, KEY_DOWN_COMMAND, type ElementNode, type LexicalNode, type TextNode, $getNodeByKey, $getRoot, $getSelection, $insertNodes, $isElementNode, $isNodeSelection, $isRangeSelection, $parseSerializedNode, COMMAND_PRIORITY_HIGH, DecoratorNode, FORMAT_TEXT_COMMAND, KEY_ENTER_COMMAND, KEY_TAB_COMMAND, configExtension, defineExtension, type LexicalEditor, type NodeKey, type SerializedLexicalNode, type Spread } from 'lexical';
import { buildEditorFromExtensions } from '@lexical/extension';
import { $createHeadingNode, RichTextExtension } from '@lexical/rich-text';
import { INSERT_UNORDERED_LIST_COMMAND, ListExtension } from '@lexical/list';
import { $setBlocksType } from '@lexical/selection';
import { IMG, type MakeEngine } from './engine';
import { gridView, type GridView } from './grid';

const views = new WeakMap<HTMLElement, GridView>();
type SGrid = Spread<{ rows: string[][] }, SerializedLexicalNode>;
export class GridNode extends DecoratorNode<null> {
  __rows: string[][];
  static override getType() { return 'grid'; }
  static override clone(n: GridNode) { return new GridNode(n.__rows, n.__key); }
  constructor(rows: string[][] = [['', ''], ['', '']], key?: NodeKey) { super(key); this.__rows = rows; }
  override createDOM(_c: unknown, editor: LexicalEditor) {
    const key = this.getKey();
    const v = gridView(editor.getRootElement()?.ownerDocument ?? document, this.__rows,
      rows => editor.update(() => { const n = $getNodeByKey(key); if (n instanceof GridNode) n.getWritable().__rows = rows; }),
      // Workaround 1: the editor keeps its selection to itself while an input inside it has the focus, so focus first.
      dir => { editor.getRootElement()?.focus({ preventScroll: true }); editor.update(() => { const n = $getNodeByKey(key); if (n) dir < 0 ? n.selectPrevious() : n.selectNext(); }, { discrete: true }); });
    const dom = v.dom;
    dom.contentEditable = 'false';
    views.set(dom, v);
    return dom;
  }
  override updateDOM(_p: this, dom: HTMLElement) { views.get(dom)?.update(this.__rows); return false; }
  static override importJSON(s: SGrid) { return new GridNode(s.rows); }
  override exportJSON(): SGrid { return { ...super.exportJSON(), type: 'grid', rows: this.__rows }; }
  override isInline() { return false; }
  override decorate() { return null; }
}
type SImg = Spread<{ src: string; alt: string }, SerializedLexicalNode>;
export class ImageNode extends DecoratorNode<null> {
  __src: string; __alt: string;
  static override getType() { return 'image'; }
  static override clone(n: ImageNode) { return new ImageNode(n.__src, n.__alt, n.__key); }
  constructor(src = IMG, alt = '', key?: NodeKey) { super(key); this.__src = src; this.__alt = alt; }
  override createDOM(_c: unknown, editor: LexicalEditor) { const i = (editor.getRootElement()?.ownerDocument ?? document).createElement('img'); i.src = this.__src; i.alt = this.__alt; return i; }
  override updateDOM() { return false; }
  static override importJSON(s: SImg) { return new ImageNode(s.src, s.alt); }
  override exportJSON(): SImg { return { ...super.exportJSON(), type: 'image', src: this.__src, alt: this.__alt }; }
  override isInline() { return true; }
  override decorate() { return null; }
}

/** Workaround 4: places in a block as a count of characters (an image is one), to carry the caret over a swap of the block. */
const leaves = (n: LexicalNode): LexicalNode[] => ($isElementNode(n) ? n.getChildren().flatMap(leaves) : [n]);
const sizeOf = (n: LexicalNode) => ($isTextNode(n) ? n.getTextContentSize() : 1);
function $flat(block: ElementNode, node: LexicalNode, offset: number): number {
  let at = 0;
  for (const l of leaves(block)) { if (l.is(node)) return at + offset; if ($isElementNode(node) && node.getChildAtIndex(offset)?.is(l)) return at; at += sizeOf(l); }
  return at;
}
function $caretAt(block: ElementNode, at: number) {
  const ls = leaves(block);
  for (const l of ls) { if ($isTextNode(l) && at <= sizeOf(l)) { (l as TextNode).select(at, at); return; } at -= sizeOf(l); if (at < 0) { l.selectPrevious(); return; } }
  block.selectEnd();
}
const flatText = (n: SerializedLexicalNode): string => { const x = n as { text?: string; children?: SerializedLexicalNode[] }; return x.text ?? (x.children ? x.children.map(flatText).join('') : '\ufffc'); };

const Flow = defineExtension({ name: 'flow-spike', namespace: 'flow-spike', dependencies: [RichTextExtension, configExtension(ListExtension, {})], nodes: [GridNode, ImageNode], onError(e) { throw e; } });

export const makeLex: MakeEngine = (el, data, host) => {
  const root = el.ownerDocument.createElement('div');
  root.contentEditable = 'true';
  root.className = 'LX';
  root.setAttribute('role', 'textbox');
  root.setAttribute('aria-multiline', 'true');
  root.setAttribute('aria-label', 'Document text');
  el.append(root);
  const editor = buildEditorFromExtensions(Flow);
  editor.setRootElement(root);
  editor.setEditorState(editor.parseEditorState(data as never), { tag: 'historic' });
  // Workaround 2: the shell builds an Area in the main page and then moves it to its window; Lexical stays with the first.
  const raf = requestAnimationFrame(() => { if ((editor as unknown as { _window: Window })._window !== root.ownerDocument.defaultView) { editor.setRootElement(null); editor.setRootElement(root); } });
  const offs = [
    () => cancelAnimationFrame(raf),
    // Workaround 3: Ctrl+A and the other keys in a cell are the cell's.
    editor.registerCommand(KEY_DOWN_COMMAND, e => $isEventFromEmbeddedInput(e), COMMAND_PRIORITY_CRITICAL),
    editor.registerUpdateListener(({ tags, dirtyElements, dirtyLeaves }) => { if (!tags.has('historic') && (dirtyElements.size || dirtyLeaves.size)) host.changed(); }),
    editor.registerCommand(KEY_ENTER_COMMAND, e => {
      const s = $getSelection();
      const n = $isNodeSelection(s) ? s.getNodes()[0] : undefined;
      if (!(n instanceof GridNode)) return false;
      e?.preventDefault();
      editor.getElementByKey(n.getKey())?.querySelector('input')?.focus();
      return true;
    }, COMMAND_PRIORITY_HIGH),
    editor.registerCommand(KEY_TAB_COMMAND, e => { e.preventDefault(); return true; }, COMMAND_PRIORITY_HIGH),
  ];
  return {
    raw: editor,
    getDoc: () => editor.getEditorState().toJSON() as never,
    setDoc(next, cause) {
      // There is no diff in the library and the JSON has no keys, so find the blocks that changed and swap them.
      const a = editor.getEditorState().toJSON().root.children.map(x => JSON.stringify(x));
      const kids = (next as unknown as { root: { children: SerializedLexicalNode[] } }).root.children;
      const b = kids.map(x => JSON.stringify(x));
      let s = 0, e = 0;
      while (s < a.length && s < b.length && a[s] === b[s]) s++;
      while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
      if (s === a.length && s === b.length) return;
      const move = (cause === 'undo' || cause === 'redo') && root.contains(root.ownerDocument.activeElement);
      editor.update(() => {
        const r = $getRoot();
        // One grid changed in place: keep its view.
        const one = r.getChildAtIndex(s), only = kids[s] as SGrid;
        if (a.length === b.length && a.length - s - e === 1 && one instanceof GridNode && only.type === 'grid') { one.getWritable().__rows = only.rows; return; }
        const sel = $getSelection();
        const old = a.length - s - e === 1 && $isElementNode(one) ? one : undefined;
        const held = old && $isRangeSelection(sel) && (sel.anchor.getNode().is(old) || old.isParentOf(sel.anchor.getNode())) ? $flat(old, sel.anchor.getNode(), sel.anchor.offset) : undefined;
        const ta = old ? flatText(old.exportJSON() && editor.getEditorState().toJSON().root.children[s]!) : '', tb = only ? flatText(only) : '';
        r.splice(s, a.length - s - e, kids.slice(s, kids.length - e).map(k => $parseSerializedNode(k)));
        const last = r.getChildAtIndex(Math.max(s, kids.length - e - 1));
        if (!$isElementNode(last)) return;
        // Where the two texts part, from the front and from the back.
        let x = 0, y = 0;
        while (x < ta.length && x < tb.length && ta[x] === tb[x]) x++;
        while (y < ta.length - x && y < tb.length - x && ta[ta.length - 1 - y] === tb[tb.length - 1 - y]) y++;
        if (move) old ? $caretAt(last, tb.length - y) : last.selectEnd();
        else if (held !== undefined) $caretAt(last, held <= x ? held : held >= ta.length - y ? held + tb.length - ta.length : tb.length - y);
      }, { discrete: true, tag: ['historic', ...(move ? [] : ['skip-dom-selection'])] });
    },
    run(c) {
      if (c === 'bold' || c === 'italic') editor.dispatchCommand(FORMAT_TEXT_COMMAND, c);
      if (c === 'list') editor.dispatchCommand(INSERT_UNORDERED_LIST_COMMAND, undefined);
      editor.update(() => {
        const s = $getSelection();
        if (c === 'h1' && $isRangeSelection(s)) $setBlocksType(s, () => $createHeadingNode('h1'));
        if (c === 'p' && $isRangeSelection(s)) $setBlocksType(s, () => $createParagraphNode());
        if (c === 'image') $insertNodes([new ImageNode(IMG, 'A sun on blue')]);
        if (c === 'grid') $insertNodes([new GridNode()]);
      });
      editor.focus();
    },
    focus: () => editor.focus(),
    destroy() { offs.forEach(f => f()); editor.setRootElement(null); editor.dispose(); },
  };
};
