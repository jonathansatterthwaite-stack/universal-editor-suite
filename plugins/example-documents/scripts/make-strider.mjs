// Makes the model of the example 3D scene: a small walking creature with bones in its tail, shape keys and four clips.
// Run it from the top folder: node plugins/example-documents/scripts/make-strider.mjs. It writes the file and the scene.
import { createHash } from 'node:crypto';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { describe, load } from '../../viewer3d/src/files.ts';

globalThis.FileReader = class {
  readAsArrayBuffer(b) { void b.arrayBuffer().then(r => { this.result = r; this.onloadend(); }); }
};
const RAD = Math.PI / 180;
const mat = (name, color, roughness = 0.6) => Object.assign(new THREE.MeshStandardMaterial({ color, roughness }), { name });
const SKIN = mat('Skin', '#ff9d4d'), DARK = mat('Dark', '#3b2f4a', 0.4), BELLY = mat('Belly', '#ffe2b8');
const mesh = (name, g, m, at = [0, 0, 0]) => {
  g.deleteAttribute('uv');
  const o = new THREE.Mesh(g, m);
  o.name = name;
  o.position.set(...at);
  return o;
};
const joint = (name, at, ...kids) => { const o = new THREE.Bone(); o.name = name; o.position.set(...at); if (kids.length) o.add(...kids); return o; };

// ---- The body ----
const HIP = 0.74;
const legs = {};
const leg = (name, x, z) => (legs[name] = joint(`${name}_Leg`, [x, -0.1, z],
  mesh(`${name}_Thigh`, new THREE.CapsuleGeometry(0.075, 0.2, 4, 12).translate(0, -0.14, 0), SKIN),
  joint(`${name}_Knee`, [0, -0.3, 0], mesh(`${name}_Shin`, new THREE.CapsuleGeometry(0.055, 0.2, 4, 12).translate(0, -0.13, 0), SKIN), mesh(`${name}_Foot`, new THREE.SphereGeometry(0.085, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.8, 1.3).translate(0, -0.34, 0.03), DARK))));

const face = new THREE.SphereGeometry(0.27, 28, 20);
const head = mesh('Face', face, SKIN);
// Shape keys: every point goes somewhere else, as a sculptor would move it.
const key = f => {
  const p = face.getAttribute('position'), out = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) f(v.fromBufferAttribute(p, i)), v.sub(new THREE.Vector3().fromBufferAttribute(p, i)).toArray(out, i * 3);
  return new THREE.BufferAttribute(out, 3);
};
face.morphAttributes.position = [
  key(v => { if (v.y < 0.05) v.multiplyScalar(1 + 0.45 * Math.max(0, 1 - Math.abs(v.y + 0.08) / 0.16) * Math.min(1, Math.abs(v.x) / 0.12)); }),
  key(v => { if (v.y > 0) v.y += Math.max(0, 1 - Math.hypot(Math.abs(v.x) - 0.15, v.z) / 0.11) * 0.3; }),
];
face.morphTargetsRelative = true;
head.updateMorphTargets();
head.morphTargetDictionary = { Puff: 0, Ears: 1 };
const eye = (name, x) => {
  const g = new THREE.SphereGeometry(0.05, 14, 10), e = mesh(name, g, DARK, [x, 0.07, 0.235]), p = g.getAttribute('position'), d = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) d[i * 3 + 1] = -p.getY(i) * 0.88;
  g.morphAttributes.position = [new THREE.BufferAttribute(d, 3)];
  g.morphTargetsRelative = true;
  e.updateMorphTargets();
  e.morphTargetDictionary = { Blink: 0 };
  return e;
};
const headBone = joint('Head', [0, 0.2, 0.42], head, eye('Eye_L', 0.115), eye('Eye_R', -0.115), mesh('Nose', new THREE.SphereGeometry(0.035, 12, 8), DARK, [0, -0.01, 0.275]));

