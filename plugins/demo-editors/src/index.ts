/**
 * Demo editors for the shell (milestone 2). Not "placeholders": in the glossary a Placeholder is what an Area shows
 * when its Editor type's Plugin is missing. Written against @chimerikal/plugin-api only, in plain DOM, to show
 * that the editor contract needs no UI library. Each one exercises a different part of the contract:
 * Canvas (toolbar region, resize, animation), Info (activate/deactivate,
 * notifications), Crash test (the error boundary), Drawing Editor, `shapes` (a Document and its Selection, shared with
 * Properties through `ctx.data`).
 */
import type { DocumentKind, EditorType, Json, PluginContext, PropertyPanel } from '@chimerikal/plugin-api';
import addShapeGif from './add-shape.gif';

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string)[]) => {
  const el = document.createElement(tag);
  const { class: cls, ...rest } = props;
  if (cls) el.className = cls;
  Object.assign(el, rest);
  el.append(...kids);
  return el;
};

const CSS = `
.ph-chip { padding: 2px 7px; border-radius: 4px; background: var(--field-bg); color: var(--text-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ph-hbtn { height: 20px; padding: 0 7px; border-radius: 4px; color: var(--text-dim) !important; white-space: nowrap; }
.ph-hbtn:hover { background: var(--button-bg) !important; color: var(--text) !important; }
.ph-hbtn.on { background: var(--accent-soft) !important; color: var(--text) !important; }
.ph-canvas { position: absolute; inset: 0; display: block; }
.ph-tool { width: 28px; height: 28px; display: grid; place-items: center; border-radius: 5px; color: var(--text-dim) !important; font-size: 15px; }
.ph-tool:hover { background: var(--button-bg) !important; }
.ph-tool.on { background: var(--accent) !important; color: var(--on-accent) !important; }
.ph-info { position: absolute; inset: 0; padding: 14px 16px; overflow: auto; user-select: text; }
.ph-info h2 { margin: 14px 0 8px; font-size: 14px; }
.ph-info h2:first-child { margin-top: 0; }
.ph-kv { display: grid; grid-template-columns: max-content 1fr; gap: 3px 12px; }
.ph-kv dt { color: var(--text-dim); } .ph-kv dd { margin: 0; font-variant-numeric: tabular-nums; }
.ph-log { font: 11px/16px var(--mono); color: var(--text-dim); white-space: pre-wrap; }
.ph-crash { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--text-dim); text-align: center; padding: 12px; }
.ph-btn { height: 24px; padding: 0 10px; border-radius: 5px; background: var(--button-bg) !important; color: var(--text) !important; font-weight: 600; }
.ph-btn:hover { background: var(--button-hover) !important; }
.ph-hbtn:disabled { opacity: .4; }
.ph-hbtn[hidden], .ph-chip[hidden] { display: none; }
.ph-svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; outline: 0; }
.ph-svg:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }
.ph-svg .shape { cursor: default; }
.ph-svg .shape.hidden { opacity: .28; }
.ph-svg .sel-ring { fill: none; stroke: var(--accent); stroke-width: 2; pointer-events: none; vector-effect: non-scaling-stroke; }
.ph-svg .sel-ring.active { stroke: var(--text); stroke-dasharray: 5 3; }
.ph-svg .label { fill: var(--text-dim); font: 11px var(--font); pointer-events: none; text-anchor: middle; }
`;
let styled = false;
const style = () => {
  if (styled) return;
  styled = true;
  document.head.append(h('style', { textContent: CSS }));
};

// ---- Canvas demo ----

type Shape = 'circle' | 'square' | 'triangle';

