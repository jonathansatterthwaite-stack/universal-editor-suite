import { describe, expect, it } from 'vitest';
import { callCode, callText, literal } from '../src/index';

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
