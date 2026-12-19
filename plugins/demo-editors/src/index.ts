/**
 * Demo editors for the shell (milestone 2). Not "placeholders": in the glossary a Placeholder is what an Area shows
 * when its Editor type's Plugin is missing. Written against @chimerikal/plugin-api only, in plain DOM, to show
 * that the editor contract needs no UI library. Each one exercises a different part of the contract:
 * Text (state, header region), Canvas (toolbar region, resize, animation), Info (activate/deactivate,
 * notifications), Crash test (the error boundary), Shapes (a Document and its Selection, shared with
 * Properties through `ctx.data`).
 */
import type { DocumentFormat, DocumentKind, EditorType, FindTarget, Json, PluginContext, PropertyPanel } from '@chimerikal/plugin-api';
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
.ph-text { position: absolute; inset: 0; width: 100%; height: 100%; resize: none; border: 0; outline: 0; padding: 8px 12px;
  background: transparent; color: var(--text); font: 12.5px/19px var(--mono); user-select: text; }
/* A text field cannot mark parts of its text: the same text lies behind it, unseen but for the marks. */
.ph-found { color: transparent; overflow: hidden; pointer-events: none; user-select: none; overflow-wrap: break-word; }
.ph-found mark { color: transparent; background: color-mix(in srgb, var(--warn) 32%, transparent); border-radius: 2px; }
.ph-found mark.now { background: color-mix(in srgb, var(--warn) 70%, transparent); }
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
.ph-hbtn[hidden], .ph-chip[hidden], .ph-text[hidden] { display: none; }
.ph-svg { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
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

// ---- Text ----

const TEXT_KIND = 'text';
const textOf = (data: Json | undefined) => (data && typeof data === 'object' && !Array.isArray(data) && typeof data.text === 'string' ? data.text : '');

/** A Text Document: plain text, saved with the Project. */
export const textKind: DocumentKind = {
  id: TEXT_KIND,
  create: () => ({ text: '' }),
  items: () => [],
  describe(data, item): PropertyPanel[] {
    if (item !== undefined) return [];
    const t = textOf(data);
    return [{ title: 'Text', fields: [{ label: 'Lines', value: t.split('\n').length }, { label: 'Characters', value: t.length }] }];
  },
};

/** `text` is the text it had before it edited Documents (0.10.1): it becomes a Document the first time. */
export const textEditor: EditorType<{ doc?: string; wrap?: boolean; text?: string }> = {
  id: 'text',
  create(ctx, initial) {
    const docs = () => ctx.data.documents().filter(d => d.kind === TEXT_KIND);
    let doc = docs().find(d => d.id === initial?.doc)?.id ?? (initial?.text === undefined ? docs()[0]?.id : undefined);
    let wrapOn = initial?.wrap ?? true;
    let hasHeader = false;
    const ta = h('textarea', { class: 'ph-text', spellcheck: false });
    const found = h('div', { class: 'ph-text ph-found' });
    const count = h('span', { class: 'ph-chip' });
    const wrap = h('button', { class: 'ph-hbtn', type: 'button', textContent: 'Wrap', title: 'Wrap long lines' });
    const sync = () => {
      const lines = ta.value.split('\n').length;
      count.textContent = `${lines} ${lines === 1 ? 'line' : 'lines'} · ${ta.value.length} chars`;
      ta.style.whiteSpace = found.style.whiteSpace = wrapOn ? 'pre-wrap' : 'pre';
      wrap.classList.toggle('on', wrapOn);
      ta.hidden = count.hidden = wrap.hidden = !doc;
    };
    // Typing is one Undo step per pause, not per key: the text goes to the Document once the user stops.
    const commit = () => {
      if (doc && ctx.data.info(doc) && ta.value !== textOf(ctx.data.get(doc))) ctx.data.change(doc, 'Type Text', () => ({ text: ta.value }));
    };
    const flush = () => doc && ctx.data.flush(doc);
    ta.addEventListener('input', () => {
      sync();
      if (doc) ctx.data.defer(doc, commit);
    });
    ta.addEventListener('blur', flush);
    // ---- Find ----
    const follow = () => {
      found.style.width = `${ta.clientWidth}px`;
      found.style.height = `${ta.clientHeight}px`;
      found.scrollTop = ta.scrollTop;
      found.scrollLeft = ta.scrollLeft;
    };
    ta.addEventListener('scroll', follow);
    // Marks of the text before this key press would be in the wrong place. Find marks it again after the pause.
    ta.addEventListener('input', () => found.replaceChildren());
    const find: FindTarget = {
      texts: () => (doc ? [ta.value] : []),
      at: () => (doc ? { text: 0, from: ta.selectionStart, to: ta.selectionEnd } : undefined),
      show(matches, active) {
        const out: (Node | string)[] = [], t = ta.value;
        let end = 0;
        matches.forEach((m, i) => {
          out.push(t.slice(end, m.from), h('mark', { class: i === active ? 'now' : '', textContent: t.slice(m.from, m.to) }));
          end = m.to;
        });
        // A field shows an empty line after a last line break; a block does only if something is on it.
        found.replaceChildren(...(matches.length ? [...out, `${t.slice(end)}\u200b`] : []));
        follow();
      },
      select(m) {
        ta.setSelectionRange(m.from, m.to);
        find.show([m], 0);
        const { offsetTop: y, offsetLeft: x, offsetHeight: hi, offsetWidth: wi } = found.querySelector('mark')!;
        if (y < ta.scrollTop + 20 || y + hi > ta.scrollTop + ta.clientHeight - 20) ta.scrollTop = y - ta.clientHeight / 3;
        if (x < ta.scrollLeft || x + wi > ta.scrollLeft + ta.clientWidth) ta.scrollLeft = x - ta.clientWidth / 3;
      },
      replace(matches, by) {
        let t = '', end = 0;
        for (const m of matches) {
          t += ta.value.slice(end, m.from) + by;
          end = m.to;
        }
        t += ta.value.slice(end);
        ctx.data.change(doc!, matches.length > 1 ? `Replace ${matches.length} Matches` : 'Replace', () => ({ text: t }));
      },
      focus: () => ta.focus(),
    };
    wrap.addEventListener('click', () => {
      wrapOn = !wrapOn;
      sync();
    });
    const load = () => {
      const t = doc ? textOf(ctx.data.get(doc)) : '';
      if (ta.value !== t) {
        const at = Math.min(ta.selectionStart, t.length);
        ta.value = t;
        if (document.activeElement === ta) ta.setSelectionRange(at, at);
      }
      // The selector in the header names the Document; without a header the Area's title does.
      ctx.area.setTitle(doc && !hasHeader ? (ctx.data.info(doc)?.name ?? '') : '');
      sync();
    };
    const show = (d: string | undefined) => {
      if (d !== doc) flush();
      doc = d;
      ctx.data.show(doc);
      load();
    };
    let off = () => {};
    return {
      mount(r) {
        style();
        r.main.append(found, ta);
        const picker = h('span', {});
        hasHeader = !!r.header;
        r.header?.append(picker, count, wrap);
        // Text it kept itself before 0.10.1 becomes a Document, so nothing the user wrote is lost.
        if (!doc && initial?.text !== undefined) doc = ctx.data.add({ kind: TEXT_KIND, name: 'Notes' }, { text: initial.text });
        show(doc);
        const offSelector = r.header ? ctx.data.selector(picker, { kind: TEXT_KIND, pick: show, empty: r.main }) : () => {};
        const offData = ctx.data.onChange(e => {
          if (e.type === 'documents') {
            if (doc && !ctx.data.info(doc)) show(docs()[0]?.id);
            else if (doc && !hasHeader) ctx.area.setTitle(ctx.data.info(doc)?.name ?? '');
          } else if (e.type === 'data' && e.doc === doc) load();
        });
        off = () => {
          flush();
          offData();
          offSelector();
        };
      },
      find,
      resize: follow,
      getState: () => ({ doc, wrap: wrapOn }),
      dispose: () => off(),
    };
  },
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
};
export type Scene = {
  width: number;
  height: number;
  background: string;
  shapes: SceneShape[];
};

const shapesOf = (data: Json): SceneShape[] => ((data as unknown as Scene | null)?.shapes ?? []);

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
            { path: '/shapes', label: 'Shapes', readonly: true },
          ],
        },
      ];
    }
    const i = shapesOf(data).findIndex(s => s.id === item);
    if (i < 0) return [];
    const p = (k: keyof SceneShape) => `/shapes/${i}/${k}`;
    return [
      {
        title: 'Shape',
        fields: [
          { path: p('name'), label: 'Name', type: 'text' },
          { path: p('shape'), label: 'Shape', type: 'choice', options: [{ value: 'circle' }, { value: 'square' }, { value: 'triangle' }] },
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
      { title: 'Appearance', fields: [{ path: p('color'), label: 'Color', type: 'color' }] },
    ];
  },
};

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

