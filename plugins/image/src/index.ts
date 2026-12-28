/**
 * The Image Editor: paints Pictures cell by cell, whatever Document they are in. It knows only what the kind of the
 * Document says of them (`DocumentKind.pictures`): layers of cells, each a colour or one of a list of values. So a PNG
 * and the ground of a game's map are painted with the same tools. What the tools do is in cells.ts, the Image kind and
 * its files in kind.ts, png.ts and text.ts, and how layers look together in look.ts.
 *
 * Every change is a Command with everything in its arguments (`image.draw`, `image.paste`), so an Undo step says how it
 * was made and can be run again. What was pasted or picked up floats over the picture until it is put down: that is one step.
 */
import type { EditorType, Json, MenuItemSpec, Picture, PictureLayer, PictureValue, PluginContext } from '@chimerikal/plugin-api';
import { between, clipped, colorsIn, copy, draw, hexOf, inside, line, partsOf, paste, readColor, colorOf, squared, stamp, straight, turned, type Cells, type Mirror, type Piece, type Point, type Rect, type Size, type Stroke } from './cells';
import { formats as imageFormats, imageKind, pixelsFrom, pixelsOf, sized, templates as imageTemplates } from './kind';
import { colorOfValue, cutOf, fitted, leaves, looks, packed, pieceOf, readCut, textOfCut, type Packed } from './look';

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });

const CSS = `
.im-btn { height: 20px; padding: 0 7px; border-radius: 4px; color: var(--text-dim) !important; white-space: nowrap; }
.im-btn:hover { background: var(--button-bg) !important; color: var(--text) !important; }
.im-btn[hidden] { display: none; }
.im-root { position: absolute; inset: 0; display: flex; flex-direction: column; }
.im-view { flex: 1; min-height: 0; position: relative; overflow: hidden; }
.im-view canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; outline: 0; touch-action: none; cursor: crosshair; }
.im-view canvas:focus-visible { box-shadow: inset 0 0 0 1px var(--accent); }
.im-note { position: absolute; left: 50%; top: 50%; translate: -50% -50%; max-width: calc(100% - 24px); padding: 4px 9px; border-radius: 5px; color: var(--text-dim); text-align: center; background: color-mix(in srgb, var(--region-bg) 88%, transparent); }
.im-bar { flex: none; display: grid; gap: 5px; max-height: 40%; overflow: auto; padding: 5px 14px 7px; background: var(--region-bg); border-top: 1px solid var(--line); box-sizing: border-box; }
.im-root[hidden], .im-bar[hidden], .im-view [hidden], .im-bar [hidden] { display: none; }
/* Its own row, as high with every tool: else the picture would jump. */
.im-opts { display: flex; align-items: center; gap: 12px; height: 22px; min-width: 0; overflow: hidden; }
.im-bar label { display: flex; align-items: center; gap: 5px; color: var(--text-dim); white-space: nowrap; }
.im-bar input[type=number] { width: 46px; height: 20px; padding: 0 4px; border: 0; border-radius: 4px; background: var(--field-bg); color: var(--text); font: inherit; }
.im-bar input[type=color] { width: 30px; height: 22px; padding: 0; border: 0; background: none; }
.im-bar input[type=checkbox] { accent-color: var(--accent); margin: 0; }
.im-swatches { display: flex; flex-wrap: wrap; gap: 3px; }
.im-swatches button { height: 20px; min-width: 20px; padding: 0; border-radius: 3px; border: 0; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 25%, transparent); font-size: 10px; font-variant-numeric: tabular-nums; cursor: pointer; }
.im-swatches button.named { padding: 0 6px; font-size: 11px; }
.im-swatches button[aria-pressed=true] { box-shadow: inset 0 0 0 1px var(--region-bg), 0 0 0 2px var(--accent); }
.im-swatches button:focus-visible { outline: 2px solid var(--text); outline-offset: 1px; }
.im-at { margin-left: auto; color: var(--text-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
`;
let styled = false;

