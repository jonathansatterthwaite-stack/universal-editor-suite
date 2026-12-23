/**
 * The 3D Viewer: an editor that shows 3D Scenes. The Scene's Document says what there is and how it moves (scene.ts); the
 * viewer has only its own camera, clock and what it shows. The code that draws (three.js, stage.ts) is loaded when a viewer
 * is first opened, so that a Scene in the Outliner or Properties does not need it.
 */
import type { DocumentFormat, EditorType, Json, MenuItemSpec, PluginContext } from '@chimerikal/plugin-api';
import { find, layersFor, newModel, newShape, normal, put, putLayers, sceneKind, sceneOf, SHAPES, type Model, type Scene, type ShapeName } from './scene';
import type { Place, Tool } from './drag';
import type { Camera, Shown, Side, Stage } from './stage';

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });

const CSS = `
.v3-btn { height: 20px; padding: 0 7px; border-radius: 4px; color: var(--text-dim) !important; white-space: nowrap; }
.v3-btn:hover { background: var(--button-bg) !important; color: var(--text) !important; }
.v3-btn[hidden] { display: none; }
.v3-tool { width: 28px; height: 28px; display: grid; place-items: center; border-radius: 5px; color: var(--text-dim) !important; }
.v3-tool:hover { background: var(--button-hover) !important; color: var(--text) !important; }
.v3-tool.on { background: var(--accent) !important; color: var(--on-accent) !important; }
.v3-tool svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
.v3-tool[hidden] { display: none; }
.v3-root { position: absolute; inset: 0; display: flex; flex-direction: column; container-type: inline-size; }
.v3-root[hidden] { display: none; }
.v3-view { flex: 1; min-height: 0; position: relative; overflow: hidden; }
.v3-view canvas { position: absolute; inset: 0; display: block; outline: 0; touch-action: none; }
.v3-view canvas:focus-visible { box-shadow: inset 0 0 0 1px var(--accent); }
.v3-bar { height: 28px; flex: none; display: flex; align-items: center; gap: 4px; padding: 0 14px; background: var(--region-bg); border-top: 1px solid var(--line); }
.v3-bar button { height: 22px; min-width: 24px; padding: 0 5px; border-radius: 4px; color: var(--text) !important; display: grid; place-items: center; flex: none; }
.v3-bar button:hover:not(:disabled) { background: var(--button-bg) !important; }
.v3-bar :disabled { opacity: .4; }
.v3-bar svg { width: 12px; height: 12px; fill: currentColor; display: block; }
.v3-bar input { flex: 1; min-width: 40px; accent-color: var(--accent); height: 16px; margin: 0 4px; }
.v3-time { color: var(--text-dim); font-variant-numeric: tabular-nums; white-space: nowrap; min-width: 46px; text-align: right; }
.v3-note { position: absolute; left: 50%; top: 50%; translate: -50% -50%; max-width: calc(100% - 24px); display: flex; flex-direction: column; align-items: center; gap: 8px; text-align: center; color: var(--text-dim); pointer-events: none; }
.v3-note > div { padding: 4px 9px; border-radius: 5px; background: color-mix(in srgb, var(--region-bg) 88%, transparent); }
.v3-note .err { color: var(--text); box-shadow: inset 3px 0 0 var(--danger); }
.v3-note button { pointer-events: auto; height: 24px; padding: 0 10px; border-radius: 5px; background: var(--button-bg) !important; color: var(--text) !important; }
.v3-note button:hover { background: var(--button-hover) !important; }
.v3-layers { position: absolute; left: 8px; top: 8px; display: grid; gap: 2px; width: min(170px, calc(100% - 16px)); max-height: calc(100% - 16px); overflow: hidden; }
.v3-layers button { position: relative; height: 18px; padding: 0 6px; border-radius: 3px; overflow: hidden; display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 11px; color: var(--text) !important; background: color-mix(in srgb, var(--region-bg) 82%, transparent) !important; text-align: left; }
.v3-layers button.on { box-shadow: inset 0 0 0 1px var(--accent); }
.v3-layers i { position: absolute; left: 0; top: 0; bottom: 0; width: 100%; transform-origin: left; background: var(--accent); opacity: .45; }
.v3-layers span { position: relative; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.v3-layers b { position: relative; font-weight: 400; font-variant-numeric: tabular-nums; }
@container (max-width: 260px) { .v3-time, .v3-layers { display: none; } }
`;
let styled = false;
const ICONS = { play: 'M2 1l9 5-9 5z', pause: 'M2 1h3v10H2zM7 1h3v10H7z', start: 'M1 1h2v10H1zM11 1v10L4 6z' };
const icon = (d: string) => `<svg viewBox="0 0 12 12" aria-hidden="true"><path d="${d}"/></svg>`;
const SPEEDS = [0.1, 0.25, 0.5, 1, 1.5, 2, 4];
const SIDES: Record<Side, string> = { front: 'Front', back: 'Back', left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' };
const SHOW = { grid: 'Grid', skeleton: 'Bones', wire: 'Wireframe', layers: 'Layer Weights' };

const TOOLS: Record<Tool, { title: string; text: string; icon: string }> = {
  select: { title: 'Select', text: 'Click objects. No handles are in the way.', icon: '<path d="M4 2l8 7H8.4L6 13z"/>' },
  move: { title: 'Move', text: 'Drag an arrow of the selected object, or a square for two directions at once. Hold Ctrl for even steps.', icon: '<path d="M8 1.5v13M1.5 8h13M6 3.5l2-2 2 2M6 12.5l2 2 2-2M3.5 6l-2 2 2 2M12.5 6l2 2-2 2"/>' },
  rotate: { title: 'Rotate', text: 'Drag a ring of the selected object. Hold Ctrl for steps of 15°.', icon: '<path d="M13.5 8A5.5 5.5 0 1 1 11.6 3.8M13.5 1.8v3h-3"/>' },
  scale: { title: 'Scale', text: 'Drag a handle of the selected object, or the middle one for all directions. Hold Ctrl for even steps.', icon: '<path d="M2 9h5v5H2zM9.5 2H14v4.5M14 2L8.5 7.5"/>' },
};

interface State {
  doc?: string | null;
  camera?: Camera;
  /** Whether it plays, how fast, and where it is, in seconds. */
  playing?: boolean;
  speed?: number;
  time?: number;
  shown?: Partial<Shown & { layers: boolean }>;
  tool?: Tool;
  /** The handles go along the object's own directions, not the scene's. */
  own?: boolean;
}
interface Live {
  doc(): string | undefined;
  play(on?: boolean): void;
  start(): void;
  tool(t: Tool): void;
  look(at: 'all' | 'selected', from?: Side): void;
  /** Objects that were just added: make sure they are seen. */
  reveal(ids: string[]): void;
  /** Ask the user for model files. Call it from a click or a key press. */
  files(): Promise<File[]>;
}
/** The open viewers, focused last first: Commands without arguments use the first. */
const live: Live[] = [];
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** How long the playback bar is: the scene's own length, or the longest clip there is. */
export function span(s: Scene | undefined): number {
  if (s?.length) return s.length;
  const all = (s?.objects ?? []).flatMap(o => o.layers.flatMap(l => (l.type === 'clip' && l.on && l.speed ? [(o.model?.clips.find(c => c.name === l.clip)?.seconds ?? 0) / Math.abs(l.speed)] : [])));
  return Math.max(0, ...all) || 4;
}

export const viewer3d: EditorType<State> = {
  id: 'viewer3d',
  create(ctx, initial) {
    let doc = ctx.data.initial('scene3d', initial?.doc);
    const reduced = () => (v => v === 'on' || (v !== 'off' && matchMedia('(prefers-reduced-motion: reduce)').matches))(ctx.settings.get<string>('app.reducedMotion'));
    let playing = initial?.playing ?? !reduced(), speed = initial?.speed ?? 1, time = initial?.time ?? 0;
    let tool: Tool = initial?.tool && initial.tool in TOOLS ? initial.tool : 'select', own = !!initial?.own;
    const shown = { grid: true, skeleton: false, wire: false, layers: true, ...initial?.shown };

    const root = h('div', 'v3-root'), view = h('div', 'v3-view'), canvas = h('canvas'), bar = h('div', 'v3-bar'), note = h('div', 'v3-note'), layers = h('div', 'v3-layers');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', '3D view');
    const button = (cls: string, title: string, run: () => void) => {
      const b = h('button', cls);
      b.type = 'button';
      b.setAttribute('aria-label', title);
      b.addEventListener('click', run);
      return b;
    };
    const toStart = button('', 'Back to start', () => self.start()), playBtn = button('', 'Play', () => self.play()), slider = h('input'), clock = h('span', 'v3-time');
    toStart.innerHTML = icon(ICONS.start);
    ctx.tooltips.set(toStart, { title: 'Back to start', command: 'viewer3d.start' });
    ctx.tooltips.set(playBtn, () => ({ title: moves() ? (playing ? 'Pause' : 'Play') : 'Nothing is animated yet', ...(moves() ? { command: 'viewer3d.play' } : { text: 'Select an object and add a clip or a motion, with Add or in Properties.' }) }));
    slider.type = 'range';
    slider.min = '0';
    slider.step = 'any';
    slider.setAttribute('aria-label', 'Time');
    const rate = button('', 'Speed', () => ctx.menu.open(rate, [{ header: 'Speed' }, ...SPEEDS.map(s => ({ label: `${s}×`, checked: s === speed, run: () => ((speed = s), paint()) }))]));
    rate.title = 'Speed of this viewer';
    bar.append(toStart, playBtn, slider, clock, rate);
    view.append(canvas, layers, note);
    root.append(view, bar);

    const scene = () => (doc && ctx.data.info(doc) ? sceneOf(ctx.data.get(doc)) : undefined);
    const chosen = () => (doc ? ctx.data.selection(doc) : { items: [] });
    /** The selected objects, or those with a selected layer, the active one last. */
    const marked = () => {
      const s = scene(), { items, active } = chosen();
      if (!s) return [];
      const of = (i: string | undefined) => find(s, i)?.object.id;
      const last = of(active);
      return [...new Set(items.map(of))].filter((x): x is string => !!x && x !== last).concat(last ?? []);
    };
    /** What the handles in the view move. A selected layer has none: it is not in one place. */
    const movable = () => {
      const s = scene(), { items, active } = chosen(), there = items.filter(i => s?.objects.some(o => o.id === i));
      return active !== undefined && there.includes(active) ? [...there.filter(i => i !== active), active] : there;
    };
    const moves = () => !!scene()?.objects.some(o => o.layers.length);

    // ---- Drawing: a frame when something changed, and one after another while it plays ----
    let stage: Stage | undefined, gone = false, failed: string | undefined, raf = 0, rafView: Window = window, last: number | undefined, held = false;
    const size = { w: 0, h: 0 };
    const win = () => canvas.ownerDocument.defaultView ?? window;
    const need = () => {
      if (gone || raf || !stage || !size.w || !size.h) return;
      rafView = win();
      raf = rafView.requestAnimationFrame(tick);
    };
    function tick(now: number) {
      raf = 0;
      if (gone || !stage) return;
      const s = scene(), on = playing && !held && !stage.dragging() && moves();
      if (on && last !== undefined) time += Math.min(0.25, (now - last) / 1000) * speed;
      if (s?.length) time -= s.length * Math.floor(time / s.length);
      last = on ? now : undefined;
      stage.draw(time, marked(), shown, { tool, items: movable(), own });
      paint();
      if (on) need();
    }
    let drawn = '';
    /** The bar, the weights and the notes: what goes over the picture. */
    function paint() {
      const s = scene(), long = span(s), n = Math.floor(time / long), can = moves();
      root.hidden = !s;
      if (!s) return;
      for (const b of [toStart, playBtn, slider, rate]) b.disabled = !can;
      const as = playing && can ? 'pause' : 'play';
      if (playBtn.dataset.as !== as) (playBtn.innerHTML = icon(ICONS[as])), (playBtn.dataset.as = as), playBtn.setAttribute('aria-label', as === 'pause' ? 'Pause' : 'Play');
      slider.max = String(long);
      if (!held) slider.value = String(time - n * long);
      clock.textContent = `${time.toFixed(2)} s`;
      rate.textContent = `${speed}×`;

      const o = s.objects.find(x => x.id === marked().at(-1)), list = shown.layers && o?.layers.length ? o.layers : [], weights = o && stage ? stage.weights(o.id) : [];
      const active = chosen().active;
      const now = JSON.stringify([doc, list.map(l => [l.id, l.name, l.id === active])]);
      if (now !== drawn) {
        drawn = now;
        layers.replaceChildren(...list.map(l => {
          const b = button(l.id === active ? 'on' : '', l.name, () => doc && ctx.data.select(doc, [l.id]));
          b.title = 'How much this layer counts now. Click to select it.';
          b.append(h('i'), h('span', '', l.name), h('b'));
          return b;
        }));
      }
      [...layers.children].forEach((b, i) => {
        const w = weights[i] ?? 0;
        (b.children[0] as HTMLElement).style.transform = `scaleX(${w})`;
        b.children[2]!.textContent = w.toFixed(2);
      });
      tell(s);
    }
    let told = '';
    function tell(s: Scene) {
      const loading = stage ? stage.loading() : ['3D'], problems = stage?.problems() ?? [], empty = !s.objects.length;
      const now = JSON.stringify([failed, loading, problems, empty]);
      if (now === told) return;
      told = now;
      const line = (text: string, cls = '') => {
        const d = h('div', cls, text);
        return d;
      };
      note.replaceChildren(
        ...(failed ? [line(failed, 'err')] : loading.length ? [line(`Loading ${loading.join(', ')}…`)] : []),
        ...problems.map(p => line(`${p.name}: ${p.text}`, 'err')),
      );
      if (empty && !failed && stage) {
        const b = button('', 'Add', () => addMenu(b));
        b.textContent = 'Add ▾';
        note.append(line('This scene is empty. Add a shape or a model file, or drop a file here to open it.'), b);
      }
    }

    // ---- The mouse: drag to turn, wheel to go nearer, click to select ----
    let down: { x: number; y: number } | undefined, still = true, onHandle = false;
    const at = (e: MouseEvent) => (r => stage?.pick(((e.clientX - r.x) / r.width) * 2 - 1, 1 - ((e.clientY - r.y) / r.height) * 2))(canvas.getBoundingClientRect());
    canvas.addEventListener('pointerdown', e => {
      canvas.focus({ preventScroll: true });
      down = { x: e.clientX, y: e.clientY };
      still = true;
      onHandle = e.button === 0 && !!stage?.gripped();
    });
    canvas.addEventListener('pointermove', e => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) still = false;
    });
    canvas.addEventListener('click', e => {
      down = undefined;
      if (!still || !doc || onHandle) return;
      const id = at(e), { items } = chosen();
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (!id) return;
        const on = items.includes(id);
        ctx.data.select(doc, on ? items.filter(x => x !== id) : [...items, id], on ? undefined : id);
      } else ctx.data.select(doc, id ? [id] : []);
    });
    canvas.addEventListener('keydown', e => {
      if (e.key === 'Escape' && stage?.cancel()) return e.preventDefault(), e.stopPropagation();
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || e.ctrlKey || e.altKey || e.metaKey || !chosen().items.length) return;
      e.preventDefault();
      ctx.commands.run('edit.delete');
    });
    canvas.addEventListener('dblclick', e => still && !onHandle && at(e) && self.look('selected'));
    canvas.addEventListener('contextmenu', e => {
      e.preventDefault();
      down = undefined;
      // The right button also moves the view.
      if (!still || !doc) return;
      const id = at(e);
      if (id && !marked().includes(id)) ctx.data.select(doc, [id]);
      ctx.menu.open({ x: e.clientX, y: e.clientY }, [
        ...(id ? [{ label: 'Show Selected', detail: 'F', run: () => self.look('selected') }] : []),
        { label: 'Show Everything', detail: 'Home', run: () => self.look('all') },
        'separator', ...ctx.data.editMenu(), 'separator',
        { label: 'Add…', run: () => ctx.menu.open({ x: e.clientX, y: e.clientY }, addItems()) },
      ]);
    });

    // ---- The clock ----
    slider.addEventListener('input', () => {
      const long = span(scene());
      held = true;
      time = Math.floor(time / long) * long + Math.min(Number(slider.value), long * 0.99999);
      need();
    });
    slider.addEventListener('change', () => ((held = false), need()));

    // ---- Menus ----
    function addItems(): MenuItemSpec[] {
      const o = scene()?.objects.find(x => x.id === marked().at(-1));
      return [
        { header: 'Add to the scene' },
        { label: 'Model File…', detail: 'glTF, FBX, OBJ, STL, PLY', run: () => void ctx.commands.run('scene3d.addModel') },
        ...(Object.keys(SHAPES) as ShapeName[]).map(k => ({ label: SHAPES[k], run: () => void ctx.commands.run('scene3d.add', { doc, objects: [newShape(k)] }) })),
        { header: o ? `Animate ${o.name}` : 'Animate' },
        ...(o ? layersFor(o).map(l => ({ label: l.label, run: () => void ctx.commands.run('scene3d.animate', { doc, item: o.id, layers: [l.value] }) })) : [{ label: 'Select an object first', disabled: true }]),
      ];
    }
    const addMenu = (b: HTMLElement) => (front(), ctx.menu.open(b, addItems()));
    const addBtn = button('v3-btn', 'Add', () => addMenu(addBtn)), viewBtn = button('v3-btn', 'View', () =>
      ctx.menu.open(viewBtn, [
        { label: 'Show Everything', detail: 'Home', run: () => self.look('all') },
        { label: 'Show Selected', detail: 'F', disabled: !marked().length, run: () => self.look('selected') },
        { header: 'Look from' },
        ...(Object.entries(SIDES) as [Side, string][]).map(([from, label]) => ({ label, run: () => self.look('all', from) })),
        { header: 'Handles' },
        { label: 'Follow the Object’s Rotation', checked: own, run: () => ((own = !own), need()) },
        { header: 'Show' },
        ...(Object.entries(SHOW) as [keyof typeof SHOW, string][]).map(([k, label]) => ({ label, checked: shown[k], run: () => ((shown[k] = !shown[k]), need()) })),
      ]));
    addBtn.textContent = 'Add ▾';
    viewBtn.textContent = 'View ▾';
    ctx.tooltips.set(addBtn, { title: 'Add', text: 'A shape or a model file, or an animation for the selected object.' });
    ctx.tooltips.set(viewBtn, { title: 'View', text: 'Where to look from, and what to show. In the view: drag to turn, right-drag or Shift+drag to move, wheel to go nearer.' });

    const tools = (Object.keys(TOOLS) as Tool[]).map(t => {
      const b = button('v3-tool', TOOLS[t].title, () => self.tool(t));
      b.innerHTML = `<svg viewBox="0 0 16 16">${TOOLS[t].icon}</svg>`;
      b.dataset.tool = t;
      ctx.tooltips.set(b, { title: TOOLS[t].title, text: TOOLS[t].text, command: 'viewer3d.tool', args: { tool: t } });
      return b;
    });
    const showTool = () => tools.forEach(b => (b.classList.toggle('on', b.dataset.tool === tool), b.setAttribute('aria-pressed', String(b.dataset.tool === tool))));

    /** Commands work on this viewer from now on. Going to another window of the app says nothing to an editor in it. */
    const front = () => {
      const i = live.indexOf(self);
      if (i > 0) live.unshift(...live.splice(i, 1));
    };
    for (const e of ['pointerdown', 'focusin']) root.addEventListener(e, front, true);

    const self: Live = {
      doc: () => doc,
      play: on => {
        playing = on ?? !playing;
        last = undefined;
        need();
        paint();
      },
      start: () => ((time = 0), need(), paint()),
      tool: t => ((tool = t), stage?.cancel(), showTool(), need()),
      look: (what, from) => stage?.look(what === 'selected' && marked().length ? marked() : undefined, from),
      reveal: ids => stage?.reveal(ids),
      files: () =>
        new Promise(resolve => {
          // In the document of the window that was clicked.
          const i = canvas.ownerDocument.createElement('input');
          i.type = 'file';
          i.multiple = true;
          i.addEventListener('change', () => resolve([...(i.files ?? [])]));
          i.addEventListener('cancel', () => resolve([]));
          i.click();
        }),
    };
    const sync = () => {
      addBtn.hidden = viewBtn.hidden = !scene();
      for (const b of tools) b.hidden = !scene();
      stage?.sync(scene());
      paint();
      if (!hasHeader) ctx.area.setTitle(doc ? (ctx.data.info(doc)?.name ?? '') : '');
    };
    const show = (d: string | undefined) => {
      const other = d !== doc;
      doc = d;
      ctx.data.show(doc);
      sync();
      // Another scene: from its start, and all of it.
      if (other) (time = 0), stage?.look();
    };
    let hasHeader = false, off = () => {};
    return {
      mount(r) {
        if (!styled) {
          styled = true;
          document.head.append(Object.assign(h('style'), { textContent: CSS }));
        }
        r.main.append(root);
        const picker = h('span');
        hasHeader = !!r.header;
        r.header?.append(picker, addBtn, viewBtn);
        r.toolbar?.append(...tools);
        showTool();
        ctx.data.show(doc);
        const stops = [
          r.header ? ctx.data.selector(picker, { kind: 'scene3d', pick: show, empty: r.main }) : () => {},
          ctx.data.onChange(e => {
            if (e.type === 'documents') return doc && !ctx.data.info(doc) ? show(undefined) : sync();
            if (e.type === 'selection' && e.doc === doc) return need(), paint();
            if (e.type === 'data' && e.doc === doc) {
              // Undo, or a change from elsewhere, while something is dragged.
              if (e.cause !== 'reload') stage?.cancel();
              sync();
            }
          }),
          ctx.attachments.onChange(() => stage?.retry()),
        ];
        live.push(self);
        off = () => {
          stops.forEach(f => f());
          live.splice(live.indexOf(self), 1);
        };
        sync();
        void import('./stage').then(m => {
          if (gone) return;
          stage = new m.Stage(canvas, {
            file: ref => (doc ? ctx.attachments.get(doc, ref) : Promise.resolve(undefined)),
            need,
            placing: now => {
              const s = scene(), at = new Map(now.map(p => [p.id, p]));
              if (doc && s) ctx.data.preview(doc, '/objects', s.objects.map(o => ({ ...o, ...at.get(o.id) })) as unknown as Json);
            },
            placed: now => {
              if (!doc || !ctx.data.info(doc)) return;
              ctx.data.endPreview(doc);
              if (now) void ctx.commands.run('scene3d.place', { doc, tool, objects: now });
            },
            accent: () => win().getComputedStyle(canvas).getPropertyValue('--accent').trim() || '#4c8dff',
          }, initial?.camera);
          if (size.w && size.h) stage.resize(size.w, size.h, win().devicePixelRatio || 1);
          sync();
        }).catch((e: unknown) => {
          console.error('The 3D view could not start', e);
          failed = 'This computer or browser cannot show 3D here (WebGL is not available).';
          paint();
        });
      },
      resize() {
        // Another window has its own frames.
        if (raf && rafView !== win()) rafView.cancelAnimationFrame(raf), (raf = 0);
        size.w = view.clientWidth;
        size.h = view.clientHeight;
        if (size.w && size.h) stage?.resize(size.w, size.h, win().devicePixelRatio || 1);
        need();
      },
      activate: front,
      getState: () => ({ doc: doc ?? null, playing, speed, time: Number(time.toFixed(3)), shown: { ...shown }, tool, own, ...((c => (c ? { camera: c } : {}))(stage ? stage.view() : initial?.camera)) }),
      dispose() {
        gone = true;
        rafView.cancelAnimationFrame(raf);
        off();
        stage?.dispose();
      },
    };
  },
};

