/**
 * What Find looks for (docs/PLAN.md §7.9). One rule for every editor, so a word is found the same way in each, and
 * later in Documents that no editor shows.
 */
import type { FindMatch } from '@chimerikal/plugin-api';

export interface FindQuery {
  text: string;
  matchCase?: boolean;
  /** Only where a letter or digit at either end of the text is not part of a longer word. */
  words?: boolean;
}

const WORD = '[\\p{L}\\p{M}\\p{N}_]';
const isWord = (c: string) => new RegExp(WORD, 'u').test(c);

/** The query as a pattern, or undefined if it looks for nothing. A space also finds one that does not break. */
export function findPattern(q: FindQuery): RegExp | undefined {
  if (!q.text) return undefined;
  const chars = [...q.text];
  const body = q.text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&').replace(/[ \u00a0]/g, '[ \\u00a0]');
  const before = q.words && isWord(chars[0]!) ? `(?<!${WORD})` : '';
  const after = q.words && isWord(chars.at(-1)!) ? `(?!${WORD})` : '';
  return new RegExp(before + body + after, q.matchCase ? 'gu' : 'giu');
}

/** Every match in the texts, in order. They never overlap, and none goes from one text into the next. */
export function findMatches(texts: readonly string[], q: FindQuery): FindMatch[] {
  const re = findPattern(q);
  const out: FindMatch[] = [];
  if (re) texts.forEach((t, text) => {
    for (const m of t.matchAll(re)) out.push({ text, from: m.index, to: m.index + m[0].length });
  });
  return out;
}
