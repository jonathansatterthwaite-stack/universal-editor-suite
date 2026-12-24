import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { aimed, clean, groupFields, lookOf, nameOf, numberFields, placeNames, roundStep, scaleOf, trendOf, type PlotRow } from '../src/plot';

const rows: PlotRow[] = [
  { id: '1', key: 'worker', values: { name: 'Worker', cost: 50, health: 40, kind: 'soldier', tags: ['a'], elite: false } },
  { id: '2', key: 'heavy', values: { name: 'Heavy', cost: 130, health: 170, damage: 25, kind: 'soldier', tags: ['a', 'b'], elite: true } },
  { id: '3', key: 'hq', values: { name: '', cost: 400, health: 1500, kind: 'building', tags: ['a'], elite: false } },
  { id: '4', key: 'lancer', values: { name: 'Lancer', cost: 90, health: 80, damage: 12, kind: 'soldier', tags: ['b'], elite: false } },
];

describe('what a plot shows', () => {
  it('finds the numbers, and what the records are among', () => {
    expect(numberFields(rows)).toEqual(['cost', 'health', 'damage']);
    expect(groupFields(rows)).toEqual(['kind', 'tags', 'elite']);
    expect(rows.map(nameOf)).toEqual(['Worker', 'Heavy', 'hq', 'Lancer']);
    expect(numberFields([{ id: '1', key: '0', values: { n: Number.NaN } }, { id: '2', key: '1', values: { n: 1 } }])).toEqual([]);
  });
  it('keeps what was chosen for as long as the data has it', () => {
    expect(lookOf(rows, {})).toEqual({ x: 'cost', y: 'health', by: '', trend: false });
    expect(lookOf(rows, { x: 'damage', y: 'cost', by: 'kind', trend: true })).toEqual({ x: 'damage', y: 'cost', by: 'kind', trend: true });
    expect(lookOf(rows, { x: 'gone', y: 'cost', by: 'gone' })).toEqual({ x: 'health', y: 'cost', by: '', trend: false });
    // Nothing chosen: as they are coloured elsewhere. Nothing is a choice too.
    expect([lookOf(rows, {}, 'kind').by, lookOf(rows, { by: '' }, 'kind').by]).toEqual(['kind', '']);
    expect(lookOf([], {})).toEqual({ x: '', y: '', by: '', trend: false });
  });
});

describe('an axis', () => {
  it('has round steps, and starts at 0 unless the numbers are far from it', () => {
    expect(scaleOf([40, 1500], 4)).toEqual({ min: 0, max: 1500, ticks: [0, 500, 1000, 1500] });
    expect(scaleOf([96, 104], 4)).toEqual({ min: 96, max: 104, ticks: [96, 98, 100, 102, 104] });
    expect(scaleOf([0.1, 0.3], 3).ticks).toEqual([0, 0.1, 0.2, 0.3]);
    expect(scaleOf([-30, 10], 4).ticks).toEqual([-30, -20, -10, 0, 10]);
    expect([scaleOf([], 4), scaleOf([0, 0], 4), scaleOf([5], 4)].map(s => [s.min, s.max])).toEqual([[0, 1], [0, 1], [0, 10]]);
    expect([0.03, 1, 1.1, 3, 7, 120].map(roundStep)).toEqual([0.05, 1, 2, 5, 10, 200]);
  });
  it('holds every number, whatever they are', () => {
    fc.assert(fc.property(fc.array(fc.double({ min: -1e9, max: 1e9, noNaN: true }).map(clean), { minLength: 1, maxLength: 20 }), fc.integer({ min: 1, max: 30 }), (values, count) => {
      const s = scaleOf(values, count), slack = (s.max - s.min) * 1e-9;
      expect(s.max).toBeGreaterThan(s.min);
      expect(Math.min(...values)).toBeGreaterThanOrEqual(s.min - slack);
      expect(Math.max(...values)).toBeLessThanOrEqual(s.max + slack);
      expect(s.ticks.length).toBeLessThanOrEqual(count + 3);
      expect(s.ticks.every(Number.isFinite)).toBe(true);
    }));
  });
  it('reads a dragged dot as a number someone would type', () => {
    const s = scaleOf([0, 1500], 5);
    expect(aimed(733.219, s, 400, [40, 1500])).toBe(735);
    expect(aimed(4.4871, scaleOf([0, 10], 5), 400, [3.2, 5])).toBe(4.5);
    expect(aimed(4.4871, scaleOf([0, 10], 5), 400, [3, 5])).toBe(4);
  });
});

describe('the trend', () => {
  it('is the line most of the dots are near, whatever one of them does', () => {
    const line = [1, 2, 3, 4, 5, 6, 7].map(x => ({ x, y: 2 * x + 1 }));
    expect(trendOf(line)).toEqual({ slope: 2, at0: 1 });
    expect(trendOf([...line, { x: 8, y: 900 }])!.slope).toBeCloseTo(2, 5);
    expect(trendOf([{ x: 1, y: 1 }, { x: 2, y: 2 }])).toBeUndefined();
    expect(trendOf([1, 2, 3].map(y => ({ x: 4, y })))).toBeUndefined();
  });
});

describe('the names beside the dots', () => {
  it('goes to another side where there is no room, and is left out where there is none at all', () => {
    expect(placeNames([{ x: 50, y: 50, w: 30 }], 200, 100)).toEqual(['right']);
    expect(placeNames([{ x: 190, y: 50, w: 30 }], 200, 100)).toEqual(['left']);
    expect(placeNames([{ x: 50, y: 50, w: 30 }, { x: 66, y: 50, w: 30 }], 200, 100)).toEqual(['left', 'right']);
    expect(placeNames([{ x: 10, y: 10, w: 90 }], 60, 20)).toEqual([undefined]);
  });
  it('never puts one over another', () => {
    fc.assert(fc.property(fc.array(fc.record({ x: fc.integer({ min: 0, max: 400 }), y: fc.integer({ min: 0, max: 200 }), w: fc.integer({ min: 5, max: 90 }) }), { maxLength: 25 }), dots => {
      const box = dots.map(({ x, y, w }, i) => {
        const side = placeNames(dots, 400, 200)[i];
        return side === 'right' ? [x + 7, y - 7, x + 9 + w, y + 7] : side === 'left' ? [x - 9 - w, y - 7, x - 7, y + 7] : side === 'top' ? [x - w / 2, y - 20, x + w / 2, y - 6] : side === 'bottom' ? [x - w / 2, y + 6, x + w / 2, y + 20] : undefined;
      }).filter(b => b !== undefined);
      for (const [i, a] of box.entries()) for (const b of box.slice(i + 1)) expect(a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!).toBe(false);
    }));
  });
});
