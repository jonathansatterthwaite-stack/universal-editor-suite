/**
 * The shell (docs/PLAN.md §5): draws the Layout and turns mouse gestures into layout-core operations.
 * Every change goes through a command (§7.1), so menus and keys are data, and every committed change is
 * one undo step (§7.2).
 *
 * The app can have several windows (Blender's Window > New Window and New Main Window). They share the Documents,
 * the Undo history, the Commands, Properties and the menus; each window has its own Layout and editors.
 */
import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { render } from '@solidjs/web';
import {
  type Area, type Divider, type EdgeRef, type Layout, type LayoutError, type Side, type SplitDir,
  areaAt, createLayout, dividers, isError, joinAreas, moveEdge, rectOf, resolveWindowResize, serialize,
  sharedSide, splitArea, swapAreas, switchEditor, toPx, toPixels, toggleMaximize,
} from '@chimerikal/layout-core';
import { CommandRegistry, DataStore, Keymap, PluginRegistry, Settings, UndoStack, type Command, type KeyBinding, type StoredPrefs, type WhenContext } from '@chimerikal/core';
import { API_VERSION, type DataService, type EditorContext, type HistoryService, type Json, type MenuEntry, type MenuItemSpec, type MenusService, type Plugin, type SettingSpec, type TopBarMenu } from '@chimerikal/plugin-api';
import { Instances, type EditorSource } from './instances';
import { Menu, type MenuItem } from './menu';
import { createProperties } from './properties';
import { createFiles, type HostFiles } from './files';
import { Rich } from './rich';
import { openPopup } from './windows';

