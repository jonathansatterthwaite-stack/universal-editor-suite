/**
 * The shell (docs/PLAN.md §5): draws the Layout and turns mouse gestures into layout-core operations.
 * Every change goes through a command (§7.1), so menus and keys are data, and every committed change is
 * one undo step (§7.2).
 */
import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { render } from '@solidjs/web';
import {
  type Area, type Divider, type EdgeRef, type Layout, type LayoutError, type Side, type SplitDir,
  areaAt, createLayout, dividers, isError, joinAreas, moveEdge, rectOf, resolveWindowResize, serialize,
  sharedSide, splitArea, swapAreas, switchEditor, toPx, toPixels, toggleMaximize,
} from '@chimerikal/layout-core';
import { CommandRegistry, DataStore, Keymap, UndoStack, type Command, type KeyBinding, type WhenContext } from '@chimerikal/core';
import type { DocumentKind, EditorContext, EditorType, HistoryService, Json, MenuItemSpec } from '@chimerikal/plugin-api';
import { Instances } from './instances';
import { Menu, type MenuItem } from './menu';
import { createProperties } from './properties';
import { createFiles, type HostFiles } from './files';
import { Rich } from './rich';

export interface ShellOptions {
  editors: EditorType[];
  /** Kinds of Document the Plugins understand (how their Items are described in Properties). */
  documentKinds?: DocumentKind[];
  /** Documents to open at start. */
  documents?: { id?: string; kind: string; name: string; data: Json }[];
  /** Starting layout. Defaults to one Area showing the first editor. */
  layout?: Layout;
  /** Extra key bindings; they win over the defaults. */
  keymap?: KeyBinding[];
  title?: string;
  /** Smallest Area in pixels, before any editor asks for more. */
  minAreaPx?: { w: number; h: number };
  onLayoutChange?: (l: Layout) => void;
}

export interface ShellApi {
  commands: CommandRegistry;
  keymap: Keymap;
  undo: UndoStack;
  /** Documents and their Selections. */
  data: DataStore;
  /** Folders on disk. */
  files: HostFiles;
  /** The current layout, with every editor's state read just now. */
  getLayout(): Layout;
  /** Replace the layout (not an undo step). */
  setLayout(l: Layout): void;
  notify(message: string, opts?: { kind?: 'info' | 'error'; area?: string }): void;
  dispose(): void;
}

type Corner = 'tl' | 'tr' | 'bl' | 'br';
type Overlay =
  | { kind: 'split'; area: string; dir: SplitDir; pos: number; ok: boolean; side: 'start' | 'end'; factor: number }
  | { kind: 'join'; keep: string; remove: string; ok: boolean; side: Side | null }
  | { kind: 'edge'; orient: Divider['orient']; pos: number; from: number; to: number };
interface Toast { id: number; msg: string; kind: 'info' | 'error'; area?: string }

const DEFAULT_KEYS: KeyBinding[] = [
  { key: 'Ctrl+Space', command: 'screen.area.maximize' },
  { key: 'Mod+Z', command: 'screen.undo', when: '!inputFocused' },
  { key: 'Mod+Shift+Z', command: 'screen.redo', when: '!inputFocused' },
  { key: 'Ctrl+Y', command: 'screen.redo', when: '!inputFocused' },
];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isTextInput = (el: Element | null) =>
  !!el && (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'range'].includes(el.type)) || (el as HTMLElement).isContentEditable);
const SIDE_WORD: Record<Side, string> = { left: 'left', right: 'right', top: 'top', bottom: 'bottom' };
const ARROW: Record<Side, string> = { left: '←', right: '→', top: '↑', bottom: '↓' };
const OPPOSITE: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

