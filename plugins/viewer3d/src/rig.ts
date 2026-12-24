/**
 * An object in a moment: its parts put where its Layers have them at a time. Everything follows from the time alone, so
 * any moment can be shown, forwards or backwards, and looks the same each time.
 */
import * as THREE from 'three';
import { formula } from './formula';
import type { ClipLayer, Layer, MotionLayer, SceneObject, Vec } from './scene';

const RAD = Math.PI / 180;
type Prop = 'position' | 'quaternion' | 'scale' | 'morph';
interface Rest {
  node: THREE.Object3D;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
  morph?: number[];
}
interface Track {
  node: THREE.Object3D;
  prop: Prop;
  /** Which shape key, for a track of one. */
  index?: number;
  at(t: number): ArrayLike<number>;
  /** What it starts with: a Clip that is added adds what differs from this. */
  first: number[];
}
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), e1 = new THREE.Euler(), one = new THREE.Quaternion();

/** How long a Clip layer has been going, as a part of its clip from 0 to 1. */
export function phaseOf(l: ClipLayer, seconds: number, t: number, below: number | undefined): number {
  if (l.follow && below !== undefined) return below;
  if (!(seconds > 0)) return 0;
  const x = (t * l.speed + l.start) / seconds;
  if (l.repeat === 'once') return Math.min(1, Math.max(0, x));
  if (l.repeat === 'bounce') {
    const y = x - 2 * Math.floor(x / 2);
    return y > 1 ? 2 - y : y;
  }
  return x - Math.floor(x);
}

export class Rig {
  private readonly rest: Rest[] = [];
  private readonly restOf = new Map<THREE.Object3D, Rest>();
  private readonly byName = new Map<string, Rest>();
  private readonly tracks = new Map<string, { seconds: number; tracks: Track[] }>();
  /** `holder` has the object's own place; the parts are in `body`, inside it. */
  constructor(private readonly holder: THREE.Object3D, body: THREE.Object3D, private readonly clips: readonly THREE.AnimationClip[]) {
    body.traverse(node => {
      const r: Rest = { node, position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone(), ...((node as THREE.Mesh).morphTargetInfluences ? { morph: [...(node as THREE.Mesh).morphTargetInfluences!] } : {}) };
      this.rest.push(r);
      this.restOf.set(node, r);
      if (!this.byName.has(node.name)) this.byName.set(node.name, r);
    });
  }

  /** Put everything where it is at `t` seconds. Returns how much each Layer counts, in their order. */
  pose(o: Pick<SceneObject, 'position' | 'rotation' | 'scale' | 'keys' | 'layers'>, t: number, vars: Readonly<Record<string, number>>): number[] {
    const { holder } = this;
    holder.position.copy(o.position as THREE.Vector3);
    holder.quaternion.setFromEuler(turn(o.rotation));
    holder.scale.copy(o.scale as THREE.Vector3);
    for (const r of this.rest) {
      r.node.position.copy(r.position);
      r.node.quaternion.copy(r.quaternion);
      r.node.scale.copy(r.scale);
      const m = (r.node as THREE.Mesh).morphTargetInfluences;
      if (m) r.morph!.forEach((v, i) => (m[i] = v));
    }
    for (const [k, v] of Object.entries(o.keys ?? {})) this.key(k, () => v);

    let below: number | undefined;
    return o.layers.map(l => {
      const own = l.type === 'clip' ? this.clip(l.clip) : undefined, phase = l.type === 'clip' && own ? phaseOf(l, own.seconds, t, below) : undefined;
      if (phase !== undefined) below = phase;
      const w = this.weight(l, t, vars);
      if (w <= 0) return 0;
      if (l.type === 'motion') this.motion(l, w, t * l.speed + l.start, vars, o);
      else if (own) for (const track of own.tracks) this.track(track, phase! * own.seconds, w, l.mix === 'add');
      return w;
    });
  }

  private weight(l: Layer, t: number, vars: Readonly<Record<string, number>>) {
    if (!l.on) return 0;
    const f = l.weightBy ? formula(l.weightBy) : undefined;
    return Math.min(1, Math.max(0, l.weight * (!f ? 1 : f instanceof Error ? 0 : f.at({ ...vars, t, i: 0 }))));
  }

  private key(name: string, to: (was: number) => number) {
    for (const { node } of this.rest) {
      const { morphTargetDictionary: names, morphTargetInfluences: m } = node as THREE.Mesh;
      const i = names && Object.hasOwn(names, name) ? names[name] : undefined;
      if (i !== undefined && m) m[i] = to(m[i] ?? 0);
    }
  }

