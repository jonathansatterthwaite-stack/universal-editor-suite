/**
 * Text as it is written: what the Text Editor shows for a Rich Text's Markdown, and for a Text Document. One field, with
 * Find, and the signs that format Markdown.
 */
import type { FindMatch } from '@chimerikal/plugin-api';
import type { MarkName, StyleName, WrapName } from './model';

// ---- Markdown's signs: what the header's buttons do to the text itself ----

export interface Place { text: string; from: number; to: number }
export type Format = { mark: MarkName; href?: string } | { style: StyleName } | { wrap: WrapName } | { insert: string };

const SIGNS: Record<Exclude<MarkName, 'link'>, [string, string]> = { bold: ['**', '**'], italic: ['*', '*'], underline: ['<u>', '</u>'], strike: ['~~', '~~'], code: ['`', '`'] };

/** Put a format on the selection, or take it off if it is there. */
export function formatted({ text, from, to }: Place, f: Format): Place {
  const put = (a: number, b: number, s: string, x: number, y: number): Place => ({ text: text.slice(0, a) + s + text.slice(b), from: a + x, to: a + y });
  if ('insert' in f) return put(from, to, f.insert, f.insert.length, f.insert.length);
  const picked = text.slice(from, to);
  if ('mark' in f && f.mark === 'link') {
    const href = f.href ?? 'https://';
    // The address is selected next: it is what is left to type.
    return put(from, to, `[${picked}](${href})`, picked ? picked.length + 3 : 1, picked ? picked.length + 3 + href.length : 1);
  }
  if ('mark' in f) {
    const [a, b] = SIGNS[f.mark as keyof typeof SIGNS];
    // One star is also half of two: italic is there only where the stars on each side are one, or three with bold.
    const has = (before: string, after: string) =>
      before.endsWith(a) && after.startsWith(b) && (f.mark !== 'italic' || (/\**$/.exec(before)![0].length % 2 === 1 && /^\**/.exec(after)![0].length % 2 === 1));
    if (has(text.slice(0, from), text.slice(to))) return put(from - a.length, to + b.length, picked, 0, picked.length);
    const stars = a.startsWith('*');
    if (picked.length > a.length + b.length && has(stars ? /^\**/.exec(picked)![0] : picked.slice(0, a.length), stars ? /\**$/.exec(picked)![0] : picked.slice(-b.length))) {
      const inside = picked.slice(a.length, -b.length);
      return put(from, to, inside, 0, inside.length);
    }
    // Signs go against the words: spaces stay outside.
    const lead = picked.trim() ? picked.length - picked.trimStart().length : 0, words = picked.trim();
    return put(from + lead, from + lead + words.length, a + words + b, a.length, a.length + words.length);
  }
  // The rest is about whole lines.
  const start = text.lastIndexOf('\n', from - 1) + 1, end = (i => (i < 0 ? text.length : i))(text.indexOf('\n', Math.max(from, to - 1)));
  const lines = text.slice(start, end).split('\n');
  const heading = /^#{1,6}\s+/;
  let out: string[];
  if ('wrap' in f) {
    const sign = { bullets: /^(\s*)[-*+]\s+/, numbers: /^(\s*)\d+[.)]\s+/, quote: /^(\s*)>\s?/ }[f.wrap];
    const full = lines.filter(l => l.trim()), on = full.length > 0 && full.every(l => sign.test(l));
    let n = 0;
    out = lines.map(l => {
      if (on) return l.replace(sign, '$1');
      if (!l.trim() && lines.length > 1) return f.wrap === 'quote' ? '>' : l;
      // One kind of list becomes the other. A heading in a list is not one any more.
      const bare = f.wrap === 'quote' ? l : l.replace(/^(\s*)(?:[-*+]|\d+[.)])\s+/, '$1').replace(heading, '');
      return bare.replace(/^(\s*)/, `$1${f.wrap === 'bullets' ? '- ' : f.wrap === 'quote' ? '> ' : `${++n}. `}`);
    });
  } else if (f.style === 'codeblock') {
    const fenced = lines.length > 2 && /^`{3,}/.test(lines[0]!) && /^`{3,}$/.test(lines.at(-1)!);
    out = fenced ? lines.slice(1, -1) : ['```', ...lines, '```'];
  } else {
    const sign = f.style === 'paragraph' ? '' : `${'#'.repeat(Number(f.style.slice(-1)))} `;
    out = lines.map(l => (l.trim() || lines.length === 1 ? sign + l.replace(heading, '') : l));
  }
  const s = out.join('\n');
  return lines.length > 1 ? put(start, end, s, 0, s.length) : put(start, end, s, s.length, s.length);
}

/**
 * The address written at a place in the text: any that starts with https:// and the like, without the full stop after
 * it, and in Markdown also the one of a link whose words are there.
 */
export function addressAt(text: string, at: number, markdown = false): string | undefined {
  const start = text.lastIndexOf('\n', at - 1) + 1, end = text.indexOf('\n', at);
  const line = text.slice(start, end < 0 ? undefined : end), p = at - start;
  const over = (m: RegExpMatchArray) => m.index! <= p && p <= m.index! + m[0].length;
  if (markdown) {
    const m = [...line.matchAll(/\[(?:\\.|[^\]\\])*\]\((?:<([^>]*)>|((?:\\.|[^\s()\\]|\([^\s()]*\))+))[^)]*\)/g)].find(over);
    if (m) return m[1] ?? m[2]!.replace(/\\(.)/g, '$1');
  }
  const m = [...line.matchAll(/\b(?:https?:\/\/|mailto:|tel:)[^\s<>"'`]+/gi)].find(over);
  let url = m?.[0].replace(/[.,;:!?*\]}]+$/, '');
  // A bracket at the end is the address's own only if it was opened in it.
  while (url?.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1).replace(/[.,;:!?]+$/, '');
  return url;
}

