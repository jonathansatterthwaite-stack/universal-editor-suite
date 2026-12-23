import { expect, it } from 'vitest';
import { DataStore, UndoStack } from '@chimerikal/core';
import type { Json } from '@chimerikal/plugin-api';
import strider from '../../example-documents/project/Strider.3d.json';
import { span } from '../src/index';
import { emptyScene, find, layersFor, newModel, newShape, normal, problem, put, putLayers, sceneKind, sceneOf, SHAPES, type Model, type MotionLayer, type Scene, type ShapeName } from '../src/scene';

const example = () => structuredClone(strider.data) as unknown as Scene;
const json = (v: unknown) => v as Json;
function open(data: Scene) {
  const store = new DataStore(new UndoStack(), (_, d, o) => sceneKind.settle!(d, o));
  const id = store.create({ kind: 'scene3d', name: 'a' }, json(data));
  return { store, id, now: () => sceneOf(store.get(id)), change: (f: (d: Scene) => void) => store.change(id, 'x', d => f(d as Scene)) };
}

it('reads what is written by hand, and leaves a whole scene as it is', () => {
  expect(normal({})).toEqual({ background: '#2a2d33', light: 100, length: null, objects: [] });
  const e = json(example());
  expect(normal(e)).toBe(e);
  for (const odd of [null, 3, 'x', [], { objects: 4 }, { objects: [null, 7, { layers: [null, { type: 'clip' }, { type: 'motion', weight: 'much' }], position: [1, 2], shape: 'constructor', model: { file: 3 } }], length: -1, background: 'red' }] as Json[]) {
    const s = normal(odd);
    expect(normal(json(s))).toBe(s);
    for (const item of [undefined, ...s.objects.flatMap(o => [o.id, ...o.layers.map(l => l.id)])]) expect(() => sceneKind.describe!(json(s), item)).not.toThrow();
  }
  // Ids that are the same or not there, and what a newer version may have added.
  const s = normal({ objects: [{ id: 'a', glow: 2, layers: [{ id: 'a' }] }, { id: 'a' }, {}], fog: 1 });
  expect(new Set(s.objects.flatMap(o => [o.id, ...o.layers.map(l => l.id)])).size).toBe(4);
  expect([(s as unknown as { fog: number }).fog, (s.objects[0] as unknown as { glow: number }).glow]).toEqual([1, 2]);
});
it('describes only values that are there or can be set', () => {
  const s = example();
  s.objects[0]!.layers.push({ ...(layersFor(s.objects[0]!).at(-1)!.value as unknown as MotionLayer), id: 'n' });
  const d = open(s);
  for (const item of [undefined, ...s.objects.flatMap(o => [o.id, ...o.layers.map(l => l.id)])]) {
    const panels = sceneKind.describe!(json(d.now()), item);
    const fields = panels.flatMap(p => [...p.fields, ...(p.list?.rows ?? []).flatMap(r => [...(r.field ? [r.field] : []), ...(r.fields ?? [])])]);
    expect(fields.length, item).toBeGreaterThan(4);
    for (const f of fields) if (f.path) d.store.set(d.id, f.path, (f.value ?? d.store.get(d.id, )) === undefined ? null : f.value ?? valueAt(d.now(), f.path));
  }
  expect(d.now().objects).toHaveLength(2);
});
const valueAt = (v: unknown, path: string): Json => path.slice(1).split('/').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], v) as Json;

