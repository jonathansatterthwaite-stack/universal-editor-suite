import { expect, it } from 'vitest';
import { describe as said, load, packGltf, turnOf, whole } from '../src/files';

const f32 = (...n: number[]) => new Uint8Array(new Float32Array(n).buffer);
const triangle = f32(0, 0, 0, 1, 0, 0, 0, 2, 0);
const gltf = (more: object = {}, uri = 'tri angle.bin') => new File([JSON.stringify({
  asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, children: [1] }, { name: 'Lamp', translation: [0, 9, 0] }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 2, 0] }],
  bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ uri, byteLength: 36 }], ...more,
})], 'Tri.gltf');
const none = async () => undefined;

it('packs a glTF and the files beside it into one', async () => {
  const asked: string[] = [], beside = async (a: string) => (asked.push(a), new File([triangle], 'x.bin'));
  const one = await whole(gltf(), beside, () => {});
  expect([one.name, asked]).toEqual(['Tri.glb', ['tri angle.bin']]);
  const l = await load(one, one.name), m = said(l, 'attachment:files/Tri.glb');
  expect([m.size, m.clips, m.parts.includes('Lamp'), m.parts.every(Boolean)]).toEqual([2, [], true, true]);
  // Data in the address itself.
  const inside = await packGltf(gltf({}, `data:application/octet-stream;base64,${btoa(String.fromCharCode(...triangle))}`), none, () => {});
  expect((await load(inside, 'a.glb')).root.getObjectByProperty('isMesh', true as never)).toBeTruthy();
});
it('says which file is missing, and never goes looking on the web', async () => {
  await expect(packGltf(gltf(), none, () => {})).rejects.toThrow('“tri angle.bin” is missing');
  const warned: string[] = [];
  const packed = await packGltf(gltf({ images: [{ uri: 'https://example.com/track.png' }] }), async a => (a.endsWith('.bin') ? new File([triangle], 'b') : undefined), m => warned.push(m));
  expect(warned).toEqual(['The picture “https://example.com/track.png” is missing.']);
  expect(await packed.text()).not.toContain('example.com');
  await expect(packGltf(new File(['no'], 'a.gltf'), none, () => {})).rejects.toThrow('not a glTF');
});
it('says when a file is compressed in a way it cannot read', async () => {
  await expect(load(gltf({ extensionsUsed: ['KHR_draco_mesh_compression'], extensionsRequired: ['KHR_draco_mesh_compression'], buffers: [] }), 'a.gltf')).rejects.toThrow('It is compressed (KHR_draco_mesh_compression)');
});
it('reads OBJ, STL, PLY and FBX', async () => {
  const obj = await load(new Blob(['o Roof\nv 0 0 0\nv 4 0 0\nv 0 3 0\nf 1 2 3\n']), 'a.OBJ');
  expect(said(obj, 'x')).toEqual({ file: 'x', clips: [], parts: ['Roof'], keys: [], size: 4, plain: true });
  const stl = await load(new Blob(['solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 5 0\nendloop\nendfacet\nendsolid a']), 'a.stl');
  expect([said(stl, 'x').size, turnOf('a.STL'), turnOf('a.obj')]).toEqual([5, { x: -90, y: 0, z: 0 }, undefined]);
  const ply = await load(new Blob(['ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 255 0 0\n1 0 0 255 0 0\n0 1 0 255 0 0\n3 0 1 2\n']), 'a.ply');
  expect(said(ply, 'x').plain).toBeUndefined();
  const fbx = await load(new Blob([`; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXVersion: 7400
}
GlobalSettings:  {
	Version: 1000
}
Objects:  {
	Geometry: 100, "Geometry::Tri", "Mesh" {
		Vertices: *9 {
			a: 0,0,0,30,0,0,0,20,0
		}
		PolygonVertexIndex: *3 {
			a: 0,1,-3
		}
		GeometryVersion: 124
	}
	Model: 200, "Model::Sail", "Mesh" {
		Version: 232
	}
}
Connections:  {
	C: "OO",200,0
	C: "OO",100,200
}
`]), 'a.fbx');
  expect(said(fbx, 'x')).toMatchObject({ parts: ['Sail'], size: 30 });
});
it('says so when there is nothing to see, or it is something else', async () => {
  await expect(load(new Blob(['']), 'a.obj')).rejects.toThrow('nothing to see');
  await expect(load(new Blob(['x']), 'a.blend')).rejects.toThrow('Only .glb');
  await expect(load(new Blob(['garbage']), 'a.glb')).rejects.toThrow('not a glTF file, or it is damaged');
});
it('gives every part a name that its clips know', async () => {
  const bytes = new File([triangle, f32(0, 1), f32(0, 0, 0, 1, 0, 0)], 'x'), base = { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 2, 0] };
  const moving = gltf({
    buffers: [{ uri: 'x', byteLength: 68 }], bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 8 }, { buffer: 0, byteOffset: 44, byteLength: 24 }],
    accessors: [base, { bufferView: 1, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] }, { bufferView: 2, componentType: 5126, count: 2, type: 'VEC3' }],
    animations: [{ name: 'Slide', samplers: [{ input: 1, output: 2 }], channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }] }],
  });
  const l = await load(await packGltf(moving, async () => bytes, () => {}), 'a.glb');
  const part = l.clips[0]!.tracks[0]!.name.split('.')[0]!;
  expect(said(l, 'x').parts).toContain(part);
});
