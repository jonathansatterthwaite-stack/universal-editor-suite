/**
 * Small pictures of a window (docs/PLAN.md §7.2), for the tooltips of the Undo History's steps.
 *
 * A web page cannot take a screenshot of itself, so the page is drawn again: what is on screen is copied, with the
 * page's styles, into an SVG image, and that is drawn small on a canvas. The copy holds what markup does not say
 * (what is typed in a field, how far a list is scrolled, what is on a canvas) and leaves out what is off screen, so
 * it takes about as long in a long Document as in a short one. Nothing leaves the app, and nothing is written to disk.
 */

const WIDTH = 320;
/** Not part of the Workspace: tooltips, messages and what cannot be drawn in an image. */
const SKIP = '.ck-tip, .ck-toasts, .ck-overlay, script, style, link, iframe, video, audio';

/**
 * The styles of a page as they were written. Not `cssRules`: a browser leaves out of those what a shorthand such as
 * `font` sets through a variable. A linked sheet is asked for once.
 */
const linked = new Map<string, Promise<string>>();
export async function stylesOf(doc: Document): Promise<string> {
  const all = [...doc.querySelectorAll<HTMLStyleElement | HTMLLinkElement>('style, link[rel=stylesheet]')].map(s => {
    if (s.localName === 'style') return s.textContent ?? '';
    const { href } = s as HTMLLinkElement;
    if (!linked.has(href)) linked.set(href, fetch(href).then(r => (r.ok ? r.text() : ''), () => ''));
    return linked.get(href)!;
  });
  return (await Promise.all(all)).join('\n');
}

/** An image or canvas as a small image address of its own, since an image inside an image cannot load anything. */
function still(el: HTMLImageElement | HTMLCanvasElement, w: number, h: number): string | undefined {
  try {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.min(400, Math.round(w)));
    c.height = Math.max(1, Math.round((c.width * h) / Math.max(1, w)));
    c.getContext('2d')!.drawImage(el, 0, 0, c.width, c.height);
    return c.toDataURL();
  } catch {
    return undefined;
  }
}

/** A copy of what can be seen of `el`. */
export function copyOf(el: Element, view: Window, size: { w: number; h: number }): Element {
  const copy = (src: Element, clip: { l: number; t: number; r: number; b: number }): Element => {
    const out = src.cloneNode(false) as Element, tag = src.localName, style = (out as HTMLElement).style as CSSStyleDeclaration | undefined;
    const r = src.getBoundingClientRect();
    if (tag === 'img' || tag === 'canvas') {
      const img = src.ownerDocument.createElement('img'), from = src as HTMLImageElement;
      for (const a of ['class', 'style']) if (src.hasAttribute(a)) img.setAttribute(a, src.getAttribute(a)!);
      const url = tag === 'canvas' || (from.complete && from.naturalWidth) ? still(from, r.width, r.height) : undefined;
      if (url) img.src = url;
      img.style.width = `${r.width}px`;
      img.style.height = `${r.height}px`;
      return img;
    }
    if (style && src instanceof (view as Window & typeof globalThis).HTMLElement && r.width && r.height && (r.right <= clip.l || r.left >= clip.r || r.bottom <= clip.t || r.top >= clip.b)) {
      const cs = view.getComputedStyle(src);
      // Off screen: only its size matters, to what comes after it.
      if (!cs.display.startsWith('inline') && cs.display !== 'contents') {
        style.boxSizing = 'border-box';
        style.width = style.minWidth = `${src.offsetWidth}px`;
        style.height = style.minHeight = `${src.offsetHeight}px`;
        return out;
      }
    }
    if (tag === 'input') {
      const i = src as HTMLInputElement;
      out.setAttribute('value', i.value);
      out.toggleAttribute('checked', i.checked);
    } else if (tag === 'textarea') {
      out.textContent = (src as HTMLTextAreaElement).value;
      return out;
    } else if (tag === 'option') out.toggleAttribute('selected', (src as HTMLOptionElement).selected);
    const { scrollLeft: x, scrollTop: y } = src;
    // What is inside a box that scrolls can only be seen there.
    const inner = x || y || src.scrollHeight > src.clientHeight + 1 ? { l: Math.max(clip.l, r.left), t: Math.max(clip.t, r.top), r: Math.min(clip.r, r.right), b: Math.min(clip.b, r.bottom) } : clip;
    const scrolls = inner !== clip && view.getComputedStyle(src).overflowY !== 'visible';
    for (const n of src.childNodes) {
      if (n.nodeType === 3) out.append(n.cloneNode());
      if (n.nodeType !== 1 || (n as Element).matches(SKIP)) continue;
      const c = copy(n as Element, scrolls ? inner : clip);
      // An image cannot be scrolled: what is in it is moved instead.
      if ((x || y) && 'style' in c) (c as HTMLElement).style.translate = `${-x}px ${-y}px`;
      out.append(c);
    }
    return out;
  };
  return copy(el, { l: 0, t: 0, r: size.w, b: size.h });
}

