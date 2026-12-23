/**
 * Tooltips (docs/PLAN.md §7.8). The shell draws every tooltip in the app, in the theme's colours: an element's
 * plain `title`, and the rich ones Plugins set with `ctx.tooltips.set` (a title, text, code, a shortcut, and media:
 * images and GIFs, inline SVG diagrams that use the theme's tokens, or anything an editor draws itself).
 *
 * A `title` is taken off the element while the pointer is over it, so the browser's own tooltip never shows, and
 * put back when it leaves, so the element keeps its accessible name.
 */
import type { Tooltip, TooltipMedia } from '@chimerikal/plugin-api';

export type TipSource = string | Tooltip | (() => string | Tooltip | undefined);

/** Rich tooltips, by element. One map for every window: an element is only ever in one. */
const rich = new WeakMap<Element, TipSource>();

/** What `showTooltip` sends an element's window. */
const ASK = 'ck-tooltip';
/**
 * Show an element's tooltip as if the pointer rested on it, such as for the row of a list that the arrow keys are at. The
 * next key, a press or the pointer coming over something else takes it away.
 */
export const showTooltip = (el: Element) => void el.dispatchEvent(new CustomEvent(ASK, { bubbles: true }));

/** Give an element a rich tooltip (`undefined` takes it off). Returns a function that takes this one off. */
export function setTooltip(el: Element, tip: TipSource | undefined): () => void {
  if (tip === undefined) rich.delete(el);
  else rich.set(el, tip);
  return () => {
    if (rich.get(el) === tip) rich.delete(el);
  };
}

export interface TipOptions {
  enabled(): boolean;
  /** Milliseconds the pointer rests before the first tooltip shows. */
  delay(): number;
  /** Show a tooltip's Command id, as Blender's Python Tooltips do. */
  commandIds(): boolean;
  reducedMotion(): boolean;
  /** The Command's shortcut as it is shown in menus, if it has one. */
  shortcut(command: string, args?: unknown): string | undefined;
}

type Box = { x: number; y: number; w: number; h: number };

/**
 * Where a tooltip goes: centred under what it is about, above it if there is no room below, and always inside the
 * window. A large element (a list, a canvas) is replaced by the pointer, so the tooltip is near where the user looks.
 */
export function placeTip(anchor: Box, tip: { w: number; h: number }, view: { w: number; h: number }, gap = 6, margin = 4): { x: number; y: number } {
  const x = Math.max(margin, Math.min(anchor.x + anchor.w / 2 - tip.w / 2, view.w - tip.w - margin));
  let y = anchor.y + anchor.h + gap;
  if (y + tip.h > view.h - margin) {
    const above = anchor.y - gap - tip.h;
    y = above >= margin ? above : Math.max(margin, view.h - tip.h - margin);
  }
  return { x: Math.round(x), y: Math.round(y) };
}

/** Beside a menu or list, level with one of its items, so it hides none of the others. None if neither side has room. */
export function placeBeside(list: Box, y: number, tip: { w: number; h: number }, view: { w: number; h: number }, gap = 6, margin = 4): { x: number; y: number } | undefined {
  const right = list.x + list.w + gap, left = list.x - gap - tip.w;
  const x = right + tip.w <= view.w - margin ? right : left >= margin ? left : undefined;
  return x === undefined ? undefined : { x: Math.round(x), y: Math.round(Math.max(margin, Math.min(y, view.h - tip.h - margin))) };
}

/** A plain `title` as a tooltip. */
const fromTitle = (t: string): Tooltip => ({ text: t });

