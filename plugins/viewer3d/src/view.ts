/**
 * 3D pictures for the editors of other Plugins (`ctx.view3d`): crowds and lines with the light and the camera of the 3D
 * Viewer. It is a file of its own, loaded when a Plugin first asks for a picture.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Box3D, Camera3D, Crowd, CrowdLook, Lines3D, View3D, View3DLook, View3DOptions, View3DService } from '@chimerikal/plugin-api';
import { CrowdOf } from './crowd';
import { roomLight } from './models';

/** How long poses may take in one picture, in ms: the rest of its time is for drawing. */
const POSING = 6;
type Triple = [number, number, number];
const triple = (v: THREE.Vector3): Triple => [v.x, v.y, v.z].map(n => Number(n.toPrecision(6))) as Triple;

class View implements View3D {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly eye = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
  private readonly controls: OrbitControls;
  private readonly sun = new THREE.DirectionalLight(0xffffff, 2);
  private readonly shown: Required<View3DLook> = { background: '#2a2d33', light: 100, grid: true, shadows: true };
  private readonly crowds = new Set<CrowdOf>();
  private grid?: THREE.GridHelper;
  private step = 0;
  private gone = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly o: View3DOptions) {
    // The drawing is kept after it is shown, for the pictures in the Undo History.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.scene.environment = roomLight(this.renderer, new RoomEnvironment());
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.scene.add(this.sun, this.sun.target);
    this.eye.position.set(...(o.camera?.at ?? [0, 20, 20]));
    this.controls = new OrbitControls(this.eye, canvas);
    this.controls.target.set(...(o.camera?.to ?? [0, 0, 0]));
    this.controls.enableDamping = false;
    this.controls.zoomToCursor = true;
    // Over the ground, as over a map, however steep the view is.
    this.controls.screenSpacePanning = false;
    this.controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
    this.controls.update();
    this.controls.addEventListener('change', this.need);
    canvas.addEventListener('webglcontextrestored', this.need);
    this.look(o);
  }
  private readonly need = () => {
    if (!this.gone) this.o.need();
  };

  look(l: View3DLook) {
    for (const k of ['background', 'light', 'grid', 'shadows'] as const) if (l[k] !== undefined) (this.shown[k] as unknown) = l[k];
  }
  crowd(look: CrowdLook): Crowd {
    const c = new CrowdOf(look, { scene: this.scene, need: this.need, ...(this.o.file ? { file: this.o.file } : {}) });
    this.crowds.add(c);
    const { remove } = c;
    c.remove = () => (this.crowds.delete(c), remove.call(c));
    return c;
  }
  lines({ opacity = 1, glow = false }: { opacity?: number; glow?: boolean } = {}): Lines3D {
    const g = new THREE.BufferGeometry(), m = new THREE.LineBasicMaterial({ vertexColors: true, transparent: glow || opacity < 1, opacity, depthWrite: !glow, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false }), l = new THREE.LineSegments(g, m);
    l.frustumCulled = false;
    this.scene.add(l);
    let room = 0;
    return {
      set: (count, at, colors) => {
        if (count > room) {
          room = Math.ceil(count * 1.5);
          g.dispose();
          for (const k of ['position', 'color']) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(room * 6), 3).setUsage(THREE.DynamicDrawUsage));
        }
        g.setDrawRange(0, count * 2);
        l.visible = count > 0;
        if (!count) return;
        (g.getAttribute('position').array as Float32Array).set(at.subarray(0, count * 6));
        const c = g.getAttribute('color').array as Float32Array, one = new THREE.Color();
        for (let i = 0; i < count * 6; i += 3) one.setRGB(colors[i]!, colors[i + 1]!, colors[i + 2]!, THREE.SRGBColorSpace).toArray(c, i);
        g.getAttribute('position').needsUpdate = g.getAttribute('color').needsUpdate = true;
      },
      remove: () => (l.removeFromParent(), g.dispose(), m.dispose()),
    };
  }

  draw() {
    if (this.gone) return;
    const { renderer, eye, controls, sun, shown } = this, far = Math.max(1e-3, eye.position.distanceTo(controls.target));
    renderer.setClearColor(shown.background);
    eye.near = far * 0.01;
    eye.far = far * 60;
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
    // Shadows where the user looks. The further away, the more they take in, and the less sharp they are.
    const r = far * 0.9, s = sun.shadow.camera;
    sun.target.position.copy(controls.target);
    sun.position.copy(controls.target).add(new THREE.Vector3(-0.5, 1.1, 0.75).normalize().multiplyScalar(r * 3));
    [s.left, s.right, s.top, s.bottom, s.near, s.far] = [-r, r, r, -r, r * 0.5, r * 6];
    s.updateProjectionMatrix();
    sun.shadow.normalBias = r * 0.002;
    sun.castShadow = shown.shadows;
    sun.intensity = (2.2 * shown.light) / 100;
    this.scene.environmentIntensity = (0.55 * shown.light) / 100;
    this.lay(far);
    const seen = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse)), until = performance.now() + POSING;
    let all = true;
    for (const c of this.crowds) all = c.work(seen, until) && all;
    renderer.render(this.scene, eye);
    if (!all) this.need();
  }
  private lay(far: number) {
    const { background, grid } = this.shown, step = 10 ** Math.round(Math.log10(far) - 0.7);
    if (!grid) return void (this.grid && (this.grid.visible = false));
    if (step !== this.step) {
      this.step = step;
      this.grid?.removeFromParent();
      this.grid?.dispose();
      this.grid = new THREE.GridHelper(100 * step, 100, 0xffffff, 0xffffff);
      Object.assign(this.grid.material, { vertexColors: false, transparent: true, depthWrite: false });
      this.scene.add(this.grid);
    }
    const g = this.grid!, dark = new THREE.Color(background).getHSL({ h: 0, s: 0, l: 0 }).l < 0.4, m = g.material as THREE.LineBasicMaterial;
    g.visible = true;
    g.position.set(Math.round(this.controls.target.x / step) * step, 0, Math.round(this.controls.target.z / step) * step);
    m.color.set(dark ? 0xffffff : 0x000000);
    m.opacity = dark ? 0.08 : 0.14;
  }

  resize(w: number, h: number, ratio: number) {
    this.renderer.setPixelRatio(Math.min(ratio, 2));
    this.renderer.setSize(Math.max(1, w), Math.max(1, h));
    this.eye.aspect = Math.max(1, w) / Math.max(1, h);
    this.eye.updateProjectionMatrix();
  }
  camera = (): Camera3D => ({ at: triple(this.eye.position), to: triple(this.controls.target) });
  frame(box: Box3D, from?: Triple) {
    const { eye, controls } = this, ball = new THREE.Box3(new THREE.Vector3(...box.min), new THREE.Vector3(...box.max)).getBoundingSphere(new THREE.Sphere());
    const dir = from ? new THREE.Vector3(...from) : eye.position.clone().sub(controls.target);
    if (dir.lengthSq() < 1e-12) dir.set(0, 1, 1);
    const half = (eye.fov / 2) * (Math.PI / 180), narrow = Math.atan(Math.tan(half) * Math.min(1, eye.aspect));
    controls.target.copy(ball.center);
    eye.position.copy(ball.center).add(dir.normalize().multiplyScalar(Math.max(1e-3, ball.radius) / Math.sin(narrow)));
    controls.update();
    this.need();
  }
  pixels(x: number, y: number, z: number): number {
    const deep = new THREE.Vector3(x, y, z).applyMatrix4(this.eye.matrixWorldInverse).z;
    return deep < 0 ? (this.canvas.clientHeight / 2 / Math.tan((this.eye.fov / 2) * (Math.PI / 180))) / -deep : 0;
  }
  pick(x: number, y: number, crowds: readonly Crowd[]) {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1, ray = new THREE.Raycaster(), ball = new THREE.Sphere(), hit = new THREE.Vector3();
    ray.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, 1 - (y / h) * 2), this.eye);
    let best: { crowd: Crowd; index: number } | undefined, near = Infinity;
    for (const c of crowds as CrowdOf[]) {
      const middle = c.bounds.getCenter(new THREE.Vector3());
      for (let i = 0; i < c.count; i++) {
        const at = c.at[i];
        if (!at) continue;
        // At least a few pixels wide, so that what is far away can be clicked too.
        const px = this.pixels(at.x, at.y, at.z);
        if (!px) continue;
        ball.set(hit.copy(at).add(middle), Math.max(c.far[i]! * 0.8, 7 / px));
        const d = ray.ray.intersectSphere(ball, hit)?.distanceTo(ray.ray.origin) ?? Infinity;
        if (d < near) [near, best] = [d, { crowd: c, index: i }];
      }
    }
    return best;
  }

  dispose() {
    if (this.gone) return;
    this.gone = true;
    for (const c of [...this.crowds]) c.remove();
    this.controls.dispose();
    this.grid?.dispose();
    this.scene.environment?.dispose();
    this.sun.dispose();
    this.renderer.dispose();
    // A browser allows only a few of these at once, and is slow to let go of one by itself.
    this.renderer.forceContextLoss();
  }
}

export const view3d: View3DService = {
  open: async (canvas, o) => {
    try {
      return new View(canvas, o ?? { need: () => {} });
    } catch (e) {
      throw new Error(`3D cannot be shown here: ${e instanceof Error ? e.message : String(e)}`);
    }
  },
};