// ---- Model files as Documents ----

const modelFormat: DocumentFormat = {
  id: 'scene3d.model',
  async read(file, host) {
    const f = await import('./files'), name = file instanceof File ? file.name : 'Model.glb';
    const own = await f.whole(file instanceof File ? file : new File([file], name), host.beside, host.warn);
    const loaded = await f.load(own, own.name), ref = await host.keep(own, own.name);
    return normal({ objects: [newModel(name.replace(/\.[^.]*$/, ''), f.describe(loaded, ref), f.turnOf(name))] }) as unknown as Json;
  },
};

// ---- The Plugin (plugin.json declares the rest) ----

export const editors = [viewer3d];
export const documentKinds = [sceneKind];
export const formats = [modelFormat];

export function activate(ctx: PluginContext) {
  const viewer = () => {
    if (!live[0]) throw new Error('No 3D Viewer is open.');
    return live[0];
  };
  /** Keep a file and say what is in it. */
  const take = async (file: File, others: readonly File[]): Promise<Model> => {
    const f = await import('./files');
    const own = await f.whole(file, async uri => others.find(o => o.name.toLowerCase() === decodeURIComponent(uri).split('/').pop()!.toLowerCase()), m => ctx.notify(m, { kind: 'error' }));
    const loaded = await f.load(own, own.name);
    return f.describe(loaded, await ctx.attachments.add(own, own.name));
  };
  ctx.commands.register<{ doc: string; objects: Json[] }>({
    id: 'scene3d.add',
    run(a) {
      let made: string[] = [];
      const names = a.objects.map(o => (o as { name?: string }).name ?? 'object');
      ctx.data.change(a.doc, `Add ${names.length === 1 ? names[0] : `${names.length} objects`}`, (d: Scene) => void (made = put(d, a.objects)));
      ctx.data.select(a.doc, made);
      for (const v of live) if (v.doc() === a.doc) v.reveal(made);
      return made;
    },
  });
  ctx.commands.register<{ doc: string; item: string; layers: Json[] }>({
    id: 'scene3d.animate',
    run(a) {
      let made: string[] = [];
      ctx.data.change(a.doc, a.layers.length === 1 ? `Add ${(a.layers[0] as { name?: string }).name ?? 'layer'}` : `Add ${a.layers.length} layers`, (d: Scene) => {
        const f = find(d, a.item);
        if (!f) throw new Error('That object is not there any more.');
        made = putLayers(d, f.object, a.layers);
      });
      viewer().play(true);
      return made;
    },
  });
  ctx.commands.register({
    id: 'scene3d.addModel',
    async run() {
      const v = viewer(), doc = v.doc(), files = await v.files();
      if (!files.length) return false;
      const { ENDINGS, turnOf } = await import('./files');
      const models = files.filter(f => ENDINGS.some(e => f.name.toLowerCase().endsWith(e))), objects: Json[] = [];
      if (!models.length) return ctx.notify(`Only ${ENDINGS.join(', ')} files can be added.`, { kind: 'error' }), false;
      for (const f of models)
        try {
          objects.push(newModel(f.name.replace(/\.[^.]*$/, ''), await take(f, files), turnOf(f.name)));
        } catch (e) {
          ctx.notify(`${f.name} cannot be added: ${why(e)}`, { kind: 'error' });
        }
      if (!objects.length) return false;
      if (doc && ctx.data.info(doc)) return ctx.commands.run('scene3d.add', { doc, objects });
      return false;
    },
  });
  // A file for an object that has one: its layers, its place and its name stay.
  ctx.commands.register<{ doc: string; item: string; file: string; model?: Json }>({
    id: 'scene3d.replace',
    async run(a) {
      if (!a.model) {
        try {
          const blob = await ctx.attachments.get(a.doc, a.file), f = await import('./files');
          if (!blob) throw new Error('The file is missing.');
          const model = f.describe(await f.load(blob, a.file), a.file) as unknown as Json;
          return ctx.commands.run('scene3d.replace', { ...a, model });
        } catch (e) {
          return ctx.notify(`That file cannot be used: ${why(e)}`, { kind: 'error' }), false;
        }
      }
      ctx.data.change(a.doc, 'Replace model file', (d: Scene) => {
        const o = find(d, a.item)?.object;
        if (o) o.model = a.model as unknown as Model;
      });
      return true;
    },
  });
  ctx.commands.register<{ doc: string; tool: Tool; objects: Place[] }>({
    id: 'scene3d.place',
    run: a =>
      ctx.data.change(a.doc, `${TOOLS[a.tool].title} ${a.objects.length === 1 ? (find(ctx.data.get(a.doc) as unknown as Scene, a.objects[0]!.id)?.object.name ?? 'object') : `${a.objects.length} objects`}`, (d: Scene) => {
        for (const { id, position, rotation, scale } of a.objects) Object.assign(d.objects.find(o => o.id === id) ?? {}, { position, rotation, scale });
      }),
  });
  ctx.commands.register<{ tool: Tool }>({ id: 'viewer3d.tool', run: a => a.tool in TOOLS && viewer().tool(a.tool) });
  ctx.commands.register({ id: 'viewer3d.play', run: () => viewer().play() });
  ctx.commands.register({ id: 'viewer3d.start', run: () => viewer().start() });
  ctx.commands.register<{ at?: 'all' | 'selected'; from?: Side } | undefined>({ id: 'viewer3d.look', run: a => viewer().look(a?.at === 'selected' ? 'selected' : 'all', a?.from) });
}