export const canvasDemo: EditorType<{ shape: Shape; hue: number }> = {
  id: 'canvas-demo',
  create(ctx, initial) {
    let shape: Shape = initial?.shape ?? 'circle';
    let hue = initial?.hue ?? 215;
    const canvas = h('canvas', { class: 'ph-canvas' });
    const g = canvas.getContext('2d')!;
    const size = { w: 0, h: 0 };
    const fps = h('span', { class: 'ph-chip' });
    const hueBtn = h('button', { class: 'ph-hbtn', type: 'button', textContent: 'Colour', title: 'Next colour' });
    hueBtn.addEventListener('click', () => (hue = (hue + 47) % 360));
    const tools: Record<Shape, HTMLButtonElement> = {
      circle: h('button', { class: 'ph-tool', type: 'button', textContent: '●', title: 'Circles' }),
      square: h('button', { class: 'ph-tool', type: 'button', textContent: '■', title: 'Squares' }),
      triangle: h('button', { class: 'ph-tool', type: 'button', textContent: '▲', title: 'Triangles' }),
    };
    const pick = (s: Shape) => {
      shape = s;
      for (const [k, b] of Object.entries(tools)) b.classList.toggle('on', k === s);
    };
    for (const [k, b] of Object.entries(tools)) b.addEventListener('click', () => pick(k as Shape));
    // Frames come from the window the canvas is in: the app can have several, and a covered one gets none.
    const view = () => (canvas.ownerDocument.defaultView ?? window) as Window & typeof globalThis;
    let raf = 0, rafView = window as Window & typeof globalThis, frames = 0, last = -1;
    // The background is the theme's Area colour, read again with the frame rate so a new theme shows.
    let bg = '';
    const draw = (t: number) => {
      rafView = view();
      raf = rafView.requestAnimationFrame(draw);
      if (last < 0) last = t;
      frames++;
      if (!bg || t - last > 500) bg = rafView.getComputedStyle(canvas).getPropertyValue('--area-bg').trim() || '#24272d';
      if (t - last > 500) {
        fps.textContent = `${Math.round((frames * 1000) / (t - last))} fps · ${size.w}×${size.h}`;
        frames = 0;
        last = t;
      }
      const dpr = view().devicePixelRatio || 1;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = bg;
      g.fillRect(0, 0, size.w, size.h);
      const n = 14;
      for (let i = 0; i < n; i++) {
        const a = t / 1400 + (i / n) * Math.PI * 2;
        const rad = Math.min(size.w, size.h) * 0.32;
        const x = size.w / 2 + Math.cos(a) * rad, y = size.h / 2 + Math.sin(a * 1.3) * rad;
        const s = 6 + 5 * Math.sin(t / 500 + i);
        g.fillStyle = `hsl(${(hue + i * 9) % 360} 75% 62%)`;
        g.beginPath();
        if (shape === 'circle') g.arc(x, y, s, 0, Math.PI * 2);
        else if (shape === 'square') g.rect(x - s, y - s, s * 2, s * 2);
        else (g.moveTo(x, y - s), g.lineTo(x + s, y + s), g.lineTo(x - s, y + s), g.closePath());
        g.fill();
      }
    };
    return {
      mount(r) {
        style();
        r.main.append(canvas);
        r.toolbar?.append(...Object.values(tools));
        r.header?.append(hueBtn, fps);
        pick(shape);
        raf = rafView.requestAnimationFrame(draw);
      },
      resize({ w, h: ht }) {
        // Mounted before its Area was placed in a window: move the frame loop to that window.
        if (rafView !== view()) {
          rafView.cancelAnimationFrame(raf);
          rafView = view();
          raf = rafView.requestAnimationFrame(draw);
        }
        const dpr = view().devicePixelRatio || 1;
        size.w = w;
        size.h = ht;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(ht * dpr);
        canvas.style.width = w + 'px';
        canvas.style.height = ht + 'px';
      },
      getState: () => ({ shape, hue }),
      dispose: () => rafView.cancelAnimationFrame(raf),
    };
  },
};

// ---- Info ----

