import { describe, expect, it } from 'vitest';
import { placeTip } from '../src/tooltip';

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
