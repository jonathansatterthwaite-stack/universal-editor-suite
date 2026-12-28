/**
 * Find and Replace (docs/PLAN.md §7.9): a bar at the top of an Area, the same for every editor that has a `find`.
 * The editor hands over its text, marks matches and replaces them; what matches, the order, the count and the keys
 * are here. It lives as long as the editor and moves with it.
 */
import type { FindMatch, FindTarget } from '@chimerikal/plugin-api';
import { findMatches, type FindQuery } from '@chimerikal/core';
import { setTooltip } from './tooltip';

/** What was last looked for, in any Area: the next bar that opens starts with it. */
export interface FindMemory extends FindQuery {
  by: string;
}

export interface FindBar {
  readonly el: HTMLElement;
  readonly isOpen: boolean;
  /** `replace` shows or hides the second row; as it was if left out. `focus: false` leaves the keys with the text. */
  open(o?: { replace?: boolean; focus?: boolean }): void;
  close(): void;
  step(by: 1 | -1): void;
  /** The text may be different now. */
  changed(): void;
  dispose(): void;
}

const same = (a: FindMatch, b: FindMatch) => a.text === b.text && a.from === b.from && a.to === b.to;
/** Whether a match starts before a place. */
const before = (m: FindMatch, at: { text: number; from: number }) => m.text < at.text || (m.text === at.text && m.from < at.from);