export const infoEditor: EditorType<{ opened: number }> = {
  id: 'info',
  create(ctx, initial) {
    const opened = (initial?.opened ?? 0) + 1;
    const dd = (s = '—') => h('dd', { textContent: s });
    const fields = { area: dd(), size: dd(), focus: dd('no'), opened: dd(String(opened)) };
    const log = h('div', { class: 'ph-log' });
    const note = (s: string) => {
      log.textContent = (s + '\n' + log.textContent).split('\n').slice(0, 8).join('\n');
    };
    const refresh = () => {
      fields.area.textContent = ctx.area.id;
    };
    const pingBtn = h('button', { class: 'ph-btn', type: 'button', textContent: 'Notify here' });
    pingBtn.addEventListener('click', () => ctx.notify(`Hello from <b>Area ${ctx.area.id}</b>.`, { area: true }));
    return {
      mount(r) {
        style();
        r.main.append(
          h('div', { class: 'ph-info' },
            h('h2', { textContent: 'Area info' }),
            h('dl', { class: 'ph-kv' }, h('dt', { textContent: 'Area' }), fields.area, h('dt', { textContent: 'Main region' }), fields.size, h('dt', { textContent: 'Focused' }), fields.focus, h('dt', { textContent: 'Times created' }), fields.opened),
            pingBtn,
            h('h2', { textContent: 'Events' }),
            log,
          ),
        );
        refresh();
        note('mounted');
      },
      resize({ w, h: ht }) {
        fields.size.textContent = `${w} × ${ht} px`;
        refresh();
      },
      activate() {
        fields.focus.textContent = 'yes';
        refresh();
        note('activate');
      },
      deactivate() {
        fields.focus.textContent = 'no';
        note('deactivate');
      },
      getState: () => ({ opened }),
      dispose() {},
    };
  },
};

// ---- Crash test ----

export const crashTest: EditorType<{ crashOnSave: boolean }> = {
  id: 'crash-test',
  create(ctx, initial) {
    if (initial?.crashOnSave) throw new Error('Crash Test was saved while armed, so it fails to start.');
    let armed = false;
    const btn = h('button', { class: 'ph-btn', type: 'button', textContent: 'Arm: fail on next layout change' });
    const msg = h('div', { textContent: 'This editor checks the error boundary. Arm it, then split or resize any Area.' });
    btn.addEventListener('click', () => {
      armed = true;
      btn.textContent = 'Armed';
    });
    return {
      mount(r) {
        style();
        r.main.append(h('div', { class: 'ph-crash' }, msg, btn));
      },
      getState() {
        if (armed) throw new Error('Crash Test was armed: getState() threw on purpose.');
        return { crashOnSave: false };
      },
      dispose() {},
    };
  },
};

// ---- Shapes: a Document kind and an editor that shows it ----

type ShapeKind = 'circle' | 'square' | 'triangle';
type SceneShape = {
  id: string;
  name: string;
  shape: ShapeKind;
  x: number;
  y: number;
  size: number;
  color: string;
  visible: boolean;
  /** In percent; without it, 100. */
  opacity?: number;
};
export type Scene = {
  width: number;
  height: number;
  background: string;
  shapes: SceneShape[];
};

const shapesOf = (data: Json): SceneShape[] => ((data as unknown as Scene | null)?.shapes ?? []);

/** What is in front: the shapes are drawn in their order. */
export const ORDER = { front: 'Bring to Front', forward: 'Bring Forward', backward: 'Send Backward', back: 'Send to Back' };
export type Order = keyof typeof ORDER;
/** The shapes in another order, or undefined if that is the one they are in. */
export function reordered<T extends { id: string }>(shapes: readonly T[], items: readonly string[], to: Order): T[] | undefined {
  const on = (s: T) => items.includes(s.id);
  let out = [...shapes];
  if (to === 'front') out = [...shapes.filter(s => !on(s)), ...shapes.filter(on)];
  else if (to === 'back') out = [...shapes.filter(on), ...shapes.filter(s => !on(s))];
  else {
    // Past one that stays; those chosen keep their own order.
    const up = to === 'forward';
    if (up) out.reverse();
    for (let i = 1; i < out.length; i++) if (on(out[i]!) && !on(out[i - 1]!)) [out[i - 1], out[i]] = [out[i]!, out[i - 1]!];
    if (up) out.reverse();
  }
  return out.some((s, i) => s !== shapes[i]) ? out : undefined;
}

/** A new shape. Each lands somewhere else, but not anywhere: the same number of shapes gives the same place. */
function shapeFor(sc: Scene, shape?: ShapeKind): SceneShape {
  const n = sc.shapes.length + 1, at = (k: number) => (n * k) % 1;
  let id = `shape${n}`;
  for (let k = n; sc.shapes.some(s => s.id === id); k++) id = `shape${k}`;
  const kinds: ShapeKind[] = ['circle', 'square', 'triangle'];
  return {
    id, name: `Shape ${n}`, shape: shape ?? kinds[n % 3]!, x: Math.round(sc.width * (0.2 + 0.6 * at(0.618))), y: Math.round(sc.height * (0.25 + 0.5 * at(0.755))),
    size: 50, color: hslToHex((n * 67) % 360, 70, 62), visible: true,
  };
}
const SHAPES: Record<ShapeKind, string> = { circle: 'Circle', square: 'Square', triangle: 'Triangle' };

