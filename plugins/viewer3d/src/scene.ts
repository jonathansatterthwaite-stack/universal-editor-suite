/**
 * A 3D Scene, as its Document holds it: objects, each a shape or a model file, and on each a stack of animation Layers.
 * A Layer is a Clip (an animation in the model's file) or a Motion (procedural: formulas of the time), and all blend the
 * same way, in the order of their list: each has a weight, and goes over the ones before it or is added to them.
 */
import type { CustomProperty, DocumentKind, Field, Json, OutlineItem, PropertyList, PropertyPanel } from '@chimerikal/plugin-api';
import { formula, FUNCTION_NAMES, nameInFormula } from './formula';

export interface Vec { x: number; y: number; z: number }
export const SHAPES = { box: 'Box', sphere: 'Sphere', cylinder: 'Cylinder', cone: 'Cone', torus: 'Ring', plane: 'Plane' };
export type ShapeName = keyof typeof SHAPES;

/** What a model file has in it, read once when it is chosen: the Document says what there is without opening the file. */
export interface Model {
  /** `attachment:files/…` */
  file: string;
  clips: { name: string; seconds: number }[];
  /** Its bones and other parts, by name. */
  parts: string[];
  /** Its shape keys (morph targets), by name. */
  keys: string[];
  /** Its longest side. */
  size: number;
  /** It has no colours of its own, so it takes the object's. */
  plain?: boolean;
}

interface LayerBase {
  id: string;
  name: string;
  on: boolean;
  /** From 0 to 1. */
  weight: number;
  /** A formula the weight is multiplied by. */
  weightBy?: string;
  /** `over`: takes the place of the layers before it, as far as its weight goes. `add`: is added to them. */
  mix: 'over' | 'add';
  speed: number;
  /** How far into it the scene starts, in seconds. */
  start: number;
}
export interface ClipLayer extends LayerBase {
  type: 'clip';
  clip: string;
  repeat: 'loop' | 'bounce' | 'once';
  /** Is as far along as the clip before it, so that the feet of a walk and a run move together. */
  follow?: boolean;
}
export interface MotionLayer extends LayerBase {
  type: 'motion';
  moves: 'position' | 'rotation' | 'scale' | 'key';
  /** The name of a part of the model; '' is the whole object. */
  part: string;
  /** Also every part under it, each with its own `i`. */
  chain?: boolean;
  key?: string;
  x: string;
  y: string;
  z: string;
}
export type Layer = ClipLayer | MotionLayer;

export interface SceneObject {
  id: string;
  name: string;
  visible: boolean;
  shape?: ShapeName;
  model?: Model;
  color: string;
  position: Vec;
  rotation: Vec;
  scale: Vec;
  /** Shape keys that are not 0. */
  keys?: Record<string, number>;
  /** In the order they are put on. */
  layers: Layer[];
  properties?: Json;
}
export interface Scene {
  background: string;
  /** In percent. */
  light: number;
  /** The scene starts again after this many seconds. `null`: it goes on, and each Clip loops by itself. */
  length: number | null;
  objects: SceneObject[];
  properties?: Json;
}

export const sceneOf = (data: Json | undefined) => data as unknown as Scene;

// ---- Reading what may be written by hand ----

const COLOR = /^#[0-9a-f]{6}$/i;
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, or: number, min = -1e6, max = 1e6) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or);
const str = (v: unknown, or = '') => (typeof v === 'string' ? v : or);
const one = <T extends string>(v: unknown, of: readonly T[]): T => (of.includes(v as T) ? (v as T) : of[0]!);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const vec = (v: unknown, or: number): Vec => ({ x: num(rec(v).x, or), y: num(rec(v).y, or), z: num(rec(v).z, or) });