/** Inline SVG markup, without scripts, event attributes or embedded HTML. */
function svgFrom(doc: Document, markup: string): Element | undefined {
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement;
  if (parsed.nodeName !== 'svg') return undefined;
  parsed.querySelectorAll('script, foreignObject').forEach(n => n.remove());
  for (const el of [parsed, ...parsed.querySelectorAll('*')])
    for (const a of [...el.attributes]) if (/^on/i.test(a.name) || (/href$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) el.removeAttribute(a.name);
  return doc.importNode(parsed, true);
}

/** Draw the tooltip's content into `box`. Returns what to run when it closes. */
export function renderTip(box: HTMLElement, tip: Tooltip, o: Pick<TipOptions, 'commandIds' | 'reducedMotion' | 'shortcut'>): () => void {
  const doc = box.ownerDocument;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) => {
    const e = doc.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const stops: (() => void)[] = [];
  const keys = tip.shortcut ?? (tip.command ? o.shortcut(tip.command, tip.args) : undefined);
  if (tip.title || keys) {
    const head = el('div', 'ck-tip-head');
    if (tip.title) head.append(el('span', 'ck-tip-title', tip.title));
    if (keys) head.append(el('span', 'ck-keys', keys));
    box.append(head);
  }
  if (tip.text) box.append(el('div', 'ck-tip-text', tip.text));
  for (const m of ([] as TooltipMedia[]).concat(tip.media ?? [])) {
    const fig = el('div', 'ck-tip-media');
    if (m.width) fig.style.width = m.width + 'px';
    if (m.height) fig.style.height = m.height + 'px';
    fig.setAttribute('role', 'img');
    fig.setAttribute('aria-label', m.alt);
    if ('image' in m) {
      const img = doc.createElement('img');
      img.alt = m.alt;
      img.src = m.image;
      img.draggable = false;
      fig.append(img);
      // With Reduced Motion, an animated image (a GIF) shows its first frame only.
      if (o.reducedMotion() && (m.animated ?? /\.gif($|[?#])|^data:image\/gif/i.test(m.image))) {
        const still = () => {
          const c = doc.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext('2d')?.drawImage(img, 0, 0);
          img.replaceWith(c);
        };
        img.style.visibility = 'hidden';
        if (img.complete && img.naturalWidth) still();
        else img.addEventListener('load', still, { once: true });
      }
    } else if ('svg' in m) {
      const s = svgFrom(doc, m.svg);
      if (s) {
        fig.append(s);
        // With Reduced Motion, a diagram's SMIL animations stop at their start.
        if (o.reducedMotion() && 'pauseAnimations' in s) (s as SVGSVGElement).pauseAnimations();
      }
    } else {
      try {
        const stop = m.draw(fig, { still: o.reducedMotion() });
        if (typeof stop === 'function') stops.push(stop);
      } catch (e) {
        console.error('A tooltip could not draw its content', e);
      }
    }
    box.append(fig);
  }
  if (tip.code) box.append(el('pre', 'ck-tip-code', tip.code));
  if (tip.command && o.commandIds()) box.append(el('div', 'ck-tip-cmd', `Command: ${tip.command}`));
  if (tip.width) box.style.maxWidth = tip.width + 'px';
  return () => stops.forEach(s => s());
}

/** Show tooltips in one window. Returns a function that stops. */
export function installTooltips(view: Window, root: HTMLElement, o: TipOptions): () => void {
  const doc = view.document;
  const box = doc.createElement('div');
  box.className = 'ck-tip';
  box.id = `ck-tip-${Math.random().toString(36).slice(2, 8)}`;
  box.setAttribute('role', 'tooltip');
  box.hidden = true;
  root.append(box);

  let target: HTMLElement | undefined;
  let timer = 0, frame = 0;
  let shown = false, held = false;
  let warmUntil = 0;
  let pointer = { x: 0, y: 0 };
  let undraw = () => {};

  // A `title` is kept here while its element is hovered.
  const stash = (el: HTMLElement) => {
    const t = el.getAttribute('title');
    if (t === null) return;
    el.dataset.ckTitle = t;
    el.removeAttribute('title');
  };
  const unstash = (el: HTMLElement) => {
    const t = el.dataset.ckTitle;
    if (t === undefined) return;
    delete el.dataset.ckTitle;
    if (!el.hasAttribute('title')) el.setAttribute('title', t);
  };
  // An editor may set a new title while its element is hovered: take that one too.
  const watch = new (view as Window & typeof globalThis).MutationObserver(() => {
    if (!target || !target.hasAttribute('title')) return;
    stash(target);
    if (shown) show();
  });

  const has = (el: Element) => rich.has(el) || el.hasAttribute('title') || (el as HTMLElement).dataset?.ckTitle !== undefined;
  const find = (from: EventTarget | null) => {
    for (let el = from instanceof (view as Window & typeof globalThis).Element ? from : null; el && el !== root.parentElement; el = el.parentElement)
      if (has(el)) return el as HTMLElement;
    return undefined;
  };
  const content = (el: HTMLElement): Tooltip | undefined => {
    let src = rich.get(el);
    if (typeof src === 'function') {
      try {
        src = src();
      } catch (e) {
        console.error('A tooltip could not be made', e);
        src = undefined;
      }
    }
    if (src === undefined && el.dataset.ckTitle) src = el.dataset.ckTitle;
    if (typeof src === 'string') return src.trim() ? fromTitle(src) : undefined;
    return src && (src.title || src.text || src.code || src.media || src.command) ? src : undefined;
  };

  function hide() {
    view.clearTimeout(timer);
    view.cancelAnimationFrame(frame);
    timer = frame = 0;
    if (shown) warmUntil = view.performance.now() + 400;
    shown = false;
    undraw();
    undraw = () => {};
    box.hidden = true;
    box.replaceChildren();
    box.removeAttribute('style');
    target?.removeAttribute('aria-describedby');
  }
  function show() {
    if (!target || !target.isConnected || !o.enabled()) return hide();
    const tip = content(target);
    undraw();
    box.replaceChildren();
    box.removeAttribute('style');
    if (!tip) return hide();
    box.classList.toggle('still', o.reducedMotion());
    undraw = renderTip(box, tip, o);
    box.hidden = false;
    shown = true;
    target.setAttribute('aria-describedby', box.id);
    place();
    // Images load after the first layout: place it again once they have a size, and notice the element going away.
    const follow = () => {
      if (!shown) return;
      if (!target?.isConnected) return hide();
      place();
      frame = view.requestAnimationFrame(follow);
    };
    view.cancelAnimationFrame(frame);
    frame = view.requestAnimationFrame(follow);
  }
  function place() {
    if (!target) return;
    const r = target.getBoundingClientRect(), size = { w: box.offsetWidth, h: box.offsetHeight }, win = { w: view.innerWidth, h: view.innerHeight };
    // A few words fit under an item of a list; a picture would hide the items after it.
    const list = target.closest(box.querySelector('.ck-tip-media') ? '.ck-menu, [role=tree], [role=listbox]' : '.ck-menu')?.getBoundingClientRect();
    const big = r.width > 240 || r.height > 80;
    const anchor = big ? { x: pointer.x - 8, y: pointer.y - 4, w: 16, h: 20 } : { x: r.left, y: r.top, w: r.width, h: r.height };
    const p = (list && placeBeside({ x: list.left, y: list.top, w: list.width, h: list.height }, r.top, size, win)) || placeTip(anchor, size, win);
    box.style.left = p.x + 'px';
    box.style.top = p.y + 'px';
  }
  function leave() {
    if (!target) return;
    watch.disconnect();
    unstash(target);
    hide();
    target = undefined;
    held = false;
  }

  const over = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
    if (e.pointerType === 'touch') return;
    const t = find(e.target);
    if (t !== target) enter(t);
  };
  /** The keyboard is at it. A large element has no pointer near it: its tooltip goes to its middle. */
  const at = (e: Event) => {
    const el = e.target as HTMLElement;
    if (e.type === 'focusin' && (!has(el) || !el.matches(':focus-visible') || el.matches('input:not([type=checkbox], [type=radio], [type=button]), textarea, [contenteditable]'))) return;
    const r = el.getBoundingClientRect();
    pointer = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    enter(find(el));
  };
  const blurred = (e: FocusEvent) => e.target === target && leave();
  const enter = (t: HTMLElement | undefined) => {
    leave();
    if (!t) return;
    target = t;
    stash(t);
    watch.observe(t, { attributes: true, attributeFilter: ['title'] });
    if (!o.enabled()) return;
    const wait = view.performance.now() < warmUntil ? 0 : Math.max(0, o.delay());
    timer = view.setTimeout(show, wait);
  };
  const out = (e: PointerEvent) => {
    if (!target) return;
    const to = e.relatedTarget as Node | null;
    if (to && target.contains(to)) return;
    // Moving onto the tooltip itself, or out of the window.
    leave();
  };
  const move = (e: PointerEvent) => {
    pointer = { x: e.clientX, y: e.clientY };
  };
  // Pressing anything closes it until the pointer leaves the element, as in Blender.
  const press = () => {
    if (!target || held) return;
    held = true;
    hide();
  };

  doc.addEventListener('pointerover', over, true);
  doc.addEventListener('pointerout', out, true);
  doc.addEventListener(ASK, at);
  doc.addEventListener('focusin', at);
  doc.addEventListener('focusout', blurred);
  doc.addEventListener('pointermove', move, { capture: true, passive: true });
  doc.addEventListener('pointerdown', press, true);
  doc.addEventListener('keydown', press, true);
  doc.addEventListener('wheel', press, { capture: true, passive: true });
  view.addEventListener('blur', leave);
  return () => {
    leave();
    doc.removeEventListener('pointerover', over, true);
    doc.removeEventListener('pointerout', out, true);
    doc.removeEventListener(ASK, at);
    doc.removeEventListener('focusin', at);
    doc.removeEventListener('focusout', blurred);
    doc.removeEventListener('pointermove', move, true);
    doc.removeEventListener('pointerdown', press, true);
    doc.removeEventListener('keydown', press, true);
    doc.removeEventListener('wheel', press, true);
    view.removeEventListener('blur', leave);
    box.remove();
  };
}