export type Tool = 'brush' | 'erase' | 'line' | 'rectangle' | 'fill' | 'pick' | 'select';
const TOOLS: Record<Tool, { title: string; text: string; icon: string }> = {
  brush: { title: 'Brush', text: 'Drag to paint. Shift+click goes on from the last place in a straight line. Alt+click picks what is under the pointer.', icon: '<path d="M13.5 2.5L7 9M7 9c-2-.6-3.6.6-3.8 2.4-.1 1-.6 1.6-1.7 2.1 2.600.8 5.400.4 6.100-1.500.4-1.100.1-2.200-.6-3z"/>' },
  erase: { title: 'Eraser', text: 'Drag to take away what is painted.', icon: '<path d="M6 13.500L2.200 9.700a1 1 0 0 1 0-1.400l5.600-5.600a1 1 0 0 1 1.400 0l4 4a1 1 0 0 1 0 1.400L7.800 13.500zM5 6l5.200 5.200M6 13.500h8"/>' },
  line: { title: 'Line', text: 'Drag from one end to the other. Hold Shift for straight across, down or at 45°.', icon: '<path d="M3 13L13 3"/>' },
  rectangle: { title: 'Rectangle', text: 'Drag from corner to corner. Hold Shift for a square.', icon: '<path d="M2.500 4h11v8h-11z"/>' },
  fill: { title: 'Fill', text: 'Click to fill what hangs together. Hold Shift to fill everything that is like it.', icon: '<path d="M7 2l6 6-5 5-5.500-5.500zM3 7.500h9.500M13.500 10.500c.8 1.200 1.200 1.900 1.200 2.500a1.200 1.200 0 0 1-2.400 0c0-.6.4-1.300 1.200-2.500z"/>' },
  pick: { title: 'Pick', text: 'Click to paint with what is there. Alt+click does this with the other tools.', icon: '<path d="M9 4.500l2.500 2.500M10 5.500L4 11.500l-1.500 3 3-1.500 6-6M9.500 5l1.700-1.700a1.700 1.700 0 0 1 2.500 2.500L12 7.500"/>' },
  select: { title: 'Select', text: 'Drag a rectangle, then drag what is in it to move it. While something is selected, the other tools paint only there.', icon: '<path stroke-dasharray="2.500 2" d="M2.500 3h11v10h-11z"/>' },
};
const MIRRORS: Record<Mirror, string> = { none: 'Off', across: 'Left and right', down: 'Top and bottom', both: 'All four corners', turn: 'Turned half round' };
const STEPS = [1 / 16, 1 / 8, 1 / 4, 1 / 2, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
const COLORS = ['#000000', '#ffffff', '#7f7f7f', '#c3c3c3', '#880015', '#ed1c24', '#ff7f27', '#ffc90e', '#fff200', '#b5e61d', '#22b14c', '#00a2e8', '#3f48cc', '#a349a4', '#ffaec9', '#b97a57'];
const MOST_SIZE = 64;

interface View { zoom: number; x: number; y: number }
interface State {
  doc?: string | null;
  item?: string;
  layer?: string;
  tool?: Tool;
  /** What is painted with, by layer: the id of a value. Of a layer of colours, a colour. */
  values?: Record<string, string>;
  color?: string;
  size?: number;
  square?: boolean;
  filled?: boolean;
  mirror?: Mirror;
  /** Only the layer that is painted shows. */
  alone?: boolean;
  grid?: boolean;
  /** Left out while all of the picture shows, however big the Area is. */
  view?: View;
}
interface Live {
  tool(t: Tool): void;
  size(by: number): void;
  turn(how: 'across' | 'down' | 'right'): void;
  zoom(to: 'fit' | 'in' | 'out' | number): void;
}
/** The open editors, focused last first: Commands without arguments use the first. */
const live: Live[] = [];
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Cells that were picked up or pasted, and are not in the picture yet. */
interface Float { piece: Piece; x: number; y: number; cut?: Rect }

export const imageEditor: EditorType<State> = {
  id: 'image',
  create(ctx, initial) {
    let doc = ctx.data.initial('image', initial?.doc, { pictures: true });
    let item = initial?.item, layerId = initial?.layer, tool: Tool = initial?.tool && initial.tool in TOOLS ? initial.tool : 'brush';
    const values: Record<string, string> = { ...initial?.values };
    let color = initial?.color ?? '#000000', size = initial?.size ?? 1, square = !!initial?.square, filled = !!initial?.filled, everywhere = false;
    let mirror: Mirror = initial?.mirror && initial.mirror in MIRRORS ? initial.mirror : 'none', alone = !!initial?.alone, grid = initial?.grid ?? true, view = initial?.view;

    const root = h('div', 'im-root'), main = h('div', 'im-view'), canvas = h('canvas'), note = h('div', 'im-note'), bar = h('div', 'im-bar');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Picture');
    main.append(canvas, note);
    root.append(main, bar);

    // ---- What is shown ----
    const infos = () => (doc && ctx.data.info(doc) ? ctx.data.pictures(doc) : []);
    const infoNow = () => (all => all.find(p => p.item === item) ?? all[0])(infos());
    const picture = (): Picture | undefined => (p => (p && doc ? ctx.data.picture(doc, p.item) : undefined))(infoNow());
    const layerOf = (p: Picture | undefined): PictureLayer | undefined => (all => all?.find(l => l.id === layerId) ?? all?.[0])(p?.layers.filter(l => !l.fixed));
    const sizeOf = (p: Picture): Size => ({ w: p.width, h: p.height });
    /** What is painted with in this layer, as a cell. */
    const cellOf = (l: PictureLayer): number => {
      if (!l.values) return readColor(color) ?? 0;
      const i = l.values.findIndex(v => v.id === values[l.id]);
      // At first something that shows, not what is there already.
      return i >= 0 ? i : Math.min(1, l.values.length - 1);
    };
    const blankOf = (l: PictureLayer) => l.blank ?? 0;
    /** A cell as it is in a Command's arguments. */
    const idOf = (l: PictureLayer, cell: number) => (l.values ? l.values[cell]!.id : hexOf(cell));

    // ---- Changes ----
    let picked: Rect | undefined, float: Float | undefined;
    const target = () => {
      const info = infoNow(), l = layerOf(picture());
      return doc && info && l ? { doc, item: info.item, layer: l.id } : undefined;
    };
    /** Put down what floats, as one Undo step. */
    const settle = () => {
      const f = float, to = target(), p = picture();
      if (!f) return;
      float = undefined;
      need();
      if (!to || !p) return;
      picked = clipped({ x: f.x, y: f.y, w: f.piece.w, h: f.piece.h }, sizeOf(p));
      if (f.cut && !f.piece.cells.length) return;
      const values = layerOf(p)!.values?.map(v => v.id);
      ctx.commands.run('image.paste', { ...to, at: [f.x, f.y], piece: packed(f.piece), ...(values ? { values } : {}), ...(f.cut ? { cut: f.cut } : {}), ...(mirror === 'none' ? {} : { mirror }) });
    };
    const drop = () => {
      if (float?.cut) picked = float.cut;
      float = undefined;
      need();
    };
    /** Take what is selected off the picture, to move or turn it. */
    const lift = (): Float | undefined => {
      if (float) return float;
      const p = picture(), piece = p && picked && copy(layerOf(p)!.cells, sizeOf(p), picked);
      return piece ? (float = { piece, x: picked!.x, y: picked!.y, cut: picked! }) : undefined;
    };
    /** Something that comes from elsewhere floats, in the middle of what is seen or where it was selected. */
    const bring = (piece: Piece) => {
      const p = picture();
      if (!p) return;
      settle();
      setTool('select');
      const { zoom, x, y } = viewNow(), mid = [(box.w / 2 - x) / zoom, (box.h / 2 - y) / zoom] as const, to = (at: number, long: number, all: number) => Math.min(Math.max(0, Math.round(at - long / 2)), Math.max(0, all - long));
      float = { piece, x: picked?.x ?? to(mid[0], piece.w, p.width), y: picked?.y ?? to(mid[1], piece.h, p.height) };
      picked = undefined;
      need();
    };

    /** The strokes of one drag: from where, and what it would make. */
    let drag: { what: 'paint'; stroke: Stroke; now: Cells; from: Cells } | { what: 'select'; from: Point } | { what: 'move'; from: Point; x: number; y: number } | { what: 'pan'; x: number; y: number; view: View } | undefined;
    let lastEnd: Point | undefined, hover: Point | undefined;
    const strokeAt = (l: PictureLayer, at: Point, e: MouseEvent): Stroke => {
      const value = tool === 'erase' ? blankOf(l) : cellOf(l), more = { ...(mirror === 'none' ? {} : { mirror }), ...(picked ? { within: picked } : {}), ...(square ? { square } : {}) };
      if (tool === 'fill') return { tool: 'fill', points: [at], value, ...(everywhere || e.shiftKey ? { everywhere: true } : {}), ...(mirror === 'none' ? {} : { mirror }), ...(picked ? { within: picked } : {}) };
      if (tool === 'rectangle') return { tool, points: [at, at], value, ...(filled ? { filled } : { size }), ...(mirror === 'none' ? {} : { mirror }), ...(picked ? { within: picked } : {}) };
      return { tool: tool === 'line' ? 'line' : 'brush', points: tool !== 'line' && e.shiftKey && lastEnd ? [lastEnd, at] : tool === 'line' ? [at, at] : [at], value, size, ...more };
    };
    const finish = () => {
      const d = drag;
      drag = undefined;
      need();
      if (d?.what !== 'paint') return;
      const to = target(), l = layerOf(picture());
      lastEnd = d.stroke.points.at(-1);
      if (!to || !l || d.now === d.from) return;
      const { value, points, ...rest } = d.stroke;
      ctx.commands.run('image.draw', { ...to, ...rest, points: fewer(points), value: idOf(l, value) });
    };

    // ---- The view ----
    const box = { w: 0, h: 0 };
    const viewNow = (): View => {
      if (view) return view;
      const p = picture(), w = p?.width ?? 1, tall = p?.height ?? 1, raw = Math.min((box.w * 0.94) / w, (box.h * 0.94) / tall) || 1, zoom = raw >= 1 ? Math.min(Math.floor(raw), 64) : raw;
      return { zoom, x: Math.round((box.w - w * zoom) / 2), y: Math.round((box.h - tall * zoom) / 2) };
    };
    const cellAt = (e: MouseEvent): Point => (({ x, y, zoom }, r) => [Math.floor((e.clientX - r.x - x) / zoom), Math.floor((e.clientY - r.y - y) / zoom)] as Point)(viewNow(), canvas.getBoundingClientRect());
    const zoomTo = (zoom: number, [x, y]: readonly [number, number] = [box.w / 2, box.h / 2]) => {
      const v = viewNow();
      view = { zoom, x: Math.round(x - ((x - v.x) / v.zoom) * zoom), y: Math.round(y - ((y - v.y) / v.zoom) * zoom) };
      need();
    };
    const zoomBy = (by: 1 | -1, at?: readonly [number, number]) => {
      const { zoom } = viewNow(), next = by > 0 ? STEPS.find(s => s > zoom * 1.001) : STEPS.filter(s => s < zoom / 1.001).at(-1);
      if (next) zoomTo(next, at);
    };

    const win = () => canvas.ownerDocument.defaultView ?? window;
    let raf = 0, rafView: Window = window, gone = false;
    const need = () => {
      if (gone || raf) return;
      // While no Document is open this is hidden and has no size, and showing it again is no resize.
      if (!box.w || !box.h) (box.w = main.clientWidth), (box.h = main.clientHeight);
      if (!box.w || !box.h) return;
      rafView = win();
      raf = rafView.requestAnimationFrame(() => ((raf = 0), show()));
    };
    /** The picture in its own size, drawn again only when something in it changed. */
    const buffer = document.createElement('canvas');
    let drawn: unknown[] = [];
    function layersNow(p: Picture): PictureLayer[] {
      const l = layerOf(p)!, cells = drag?.what === 'paint' ? drag.now : float ? paste(l.cells, sizeOf(p), float.piece, [float.x, float.y], { cut: float.cut, blank: blankOf(l), skip: leaves(l), mirror }) : l.cells;
      return cells === l.cells ? p.layers : p.layers.map(x => (x === l ? { ...x, cells } : x));
    }
    function show() {
      const p = picture(), l = layerOf(p);
      canvas.hidden = !p;
      note.hidden = !!p || !doc;
      if (!p || !l) return;
      const c = canvas.getContext('2d')!, dpr = win().devicePixelRatio || 1, { zoom, x, y } = viewNow();
      const W = Math.round(box.w * dpr), H = Math.round(box.h * dpr);
      if (canvas.width !== W || canvas.height !== H) (canvas.width = W), (canvas.height = H);
      const key = [p, mirror, drag?.what === 'paint' && drag.now, float, float?.x, float?.y, alone, l.id];
      if (key.some((k, i) => k !== drawn[i])) {
        drawn = key;
        const cells = looks(layersNow(p), alone ? l.id : undefined);
        if (buffer.width !== p.width || buffer.height !== p.height) (buffer.width = p.width), (buffer.height = p.height);
        buffer.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(cells.buffer as ArrayBuffer, cells.byteOffset, cells.byteLength), p.width, p.height), 0, 0);
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, box.w, box.h);
      const wide = p.width * zoom, tall = p.height * zoom;
      // What is see-through shows squares, as everywhere.
      c.save();
      c.beginPath();
      c.rect(x, y, wide, tall);
      c.clip();
      c.fillStyle = board(c);
      c.fillRect(Math.max(0, x), Math.max(0, y), Math.min(box.w, wide), Math.min(box.h, tall));
      c.imageSmoothingEnabled = zoom < 1;
      c.imageSmoothingQuality = 'high';
      c.drawImage(buffer, x, y, wide, tall);
      if (grid && zoom >= 6) {
        c.fillStyle = 'rgba(127,127,127,.35)';
        for (let i = Math.max(1, Math.ceil(-x / zoom)); i < p.width && x + i * zoom < box.w; i++) c.fillRect(x + i * zoom, y, 1, tall);
        for (let i = Math.max(1, Math.ceil(-y / zoom)); i < p.height && y + i * zoom < box.h; i++) c.fillRect(x, y + i * zoom, wide, 1);
      }
      c.restore();
      c.strokeStyle = 'rgba(127,127,127,.7)';
      c.strokeRect(x - 0.5, y - 0.5, wide + 1, tall + 1);
      if (mirror !== 'none') {
        c.fillStyle = 'rgba(127,127,127,.9)';
        if (mirror !== 'down') c.fillRect(Math.round(x + wide / 2) - 1, y - 6, 2, tall + 12);
        if (mirror !== 'across') c.fillRect(x - 6, Math.round(y + tall / 2) - 1, wide + 12, 2);
      }
      const frame = (r: Rect, dash: number[]) => {
        const at = [x + r.x * zoom + 0.5, y + r.y * zoom + 0.5, r.w * zoom - 1, r.h * zoom - 1] as const;
        // Dark and light, so it shows on every colour: one between the other, or around it.
        c.strokeStyle = '#000';
        c.lineWidth = dash.length ? 1 : 3;
        c.strokeRect(...at);
        c.strokeStyle = '#fff';
        c.lineWidth = 1;
        c.setLineDash(dash);
        c.strokeRect(...at);
        c.setLineDash([]);
      };
      const sel = float ? { x: float.x, y: float.y, w: float.piece.w, h: float.piece.h } : picked;
      if (sel) frame(sel, [4, 4]);
      if (hover && !drag && tool !== 'select' && zoom >= 3) {
        const n = tool === 'brush' || tool === 'erase' || tool === 'line' ? size : 1, [sx, sy] = stamp(n, true)[0]!;
        frame({ x: hover[0] + sx, y: hover[1] + sy, w: n, h: n }, []);
      }
      tell(p, l);
    }
    let tile: CanvasPattern | undefined;
    const board = (c: CanvasRenderingContext2D) => {
      if (tile) return tile;
      const t = document.createElement('canvas'), g = ((t.width = t.height = 16), t.getContext('2d')!);
      g.fillStyle = '#9a9a9a';
      g.fillRect(0, 0, 16, 16);
      g.fillStyle = '#787878';
      g.fillRect(0, 0, 8, 8);
      g.fillRect(8, 8, 8, 8);
      return (tile = c.createPattern(t, 'repeat')!);
    };

    // ---- The bar: what is painted with, and how ----
    const button = (cls: string, title: string, run: () => void) => {
      const b = h('button', cls);
      b.type = 'button';
      b.setAttribute('aria-label', title);
      b.addEventListener('click', run);
      return b;
    };
    const field = (text: string, type: string, on: (i: HTMLInputElement) => void) => {
      const l = h('label', '', text), i = h('input');
      i.type = type;
      i.addEventListener(type === 'checkbox' ? 'change' : 'input', () => on(i));
      type === 'checkbox' ? l.prepend(i) : l.append(i);
      return { l, i };
    };
    const well = h('input'), see = field('Opacity', 'number', i => setColor(undefined, Number(i.value))), swatches = h('div', 'im-swatches'), where = h('span', 'im-at');
    well.type = 'color';
    well.setAttribute('aria-label', 'Colour');
    ctx.tooltips.set(well, 'The colour to paint with');
    well.addEventListener('input', () => setColor(well.value));
    see.i.min = '0';
    see.i.max = '100';
    ctx.tooltips.set(see.l, 'In percent. A colour that is partly see-through takes the place of what is there: it is not mixed with it.');
    const sizes = field('Size', 'number', i => setSize(Number(i.value))), squares = field('Square', 'checkbox', i => ((square = i.checked), need())), fills = field('Filled', 'checkbox', i => ((filled = i.checked), options())), every = field('Everywhere', 'checkbox', i => (everywhere = i.checked));
    sizes.i.min = '1';
    sizes.i.max = String(MOST_SIZE);
    ctx.tooltips.set(sizes.l, { title: 'Size', text: 'How wide the brush, the line or the edge is, in cells.', shortcut: '[ and ]' });
    ctx.tooltips.set(squares.l, 'A square brush. Else it is as round as its size allows.');
    ctx.tooltips.set(fills.l, 'The whole rectangle, and not only its edge.');
    ctx.tooltips.set(every.l, 'Fill all that is like the place you click, also where it does not hang together.');
    swatches.setAttribute('role', 'group');
    swatches.setAttribute('aria-label', 'Palette');
    const opts = h('div', 'im-opts');
    opts.append(well, see.l, sizes.l, squares.l, fills.l, every.l, where);
    bar.append(opts, swatches);
    /** Which options the tool has. */
    function options() {
      const sized = tool === 'brush' || tool === 'erase' || tool === 'line' || (tool === 'rectangle' && !filled);
      sizes.l.hidden = !sized;
      squares.l.hidden = !sized || tool === 'rectangle';
      fills.l.hidden = tool !== 'rectangle';
      every.l.hidden = tool !== 'fill';
      sizes.i.value = String(size);
      squares.i.checked = square;
      fills.i.checked = filled;
      every.i.checked = everywhere;
      for (const b of tools) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
      canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair';
    }
    const setTool = (t: Tool) => {
      if (t !== tool) settle();
      tool = t;
      options();
      need();
    };
    const setSize = (n: number) => {
      size = Math.min(MOST_SIZE, Math.max(1, Math.round(n) || 1));
      if (!root.ownerDocument.activeElement?.isSameNode(sizes.i)) sizes.i.value = String(size);
      need();
    };
    /** Painting goes on with this one. A tool that does not paint makes way for the brush. */
    const paintWith = (l: PictureLayer, cell: number) => {
      if (l.values) values[l.id] = l.values[cell]!.id;
      else if (cell >>> 24) color = hexOf(cell);
      if (tool === 'erase' || tool === 'pick') setTool('brush');
      palette();
    };
    function setColor(hex?: string, opacity?: number) {
      const [r, g, b, a] = partsOf(readColor(hex ?? color) ?? 0), [, , , was] = partsOf(readColor(color) ?? 0);
      color = hexOf(colorOf(r, g, b, opacity === undefined || Number.isNaN(opacity) ? (hex === undefined ? a : was) : Math.round((Math.min(100, Math.max(0, opacity)) * 255) / 100)));
      if (tool === 'erase' || tool === 'pick') setTool('brush');
      palette();
    }
    let listed = '';
    function palette() {
      const p = picture(), l = layerOf(p);
      well.hidden = see.l.hidden = !!l?.values;
      if (!l) return;
      const c = readColor(color) ?? 0;
      well.value = hexOf(colorOf(...(partsOf(c).slice(0, 3) as [number, number, number])));
      if (root.ownerDocument.activeElement !== see.i) see.i.value = String(Math.round(((c >>> 24) * 100) / 255));
      const used = l.values ? [] : colorsIn(l.cells), all: PictureValue[] = l.values ?? [...new Set([...COLORS, ...used.map(hexOf)])].map(id => ({ id, name: id, color: id }));
      const now = JSON.stringify([l.id, all]);
      if (now !== listed) {
        listed = now;
        // Many of a kind, such as heights, have no room for a word each.
        const named = !!l.values && all.length <= 12;
        swatches.replaceChildren(...all.map((v, i) => {
          const cell = l.values ? i : readColor(v.color)!, [r, g, b] = partsOf(colorOfValue(v)), s = button(named ? 'named' : '', v.name, () => (q => q && paintWith(q, cell))(layerOf(picture())));
          s.textContent = named ? v.name : l.values ? v.id : '';
          s.style.background = v.color;
          s.style.color = r * 3 + g * 6 + b > 1300 ? '#000' : '#fff';
          s.dataset.id = v.id;
          ctx.tooltips.set(s, v.name);
          return s;
        }));
      }
      const on = idOf(l, l.values ? cellOf(l) : c);
      for (const s of swatches.children) s.setAttribute('aria-pressed', String((s as HTMLElement).dataset.id === on));
    }
    function tell(p: Picture, l: PictureLayer) {
      const at = hover && hover[0] >= 0 && hover[1] >= 0 && hover[0] < p.width && hover[1] < p.height ? hover : undefined, v = at && l.cells[at[1] * p.width + at[0]]!;
      const r = drag?.what === 'select' ? picked : drag?.what === 'paint' && drag.stroke.tool !== 'brush' && drag.stroke.tool !== 'fill' ? between(drag.stroke.points[0]!, drag.stroke.points[1]!) : undefined;
      where.textContent = `${r ? `${r.w} × ${r.h}` : at ? `${at[0]}, ${at[1]}: ${l.values ? (l.values[v!]?.name ?? '?') : v! >>> 24 ? hexOf(v!) : 'nothing'}` : `${p.width} × ${p.height}`}`;
      zoomBtn.textContent = `${Math.round(viewNow().zoom * 100)}% ▾`;
    }

    // ---- The mouse ----
    const pick = (at: Point) => {
      const p = picture(), l = layerOf(p);
      if (p && l && inside({ x: 0, y: 0, w: p.width, h: p.height }, ...at)) paintWith(l, l.cells[at[1] * p.width + at[0]]!);
    };
    const boxOfFloat = () => (float ? { x: float.x, y: float.y, w: float.piece.w, h: float.piece.h } : picked);
    let space = false;
    canvas.addEventListener('pointerdown', e => {
      canvas.focus({ preventScroll: true });
      const p = picture(), l = layerOf(p), at = cellAt(e);
      if (!p || !l || drag) return;
      const hold = () => {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // A made-up pointer cannot be held.
        }
      };
      if (e.button === 1 || (e.button === 0 && space)) {
        e.preventDefault();
        hold();
        drag = { what: 'pan', x: e.clientX, y: e.clientY, view: viewNow() };
        return;
      }
      if (e.button !== 0) return;
      hold();
      if (tool === 'pick' || e.altKey) return pick(at);
      if (tool === 'select') {
        const b = boxOfFloat();
        if (b && inside(b, ...at) && lift()) drag = { what: 'move', from: at, x: float!.x, y: float!.y };
        else {
          settle();
          picked = undefined;
          drag = { what: 'select', from: at };
        }
        return need();
      }
      const stroke = strokeAt(l, at, e);
      drag = { what: 'paint', stroke, from: l.cells, now: draw(l.cells, sizeOf(p), stroke) };
      if (tool === 'fill') finish();
      need();
    });
    const move = (e: PointerEvent) => {
      const p = picture(), at = cellAt(e), moved = !hover || hover[0] !== at[0] || hover[1] !== at[1];
      hover = at;
      const d = drag;
      if (d?.what === 'pan') view = { ...d.view, x: d.view.x + e.clientX - d.x, y: d.view.y + e.clientY - d.y };
      else if (!moved) return;
      else if (d?.what === 'select' && p) picked = clipped(between(d.from, e.shiftKey ? squared(d.from, at) : at), sizeOf(p));
      else if (d?.what === 'move') Object.assign(float!, { x: d.x + at[0] - d.from[0], y: d.y + at[1] - d.from[1] });
      else if (d?.what === 'paint' && p) {
        const { stroke } = d, first = stroke.points[0]!;
        if (stroke.tool === 'brush') {
          d.now = draw(d.now, sizeOf(p), { ...stroke, points: [stroke.points.at(-1)!, at] });
          stroke.points.push(at);
        } else {
          stroke.points = [first, !e.shiftKey ? at : stroke.tool === 'line' ? straight(first, at) : squared(first, at)];
          d.now = draw(d.from, sizeOf(p), stroke);
        }
      }
      need();
    };
    canvas.addEventListener('pointermove', move);
    // Where it is let go counts too: after a quick one there may have been no other move.
    canvas.addEventListener('pointerup', e => (move(e), finish()));
    canvas.addEventListener('pointercancel', () => ((drag = undefined), need()));
    canvas.addEventListener('pointerleave', () => !drag && ((hover = undefined), need()));
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      if (e.deltaY) zoomBy(e.deltaY < 0 ? 1 : -1, [e.clientX - r.x, e.clientY - r.y]);
    }, { passive: false });
    canvas.addEventListener('contextmenu', e => {
      e.preventDefault();
      const at = cellAt(e);
      ctx.menu.open({ x: e.clientX, y: e.clientY }, [
        { label: 'Pick This', detail: 'Alt+click', run: () => pick(at) }, 'separator',
        ...ctx.data.editMenu(), 'separator',
        { label: 'Flip Left and Right', disabled: !boxOfFloat(), run: () => self.turn('across') },
        { label: 'Flip Top and Bottom', disabled: !boxOfFloat(), run: () => self.turn('down') },
        { label: 'Turn Right', disabled: !boxOfFloat(), run: () => self.turn('right') },
        ...(doc && ctx.data.info(doc)?.kind === 'image' ? ['separator' as const, { label: 'Crop to Selection', disabled: !picked, run: () => (r => r && ctx.commands.run('image.size', { doc, x: r.x, y: r.y, width: r.w, height: r.h }))(picked) }] : []),
      ]);
    });
    canvas.addEventListener('keydown', e => {
      const nudge = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], mod = e.ctrlKey || e.metaKey;
      const done = () => (e.preventDefault(), e.stopPropagation());
      if (e.key === ' ') return done(), void (space = true);
      if (e.key === 'Escape') {
        if (!drag && !float && !picked) return;
        if (drag) (drag = undefined), need();
        else if (float) drop();
        else (picked = undefined), need();
        return done();
      }
      if (e.key === 'Enter' && float) return settle(), done();
      // What floats is not in the picture yet: taking it back is all there is to undo.
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'z' && float) return drop(), done();
      if (mod && e.key.toLowerCase() === 's') return settle();
      if (nudge && !mod && !e.altKey && boxOfFloat() && lift()) {
        const by = e.shiftKey ? 8 : 1;
        float!.x += nudge[0]! * by;
        float!.y += nudge[1]! * by;
        need();
        return done();
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !mod && !e.altKey && boxOfFloat()) return ctx.commands.run('edit.delete'), done();
    });
    canvas.addEventListener('keyup', e => e.key === ' ' && (space = false));
    canvas.addEventListener('blur', () => (space = false));
    // A picture from another app. The clipboard's own text is for `clipboard` below.
    root.addEventListener('paste', e => {
      const file = [...(e.clipboardData?.files ?? [])].find(f => f.type.startsWith('image/')), l = layerOf(picture());
      if (!file || !l) return;
      e.preventDefault();
      e.stopPropagation();
      void pixelsFrom(file).then(({ pixels }) => bring(fitted(pixels, l)), err => ctx.notify(`That picture cannot be pasted: ${why(err)}.`, { kind: 'error' }));
    });

    // ---- Header ----
    const pictureBtn = button('im-btn', 'Picture', () => ctx.menu.open(pictureBtn, [{ header: 'Paint' }, ...infos().map((p): MenuItemSpec => ({ label: p.name, checked: p.item === infoNow()?.item, run: () => goTo(p.item, true) }))]));
    const layerBtn = button('im-btn', 'Layer', () => (p => p && ctx.menu.open(layerBtn, [
      { header: 'Paint on' }, ...p.layers.filter(l => !l.fixed).reverse().map((l): MenuItemSpec => ({ label: l.name, checked: l === layerOf(p), run: () => (settle(), (layerId = l.id), refresh()) })),
      'separator', { label: 'Show Only This Layer', checked: alone, run: () => ((alone = !alone), refresh()) },
    ]))(picture()));
    const mirrorBtn = button('im-btn', 'Mirror', () => ctx.menu.open(mirrorBtn, [{ header: 'Paint the other side too' }, ...(Object.keys(MIRRORS) as Mirror[]).map((m): MenuItemSpec => ({ label: MIRRORS[m], checked: m === mirror, run: () => ((mirror = m), refresh()) }))]));
    const zoomBtn = button('im-btn', 'View', () => ctx.menu.open(zoomBtn, [
      { label: 'All of It', detail: 'Home', checked: !view, run: () => self.zoom('fit') }, ...[0.5, 1, 2, 4, 8, 16].map((z): MenuItemSpec => ({ label: `${z * 100}%`, checked: !!view && viewNow().zoom === z, run: () => self.zoom(z) })),
      'separator', { label: 'Grid', checked: grid, run: () => ((grid = !grid), need()) },
    ]));
    ctx.tooltips.set(layerBtn, 'What is painted');
    ctx.tooltips.set(pictureBtn, 'Which picture of this Document is shown');
    ctx.tooltips.set(mirrorBtn, 'What you paint is painted on the other side too');
    ctx.tooltips.set(zoomBtn, 'The wheel zooms. Drag with the middle button, or with Space held, to move the picture.');
    const rule = document.createElement('hr');
    const tools = (Object.keys(TOOLS) as Tool[]).map(t => {
      const b = button('', TOOLS[t].title, () => self.tool(t));
      b.innerHTML = `<svg viewBox="0 0 16 16">${TOOLS[t].icon}</svg>`;
      b.dataset.tool = t;
      ctx.tooltips.set(b, { title: TOOLS[t].title, text: TOOLS[t].text, command: 'image.tool', args: { tool: t } });
      return b;
    });

    const goTo = (to: string, choose = false) => {
      if (to !== infoNow()?.item) (settle(), (picked = undefined), (view = undefined), (lastEnd = undefined));
      item = to;
      if (choose && doc && to) ctx.data.select(doc, [to]);
      refresh();
    };
    /** The picture that the selected Item is, or is in. */
    const follow = () => {
      const at = doc && ctx.data.selection(doc).active, p = at === undefined ? undefined : infos().filter(x => x.item && (at === x.item || at!.startsWith(`${x.item}/`))).sort((a, b) => b.item.length - a.item.length)[0];
      if (p && p.item !== infoNow()?.item) goTo(p.item);
    };
    let hasHeader = false;
    function refresh() {
      const p = picture(), l = layerOf(p), all = infos();
      root.hidden = !doc;
      for (const b of [...tools, rule]) b.hidden = !p;
      bar.hidden = !p;
      pictureBtn.hidden = all.length < 2;
      pictureBtn.textContent = `${infoNow()?.name ?? ''} ▾`;
      layerBtn.hidden = !p || p.layers.filter(l => !l.fixed).length < 2;
      layerBtn.textContent = `${l?.name ?? ''} ▾`;
      mirrorBtn.hidden = zoomBtn.hidden = !p;
      mirrorBtn.textContent = `Mirror${mirror === 'none' ? '' : `: ${MIRRORS[mirror].toLowerCase()}`} ▾`;
      note.hidden = !!p || !doc;
      canvas.hidden = !p;
      note.textContent = doc && !p ? (all.length ? 'This picture is damaged.' : 'There is nothing to paint in this Document.') : '';
      if (picked && p) picked = clipped(picked, sizeOf(p));
      if (!hasHeader) ctx.area.setTitle(doc ? (ctx.data.info(doc)?.name ?? '') : '');
      options();
      palette();
      need();
    }
    const showDoc = (d: string | undefined) => {
      if (d !== doc) {
        settle();
        drag = picked = view = lastEnd = item = undefined;
      }
      doc = d;
      ctx.data.show(doc);
      follow();
      refresh();
    };

    const front = () => {
      const i = live.indexOf(self);
      if (i > 0) live.unshift(...live.splice(i, 1));
    };
    for (const e of ['pointerdown', 'focusin']) root.addEventListener(e, front, true);
    const self: Live = {
      tool: setTool,
      size: by => setSize(size + by * (size + by > 16 ? 4 : 1)),
      turn: how => {
        const f = lift();
        if (!f) return ctx.notify('Select something first, with the Select tool.');
        const was = f.piece, now = turned(was, how);
        Object.assign(f, { piece: now, x: f.x + ((was.w - now.w) >> 1), y: f.y + ((was.h - now.h) >> 1) });
        need();
      },
      zoom: to => (to === 'fit' ? ((view = undefined), need()) : to === 'in' ? zoomBy(1) : to === 'out' ? zoomBy(-1) : zoomTo(to)),
    };

    const clipboard = {
      get empty() {
        return !boxOfFloat();
      },
      copy: () => {
        const p = picture(), l = layerOf(p), piece = float?.piece ?? (p && l && picked ? copy(l.cells, sizeOf(p), picked) : undefined);
        return piece && l ? textOfCut(cutOf(piece, l)) : undefined;
      },
      paste: (text: string) => {
        const cut = readCut(text), l = layerOf(picture());
        if (!l) return;
        cut ? bring(fitted(cut, l)) : ctx.notify('What is on the clipboard is not a picture.');
      },
      duplicate: () => {
        const p = picture(), l = layerOf(p), piece = float?.piece ?? (p && l && picked ? copy(l.cells, sizeOf(p), picked) : undefined), at = boxOfFloat();
        if (!piece || !at) return;
        settle();
        setTool('select');
        picked = undefined;
        float = { piece, x: at.x + 1, y: at.y + 1 };
        need();
      },
      remove: () => {
        const p = picture(), l = layerOf(p), to = target();
        // What was pasted and never put down is gone with that.
        if (float && !float.cut) return drop();
        const r = float?.cut ?? picked;
        float = undefined;
        if (r && l && to) ctx.commands.run('image.draw', { ...to, tool: 'rectangle', points: [[r.x, r.y], [r.x + r.w - 1, r.y + r.h - 1]], filled: true, value: idOf(l, blankOf(l)), label: 'Delete', ...(mirror === 'none' ? {} : { mirror }) });
        need();
      },
      all: () => {
        const p = picture();
        if (!p) return;
        settle();
        setTool('select');
        picked = { x: 0, y: 0, w: p.width, h: p.height };
        need();
      },
    };

    let off = () => {};
    return {
      get clipboard() {
        return picture() ? clipboard : undefined;
      },
      mount(r) {
        if (!styled) {
          styled = true;
          document.head.append(Object.assign(h('style'), { textContent: CSS }));
        }
        r.main.append(root);
        const picker = h('span');
        hasHeader = !!r.header;
        r.header?.append(picker, pictureBtn, layerBtn, mirrorBtn, zoomBtn);
        r.toolbar?.append(...tools.slice(0, 5), rule, ...tools.slice(5));
        ctx.data.show(doc);
        const away = (e: Event) => !root.contains(e.target as Node) && settle(), page = r.main.ownerDocument;
        // A press anywhere else puts down what floats, so that Save and the menus find it in the picture.
        page.addEventListener('pointerdown', away, true);
        const stops = [
          () => page.removeEventListener('pointerdown', away, true),
          r.header ? ctx.data.selector(picker, { kind: 'image', pictures: true, pick: showDoc, empty: r.main }) : () => {},
          ctx.data.onChange(e => {
            if (e.type === 'documents') return doc && !ctx.data.info(doc) ? showDoc(undefined) : refresh();
            if (e.type === 'selection' && e.doc === doc) return follow(), refresh();
            if (e.type === 'data' && e.doc === doc) {
              // Undo, or a change from elsewhere, while something is dragged.
              if (drag?.what === 'paint') drag = undefined;
              refresh();
            }
          }),
        ];
        live.push(self);
        off = () => {
          stops.forEach(f => f());
          live.splice(live.indexOf(self), 1);
        };
        follow();
        refresh();
      },
      resize() {
        if (raf && rafView !== win()) rafView.cancelAnimationFrame(raf), (raf = 0);
        box.w = main.clientWidth;
        box.h = main.clientHeight;
        need();
      },
      activate: front,
      deactivate: () => settle(),
      getState: () => ({ doc: doc ?? null, ...(infoNow() ? { item: infoNow()!.item } : {}), ...(layerId ? { layer: layerId } : {}), tool, values: { ...values }, color, size, square, filled, mirror, alone, grid, ...(view ? { view: { ...view } } : {}) }),
      dispose() {
        settle();
        gone = true;
        rafView.cancelAnimationFrame(raf);
        off();
      },
    };
  },
};

