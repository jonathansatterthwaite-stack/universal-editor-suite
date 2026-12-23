import { describe, expect, it } from 'vitest';
import type { HistoryStep } from '@chimerikal/plugin-api';
import { callCode, callText, endsOf, literal, rowsOf } from '../src/index';

describe('calls in the Undo History', () => {
  it('writes plain data as a literal that evaluates back to it', () => {
    for (const v of [null, true, -1.5, 'it\'s "q" \\ \n é', [], {}, { a: [1, { 'b-c': 'x' }], $record: 'Item' }, 'ends with \\'])
      expect(new Function(`return (${literal(v)})`)()).toEqual(v);
  });

  it('shows the Command like a function, and copies it as code', () => {
    const call = { command: 'shapes.move', title: 'Move Shapes', module: 'Shapes', args: { items: ['sun'], dx: 4 } };
    expect(callText(call)).toBe("shapes.move({ items: ['sun'], dx: 4 })");
    expect(callCode(call)).toBe("ctx.commands.run('shapes.move', { items: ['sun'], dx: 4 });");
    expect(callText({ command: 'a.b', title: '', module: '' })).toBe('a.b()');
  });
});

describe('timelines in the Undo History', () => {
  /** Steps written as `id<after`. */
  const history = (text: string): HistoryStep[] => text.split(' ').map(t => t.split('<').map(Number)).map(([id, after]) => ({ id: id!, after: after!, label: `s${id}` }));
  const text = (all: HistoryStep[], line: number[], folded?: Set<number>) =>
    rowsOf(all, line.map(id => all.find(s => s.id === id)!), folded).map(r => `${'>'.repeat(r.depth)}${r.step.id}${r.first ? `(${r.first})` : ''}`).join(' ');

  it('is a plain list when nothing was split off', () => expect(text(history('1<0 2<1 3<2'), [1, 2, 3])).toBe('1 2 3'));
  it('lists the others under the step they leave from', () => {
    // 1 2 3, back to 1, then 4 5; back to 4, then 6.
    const all = history('1<0 2<1 3<2 4<1 5<4 6<4');
    expect(text(all, [1, 4, 6])).toBe('1 >2(2) >3 4 >5(1) 6');
    expect(text(all, [1, 2, 3])).toBe('1 >4(3) >>5(1) >6 2 3');
    expect(text(all, [1, 2, 3], new Set([4]))).toBe('1 >4(3) 2 3');
    expect(endsOf(all).map(s => s.id)).toEqual([3, 5, 6]);
  });
  it('lists those that leave from Start', () => expect(text(history('1<0 2<0'), [2])).toBe('>1(1) 2'));
});