/** The shapes in what is pasted, which may be text from anywhere: what is not a shape is left out. */
export function shapesFrom(from: Json): SceneShape[] {
  let list: unknown = from;
  if (typeof from === 'string') {
    try {
      list = JSON.parse(from);
    } catch {
      return [];
    }
  }
  const num = (v: unknown, or: number, min = -1e5, max = 1e5) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or);
  return (Array.isArray(list) ? list : [list]).flatMap((s: Partial<SceneShape> & { properties?: Json } | null) =>
    s && typeof s === 'object' && typeof s.shape === 'string' && Object.hasOwn(SHAPES, s.shape)
      ? [{
          id: '', name: typeof s.name === 'string' && s.name ? s.name : SHAPES[s.shape], shape: s.shape, x: num(s.x, 0), y: num(s.y, 0), size: num(s.size, 50, 4, 1000),
          color: typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#4a8cff', visible: s.visible !== false,
          ...(s.opacity === undefined ? {} : { opacity: num(s.opacity, 100, 0, 100) }), ...(Array.isArray(s.properties) ? { properties: s.properties } : {}),
        }]
      : []);
}

/** How Properties describes a Scene and its shapes. Item ids are the shapes' `id` fields, so they survive reordering. */
export const sceneKind: DocumentKind = {
  id: 'scene',
  create: () => ({ width: 640, height: 400, background: '#1f2329', shapes: [] }),
  items: data => shapesOf(data).map(s => ({ id: s.id, name: s.name, type: s.shape })),
  itemName: (data, item) => shapesOf(data).find(s => s.id === item)?.name,
  describe(data, item): PropertyPanel[] {
    if (item === undefined) {
      return [
        {
          title: 'Canvas',
          fields: [
            { path: '/width', label: 'Width', type: 'number', min: 100, max: 4000, step: 10, unit: 'px' },
            { path: '/height', label: 'Height', type: 'number', min: 100, max: 4000, step: 10, unit: 'px' },
            { path: '/background', label: 'Background', type: 'color' },
          ],
        },
        {
          title: 'Shapes',
          fields: [],
          list: {
            path: '/shapes',
            noun: 'shape',
            rows: shapesOf(data).map((s, k) => ({ name: s.name, rename: `/shapes/${k}/name`, detail: SHAPES[s.shape] ?? s.shape, item: s.id, field: { path: `/shapes/${k}/visible`, label: 'Visible', type: 'boolean' as const }, fields: shapePanels(s, k).flatMap(x => x.fields).filter(f => f.label !== 'Name' && f.label !== 'Visible') })),
            add: Array.isArray((data as { shapes?: unknown } | null)?.shapes) ? (Object.keys(SHAPES) as ShapeKind[]).map(k => ({ label: SHAPES[k], value: shapeFor(data as unknown as Scene, k) as unknown as Json })) : [],
          },
        },
      ];
    }
    const i = shapesOf(data).findIndex(s => s.id === item);
    return i < 0 ? [] : shapePanels(shapesOf(data)[i]!, i);
  },
  custom(data, item) {
    if (item === undefined) return '/properties';
    const i = shapesOf(data).findIndex(s => s.id === item);
    return i < 0 ? undefined : `/shapes/${i}/properties`;
  },
  clipboard: {
    many: true,
    copy(data, items) {
      const shapes = shapesOf(data).filter(s => items.includes(s.id)) as unknown as Json[];
      return shapes.length ? { data: shapes, text: JSON.stringify(shapes, null, 2) } : undefined;
    },
    paste(data, from) {
      const sc = data as unknown as Scene;
      const shapes = shapesFrom('data' in from ? from.data : from.text);
      if (!shapes.length) throw new Error('only shapes can be pasted into a drawing');
      // Not exactly over another one, where nobody would see it.
      let by = 0;
      while (sc.shapes.some(s => s.x === shapes[0]!.x + by && s.y === shapes[0]!.y + by)) by += 20;
      const items: string[] = [];
      for (const s of shapes) {
        const id = shapeFor(sc).id, base = s.name.replace(/ \d+$/, '');
        let name = s.name;
        for (let n = 2; sc.shapes.some(x => x.name === name); n++) name = `${base} ${n}`;
        sc.shapes.push({ ...s, id, name, x: s.x + by, y: s.y + by });
        items.push(id);
      }
      return { data, items };
    },
    remove(data, items) {
      const sc = data as unknown as Scene;
      sc.shapes = sc.shapes.filter(s => !items.includes(s.id));
      return data;
    },
  },
};
function shapePanels(s: SceneShape, i: number): PropertyPanel[] {
  const p = (k: keyof SceneShape) => `/shapes/${i}/${k}`;
  return [
    {
      title: 'Shape',
      fields: [
        { path: p('name'), label: 'Name', type: 'text', required: true },
        { path: p('shape'), label: 'Shape', type: 'choice', options: Object.entries(SHAPES).map(([value, label]) => ({ value, label })) },
        { path: p('visible'), label: 'Visible', type: 'boolean' },
      ],
    },
    {
      title: 'Transform',
      fields: [
        { path: p('x'), label: 'X', type: 'number', step: 1, unit: 'px' },
        { path: p('y'), label: 'Y', type: 'number', step: 1, unit: 'px' },
        { path: p('size'), label: 'Size', type: 'number', min: 4, max: 1000, step: 1, unit: 'px' },
      ],
    },
    { title: 'Appearance', fields: [{ path: p('color'), label: 'Colour', type: 'color' }, { path: p('opacity'), value: s.opacity ?? 100, label: 'Opacity', type: 'percent' }] },
  ];
}