export const shapesEditor: EditorType<{ doc?: string }> = {
  id: 'shapes',
  create(ctx, initial) {
    const pickDoc = () => {
      const docs = ctx.data.documents().filter(d => d.kind === 'scene');
      return docs.find(d => d.id === initial?.doc)?.id ?? docs[0]?.id;
    };
    let doc = pickDoc();
    let hasHeader = false;
    const root = svg('svg', { class: 'ph-svg', preserveAspectRatio: 'xMidYMid meet' }) as SVGSVGElement;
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

    function newShape(): SceneShape | undefined {
      const sc = scene();
      if (!sc) return;
      const n = sc.shapes.length + 1;
      let id = `shape${n}`;
      for (let k = n; sc.shapes.some(s => s.id === id); k++) id = `shape${k}`;
      const kinds: ShapeKind[] = ['circle', 'square', 'triangle'];
      return {
        id, name: `Shape ${n}`, shape: kinds[n % 3]!, x: Math.round(sc.width * (0.2 + 0.6 * Math.random())), y: Math.round(sc.height * (0.25 + 0.5 * Math.random())),
        size: 50, color: hslToHex((n * 67) % 360, 70, 62), visible: true,
      };
    }
    addBtn.addEventListener('click', () => ctx.commands.run('shapes.add'));
    // A rich tooltip: what Add does, shown as it happens.
    ctx.tooltips.set(addBtn, {
      title: 'Add a shape',
      text: 'Adds the next shape (a circle, square or triangle) at a random place, and selects it.',
      command: 'shapes.add',
      media: { image: addShapeGif, alt: 'Three shapes appear one after another, each selected as it is added.', width: 180, height: 100 },
    });
    ctx.tooltips.set(delBtn, { title: 'Delete the selected shapes', text: 'Undo brings them back.', command: 'shapes.delete' });
    delBtn.addEventListener('click', () => ctx.commands.run('shapes.delete'));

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
            // Its Scene was deleted (or there was none and one was made): show the next one.
            if (!doc || !ctx.data.info(doc)) {
              const next = pickDoc();
              if (next !== doc) return show(next);
            }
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
      getState: () => ({ doc }),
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

export const editors = [shapesEditor, textEditor, canvasDemo, infoEditor, crashTest];
export const documentKinds = [sceneKind, textKind];
export const formats: DocumentFormat[] = [
  { id: 'text.plain', read: async (f, host) => ({ text: (await host.text(f)).replace(/\r\n?/g, '\n') }), write: async d => (d.data as { text?: string }).text ?? '' },
];

export function activate(ctx: PluginContext) {
  // Every change is a Command with full arguments, so the Undo History can say which call made it. Without
  // arguments, add and delete work out a shape or the Selection in the Shapes editor focused last, and run again.
  const noEditor = () => new Error('No Shapes editor is open.');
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
  ctx.commands.register<{ doc: string; items: string[] } | undefined>({
    id: 'shapes.delete',
    run(a) {
      if (!a) {
        const doc = liveShapes[0]?.doc();
        if (!doc) throw noEditor();
        return ctx.commands.run('shapes.delete', { doc, items: ctx.data.selection(doc).items });
      }
      ctx.data.change(a.doc, a.items.length > 1 ? `Delete ${a.items.length} shapes` : 'Delete shape', (d: Scene) => {
        d.shapes = d.shapes.filter(s => !a.items.includes(s.id));
      });
      ctx.data.select(a.doc, []);
    },
  });
}
