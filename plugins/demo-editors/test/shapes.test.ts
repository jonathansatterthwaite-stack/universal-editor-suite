import { expect, it } from 'vitest';
import { sceneKind } from '../src/index';

const shape = (id: string, more = {}) => ({ id, name: id, shape: 'circle', x: 1, y: 2, size: 50, color: '#ff0000', visible: true, ...more });
const scene = (...shapes: object[]) => ({ width: 400, height: 300, background: '#000000', shapes }) as never;

it('everything a drawing and its shapes store can be set in Properties', () => {
  const paths = (item?: string) => sceneKind.describe!(scene(shape('s1')), item).flatMap(p => p.fields).filter(f => !f.readonly).map(f => f.path);
  expect(paths()).toEqual(expect.arrayContaining(['/width', '/height', '/background']));
  expect(paths('s1').sort()).toEqual([...Object.keys(shape('s1')).filter(k => k !== 'id'), 'opacity'].map(k => `/shapes/0/${k}`).sort());
});
it('lists the shapes, and adds one with an id of its own', () => {
  const list = sceneKind.describe!(scene(shape('s1'), shape('shape3'))).find(p => p.list)!.list!;
  expect(list.rows.map(r => [r.name, r.item, r.detail])).toEqual([['s1', 's1', 'Circle'], ['shape3', 'shape3', 'Circle']]);
  expect(list.add!.map(a => a.value)).toMatchObject([{ id: 'shape4', shape: 'circle' }, { id: 'shape4', shape: 'square' }, { id: 'shape4', shape: 'triangle' }]);
  // The same place each time it is drawn.
  expect(sceneKind.describe!(scene(shape('s1'), shape('shape3'))).find(p => p.list)!.list).toEqual(list);
});
it('has a place for the user’s own properties, on the drawing and on each shape', () => {
  const s = scene(shape('a'), shape('b'));
  expect([sceneKind.custom!(s), sceneKind.custom!(s, 'b'), sceneKind.custom!(s, 'gone')]).toEqual(['/properties', '/shapes/1/properties', undefined]);
});

it('copies, pastes and removes shapes', () => {
  const s = scene(shape('s1', { name: 'Sun' }), shape('s2')), { copy, paste, remove } = sceneKind.clipboard!;
  const got = copy(s, ['s1'])!;
  expect(copy(s, [])).toBeUndefined();
  const once = paste(structuredClone(s), { data: got.data });
  const { shapes } = once.data as unknown as { shapes: { id: string; name: string; x: number; y: number }[] };
  // One of its own, where it can be seen.
  expect(shapes[2]).toMatchObject({ name: 'Sun 2', x: 21, y: 22 });
  expect(once.items).toEqual([shapes[2]!.id]);
  expect(new Set(shapes.map(x => x.id)).size).toBe(3);
  // The text says the same, so it can go through another app.
  expect(paste(structuredClone(s), { text: got.text })).toEqual(once);
  expect((remove(structuredClone(s), ['s1']) as unknown as { shapes: { id: string }[] }).shapes.map(x => x.id)).toEqual(['s2']);
});
it('takes from pasted text only what is a shape', () => {
  const s = scene(), { paste } = sceneKind.clipboard!;
  for (const text of ['hello', '[1, null]', '{"shape":"constructor"}', '"x"']) expect(() => paste(s, { text })).toThrow('only shapes');
  const { data } = paste(scene(), { text: '[{"shape":"circle","x":"a","size":1e99,"color":"red;}","more":1}, 3]' });
  expect((data as unknown as { shapes: object[] }).shapes).toEqual([{ id: expect.any(String), name: 'Circle', shape: 'circle', x: 0, y: 0, size: 1000, color: '#4a8cff', visible: true }]);
});
