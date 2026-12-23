/** Where the selected objects are when the handles in the view are dragged: all of them together, around the active one. */
import * as THREE from 'three';
import type { SceneObject, Vec } from './scene';

export type Tool = 'select' | 'move' | 'rotate' | 'scale';
export interface Place { id: string; position: Vec; rotation: Vec; scale: Vec }
/** What the handles did, in the scene's own directions. `facing`: how the active object is turned, animation included. */
export type Pull = { move: THREE.Vector3; facing?: THREE.Quaternion } | { turn: THREE.Quaternion } | { grow: THREE.Vector3; facing: THREE.Quaternion };

const RAD = Math.PI / 180, AXES = ['x', 'y', 'z'] as const;
const vec = (v: Vec) => new THREE.Vector3(v.x, v.y, v.z);
const quat = (r: Vec) => new THREE.Quaternion().setFromEuler(new THREE.Euler(r.x * RAD, r.y * RAD, r.z * RAD));
const round = (n: number, digits: number) => Number(n.toFixed(digits)) + 0;

/** The same rotation in the angles closest to `near`: 190 and not -170 when it was at 180, and three small angles, not three near 180. */
export function angles(q: THREE.Quaternion, near: Vec): Vec {
  const e = new THREE.Euler().setFromQuaternion(q), a = { x: e.x / RAD, y: e.y / RAD, z: e.z / RAD };
  const [one, two] = [a, { x: a.x + 180, y: 180 - a.y, z: a.z + 180 }].map(v => {
    const out = { x: 0, y: 0, z: 0 };
    let far = 0;
    for (const k of AXES) {
      out[k] = round(v[k] + 360 * Math.round((near[k] - v[k]) / 360), 2);
      far += Math.abs(out[k] - near[k]);
    }
    return { out, far };
  }) as [{ out: Vec; far: number }, { out: Vec; far: number }];
  // A hair's difference is no reason to change all three.
  return two.far < one.far - 0.1 ? two.out : one.out;
}

/**
 * `was`: the objects as they were when the drag began, the active one last. `step`: the grid's smallest step; with `even`, the
 * active object goes to whole steps of it, and sizes change by tenths. `near`: the rotations shown last.
 */
export function dragged(was: readonly SceneObject[], pull: Pull, step: number, even = false, near?: ReadonlyMap<string, Vec>): Place[] {
  const active = was.at(-1);
  if (!active) return [];
  const pivot = vec(active.position), digits = Math.min(8, Math.max(0, Math.ceil(2 - Math.log10(step))));
  const by = 'move' in pull ? pull.move.clone() : undefined;
  if (by && even) {
    // Along the object's own directions there is no grid to go to: whole steps from where it was.
    if ('move' in pull && pull.facing) by.applyQuaternion(pull.facing.clone().invert()).divideScalar(step).round().multiplyScalar(step).applyQuaternion(pull.facing);
    else for (const k of AXES) if (Math.abs(by[k]) > step * 1e-6) by[k] = Math.round((pivot[k] + by[k]) / step) * step - pivot[k];
  }
  const grow = 'grow' in pull ? pull.grow.clone() : undefined;
  if (grow) for (const k of AXES) grow[k] = Math.max(even ? 0.1 : 0.001, even ? Math.round(grow[k] * 10) / 10 : grow[k]);

  return was.map(o => {
    const at = vec(o.position), out: Place = { id: o.id, position: { ...o.position }, rotation: { ...o.rotation }, scale: { ...o.scale } };
    if (by) at.add(by);
    else if ('turn' in pull) {
      at.sub(pivot).applyQuaternion(pull.turn).add(pivot);
      out.rotation = angles(pull.turn.clone().multiply(quat(o.rotation)), near?.get(o.id) ?? o.rotation);
    } else if (grow && 'grow' in pull) {
      at.sub(pivot).applyQuaternion(pull.facing.clone().invert()).multiply(grow).applyQuaternion(pull.facing).add(pivot);
      for (const k of AXES) if (grow[k] !== 1) out.scale[k] = Number((o.scale[k] * grow[k]).toPrecision(4));
    }
    // What did not change keeps every digit it had.
    for (const k of AXES) if (Math.abs(at[k] - o.position[k]) > step * 1e-6) out.position[k] = round(at[k], digits);
    return out;
  });
}

/** Whether a drag did anything. */
export const differs = (was: readonly SceneObject[], now: readonly Place[]) =>
  now.some((p, i) => (['position', 'rotation', 'scale'] as const).some(k => AXES.some(a => p[k][a] !== was[i]![k][a])));