export interface ShellOptions {
  /** The Plugins: their manifests are read now, their code is loaded when first needed. */
  plugins: Plugin[];
  /** Where the user's Preferences are kept. Defaults to the browser's local storage. */
  preferences?: { load(): unknown; save(p: StoredPrefs): void };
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
  /** Items in the top bar's menus. */
  menus: MenusService;
  /** The Plugins, and their Editor types and Document kinds. */
  plugins: PluginRegistry;
  /** The user's Preferences. */
  settings: Settings;
  /** The first window's layout, with every editor's state read just now. */
  getLayout(): Layout;
  /** Replace the first window's layout (not an undo step). */
  setLayout(l: Layout): void;
  /** The open windows, the first one first. */
  windows(): { id: string; main: boolean; parent?: string; layout: Layout }[];
  /** Open a web page from the window the user is working in (such as a Help link). */
  openUrl(url: string): void;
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

/** The app's own settings, shown first in Preferences. */
const APP_SETTINGS: Record<string, SettingSpec> = {
  'app.reducedMotion': {
    type: 'choice', default: 'system', title: 'Reduced Motion',
    description: 'Turn off movement in every editor. System follows the operating system’s setting.',
    options: [{ value: 'system', label: 'Same as system' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  'app.undoSteps': { type: 'number', default: 200, title: 'Undo Steps', description: 'How many steps Undo keeps.', min: 10, max: 1000, step: 10 },
};
/** The editor that shows Preferences (Edit > Preferences…), in a window of its own as in Blender. */
const PREFERENCES_EDITOR = 'properties';

/** Preferences in the browser's local storage, until the desktop app keeps them in its app-data folder (§7.3). */
const localPrefs = (): NonNullable<ShellOptions['preferences']> => ({
  load() {
    try {
      return JSON.parse(localStorage.getItem('chimerikal.preferences') ?? 'null');
    } catch {
      return null;
    }
  },
  save(p) {
    try {
      localStorage.setItem('chimerikal.preferences', JSON.stringify(p));
    } catch {}
  },
});

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// By tag name, not instanceof: an element in another window may come from that window's classes.
const isTextInput = (el: Element | null) =>
  !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'range'].includes((el as HTMLInputElement).type)) || (el as HTMLElement).isContentEditable);
const TOP_MENUS: { id: TopBarMenu; label: string }[] = [
  { id: 'file', label: 'File' },
  { id: 'edit', label: 'Edit' },
  { id: 'view', label: 'View' },
  { id: 'window', label: 'Window' },
  { id: 'help', label: 'Help' },
];

/** One window of the app: its own Layout and editors. */
interface Win {
  id: string;
  /** A main window has the top bar. A child window has not, and closes with the main window it came from. */
  main: boolean;
  first: boolean;
  parent?: string;
  view: Window;
  readonly closed: boolean;
  when(): WhenContext;
  /** Editor types running in this window. */
  openTypes(): string[];
  titleOf(key: string): string;
  size(): { w: number; h: number };
  current(): Layout;
  capture(): Layout;
  setLayout(l: Layout): void;
  commit(label: string, op: (l: Layout) => Layout | LayoutError): boolean;
  minFor(a: Area): { w: number; h: number };
  targetArea(id?: string): string;
  pickSplit(dir: SplitDir): void;
  notify(msg: string, o?: { kind?: 'info' | 'error'; area?: string }): void;
  popup(anchor: HTMLElement | { x: number; y: number }, items: MenuItem[]): void;
  barButton(menu: TopBarMenu): HTMLElement | undefined;
  statusBar(): boolean;
  setStatusBar(on: boolean): void;
  /** Close Window: refused for the first window, which holds the app. */
  close(): void;
  /** Take the window down, whichever it is. */
  dispose(): void;
}

const SIDE_WORD: Record<Side, string> = { left: 'left', right: 'right', top: 'top', bottom: 'bottom' };
const ARROW: Record<Side, string> = { left: '←', right: '→', top: '↑', bottom: '↓' };
const OPPOSITE: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

export function mountShell(root: HTMLElement, opts: ShellOptions): ShellApi {
  const baseMin = opts.minAreaPx ?? { w: 48, h: 30 };
  const undo = new UndoStack(undefined, () => commands.running);
  const store = new DataStore(undo);
  const files = createFiles(() => activeWin?.view ?? window);
  for (const d of opts.documents ?? []) store.add(d, d.data);
  const keymap = new Keymap(isMac);
  keymap.add(...DEFAULT_KEYS, ...(opts.keymap ?? []));
  const prefs = opts.preferences ?? localPrefs();
  const settings = new Settings(prefs.load(), p => prefs.save(p));
  const appTitle = opts.title ?? 'Chimerikal';

  // ---- windows ----
  const wins = new Map<string, Win>();
  let first!: Win;
  let activeWin!: Win;
  let winSeq = 0;
  const focusWindow = (w: Win) => (activeWin = w);

  const whenContext = (): WhenContext => {
    const c: WhenContext = { ...(activeWin ? activeWin.when() : {}), 'undo.can': undo.labels.done.length > 0, 'redo.can': undo.labels.undone.length > 0 };
    // `open.outliner`: an Outliner is running in some window. Commands that act on an open editor use it.
    for (const w of wins.values()) for (const t of w.openTypes()) c[`open.${t}`] = true;
    return c;
  };
  const commands = new CommandRegistry(whenContext);
  const run = (id: string, args?: unknown) => commands.run(id, args).ran;
  /** Editors are known to the app by window and key, since each window numbers its editors from 1. */
  const ownerOf = (w: string, key: string) => `${w}/${key}`;
  const properties = createProperties(store, () => registry.kinds(), settings, msg => activeWin.notify(msg, { kind: 'error' }), (id, a) => run(id, a), owner => {
    const i = owner.indexOf('/');
    return wins.get(owner.slice(0, i))?.titleOf(owner.slice(i + 1)) ?? 'Editor';
  });
  const history: HistoryService = { steps: () => undo.steps(), position: () => undo.position, goTo: n => undo.goTo(n), onChange: f => undo.onChange(f) };
  /** Documents for editors and Plugins (an editor adds `show`). */
  const dataApi: Omit<DataService, 'show'> = {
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
    onChange: f => store.onChange(f),
  };

  // ---- menus ----
  const entries: MenuEntry[] = [];
  const menus: MenusService = {
    add(e) {
      entries.push(e);
      return () => {
        const i = entries.indexOf(e);
        if (i >= 0) entries.splice(i, 1);
      };
    },
  };
  /** A menu's items now: only Commands that exist, once each, sorted, with separators between groups. */
  function menuItems(menu: TopBarMenu): MenuItem[] {
    const seen = new Set<string>();
    const list = entries
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => {
        const k = e.command + JSON.stringify(e.args ?? null);
        if (e.menu !== menu || !commands.get(e.command) || seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .sort((x, y) => (x.e.order ?? 50) - (y.e.order ?? 50) || x.i - y.i)
      .map(x => x.e);
    const out: MenuItem[] = [];
    let group: string | undefined;
    for (const e of list) {
      if (out.length && (e.group ?? '') !== group) out.push('sep');
      group = e.group ?? '';
      const keys = keymap.chordsFor(e.command)[0];
      out.push({
        label: e.label ?? commands.get(e.command)!.title,
        ...(keys ? { keys } : {}),
        checked: e.checked?.(),
        disabled: !commands.enabled(e.command),
        run: () => void run(e.command, e.args === undefined ? undefined : structuredClone(e.args)),
      });
    }
    if (!out.length) out.push({ label: 'Nothing here yet', disabled: true });
    return out;
  }

  // ---- commands ----
  // Layout Commands act on one window. With more than one open, a call names it, so the Undo History says which.
  const command = <A,>(c: Omit<Command<A>, 'module'>) => commands.register<A>({ ...c, module: 'Shell' });
  /** The window a call is for: the one it names, else the one used last. Undefined, with a message, if it is closed. */
  const winOf = (a?: { window?: string }) => {
    if (!a?.window) return activeWin;
    const w = wins.get(a.window);
    if (!w) activeWin.notify(`Window “${a.window}” is not open.`, { kind: 'error' });
    return w;
  };
  const named = (a?: { window?: string }) => wins.size < 2 || !!a?.window;
  const withWin = <A extends object,>(w: Win, a: A) => (wins.size > 1 ? { ...a, window: w.id } : a);
  type W = { window?: string };
  command<{ doc: string; path: string; value: Json; label?: string }>({
    id: 'data.set', title: 'Set Value', run: a => store.set(a.doc, a.path, a.value, a.label),
  });
  command<{ doc: string; name: string }>({ id: 'data.rename', title: 'Rename Document', run: a => store.rename(a.doc, a.name) });
  // A command that works out its Area from the pointer or focus runs itself again with the Area named, so the
  // call in the Undo History says everything.
  command<W & { area?: string; dir?: SplitDir; factor?: number; side?: 'start' | 'end' }>({
    id: 'screen.area.split', title: 'Split Area',
    run: a => {
      const w = winOf(a);
      if (!w) return false;
      return a?.area && a.dir && a.factor !== undefined && named(a)
        ? w.commit('Split Area', l => splitArea(l, a.area!, a.dir!, a.factor!, { side: a.side, min: w.minFor }))
        : run('screen.area.split', withWin(w, { area: w.targetArea(a?.area), dir: a?.dir ?? 'vertical', factor: a?.factor ?? 0.5, ...(a?.side ? { side: a.side } : {}) }));
    },
  });
  command<W & { dir: SplitDir }>({
    id: 'screen.area.split.interactive', title: 'Split Area (pick the place)', when: '!area.maximized',
    run: a => winOf(a)?.pickSplit(a?.dir ?? 'vertical'),
  });
  command<W & { keep: string; remove: string }>({
    id: 'screen.area.join', title: 'Join Areas', run: a => winOf(a)?.commit('Join Areas', l => joinAreas(l, a.keep, a.remove)),
  });
  command<W & { a: string; b: string }>({
    id: 'screen.area.swap', title: 'Swap Areas', run: a => winOf(a)?.commit('Swap Areas', l => swapAreas(l, a.a, a.b)),
  });
  command<W & { edge: EdgeRef; delta: number }>({
    id: 'screen.divider.move', title: 'Resize', run: a => {
      const w = winOf(a);
      return w?.commit('Resize', l => moveEdge(l, a.edge, a.delta, { min: w.minFor }));
    },
  });
  command<W & { area?: string }>({
    id: 'screen.area.maximize', title: 'Toggle Maximize Area',
    run: a => {
      const w = winOf(a);
      if (!w) return false;
      const cur = w.current();
      const area = cur.maximized?.area ?? w.targetArea(a?.area);
      return a?.area === area && named(a)
        ? w.commit(cur.maximized ? 'Restore Area' : 'Maximize Area', l => toggleMaximize(l, area))
        : run('screen.area.maximize', withWin(w, { area }));
    },
  });
  command<W & { area?: string; type: string }>({
    id: 'screen.area.editor', title: 'Change Editor Type',
    run: a => {
      const w = winOf(a);
      if (!w) return false;
      return a.area && named(a) ? w.commit('Change Editor', l => switchEditor(l, a.area!, a.type)) : run('screen.area.editor', withWin(w, { area: w.targetArea(a.area), type: a.type }));
    },
  });
  command({ id: 'screen.undo', title: 'Undo', when: 'undo.can', run: () => undo.undo() });
  command({ id: 'screen.redo', title: 'Redo', when: 'redo.can', run: () => undo.redo() });
  command({
    id: 'screen.undo.history', title: 'Undo History…',
    run: () => {
      const w = activeWin;
      const steps = undo.steps(), at = undo.position;
      const items: MenuItem[] = [{ header: 'Undo History' }];
      items.push({ label: 'Start', checked: at === 0, run: () => undo.goTo(0) });
      steps.forEach((st, i) => items.push({ label: st.label, ...(st.call ? { sub: st.call.command } : {}), checked: i + 1 === at, run: () => undo.goTo(i + 1) }));
      w.popup(w.barButton('edit') ?? { x: w.size().w / 2 - 100, y: 60 }, items.slice(0, 1).concat(items.slice(1).slice(-30)));
    },
  });
  command({
    id: 'screen.repeat', title: 'Repeat Last',
    run: () => {
      const call = undo.steps()[undo.position - 1]?.call;
      if (!call) return activeWin.notify('Nothing to repeat: the last step was not made by a Command.', { kind: 'error' });
      if (!run(call.command, structuredClone(call.args))) activeWin.notify(`${call.command} cannot run now.`, { kind: 'error' });
    },
  });
  command<W>({ id: 'screen.statusbar', title: 'Status Bar', run: a => winOf(a)?.setStatusBar(!winOf(a)!.statusBar()) });
  command<W>({ id: 'window.new', title: 'New Window', run: a => openWindow(winOf(a), false) });
  command<W>({ id: 'window.new.main', title: 'New Main Window', run: a => openWindow(winOf(a), true) });
  command<W>({ id: 'window.close', title: 'Close Window', when: 'window.closable', run: a => winOf(a)?.close() });
  command<W>({
    id: 'window.fullscreen', title: 'Toggle Window Fullscreen',
    run: async a => {
      const w = winOf(a);
      if (!w) return;
      const d = w.view.document;
      try {
        await (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen());
      } catch {
        w.notify('This window cannot go fullscreen here.', { kind: 'error' });
      }
    },
  });
  command({
    id: 'app.about', title: `About ${appTitle}`,
    run: () => activeWin.notify(`<b>${appTitle}</b> · Plugin API ${API_VERSION} · ${registry.list().length} plugins, ${registry.list().filter(p => p.status === 'active').length} loaded · ${registry.editors().length} editors`),
  });
  command<W>({
    id: 'app.preferences', title: 'Preferences…',
    run: a => {
      if (!registry.editor(PREFERENCES_EDITOR)) return activeWin.notify('Preferences are shown by the Properties editor, which is not installed.', { kind: 'error' });
      return openWindow(winOf(a), false, { layout: createLayout({ type: PREFERENCES_EDITOR, state: { target: 'preferences' } }), w: 620, h: 560 });
    },
  });

  for (const e of [
    { menu: 'file', command: 'window.close', order: 90, group: 'close' },
    { menu: 'edit', command: 'screen.undo', order: 10, group: 'undo' },
    { menu: 'edit', command: 'screen.redo', order: 11, group: 'undo' },
    { menu: 'edit', command: 'screen.undo.history', order: 12, group: 'undo' },
    { menu: 'edit', command: 'screen.repeat', order: 20, group: 'repeat' },
    { menu: 'edit', command: 'app.preferences', order: 90, group: 'prefs' },
    { menu: 'view', command: 'screen.area.maximize', order: 10, group: 'area' },
    { menu: 'view', command: 'screen.area.split.interactive', args: { dir: 'vertical' }, label: 'Vertical Split', order: 11, group: 'area' },
    { menu: 'view', command: 'screen.area.split.interactive', args: { dir: 'horizontal' }, label: 'Horizontal Split', order: 12, group: 'area' },
    { menu: 'view', command: 'screen.statusbar', order: 80, group: 'bars', checked: () => activeWin.statusBar() },
    { menu: 'window', command: 'window.new', order: 10, group: 'new' },
    { menu: 'window', command: 'window.new.main', order: 11, group: 'new' },
    { menu: 'window', command: 'window.fullscreen', order: 20, group: 'screen', checked: () => !!activeWin.view.document.fullscreenElement },
    { menu: 'help', command: 'app.about', order: 90, group: 'about' },
  ] satisfies MenuEntry[]) menus.add(e);

  // ---- settings and Plugins ----
  const problems = settings.declare('App', APP_SETTINGS);
  const applyUndoSteps = () => undo.setLimit(settings.get<number>('app.undoSteps'));
  applyUndoSteps();
  settings.onChange(k => k === 'app.undoSteps' && applyUndoSteps());
  const registry = new PluginRegistry({
    apiVersion: API_VERSION, commands, keymap, menus, settings,
    context: () => ({ notify: (m, o) => activeWin.notify(m, { kind: o?.kind }), data: dataApi, settings, menus, files, history }),
    error: m => (activeWin ? activeWin.notify(m, { kind: 'error' }) : problems.push(m)),
    // A Document kind's code arrived: Properties can describe its Items now.
    changed: () => properties.refresh(),
  });
  for (const p of opts.plugins) problems.push(...registry.add(p));
  const editorSource: EditorSource = {
    info: t => registry.editor(t),
    load: t => registry.activateFor('editor', t),
    failure: t => registry.failure(registry.ownerOf('editor', t) ?? ''),
    retry: t => registry.retry(registry.ownerOf('editor', t) ?? ''),
  };
  // A Document of a Plugin's kind is open: load the Plugin, so its Items are described.
  const needKinds = () => store.documents().forEach(d => void registry.activateFor('kind', d.kind));
  store.onChange(e => e.type === 'documents' && needKinds());
  needKinds();

  /**
   * Window > New Window opens the biggest Area's editor in a child window about its size, as Blender does. New
   * Main Window copies the whole window, with its own top bar. Both show the same Documents as this one.
   */
  async function openWindow(from: Win | undefined, main: boolean, child?: { layout: Layout; w: number; h: number }) {
    if (!from) return false;
    const fv = from.view;
    const cur = from.capture();
    let layout = cur, w = fv.outerWidth, h = fv.outerHeight;
    if (child) ({ layout, w, h } = child);
    else if (!main) {
      const px = toPixels(cur, from.size());
      const area = (id: string) => (px[id]?.w ?? 0) * (px[id]?.h ?? 0);
      const big = Object.values(cur.areas).sort((x, y) => area(y.id) - area(x.id))[0]!;
      layout = createLayout({ type: big.editor.type, state: big.editor.state });
      w = Math.max(480, (px[big.id]?.w ?? 600) + 16);
      h = Math.max(360, (px[big.id]?.h ?? 400) + 64);
    }
    // Opened by the first window, which holds the app: the desktop app allows new windows only from it.
    const p = await openPopup(first.view, { title: appTitle, left: fv.screenX + 40, top: fv.screenY + 40, width: w, height: h });
    if (!p) {
      from.notify('The new window was blocked. Allow pop-ups for this site, then try again.', { kind: 'error' });
      return false;
    }
    const win = mountWindow(p.view, p.root, layout, { main, parent: main ? undefined : from.main ? from.id : from.parent, onClose: p.stop });
    focusWindow(win);
    return true;
  }

  /** Draw a window of the app into `rootEl`, in the window `view`. */
  function mountWindow(view: Window, rootEl: HTMLElement, startLayout: Layout, o: { main: boolean; first?: boolean; parent?: string; onClose?: () => void }): Win {
    const wid = `w${++winSeq}`;
    // Plain mirrors of reactive state, for event handlers (signal reads lag writes until the next microtask).
    let current: Layout = startLayout;
    let sizeNow = { w: 0, h: 0 };
    let hoverId: string | undefined;
    let activeId: string | undefined;
    let gestureActive = false;
    let closed = false;
    let win!: Win;
    const targetArea = (id?: string) => (id && current.areas[id] ? id : hoverId && current.areas[hoverId] ? hoverId : activeId && current.areas[activeId] ? activeId : Object.keys(current.areas)[0]!);
    /** Run a layout Command for this window, naming it when there are several. */
    const wrun = (id: string, args: object) => run(id, withWin(win, args));

    const App = () => {
      const [layout, setLayoutSig] = createSignal<Layout>(current);
      const [size, setSize] = createSignal(sizeNow);
      const [instTick, setInstTick] = createSignal(0);
      const [undoTick, setUndoTick] = createSignal(0);
      const [active, setActive] = createSignal<string | undefined>();
      const [hint, setHint] = createSignal<string | null>(null);
      const [catcher, setCatcher] = createSignal<string | null>(null);
      const [overlay, setOverlay] = createSignal<Overlay | null>(null);
      const [menu, setMenu] = createSignal<{ x: number; y: number; items: MenuItem[]; owner?: string; side?: (d: -1 | 1) => void } | null>(null);
      const [bar, setBar] = createSignal<TopBarMenu | null>(null);
      const [statusOn, setStatusOn] = createSignal(true);
      let statusNow = true;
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
        return (t && registry.editor(t)?.title) || 'Editor';
      };
      const activeKey = () => (activeId ? current.areas[activeId]?.editor.key : undefined);
      let menuAnchor: object | undefined;
      let lastClosed: { anchor: object; t: number } | undefined;
      function popup(anchor: HTMLElement | { x: number; y: number }, items: MenuItem[]) {
        // A press on the anchor closes its open menu; the click that follows should not reopen it.
        if (lastClosed?.anchor === anchor && performance.now() - lastClosed.t < 400) return;
        const at = 'getBoundingClientRect' in anchor ? (({ left, bottom }) => ({ x: left, y: bottom + 4 }))(anchor.getBoundingClientRect()) : anchor;
        menuAnchor = anchor;
        setMenu({ ...at, items });
      }
      const openMenu = (anchor: HTMLElement | { x: number; y: number }, items: MenuItemSpec[]) =>
        popup(anchor, items.map((it): MenuItem => (it === 'separator' ? 'sep' : 'header' in it ? it : { label: it.label, sub: it.detail, checked: it.checked, disabled: it.disabled, run: it.run })));
      const makeContext = (key: string): EditorContext => ({
        commands: {
          // The title defaults to the one the manifest declares, which the Command's stand-in carries.
          register: c => commands.register({ id: c.id, title: c.title ?? commands.get(c.id)?.title ?? c.id, module: titleOf(key), when: c.when, run: (a: unknown) => c.run(a as never) }),
          run: (id, a) => commands.run(id, a).ran,
        },
        notify: (m, o) => notify(m, { kind: o?.kind, area: o?.area ? areaOfKey(key) || undefined : undefined }),
        data: {
          ...dataApi,
          show: d => {
            shownDoc.set(key, d);
            if (d && (activeKey() === key || !store.active())) store.setActive(d);
          },
        },
        properties: { mount: properties.mount, resolve: properties.resolve, contribute: p => properties.contribute(ownerOf(wid, key), p) },
        history,
        files,
        settings,
        menu: { open: openMenu },
        menus,
        area: {
          get id() {
            return areaOfKey(key) || '';
          },
          setTitle: t => setTitles(ts => ({ ...ts, [key]: t })),
        },
      });
      const instances = new Instances(editorSource, makeContext, () => setInstTick(t => t + 1), view);
      const refsOf = (l: Layout) => {
        const refs = Object.values(l.areas).map(a => a.editor);
        if (l.maximized) refs.push(...Object.values(l.maximized.saved.areas).map(a => a.editor).filter(r => !refs.some(x => x.key === r.key)));
        return refs;
      };

      // ---- layout state ----
      // One Minimum size rule for every Area: the shell's floor, raised by the Editor type's own minimum.
      const minPx = (a: Area) => {
        const t = registry.editor(a.editor.type)?.minSize;
        return { w: Math.max(baseMin.w, t?.w ?? 0), h: Math.max(baseMin.h, t?.h ?? 0) };
      };
      const minFor = (a: Area) => {
        const m = minPx(a);
        return { w: m.w / Math.max(sizeNow.w, 1), h: m.h / Math.max(sizeNow.h, 1) };
      };
      const fit = (l: Layout) => (sizeNow.w > 0 ? resolveWindowResize(l, sizeNow, minPx) : l);
      function show(l: Layout) {
        // An Undo step can belong to a window that has been closed since.
        if (closed) return;
        current = l;
        instances.sync(refsOf(l));
        setLayoutSig(l);
        setInstTick(t => t + 1);
        if (o.first) opts.onLayoutChange?.(l);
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

      // ---- gestures ----
      let endGesture: (() => void) | null = null;
      function gesture(h: { hint: string; cursor: string; move(e: PointerEvent): void; up(e: PointerEvent): void; cancel(): void }) {
        endGesture?.();
        gestureActive = true;
        setHint(h.hint);
        setCatcher(h.cursor);
        setMenu(null);
        const finish = () => {
          view.removeEventListener('pointermove', onMove);
          view.removeEventListener('pointerup', onUp);
          view.removeEventListener('pointerdown', onDown, true);
          view.removeEventListener('keydown', onKey, true);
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
          view.addEventListener('contextmenu', ev => ev.preventDefault(), { once: true, capture: true });
          cancel();
        };
        const onKey = (e: KeyboardEvent) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          cancel();
        };
        view.addEventListener('pointermove', onMove);
        view.addEventListener('pointerup', onUp);
        view.addEventListener('pointerdown', onDown, true);
        view.addEventListener('keydown', onKey, true);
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
            if (delta) wrun('screen.divider.move', { edge: d.edge, delta });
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
              if (mode.ok) wrun('screen.area.split', { area: mode.area, dir: mode.dir, factor: mode.factor, side: mode.side });
              else notify('The Area is too small to split there.', { kind: 'error' });
            } else if (mode.kind === 'join') {
              if (mode.ok) wrun('screen.area.join', { keep: mode.keep, remove: mode.remove });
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
            if (m.ok) wrun('screen.area.split', { area: m.area, dir, factor: m.factor });
            else notify('The Area is too small to split there.', { kind: 'error' });
          },
          cancel() {},
        });
      }

      // ---- menus ----
      const typeTitle = (type: string) => registry.editor(type)?.title ?? type;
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
          { label: 'Vertical Split', run: () => wrun('screen.area.split.interactive', { dir: 'vertical' }) },
          { label: 'Horizontal Split', run: () => wrun('screen.area.split.interactive', { dir: 'horizontal' }) },
          'sep',
          ...(canJoin
            ? ([
                { label: `Join Areas, keep ${sa}`, sub: name(A), run: () => wrun('screen.area.join', { keep: A, remove: B }) },
                { label: `Join Areas, keep ${sb}`, sub: name(B), run: () => wrun('screen.area.join', { keep: B, remove: A }) },
              ] as MenuItem[])
            : [{ label: 'Join Areas', sub: 'the Areas must share a full edge', disabled: true }]),
          { label: 'Swap Areas', disabled: !(A && B), run: () => wrun('screen.area.swap', { a: A, b: B }) },
        ];
        setMenu({ x: e.clientX, y: e.clientY, items });
      }
      function editorMenu(id: string, el: HTMLElement) {
        if (menu()?.owner === id) return setMenu(null);
        const b = el.getBoundingClientRect();
        const cur = current.areas[id]?.editor.type;
        const items: MenuItem[] = [
          { header: 'Editor type' },
          ...registry.editors().map(t => ({ label: t.title, checked: t.id === cur, run: () => wrun('screen.area.editor', { area: id, type: t.id }) })),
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
        // This window's own observer: another window's reports only when that window repaints, which it may
        // not do while this one covers it.
        const ro = new (view as Window & typeof globalThis).ResizeObserver(measure);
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
        view.addEventListener('keydown', onKey);
        return () => {
          ro.disconnect();
          offUndo();
          view.removeEventListener('keydown', onKey);
          endGesture?.();
          instances.disposeAll();
        };
      });

      win = {
        id: wid, main: o.main, first: !!o.first, view,
        ...(o.parent ? { parent: o.parent } : {}),
        get closed() {
          return closed;
        },
        when: () => {
          const a = current.areas[targetArea()];
          return {
            editor: a?.editor.type, 'area.maximized': !!current.maximized, inputFocused: isTextInput(view.document.activeElement), gesture: gestureActive,
            'window.main': o.main, 'window.closable': !o.first,
          };
        },
        openTypes: () => instances.keys().map(k => instances.get(k)!).filter(i => i.status === 'ok').map(i => i.type),
        titleOf,
        size: () => sizeNow,
        current: () => current,
        capture: () => capture(current),
        setLayout: l => show(fit(l)),
        commit,
        minFor,
        targetArea,
        pickSplit,
        notify,
        popup,
        barButton: m => barEls[m],
        statusBar: () => statusNow,
        setStatusBar: on => {
          statusNow = on;
          setStatusOn(on);
        },
        close: () => {},
        dispose: () => {},
      };

      // ---- the top bar's menus ----
      const barEls: Partial<Record<TopBarMenu, HTMLButtonElement>> = {};
      let barNow: TopBarMenu | null = null;
      let barClosed: { id: TopBarMenu; t: number } | undefined;
      function openBar(id: TopBarMenu) {
        const el = barEls[id];
        if (!el) return;
        const b = el.getBoundingClientRect();
        barNow = id;
        setBar(id);
        const i = TOP_MENUS.findIndex(m => m.id === id);
        setMenu({ x: b.left, y: b.bottom + 2, items: menuItems(id), owner: 'bar', side: d => openBar(TOP_MENUS[(i + d + TOP_MENUS.length) % TOP_MENUS.length]!.id) });
      }
      function barDown(e: PointerEvent, id: TopBarMenu) {
        if (e.button !== 0) return;
        e.preventDefault();
        // The press that closed this menu should not open it again.
        if (barClosed?.id === id && performance.now() - barClosed.t < 300) return;
        openBar(id);
      }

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
            if (key) properties.focus(ownerOf(wid, key));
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
                onClick={() => wrun('screen.area.maximize', { area: p.id })}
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
          {o.main ? (
          <div class="ck-topbar">
            <span class="ck-logo">◧</span>
            <span class="ck-apptitle">{appTitle}</span>
            <div class="ck-menubar" role="menubar">
              <For each={TOP_MENUS}>
                {m => (
                  <button
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={bar() === m.id ? 'true' : 'false'}
                    class={['ck-mbtn', { open: bar() === m.id }]}
                    ref={el => (barEls[m.id] = el)}
                    onPointerDown={e => barDown(e, m.id)}
                    onPointerEnter={() => {
                      if (barNow && barNow !== m.id) openBar(m.id);
                    }}
                    onClick={e => e.detail === 0 && openBar(m.id)}
                  >
                    {m.label}
                  </button>
                )}
              </For>
            </div>
            <span class="ck-spacer" />
            <button type="button" class="ck-tbtn" disabled={!undoLabel()} title={undoLabel() ? `Undo ${undoLabel()} (Ctrl+Z)` : 'Nothing to undo'} onClick={() => run('screen.undo')}>↶ Undo</button>
            <button type="button" class="ck-tbtn" disabled={!redoLabel()} title={redoLabel() ? `Redo ${redoLabel()} (Ctrl+Shift+Z)` : 'Nothing to redo'} onClick={() => run('screen.redo')}>↷ Redo</button>
          </div>
          ) : null}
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
          <Show when={statusOn()}>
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
          </Show>
          <Show when={menu()} keyed>
            {m => (
              <Menu
                x={m.x}
                y={m.y}
                items={m.items}
                onSide={m.side}
                onClose={() => {
                  if (menuAnchor) lastClosed = { anchor: menuAnchor, t: performance.now() };
                  menuAnchor = undefined;
                  if (m.owner === 'bar' && barNow) {
                    barClosed = { id: barNow, t: performance.now() };
                    barNow = null;
                    setBar(null);
                  }
                  setMenu(null);
                }}
              />
            )}
          </Show>
        </div>
      );
    };

    const disposeRender = render(() => <App />, rootEl);
    wins.set(wid, win);
    if (!first) first = win;
    view.addEventListener('focus', () => focusWindow(win));
    view.addEventListener('pointerdown', () => focusWindow(win), true);
    if (!o.first) {
      // A pop-up: notice when the user closes it.
      view.addEventListener('pagehide', () => win.close());
      const poll = setInterval(() => view.closed && win.close(), 500);
      o.onClose = (stop => () => {
        clearInterval(poll);
        stop?.();
      })(o.onClose);
    }
    function closeWindow(force = false) {
      if (closed) return;
      if (o.first && !force) return void win.notify('The first window holds the app: close the browser tab or the app to quit.', { kind: 'error' });
      closed = true;
      wins.delete(wid);
      for (const c of [...wins.values()]) if (c.parent === wid) c.close();
      disposeRender();
      o.onClose?.();
      if (!o.first && !view.closed) view.close();
      if (activeWin === win) activeWin = first;
    }
    win.close = () => closeWindow();
    win.dispose = () => closeWindow(true);
    return win;
  }

  const firstWin = mountWindow(window, root, opts.layout ?? createLayout({ type: registry.editors()[0]?.id ?? 'empty' }), { main: true, first: true });
  activeWin = firstWin;
  for (const m of problems) {
    console.error(m);
    firstWin.notify(m, { kind: 'error' });
  }
  // Pop-ups are drawn by this page, so they cannot outlive it.
  const closeAll = () => {
    for (const w of [...wins.values()]) if (w !== firstWin) w.close();
  };
  window.addEventListener('pagehide', closeAll);

  return {
    commands, keymap, undo, data: store, files, menus, plugins: registry, settings,
    getLayout: () => firstWin.capture(),
    setLayout: l => firstWin.setLayout(l),
    windows: () => [...wins.values()].map(w => ({ id: w.id, main: w.main, ...(w.parent ? { parent: w.parent } : {}), layout: w.capture() })),
    notify: (m, o) => activeWin.notify(m, o),
    openUrl: url => {
      if (!activeWin.view.open(url, '_blank', 'noopener')) activeWin.notify(`Could not open ${url}`, { kind: 'error' });
    },
    dispose() {
      window.removeEventListener('pagehide', closeAll);
      closeAll();
      firstWin.dispose();
      registry.dispose();
    },
  };
}
