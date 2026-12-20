import { describe, expect, it } from 'vitest';
import { reordered, type Order } from '../src/index';

describe('what is in front', () => {
  const go = (all: string, items: string, to: Order) => reordered([...all].map(id => ({ id })), [...items], to)?.map(s => s.id).join('');
  it('moves one past the next', () => {
    expect([go('abcd', 'b', 'forward'), go('abcd', 'b', 'backward'), go('abcd', 'b', 'front'), go('abcd', 'b', 'back')]).toEqual(['acbd', 'bacd', 'acdb', 'bacd']);
  });
  it('keeps several in their own order', () => {
    expect([go('abcd', 'ab', 'forward'), go('abcd', 'bd', 'backward'), go('abcd', 'ac', 'front'), go('abcd', 'cb', 'back')]).toEqual(['cabd', 'badc', 'bdac', 'bcad']);
  });
  it('says when there is nothing to do', () => {
    expect([go('abc', 'c', 'forward'), go('abc', 'bc', 'front'), go('abc', 'a', 'backward'), go('abc', '', 'back')]).toEqual([undefined, undefined, undefined, undefined]);
  });
});