// ---- The tail: one skin over six bones ----
const N = 6, LEN = 0.13;
let last;
const bones = Array.from({ length: N }, (_, i) => { const b = joint(`Tail_${i + 1}`, i ? [0, 0, -LEN] : [0, 0.08, -0.36]); last?.add(b); return (last = b); });
const tube = new THREE.CylinderGeometry(0.02, 0.085, N * LEN, 12, N * 3).rotateX(-Math.PI / 2).translate(0, 0, (-N * LEN) / 2);
const tp = tube.getAttribute('position'), si = [], sw = [];
for (let i = 0; i < tp.count; i++) {
  const x = Math.min(N - 1, Math.max(0, -tp.getZ(i) / LEN)), a = Math.floor(x), f = x - a;
  si.push(a, Math.min(N - 1, a + 1), 0, 0);
  sw.push(1 - f, f, 0, 0);
}
tube.deleteAttribute('uv');
tube.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
tube.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
const skin = new THREE.SkinnedMesh(tube, SKIN);
skin.name = 'Tail_Skin';
skin.position.set(0, 0.08, -0.36);

const body = joint('Body', [0, HIP, 0], mesh('Trunk', new THREE.CapsuleGeometry(0.25, 0.42, 8, 24).rotateX(Math.PI / 2), SKIN), mesh('Belly_Patch', new THREE.SphereGeometry(0.235, 20, 14).scale(0.9, 0.75, 1.5).translate(0, -0.075, 0), BELLY),
  headBone, bones[0], skin, leg('Front_L', 0.15, 0.24), leg('Front_R', -0.15, 0.24), leg('Back_L', 0.15, -0.24), leg('Back_R', -0.15, -0.24));
const root = new THREE.Group();
root.name = 'Strider';
root.add(body);
root.updateMatrixWorld(true);
skin.bind(new THREE.Skeleton(bones));

// ---- The clips ----
const turn = (name, seconds, n, f) => {
  const times = [], values = [];
  for (let k = 0; k <= n; k++) times.push((seconds * k) / n), values.push(...new THREE.Quaternion().setFromEuler(new THREE.Euler(...f(k / n).map(d => d * RAD))).toArray());
  return new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, values);
};
const move = (name, seconds, n, f) => {
  const times = [], values = [];
  for (let k = 0; k <= n; k++) times.push((seconds * k) / n), values.push(...f(k / n));
  return new THREE.VectorKeyframeTrack(`${name}.position`, times, values);
};
const TAU = Math.PI * 2, wave = (p, by = 0) => Math.sin((p + by) * TAU);
function gait(name, seconds, { swing, bend, bounce, lean, offsets }) {
  const tracks = [move('Body', seconds, 16, p => [0, HIP + bounce * Math.abs(wave(p)) - bounce / 2, 0]), turn('Body', seconds, 16, p => [lean + wave(p, 0.25) * bounce * 40, wave(p) * swing * 0.08, wave(p) * swing * 0.06]), turn('Head', seconds, 16, p => [-lean - wave(p, 0.1) * bounce * 60, 0, 0])];
  for (const [n, by] of Object.entries(offsets)) tracks.push(turn(`${n}_Leg`, seconds, 16, p => [-wave(p, by) * swing, 0, 0]), turn(`${n}_Knee`, seconds, 16, p => [Math.max(0, wave(p, by + 0.25)) * bend, 0, 0]));
  return new THREE.AnimationClip(name, seconds, tracks);
}
const clips = [
  new THREE.AnimationClip('Stand', 3, [move('Body', 3, 12, p => [0, HIP + wave(p) * 0.008, 0]), turn('Head', 3, 12, p => [wave(p, 0.2) * 3, wave(p) * 8, 0])]),
  gait('Walk', 1.1, { swing: 26, bend: 42, bounce: 0.03, lean: 0, offsets: { Front_L: 0, Back_R: 0.05, Front_R: 0.5, Back_L: 0.55 } }),
  gait('Run', 0.55, { swing: 48, bend: 88, bounce: 0.13, lean: 7, offsets: { Front_L: 0, Front_R: 0.12, Back_L: 0.5, Back_R: 0.62 } }),
  new THREE.AnimationClip('Hop', 1, [
    move('Body', 1, 20, p => [0, HIP - 0.14 * Math.max(0, wave(p * 2)) * (p < 0.5 ? 1 : 0) + (p > 0.3 && p < 0.8 ? 0.55 * Math.sin(((p - 0.3) / 0.5) * Math.PI) : 0), 0]),
    ...Object.keys(legs).flatMap(n => [turn(`${n}_Leg`, 1, 20, p => [-32 * Math.max(0, wave(p * 2)) * (p < 0.5 ? 1 : 0), 0, 0]), turn(`${n}_Knee`, 1, 20, p => [64 * Math.max(0, wave(p * 2)) * (p < 0.5 ? 1 : 0) + (p > 0.4 && p < 0.75 ? 50 * Math.sin(((p - 0.4) / 0.35) * Math.PI) : 0), 0, 0])]),
  ]),
];