function modelFrom(v: unknown): Model | undefined {
  const m = rec(v);
  if (typeof m.file !== 'string') return undefined;
  return {
    ...m,
    file: m.file,
    clips: (Array.isArray(m.clips) ? m.clips : []).map(rec).filter(c => typeof c.name === 'string').map(c => ({ name: c.name as string, seconds: num(c.seconds, 0, 0) })),
    parts: strings(m.parts),
    keys: strings(m.keys),
    size: num(m.size, 1, 0),
  };
}
function layerFrom(v: unknown, id: string): Layer {
  const l = rec(v);
  const base = { ...l, id, name: str(l.name) || (l.type === 'clip' ? str(l.clip, 'Clip') : 'Motion'), on: l.on !== false, weight: num(l.weight, 1, 0, 1), mix: one(l.mix, ['over', 'add']), speed: num(l.speed, 1, -100, 100), start: num(l.start, 0) };
  if (l.type === 'clip') return { ...base, type: 'clip', mix: base.mix as 'over' | 'add', clip: str(l.clip), repeat: one(l.repeat, ['loop', 'bounce', 'once']) } as ClipLayer;
  return { ...base, type: 'motion', mix: one(l.mix, ['add', 'over']), moves: one(l.moves, ['rotation', 'position', 'scale', 'key']), part: str(l.part), x: str(l.x), y: str(l.y), z: str(l.z) } as MotionLayer;
}
function objectFrom(v: unknown, id: string, layerId: (want: unknown) => string): SceneObject {
  const o = rec(v), model = modelFrom(o.model);
  const out = {
    ...o,
    id, name: str(o.name) || (model ? 'Model' : SHAPES[one(o.shape, Object.keys(SHAPES) as ShapeName[])]), visible: o.visible !== false,
    ...(model ? { model } : { shape: one(o.shape, Object.keys(SHAPES) as ShapeName[]) }),
    color: COLOR.test(str(o.color)) ? str(o.color) : '#8fa3bf', position: vec(o.position, 0), rotation: vec(o.rotation, 0), scale: vec(o.scale, 1),
    layers: (Array.isArray(o.layers) ? o.layers : []).map(l => layerFrom(l, layerId(rec(l).id))),
  } as unknown as SceneObject;
  // One or the other. What stays keeps its place, or a file would look changed.
  if (model) delete out.shape;
  else delete out.model;
  return out;
}
/** Gives each its own id: the one it has, if nothing else has that. */
const ids = (taken = new Set<string>()) => (letter: string) => (want: unknown) => {
  let id = typeof want === 'string' && want && !taken.has(want) ? want : '';
  for (let n = 1; !id; n++) if (!taken.has(`${letter}${n}`)) id = `${letter}${n}`;
  taken.add(id);
  return id;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Any JSON as a Scene: what is missing or cannot be is filled in, and what is not known is kept. */
export function normal(data: Json): Scene {
  const d = rec(data), own = ids(), o = own('o'), l = own('l');
  const out = {
    ...d,
    background: COLOR.test(str(d.background)) ? str(d.background) : '#2a2d33', light: num(d.light, 100, 0, 1000), length: typeof d.length === 'number' && d.length > 0 ? num(d.length, 1, 0.01) : null,
    objects: (Array.isArray(d.objects) ? d.objects : []).map(x => objectFrom(x, o(rec(x).id), l)),
  } as unknown as Scene;
  return same(out, data) ? sceneOf(data) : out;
}
export const emptyScene = (): Scene => normal({});

// ---- Finding things ----

export type Found = { object: SceneObject; at: number; layer?: Layer; layerAt?: number };
export function find(s: Scene, item: string | undefined): Found | undefined {
  if (item === undefined) return undefined;
  for (const [at, object] of s.objects.entries()) {
    if (object.id === item) return { object, at };
    const layerAt = object.layers.findIndex(l => l.id === item);
    if (layerAt >= 0) return { object, at, layer: object.layers[layerAt]!, layerAt };
  }
  return undefined;
}
const freeName = (name: string, taken: readonly string[]) => {
  const base = name.replace(/ \d+$/, '');
  for (let n = 2; taken.includes(name); n++) name = `${base} ${n}`;
  return name;
};

// ---- New things ----

/** Everything a new object needs but its name and id, which `put` gives. */
export const newShape = (shape: ShapeName, y = 0.5): Json =>
  ({ name: SHAPES[shape], shape, position: { x: 0, y: shape === 'plane' ? 0 : y, z: 0 } }) as unknown as Json;

/** A model that has clips plays the first one at once. */
export const newModel = (name: string, model: Model, turn?: Vec): Json =>
  ({ name, model, ...(turn ? { rotation: turn } : {}), layers: model.clips.slice(0, 1).map(c => ({ type: 'clip', name: c.name, clip: c.name })) }) as unknown as Json;

/** From its middle to its edge, or a little more. */
const room = (o: SceneObject) => (o.model?.size ?? 1) * Math.max(...Object.values(o.scale).map(Math.abs)) * 0.55;
const inside = (a: SceneObject, b: SceneObject) => (['x', 'y', 'z'] as const).every(k => Math.abs(a.position[k] - b.position[k]) < (room(a) + room(b)) * 0.99);

/** Put new or copied objects in a scene, with names and ids of their own. Returns those ids. */
export function put(s: Scene, objects: readonly Json[], after?: number): string[] {
  const taken = new Set(s.objects.flatMap(o => [o.id, ...o.layers.map(l => l.id)])), own = ids(taken), o = own('o'), l = own('l');
  const made = objects.map(x => {
    const n = objectFrom(x, o(undefined), () => l(undefined));
    n.name = freeName(n.name, s.objects.map(p => p.name));
    // Beside what is there already, not inside it. A plane is something to stand on.
    for (let k = 0, p; k < 500 && n.shape !== 'plane' && (p = s.objects.find(p => p.shape !== 'plane' && inside(p, n))); k++) n.position = { ...n.position, x: Number((p.position.x + room(p) + room(n)).toPrecision(4)) };
    s.objects.splice(after === undefined ? s.objects.length : ++after, 0, n);
    return n.id;
  });
  return made;
}
export function putLayers(s: Scene, o: SceneObject, layers: readonly Json[], after?: number): string[] {
  const taken = new Set(s.objects.flatMap(x => [x.id, ...x.layers.map(l => l.id)])), l = ids(taken)('l');
  return layers.map(x => {
    const n = layerFrom(x, l(undefined));
    n.name = freeName(n.name, o.layers.map(p => p.name));
    o.layers.splice(after === undefined ? o.layers.length : ++after, 0, n);
    return n.id;
  });
}

/** The Layers an object can get: the clips in its file, then motions, the plain one first. */
export function layersFor(o: SceneObject): { label: string; value: Json }[] {
  const far = Number(((o.model?.size ?? 1) * 0.1).toPrecision(2)), clips = o.model?.clips ?? [], keys = o.model?.keys ?? [];
  const taken = o.layers.map(l => l.name);
  const own = { on: true, weight: 1, speed: 1, start: 0 };
  // Whole, not only what differs: Properties puts it in as it is. The id is given when it is there.
  const motion = (label: string, moves: MotionLayer['moves'], x: string, y: string, z: string, more = {}) => ({ label, value: { type: 'motion', name: freeName(label, taken), ...own, mix: 'add', moves, part: '', x, y, z, ...more } as Json });
  return [
    ...clips.map(c => ({ label: `Clip: ${c.name}`, value: { type: 'clip', name: freeName(c.name, taken), ...own, mix: 'over', clip: c.name, repeat: 'loop' } as Json })),
    motion('Motion', 'rotation', '', '', ''),
    motion('Spin', 'rotation', '', 't * 90', ''),
    motion('Sway', 'rotation', '', '', 'sin(t * 2) * 10'),
    motion('Wobble', 'rotation', 'noise(t * 2, 1) * 12', 'noise(t * 2, 2) * 12', 'noise(t * 2, 3) * 12'),
    motion('Bob', 'position', '', `sin(t * 3) * ${far}`, ''),
    motion('Orbit', 'position', `cos(t) * ${far * 10}`, '', `sin(t) * ${far * 10}`),
    motion('Pulse', 'scale', ...(['sin(t * 4) * 0.1', 'sin(t * 4) * 0.1', 'sin(t * 4) * 0.1'] as const)),
    ...(keys.length ? [motion('Shape Key', 'key', 'ease(sin(t * 3))', '', '', { key: keys[0]! })] : []),
  ];
}

// ---- Formulas ----

const FORMULAS = ['weightBy', 'x', 'y', 'z'] as const;
/** The user's own properties of the scene and the object as numbers, by the names formulas have for them. The object's win. */
export function variables(s: Scene, o: SceneObject): Record<string, number> {
  const out: Record<string, number> = {};
  for (const list of [s.properties, o.properties])
    for (const p of (Array.isArray(list) ? list : []) as unknown as (CustomProperty | null)[])
      if (typeof p?.name === 'string' && (typeof p.value === 'number' || typeof p.value === 'boolean')) out[nameInFormula(p.name)] = Number(p.value);
  return out;
}
/** What is wrong with a Layer, for people. */
export function problem(s: Scene, o: SceneObject, l: Layer): string | undefined {
  if (l.type === 'clip' && !o.model?.clips.some(c => c.name === l.clip)) return `The file has no clip called “${l.clip}”.`;
  if (l.type === 'motion' && l.moves !== 'key' && l.part && !o.model?.parts.includes(l.part)) return `The object has no part called “${l.part}”.`;
  if (l.type === 'motion' && l.moves === 'key' && !o.model?.keys.includes(l.key ?? '')) return o.model?.keys.length ? 'Choose a shape key.' : 'The object has no shape keys.';
  const vars = variables(s, o), used = l.type === 'motion' ? (l.moves === 'key' ? (['weightBy', 'x'] as const) : FORMULAS) : (['weightBy'] as const);
  for (const k of used) {
    const f = formula((l as MotionLayer)[k] ?? '');
    if (f instanceof Error) return f.message;
    const not = f.names.find(n => n !== 't' && n !== 'i' && !Object.hasOwn(vars, n));
    if (not) return `“${not}” is not known. Give the object or the scene a property with that name.`;
  }
  return undefined;
}

// ---- Properties ----

const HELP = 'A formula of the time t, in seconds, such as sin(t * 2) * 15. The names of your own number properties work too. ';
const FUNCTIONS_ARE = `Functions: ${FUNCTION_NAMES.join(', ')}.`;
const EACH = { rotation: 'In degrees.', position: 'In the units of the scene.', scale: '0.1 is a tenth larger.', key: 'From 0 to 1.' };

function layerFields(s: Scene, o: SceneObject, at: number, l: Layer, j: number): Field[] {
  const p = (k: string) => `/objects/${at}/layers/${j}/${k}`;
  const wrong = problem(s, o, l);
  const words = (list: readonly string[]) => list.map(value => ({ value, label: value }));
  const f = (k: 'x' | 'y' | 'z', label: string, moves: MotionLayer['moves']): Field => ({ path: p(k), label, type: 'text', description: `${HELP}${EACH[moves]} ${FUNCTIONS_ARE}` });
  return [
    ...(wrong ? [{ label: 'Problem', value: wrong } as Field] : []),
    { path: p('on'), label: 'On', type: 'boolean' },
    { path: p('weight'), label: 'Weight', type: 'factor', description: 'How much of it there is, from nothing to all.' },
    ...(l.type === 'clip'
      ? ([
          { path: p('clip'), label: 'Clip', type: 'choice', options: words(o.model?.clips.map(c => c.name) ?? []) },
          { path: p('repeat'), label: 'Repeat', type: 'choice', options: [{ value: 'loop', label: 'Again and again' }, { value: 'bounce', label: 'Back and forth' }, { value: 'once', label: 'Once' }] },
          { path: p('follow'), value: !!l.follow, label: 'In step', type: 'boolean', description: 'Always as far along as the clip above it in the list, so that the feet of a walk and a run move together while they blend.' },
        ] as Field[])
      : ([
          { path: p('moves'), label: 'Changes', type: 'choice', options: [{ value: 'rotation', label: 'Rotation' }, { value: 'position', label: 'Position' }, { value: 'scale', label: 'Scale' }, ...(o.model?.keys.length || l.moves === 'key' ? [{ value: 'key', label: 'Shape key' }] : [])] },
          ...(l.moves === 'key'
            ? [{ path: p('key'), value: l.key ?? '', label: 'Shape key', type: 'choice', options: words(o.model?.keys ?? []) }, f('x', 'Value', 'key')]
            : [
                ...(o.model?.parts.length || l.part ? [{ path: p('part'), label: 'Part', type: 'choice', options: [{ value: '', label: 'Whole object' }, ...words(o.model?.parts ?? [])] }] : []),
                ...(l.part ? [{ path: p('chain'), value: !!l.chain, label: 'Parts under it', type: 'boolean', description: 'Also moves every part under this one, such as the rest of a tail. In a formula, i is 0 for the first, 1 for the next, and so on: sin(t * 4 - i) runs along it as a wave.' }] : []),
                f('x', 'X', l.moves), f('y', 'Y', l.moves), f('z', 'Z', l.moves),
              ]),
        ] as Field[])),
    { path: p('mix'), label: 'Blending', type: 'choice', options: [{ value: 'over', label: 'Over the layers above' }, { value: 'add', label: 'Added to the layers above' }], description: 'Over: at full weight only this layer is seen, at half weight it is halfway between. Added: the layers above it in the list stay as they are, and this comes on top.' },
    { path: p('weightBy'), value: l.weightBy ?? '', label: 'Weight formula', type: 'text', description: `The weight is multiplied by this, if there is anything here. ${HELP}ease(t - 2) fades in after two seconds. ${FUNCTIONS_ARE}` },
    { path: p('speed'), label: 'Speed', type: 'number', min: -100, max: 100, step: 0.05, unit: '×', description: 'Below 0 it goes backwards.' },
    { path: p('start'), label: 'Start at', type: 'number', step: 0.05, unit: 's', description: 'How far into it the scene starts.' },
  ];
}
function objectFields(o: SceneObject, at: number): Field[] {
  const p = (k: string) => `/objects/${at}/${k}`;
  return [
    { path: p('visible'), label: 'Visible', type: 'boolean' },
    o.model
      ? { value: o.model.file, label: 'File', type: 'file', accept: '', command: { id: 'scene3d.replace', arg: 'file' } }
      : { path: p('shape'), label: 'Shape', type: 'choice', options: Object.entries(SHAPES).map(([value, label]) => ({ value, label })) },
    ...(!o.model || o.model.plain ? [{ path: p('color'), label: 'Colour', type: 'color' } as Field] : []),
  ];
}
function transformFields(at: number): Field[] {
  return (['position', 'rotation', 'scale'] as const).flatMap(k => (['x', 'y', 'z'] as const).map((a): Field => ({ path: `/objects/${at}/${k}/${a}`, label: `${k[0]!.toUpperCase()}${k.slice(1)} ${a.toUpperCase()}`, type: 'number', step: k === 'rotation' ? 1 : 0.05, ...(k === 'rotation' ? { unit: '°' } : {}) })));
}
const layerList = (s: Scene, o: SceneObject, at: number): PropertyList => ({
  path: `/objects/${at}/layers`,
  noun: 'layer',
  rows: o.layers.map((l, j) => ({
    name: l.name, rename: `/objects/${at}/layers/${j}/name`, detail: !l.on ? 'off' : problem(s, o, l) ? 'problem' : l.type, item: l.id,
    field: { path: `/objects/${at}/layers/${j}/weight`, label: 'Weight', type: 'factor' }, fields: layerFields(s, o, at, l, j),
  })),
  add: layersFor(o),
  ...(o.layers.length ? {} : { note: 'Nothing moves yet. Add a clip from the file, or a motion.' }),
});

export const sceneKind: DocumentKind = {
  id: 'scene3d',
  create: () => emptyScene() as unknown as Json,
  settle(data, { was }) {
    const s = normal(data);
    // A formula that cannot be read is refused as it is typed. One that is there already is only said to be a problem.
    if (was)
      for (const o of s.objects)
        for (const l of o.layers) {
          const old = find(sceneOf(was), l.id)?.layer as MotionLayer | undefined;
          for (const k of FORMULAS) {
            const src = (l as MotionLayer)[k] ?? '', f = src === (old?.[k] ?? '') ? undefined : formula(src);
            if (f instanceof Error) throw f;
          }
        }
    return s as unknown as Json;
  },
  items: data => sceneOf(data).objects.map((o, i): OutlineItem => ({ id: o.id, name: o.name, rename: `/objects/${i}/name`, type: o.model ? 'model' : SHAPES[o.shape!].toLowerCase(), children: o.layers.map((l, j) => ({ id: l.id, name: l.name, rename: `/objects/${i}/layers/${j}/name`, type: l.type })) })),
  itemName: (data, item) => (f => f?.layer?.name ?? f?.object.name)(find(sceneOf(data), item)),
  describe(data, item): PropertyPanel[] {
    const s = sceneOf(data), f = find(s, item);
    if (item !== undefined && !f) return [];
    if (!f)
      return [
        {
          title: 'Scene',
          fields: [
            { path: '/background', label: 'Background', type: 'color' },
            { path: '/light', label: 'Light', type: 'percent', max: 300 },
            { path: '/length', label: 'Start again after', type: 'number', optional: true, min: 0.01, step: 0.1, unit: 's', description: 'Everything starts again after this long. Without it the scene goes on, and each clip repeats by itself.' },
          ],
        },
        {
          title: 'Objects',
          fields: [],
          list: {
            path: '/objects', noun: 'object',
            rows: s.objects.map((o, i) => ({ name: o.name, rename: `/objects/${i}/name`, detail: o.model ? 'model' : SHAPES[o.shape!].toLowerCase(), item: o.id, field: { path: `/objects/${i}/visible`, label: 'Visible', type: 'boolean' }, fields: [...objectFields(o, i).slice(1), ...transformFields(i)].filter(x => !x.command) })),
            add: (Object.keys(SHAPES) as ShapeName[]).map(k => {
              const copy = structuredClone(s);
              const [id] = put(copy, [newShape(k)]);
              return { label: SHAPES[k], value: copy.objects.find(o => o.id === id) as unknown as Json };
            }),
            ...(s.objects.length ? {} : { note: 'Add a shape here, or a model file in the 3D Viewer.' }),
          },
        },
      ];
    const { object: o, at } = f;
    if (f.layer) return [{ title: f.layer.type === 'clip' ? 'Clip' : 'Motion', fields: [{ path: `/objects/${at}/layers/${f.layerAt}/name`, label: 'Name', type: 'text', required: true }, ...layerFields(s, o, at, f.layer, f.layerAt!)] }];
    return [
      { title: 'Object', fields: [{ path: `/objects/${at}/name`, label: 'Name', type: 'text', required: true }, ...objectFields(o, at)] },
      { title: 'Animation', fields: [], list: layerList(s, o, at) },
      ...(o.model?.keys.length ? [{ title: 'Shape Keys', fields: o.model.keys.map((k): Field => ({ path: `/objects/${at}/keys/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`, value: o.keys?.[k] ?? 0, label: k, type: 'factor' })) }] : []),
      { title: 'Transform', fields: transformFields(at) },
    ];
  },
  custom(data, item) {
    const f = find(sceneOf(data), item);
    return item === undefined ? '/properties' : f && !f.layer ? `/objects/${f.at}/properties` : undefined;
  },
  clipboard: {
    many: true,
    copy(data, items) {
      const s = sceneOf(data), objects = s.objects.filter(o => items.includes(o.id));
      const layers = s.objects.filter(o => !objects.includes(o)).flatMap(o => o.layers.filter(l => items.includes(l.id)));
      const got = { ...(objects.length ? { objects } : {}), ...(layers.length ? { layers } : {}) } as unknown as Json;
      return objects.length || layers.length ? { data: got, text: JSON.stringify(got, null, 2) } : undefined;
    },
    paste(data, from, at) {
      const s = sceneOf(data);
      let got: Record<string, unknown> = {};
      try {
        got = rec('data' in from ? from.data : JSON.parse(from.text));
      } catch {
        // Some other text.
      }
      const objects = (Array.isArray(got.objects) ? got.objects : []) as Json[], layers = (Array.isArray(got.layers) ? got.layers : []) as Json[];
      if (!objects.length && !layers.length) throw new Error('only objects and layers of a 3D scene can be pasted into one');
      const f = find(s, at);
      if (layers.length && !f) throw new Error('select the object that should get the layers first');
      return { data, items: [...(layers.length ? putLayers(s, f!.object, layers, f!.layerAt) : []), ...put(s, objects, f?.at)] };
    },
    remove(data, items) {
      const s = sceneOf(data);
      s.objects = s.objects.filter(o => !items.includes(o.id));
      for (const o of s.objects) if (o.layers.some(l => items.includes(l.id))) o.layers = o.layers.filter(l => !items.includes(l.id));
      return data;
    },
  },
};