const SVG = 'http://www.w3.org/2000/svg';
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

function shapeEl(s: SceneShape, pad = 0): SVGElement {
  const r = s.size / 2 + pad;
  if (s.shape === 'circle') return svg('circle', { cx: s.x, cy: s.y, r });
  if (s.shape === 'square') return svg('rect', { x: s.x - r, y: s.y - r, width: r * 2, height: r * 2, rx: pad ? 4 : 2 });
  return svg('polygon', { points: `${s.x},${s.y - r} ${s.x + r},${s.y + r * 0.8} ${s.x - r},${s.y + r * 0.8}` });
}

/** The open Shapes editors, focused last first: Commands without arguments use the first. */
const liveShapes: { doc(): string | undefined; newShape(): SceneShape | undefined }[] = [];

export const shapesEditor: EditorType<{ doc?: string | null }> = {
  id: 'shapes',
  create(ctx, initial) {
    let doc = ctx.data.initial('scene', initial?.doc);
    let hasHeader = false;
    const root = svg('svg', { class: 'ph-svg', preserveAspectRatio: 'xMidYMid meet', tabindex: 0, 'aria-label': 'Drawing' }) as SVGSVGElement;
    const count = h('span', { class: 'ph-chip' });
    const addBtn = h('button', { class: 'ph-hbtn', type: 'button', textContent: '+ Add', title: 'Add a shape' });
    const delBtn = h('button', { class: 'ph-hbtn', type: 'button', textContent: 'Delete', title: 'Delete the selected shapes' });

    const scene = () => (doc ? (ctx.data.get(doc) as unknown as Scene | undefined) : undefined);
    const toLocal = (e: { clientX: number; clientY: number }) => {
      const m = root.getScreenCTM();
      return m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : new DOMPoint(0, 0);
    };

    function draw() {
      const sc = scene();
      addBtn.hidden = delBtn.hidden = count.hidden = !doc || !sc;
      if (!doc || !sc) {
        root.replaceChildren();
        ctx.area.setTitle('');
        return;
      }
      const sel = ctx.data.selection(doc);
      root.setAttribute('viewBox', `0 0 ${sc.width} ${sc.height}`);
      const kids: SVGElement[] = [svg('rect', { x: 0, y: 0, width: sc.width, height: sc.height, fill: sc.background, 'data-bg': 1 })];
      for (const s of sc.shapes) {
        const el = shapeEl(s);
        el.setAttribute('fill', s.color);
        if (s.opacity !== undefined) el.setAttribute('fill-opacity', String(s.opacity / 100));
        el.setAttribute('class', 'shape' + (s.visible ? '' : ' hidden'));
        el.dataset.id = s.id;
        kids.push(el);
      }
      for (const s of sc.shapes) {
        if (!sel.items.includes(s.id)) continue;
        const ring = shapeEl(s, 5);
        ring.setAttribute('class', 'sel-ring' + (sel.active === s.id ? ' active' : ''));
        kids.push(ring);
        const t = svg('text', { x: s.x, y: s.y + s.size / 2 + 20, class: 'label' });
        t.textContent = s.name;
        kids.push(t);
      }
      root.replaceChildren(...kids);
      count.textContent = `${sc.shapes.length} shapes · ${sel.items.length} selected`;
      delBtn.disabled = !sel.items.length;
      ctx.area.setTitle(hasHeader ? '' : (ctx.data.info(doc)?.name ?? ''));
    }

    // Click selects (Shift or Ctrl adds/removes); dragging moves the selected shapes, as one Undo step on release.
    root.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !doc) return;
      const id = (e.target as SVGElement).dataset?.id;
      const sel = ctx.data.selection(doc);
      if (!id) {
        if (!e.shiftKey && !e.ctrlKey) ctx.data.select(doc, []);
        return;
      }
      if (e.shiftKey || e.ctrlKey) {
        const on = sel.items.includes(id);
        ctx.data.select(doc, on ? sel.items.filter(x => x !== id) : [...sel.items, id], on ? undefined : id);
        return;
      }
      if (!sel.items.includes(id)) ctx.data.select(doc, [id]);
      else ctx.data.select(doc, sel.items, id);
      const moving = new Set(ctx.data.selection(doc).items);
      const start = toLocal(e);
      let dx = 0, dy = 0;
      root.setPointerCapture(e.pointerId);
      const els = [...root.querySelectorAll<SVGElement>('.shape, .sel-ring, .label')].filter(el => {
        const sid = el.dataset.id;
        return sid ? moving.has(sid) : true;
      });
      const move = (ev: PointerEvent) => {
        const p = toLocal(ev);
        dx = Math.round(p.x - start.x);
        dy = Math.round(p.y - start.y);
        for (const el of els) el.setAttribute('transform', `translate(${dx} ${dy})`);
      };
      const up = () => {
        root.removeEventListener('pointermove', move);
        root.removeEventListener('pointerup', up);
        root.removeEventListener('pointercancel', up);
        if (!dx && !dy) return draw();
        ctx.commands.run('shapes.move', { doc, items: [...moving], dx, dy });
      };
      root.addEventListener('pointermove', move);
      root.addEventListener('pointerup', up);
      root.addEventListener('pointercancel', up);
    });

    const del = () => void ctx.commands.run('items.delete', { doc, items: ctx.data.selection(doc!).items });
    root.addEventListener('keydown', e => {
      if (!doc || !scene() || e.altKey) return;
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || !ctx.data.selection(doc).items.length) return;
      del();
      e.preventDefault();
    });
    const chosen = () => (doc ? ctx.data.selection(doc).items : []);
    root.addEventListener('contextmenu', e => {
      if (!doc || !scene()) return;
      e.preventDefault();
      const id = (e.target as SVGElement).dataset?.id, sel = ctx.data.selection(doc).items;
      if (id && !sel.includes(id)) ctx.data.select(doc, [id]);
      const n = id ? ctx.data.selection(doc).items.length : 0;
      ctx.menu.open({ x: e.clientX, y: e.clientY }, [
        ...(n ? (Object.entries(ORDER) as [Order, string][]).map(([to, label]) => ({ label, ...(to === 'forward' ? { detail: 'Ctrl+]' } : to === 'backward' ? { detail: 'Ctrl+[' } : {}), disabled: !reordered(scene()!.shapes, chosen(), to), run: () => void ctx.commands.run('shapes.order', { doc, items: chosen(), to }) })) : []),
        ...(n ? ['separator' as const] : []),
        ...ctx.data.editMenu(), 'separator',
        { label: 'Add Shape', run: () => void ctx.commands.run('shapes.add') },
        { label: 'Select All', detail: 'Ctrl+A', run: () => void ctx.commands.run('edit.selectAll') },
      ]);
    });

    function newShape(): SceneShape | undefined {
      const sc = scene();
      return sc && shapeFor(sc);
    }
    addBtn.addEventListener('click', () => ctx.commands.run('shapes.add'));
    // A rich tooltip: what Add does, shown as it happens.
    ctx.tooltips.set(addBtn, {
      title: 'Add a shape',
      text: 'Adds the next shape (a circle, square or triangle) at a random place, and selects it.',
      command: 'shapes.add',
      media: { image: addShapeGif, alt: 'Three shapes appear one after another, each selected as it is added.', width: 180, height: 100 },
    });
    ctx.tooltips.set(delBtn, { title: 'Delete the selected shapes', text: 'Undo brings them back.', command: 'edit.delete' });
    delBtn.addEventListener('click', del);

    const self = { doc: () => doc, newShape };
    let off = () => {};
    const show = (d: string | undefined) => {
      doc = d;
      ctx.data.show(doc);
      draw();
    };
    return {
      mount(r) {
        style();
        r.main.append(root);
        const picker = h('span', { class: 'ph-docsel' });
        hasHeader = !!r.header;
        r.header?.append(picker, addBtn, delBtn, count);
        ctx.data.show(doc);
        const offSelector = r.header ? ctx.data.selector(picker, { kind: 'scene', pick: show, empty: r.main }) : () => {};
        liveShapes.push(self);
        const offData = ctx.data.onChange(e => {
          if (e.type === 'documents') {
            // Its Drawing was deleted: show none. The selector offers the others.
            if (doc && !ctx.data.info(doc)) return show(undefined);
            draw();
          } else if ('doc' in e && e.doc === doc && e.type !== 'active') draw();
        });
        off = () => {
          offData();
          offSelector();
          liveShapes.splice(liveShapes.indexOf(self), 1);
        };
        draw();
      },
      activate() {
        liveShapes.unshift(...liveShapes.splice(liveShapes.indexOf(self), 1));
      },
      getState: () => ({ doc: doc ?? null }),
      dispose: () => off(),
    };
  },
};