// ---- the field ----

export interface Source {
  /** What to put in the editor: the marks of Find, and the field over them. */
  els: HTMLElement[];
  value(): string;
  /** Show other text. The caret stays by the words it was at. */
  set(text: string): void;
  /** Change it as typing would. */
  edit(p: Place): void;
  place(): Place;
  hide(hidden: boolean): void;
  wrap(on: boolean): void;
  focused(): boolean;
  focus(): void;
  mark(matches: readonly FindMatch[], active: number): void;
  /** Select a place and scroll to it: `top` puts it at the top, else it only has to be in sight. */
  select(from: number, to: number, top?: boolean): void;
  resize(): void;
}

export function createSource(on: { typed(): void; moved(): void; focus(): void; blur(): void; undo(): void; redo(): void; files(files: File[]): boolean; /** Ctrl+click: the caret is there now. */ follow(): void }): Source {
  const ta = Object.assign(document.createElement('textarea'), { className: 'fl-src', spellcheck: false });
  ta.setAttribute('aria-label', 'Document text');
  // Undo and Redo here are the app's, as in the rich text.
  ta.dataset.undo = 'app';
  const found = Object.assign(document.createElement('div'), { className: 'fl-src fl-src-found' });
  const follow = () => {
    found.style.width = `${ta.clientWidth}px`;
    found.style.height = `${ta.clientHeight}px`;
    found.scrollTop = ta.scrollTop;
    found.scrollLeft = ta.scrollLeft;
  };
  const mark = (matches: readonly { from: number; to: number }[], active: number) => {
    const out: (Node | string)[] = [], t = ta.value;
    let end = 0;
    matches.forEach((m, i) => {
      out.push(t.slice(end, m.from), Object.assign(document.createElement('mark'), { className: i === active ? 'now' : '', textContent: t.slice(m.from, m.to) }));
      end = m.to;
    });
    // A field shows an empty line after a last line break; a block does only if something is on it.
    found.replaceChildren(...(matches.length ? [...out, `${t.slice(end)}\u200b`] : []));
    follow();
  };
  ta.addEventListener('scroll', follow);
  ta.addEventListener('input', () => {
    // Marks of the text before this key press would be in the wrong place. Find marks it again after the pause.
    found.replaceChildren();
    on.typed();
  });
  ta.addEventListener('focus', on.focus);
  ta.addEventListener('blur', on.blur);
  for (const e of ['keyup', 'click'] as const) ta.addEventListener(e, on.moved);
  ta.addEventListener('click', e => (e.ctrlKey || e.metaKey) && on.follow());
  ta.addEventListener('beforeinput', e => {
    if (!e.inputType.startsWith('history')) return;
    e.preventDefault();
    e.inputType === 'historyUndo' ? on.undo() : on.redo();
  });
  const pictures = (files: FileList | undefined) => [...(files ?? [])].filter(f => f.type.startsWith('image/'));
  ta.addEventListener('paste', e => {
    const files = pictures(e.clipboardData?.files);
    if (files.length && !e.clipboardData!.getData('text/plain').trim() && on.files(files)) e.preventDefault();
  });
  return {
    els: [found, ta],
    value: () => ta.value,
    set(text) {
      const old = ta.value;
      if (old === text) return;
      const { selectionStart: a, selectionEnd: b, scrollTop } = ta;
      let s = 0, e = 0;
      while (s < old.length && s < text.length && old[s] === text[s]) s++;
      while (e < old.length - s && e < text.length - s && old[old.length - 1 - e] === text[text.length - 1 - e]) e++;
      const at = (p: number) => (p <= s ? p : p >= old.length - e ? p + text.length - old.length : Math.min(p, text.length - e));
      ta.value = text;
      ta.setSelectionRange(at(a), at(b));
      ta.scrollTop = scrollTop;
      found.replaceChildren();
    },
    edit(p) {
      ta.value = p.text;
      ta.setSelectionRange(p.from, p.to);
      ta.focus();
      ta.dispatchEvent(new Event('input'));
    },
    place: () => ({ text: ta.value, from: ta.selectionStart, to: ta.selectionEnd }),
    hide: hidden => void (ta.hidden = found.hidden = hidden),
    wrap: w => void (ta.style.whiteSpace = found.style.whiteSpace = w ? 'pre-wrap' : 'pre'),
    focused: () => ta.ownerDocument.activeElement === ta,
    focus: () => ta.focus(),
    mark,
    select(from, to, top) {
      ta.setSelectionRange(from, to);
      const was = [...found.childNodes];
      // A place without text has no size: measure the letter after it.
      mark([{ from, to: Math.max(to, from + 1) }], 0);
      const { offsetTop: y, offsetLeft: x, offsetHeight: hi, offsetWidth: wi } = found.querySelector('mark')!;
      if (top) ta.scrollTop = y - 12;
      else if (y < ta.scrollTop + 20 || y + hi > ta.scrollTop + ta.clientHeight - 20) ta.scrollTop = y - ta.clientHeight / 3;
      if (x < ta.scrollLeft || x + wi > ta.scrollLeft + ta.clientWidth) ta.scrollLeft = x - ta.clientWidth / 3;
      if (from === to || top) found.replaceChildren(...was);
      follow();
    },
    resize: follow,
  };
}
