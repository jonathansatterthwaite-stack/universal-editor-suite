/**
 * More windows of the same app, as in Blender's Window menu. A new window is a pop-up that this page draws into,
 * so every window shares one set of Documents, one Undo history and one Command registry. Its styles are copied
 * from this page, including the ones Plugins add later.
 */

export interface PopupSpec {
  title: string;
  /** Outer position and size in screen pixels. */
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Open an empty window and prepare it to draw the shell. Undefined if the browser or the desktop app refused. */
export async function openPopup(from: Window, spec: PopupSpec): Promise<{ view: Window; root: HTMLElement; stop: () => void } | undefined> {
  const r = (n: number) => Math.round(n);
  const view = from.open('about:blank', '', `popup,left=${r(spec.left)},top=${r(spec.top)},width=${r(spec.width)},height=${r(spec.height)}`);
  if (!view) return undefined;
  // Some webviews load the blank page after returning the window: wait until it is there.
  for (let i = 0; i < 100 && view.document.readyState !== 'complete'; i++) await new Promise(res => setTimeout(res, 20));
  const d = view.document;
  d.title = spec.title;
  d.documentElement.lang = document.documentElement.lang || 'en';
  const stop = mirrorStyles(document, d);
  const root = d.createElement('div');
  root.id = 'app';
  d.body.replaceChildren(root);
  return { view, root, stop };
}

/** Keep copies of `src`'s style sheets in `dst`, following additions, removals and edits (Plugins and hot reload). */
export function mirrorStyles(src: Document, dst: Document): () => void {
  const copies = new Map<Node, HTMLElement>();
  const isSheet = (n: Node): n is HTMLStyleElement | HTMLLinkElement =>
    n.nodeName === 'STYLE' || (n.nodeName === 'LINK' && (n as HTMLLinkElement).rel === 'stylesheet');
  const add = (n: Node) => {
    if (!isSheet(n) || copies.has(n)) return;
    const c = n.cloneNode(true) as HTMLElement;
    if (n.nodeName === 'LINK') (c as HTMLLinkElement).href = (n as HTMLLinkElement).href;
    copies.set(n, c);
    dst.head.append(c);
  };
  const remove = (n: Node) => {
    copies.get(n)?.remove();
    copies.delete(n);
  };
  for (const n of src.head.childNodes) add(n);
  const mo = new MutationObserver(records => {
    for (const m of records) {
      m.addedNodes.forEach(add);
      m.removedNodes.forEach(remove);
      const owner = m.target.nodeType === 3 ? m.target.parentNode : m.target;
      const c = owner && copies.get(owner);
      if (c && owner!.nodeName === 'STYLE') c.textContent = owner!.textContent;
    }
  });
  mo.observe(src.head, { childList: true, subtree: true, characterData: true });
  return () => mo.disconnect();
}