function hslToHex(hue: number, sat: number, light: number) {
  const s = sat / 100, l = light / 100;
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// ---- The Plugin (plugin.json declares the rest) ----

export const editors = [shapesEditor, canvasDemo, infoEditor, crashTest];
export const documentKinds = [sceneKind];
export function activate(ctx: PluginContext) {
  // Every change is a Command with full arguments, so the Undo History can say which call made it. Without
  // arguments, add works out a shape in the Shapes editor focused last, and runs again.
  const noEditor = () => new Error('No Drawing Editor is open.');
  ctx.commands.register<{ doc: string; items: string[]; dx: number; dy: number }>({
    id: 'shapes.move',
    run: a =>
      ctx.data.change(a.doc, a.items.length > 1 ? `Move ${a.items.length} shapes` : 'Move shape', (d: Scene) => {
        for (const s of d.shapes) if (a.items.includes(s.id)) (s.x += a.dx), (s.y += a.dy);
      }),
  });
  ctx.commands.register<{ doc: string; shape: SceneShape } | undefined>({
    id: 'shapes.add',
    run(a) {
      if (!a) {
        const e = liveShapes[0];
        if (!e) throw noEditor();
        const shape = e.newShape();
        return shape && ctx.commands.run('shapes.add', { doc: e.doc(), shape });
      }
      if (shapesOf(ctx.data.get(a.doc) ?? null).some(s => s.id === a.shape.id)) throw new Error(`There is already a shape called “${a.shape.id}”.`);
      ctx.data.change(a.doc, 'Add shape', (d: Scene) => void d.shapes.push(a.shape));
      ctx.data.select(a.doc, [a.shape.id]);
    },
  });
  ctx.commands.register<{ doc?: string; items?: string[]; to: Order }>({
    id: 'shapes.order',
    run(a) {
      const doc = a?.doc ?? liveShapes[0]?.doc();
      if (!doc) throw noEditor();
      if (!Object.hasOwn(ORDER, a.to)) throw new Error(`Shapes cannot go to “${String(a.to)}”.`);
      const next = reordered(shapesOf(ctx.data.get(doc) ?? null), a.items ?? ctx.data.selection(doc).items, a.to);
      if (next) ctx.data.change(doc, ORDER[a.to], (d: Scene) => void (d.shapes = next));
    },
  });
}
