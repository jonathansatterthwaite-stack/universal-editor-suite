import { expect, it } from 'vitest';
import { eachOf } from '../src';

it('works on a few at a time, and keeps the order', async () => {
  let now = 0, most = 0;
  const out = await eachOf(Array.from({ length: 30 }, (_, i) => i), async i => {
    most = Math.max(most, ++now);
    await new Promise(r => setTimeout(r, (i * 7) % 5));
    now--;
    return i * 2;
  });
  expect(out).toEqual(Array.from({ length: 30 }, (_, i) => i * 2));
  expect(most).toBe(8);
  expect(await eachOf([], async () => 1)).toEqual([]);
  await expect(eachOf([1, 2], async i => Promise.reject(new Error(String(i))))).rejects.toThrow('1');
});
