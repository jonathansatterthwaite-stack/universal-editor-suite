import fc from 'fast-check';
// @ts-expect-error jsdom has no types of its own, and one constructor is all this needs.
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { ROW, createRowList, inSight, places, scrollFor } from '../src/rowlist';

describe('a long list', () => {
  it('makes every row that is in sight, and few others', () => {
    fc.assert(
      fc.property(fc.nat(5000), fc.nat(1200), fc.nat(120_000), (count, height, at) => {
        const scroll = Math.min(at, Math.max(0, count * ROW - height));
        const { from, to } = inSight(scroll, height, count);
        expect(from).toBeGreaterThanOrEqual(0);
        expect(to).toBeLessThanOrEqual(count);
        for (let i = Math.floor(scroll / ROW); i < count && i * ROW < scroll + height; i++) expect(i >= from && i < to).toBe(true);
        expect(to - from).toBeLessThanOrEqual(Math.ceil(height / ROW) + 26);
      }),
    );
    // The list got shorter than where it was scrolled to.
    expect(inSight(9000, 220, 5)).toEqual({ from: 0, to: 5 });
    expect(inSight(0, 0, 0)).toEqual({ from: 0, to: 0 });
  });

  it('scrolls no more than it takes', () => {
    expect(scrollFor(2, 100, 200)).toBe(2 * ROW);
    expect(scrollFor(5, 100, 200)).toBe(100);
    expect(scrollFor(20, 100, 200)).toBe(21 * ROW - 200);
  });

  it('counts each row among its own', () => {
    expect(places([0, 1, 1, 2, 1, 0, 1]).map(p => `${p.at}/${p.of}`)).toEqual(['1/2', '1/3', '2/3', '1/1', '3/3', '2/2', '1/1']);
    expect(places([])).toEqual([]);
  });

  it('leaves the rows that stay in sight alone, and shows a wanted row once it has a height', () => {
    const doc = new JSDOM('<div id="box"></div>').window.document as Document;
    const box = doc.getElementById('box')!;
    const list = createRowList(box);
    let made = 0;
    const shown = () => [...box.querySelectorAll('b')].map(x => Number(x.textContent));
    const row = (i: number, look = i) => ({ key: `r${i}`, look, make: (n: number) => (made++, Object.assign(doc.createElement('b'), { textContent: String(n) })) });
    list.draw(1000, i => row(i));
    list.reveal(500);
    list.resize(220);
    expect(shown()).toContain(500);
    expect(shown()).toEqual([...shown()].sort((a, b) => a - b));
    expect(shown().length).toBeLessThan(40);
    const kept = [...box.querySelectorAll('b')].find(x => x.textContent === '500');
    const before = made;
    list.reveal(503);
    expect([...box.querySelectorAll('b')].find(x => x.textContent === '500')).toBe(kept);
    list.reveal(510);
    expect(made - before).toBeLessThan(15);
    expect(shown()).toEqual(Array.from({ length: shown().length }, (_, k) => shown()[0]! + k));
    const inner = box.firstElementChild as HTMLElement;
    expect(inner.style.height).toBe(`${1000 * ROW}px`);
    expect(inner.style.paddingTop).toBe(`${shown()[0]! * ROW}px`);
    // Drawn again with one row other than it was, and one more above: the others keep their elements.
    const were = made, at = shown();
    list.draw(1001, i => (i === 0 ? row(5000) : i === 506 ? row(505, 9505) : row(i - 1)));
    expect(shown()).toEqual(at.map(n => (n === 506 ? 9505 : n - 1)));
    expect(made - were).toBe(2);
    expect([...box.querySelectorAll('b')]).toContain(kept);
    list.draw(2, i => row(i));
    expect(shown()).toEqual([0, 1]);
  });
});