export function mountShell(root: HTMLElement, opts: ShellOptions): ShellApi {
  const types = new Map(opts.editors.map(t => [t.id, t]));
  const baseMin = opts.minAreaPx ?? { w: 48, h: 30 };
  const undo = new UndoStack(undefined, () => commands.running);
  const kinds = new Map((opts.documentKinds ?? []).map(k => [k.id, k]));
  const store = new DataStore(undo);
  const files = createFiles();
  for (const d of opts.documents ?? []) store.add(d, d.data);
  const keymap = new Keymap(isMac);
  keymap.add(...DEFAULT_KEYS, ...(opts.keymap ?? []));

  // Plain mirrors of reactive state, for event handlers (signal reads lag writes until the next microtask).
  let current: Layout = opts.layout ?? createLayout({ type: opts.editors[0]?.id ?? 'empty' });
  let sizeNow = { w: 0, h: 0 };
  let hoverId: string | undefined;
  let activeId: string | undefined;
  let gestureActive = false;

  const whenContext = (): WhenContext => {
    const a = current.areas[targetArea()];
    return { editor: a?.editor.type, 'area.maximized': !!current.maximized, inputFocused: isTextInput(document.activeElement), gesture: gestureActive };
  };
  const commands = new CommandRegistry(whenContext);
  const targetArea = (id?: string) => (id && current.areas[id] ? id : hoverId && current.areas[hoverId] ? hoverId : activeId && current.areas[activeId] ? activeId : Object.keys(current.areas)[0]!);

  let api!: ShellApi;

  const App = () => {
    const [layout, setLayoutSig] = createSignal<Layout>(current);
    const [size, setSize] = createSignal(sizeNow);
    const [instTick, setInstTick] = createSignal(0);
    const [undoTick, setUndoTick] = createSignal(0);
    const [active, setActive] = createSignal<string | undefined>();
    const [hint, setHint] = createSignal<string | null>(null);
    const [catcher, setCatcher] = createSignal<string | null>(null);
    const [overlay, setOverlay] = createSignal<Overlay | null>(null);
    const [menu, setMenu] = createSignal<{ x: number; y: number; items: MenuItem[]; owner?: string } | null>(null);
    const [toasts, setToasts] = createSignal<Toast[]>([]);
    const [titles, setTitles] = createSignal<Record<string, string>>({});
    let screenEl!: HTMLDivElement;

    const pixels = createMemo(() => toPixels(layout(), size()));
    const areaIds = createMemo(() => Object.keys(layout().areas));
    const lines = createMemo(() => (layout().maximized ? [] : dividers(layout())));

    // ---- editors ----
    const areaOfKey = (key: string) => Object.values(current.areas).find(a => a.editor.key === key)?.id
      ?? (current.maximized && Object.values(current.maximized.saved.areas).find(a => a.editor.key === key)?.id);
    /** Which Document each editor (by key) shows; focusing its Area makes that Document active. */
    const shownDoc = new Map<string, string | undefined>();
    const titleOf = (key: string) => {
      const t = instances.get(key)?.type;
      return (t && types.get(t)?.title) || 'Editor';
    };
    const properties = createProperties(store, () => kinds, msg => notify(msg, { kind: 'error' }), (id, a) => run(id, a), titleOf);
    const activeKey = () => (activeId ? current.areas[activeId]?.editor.key : undefined);
    let menuAnchor: object | undefined;
    let lastClosed: { anchor: object; t: number } | undefined;
    function openMenu(anchor: HTMLElement | { x: number; y: number }, items: MenuItemSpec[]) {
      // A press on the anchor closes its open menu; the click that follows should not reopen it.
      if (lastClosed?.anchor === anchor && performance.now() - lastClosed.t < 400) return;
      const at = anchor instanceof HTMLElement ? (({ left, bottom }) => ({ x: left, y: bottom + 4 }))(anchor.getBoundingClientRect()) : anchor;
      menuAnchor = anchor;
      setMenu({
        ...at,
        items: items.map((it): MenuItem => (it === 'separator' ? 'sep' : 'header' in it ? it : { label: it.label, sub: it.detail, checked: it.checked, disabled: it.disabled, run: it.run })),
      });
    }
    const history: HistoryService = { steps: () => undo.steps(), position: () => undo.position, goTo: n => undo.goTo(n), onChange: f => undo.onChange(f) };
    const makeContext = (key: string): EditorContext => ({
      commands: {
        register: c => commands.register({ id: c.id, title: c.title, module: titleOf(key), when: c.when, run: (a: unknown) => c.run(a as never) }),
        run: (id, a) => commands.run(id, a).ran,
      },
      notify: (m, o) => notify(m, { kind: o?.kind, area: o?.area ? areaOfKey(key) || undefined : undefined }),
      data: {
        documents: () => store.documents(),
        info: d => store.info(d),
        get: d => store.get(d),
        add: (d, v) => store.add(d, v),
        change: (d, label, edit) => store.change(d, label, edit),
        set: (d, p, v, label) => void run('data.set', { doc: d, path: p, value: v, ...(label ? { label } : {}) }),
        reload: (d, v) => store.reload(d, v),
        selection: d => store.selection(d),
        select: (d, items, act) => store.select(d, items, act),
        active: () => store.active(),
        show: d => {
          shownDoc.set(key, d);
          if (d && (activeKey() === key || !store.active())) store.setActive(d);
        },
        onChange: f => store.onChange(f),
      },
      properties: { mount: properties.mount, resolve: properties.resolve, contribute: p => properties.contribute(key, p) },
      history,
      files,
      menu: { open: openMenu },
      area: {
        get id() {
          return areaOfKey(key) || '';
        },
        setTitle: t => setTitles(ts => ({ ...ts, [key]: t })),
      },
    });
    const instances = new Instances(() => types, makeContext, () => setInstTick(t => t + 1));
    const refsOf = (l: Layout) => {
      const refs = Object.values(l.areas).map(a => a.editor);
      if (l.maximized) refs.push(...Object.values(l.maximized.saved.areas).map(a => a.editor).filter(r => !refs.some(x => x.key === r.key)));
      return refs;
    };

    // ---- layout state ----
    // One Minimum size rule for every Area: the shell's floor, raised by the Editor type's own minimum.
    const minPx = (a: Area) => {
      const t = types.get(a.editor.type)?.minSize;
      return { w: Math.max(baseMin.w, t?.w ?? 0), h: Math.max(baseMin.h, t?.h ?? 0) };
    };
    const minFor = (a: Area) => {
      const m = minPx(a);
      return { w: m.w / Math.max(sizeNow.w, 1), h: m.h / Math.max(sizeNow.h, 1) };
    };
    const fit = (l: Layout) => (sizeNow.w > 0 ? resolveWindowResize(l, sizeNow, minPx) : l);
    function show(l: Layout) {
      current = l;
      instances.sync(refsOf(l));
      setLayoutSig(l);
      setInstTick(t => t + 1);
      opts.onLayoutChange?.(l);
    }
    /** The layout with every live editor's state read into it. */
    function capture(l: Layout): Layout {
      const c = structuredClone(l);
      const put = (x: Layout) => {
        for (const a of Object.values(x.areas)) {
          const s = instances.stateOf(a.editor.key);
          if (s !== undefined) a.editor.state = s;
        }
        if (x.maximized) put(x.maximized.saved);
      };
      put(c);
      return c;
    }
    /** One undoable change. */
    function commit(label: string, op: (l: Layout) => Layout | LayoutError): boolean {
      const base = capture(current);
      const next = op(base);
      if (isError(next)) {
        notify(next.message, { kind: 'error' });
        return false;
      }
      if (next === base) return false;
      const after = fit(next);
      show(after);
      undo.push({ label, undo: () => show(fit(base)), redo: () => show(fit(after)) });
      return true;
    }

    // ---- notifications (§7.5) ----
    let toastId = 0;
    function notify(msg: string, o: { kind?: 'info' | 'error'; area?: string } = {}) {
      const t: Toast = { id: ++toastId, msg, kind: o.kind ?? 'info', area: o.area };
      setToasts(ts => {
        const same = ts.filter(x => x.area === t.area);
        const drop = new Set(same.slice(0, Math.max(0, same.length - 2)).map(x => x.id));
        return [...ts.filter(x => !drop.has(x.id)), t];
      });
      setTimeout(() => setToasts(ts => ts.filter(x => x.id !== t.id)), 3200);
    }

    // ---- commands ----
    const run = (id: string, args?: unknown) => commands.run(id, args).ran;
    const command = <A,>(c: Omit<Command<A>, 'module'>) => commands.register<A>({ ...c, module: 'Shell' });
    command<{ doc: string; path: string; value: Json; label?: string }>({
      id: 'data.set', title: 'Set Value', run: a => store.set(a.doc, a.path, a.value, a.label),
    });
    command<{ doc: string; name: string }>({ id: 'data.rename', title: 'Rename Document', run: a => store.rename(a.doc, a.name) });
    // A command that works out its Area from the pointer or focus runs itself again with the Area named, so the
    // call in the Undo History says everything.
    command<{ area?: string; dir?: SplitDir; factor?: number; side?: 'start' | 'end' }>({
      id: 'screen.area.split', title: 'Split Area',
      run: a =>
        a?.area && a.dir && a.factor !== undefined
          ? commit('Split Area', l => splitArea(l, a.area!, a.dir!, a.factor!, { side: a.side, min: minFor }))
          : run('screen.area.split', { area: targetArea(a?.area), dir: a?.dir ?? 'vertical', factor: a?.factor ?? 0.5, ...(a?.side ? { side: a.side } : {}) }),
    });
    command<{ dir: SplitDir }>({
      id: 'screen.area.split.interactive', title: 'Split Area (pick the place)', when: '!area.maximized',
      run: a => pickSplit(a?.dir ?? 'vertical'),
    });
    command<{ keep: string; remove: string }>({
      id: 'screen.area.join', title: 'Join Areas', run: a => commit('Join Areas', l => joinAreas(l, a.keep, a.remove)),
    });
    command<{ a: string; b: string }>({
      id: 'screen.area.swap', title: 'Swap Areas', run: a => commit('Swap Areas', l => swapAreas(l, a.a, a.b)),
    });
    command<{ edge: EdgeRef; delta: number }>({
      id: 'screen.divider.move', title: 'Resize', run: a => commit('Resize', l => moveEdge(l, a.edge, a.delta, { min: minFor })),
    });
    command<{ area?: string }>({
      id: 'screen.area.maximize', title: 'Toggle Maximize Area',
      run: a => {
        const area = current.maximized?.area ?? targetArea(a?.area);
        return a?.area === area ? commit(current.maximized ? 'Restore Area' : 'Maximize Area', l => toggleMaximize(l, area)) : run('screen.area.maximize', { area });
      },
    });
    command<{ area?: string; type: string }>({
      id: 'screen.area.editor', title: 'Change Editor Type', run: a => (a.area ? commit('Change Editor', l => switchEditor(l, a.area!, a.type)) : run('screen.area.editor', { area: targetArea(), type: a.type })),
    });
    command({ id: 'screen.undo', title: 'Undo', run: () => undo.undo() });
    command({ id: 'screen.redo', title: 'Redo', run: () => undo.redo() });

    // ---- gestures ----
    let endGesture: (() => void) | null = null;
    function gesture(h: { hint: string; cursor: string; move(e: PointerEvent): void; up(e: PointerEvent): void; cancel(): void }) {
      endGesture?.();
      gestureActive = true;
      setHint(h.hint);
      setCatcher(h.cursor);
      setMenu(null);
      const finish = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointerdown', onDown, true);
        window.removeEventListener('keydown', onKey, true);
        gestureActive = false;
        endGesture = null;
        setHint(null);
        setCatcher(null);
        setOverlay(null);
      };
      const cancel = () => {
        finish();
        h.cancel();
      };
      const onMove = (e: PointerEvent) => h.move(e);
      const onUp = (e: PointerEvent) => {
        if (e.button !== 0) return;
        finish();
        h.up(e);
      };
      const onDown = (e: PointerEvent) => {
        if (e.button !== 2) return;
        e.preventDefault();
        window.addEventListener('contextmenu', ev => ev.preventDefault(), { once: true, capture: true });
        cancel();
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        cancel();
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointerdown', onDown, true);
      window.addEventListener('keydown', onKey, true);
      endGesture = cancel;
    }
    const norm = (e: { clientX: number; clientY: number }) => {
      const b = screenEl.getBoundingClientRect();
      return { x: (e.clientX - b.left) / Math.max(sizeNow.w, 1), y: (e.clientY - b.top) / Math.max(sizeNow.h, 1) };
    };

    /** Drag an edge: preview from the starting layout every move, commit one step on release. */
    function startEdgeDrag(e: PointerEvent, d: Divider) {
      if (e.button !== 0) return;
      e.preventDefault();
      const L0 = current;
      const vertical = d.orient === 'vertical';
      const start = vertical ? e.clientX : e.clientY;
      let delta = 0;
      setOverlay({ kind: 'edge', orient: d.orient, pos: d.pos, from: d.from, to: d.to });
      gesture({
        hint: 'Drag to resize · <b>Ctrl</b> snaps to 5% · <b>Esc</b> cancels',
        cursor: vertical ? 'col-resize' : 'row-resize',
        move(ev) {
          delta = ((vertical ? ev.clientX : ev.clientY) - start) / Math.max(vertical ? sizeNow.w : sizeNow.h, 1);
          if (ev.ctrlKey) delta = Math.round((d.pos + delta) / 0.05) * 0.05 - d.pos;
          const next = moveEdge(L0, d.edge, delta, { min: minFor });
          if (isError(next)) return;
          current = next;
          setLayoutSig(next);
          const v = next.verts[d.verts[0]!];
          setOverlay({ kind: 'edge', orient: d.orient, pos: v ? (vertical ? v.x : v.y) : d.pos + delta, from: d.from, to: d.to });
        },
        up() {
          current = L0;
          setLayoutSig(L0);
          if (delta) run('screen.divider.move', { edge: d.edge, delta });
        },
        cancel() {
          current = L0;
          setLayoutSig(L0);
        },
      });
    }

    /** Drag from a corner: inwards splits, into a neighbour that shares a full edge joins. */
    function startCorner(e: PointerEvent, id: string, corner: Corner) {
      if (e.button !== 0 || current.maximized) return;
      e.preventDefault();
      e.stopPropagation();
      const L0 = current;
      const r = rectOf(L0, L0.areas[id]!);
      const sx = e.clientX, sy = e.clientY;
      let mode: Overlay | null = null;
      gesture({
        hint: 'Drag inwards to <b>split</b>, into a neighbour to <b>join</b> · <b>Esc</b> cancels',
        cursor: 'crosshair',
        move(ev) {
          const dx = ev.clientX - sx, dy = ev.clientY - sy;
          if (!mode && Math.hypot(dx, dy) < 6) return;
          const p = norm(ev);
          const over = areaAt(L0, clamp(p.x, 0, 1), clamp(p.y, 0, 1));
          if (!over || over === id) {
            const dir: SplitDir = Math.abs(dx) >= Math.abs(dy) ? 'vertical' : 'horizontal';
            const vertical = dir === 'vertical';
            const lo = vertical ? r.x0 : r.y0, hi = vertical ? r.x1 : r.y1;
            const factor = clamp(((vertical ? p.x : p.y) - lo) / (hi - lo), 0, 1);
            // The new Area is the part holding the corner the drag started from.
            const side = (vertical ? corner[1] === 'l' : corner[0] === 't') ? 'start' : 'end';
            const ok = !isError(splitArea(L0, id, dir, factor, { side, min: minFor }));
            mode = { kind: 'split', area: id, dir, pos: lo + factor * (hi - lo), ok, side, factor };
            setHint(ok ? `${vertical ? 'Vertical' : 'Horizontal'} split · release to split · <b>Esc</b> cancels` : 'Too small to split there');
          } else {
            const side = sharedSide(L0, id, over);
            mode = { kind: 'join', keep: id, remove: over, ok: !!side, side };
            setHint(side ? 'Release to <b>join</b>: the marked Area is removed · <b>Esc</b> cancels' : 'Can’t join: the Areas must share a full edge');
          }
          setOverlay(mode);
        },
        up() {
          if (!mode) return;
          if (mode.kind === 'split') {
            if (mode.ok) run('screen.area.split', { area: mode.area, dir: mode.dir, factor: mode.factor, side: mode.side });
            else notify('The Area is too small to split there.', { kind: 'error' });
          } else if (mode.kind === 'join') {
            if (mode.ok) run('screen.area.join', { keep: mode.keep, remove: mode.remove });
            else notify('Can’t join: <b>the Areas must share a full edge</b>.', { kind: 'error' });
          }
        },
        cancel() {},
      });
    }

    /** Vertical/Horizontal Split from a menu: the split line follows the pointer; click to split. */
    function pickSplit(dir: SplitDir) {
      const vertical = dir === 'vertical';
      const at = (ev: PointerEvent): Overlay | null => {
        const p = norm(ev);
        const id = areaAt(current, clamp(p.x, 0, 1), clamp(p.y, 0, 1));
        if (!id) return null;
        const r = rectOf(current, current.areas[id]!);
        const lo = vertical ? r.x0 : r.y0, hi = vertical ? r.x1 : r.y1;
        const factor = clamp(((vertical ? p.x : p.y) - lo) / (hi - lo), 0, 1);
        const ok = !isError(splitArea(current, id, dir, factor, { min: minFor }));
        return { kind: 'split', area: id, dir, pos: lo + factor * (hi - lo), ok, side: 'end', factor };
      };
      gesture({
        hint: `Click where to split (${vertical ? 'vertical' : 'horizontal'}) · <b>Esc</b> cancels`,
        cursor: vertical ? 'col-resize' : 'row-resize',
        move: ev => setOverlay(at(ev)),
        up(ev) {
          const m = at(ev);
          if (m?.kind !== 'split') return;
          if (m.ok) run('screen.area.split', { area: m.area, dir, factor: m.factor });
          else notify('The Area is too small to split there.', { kind: 'error' });
        },
        cancel() {},
      });
    }

    // ---- menus ----
    const typeTitle = (type: string) => types.get(type)?.title ?? type;
    function edgeMenu(e: MouseEvent, d: Divider) {
      e.preventDefault();
      const p = norm(e);
      const vertical = d.orient === 'vertical';
      const off = 3 / Math.max(vertical ? sizeNow.w : sizeNow.h, 1);
      const A = vertical ? areaAt(current, d.pos - off, p.y) : areaAt(current, p.x, d.pos - off);
      const B = vertical ? areaAt(current, d.pos + off, p.y) : areaAt(current, p.x, d.pos + off);
      const [sa, sb] = vertical ? ['left', 'right'] : ['top', 'bottom'];
      const name = (id?: string) => (id ? typeTitle(current.areas[id]!.editor.type) : '');
      const canJoin = !!(A && B && sharedSide(current, A, B));
      const items: MenuItem[] = [
        { header: 'Area' },
        { label: 'Vertical Split', run: () => run('screen.area.split.interactive', { dir: 'vertical' }) },
        { label: 'Horizontal Split', run: () => run('screen.area.split.interactive', { dir: 'horizontal' }) },
        'sep',
        ...(canJoin
          ? ([
              { label: `Join Areas, keep ${sa}`, sub: name(A), run: () => run('screen.area.join', { keep: A, remove: B }) },
              { label: `Join Areas, keep ${sb}`, sub: name(B), run: () => run('screen.area.join', { keep: B, remove: A }) },
            ] as MenuItem[])
          : [{ label: 'Join Areas', sub: 'the Areas must share a full edge', disabled: true }]),
        { label: 'Swap Areas', disabled: !(A && B), run: () => run('screen.area.swap', { a: A, b: B }) },
      ];
      setMenu({ x: e.clientX, y: e.clientY, items });
    }
    function editorMenu(id: string, el: HTMLElement) {
      if (menu()?.owner === id) return setMenu(null);
      const b = el.getBoundingClientRect();
      const cur = current.areas[id]?.editor.type;
      const items: MenuItem[] = [
        { header: 'Editor type' },
        ...[...types.values()].map(t => ({ label: t.title, checked: t.id === cur, run: () => run('screen.area.editor', { area: id, type: t.id }) })),
      ];
      setMenu({ x: b.left, y: b.bottom + 4, items, owner: id });
    }

    // ---- keys, sizing, lifecycle ----
    onSettled(() => {
      const measure = () => {
        sizeNow = { w: screenEl.clientWidth, h: screenEl.clientHeight };
        setSize(sizeNow);
        const fitted = fit(current);
        if (serialize(fitted) !== serialize(current)) show(fitted);
      };
      const ro = new ResizeObserver(measure);
      ro.observe(screenEl);
      sizeNow = { w: screenEl.clientWidth, h: screenEl.clientHeight };
      setSize(sizeNow);
      show(fit(current));
      const offUndo = undo.onChange(() => setUndoTick(t => t + 1));
      const onKey = (e: KeyboardEvent) => {
        if (gestureActive || e.defaultPrevented) return;
        const b = keymap.match(e, whenContext(), b => commands.enabled(b.command));
        if (!b) return;
        e.preventDefault();
        run(b.command, b.args);
      };
      window.addEventListener('keydown', onKey);
      return () => {
        ro.disconnect();
        offUndo();
        window.removeEventListener('keydown', onKey);
        endGesture?.();
        instances.disposeAll();
      };
    });

    api = {
      commands, keymap, undo, data: store, files,
      getLayout: () => capture(current),
      setLayout: l => show(fit(l)),
      notify,
      dispose: () => {},
    };

    // ---- views ----
    const px = (n: number, total: number) => toPx(n, total) + 'px';
    const AreaFrame = (p: { id: string }) => {
      const area = createMemo(() => layout().areas[p.id]);
      const rect = createMemo(() => pixels()[p.id]);
      const key = createMemo(() => area()?.editor.key);
      const inst = createMemo(() => (instTick(), instances.get(key())));
      const status = createMemo(() => (instTick(), instances.get(key())?.status));
      let hslot!: HTMLDivElement, body!: HTMLDivElement;
      createEffect(
        () => inst(),
        i => {
          const r = i?.regions;
          hslot.replaceChildren(...(r?.header ? [r.header] : []));
          body.replaceChildren(...[r?.toolbar, r?.main].filter((x): x is HTMLElement => !!x));
        },
      );
      const focus = (el: HTMLElement) =>
        el.addEventListener('pointerdown', () => {
          if (activeId === p.id) return;
          const old = activeId && current.areas[activeId]?.editor.key;
          activeId = p.id;
          setActive(p.id);
          instances.call(old || undefined, 'deactivate');
          const key = current.areas[p.id]?.editor.key;
          instances.call(key, 'activate');
          if (key) properties.focus(key);
          const doc = key && shownDoc.get(key);
          if (doc) store.setActive(doc);
        }, true);
      return (
        <div
          class={['ck-area', { active: active() === p.id }]}
          data-area={p.id}
          ref={focus}
          onPointerEnter={() => (hoverId = p.id)}
          style={{ left: (rect()?.x ?? 0) + 1 + 'px', top: (rect()?.y ?? 0) + 1 + 'px', width: Math.max(0, (rect()?.w ?? 0) - 2) + 'px', height: Math.max(0, (rect()?.h ?? 0) - 2) + 'px' }}
        >
          <div class="ck-area-header">
            <button
              type="button"
              class={['editor-type-btn', { warn: status() !== 'ok', open: menu()?.owner === p.id }]}
              title="Editor type"
              onClick={e => editorMenu(p.id, e.currentTarget)}
            >
              {typeTitle(area()?.editor.type ?? '')}
              <span class="chev">▾</span>
            </button>
            <Show when={titles()[key() ?? '']}>{t => <span class="ck-area-title">{t()}</span>}</Show>
            <div class="ck-hslot" ref={hslot} />
            <button
              type="button"
              class={['hbtn', { on: !!layout().maximized }]}
              title={layout().maximized ? 'Restore (Ctrl+Space)' : 'Maximize (Ctrl+Space)'}
              onClick={() => run('screen.area.maximize', { area: p.id })}
            >
              {layout().maximized ? '⤡' : '⤢'}
            </button>
          </div>
          <div class="ck-area-body" ref={body} />
          <div class="ck-toasts">
            <For each={toasts().filter(t => t.area === p.id)}>
              {t => <div class={['ck-toast', { err: t.kind === 'error' }]} role={t.kind === 'error' ? 'alert' : 'status'}><Rich text={t.msg} /></div>}
            </For>
          </div>
          <Show when={!layout().maximized}>
            <For each={['tl', 'tr', 'bl', 'br'] as Corner[]}>
              {c => <div class={['ck-corner', c]} title="Drag to split or join" onPointerDown={e => startCorner(e, p.id, c)} />}
            </For>
          </Show>
        </div>
      );
    };

    const OverlayView = () => (
      <Show when={overlay()}>
        {o => {
          const box = (id: string) => pixels()[id];
          return (
            <div class="ck-overlay">
              <Show when={o().kind === 'split' && (o() as Extract<Overlay, { kind: 'split' }>)}>
                {s => {
                  const geo = createMemo(() => {
                    const r = rectOf(layout(), layout().areas[s().area]!);
                    const sz = size();
                    const v = s().dir === 'vertical';
                    const at = toPx(s().pos, v ? sz.w : sz.h);
                    const line = v
                      ? { left: at - 1 + 'px', top: px(r.y0, sz.h), width: '2px', height: toPx(r.y1, sz.h) - toPx(r.y0, sz.h) + 'px' }
                      : { left: px(r.x0, sz.w), top: at - 1 + 'px', width: toPx(r.x1, sz.w) - toPx(r.x0, sz.w) + 'px', height: '2px' };
                    const newPart = v
                      ? s().side === 'start' ? { x0: r.x0, x1: s().pos, y0: r.y0, y1: r.y1 } : { x0: s().pos, x1: r.x1, y0: r.y0, y1: r.y1 }
                      : s().side === 'start' ? { x0: r.x0, x1: r.x1, y0: r.y0, y1: s().pos } : { x0: r.x0, x1: r.x1, y0: s().pos, y1: r.y1 };
                    const shade = { left: px(newPart.x0, sz.w), top: px(newPart.y0, sz.h), width: toPx(newPart.x1, sz.w) - toPx(newPart.x0, sz.w) + 'px', height: toPx(newPart.y1, sz.h) - toPx(newPart.y0, sz.h) + 'px' };
                    return { line, shade };
                  });
                  return (
                    <>
                      <div class={['ck-ov-shade', { bad: !s().ok }]} style={geo().shade} />
                      <div class={['ck-ov-line', { bad: !s().ok }]} style={geo().line} />
                    </>
                  );
                }}
              </Show>
              <Show when={o().kind === 'join' && (o() as Extract<Overlay, { kind: 'join' }>)}>
                {j => (
                  <div
                    class={['ck-ov-join', { bad: !j().ok }]}
                    style={{ left: (box(j().remove)?.x ?? 0) + 1 + 'px', top: (box(j().remove)?.y ?? 0) + 1 + 'px', width: (box(j().remove)?.w ?? 0) - 2 + 'px', height: (box(j().remove)?.h ?? 0) - 2 + 'px' }}
                  >
                    <span class="ck-ov-arrow">{j().ok && j().side ? ARROW[j().side!] : '✕'}</span>
                    <span class="ck-ov-label">{j().ok ? `Release to join: this Area is removed and its ${SIDE_WORD[OPPOSITE[j().side!]]} neighbour grows over it` : 'Can’t join: the Areas must share a full edge'}</span>
                  </div>
                )}
              </Show>
              <Show when={o().kind === 'edge' && (o() as Extract<Overlay, { kind: 'edge' }>)}>
                {d => {
                  const st = createMemo(() => {
                    const sz = size();
                    return d().orient === 'vertical'
                      ? { left: toPx(d().pos, sz.w) - 1 + 'px', top: px(d().from, sz.h), width: '2px', height: toPx(d().to, sz.h) - toPx(d().from, sz.h) + 'px' }
                      : { left: px(d().from, sz.w), top: toPx(d().pos, sz.h) - 1 + 'px', width: toPx(d().to, sz.w) - toPx(d().from, sz.w) + 'px', height: '2px' };
                  });
                  return <div class="ck-ov-line" style={st()} />;
                }}
              </Show>
            </div>
          );
        }}
      </Show>
    );

    const undoLabel = createMemo(() => (undoTick(), undo.labels.done.at(-1)));
    const redoLabel = createMemo(() => (undoTick(), undo.labels.undone[0]));

    return (
      <div class="ck-app" onContextMenu={e => menu() && e.preventDefault()}>
        <div class="ck-topbar">
          <span class="ck-logo">◧</span>
          <span class="ck-apptitle">{opts.title ?? 'Chimerikal'}</span>
          <span class="ck-spacer" />
          <button type="button" class="ck-tbtn" disabled={!undoLabel()} title={undoLabel() ? `Undo ${undoLabel()} (Ctrl+Z)` : 'Nothing to undo'} onClick={() => run('screen.undo')}>↶ Undo</button>
          <button type="button" class="ck-tbtn" disabled={!redoLabel()} title={redoLabel() ? `Redo ${redoLabel()} (Ctrl+Shift+Z)` : 'Nothing to redo'} onClick={() => run('screen.redo')}>↷ Redo</button>
        </div>
        <div class="ck-screen" ref={screenEl}>
          <For each={areaIds()}>{id => <AreaFrame id={id} />}</For>
          <For each={lines()} keyed={false}>
            {d => (
              <div
                class={['ck-divider', d().orient]}
                style={
                  d().orient === 'vertical'
                    ? { left: toPx(d().pos, size().w) - 4 + 'px', top: px(d().from, size().h), width: '8px', height: toPx(d().to, size().h) - toPx(d().from, size().h) + 'px' }
                    : { left: px(d().from, size().w), top: toPx(d().pos, size().h) - 4 + 'px', width: toPx(d().to, size().w) - toPx(d().from, size().w) + 'px', height: '8px' }
                }
                onPointerDown={e => startEdgeDrag(e, d())}
                onContextMenu={e => edgeMenu(e, d())}
              />
            )}
          </For>
          <OverlayView />
          <Show when={catcher()}>{c => <div class="ck-catcher" style={{ cursor: c() }} />}</Show>
        </div>
        <div class="ck-statusbar">
          <span class="ck-hint">
            <Rich text={hint() ?? 'Drag an edge to resize · Drag a corner to split or join · Right-click an edge for more · <b>Ctrl+Space</b> maximize'} />
          </span>
          <For each={toasts().filter(t => !t.area)}>
            {t => <span class={['ck-stoast', { err: t.kind === 'error' }]} role={t.kind === 'error' ? 'alert' : 'status'}><Rich text={t.msg} /></span>}
          </For>
          <span class="ck-status-right">
            {areaIds().length} {areaIds().length === 1 ? 'Area' : 'Areas'}
            <Show when={undoLabel()}>{l => <span> · Undo: {l()}</span>}</Show>
          </span>
        </div>
        <Show when={menu()}>
          {m => (
            <Menu
              x={m().x}
              y={m().y}
              items={m().items}
              onClose={() => {
                if (menuAnchor) lastClosed = { anchor: menuAnchor, t: performance.now() };
                menuAnchor = undefined;
                setMenu(null);
              }}
            />
          )}
        </Show>
      </div>
    );
  };

  const disposeRender = render(() => <App />, root);
  if (!api) throw new Error('The shell did not start.');
  return {
    ...api,
    dispose() {
      disposeRender();
    },
  };
}
