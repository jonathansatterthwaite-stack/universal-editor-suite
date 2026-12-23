import { expect, it } from 'vitest';
import * as THREE from 'three';
import { angles, differs, dragged } from '../src/drag';
import { normal, type SceneObject } from '../src/scene';

const objects = (...o: object[]): SceneObject[] => normal({ objects: o.map((x, i) => ({ id: `o${i}`, name: `o${i}`, shape: 'box', ...x })) as never }).objects;
const at = (x: number, y: number, z: number) => ({ x, y, z });
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const q = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...([x, y, z].map(d => (d * Math.PI) / 180) as [number, number, number])));

it('moves everything by the same, and keeps what did not change to the last digit', () => {
  const was = objects({ position: at(0.123456789, 1, 0) }, { position: at(3, 0, 0) });
  const now = dragged(was, { move: v(0, 0, 0.51239) }, 0.1);
  expect(now.map(p => p.position)).toEqual([at(0.123456789, 1, 0.512), at(3, 0, 0.512)]);
  expect(now[0]!.rotation).toEqual(was[0]!.rotation);
  expect(differs(was, now)).toBe(true);
  expect(differs(was, dragged(was, { move: v(0, 0, 0) }, 0.1))).toBe(false);
});
it('goes to whole steps of the grid along the axis that is dragged only', () => {
  const was = objects({ position: at(0.24, 0.05, 0) });
  expect(dragged(was, { move: v(0.5, 0, 0) }, 0.1, true)[0]!.position).toEqual(at(0.7, 0.05, 0));
  const turned = dragged(was, { move: v(0.71, 0.71, 0), facing: q(0, 0, 45) }, 0.5, true)[0]!.position;
  expect(Math.hypot(turned.x - 0.24, turned.y - 0.05)).toBeCloseTo(1, 2);
});
it('turns a group around the active object, which stays', () => {
  const [a, b] = dragged(objects({ position: at(2, 0, 0) }, { position: at(1, 0, 0) }), { turn: q(0, 90, 0) }, 0.1);
  expect(a).toMatchObject({ position: at(1, 0, -1), rotation: at(0, 90, 0) });
  expect(b).toMatchObject({ position: at(1, 0, 0), rotation: at(0, 90, 0) });
});
it('goes on counting degrees, past half a turn and a whole one', () => {
  const was = objects({}), near = new Map<string, { x: number; y: number; z: number }>();
  let last = at(0, 0, 0);
  for (let d = 0; d <= 400; d += 20) near.set('o0', (last = dragged(was, { turn: q(0, d, 0) }, 0.1, false, near)[0]!.rotation));
  expect(last).toEqual(at(0, 400, 0));
  expect(angles(q(0, 120, 0), at(0, 100, 0))).toEqual(at(0, 120, 0));
  expect(angles(q(10, 0, 0), at(370, 0, 0))).toEqual(at(370, 0, 0));
});
it('changes sizes, never to nothing or inside out, and by tenths when asked', () => {
  const was = objects({ position: at(2, 0, 0), scale: at(2, 1, 1) }, { position: at(1, 0, 0) }), facing = q(0, 0, 0);
  expect(dragged(was, { grow: v(1.5, 1, 1), facing }, 0.1)[0]).toMatchObject({ position: at(2.5, 0, 0), scale: at(3, 1, 1) });
  expect(dragged(was, { grow: v(1.234, 1, 1), facing }, 0.1, true)[0]!.scale).toEqual(at(2.4, 1, 1));
  const none = dragged(was, { grow: v(-3, -3, -3), facing }, 0.1)[1]!.scale;
  expect(Math.min(none.x, none.y, none.z)).toBeGreaterThan(0);
});
