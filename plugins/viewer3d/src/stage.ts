/** What is drawn: the objects of a scene, the light, the grid and the camera. It draws when something changed, not all the time. */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { differs, dragged, type Place, type Tool } from './drag';
import { boxOf, load, type Loaded } from './files';
import { Rig } from './rig';
import { variables, type Scene, type SceneObject, type ShapeName, type Vec } from './scene';

export interface Camera { at: [number, number, number]; to: [number, number, number] }
export type Shown = { grid: boolean; skeleton: boolean; wire: boolean };
export type Side = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';
/** The handles: what they do, on which objects (the active one last), and whether along the object's own directions. */
export interface Handles { tool: Tool; items: readonly string[]; own: boolean }
export interface StageHost {
  file(ref: string): Promise<Blob | undefined>;
  /** Draw again soon. */
  need(): void;
  accent(): string;
  /** The handles are being dragged: show the objects there. */
  placing(now: Place[]): void;
  /** They were let go. Without `now` nothing is to change. */
  placed(now?: Place[]): void;
}

const GEOMETRY: Record<ShapeName, () => THREE.BufferGeometry> = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  sphere: () => new THREE.SphereGeometry(0.5, 48, 24),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 48),
  cone: () => new THREE.ConeGeometry(0.5, 1, 48),
  torus: () => new THREE.TorusGeometry(0.4, 0.14, 24, 64),
  plane: () => new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2),
};
const each = (o: THREE.Object3D, f: (m: THREE.Mesh) => void) => o.traverse(x => (x as THREE.Mesh).geometry && f(x as THREE.Mesh));
const materials = (m: THREE.Mesh) => (Array.isArray(m.material) ? m.material : [m.material]) as THREE.Material[];

/** A model file is read once for every object and viewer that shows it, and let go with the last. */
const models = new Map<string, { loaded: Promise<Loaded>; users: number; later: Set<() => void> }>();
function borrow(ref: string, file: (ref: string) => Promise<Blob | undefined>, later: () => void): Promise<Loaded> {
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
function giveBack(ref: string, later: () => void) {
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

/** One object of the scene as it is drawn. */
class Actor {
  readonly holder = new THREE.Group();
  rig?: Rig;
  /** Its size at rest, in its own space. */
  box = new THREE.Box3();
  problem?: string;
  loading = false;
  weights: number[] = [];
  skeleton?: THREE.SkeletonHelper;
  readonly frame = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ depthTest: false, transparent: true }));
  private readonly own: THREE.MeshStandardMaterial[] = [];
  private gone = false;
  private readonly later = () => this.host.need();

  constructor(readonly what: string, public data: SceneObject, private readonly host: StageHost) {
    this.holder.userData.item = data.id;
    this.frame.matrixAutoUpdate = false;
    this.frame.renderOrder = 2;
    if (data.shape) this.show(new THREE.Mesh(GEOMETRY[data.shape](), this.material()), []);
    else this.fetch();
  }
  private material(from?: THREE.MeshStandardMaterial) {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, side: this.data.shape === 'plane' ? THREE.DoubleSide : (from?.side ?? THREE.FrontSide) });
    this.own.push(m);
    return m;
  }
  private fetch() {
    this.loading = true;
    const ref = this.data.model!.file;
    borrow(ref, this.host.file, this.later).then(
      l => {
        if (this.gone) return;
        const root = clone(l.root);
        if (l.plain) each(root, m => m instanceof THREE.Mesh && (m.material = this.material(materials(m)[0] as THREE.MeshStandardMaterial)));
        this.show(root, l.clips);
      },
      (e: unknown) => {
        this.loading = false;
        this.problem = e instanceof Error ? e.message : String(e);
        if (!this.gone) this.host.need();
      },
    );
  }
  private show(body: THREE.Object3D, clips: readonly THREE.AnimationClip[]) {
    this.loading = false;
    this.box.copy(boxOf(body));
    if (this.box.isEmpty()) this.box.set(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
    let bones = false;
    each(body, m => {
      m.castShadow = m.receiveShadow = true;
      // A moving part leaves the box it had at rest, and would vanish when that is off screen.
      if ((m as THREE.SkinnedMesh).isSkinnedMesh || m.morphTargetInfluences) m.frustumCulled = false;
      bones ||= !!(m as THREE.SkinnedMesh).isSkinnedMesh;
    });
    this.holder.add(body);
    this.rig = new Rig(this.holder, body, clips);
    if (bones) this.skeleton = new THREE.SkeletonHelper(body);
    this.frame.geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners(this.box), 3));
    this.host.need();
  }
  pose(t: number, vars: Record<string, number>) {
    const { data, holder } = this;
    holder.visible = data.visible;
    for (const m of this.own) m.color.set(data.color);
    this.weights = this.rig?.pose(data, t, vars) ?? [];
    holder.updateMatrixWorld(true);
    this.frame.matrix.copy(holder.matrixWorld);
    this.skeleton?.updateMatrixWorld(true);
  }
  /** Where it is at rest. */
  bounds(): THREE.Box3 {
    const { position: p, rotation: r, scale: s } = this.data, d = Math.PI / 180;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r.x * d, r.y * d, r.z * d)), new THREE.Vector3(s.x, s.y, s.z));
    return this.box.clone().applyMatrix4(m);
  }
  dispose() {
    this.gone = true;
    this.holder.removeFromParent();
    this.frame.removeFromParent();
    this.skeleton?.removeFromParent();
    this.skeleton?.dispose();
    this.frame.geometry.dispose();
    this.frame.material.dispose();
    this.own.forEach(m => m.dispose());
    if (this.data.shape) each(this.holder, m => m.geometry.dispose());
    else giveBack(this.what, this.later);
  }
}