it('adds things beside what is there, with names and ids of their own', () => {
  const s = example();
  const ids = [...put(s, [newShape('cone'), newShape('cone')]), ...put(s, [newShape('plane')])];
  expect(new Set(ids).size).toBe(3);
  const [a, b, floor] = ids.map(i => find(s, i)!.object);
  expect([a!.name, b!.name, floor!.name]).toEqual(['Cone', 'Cone 2', 'Plane']);
  // Strider is 1.9 long, so half of it and half a cone.
  expect(a!.position.x).toBeGreaterThan(1.3);
  expect(b!.position.x).toBeGreaterThan(a!.position.x + 1);
  expect(floor!.position).toEqual({ x: 0, y: 0, z: 0 });
  expect(json(s)).toEqual(normal(json(s)));
});
it('offers every clip and motion, and none of them starts with a problem', () => {
  const s = example(), o = s.objects[0]!;
  const all = layersFor(o);
  expect(all.map(l => l.label)).toEqual(['Clip: Stand', 'Clip: Walk', 'Clip: Run', 'Clip: Hop', 'Motion', 'Spin', 'Sway', 'Wobble', 'Bob', 'Orbit', 'Pulse', 'Shape Key']);
  expect((all[1]!.value as { name: string }).name).toBe('Walk 2');
  putLayers(s, o, all.map(l => l.value));
  for (const l of o.layers) expect(problem(s, o, l), l.name).toBeUndefined();
  expect(json(s)).toEqual(normal(json(s)));
  // Properties puts them in as they are.
  const d = open(example());
  d.store.insertAt(d.id, '/objects/1/layers/-', layersFor(d.now().objects[1]!)[1]!.value);
  expect(d.now().objects[1]!.layers.at(-1)).toMatchObject({ name: 'Spin', id: expect.stringMatching(/^l\d+$/) });
  for (const k of Object.keys(SHAPES) as ShapeName[]) expect(normal({ objects: [newShape(k)] }).objects[0]!.shape).toBe(k);
});
it('refuses a formula that cannot be read as it is typed, and says what is wrong with one from a file', () => {
  const d = open(example()), was = d.now();
  expect(() => d.store.set(d.id, '/objects/1/layers/0/x', 'cos(t')).toThrow('“)” is missing before the end.');
  expect(d.now()).toBe(was);
  const s = example();
  (s.objects[1]!.layers[0] as MotionLayer).x = 'cos(';
  const e = open(s);
  e.store.set(e.id, '/objects/1/layers/0/weight', 0.5);
  expect(problem(e.now(), e.now().objects[1]!, e.now().objects[1]!.layers[0]!)).toMatch(/missing/);
  // A name that is not known is not refused: the property may still have to be made.
  d.store.set(d.id, '/objects/1/layers/0/x', 'Wind * 2');
  const p = () => problem(d.now(), d.now().objects[1]!, d.now().objects[1]!.layers[0]!);
  expect(p()).toMatch(/^“Wind” is not known/);
  d.store.set(d.id, '/properties', [{ name: 'Wind', type: 'number', value: 3 }]);
  expect(p()).toBeUndefined();
});
it('copies objects and layers, and takes nothing for granted in text', () => {
  const { copy, paste, remove } = sceneKind.clipboard!;
  const s = example(), got = copy(json(s), ['ball', 'run'])!;
  expect(JSON.parse(got.text)).toEqual(got.data);
  const into = json(example()), r = paste(into, { text: got.text }, 'strider'), n = sceneOf(r.data);
  expect(r.items).toHaveLength(2);
  expect(n.objects.map(o => o.name)).toEqual(['Strider', 'Ball 2', 'Ball']);
  expect(n.objects[0]!.layers.at(-1)).toMatchObject({ name: 'Run 2', clip: 'Run', follow: true });
  expect(n.objects[1]!.layers.map(l => l.name)).toEqual(['Orbit', 'Bounce']);
  expect(json(n)).toEqual(normal(json(n)));
  expect(() => paste(json(example()), { text: 'hello' })).toThrow('only objects and layers');
  expect(() => paste(json(example()), { text: '{"layers":[{}]}' })).toThrow('select the object');
  const left = sceneOf(remove(json(example()), ['ball', 'walk', 'ears']));
  expect(left.objects.map(o => o.layers.length)).toEqual([4]);
});
it('makes the playback bar as long as the scene, or its longest clip', () => {
  const model: Model = { file: 'attachment:files/a.glb', clips: [{ name: 'a', seconds: 2 }, { name: 'b', seconds: 9 }], parts: [], keys: [], size: 1 };
  const s = emptyScene();
  expect(span(s)).toBe(4);
  put(s, [newModel('A', model)]);
  expect(s.objects[0]!.layers.map(l => l.name)).toEqual(['a']);
  expect(span(s)).toBe(2);
  s.objects[0]!.layers[0]!.speed = -0.5;
  expect(span(s)).toBe(4);
  s.length = 7;
  expect(span(s)).toBe(7);
});