/** The same path with fewer points: those on a straight way that the line between its ends goes over anyway. */
export function fewer(points: Point[]): Point[] {
  const out: Point[] = [], way = (a: Point, b: Point) => ((dx, dy) => (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy) ? `${Math.sign(dx)},${Math.sign(dy)}` : undefined))(b[0] - a[0], b[1] - a[1]);
  for (const p of points) {
    const a = out.at(-2), b = out.at(-1);
    if (b && b[0] === p[0] && b[1] === p[1]) continue;
    if (a && b && way(a, b) !== undefined && way(a, b) === way(b, p)) out.pop();
    out.push(p);
  }
  return out;
}

// ---- The Plugin (plugin.json declares the rest) ----

export const editors = [imageEditor];
export const documentKinds = [imageKind];
export const formats = imageFormats;
export const templates = imageTemplates;

interface At { doc: string; item?: string; layer?: string }
const NAMES: Record<Stroke['tool'], string> = { brush: 'Paint', line: 'Line', rectangle: 'Rectangle', fill: 'Fill' };

export function activate(ctx: PluginContext) {
  const editor = () => {
    if (!live[0]) throw new Error('No Image Editor is open.');
    return live[0];
  };
  /** Change one layer. The kind of the Document may refuse, and says why. */
  const change = ({ doc, item = '', layer }: At, label: string, edit: (l: PictureLayer, size: Size) => Cells) => {
    const p = ctx.data.picture(doc, item), l = p?.layers.find(x => !x.fixed && (layer === undefined || x.id === layer));
    if (!p || !l) return ctx.notify('There is no such picture to paint.', { kind: 'error' }), false;
    try {
      const cells = edit(l, { w: p.width, h: p.height });
      if (cells !== l.cells) ctx.data.paint(doc, item, l.id, cells, p.layers.length > 1 ? `${label} on ${l.name}` : label);
      return true;
    } catch (e) {
      return ctx.notify(`That was not painted: ${why(e).replace(/\.$/, '')}.`, { kind: 'error' }), false;
    }
  };
  const cell = (l: PictureLayer, value: string) => {
    const i = l.values ? l.values.findIndex(v => v.id === value) : (readColor(value) ?? -1);
    if (i < 0) throw new Error(`“${value}” is not ${l.values ? `one of ${l.values.map(v => v.id).join(', ')}` : 'a colour such as #ff8000'}`);
    return i;
  };
  ctx.commands.register<At & Omit<Stroke, 'value'> & { value: string; label?: string }>({
    id: 'image.draw',
    run: ({ doc, item, layer, value, label, ...stroke }) => change({ doc, item, layer }, label ?? NAMES[stroke.tool], (l, size) => draw(l.cells, size, { ...stroke, value: cell(l, value) })),
  });
  ctx.commands.register<At & { at: Point; piece: Packed; values?: string[]; cut?: Rect; mirror?: Mirror }>({
    id: 'image.paste',
    run: ({ at, piece, values, cut, mirror, ...to }) =>
      change(to, cut ? 'Move' : 'Paste', (l, size) => {
        const p = pieceOf(piece), place = l.values && values?.map(v => cell(l, v));
        return paste(l.cells, size, place ? { ...p, cells: p.cells.map(v => place[v] ?? v) } : p, at, { cut, blank: l.blank, skip: leaves(l), mirror });
      }),
  });
  ctx.commands.register<{ doc: string; width?: number; height?: number; x?: number; y?: number }>({
    id: 'image.size',
    run({ doc, width, height, x = 0, y = 0 }) {
      try {
        const now = pixelsOf(ctx.data.get(doc) ?? null), w = width ?? now.w, tall = height ?? now.h;
        if (w === now.w && tall === now.h && !x && !y) return true;
        ctx.data.change(doc, 'Change Size', (d: Json) => sized(d, w, tall, [x, y]));
        return true;
      } catch (e) {
        return ctx.notify(`The size stays as it is: ${why(e)}.`, { kind: 'error' }), false;
      }
    },
  });
  ctx.commands.register<{ tool: Tool }>({ id: 'image.tool', run: a => a.tool in TOOLS && editor().tool(a.tool) });
  ctx.commands.register<{ by: number }>({ id: 'image.brush', run: a => editor().size(a?.by ?? 1) });
  ctx.commands.register<{ how: 'across' | 'down' | 'right' }>({ id: 'image.turn', run: a => editor().turn(a?.how ?? 'across') });
  ctx.commands.register<{ to?: 'fit' | 'in' | 'out' | number }>({ id: 'image.zoom', run: a => editor().zoom(a?.to ?? 'fit') });
}
