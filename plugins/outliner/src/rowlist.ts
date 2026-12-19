/**
 * A long list of rows of one height, of which only those in sight are made. A change of one Document among hundreds
 * then costs as much as among ten. Both Display modes draw with it.
 */
export const ROW = 22;
/** Rows made above and below those in sight, so that scrolling a little has something to show. */
const SPARE = 12;

/** The rows to make: from the first up to, not with, the last. */
export function inSight(scroll: number, height: number, count: number, spare = SPARE): { from: number; to: number } {
  const first = Math.min(Math.max(0, Math.floor(scroll / ROW)), Math.max(0, count - Math.ceil(height / ROW)));
  return { from: Math.max(0, first - spare), to: Math.min(count, first + Math.ceil(height / ROW) + 1 + spare) };
}

/** Where to scroll so that a row is whole in sight, moving as little as can be. */
export function scrollFor(index: number, scroll: number, height: number): number {
  const top = index * ROW;
  return top < scroll ? top : top + ROW > scroll + height ? top + ROW - height : scroll;
}

/**
 * Which of how many each row is among those it belongs with, from the depths of all rows: what a screen reader says,
 * and cannot count itself when only some rows are there.
 */
export function places(depths: readonly number[]): { at: number; of: number }[] {
  const out = depths.map(() => ({ at: 0, of: 0 }));
  // The rows of the list that is going on at each depth.
  const open: number[][] = [];
  const close = (to: number) => {
    while (open.length > to) {
      const list = open.pop()!;
      list.forEach((row, k) => (out[row] = { at: k + 1, of: list.length }));
    }
  };
  depths.forEach((d, i) => {
    close(d + 1);
    while (open.length <= d) open.push([]);
    open[d]!.push(i);
  });
  close(0);
  return out;
}

/** One row: which it is, all that it shows as plain data, and the element for that. */
export interface RowLook<T = unknown> {
  key: string;
  look: T;
  make(look: T): HTMLElement;
}

export interface RowList {
  /** Show these rows. One that looks as it did keeps its element, with the field in it if it is being renamed. */
  draw(count: number, at: (index: number) => RowLook<any>): void;
  /** The height of `box`, from the host: asking the browser for it at each change is slow. */
  resize(height: number): void;
  /** Scroll as little as it takes to have a row in sight. */
  reveal(index: number): void;
}

/** `box` scrolls; the rows go in an element of their own inside it. */
export function createRowList(box: HTMLElement): RowList {
  const inner = box.ownerDocument.createElement('div');
  inner.className = 'ol-rows';
  inner.setAttribute('role', 'presentation');
  const made = new Map<string, { el: HTMLElement; look: string }>();
  /** The rows in sight are as they should be since they were last drawn. */
  let fresh = new Map<number, HTMLElement>();
  let count = 0, height = 0;
  /** A row to show once there is a height. */
  let wanted = -1;
  let rowAt: ((index: number) => RowLook) | undefined;
  const fill = () => {
    if (inner.parentElement !== box || !rowAt) return;
    const { from, to } = inSight(box.scrollTop, height, count);
    const now = new Map<number, HTMLElement>(), keep = new Set<HTMLElement>();
    for (let i = from; i < to; i++) {
      let el = fresh.get(i);
      if (!el) {
        const r = rowAt(i), look = JSON.stringify(r.look), had = made.get(r.key);
        el = had?.look === look ? had.el : r.make(r.look);
        made.set(r.key, { el, look });
      }
      now.set(i, el);
      keep.add(el);
    }
    fresh = now;
    for (const [key, r] of made) if (!keep.has(r.el)) made.delete(key);
    for (const el of [...inner.children]) if (!keep.has(el as HTMLElement)) el.remove();
    inner.style.paddingTop = `${from * ROW}px`;
    let after = inner.firstElementChild;
    for (const el of now.values()) {
      if (el === after) after = after.nextElementSibling;
      else inner.insertBefore(el, after);
    }
  };
  box.addEventListener('scroll', fill, { passive: true });
  return {
    draw(n, at) {
      count = n;
      rowAt = at;
      fresh.clear();
      inner.style.height = `${n * ROW}px`;
      if (inner.parentElement !== box || box.children.length > 1) box.replaceChildren(inner);
      fill();
    },
    resize(h) {
      height = h;
      fill();
      if (h && wanted >= 0) reveal(wanted);
    },
    reveal,
  };
  function reveal(index: number) {
    wanted = height ? -1 : index;
    if (!height || index < 0) return;
    const to = scrollFor(index, box.scrollTop, height);
    if (to === box.scrollTop) return;
    box.scrollTop = to;
    fill();
  }
}