/** A window as an SVG image of its own size. */
export function pictureSvg(view: Window, app: Element, css: string): string {
  const doc = view.document, w = view.innerWidth, h = view.innerHeight;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = doc.implementation.createDocument(NS, 'svg').documentElement;
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', String(h));
  // The theme's colours are on the page's root element, and `:root` in an image is the image.
  svg.setAttribute('style', doc.documentElement.getAttribute('style') ?? '');
  const style = svg.ownerDocument.createElementNS(NS, 'style');
  style.textContent = `${css}\n*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }`;
  const box = svg.ownerDocument.createElementNS(NS, 'foreignObject');
  box.setAttribute('width', '100%');
  box.setAttribute('height', '100%');
  const body = doc.createElement('div');
  body.style.cssText = `position: relative; width: ${w}px; height: ${h}px; overflow: hidden;`;
  body.append(copyOf(app, view, { w, h }));
  box.append(body);
  svg.append(style, box);
  // Characters XML does not allow would spoil the whole image.
  return new XMLSerializer().serializeToString(svg).replace(/[\0-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, '');
}

/** An SVG image, small, as an image address that holds the picture itself; none if it cannot be drawn here. */
async function drawSmall(svg: string, w: number, h: number): Promise<string | undefined> {
  const canvas = (w: number, h: number, from: CanvasImageSource) => {
    const c = document.createElement('canvas');
    c.width = Math.round(w);
    c.height = Math.round(h);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(from, 0, 0, c.width, c.height);
    return c;
  };
  try {
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await img.decode();
    // Full size first: letters drawn as small as this are only specks.
    const k = Math.min(1, WIDTH / w, WIDTH / h);
    return canvas(w * k, h * k, canvas(w, h, img)).toDataURL('image/webp', 0.7);
  } catch {
    return undefined;
  }
}

export interface PictureOptions {
  /** The state the app is in, by number. */
  at(): number;
  /** Whether that state still needs a picture. */
  wanted(id: number): boolean;
  /** The window to take it of. */
  window(): Window | undefined;
  keep(id: number, picture: string): void;
}

/**
 * Take a picture of each state, once the app rests in it for `wait` milliseconds, or as it leaves it by Undo or Redo.
 * A state another change follows sooner has none until the user is back in it. Call `changed` when the state may be
 * another, and `leaving` just before Undo or Redo; `shown` says that the window shows the state for sure, though it
 * was only made now, as when what was being typed became a step.
 */
export function pictureTaker(o: PictureOptions, wait = 250) {
  let timer: ReturnType<typeof setTimeout> | undefined, turn = 0, since = 0, last = -Infinity;
  /** The styles as they were read last, for when there is no time to read them. */
  const styles = new WeakMap<Document, string>();
  const idle = () => new Promise<void>(r => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => r(), { timeout: 250 }) : r()));
  const stop = () => {
    turn++;
    clearTimeout(timer);
  };
  const windowNow = () => {
    const view = o.window(), app = view && !view.closed ? view.document.querySelector('.ck-app') : null;
    return app && view!.innerWidth && view!.innerHeight ? { view: view!, app } : undefined;
  };
  /** It is copied at once, so it is of this state even if the app moves on while it is drawn. */
  async function draw(id: number, view: Window, app: Element, css: string) {
    const svg = pictureSvg(view, app, css), picture = await drawSmall(svg, view.innerWidth, view.innerHeight);
    if (picture && o.wanted(id)) o.keep(id, picture);
  }
  const failed = (e: unknown) => console.warn('A picture of the Workspace could not be taken', e);
  async function take(id: number, mine: number) {
    const doc = windowNow()?.view.document;
    if (!doc) return;
    const css = await stylesOf(doc);
    styles.set(doc, css);
    await idle();
    const w = mine === turn ? windowNow() : undefined;
    if (w?.view.document === doc) await draw(id, w.view, w.app, css);
  }
  const changed = () => {
    stop();
    since = performance.now();
    const id = o.at(), mine = turn;
    if (o.wanted(id)) timer = setTimeout(() => void take(id, mine).catch(failed), wait);
  };
  const leaving = (shown = false) => {
    const now = performance.now(), id = o.at();
    // Not of a state that may not be drawn yet, nor at every step while the key is held down.
    if ((!shown && now - since < 80) || now - last < 150 || !o.wanted(id)) return;
    const w = windowNow(), css = w && styles.get(w.view.document);
    if (!css) return;
    last = now;
    void draw(id, w.view, w.app, css).catch(failed);
  };
  return { changed, leaving, stop };
}