export function createFindBar(o: {
  doc: Document;
  target: FindTarget;
  memory: FindMemory;
  /** Put what is still being typed in the Document, so places in the text mean the same to everyone. */
  flush(): void;
  /** Runs what calls the editor's code, so an error there fails that editor and not the app. */
  guard(f: () => void): void;
}): FindBar {
  const { target, memory } = o;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => Object.assign(o.doc.createElement(tag), { className, textContent: text });
  const button = (text: string, title: string, run: () => void, more: { tip?: string; command?: string; className?: string } = {}) => {
    const b = make('button', more.className ?? 'hbtn', text);
    b.type = 'button';
    b.setAttribute('aria-label', title);
    setTooltip(b, { title, ...(more.tip ? { text: more.tip } : {}), ...(more.command ? { command: more.command } : {}) });
    // The field keeps the focus, so Enter goes on from there.
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', run);
    return b;
  };
  const field = (label: string) => {
    const i = make('input', 'ck-find-text');
    i.type = 'text';
    i.spellcheck = false;
    i.placeholder = label;
    i.setAttribute('aria-label', label);
    return i;
  };

  const q: FindMemory = { text: '', by: '' };
  let open = false, gone = false, replacing = false;
  let matches: FindMatch[] = [];
  let active = -1;
  let stale = true;
  let said = '';

  const what = field('Find');
  const by = field('Replace with');
  const count = make('span', 'ck-find-count');
  count.setAttribute('aria-live', 'polite');
  const more = button('▸', 'Replace', () => {
    setReplacing(!replacing);
    (replacing ? by : what).focus();
  }, { tip: 'Show or hide the second row.' });
  const matchCase = button('Aa', 'Match Case', () => toggle('matchCase'));
  const words = button('W', 'Whole Words', () => toggle('words'), { tip: 'Leave out matches inside a longer word.' });
  const row = make('div', 'ck-find-row');
  const row2 = make('div', 'ck-find-row');
  const tools = make('div', 'ck-find-tools');
  const tools2 = make('div', 'ck-find-tools');
  tools.append(matchCase, words, count, button('↑', 'Find Previous', () => step(-1), { command: 'find.previous' }), button('↓', 'Find Next', () => step(1), { command: 'find.next' }));
  tools2.append(
    button('Replace', 'Replace', () => replaceOne(), { className: 'ck-btn', tip: 'Replace the match that is selected and go to the next one. Without one, go to the next.' }),
    button('Replace All', 'Replace All', () => replaceAll(), { className: 'ck-btn', tip: 'Every match in this Document, as one Undo step.' }),
  );
  row.append(more, what, tools, button('×', 'Close', () => close(), { command: 'find.close' }));
  row2.append(by, tools2);
  const el = make('div', 'ck-find');
  el.setAttribute('role', 'search');
  el.append(row, row2);
  el.hidden = true;

  function setReplacing(on: boolean) {
    replacing = on && !!target.replace;
    row2.hidden = !replacing;
    more.textContent = replacing ? '▾' : '▸';
    more.setAttribute('aria-expanded', String(replacing));
  }

  function draw() {
    more.hidden = !target.replace;
    if (replacing && !target.replace) setReplacing(false);
    matchCase.setAttribute('aria-pressed', String(!!q.matchCase));
    words.setAttribute('aria-pressed', String(!!q.words));
    const n = matches.length;
    count.textContent = said || (!q.text ? '' : !n ? 'No matches' : active >= 0 ? `${(active + 1).toLocaleString()} of ${n.toLocaleString()}` : `${n.toLocaleString()} found`);
    el.classList.toggle('none', !!q.text && !n && !said);
  }

  /** Look again if the text may be different. The current match is the one that is selected in the text. */
  function look() {
    if (stale) matches = findMatches(target.texts(), q);
    stale = false;
    const at = target.at();
    active = at && at.to > at.from ? matches.findIndex(m => same(m, at)) : -1;
  }
  function paint() {
    target.show(matches, active);
    draw();
  }
  function go(i: number) {
    active = i;
    if (i >= 0) target.select(matches[i]!);
    paint();
  }
  /** The first match from a place on, starting over at the top. */
  const from = (at: { text: number; from: number }) => {
    const i = matches.findIndex(m => !before(m, at));
    return i < 0 && matches.length ? 0 : i;
  };
  const here = () => target.at() ?? { text: 0, from: 0, to: 0 };

  /** Each thing the user does starts from the text as it is now, and ends in `go` or `paint`. */
  const act = (f: () => void) => {
    if (gone) return;
    o.guard(() => {
      o.flush();
      said = '';
      look();
      f();
    });
  };
  const remember = () => Object.assign(memory, q);

  function search() {
    remember();
    stale = true;
    act(() => go(from(here())));
  }
  function toggle(k: 'matchCase' | 'words') {
    q[k] = !q[k];
    search();
  }
  function step(d: 1 | -1) {
    if (!open) show({ focus: !memory.text });
    act(() => {
      if (!matches.length) return paint();
      if (active >= 0) return go((active + d + matches.length) % matches.length);
      const i = from(here());
      // `from` starts over at the top, so one back from there is the last match.
      go(d > 0 ? i : (i - 1 + matches.length) % matches.length);
    });
  }
  /** Ctrl+Z in the bar undoes a replacement, until something is typed in the bar again. */
  const replaced = () => void (el.dataset.undo = 'app');

  function replaceOne() {
    act(() => {
      const m = matches[active];
      if (!m) return go(from(here()));
      if (!target.replace) return paint();
      target.replace([m], q.by);
      replaced();
      stale = true;
      look();
      go(from({ text: m.text, from: m.from + q.by.length }));
    });
  }
  function replaceAll() {
    act(() => {
      const n = matches.length;
      if (!n || !target.replace) return paint();
      target.replace(matches, q.by);
      replaced();
      said = `${n.toLocaleString()} replaced`;
      stale = true;
      look();
      paint();
    });
  }

  what.addEventListener('input', () => {
    q.text = what.value;
    search();
  });
  by.addEventListener('input', () => {
    q.by = by.value;
    remember();
  });
  el.addEventListener('input', () => delete el.dataset.undo);
  el.addEventListener('keydown', e => {
    // Enter while an input method is choosing characters belongs to it.
    if (e.key !== 'Enter' || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target === what) step(e.shiftKey ? -1 : 1);
    else if (e.target === by && !e.shiftKey) replaceOne();
    else return;
    e.preventDefault();
  });

  function show(a: { replace?: boolean; focus?: boolean } = {}) {
    if (gone) return;
    o.guard(() => {
      o.flush();
      const typing = el.contains(o.doc.activeElement);
      if (!open) Object.assign(q, memory);
      // What is selected in the text is most likely what to look for. An image or a line break cannot be typed.
      const at = typing || a.focus === false ? undefined : target.at();
      const picked = at && at.to > at.from ? target.texts()[at.text]?.slice(at.from, at.to) : undefined;
      if (picked && picked.length <= 200 && !/[\n\r\ufffc]/.test(picked)) q.text = picked;
      remember();
      open = true;
      el.hidden = false;
      setReplacing(a.replace ?? replacing);
      what.value = q.text;
      by.value = q.by;
      said = '';
      stale = true;
      look();
      paint();
      if (a.focus === false) return;
      const f = a.replace && q.text ? by : what;
      f.focus();
      f.select();
    });
  }
  function close() {
    if (!open) return;
    open = false;
    const had = el.contains(o.doc.activeElement);
    el.hidden = true;
    matches = [];
    active = -1;
    o.guard(() => {
      target.show([], -1);
      if (had) target.focus();
    });
  }

  let waiting = false;
  return {
    el,
    get isOpen() {
      return open;
    },
    open: show,
    close,
    step,
    changed() {
      stale = true;
      if (!open || waiting) return;
      waiting = true;
      // After every listener has run, so the editor shows the new text.
      queueMicrotask(() => {
        waiting = false;
        if (!open || gone || !stale) return;
        said = '';
        o.guard(() => {
          look();
          paint();
        });
      });
    },
    dispose() {
      gone = true;
      open = false;
      el.remove();
    },
  };
}
