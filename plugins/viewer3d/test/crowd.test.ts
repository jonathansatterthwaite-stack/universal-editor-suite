import { beforeAll, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { CrowdItems, CrowdLook } from '@chimerikal/plugin-api';
import { templates } from '../../example-documents/src';
import strider from '../../example-documents/project/Strider.3d.json';
import { CrowdOf, merged } from '../src/crowd';
import { load, type Loaded } from '../src/files';
import { Rig } from '../src/rig';
import { normal } from '../src/scene';

const model = strider.data.objects[0]!.model!, files = templates.find(t => t.id === 'examples.strider')!.attachments!();
let loaded: Loaded;
beforeAll(async () => void (loaded = await load(files[model.file]!, model.file)));

const everywhere = new THREE.Frustum(...Array.from({ length: 6 }, () => new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6)));
const items = (n: number, time: number[], more: Partial<CrowdItems> = {}): CrowdItems => ({ count: n, at: Float32Array.from({ length: n * 3 }, (_, i) => i), pose: { time: Float32Array.from(time), values: { Speed: new Float32Array(n).fill(1) } }, ...more });
interface Inside { table: Float32Array; mesh: THREE.InstancedMesh; waiting: number; why?: string }
async function crowd(look: CrowdLook) {
  const scene = new THREE.Scene(), need = vi.fn(), c = new CrowdOf(look, { scene, need, file: async r => files[r] });
  const inside = c as unknown as Inside;
  if (look.object) await vi.waitFor(() => expect(c.box() ?? c.problem()).toBeDefined());
  return { c, scene, inside };
}
/** Where a vertex is by the table of poses, as the shader works it out. */
function posed({ table, mesh }: Inside, joints: number, item: number, v: number): THREE.Vector3 {
  const g = mesh.geometry, at = new THREE.Vector3().fromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute, v), out = new THREE.Vector3();
  for (let k = 0; k < 4; k++) {
    const much = g.getAttribute('jointMuch').getComponent(v, k), from = (item * joints + g.getAttribute('jointOn').getComponent(v, k)) * 12;
    const [x, y, z] = [0, 4, 8].map(r => table[from + r]! * at.x + table[from + r + 1]! * at.y + table[from + r + 2]! * at.z + table[from + r + 3]!) as [number, number, number];
    out.add(new THREE.Vector3(x, y, z).multiplyScalar(much));
  }
  return out;
}

it('has every part of a model where the 3D Viewer has it, for each one at its own time', async () => {
  const object = { model, layers: [{ type: 'clip', clip: 'Walk' }, { type: 'clip', clip: 'Run', weightBy: 'Speed' }, { type: 'motion', part: 'Tail_1', chain: true, y: 'sin(t * 3 - i) * 20' }] };
  const { c, inside } = await crowd({ object: object as never }), times = [0, 0.37, 5.1];
  c.set(items(3, times));
  expect(c.work(everywhere, Infinity)).toBe(true);
  const body = clone(loaded.root), holder = new THREE.Group();
  holder.add(body);
  const rig = new Rig(holder, body, loaded.clips), all = merged(body), of = normal({ objects: [object as never] }).objects[0]!;
  let checked = 0;
  times.forEach((t, i) => {
    rig.pose(of, t, { Speed: 1 });
    holder.updateMatrixWorld(true);
    let start = 0;
    body.traverse(o => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh) return;
      const n = m.geometry.getAttribute('position').count;
      for (let v = 0; v < n; v += 41) {
        const want = m.getVertexPosition(v, new THREE.Vector3()).applyMatrix4(m.matrixWorld);
        expect(posed(inside, all.joints.length, i, start + v).distanceTo(want)).toBeLessThan(1e-4);
        checked++;
      }
      start += n;
    });
  });
  expect(checked).toBeGreaterThan(50);
});
it('works out again only what changed, and goes on in the next picture when time is up', async () => {
  const { c, inside } = await crowd({ object: { model, layers: [{ type: 'clip', clip: 'Walk' }] } as never });
  c.set(items(4, [1, 2, 3, 4]));
  expect(c.work(everywhere, 0)).toBe(false);
  expect(inside.waiting).toBe(3);
  while (!c.work(everywhere, 0));
  expect(inside.waiting).toBe(0);
  c.set(items(4, [1, 2, 9, 4]));
  expect(inside.waiting).toBe(1);
  // One that went and came back is another one, even at the same time.
  c.work(everywhere, Infinity);
  c.set(items(3, [1, 2, 9]));
  c.set(items(4, [1, 2, 9, 0]));
  expect(inside.waiting).toBe(1);
  // What cannot be seen waits until it can.
  const nowhere = new THREE.Frustum(...Array.from({ length: 6 }, () => new THREE.Plane(new THREE.Vector3(0, 1, 0), -1e6)));
  expect(c.work(nowhere, Infinity)).toBe(true);
  expect(inside.waiting).toBe(1);
});
it('keeps room for more, and takes everything along when it needs still more', async () => {
  const { c, scene, inside } = await crowd({ shape: 'box' });
  const at = (n: number) => ({ count: n, at: Float32Array.from({ length: n * 3 }, (_, i) => i), color: new Float32Array(n * 3).fill(0.5) });
  c.set(at(3));
  const first = inside.mesh;
  c.set(at(8));
  expect(inside.mesh).toBe(first);
  c.set(at(50));
  expect(inside.mesh).not.toBe(first);
  expect(scene.children).toEqual([inside.mesh]);
  const m = new THREE.Matrix4();
  inside.mesh.getMatrixAt(49, m);
  expect(new THREE.Vector3().setFromMatrixPosition(m).toArray()).toEqual([147, 148, 149]);
  c.set(at(0));
  expect(inside.mesh.visible).toBe(false);
  c.remove();
  expect(scene.children).toEqual([]);
});
it('says why a model is not there', async () => {
  const { c } = await crowd({ object: { model: { ...model, file: 'attachment:files/none.glb' } } as never });
  expect(c.problem()).toMatch(/none\.glb is missing/);
  c.set(items(2, [0, 0]));
  expect(c.box()).toBeUndefined();
  c.remove();
});
it('takes the size and turn of an object along', async () => {
  const { c } = await crowd({ object: { shape: 'box', scale: { x: 4, y: 1, z: 1 }, rotation: { x: 0, y: 90, z: 0 }, position: { x: 99, y: 0, z: 0 } } as never });
  const { min, max } = c.box()!;
  expect(max.map((v, i) => Math.round((v - min[i]!) * 100) / 100)).toEqual([1, 1, 4]);
  expect(max[0]).toBeCloseTo(0.5);
});
