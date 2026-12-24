/**
 * Many things that look alike, drawn together. A model is drawn with one call for each of its materials, however many of
 * it there are: all its parts are one mesh, and where the parts of each one are is read from a texture while drawing. The
 * same Rig as in the 3D Viewer works that out, so a Layer does here what it does there.
 */
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Box3D, Crowd, CrowdItems, CrowdLook } from '@chimerikal/plugin-api';
import { boxOf, type Loaded } from './files';
import { borrow, each, giveBack, materials } from './models';
import { Rig } from './rig';
import { normal, type SceneObject } from './scene';

export const SHAPE: Record<NonNullable<CrowdLook['shape']>, () => THREE.BufferGeometry> = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  sphere: () => new THREE.SphereGeometry(0.5, 20, 12),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 20),
  cone: () => new THREE.ConeGeometry(0.5, 1, 20),
  torus: () => new THREE.TorusGeometry(0.4, 0.14, 10, 28),
  plane: () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
};
/** Texels in a row of the texture of poses. */
const WIDE = 1024;

/** One place a vertex can hang on: a part, or a bone as one skin has it. */
interface Joint { node: THREE.Object3D; before?: THREE.Matrix4 }
export interface Merged { geometry: THREE.BufferGeometry; materials: THREE.Material[]; joints: Joint[] }

/** All parts of a model as one mesh. Each vertex says which joints it hangs on, and how much on each. */
export function merged(root: THREE.Object3D): Merged {
  const mats: THREE.Material[] = [], joints: Joint[] = [], runs = new Map<THREE.Material, number[][]>();
  const meshes: { mesh: THREE.Mesh; at: number }[] = [];
  let count = 0;
  each(root, m => {
    if (!m.isMesh || !m.geometry.getAttribute('position')) return;
    meshes.push({ mesh: m, at: count });
    count += m.geometry.getAttribute('position').count;
  });
  const any = (name: string) => meshes.some(({ mesh }) => mesh.geometry.getAttribute(name));
  const position = new Float32Array(count * 3), norm = new Float32Array(count * 3), on = new Float32Array(count * 4), much = new Float32Array(count * 4);
  const uv = any('uv') ? new Float32Array(count * 2) : undefined, color = any('color') ? new Float32Array(count * 3).fill(1) : undefined;
  for (const { mesh, at } of meshes) {
    const g = mesh.geometry, p = g.getAttribute('position'), skin = mesh as THREE.SkinnedMesh;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const n = g.getAttribute('normal'), t = g.getAttribute('uv'), c = g.getAttribute('color'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    const first = joints.length, bones = skin.isSkinnedMesh && si && sw ? skin.skeleton : undefined;
    if (bones) bones.bones.forEach((b, i) => joints.push({ node: b, before: bones.boneInverses[i]!.clone().multiply(skin.bindMatrix) }));
    else joints.push({ node: mesh });
    for (let i = 0; i < p.count; i++) {
      const v = at + i;
      position.set([p.getX(i), p.getY(i), p.getZ(i)], v * 3);
      norm.set([n.getX(i), n.getY(i), n.getZ(i)], v * 3);
      if (uv && t) uv.set([t.getX(i), t.getY(i)], v * 2);
      if (color && c) color.set([c.getX(i), c.getY(i), c.getZ(i)], v * 3);
      if (bones) {
        on.set([si!.getX(i) + first, si!.getY(i) + first, si!.getZ(i) + first, si!.getW(i) + first], v * 4);
        much.set([sw!.getX(i), sw!.getY(i), sw!.getZ(i), sw!.getW(i)], v * 4);
      } else {
        on[v * 4] = first;
        much[v * 4] = 1;
      }
    }
    const index = g.index, all = index?.count ?? p.count, mine = materials(mesh);
    const groups = Array.isArray(mesh.material) && g.groups.length ? g.groups : [{ start: 0, count: all, materialIndex: 0 }];
    for (const r of groups) {
      const m = mine[r.materialIndex ?? 0], out: number[] = [];
      if (!m) continue;
      for (let i = r.start; i < Math.min(all, r.start + r.count); i++) out.push(at + (index ? index.getX(i) : i));
      if (!runs.has(m)) runs.set(m, (mats.push(m), []));
      runs.get(m)!.push(out);
    }
  }
  const geometry = new THREE.BufferGeometry(), index: number[] = [];
  mats.forEach((m, i) => {
    const start = index.length;
    for (const r of runs.get(m)!) for (const v of r) index.push(v);
    geometry.addGroup(start, index.length - start, i);
  });
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  if (uv) geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (color) geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('jointOn', new THREE.BufferAttribute(on, 4));
  geometry.setAttribute('jointMuch', new THREE.BufferAttribute(much, 4));
  geometry.setIndex(index);
  return { geometry, materials: mats, joints };
}

const POSED = `
attribute vec4 jointOn;
attribute vec4 jointMuch;
attribute float poseRow;
uniform highp sampler2D poses;
uniform int jointCount;
mat4 jointAt( float n ) {
  int i = ( int( poseRow ) * jointCount + int( n ) ) * 3;
  vec4 a = texelFetch( poses, ivec2( i % ${WIDE}, i / ${WIDE} ), 0 );
  vec4 b = texelFetch( poses, ivec2( ( i + 1 ) % ${WIDE}, ( i + 1 ) / ${WIDE} ), 0 );
  vec4 c = texelFetch( poses, ivec2( ( i + 2 ) % ${WIDE}, ( i + 2 ) / ${WIDE} ), 0 );
  return mat4( a.x, b.x, c.x, 0., a.y, b.y, c.y, 0., a.z, b.z, c.z, 0., a.w, b.w, c.w, 1. );
}
mat4 posed() {
  mat4 m = jointAt( jointOn.x ) * jointMuch.x;
  if ( jointMuch.y > 0. ) m += jointAt( jointOn.y ) * jointMuch.y;
  if ( jointMuch.z > 0. ) m += jointAt( jointOn.z ) * jointMuch.z;
  if ( jointMuch.w > 0. ) m += jointAt( jointOn.w ) * jointMuch.w;
  return m;
}
`;
type Uniforms = { poses: { value: THREE.Texture | null }; jointCount: { value: number } };
/** Make a material put each vertex where the pose of its item has it. `own`: it keeps its colour, whatever that of the item is. */
function poses<M extends THREE.Material>(m: M, uniforms: Uniforms, own = false): M {
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${POSED}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = mat3( posed() ) * normal;\n#ifdef USE_TANGENT\nvec3 objectTangent = mat3( posed() ) * tangent.xyz;\n#endif')
      .replace('#include <begin_vertex>', 'vec3 transformed = ( posed() * vec4( position, 1. ) ).xyz;');
    if (own) shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = vec3( 1. );\n#ifdef USE_COLOR\nvColor.rgb *= color;\n#endif\n#endif');
  };
  m.customProgramCacheKey = () => (own ? 'crowd-own' : 'crowd');
  return m;
}

