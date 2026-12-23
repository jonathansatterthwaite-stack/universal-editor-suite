import { describe, expect, it } from 'vitest';
import { placeBeside, placeTip } from '../src/tooltip';

const view = { w: 800, h: 600 };
const tip = { w: 200, h: 80 };

describe('where a tooltip goes', () => {
  it('is centred under what it is about', () => {
    expect(placeTip({ x: 300, y: 100, w: 100, h: 22 }, tip, view)).toEqual({ x: 250, y: 128 });
  });

  it('stays inside the window at its sides', () => {
    expect(placeTip({ x: 0, y: 100, w: 20, h: 20 }, tip, view).x).toBe(4);
    expect(placeTip({ x: 790, y: 100, w: 10, h: 20 }, tip, view).x).toBe(596);
  });

  it('goes above when there is no room below', () => {
    expect(placeTip({ x: 300, y: 560, w: 100, h: 22 }, tip, view).y).toBe(560 - 6 - 80);
  });

  it('keeps inside the window when there is room neither below nor above', () => {
    expect(placeTip({ x: 300, y: 20, w: 100, h: 560 }, tip, { w: 800, h: 600 }).y).toBe(600 - 80 - 4);
  });
});

describe('beside a menu or list', () => {
  it('is to its right, level with the item', () => expect(placeBeside({ x: 100, y: 50, w: 200, h: 300 }, 90, tip, view)).toEqual({ x: 306, y: 90 }));
  it('is to its left when there is no room to the right', () => expect(placeBeside({ x: 500, y: 50, w: 250, h: 300 }, 90, tip, view)).toEqual({ x: 294, y: 90 }));
  it('is nowhere beside a list as wide as the window', () => expect(placeBeside({ x: 0, y: 500, w: 800, h: 40 }, 500, tip, view)).toBeUndefined());
  it('stays inside the window', () => expect(placeBeside({ x: 100, y: 50, w: 200, h: 540 }, 580, tip, view)!.y).toBe(600 - 80 - 4));
});