const glb = Buffer.from(await new GLTFExporter().parseAsync(root, { binary: true, animations: clips }));
const project = new URL('../project/', import.meta.url), files = new URL('files/', project);
// As the app names a file it keeps: its name, and twelve letters that go with what is in it.
const name = `Strider-${createHash('sha256').update(glb).digest('hex').slice(0, 12)}.glb`;
for (const f of readdirSync(files)) if (f.startsWith('Strider-')) rmSync(new URL(f, files));
writeFileSync(new URL(name, files), glb);
console.log(name, glb.length, 'bytes');

// ---- The scene ----
const file = `attachment:files/${name}`, still = { x: 0, y: 0, z: 0 }, whole = { x: 1, y: 1, z: 1 };
const layer = (id, name, more) => ({ id, name, on: true, weight: 1, speed: 1, start: 0, ...more });
const clip = (id, name, more = {}) => layer(id, name, { type: 'clip', mix: 'over', clip: name, repeat: 'loop', ...more });
const motion = (id, name, more) => layer(id, name, { type: 'motion', mix: 'add', part: '', x: '', y: '', z: '', ...more });
const data = {
  background: '#2a2d33', light: 100, length: null,
  objects: [
    {
      id: 'strider', name: 'Strider', visible: true, model: describe(await load(new Blob([glb]), name), file), color: '#8fa3bf', position: still, rotation: still, scale: whole, keys: {},
      properties: [{ name: 'Speed', type: 'factor', value: 0.35 }],
      layers: [
        clip('walk', 'Walk'),
        clip('run', 'Run', { follow: true, weightBy: 'Speed' }),
        motion('wag', 'Wag', { moves: 'rotation', part: 'Tail_1', chain: true, x: 'sin(t * 3 - i * 0.5) * 3 + 4', y: 'sin(t * 7 - i * 0.7) * (8 + Speed * 10)' }),
        motion('look', 'Look around', { moves: 'rotation', part: 'Head', x: 'noise(t * 0.7, 1) * 12', y: 'noise(t * 0.7, 2) * 40' }),
        motion('blink', 'Blink', { moves: 'key', mix: 'over', key: 'Blink', x: 'ease(1 - abs(mod(t, 2.7) - 1.3) * 12)' }),
        motion('ears', 'Ears', { moves: 'key', mix: 'over', key: 'Ears', x: '0.35 + 0.3 * noise(t * 1.5, 4) + 0.3 * Speed' }),
      ],
    },
    {
      id: 'ball', name: 'Ball', visible: true, shape: 'sphere', color: '#4fb3c9', position: { x: 0, y: 0.3, z: 0 }, rotation: still, scale: { x: 0.3, y: 0.3, z: 0.3 },
      layers: [motion('orbit', 'Orbit', { moves: 'position', x: 'cos(t) * 1.3', z: 'sin(t) * 1.3' }), motion('bounce', 'Bounce', { moves: 'position', y: 'abs(sin(t * 4)) * 0.6 - 0.15' })],
    },
  ],
};
writeFileSync(new URL('Strider.3d.json', project), `${JSON.stringify({ format: 'chimerikal.document', version: 1, kind: 'scene3d', data }, null, 2)}\n`);