export interface CrowdHost {
  scene: THREE.Scene;
  file?: (ref: string) => Promise<Blob | undefined>;
  need(): void;
}

const m1 = new THREE.Matrix4(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), q1 = new THREE.Quaternion(), c1 = new THREE.Color();
const NONE = { x: 0, y: 0, z: 0 };
/** An object's own turn and size. */
const standing = ({ rotation: r, scale: s }: SceneObject) =>
  new THREE.Matrix4().compose(new THREE.Vector3(), new THREE.Quaternion().setFromEuler(new THREE.Euler((r.x * Math.PI) / 180, (r.y * Math.PI) / 180, (r.z * Math.PI) / 180)), new THREE.Vector3(s.x, s.y, s.z));

export class CrowdOf implements Crowd {
  /** How many there are, and where: kept, since the look may come later and `pick` asks. */
  count = 0;
  readonly at: THREE.Vector3[] = [];
  readonly far: number[] = [];
  readonly bounds = new THREE.Box3();
  private mesh?: THREE.InstancedMesh;
  private room = 0;
  private items?: CrowdItems;
  private why?: string;
  private gone = false;
  private readonly own: { dispose(): void }[] = [];
  private picture?: THREE.CanvasTexture;
  // For one with a pose:
  private object?: SceneObject;
  private rig?: { rig: Rig; holder: THREE.Group; joints: Joint[] };
  private readonly uniforms: Uniforms = { poses: { value: null }, jointCount: { value: 1 } };
  private table = new Float32Array(0);
  /** Which items must be posed again. */
  private due: Uint8Array = new Uint8Array(0);
  private next = 0;
  private waiting = 0;
  private asked?: { time: Float32Array; names: string[]; values: Float32Array[] };
  private readonly later = () => this.host.need();

