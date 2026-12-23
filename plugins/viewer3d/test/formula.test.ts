import { expect, it } from 'vitest';
import { formula, nameInFormula, parseFormula } from '../src/formula';

const at = (src: string, v: Record<string, number> = {}) => parseFormula(src).at(v);
const wrong = (src: string) => (formula(src) as Error).message;

it('works out sums the way they are written in a book', () => {
  expect(at('1 + 2 * 3')).toBe(7);
  expect(at('(1 + 2) * 3')).toBe(9);
  expect(at('-2 ^ 2')).toBe(-4);
  expect(at('2 ^ -1')).toBe(0.5);
  expect(at('2 ^ 3 ^ 2')).toBe(512);
  expect(at('10 - 2 - 3')).toBe(5);
  expect(at('-7 % 3')).toBe(2);
  expect(at('.5 + 1.5e1 ')).toBe(15.5);
  expect(at('')).toBe(0);
});
it('knows the time, the place in a chain and the names it is given', () => {
  expect(at('sin(t * pi)', { t: 0.5 })).toBeCloseTo(1);
  expect(at('t - i * Tempo_1', { t: 3, i: 2, Tempo_1: 0.5 })).toBe(2);
  expect(parseFormula('größe * t + sin(i)').names).toEqual(['größe', 't', 'i']);
  expect(at('nobody + 1')).toBe(1);
  expect(nameInFormula(' Walk speed ')).toBe('Walk_speed');
  expect(nameInFormula('2nd')).toBe('_2nd');
});
it('has the functions that motions are made of', () => {
  expect(at('mix(10, 20, .25)')).toBe(12.5);
  expect(at('clamp(9, 0, 1)')).toBe(1);
  expect(at('ease(-3) + ease(.5) + ease(7)')).toBe(1.5);
  expect(at('max(1, 5, 3)')).toBe(5);
  expect(at('step(2, 1.9) + step(2, 2)')).toBe(1);
  // Noise is smooth, the same each time, never past 1, and another one for another seed.
  let far = 0, jump = 0;
  for (let x = -20; x < 20; x += 0.01) {
    far = Math.max(far, Math.abs(at('noise(t)', { t: x })));
    jump = Math.max(jump, Math.abs(at('noise(t)', { t: x + 0.01 }) - at('noise(t)', { t: x })));
  }
  expect(far).toBeGreaterThan(0.5);
  expect(far).toBeLessThanOrEqual(1);
  expect(jump).toBeLessThan(0.04);
  expect(at('noise(2.3)')).toBe(at('noise(2.3)'));
  expect(at('noise(2.3, 1)')).not.toBe(at('noise(2.3, 2)'));
});
it('never gives anything that is not a number', () => {
  for (const src of ['1 / 0', 'sqrt(-1)', '0 / 0', '9 ^ 9999', 't % 0']) expect(at(src, { t: 1 })).toBe(0);
});
it('says what is wrong, and never reaches the page', () => {
  expect(wrong('1 +')).toBe('A number or a name is missing before the end.');
  expect(wrong('sin(t')).toBe('“)” is missing before the end.');
  expect(wrong('2 t')).toBe('“t” is not expected there.');
  expect(wrong('alert(1)')).toMatch(/^There is no function called “alert”/);
  expect(wrong('constructor(1)')).toMatch(/^There is no function/);
  expect(wrong('clamp(1)')).toBe('“clamp” takes 3 values, not 1.');
  expect(wrong('t.x')).toMatch(/not expected/);
  expect(wrong('('.repeat(5000))).toMatch(/too many brackets/);
  expect(at('constructor + toString + __proto__')).toBe(0);
});
