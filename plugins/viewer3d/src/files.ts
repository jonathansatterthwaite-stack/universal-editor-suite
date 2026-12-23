/**
 * Model files: glTF (`.glb`, `.gltf`), FBX, OBJ, STL and PLY, read with the loaders of three.js. A file is from
 * anywhere, so nothing it points to is ever fetched: a glTF in several files is packed into one as it is imported, and
 * any other address is refused.
 */
import * as THREE from 'three';
import type { FormatHost } from '@chimerikal/plugin-api';
import type { Model, Vec } from './scene';

export interface Loaded {
  root: THREE.Object3D;
  clips: THREE.AnimationClip[];
  plain: boolean;
}
export const ENDINGS = ['.glb', '.gltf', '.fbx', '.obj', '.stl', '.ply'];
const MOST_PARTS = 500;
const NOWHERE = 'data:,';

const manager = (later?: () => void) => {
  const m = new THREE.LoadingManager(later);
  // What a file holds itself is a `blob:` or `data:` address by the time it is loaded.
  m.setURLModifier(url => (/^(blob|data):/i.test(url) ? url : NOWHERE));
  return m;
};
const endingOf = (name: string) => /\.[a-z0-9]+$/i.exec(name)?.[0].toLowerCase() ?? '';

/** Read a file. `name` says which format it is; `later` is called when pictures in it that take longer are there. Throws an Error that says what is wrong. */
export async function load(file: Blob, name: string, later?: () => void): Promise<Loaded> {
  const bytes = await file.arrayBuffer(), ending = endingOf(name);
  const mesh = (g: THREE.BufferGeometry): Loaded => {
    if (!g.getAttribute('position')?.count) throw new Error('There is nothing in it.');
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const coloured = !!g.getAttribute('color');
    const root = g.index || ending !== '.ply' || g.getAttribute('position').count % 3 === 0 ? new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: coloured, roughness: 0.6 })) : new THREE.Points(g, new THREE.PointsMaterial({ vertexColors: coloured, size: 2, sizeAttenuation: false }));
    return { root, clips: [], plain: !coloured };
  };
  switch (ending) {
    case '.glb':
    case '.gltf': {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const loader = new GLTFLoader(manager());
      // Pictures through an <img>: the desktop app lets a page load a `blob:` picture, but not fetch one.
      loader.register(parser => {
        parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
        return { name: 'pictures' };
      });
      const packed = /"(KHR_draco_mesh_compression|EXT_meshopt_compression|KHR_meshopt_compression|KHR_texture_basisu)"/.exec(new TextDecoder().decode(bytes.slice(0, 5_000_000)));
      const gltf = await loader.parseAsync(bytes, '').catch((e: unknown) => {
        if (packed) throw new Error(`It is compressed (${packed[1]}), which cannot be read yet. Save it without compression.`);
        throw e instanceof SyntaxError || e instanceof RangeError || e instanceof TypeError ? new Error('It is not a glTF file, or it is damaged.') : e;
      });
      return tidy({ root: gltf.scene ?? gltf.scenes[0] ?? new THREE.Group(), clips: gltf.animations, plain: false });
    }
    case '.fbx': {
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
      const root = new FBXLoader(manager(later)).parse(bytes, '');
      return tidy({ root, clips: root.animations, plain: false });
    }
    case '.obj': {
      const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
      const root = new OBJLoader(manager()).parse(new TextDecoder().decode(bytes));
      // Its colours are in another file (.mtl), which is not read.
      return tidy({ root, clips: [], plain: true });
    }
    case '.stl':
      return mesh(new (await import('three/addons/loaders/STLLoader.js')).STLLoader().parse(bytes));
    case '.ply':
      return mesh(new (await import('three/addons/loaders/PLYLoader.js')).PLYLoader().parse(bytes));
    default:
      throw new Error(`Only ${ENDINGS.join(', ')} files can be shown.`);
  }
}

/** Every part gets a name, since clips and copies find a part by it, and lights and cameras in the file go. */
function tidy(l: Loaded): Loaded {
  const names = new Map<string, string>(), gone: THREE.Object3D[] = [];
  let n = 0, seen = 0;
  l.root.traverse(o => {
    if ((o as THREE.Light).isLight || (o as THREE.Camera).isCamera) return void (o.children.length || gone.push(o), ((o as THREE.Light).isLight && ((o as THREE.Light).intensity = 0)));
    if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) seen++;
    if (!o.name) names.set(o.uuid, (o.name = `Part_${++n}`));
  });
  gone.forEach(o => o.removeFromParent());
  if (!seen) throw new Error('There is nothing to see in it.');
  for (const c of l.clips)
    for (const t of c.tracks) {
      const dot = t.name.indexOf('.'), own = names.get(t.name.slice(0, dot));
      if (own) t.name = own + t.name.slice(dot);
    }
  return l;
}

/** How much room it takes at rest. Point by point, or room is left for every shape key at once; a huge file is only estimated. */
export function boxOf(o: THREE.Object3D): THREE.Box3 {
  let points = 0;
  o.traverse(x => (points += (x as THREE.Mesh).geometry?.getAttribute('position')?.count ?? 0));
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o, points < 300_000);
}