  constructor(private readonly look: CrowdLook, private readonly host: CrowdHost) {
    if (look.object !== undefined) {
      const o = normal({ objects: [look.object] }).objects[0]!;
      this.object = { ...o, position: NONE };
      if (o.model) {
        this.fetch(o.model.file);
        return;
      }
      const plain = o.layers.length ? undefined : this.plain(SHAPE[o.shape!]());
      if (plain) {
        // Its size and turn are the same for all, so they go into the mesh.
        plain.geometry.applyMatrix4(standing(o));
        for (const m of plain.materials) (m as THREE.MeshStandardMaterial).color?.set(o.color);
        this.show(plain);
        return;
      }
      const root = new THREE.Mesh(SHAPE[o.shape!](), this.material());
      root.material.color.set(o.color);
      this.own.push(root.geometry);
      this.pose({ root, clips: [], plain: false });
      return;
    }
    const { mesh } = look;
    if (!mesh) {
      this.show(this.plain(SHAPE[look.shape ?? 'box']()));
      return;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    if (mesh.uvs) g.setAttribute('uv', new THREE.BufferAttribute(mesh.uvs, 2));
    if (mesh.indices) g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    if (mesh.normals) g.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
    this.show(this.plain(mesh.normals ? g : flat(g)));
  }
  private material() {
    const { glow, opacity = 1, picture } = this.look, more = opacity < 1 ? { transparent: true, opacity, depthWrite: false } : {};
    if (picture) {
      this.picture = new THREE.CanvasTexture(picture);
      this.picture.colorSpace = THREE.SRGBColorSpace;
      this.picture.magFilter = THREE.NearestFilter;
      this.picture.anisotropy = 4;
      this.own.push(this.picture);
    }
    const map = this.picture ? { map: this.picture } : {};
    const m = glow ? new THREE.MeshBasicMaterial({ ...more, ...map, toneMapped: false }) : new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0, ...more, ...map });
    this.own.push(m);
    return m as THREE.MeshStandardMaterial;
  }
  private plain(geometry: THREE.BufferGeometry): Merged {
    this.own.push(geometry);
    return { geometry, materials: [this.material()], joints: [] };
  }
  private fetch(ref: string) {
    const { file } = this.host;
    borrow(ref, async r => file?.(r), this.later).then(
      l => {
        if (this.gone) return giveBack(ref, this.later);
        this.own.push({ dispose: () => giveBack(ref, this.later) });
        this.pose(l);
        this.host.need();
      },
      (e: unknown) => {
        giveBack(ref, this.later);
        this.why = e instanceof Error ? e.message : String(e);
        if (!this.gone) this.host.need();
      },
    );
  }
  /** Show a model, with the parts of each one where its Layers have them. */
  private pose(l: Loaded) {
    const body = clone(l.root), holder = new THREE.Group(), all = merged(body);
    if (!all.materials.length) return void (this.why = 'There is no surface in it, so many of it cannot be drawn at once.');
    this.own.push(all.geometry);
    const box = boxOf(body);
    holder.add(body);
    this.rig = { rig: new Rig(holder, body, l.clips), holder, joints: all.joints };
    this.uniforms.jointCount.value = all.joints.length;
    const mats = all.materials.map(m => {
      const tinted = l.plain || (!!this.look.tint && m.name === this.look.tint);
      const own = poses(l.plain ? this.material() : m.clone(), this.uniforms, !tinted);
      if (l.plain) (own as THREE.MeshStandardMaterial).color.set(this.object!.color);
      // The colour of each one is multiplied with it.
      else if (tinted) (own as THREE.MeshStandardMaterial).color?.set(0xffffff);
      if (!l.plain) this.own.push(own);
      return own;
    });
    this.show({ ...all, materials: mats }, box.applyMatrix4(standing(this.object!)));
  }
  private parts?: Merged;
  private show(all: Merged, box?: THREE.Box3) {
    this.parts = all;
    if (!box) all.geometry.computeBoundingBox();
    this.bounds.copy(box ?? all.geometry.boundingBox!);
    if (this.items) this.set(this.items);
  }
  /** As many as `n` fit now. */
  private grow(n: number) {
    if (this.mesh && n <= this.room) return this.mesh;
    const { geometry, materials: mats, joints } = this.parts!;
    this.room = Math.max(8, Math.ceil(n * 1.5));
    this.mesh?.removeFromParent();
    this.mesh?.dispose();
    const mesh = (this.mesh = new THREE.InstancedMesh(geometry, mats.length === 1 ? mats[0]! : mats, this.room));
    mesh.frustumCulled = false;
    const solid = !this.look.glow && (this.look.opacity ?? 1) >= 1;
    mesh.castShadow = solid && this.look.shape !== 'plane' && !this.look.picture;
    mesh.receiveShadow = !this.look.glow;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (joints.length) {
      this.uniforms.poses.value?.dispose();
      const high = Math.ceil((this.room * joints.length * 3) / WIDE);
      this.table = new Float32Array(WIDE * high * 4);
      const t = new THREE.DataTexture(this.table, WIDE, high, THREE.RGBAFormat, THREE.FloatType);
      this.uniforms.poses.value = t;
      this.due = new Uint8Array(this.room).fill(1);
      geometry.setAttribute('poseRow', new THREE.InstancedBufferAttribute(Float32Array.from({ length: this.room }, (_, i) => i), 1));
      mesh.customDepthMaterial = poses(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), this.uniforms);
    }
    this.host.scene.add(mesh);
    return mesh;
  }

  set(items: CrowdItems) {
    this.items = items;
    const n = (this.count = Math.max(0, Math.floor(items.count)));
    if (!this.parts) return;
    const mesh = this.grow(n), { at, turn, size, color, pose } = items, edge = this.edge();
    mesh.count = n;
    mesh.visible = n > 0;
    for (let i = 0; i < n; i++) {
      const p = (this.at[i] ??= new THREE.Vector3()).fromArray(at, i * 3);
      size ? v2.fromArray(size, i * 3) : v2.set(1, 1, 1);
      mesh.setMatrixAt(i, m1.compose(p, turn ? q1.fromArray(turn, i * 4) : q1.identity(), v2));
      this.far[i] = edge * Math.max(Math.abs(v2.x), Math.abs(v2.y), Math.abs(v2.z));
      if (color) mesh.setColorAt(i, c1.setRGB(color[i * 3]!, color[i * 3 + 1]!, color[i * 3 + 2]!, THREE.SRGBColorSpace));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (this.rig) this.ask(n, pose);
  }
  /** From the point it stands on to its furthest corner. */
  private edge() {
    const { min, max } = this.bounds;
    return Math.hypot(Math.max(-min.x, max.x), Math.max(-min.y, max.y), Math.max(-min.z, max.z));
  }
  /** Which ones are in another pose than they were drawn in. */
  private ask(n: number, pose: CrowdItems['pose']) {
    const names = Object.keys(pose?.values ?? {});
    let { asked } = this;
    if (!asked || asked.time.length !== this.room || asked.names.join() !== names.join()) {
      asked = this.asked = { time: new Float32Array(this.room), names, values: names.map(() => new Float32Array(this.room)) };
      this.due.fill(1);
    }
    // What is not there now is not looked at again until it is back.
    this.due.fill(1, n);
    this.waiting = 0;
    const pairs = [[asked.time, pose?.time] as const, ...names.map((k, j) => [asked.values[j]!, pose!.values[k]] as const)];
    for (let i = 0; i < n; i++) {
      for (const [was, now] of pairs) {
        const v = now?.[i] ?? 0;
        if (was[i] !== v) (was[i] = v), (this.due[i] = 1);
      }
      this.waiting += this.due[i]!;
    }
  }
  /**
   * Work out poses until `until`, those that can be seen first in turn. False if some are left: the next picture goes on
   * from there, so a big crowd moves a little less often and the view does not get slow.
   */
  work(seen: THREE.Frustum, until: number): boolean {
    const { rig: r, asked, object } = this;
    if (!r || !this.waiting || !asked || !object || !this.mesh) return true;
    const vars: Record<string, number> = {}, width = r.joints.length * 12, ball = new THREE.Sphere();
    let left = 0, some = false;
    for (let k = 0; k < this.count; k++) {
      const i = (this.next + k) % this.count;
      if (!this.due[i]) continue;
      ball.set(this.at[i]!, this.far[i]!);
      if (!seen.intersectsSphere(ball)) continue;
      if (some && performance.now() > until) {
        this.next = i;
        left = 1;
        break;
      }
      asked.names.forEach((name, j) => (vars[name] = asked.values[j]![i]!));
      r.rig.pose(object, asked.time[i]!, vars);
      r.holder.updateMatrixWorld(true);
      let to = i * width;
      for (const { node, before } of r.joints) {
        const e = (before ? m1.multiplyMatrices(node.matrixWorld, before) : node.matrixWorld).elements;
        for (let row = 0; row < 3; row++) for (let c = 0; c < 4; c++) this.table[to++] = e[c * 4 + row]!;
      }
      this.due[i] = 0;
      this.waiting--;
      some = true;
    }
    if (some) this.uniforms.poses.value!.needsUpdate = true;
    return !left;
  }

  repaint() {
    if (this.picture) this.picture.needsUpdate = true;
  }
  box(): Box3D | undefined {
    const { min, max } = this.bounds;
    return this.parts && { min: [min.x, min.y, min.z], max: [max.x, max.y, max.z] };
  }
  problem = () => this.why;
  remove() {
    this.gone = true;
    this.mesh?.removeFromParent();
    this.mesh?.customDepthMaterial?.dispose();
    this.mesh?.dispose();
    this.uniforms.poses.value?.dispose();
    this.own.splice(0).forEach(x => x.dispose());
    this.count = 0;
  }
}

/** A mesh with flat sides, each corner with the direction of its triangle. */
function flat(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.computeVertexNormals();
  return out;
}
