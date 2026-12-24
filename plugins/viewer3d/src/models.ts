/** The model files that are shown now. A file is read once for every object, crowd and viewer that shows it. */
import * as THREE from 'three';
import { load, type Loaded } from './files';

export const each = (o: THREE.Object3D, f: (m: THREE.Mesh) => void) => o.traverse(x => (x as THREE.Mesh).geometry && f(x as THREE.Mesh));
export const materials = (m: THREE.Mesh) => (Array.isArray(m.material) ? m.material : [m.material]) as THREE.Material[];

/** It is let go with the last that shows it. */
const models = new Map<string, { loaded: Promise<Loaded>; users: number; later: Set<() => void> }>();
export function borrow(ref: string, file: (ref: string) => Promise<Blob | undefined>, later: () => void): Promise<Loaded> {
  let m = models.get(ref);
  if (!m) {
    const waiting = new Set<() => void>();
    const loaded = (async () => {
      const f = await file(ref);
      if (!f) throw new Error(`The file ${ref.replace(/^attachment:/, '')} is missing.`);
      return load(f, ref, () => waiting.forEach(g => g()));
    })();
    models.set(ref, (m = { loaded, users: 0, later: waiting }));
  }
  m.users++;
  m.later.add(later);
  return m.loaded;
}
export function giveBack(ref: string, later: () => void) {
  const m = models.get(ref);
  if (!m) return;
  m.later.delete(later);
  if (--m.users > 0) return;
  models.delete(ref);
  void m.loaded.then(
    l =>
      each(l.root, x => {
        x.geometry.dispose();
        for (const mat of materials(x)) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          mat.dispose();
        }
      }),
    () => {},
  );
}

/** Light from all around, as in a room. */
export function roomLight(renderer: THREE.WebGLRenderer, room: THREE.Scene & { dispose(): void }): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer), texture = pmrem.fromScene(room, 0.04).texture;
  room.dispose();
  pmrem.dispose();
  return texture;
}
