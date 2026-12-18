import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { findMatches, type FindQuery } from '../src';

const found = (t: string, text: string, o: Omit<FindQuery, 'text'> = {}) => findMatches([t], { text, ...o }).map(m => t.slice(m.from, m.to));

describe('what Find matches', () => {
  it('any case, unless told otherwise', () => {
    expect(found('Moon moon MOON', 'moon')).toEqual(['Moon', 'moon', 'MOON']);
    expect(found('Moon moon MOON', 'moon', { matchCase: true })).toEqual(['moon']);
    expect(found('ÅNGSTRÖM ångström', 'ångström')).toEqual(['ÅNGSTRÖM', 'ångström']);
    expect(found('МОСКВА Москва', 'москва')).toHaveLength(2);
  });
  it('whole words, in any script; a sign at an end has no word to be part of', () => {
    expect(found('a moon, moons, _moon (moon)', 'moon', { words: true })).toEqual(['moon', 'moon']);
    expect(found('é cafés café', 'café', { words: true })).toEqual(['café']);
    expect(found('cost: $5 and $50', '$5', { words: true })).toEqual(['$5']);
    expect(found('C++ C++11', 'C++', { words: true })).toEqual(['C++', 'C++']);
  });
  it('signs mean themselves, and a space also finds one that does not break', () => {
    expect(found('a.b axb', 'a.b')).toEqual(['a.b']);
    expect(found('x-[y]{1}\\(z)|/^$*+?', '-[y]{1}\\(z)|/^$*+?')).toHaveLength(1);
    expect(found('10\u00a0km 10 km', '10 km')).toHaveLength(2);
  });
  it('nothing for nothing, no overlaps, and not across texts', () => {
    expect(findMatches(['abc'], { text: '' })).toEqual([]);
    expect(findMatches(['aaaa', 'a'], { text: 'aa' })).toEqual([{ text: 0, from: 0, to: 2 }, { text: 0, from: 2, to: 4 }]);
    expect(findMatches(['ab', 'cd'], { text: 'bc' })).toEqual([]);
    // Half of a surrogate pair is not a character.
    expect(findMatches(['😀😀'], { text: '😀' })).toEqual([{ text: 0, from: 0, to: 2 }, { text: 0, from: 2, to: 4 }]);
  });
  it('finds what a plain search finds, whatever is typed', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ unit: fc.constantFrom('a', 'b', '.', '*', '\\', ']', '-', ' ', '$', '(') }), { maxLength: 4 }), fc.string({ unit: fc.constantFrom('a', 'b', '.', '*', '\\', ']', '-', ' ', '$', '('), minLength: 1, maxLength: 3 }), (texts, text) => {
        const want = texts.flatMap((t, i) => {
          const out = [];
          for (let at = t.indexOf(text); at >= 0; at = t.indexOf(text, at + text.length)) out.push({ text: i, from: at, to: at + text.length });
          return out;
        });
        expect(findMatches(texts, { text, matchCase: true })).toEqual(want);
      }),
    );
  });
});