  private track({ node, prop, index, at, first }: Track, t: number, w: number, add: boolean) {
    const v = at(t);
    if (prop === 'quaternion') {
      q1.fromArray(v as number[]).normalize();
      if (add) node.quaternion.multiply(one.identity().slerp(q2.fromArray(first).normalize().invert().multiply(q1), w));
      else node.quaternion.slerp(q1, w);
    } else if (prop === 'morph') {
      const m = (node as THREE.Mesh).morphTargetInfluences!;
      for (let i = 0; i < v.length; i++) {
        const k = index ?? i;
        if (k < m.length) m[k] = add ? m[k]! + (v[i]! - first[i]!) * w : m[k]! + (v[i]! - m[k]!) * w;
      }
    } else
      (['x', 'y', 'z'] as const).forEach((a, i) => {
        const p = node[prop], n = v[i]!, f = first[i]!;
        p[a] = !add ? p[a] + (n - p[a]) * w : prop === 'position' ? p[a] + (n - f) * w : p[a] * (1 + ((f ? n / f : 1) - 1) * w);
      });
  }

  private motion(l: MotionLayer, w: number, t: number, vars: Readonly<Record<string, number>>, o: { position: Vec; rotation: Vec; scale: Vec }) {
    const f = [l.x, l.y, l.z].map(src => formula(src));
    const value = (k: number, i: number) => ((x = f[k]!) => (x instanceof Error ? 0 : x.at({ ...vars, t, i })))();
    if (l.moves === 'key') return this.key(l.key ?? '', was => (l.mix === 'add' ? was + value(0, 0) * w : was + (value(0, 0) - was) * w));
    const put = (node: THREE.Object3D, i: number, rest: { position: Vec; quaternion: THREE.Quaternion; scale: Vec }) => {
      const x = value(0, i), y = value(1, i), z = value(2, i), over = l.mix === 'over';
      if (l.moves === 'rotation') {
        q1.setFromEuler(turn({ x, y, z }));
        // Many turns cannot be blended by the shortest way round, so a part of a turn is a part of the angles.
        if (over) node.quaternion.slerp(q2.copy(rest.quaternion).multiply(q1), w);
        else node.quaternion.multiply(q1.setFromEuler(turn({ x: x * w, y: y * w, z: z * w })));
      } else {
        const by = { x, y, z };
        for (const a of ['x', 'y', 'z'] as const) {
          const p = node[l.moves as 'position' | 'scale'], r = (l.moves === 'position' ? rest.position : rest.scale)[a], to = l.moves === 'position' ? r + by[a] : r * (1 + by[a]);
          p[a] = over ? p[a] + (to - p[a]) * w : l.moves === 'position' ? p[a] + by[a] * w : p[a] * (1 + by[a] * w);
        }
      }
    };
    if (!l.part) return put(this.holder, 0, { position: o.position, quaternion: new THREE.Quaternion().setFromEuler(turn(o.rotation)), scale: o.scale });
    const from = this.byName.get(l.part);
    if (!from) return;
    const down = (node: THREE.Object3D, i: number) => {
      const r = this.restOf.get(node);
      if (r) put(node, i, r);
      if (l.chain) for (const c of node.children) down(c, i + 1);
    };
    down(from.node, 0);
  }

  /** The tracks of a clip, each with the part it moves. Read when it is first needed. */
  private clip(name: string) {
    let c = this.tracks.get(name);
    const clip = c ? undefined : this.clips.find(x => x.name === name);
    if (clip) {
      const tracks = clip.tracks.flatMap((t): Track[] => {
        const p = THREE.PropertyBinding.parseTrackName(t.name) as unknown as { nodeName?: string; propertyName: string; propertyIndex?: string };
        const node = this.byName.get(p.nodeName ?? '')?.node as THREE.Mesh | undefined;
        const prop = p.propertyName === 'morphTargetInfluences' ? 'morph' : (['position', 'quaternion', 'scale'] as const).find(x => x === p.propertyName);
        if (!node || !prop || (prop === 'morph' && !node.morphTargetInfluences) || !t.times.length) return [];
        const index = prop === 'morph' && p.propertyIndex !== undefined ? (node.morphTargetDictionary?.[p.propertyIndex] ?? Number(p.propertyIndex)) : undefined;
        const path = (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant();
        const at = (s: number) => path.evaluate(s) as unknown as ArrayLike<number>;
        return [{ node, prop, ...(index === undefined ? {} : { index }), at, first: Array.from(at(0)) }];
      });
      this.tracks.set(name, (c = { seconds: clip.duration, tracks }));
    }
    return c;
  }
}
const turn = (v: Vec) => e1.set(v.x * RAD, v.y * RAD, v.z * RAD, 'XYZ');
