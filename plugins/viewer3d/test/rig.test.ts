import { beforeAll, expect, it } from 'vitest';
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { templates } from '../../example-documents/src';
import strider from '../../example-documents/project/Strider.3d.json';
import { describe as said, load, type Loaded } from '../src/files';
import { phaseOf, Rig } from '../src/rig';
import { normal, type ClipLayer, type Layer, type SceneObject } from '../src/scene';

const model = strider.data.objects[0]!.model!;
let file: Loaded;
beforeAll(async () => {
  const name = model.file.split('/').pop()!;
  file = await load(templates.find(t => t.id === 'examples.strider')!.attachments!()[model.file]!, name);
});
const deg = (q: THREE.Quaternion) => new THREE.Euler().setFromQuaternion(q).toArray().slice(0, 3).map(r => Math.round((r as number) * 1800 / Math.PI) / 10 + 0);
function set(...layers: Partial<Layer>[]) {
  const o = normal({ objects: [{ model, layers } as never] }).objects[0]! as SceneObject;
  const holder = new THREE.Group(), root = clone(file.root);
  holder.add(root);
  const rig = new Rig(holder, root, file.clips), get = (n: string) => root.getObjectByName(n)!;
  return { o, holder, get, leg: () => get('Front_L_Leg').quaternion.clone(), pose: (t: number, vars = {}) => rig.pose(o, t, vars) };
}
const clip = (name: string, more = {}): Partial<Layer> => ({ type: 'clip', clip: name, ...more });
const motion = (more = {}): Partial<Layer> => ({ type: 'motion', ...more });

it('says the same about the file as the example scene does', () => {
  expect(said(file, model.file)).toEqual(model);
});
it('plays a clip again and again, there and back, or once, and backwards', () => {
  const at = (l: Partial<ClipLayer>, ...t: number[]) => t.map(x => Number(phaseOf({ speed: 1, start: 0, repeat: 'loop', ...l } as ClipLayer, 2, x, undefined).toFixed(3)));
  expect(at({}, 0, 1, 2, 3.5)).toEqual([0, 0.5, 0, 0.75]);
  expect(at({ repeat: 'bounce' }, 1, 3, 4.5)).toEqual([0.5, 0.5, 0.25]);
  expect(at({ repeat: 'once' }, 1, 9)).toEqual([0.5, 1]);
  expect(at({ speed: -1 }, 0.5)).toEqual([0.75]);
  expect(at({ speed: 2, start: 1 }, 0.25)).toEqual([0.75]);
  expect(phaseOf({ follow: true } as ClipLayer, 2, 99, 0.3)).toBe(0.3);
});
it('shows the same moment the same way, whatever was shown before', () => {
  const s = set(clip('Walk'), motion({ part: 'Tail_1', chain: true, y: 'sin(t * 3 - i) * 20' }));
  const all = () => ['Body', 'Front_L_Leg', 'Tail_4'].flatMap(n => [...s.get(n).position.toArray(), ...s.get(n).quaternion.toArray()]);
  s.pose(0.3);
  const a = all();
  s.pose(7.9);
  expect(all()).not.toEqual(a);
  s.pose(0.3);
  expect(all()).toEqual(a);
});
it('blends clips by weight, each over the ones before it', () => {
  const t = 0.2, walk = set(clip('Walk')), run = set(clip('Run', { speed: 0.5 }));
  walk.pose(t);
  const a = walk.leg();
  run.pose(t);
  const b = run.leg();
  expect(a.angleTo(b)).toBeGreaterThan(0.2);
  const both = set(clip('Walk'), clip('Run', { speed: 0.5, weight: 0.25 }));
  expect(both.pose(t)).toEqual([1, 0.25]);
  expect(both.leg().angleTo(a)).toBeCloseTo(a.angleTo(b) / 4);
  both.o.layers[1]!.on = false;
  expect(both.pose(t)).toEqual([1, 0]);
  expect(both.leg().angleTo(a)).toBeCloseTo(0);
  // In step: a run that is twice as fast is as far along as the walk.
  const step = set(clip('Walk'), clip('Run', { follow: true }));
  step.pose(1.1 / 4);
  expect(step.leg().angleTo((run.pose(1.1 / 4), run.leg()))).toBeCloseTo(0);
});
it('adds a clip to what is there without its first moment', () => {
  const s = set(motion({ part: 'Front_L_Leg', z: '30' }), clip('Walk', { mix: 'add' }));
  s.pose(0);
  expect(deg(s.leg())).toEqual([0, 0, 30]);
  s.pose(1.1 / 4);
  expect(s.leg().angleTo(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 6)))).toBeCloseTo((26 * Math.PI) / 180, 1);
});
it('moves the object and its parts by formulas', () => {
  const s = set(motion({ y: 't * 90' }), motion({ moves: 'position', y: '2' }), motion({ moves: 'scale', x: '0.5' }), motion({ part: 'Tail_1', chain: true, x: '10 + i' }));
  s.o.position = { x: 1, y: 1, z: 1 };
  s.o.scale = { x: 2, y: 2, z: 2 };
  s.pose(1);
  expect(deg(s.holder.quaternion)).toEqual([0, 90, 0]);
  expect(s.holder.position.toArray()).toEqual([1, 3, 1]);
  expect(s.holder.scale.toArray()).toEqual([3, 2, 2]);
  expect(['Tail_1', 'Tail_2', 'Tail_6', 'Head'].map(n => deg(s.get(n).quaternion)[0])).toEqual([10, 11, 15, 0]);
  // Many turns, at half the weight: half as many.
  s.o.layers[0]!.weight = 0.5;
  s.pose(6);
  expect(Math.abs(deg(s.holder.quaternion)[1]!)).toBe(90);
  // Over what was before it: not further than it says.
  const over = set(motion({ moves: 'position', x: '4' }), motion({ moves: 'position', x: '1', mix: 'over', weight: 0.5 }));
  over.pose(0);
  expect(over.holder.position.x).toBe(2.5);
});
it('moves shape keys, and lets the user’s own properties set weights', () => {
  const s = set(motion({ moves: 'key', key: 'Blink', x: 't' }), clip('Walk', { weightBy: 'Speed * 2' }));
  const key = (n: string, k: string) => { const m = s.get(n) as THREE.Mesh; return m.morphTargetInfluences![m.morphTargetDictionary![k]!]; };
  s.o.keys = { Puff: 0.4 };
  expect(s.pose(0.5, { Speed: 0.3 })).toEqual([1, 0.6]);
  expect([key('Eye_L', 'Blink'), key('Eye_R', 'Blink'), key('Face', 'Puff'), key('Face', 'Ears')]).toEqual([0.5, 0.5, 0.4, 0]);
  expect(s.pose(0.5, { Speed: 9 })).toEqual([1, 1]);
  expect(s.pose(0.5)).toEqual([1, 0]);
});
it('leaves out what the file does not have', () => {
  const s = set(clip('Fly'), motion({ part: 'Wing', x: '9' }), motion({ moves: 'key', key: 'Smile', x: '1' }), motion({ x: 'sin(' }));
  expect(() => s.pose(1)).not.toThrow();
  expect(deg(s.holder.quaternion)).toEqual([0, 0, 0]);
});
