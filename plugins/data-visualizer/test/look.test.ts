import { describe, expect, it } from 'vitest';
import { applyLook, groupValue, lookChanges, optionsOf, renamedOption, withLook } from '../src/look';

describe('how a graph looks', () => {
  const schema = { node: { noun: 'node', colors: { Fire: '#ff0000' } }, qualities: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }] };
  it('changes one place, and nothing in what it was made from', () => {
    const was = JSON.stringify(schema);
    expect(withLook(schema, ['node', 'colors', 'Ice'], '#00ffff').node.colors).toEqual({ Fire: '#ff0000', Ice: '#00ffff' });
    expect(withLook(schema, ['qualities', 1, 'label'], 'Bee').qualities).toEqual([{ key: 'a', label: 'A' }, { key: 'b', label: 'Bee' }]);
    expect(withLook(schema, ['node', 'tierNames', '1'], 'Base').node).toMatchObject({ tierNames: { 1: 'Base' } });
    expect(JSON.stringify(schema)).toBe(was);
  });
  it('goes back to the automatic one, and leaves no empty list', () => {
    expect(withLook(schema, ['node', 'colors', 'Fire'], undefined).node).toEqual({ noun: 'node' });
    expect(withLook(schema, ['node', 'tierNames', '1'], '')).toEqual(schema);
  });
  it('keeps only what is different, and makes it again', () => {
    const now = { node: { noun: 'node', tierNames: { 2: 'Two' } }, qualities: [{ key: 'a', label: 'A' }, { key: 'b', label: 'Bee', options: ['x'] }] };
    const changes = lookChanges(schema, now);
    expect(changes).toEqual([{ at: ['node', 'colors'] }, { at: ['node', 'tierNames'], to: { 2: 'Two' } }, { at: ['qualities', 1, 'label'], to: 'Bee' }, { at: ['qualities', 1, 'options'], to: ['x'] }]);
    expect(applyLook(schema, changes)).toEqual(now);
    const fewer = { ...schema, qualities: [schema.qualities[1]!] };
    expect(lookChanges(schema, fewer)).toEqual([{ at: ['qualities'], to: fewer.qualities }]);
    expect(lookChanges(schema, structuredClone(schema))).toEqual([]);
  });
  it('takes any name for a group', () => {
    const colors = (withLook(schema, ['node', 'colors', '__proto__'], '#111111').node as { colors: object }).colors;
    expect(Object.keys(colors)).toEqual(['Fire', '__proto__']);
    expect(JSON.parse(JSON.stringify(colors))['__proto__']).toBe('#111111');
    expect(withLook(schema, ['node', 'colors', 'toString'], undefined)).toEqual(schema);
  });
  it('knows an option that got another name from one that is new', () => {
    expect(renamedOption(['low', 'high'], ['low', 'top'])).toEqual(['high', 'top']);
    expect(renamedOption(['low', 'high'], ['low', 'mid', 'high'])).toBeUndefined();
    expect(renamedOption(['low', 'high'], ['high', 'low'])).toBeUndefined();
    expect(optionsOf(' a, b ,,a')).toEqual(['a', 'b']);
  });
  it('reads a group as the ones that are there', () => {
    expect([groupValue(' 2 ', [1, 2]), groupValue('3', [1, 2]), groupValue('3', ['a']), groupValue('x', [1]), groupValue('', [1])]).toEqual([2, 3, '3', 'x', '']);
  });
});
