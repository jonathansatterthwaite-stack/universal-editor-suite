/** Text Documents: plain text, every character kept as it is, so that a file is saved as it was opened. The base of the Text Editor: every
 * other kind it shows is text with something more (Rich Text: index.ts), and can be made into this one. */
import type { DocumentFormat, DocumentKind, Json, PropertyPanel } from '@chimerikal/plugin-api';

export const TEXT = 'text';
export const textOf = (data: Json | undefined) => (data && typeof data === 'object' && !Array.isArray(data) && typeof data.text === 'string' ? data.text : '');

/** The text as it is shown and written in: a text field knows only one kind of line ending, and no mark in front. */
export const shown = (text: string) => text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');

/** The place in the text itself of one in `shown(text)`. */
export function placeIn(text: string, at: number): number {
  let i = text.startsWith('\ufeff') ? 1 : 0;
  for (; at > 0 && i < text.length; at--) i += text[i] === '\r' && text[i + 1] === '\n' ? 2 : 1;
  return i;
}

const NEWLINE = /\r\n?|\n/g;
/**
 * What was typed, as it goes in the file: `now` is `shown(old)` after an edit. Every line that was there keeps its
 * ending, and a new one gets that of most others. A byte order mark stays.
 */
export function typed(old: string, now: string): string {
  if (!old.includes('\r') && !old.startsWith('\ufeff')) return now;
  const mark = old.startsWith('\ufeff') ? '\ufeff' : '';
  const ends = old.match(NEWLINE) ?? [];
  const count = (e: string) => ends.filter(x => x === e).length;
  const most = ['\r\n', '\n', '\r'].reduce((a, b) => (count(b) > count(a) ? b : a));
  if (ends.every(e => e === most)) return mark + now.replace(/\n/g, most);
  const was = shown(old);
  let s = 0, e = 0;
  while (s < was.length && s < now.length && was[s] === now[s]) s++;
  while (e < was.length - s && e < now.length - s && was[was.length - 1 - e] === now[now.length - 1 - e]) e++;
  const lines = (t: string) => t.split('\n').length - 1;
  const before = lines(now.slice(0, s)), after = lines(now.slice(now.length - e)), between = lines(now) - before - after;
  // As many lines as there were, such as after Replace All: they are the same ones.
  const same = between === ends.length - before - after;
  let n = 0;
  const out = now.replace(/\n/g, () => {
    const i = n++;
    return i < before || same ? ends[i]! : i >= before + between ? ends[ends.length - (before + between + after - i)]! : most;
  });
  // An old \r can come right before another line's \n, and the two would be one ending.
  return mark + (shown(out) === now ? out : now.replace(/\n/g, most));
}

const ENDINGS: Record<string, string> = { '\r\n': 'Windows (CRLF)', '\n': 'Unix (LF)', '\r': 'Old Mac (CR)' };
/** How the lines of a text end; undefined for one line. */
const endings = (text: string) => {
  const kinds = [...new Set(text.match(NEWLINE))];
  return kinds.length > 1 ? 'mixed' : kinds[0];
};
/** The same text with every line ending so. */
export function withEndings(text: string, ending: string): string {
  if (!Object.hasOwn(ENDINGS, ending)) throw new Error(`Lines cannot end in “${ending}”.`);
  return text.replace(NEWLINE, ending);
}

export const textKind: DocumentKind = {
  id: TEXT,
  create: () => ({ text: '' }),
  items: () => [],
  describe(data, item): PropertyPanel[] {
    if (item !== undefined) return [];
    const t = shown(textOf(data)), ends = endings(textOf(data));
    return [{ title: 'Text', fields: [{ label: 'Lines', value: t.split('\n').length }, { label: 'Characters', value: t.length }, ...(ends
      ? [{ label: 'Line endings', type: 'choice' as const, value: ends, options: [...(ends === 'mixed' ? [{ value: 'mixed', label: 'Mixed' }] : []), ...Object.entries(ENDINGS).filter(([e]) => e !== '\r' || ends === '\r').map(([value, label]) => ({ value, label }))], command: { id: 'text.endings', arg: 'ending' }, description: 'How each line ends in the file. Some programs want one or the other.' }]
      : [])] }];
  },
  // Its file is only its text: they go beside it.
  custom: (_data, item) => (item === undefined ? '/beside/properties' : undefined),
};

export const textFormat: DocumentFormat = {
  id: 'text.plain',
  read: async (f, host) => ({ text: await host.text(f) }),
  write: async d => textOf(d.data),
};