/** The corners of a box, as lines. */
function corners(b: THREE.Box3): number[] {
  const out: number[] = [], size = b.getSize(new THREE.Vector3()), more = Math.max(size.x, size.y, size.z) * 0.03;
  const lo = b.min.clone().subScalar(more), hi = b.max.clone().addScalar(more), len = Math.max(size.x, size.y, size.z) * 0.18;
  for (const x of [lo.x, hi.x])
    for (const y of [lo.y, hi.y])
      for (const z of [lo.z, hi.z]) {
        const go = (v: number, from: number, to: number) => v + (v === from ? 1 : -1) * Math.min(len, (to - from) / 2);
        out.push(x, y, z, go(x, lo.x, hi.x), y, z, x, y, z, x, go(y, lo.y, hi.y), z, x, y, z, x, y, go(z, lo.z, hi.z));
      }
  return out;
}

export class Stage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  /** Drawn over it, never as wireframe: the grid, bones and what marks the Selection. */
  private readonly marks = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
  private readonly controls: OrbitControls;
  private readonly grip: TransformControls;
  /** What the handles hold: it is where the active object is in this moment, and the objects follow what is done to it. */
  private readonly held = new THREE.Object3D();
  private drag?: { was: SceneObject[]; at: THREE.Vector3; facing: THREE.Quaternion; step: number; now?: Place[]; near: Map<string, Vec> };
  private handles: Handles = { tool: 'select', items: [], own: false };
  private even = false;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  private readonly ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.28 }));
  private readonly wire = new THREE.MeshBasicMaterial({ wireframe: true, color: 0x9fb4d0 });
  private grid?: THREE.GridHelper;
  private step = 0;
  private readonly actors = new Map<string, Actor>();
  private data?: Scene;
  /** The view is still where the app put it, so it follows what is there. */
  private follows: boolean;
  /** Objects that were just added, until they are there to be looked at. */
  private fresh: readonly string[] = [];

  /** Throws if this computer cannot show 3D. */
  constructor(readonly canvas: HTMLCanvasElement, private readonly host: StageHost, camera?: Camera) {
    // The drawing is kept after it is shown, for the pictures in the Undo History.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    const pmrem = new THREE.PMREMGenerator(this.renderer), room = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.02;
    this.ground.receiveShadow = true;
    this.scene.add(this.sun, this.sun.target, this.ground);

    this.follows = !camera;
    this.camera.position.set(...(camera?.at ?? [3, 2.2, 4.2]));
    // Before the controls that turn the view, so that a drag on a handle does not turn it too.
    const grip = (this.grip = new TransformControls(this.camera, canvas));
    grip.setColors(0xf0465a, 0x7fc62e, 0x3b8eff, 0xffd34d);
    this.marks.add(this.held, grip.getHelper());
    for (const e of ['pointerdown', 'pointermove'] as const) canvas.addEventListener(e, ev => ((this.even = ev.ctrlKey || ev.metaKey), (grip.rotationSnap = this.even ? Math.PI / 12 : null)), true);
    grip.addEventListener('change', () => this.host.need());
    grip.addEventListener('axis-changed', () => (canvas.style.cursor = grip.axis ? 'grab' : ''));
    grip.addEventListener('dragging-changed', () => ((this.controls.enabled = !grip.dragging), (canvas.style.cursor = grip.dragging ? 'grabbing' : '')));
    grip.addEventListener('mouseDown', () => this.grab());
    grip.addEventListener('objectChange', () => this.pull());
    grip.addEventListener('mouseUp', () => this.letGo(true));

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(...(camera?.to ?? [0, 0.5, 0]));
    this.controls.enableDamping = false;
    this.controls.zoomToCursor = true;
    // The middle button turns the view too, as in Blender.
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
    // A click is the start of a turn too, but only a turn moves the view.
    let held = false;
    this.controls.addEventListener('start', () => (held = true));
    this.controls.addEventListener('end', () => (held = false));
    this.controls.addEventListener('change', () => {
      if (held) this.follows = false;
      this.host.need();
    });
    this.controls.update();
    canvas.addEventListener('webglcontextrestored', () => this.host.need());
  }

  /** Show this scene. Only what differs is made again. */
  sync(data: Scene | undefined) {
    this.data = data;
    const left = new Set(this.actors.keys());
    for (const o of data?.objects ?? []) {
      left.delete(o.id);
      const what = o.model?.file ?? `shape:${o.shape}`;
      let a = this.actors.get(o.id);
      if (a && a.what !== what) this.drop(o.id), (a = undefined);
      if (a) a.data = o;
      else {
        this.actors.set(o.id, (a = new Actor(what, o, this.host)));
        this.scene.add(a.holder);
        this.marks.add(a.frame);
      }
    }
    for (const id of left) this.drop(id);
    this.host.need();
  }
  private drop(id: string) {
    this.actors.get(id)?.dispose();
    this.actors.delete(id);
  }
  /** Read again what could not be found. */
  retry() {
    for (const [id, a] of this.actors) if (a.problem) this.drop(id);
    this.sync(this.data);
  }

  resize(w: number, h: number, ratio: number) {
    this.renderer.setPixelRatio(Math.min(ratio, 2));
    this.renderer.setSize(Math.max(1, w), Math.max(1, h));
    this.camera.aspect = Math.max(1, w) / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    if (this.follows) this.frame();
    this.host.need();
  }

  /** Draw the scene as it is at `t` seconds. `marked`: the ids of the selected objects, the active one last. */
  draw(t: number, marked: readonly string[], shown: Shown, handles: Handles) {
    const { data, renderer, camera } = this;
    renderer.setClearColor(data?.background ?? '#2a2d33');
    renderer.clear();
    if (!data) return;
    const vars = new Map(data.objects.map(o => [o.id, variables(data, o)]));
    for (const [id, a] of this.actors) {
      a.pose(t, vars.get(id) ?? {});
      a.frame.visible = marked.includes(id) && a.data.visible && !!a.rig;
      a.frame.material.color.set(this.host.accent());
      a.frame.material.opacity = marked.at(-1) === id ? 1 : 0.5;
      if (a.skeleton) {
        if (!a.skeleton.parent) this.marks.add(a.skeleton);
        a.skeleton.visible = shown.skeleton && a.data.visible;
        const m = a.skeleton.material as THREE.LineBasicMaterial;
        m.depthTest = false;
      }
    }
    if (this.follows && ![...this.actors.values()].some(a => a.loading)) this.frame();
    if (this.fresh.length && !this.fresh.some(id => this.actors.get(id)?.loading)) {
      if (!this.sees(this.fresh)) this.frame();
      this.fresh = [];
    }
    const all = this.bounds(), ball = all.getBoundingSphere(new THREE.Sphere()), r = Math.max(ball.radius, 1e-4);
    this.lay(r, data.background, shown.grid);
    // Light from over the left shoulder of whoever looks from the front, and shadows as sharp as the scene allows.
    this.sun.target.position.copy(ball.center);
    this.sun.position.copy(ball.center).add(new THREE.Vector3(-0.5, 1.1, 0.75).normalize().multiplyScalar(r * 4));
    const s = this.sun.shadow.camera;
    [s.left, s.right, s.top, s.bottom, s.near, s.far] = [-r * 2, r * 2, r * 2, -r * 2, r * 0.5, r * 9];
    s.updateProjectionMatrix();
    this.sun.shadow.normalBias = r * 0.012;
    this.sun.intensity = (2.2 * data.light) / 100;
    this.scene.environmentIntensity = (0.55 * data.light) / 100;

    const far = camera.position.distanceTo(this.controls.target);
    camera.near = Math.max(far * 0.005, r * 1e-4);
    camera.far = far * 60 + r * 60;
    camera.updateProjectionMatrix();
    this.hold(handles);
    this.scene.overrideMaterial = shown.wire ? this.wire : null;
    this.ground.visible = !shown.wire;
    renderer.render(this.scene, camera);
    renderer.render(this.marks, camera);
  }

  // ---- The handles ----
  private hold(h: Handles) {
    const { grip, held } = this, on = h.items.at(-1), a = on === undefined ? undefined : this.actors.get(on);
    this.handles = h;
    if (!a?.rig || !a.data.visible || h.tool === 'select') return void (grip.object && (this.cancel(), grip.detach()));
    if (grip.dragging) return;
    held.position.copy(a.holder.position);
    held.quaternion.copy(a.holder.quaternion);
    held.scale.set(1, 1, 1);
    grip.setMode(h.tool === 'move' ? 'translate' : h.tool);
    grip.setSpace(h.own ? 'local' : 'world');
    if (!grip.object) grip.attach(held);
  }
  private grab() {
    const was = this.handles.items.flatMap(id => this.data?.objects.find(o => o.id === id) ?? []);
    this.drag = { was, at: this.held.position.clone(), facing: this.held.quaternion.clone(), step: (this.step || 1) / 10, near: new Map() };
    // Whoever drags something wants the view to stay.
    this.follows = false;
  }
  private pull() {
    const { drag: d, held, handles: h } = this;
    if (!d) return;
    const pull = h.tool === 'move' ? { move: held.position.clone().sub(d.at), ...(h.own ? { facing: d.facing } : {}) } : h.tool === 'rotate' ? { turn: held.quaternion.clone().multiply(d.facing.clone().invert()) } : { grow: held.scale, facing: d.facing };
    d.now = dragged(d.was, pull, d.step, this.even, d.near);
    for (const p of d.now) d.near.set(p.id, p.rotation);
    this.host.placing(d.now);
  }
  private letGo(keep: boolean) {
    const d = this.drag;
    if (!d) return;
    this.drag = undefined;
    this.host.placed(keep && d.now && differs(d.was, d.now) ? d.now : undefined);
    this.host.need();
  }
  /** Stop a drag of the handles, with everything back where it was. False if there is none. */
  cancel(): boolean {
    if (!this.drag) return false;
    this.grip.dragging = false;
    this.letGo(false);
    return true;
  }
  dragging = () => !!this.drag;
  /** The pointer is on a handle. */
  gripped = () => !!this.grip.object && !!this.grip.axis;

  /** The grid, with lines as far apart as suits the size of what is there. */
  private lay(r: number, background: string, on: boolean) {
    const step = 10 ** Math.round(Math.log10(r) - 0.3), dark = new THREE.Color(background).getHSL({ h: 0, s: 0, l: 0 }).l < 0.4;
    const line = dark ? 0xffffff : 0x000000;
    if (step !== this.step) {
      this.step = step;
      this.grid?.removeFromParent();
      this.grid?.dispose();
      this.grid = new THREE.GridHelper(40 * step, 40, line, line);
      this.ground.scale.setScalar(40 * step);
      const m = this.grid.material as THREE.LineBasicMaterial;
      m.vertexColors = false;
      m.transparent = true;
      m.depthWrite = false;
      this.marks.add(this.grid);
    }
    const m = this.grid!.material as THREE.LineBasicMaterial;
    m.color.set(line);
    m.opacity = dark ? 0.1 : 0.16;
    this.grid!.visible = on;
  }

  private bounds(only?: readonly string[]): THREE.Box3 {
    const box = new THREE.Box3();
    for (const [id, a] of this.actors) if (a.rig && (only ? only.includes(id) : a.data.visible)) box.union(a.bounds());
    return box.isEmpty() ? new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 1, 1)) : box;
  }
  /** Move the camera so that all of it can be seen, or only these objects; `from` a side, or as it looks now. */
  frame(only?: readonly string[], from?: Side) {
    const ball = this.bounds(only).getBoundingSphere(new THREE.Sphere()), { camera, controls } = this;
    const way: Record<Side, [number, number, number]> = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 1e-4], bottom: [0, -1, 1e-4] };
    const dir = from ? new THREE.Vector3(...way[from]) : camera.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-12) dir.set(0.6, 0.4, 0.8);
    const half = (camera.fov / 2) * (Math.PI / 180), narrow = Math.atan(Math.tan(half) * Math.min(1, camera.aspect));
    controls.target.copy(ball.center);
    camera.position.copy(ball.center).add(dir.normalize().multiplyScalar((ball.radius / Math.sin(narrow)) * 1.08));
    const was = this.follows;
    controls.update();
    this.follows = was;
  }
  /** Make sure these can be seen once they are there: if one is outside the picture, all of the scene is shown. */
  reveal(ids: readonly string[]) {
    this.fresh = ids;
    this.host.need();
  }
  private sees(ids: readonly string[]): boolean {
    this.camera.updateMatrixWorld();
    const { min, max } = this.bounds(ids);
    const inside = [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z => new THREE.Vector3(x, y, z).project(this.camera))));
    return inside.every(v => Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1) && this.bounds(ids).getSize(new THREE.Vector3()).length() > this.camera.position.distanceTo(this.controls.target) * 0.01;
  }
  /** Look for good at what the user asked for. */
  look(only?: readonly string[], from?: Side) {
    this.frame(only, from);
    this.follows = !only && !from;
    this.host.need();
  }
  /** Undefined while the view follows what is there. */
  view(): Camera | undefined {
    const v = (x: THREE.Vector3): [number, number, number] => [x.x, x.y, x.z].map(n => Number(n.toPrecision(6))) as [number, number, number];
    return this.follows ? undefined : { at: v(this.camera.position), to: v(this.controls.target) };
  }

  /** The object at a place in the canvas, from -1 to 1 both ways. */
  pick(x: number, y: number): string | undefined {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
    ray.params.Points.threshold = this.camera.position.distanceTo(this.controls.target) * 0.01;
    const there = [...this.actors.values()].filter(a => a.data.visible);
    // Where the bones have it now, not where it was when somebody last asked.
    for (const a of there) a.holder.traverse(o => (o as THREE.SkinnedMesh).isSkinnedMesh && (((o as THREE.SkinnedMesh).boundingSphere as unknown) = (o as THREE.SkinnedMesh).boundingBox = null as never));
    let o: THREE.Object3D | null | undefined = ray.intersectObjects(there.map(a => a.holder), true)[0]?.object;
    while (o && !o.userData.item) o = o.parent;
    return o?.userData.item as string | undefined;
  }
  weights = (id: string) => this.actors.get(id)?.weights ?? [];
  problems = () => [...this.actors.values()].flatMap(a => (a.problem ? [{ id: a.data.id, name: a.data.name, text: a.problem }] : []));
  loading = () => [...this.actors.values()].filter(a => a.loading).map(a => a.data.name);

  dispose() {
    for (const id of [...this.actors.keys()]) this.drop(id);
    this.controls.dispose();
    this.grip.detach();
    this.grip.dispose();
    this.grid?.dispose();
    this.scene.environment?.dispose();
    this.sun.dispose();
    this.ground.geometry.dispose();
    this.ground.material.dispose();
    this.wire.dispose();
    this.renderer.dispose();
    // A browser allows only a few of these at once, and is slow to let go of one by itself.
    this.renderer.forceContextLoss();
  }
}