/** What the Document says about it. */
export function describe(l: Loaded, file: string): Model {
  const parts: string[] = [], keys = new Set<string>();
  l.root.traverse(o => {
    if (o !== l.root) parts.push(o.name);
    for (const k of Object.keys((o as THREE.Mesh).morphTargetDictionary ?? {})) keys.add(k);
  });
  // Bones first, for a file with more parts than a list can show.
  const bones = new Set<string>();
  l.root.traverse(o => (o as THREE.Bone).isBone && bones.add(o.name));
  const names = [...new Set(parts)], few = names.length <= MOST_PARTS ? names : [...names.filter(p => bones.has(p)), ...names.filter(p => !bones.has(p))].slice(0, MOST_PARTS);
  const size = boxOf(l.root).getSize(new THREE.Vector3());
  // Two clips of one name could not be told apart.
  const clips = l.clips.filter((c, i) => l.clips.findIndex(d => d.name === c.name) === i);
  return { file, clips: clips.map(c => ({ name: c.name, seconds: Number(c.duration.toFixed(3)) })), parts: few, keys: [...keys], size: Number(Math.max(size.x, size.y, size.z, 1e-4).toPrecision(4)), ...(l.plain ? { plain: true } : {}) };
}
/** Other programs have Z up in these. */
export const turnOf = (name: string): Vec | undefined => (endingOf(name) === '.stl' ? { x: -90, y: 0, z: 0 } : undefined);

// ---- A glTF in several files, as one ----

type Gltf = { buffers?: { uri?: string; byteLength: number }[]; bufferViews?: { buffer: number; byteOffset?: number; byteLength: number }[]; images?: { uri?: string; bufferView?: number; mimeType?: string }[] };

/** A `.gltf` and the files beside it as one `.glb`. `beside` finds a file by the address in it. */
export async function packGltf(file: Blob, beside: FormatHost['beside'], warn: (m: string) => void): Promise<Blob> {
  let g: Gltf;
  try {
    g = JSON.parse(await file.text()) as Gltf;
  } catch {
    throw new Error('It is not a glTF file.');
  }
  if (!g || typeof g !== 'object') throw new Error('It is not a glTF file.');
  const parts: Uint8Array[] = [];
  let size = 0;
  const put = (b: Uint8Array) => {
    const at = size;
    parts.push(b, new Uint8Array((4 - (b.length % 4)) % 4));
    size += Math.ceil(b.length / 4) * 4;
    return at;
  };
  const get = async (uri: string): Promise<{ bytes: Uint8Array; type: string } | undefined> => {
    const data = /^data:([^;,]*)[^,]*?(;base64)?,(.*)$/s.exec(uri);
    if (data) return { type: data[1]!, bytes: data[2] ? Uint8Array.from(atob(data[3]!), c => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(data[3]!)) };
    const f = await beside(uri);
    return f && { type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) };
  };
  const starts: number[] = [];
  for (const b of g.buffers ?? []) {
    const got = b.uri === undefined ? undefined : await get(b.uri);
    if (!got) throw new Error(`“${b.uri ?? 'its data'}” is missing. Keep both in one folder, and choose or drop them together.`);
    starts.push(put(got.bytes));
  }
  for (const v of g.bufferViews ?? []) {
    v.byteOffset = (v.byteOffset ?? 0) + (starts[v.buffer] ?? 0);
    v.buffer = 0;
  }
  for (const i of g.images ?? []) {
    if (i.uri === undefined) continue;
    const got = await get(i.uri).catch(() => undefined), uri = i.uri;
    delete i.uri;
    if (!got) {
      warn(`The picture “${uri.slice(0, 80)}” is missing.`);
      i.uri = NOWHERE;
      continue;
    }
    i.mimeType ??= /^image\//.test(got.type) ? got.type : /\.jpe?g$/i.test(uri) ? 'image/jpeg' : 'image/png';
    (g.bufferViews ??= []).push({ buffer: 0, byteOffset: put(got.bytes), byteLength: got.bytes.length });
    i.bufferView = g.bufferViews.length - 1;
  }
  if (size) g.buffers = [{ byteLength: size }];
  const json = new TextEncoder().encode(JSON.stringify(g)), pad = (4 - (json.length % 4)) % 4;
  const u32 = (...n: number[]) => new Uint8Array(new Uint32Array(n).buffer);
  return new Blob([
    u32(0x46546c67, 2, 12 + 8 + json.length + pad + (size ? 8 + size : 0)), u32(json.length + pad, 0x4e4f534a), json, new Uint8Array(pad).fill(32),
    ...(size ? [u32(size, 0x004e4942), ...parts] : []),
  ] as BlobPart[], { type: 'model/gltf-binary' });
}

/** A file from the user, ready to keep: the file itself, or one file made of several. */
export async function whole(file: File, beside: FormatHost['beside'], warn: (m: string) => void): Promise<File> {
  if (endingOf(file.name) !== '.gltf') return file;
  return new File([await packGltf(file, beside, warn)], file.name.replace(/\.gltf$/i, '.glb'), { type: 'model/gltf-binary' });
}
