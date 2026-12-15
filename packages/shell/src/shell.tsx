/**
 * The shell (docs/PLAN.md §5): draws the Layout and turns mouse gestures into layout-core operations.
 * Every change goes through a command (§7.1), so menus and keys are data, and every committed change is
 * one undo step (§7.2).
 *
 * The app can have several windows (Blender's Window > New Window and New Main Window). They share the Documents,
 * the Undo history, the Commands, Properties and the menus; each window has its own Layout and editors.
 *
 * Workspaces (§8) belong to the app: each main window shows one of them, picked with the tabs in its Top bar, and a
 * Workspace is shown in one window at a time. The session (Workspaces, windows, Documents) is saved as it changes
 * and restored at the next start.
 */
import { For, Show, createEffect, createMemo, createSignal, onSettled } from 'solid-js';
import { render } from '@solidjs/web';
import {
  type Area, type Divider, type EdgeRef, type Layout, type LayoutError, type Side, type SplitDir,
  areaAt, createLayout, dividers, isError, joinAreas, moveEdge, rectOf, resolveWindowResize, serialize,
  sharedSide, splitArea, swapAreas, switchEditor, toPx, toPixels, toggleMaximize,
} from '@chimerikal/layout-core';
import { CommandRegistry, DataStore, Keymap, PluginRegistry, Settings, UndoStack, type Command, type KeyBinding, type WhenContext } from '@chimerikal/core';
import { API_VERSION, type DataService, type EditorContext, type HistoryService, type Json, type MenuEntry, type MenuItemSpec, type MenusService, type Plugin, type SettingSpec, type TopBarMenu } from '@chimerikal/plugin-api';
import { Instances, type EditorSource } from './instances';
import { Menu, type MenuItem } from './menu';
import { createProperties } from './properties';
import { createFiles, type HostFiles } from './files';
import { Rich } from './rich';
import { openPopup } from './windows';
import { SESSION_VERSION, editorTypes, readDefaults, readLayout, readSession, readWorkspaceFile, uniqueName, workspaceFile, type SavedWindow, type Session, type Workspace } from './session';
import { openTextFile, saveTextFile } from './textfile';
import { createProject } from './project';

/** Where the app keeps its files: `userprefs.json`, `session.json` and `startup.json`. */
export interface ShellStorage {
  /** Undefined if the file does not exist. */
  read(name: string): Promise<string | undefined>;
  write(name: string, text: string): Promise<void>;
}

export interface ShellOptions {
  /** The Plugins: their manifests are read now, their code is loaded when first needed. */
  plugins: Plugin[];
  /**
   * The app's factory Workspaces: what a first session starts with (unless the user saved Default workspaces), what
   * Load Factory Settings brings back, and the templates the + button offers. Defaults to one Area.
   */
  workspaces?: { name: string; layout: Layout }[];
  /** The Workspace, by name, that the first window shows at start, instead of the one it showed last time. */
  start?: string;
  /** Where Preferences and the session are saved. Defaults to the browser's local storage. */
  storage?: ShellStorage;
  /** Restore the last session (default true). */
  restore?: boolean;
  /** Documents to open at start when there is no session to restore. */
  documents?: { id?: string; kind: string; name: string; data: Json }[];
  /** Extra key bindings; they win over the defaults. */
  keymap?: KeyBinding[];
  title?: string;
  /** Smallest Area in pixels, before any editor asks for more. */
  minAreaPx?: { w: number; h: number };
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
  /** The open windows, the first one first. A main window says which Workspace it shows. */
  windows(): { id: string; main: boolean; parent?: string; workspace?: string; layout: Layout }[];
  /** The Workspaces in tab order, and the window showing each. */
  workspaces(): { id: string; name: string; window?: string }[];
  /** Save the session now. `final`: the app is closing, so nothing changes it after this. */
  save(o?: { final?: boolean }): Promise<void>;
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

/** The browser's local storage, one key per file. The desktop app passes its app-data folder instead (§7.3). */
const localStorageFiles = (): ShellStorage => ({
  async read(name) {
    // Preferences were kept under another key before sessions were saved.
    return localStorage.getItem(`chimerikal/${name}`) ?? (name === 'userprefs.json' ? localStorage.getItem('chimerikal.preferences') : null) ?? undefined;
  },
  async write(name, text) {
    localStorage.setItem(`chimerikal/${name}`, text);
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
  /** The Workspace a main window shows. */
  workspaceId(): string | undefined;
  /** Show another Workspace (main windows). */
  showWorkspace(id: string): void;
  /** Start every editor again, with its state (after the Documents were replaced). */
  remount(): void;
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

export async function mountShell(root: HTMLElement, opts: ShellOptions): Promise<ShellApi> {
  // ---- what was saved ----
  const storage = opts.storage ?? localStorageFiles();
  const problems: string[] = [];
  const readFile = async (name: string): Promise<unknown> => {
    try {
      const t = await storage.read(name);
      if (t === undefined) return undefined;
      try {
        return JSON.parse(t);
      } catch {
        return 'unreadable';
      }
    } catch (e) {
      problems.push(`${name} could not be read: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
  };
  const [prefsSaved, sessionSaved, startupSaved] = await Promise.all(['userprefs.json', 'session.json', 'startup.json'].map(readFile));
  const session = opts.restore === false ? undefined : readSession(sessionSaved, problems);
  let userDefaults = readDefaults(startupSaved, problems);
  const writeFile = (name: string, text: string) =>
    storage.write(name, text).catch(e => {
      const m = `${name} could not be saved: ${e instanceof Error ? e.message : String(e)}`;
      console.error(m);
      if (activeWin) activeWin.notify(m, { kind: 'error' });
    });

  const baseMin = opts.minAreaPx ?? { w: 48, h: 30 };
  const undo = new UndoStack(undefined, () => commands.running);
  const store = new DataStore(undo);
  const files = createFiles(() => activeWin?.view ?? window);
  if (session) {
    for (const d of session.documents) {
      store.add(d, d.data);
      if (d.selection?.items.length) store.select(d.id, d.selection.items, d.selection.active);
    }
    if (session.activeDocument && store.info(session.activeDocument)) store.setActive(session.activeDocument);
  } else for (const d of opts.documents ?? []) store.add(d, d.data);
  const keymap = new Keymap(isMac);
  keymap.add(...DEFAULT_KEYS, ...(opts.keymap ?? []));
  const settings = new Settings(prefsSaved, p => void writeFile('userprefs.json', JSON.stringify(p, null, 1)));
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
    setActive: d => store.setActive(d),
    onChange: f => store.onChange(f),
  };

  // ---- the Project: the folder on disk the Documents are saved in ----
  const project = createProject({
    files, store, undo,
    kinds: () => registry.kinds(),
    notify: (m, o) => activeWin.notify(m, o),
    confirm: m => activeWin.view.confirm(m),
    // Editors hold on to their Documents: start every one again on the new ones, as Blender does on loading a file.
    replaced: () => wins.forEach(w => w.remount()),
  });
  if (session?.project) project.restore(session.project);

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
      return openWindow(winOf(a), false, { layout: createLayout({ type: PREFERENCES_EDITOR, state: { target: 'preferences' } }), size: { w: 620, h: 560 } });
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
  problems.push(...settings.declare('App', APP_SETTINGS));
  const applyUndoSteps = () => undo.setLimit(settings.get<number>('app.undoSteps'));
  applyUndoSteps();
  settings.onChange(k => k === 'app.undoSteps' && applyUndoSteps());
  const registry = new PluginRegistry({
    apiVersion: API_VERSION, commands, keymap, menus, settings,
    context: () => ({ notify: (m, o) => activeWin.notify(m, { kind: o?.kind }), data: dataApi, settings, menus, files, project, history }),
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
    missingPlugin: t => editorPlugins[t],
  };
  /** Which Plugin each saved Editor type came from: kept from the last session, so missing ones can be named. */
  const editorPlugins: Session['editorPlugins'] = { ...session?.editorPlugins };
  // A Document of a Plugin's kind is open: load the Plugin, so its Items are described.
  const needKinds = () => store.documents().forEach(d => void registry.activateFor('kind', d.kind));
  store.onChange(e => e.type === 'documents' && needKinds());
  needKinds();

  // ---- Workspaces (§8) ----
  const factory = () =>
    (opts.workspaces?.length ? opts.workspaces : [{ name: 'Workspace', layout: createLayout({ type: registry.editors()[0]?.id ?? 'empty' }) }]).map(w => ({ name: w.name, layout: structuredClone(w.layout) }));
  /** Fresh Workspaces from a list of names and Layouts, with new ids and unique names. */
  const makeWorkspaces = (list: { name: string; layout: Layout }[]) =>
    list.reduce<Workspace[]>((out, w) => [...out, { id: newWsId(out), name: uniqueName(w.name, out.map(x => x.name)), layout: structuredClone(w.layout) }], []);
  let wsSeq = 0;
  const newWsId = (also: Workspace[] = []) => {
    let id: string;
    do id = `ws${++wsSeq}`;
    while ([...workspaces, ...also].some(w => w.id === id));
    return id;
  };
  let workspaces: Workspace[] = [];
  workspaces = session?.workspaces ?? makeWorkspaces(userDefaults ?? factory());
  const wsOf = (id: string | undefined) => workspaces.find(w => w.id === id);
  const names = () => workspaces.map(w => w.name);
  const shownIn = (id: string) => [...wins.values()].find(w => w.main && w.workspaceId() === id);
  const wsSubs = new Set<() => void>();
  const wsChanged = () => {
    wsSubs.forEach(f => f());
    scheduleSave();
  };
  /** A Workspace's Layout with its window's live editor state read in, if a window shows it. */
  const layoutOf = (ws: Workspace) => {
    const w = shownIn(ws.id);
    if (w) ws.layout = w.capture();
    return ws.layout;
  };
  /** A layout Undo step of a Workspace: change it, and its window if one shows it. */
  const applyLayout = (id: string, l: Layout) => {
    const ws = wsOf(id);
    if (!ws) return;
    ws.layout = l;
    shownIn(id)?.setLayout(l);
  };
  const insertWs = (ws: Workspace, at: number) => {
    workspaces.splice(Math.max(0, Math.min(at, workspaces.length)), 0, ws);
    wsChanged();
  };
  /** Take a Workspace out; a window showing it shows another one. False if no other one is free. */
  const removeWs = (id: string) => {
    const i = workspaces.findIndex(w => w.id === id);
    if (i < 0) return true;
    const w = shownIn(id);
    if (w) {
      const free = [...workspaces.slice(0, i).reverse(), ...workspaces.slice(i + 1)].find(x => !shownIn(x.id));
      if (!free) return false;
      w.showWorkspace(free.id);
    }
    workspaces.splice(i, 1);
    wsChanged();
    return true;
  };
  /** Replace every Workspace (Load Default Workspaces, Load Factory Settings): other windows close. */
  const replaceWorkspaces = (list: Workspace[], show: string | undefined) => {
    for (const w of [...wins.values()]) if (w !== first) w.close();
    workspaces = list.map(w => ({ ...w, layout: structuredClone(w.layout) }));
    first.showWorkspace(show && wsOf(show) ? show : workspaces[0]!.id);
    wsChanged();
  };
  const snapshotWorkspaces = () => workspaces.map(w => ({ ...w, layout: structuredClone(layoutOf(w)) }));

  type WsA = W & { workspace?: string };
  const needWs = (id: string | undefined) => {
    const ws = wsOf(id);
    if (!ws) activeWin.notify(id ? `There is no Workspace “${id}”.` : 'This window shows no Workspace.', { kind: 'error' });
    return ws;
  };
  command<WsA>({
    id: 'workspace.activate', title: 'Show Workspace',
    run: a => {
      const w = winOf(a), ws = needWs(a?.workspace);
      if (!w || !ws) return false;
      if (!w.main) return w.notify('A child window has no Workspaces.', { kind: 'error' });
      const other = shownIn(ws.id);
      if (other && other !== w) {
        other.view.focus();
        return other.notify(`“${ws.name}” is shown in this window. A Workspace is in one window at a time.`);
      }
      w.showWorkspace(ws.id);
    },
  });
  command<WsA & { from?: string; template?: string; name?: string; layout?: Layout }>({
    id: 'workspace.add', title: 'Add Workspace',
    run: a => {
      const w = winOf(a);
      // Without a source, copy the window's Workspace, and run again with it named.
      if (!a?.from && !a?.template && !a?.layout) return run('workspace.add', { from: w?.workspaceId() ?? workspaces[0]!.id, ...(a?.window ? { window: a.window } : {}) });
      let src: { name: string; layout: Layout } | undefined;
      if (a.layout) {
        const l = readLayout(a.layout);
        if (typeof l === 'string') throw new Error(`The Workspace cannot be added: ${l}`);
        src = { name: a.name ?? 'Imported', layout: l };
      } else if (a.template) src = factory().find(t => t.name === a.template);
      else src = (ws => ws && { name: ws.name, layout: layoutOf(ws) })(wsOf(a.from));
      if (!src) throw new Error(`There is no Workspace or template called “${a.template ?? a.from}”.`);
      const ws: Workspace = { id: newWsId(), name: uniqueName(a.name ?? src.name, names()), layout: structuredClone(src.layout) };
      const cur = workspaces.findIndex(x => x.id === w?.workspaceId());
      const at = cur < 0 ? workspaces.length : cur + 1;
      insertWs(ws, at);
      undo.push({ label: 'Add Workspace', undo: () => void removeWs(ws.id), redo: () => insertWs(ws, at) });
      if (w?.main) w.showWorkspace(ws.id);
    },
  });
  command<{ workspace: string; name: string }>({
    id: 'workspace.rename', title: 'Rename Workspace',
    run: a => {
      const ws = needWs(a?.workspace);
      const want = a?.name?.trim();
      if (!ws || !want || want === ws.name) return false;
      const old = ws.name, now = uniqueName(want, names().filter(n => n !== old));
      const set = (n: string) => ((ws.name = n), wsChanged());
      set(now);
      undo.push({ label: 'Rename Workspace', undo: () => set(old), redo: () => set(now) });
    },
  });
  command<WsA>({
    id: 'workspace.delete', title: 'Delete Workspace',
    run: a => {
      if (!a?.workspace) return run('workspace.delete', { workspace: winOf(a)?.workspaceId() });
      const ws = needWs(a.workspace);
      if (!ws) return false;
      if (workspaces.length < 2) return activeWin.notify('The last Workspace cannot be deleted.', { kind: 'error' });
      const at = workspaces.indexOf(ws);
      layoutOf(ws);
      if (!removeWs(ws.id)) return activeWin.notify('Every other Workspace is shown in a window: close one first.', { kind: 'error' });
      undo.push({ label: 'Delete Workspace', undo: () => insertWs(ws, at), redo: () => void removeWs(ws.id) });
    },
  });
  command<{ workspace: string; index: number }>({
    id: 'workspace.move', title: 'Move Workspace',
    run: a => {
      const ws = needWs(a?.workspace);
      if (!ws) return false;
      const from = workspaces.indexOf(ws), to = Math.max(0, Math.min(workspaces.length - 1, Math.round(a.index)));
      if (from === to) return false;
      const move = (i: number, j: number) => {
        workspaces.splice(j, 0, ...workspaces.splice(i, 1));
        wsChanged();
      };
      move(from, to);
      undo.push({ label: 'Move Workspace', undo: () => move(to, from), redo: () => move(from, to) });
    },
  });
  command<WsA>({
    id: 'workspace.export', title: 'Export Workspace…',
    run: async a => {
      const w = winOf(a), ws = needWs(a?.workspace ?? w?.workspaceId());
      if (!w || !ws) return false;
      const ok = await saveTextFile(w.view, `${ws.name}.workspace.json`, JSON.stringify(workspaceFile({ name: ws.name, layout: layoutOf(ws) }), null, 1));
      if (ok) w.notify(`Exported <b>${ws.name}</b>.`);
    },
  });
  command<W>({
    id: 'workspace.import', title: 'Import Workspace…',
    run: async a => {
      const w = winOf(a);
      if (!w) return false;
      const f = await openTextFile(w.view);
      if (!f) return false;
      const r = readWorkspaceFile(f.text);
      if (typeof r === 'string') return w.notify(`${f.name} cannot be imported: ${r}`, { kind: 'error' });
      run('workspace.add', { layout: r.layout, name: r.name, ...(a?.window ? { window: a.window } : {}) });
    },
  });
  command({
    id: 'app.defaults.save', title: 'Save as Default Workspaces',
    run: () => {
      userDefaults = snapshotWorkspaces();
      void writeFile('startup.json', JSON.stringify({ version: SESSION_VERSION, workspaces: userDefaults }, null, 1));
      activeWin.notify(`Saved ${userDefaults.length} Workspaces as the default for a new session.`);
    },
  });
  /** One Undo step that replaces every Workspace, and the Preferences too for Load Factory Settings. */
  const resetTo = (label: string, list: { name: string; layout: Layout }[], prefs: boolean) => {
    const before = { list: snapshotWorkspaces(), show: first.workspaceId(), prefs: settings.toJSON() };
    const after = makeWorkspaces(list);
    const apply = () => {
      replaceWorkspaces(after, after[0]?.id);
      if (prefs) settings.restore({ version: 1, values: {} });
    };
    apply();
    undo.push({
      label,
      undo: () => {
        replaceWorkspaces(before.list, before.show);
        if (prefs) settings.restore(before.prefs);
      },
      redo: apply,
    });
  };
  command({ id: 'app.defaults.load', title: 'Load Default Workspaces', run: () => resetTo('Load Default Workspaces', userDefaults ?? factory(), false) });
  command({ id: 'app.factory', title: 'Load Factory Settings', run: () => resetTo('Load Factory Settings', factory(), true) });
  command<{ folder?: string }>({ id: 'project.open', title: 'Open Folder…', run: a => project.open(a?.folder) });
  command({ id: 'project.save', title: 'Save', run: () => project.save() });
  command({ id: 'project.saveAs', title: 'Save As…', run: () => project.saveAs() });
  keymap.add({ key: 'Mod+S', command: 'project.save' }, { key: 'Mod+Shift+S', command: 'project.saveAs' }, { key: 'Mod+O', command: 'project.open' });
  for (const e of [
    { menu: 'file', command: 'project.open', order: 10, group: 'open' },
    { menu: 'file', command: 'project.save', order: 14, group: 'save' },
    { menu: 'file', command: 'project.saveAs', order: 15, group: 'save' },
    { menu: 'file', command: 'workspace.import', order: 20, group: 'workspace' },
    { menu: 'file', command: 'workspace.export', order: 21, group: 'workspace' },
    { menu: 'file', command: 'app.defaults.save', order: 60, group: 'defaults' },
    { menu: 'file', command: 'app.defaults.load', order: 61, group: 'defaults' },
    { menu: 'file', command: 'app.factory', order: 62, group: 'defaults' },
  ] satisfies MenuEntry[]) menus.add(e);

  // ---- saving the session ----
  let frozen = false;
  let lastSaved = '';
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const boundsOf = (v: Window) => ({ x: v.screenX, y: v.screenY, w: v.outerWidth, h: v.outerHeight });
  function snapshot(): Session {
    const list = [...wins.values()];
    const layouts = list.map(w => w.capture());
    list.forEach((w, i) => {
      const ws = w.main && wsOf(w.workspaceId());
      if (ws) ws.layout = layouts[i]!;
    });
    for (const l of [...workspaces.map(w => w.layout), ...layouts])
      for (const t of editorTypes(l)) {
        const p = registry.pluginOf(registry.ownerOf('editor', t) ?? '');
        if (p) editorPlugins[t] = p;
      }
    const kinds = registry.kinds();
    return {
      version: SESSION_VERSION,
      workspaces: workspaces.map(w => ({ id: w.id, name: w.name, layout: w.layout })),
      windows: list.map((w, i): SavedWindow => ({
        main: w.main,
        ...(w.main ? { workspace: w.workspaceId() } : { layout: layouts[i], parent: Math.max(0, list.findIndex(x => x.id === w.parent)) }),
        statusBar: w.statusBar(),
        ...(i > 0 ? { bounds: boundsOf(w.view) } : {}),
      })),
      documents: store
        .documents()
        .filter(d => !kinds.get(d.kind)?.transient)
        .map(d => ({ id: d.id, kind: d.kind, name: d.name, data: store.get(d.id)!, selection: store.selection(d.id) })),
      ...(store.active() ? { activeDocument: store.active() } : {}),
      editorPlugins,
      project: project.snapshot(),
    };
  }
  async function save(o: { final?: boolean } = {}) {
    if (frozen || !first) return;
    clearTimeout(saveTimer);
    const text = JSON.stringify(snapshot());
    // Closing the app closes its other windows; the session keeps them.
    if (o.final) frozen = true;
    if (text === lastSaved) return;
    lastSaved = text;
    await writeFile('session.json', text);
  }
  function scheduleSave() {
    if (frozen) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => void save(), 400);
  }
  store.onChange(scheduleSave);
  undo.onChange(scheduleSave);
  project.onChange(scheduleSave);
  // Editors keep their own state (scroll, expanded folders) and do not announce it: read it now and then.
  const autosave = setInterval(() => void save(), 3000);

  /**
   * Window > New Window opens the biggest Area's editor in a child window about its size, as Blender does. New Main
   * Window opens a main window, with its own Top bar, on the next Workspace no window shows (a copy of this one if
   * every one is shown). Both show the same Documents as this one. A restored window says what it showed.
   */
  async function openWindow(
    from: Win | undefined,
    main: boolean,
    o: { layout?: Layout; workspace?: string; size?: { w: number; h: number }; bounds?: SavedWindow['bounds']; statusBar?: boolean; parent?: string; quiet?: boolean } = {},
  ): Promise<Win | false> {
    if (!from) return false;
    const fv = from.view;
    let layout = o.layout, workspace = o.workspace, w = o.size?.w ?? fv.outerWidth, h = o.size?.h ?? fv.outerHeight;
    if (main) {
      workspace ??= workspaces.find(x => !shownIn(x.id))?.id;
      if (!workspace) {
        const cur = wsOf(from.workspaceId()) ?? workspaces[0]!;
        const copy = { id: newWsId(), name: uniqueName(cur.name, names()), layout: structuredClone(layoutOf(cur)) };
        insertWs(copy, workspaces.indexOf(cur) + 1);
        workspace = copy.id;
      }
      layout = wsOf(workspace)!.layout;
    } else if (!layout) {
      const cur = from.capture();
      const px = toPixels(cur, from.size());
      const area = (id: string) => (px[id]?.w ?? 0) * (px[id]?.h ?? 0);
      const big = Object.values(cur.areas).sort((x, y) => area(y.id) - area(x.id))[0]!;
      layout = createLayout({ type: big.editor.type, state: big.editor.state });
      w = Math.max(480, (px[big.id]?.w ?? 600) + 16);
      h = Math.max(360, (px[big.id]?.h ?? 400) + 64);
    }
    const b = o.bounds ?? { x: fv.screenX + 40, y: fv.screenY + 40, w, h };
    // Opened by the first window, which holds the app: the desktop app allows new windows only from it.
    const p = await openPopup(first.view, { title: appTitle, left: b.x, top: b.y, width: b.w, height: b.h });
    if (!p) {
      if (!o.quiet) from.notify('The new window was blocked. Allow pop-ups for this site, then try again.', { kind: 'error' });
      return false;
    }
    const win = mountWindow(p.view, p.root, layout!, { main, workspace, statusBar: o.statusBar, parent: main ? undefined : o.parent ?? (from.main ? from.id : from.parent), onClose: p.stop });
    focusWindow(win);
    wsChanged();
    return win;
  }

  /** Draw a window of the app into `rootEl`, in the window `view`. */
  function mountWindow(
    view: Window,
    rootEl: HTMLElement,
    startLayout: Layout,
    o: { main: boolean; first?: boolean; workspace?: string; statusBar?: boolean; parent?: string; onClose?: () => void },
  ): Win {
    const wid = `w${++winSeq}`;
    let wsId = o.main ? o.workspace : undefined;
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
      const [statusOn, setStatusOn] = createSignal(o.statusBar ?? true);
      let statusNow = o.statusBar ?? true;
      const [wsSig, setWsSig] = createSignal(wsId);
      const tabsNow = () => workspaces.map(w => ({ id: w.id, name: w.name, elsewhere: (x => !!x && x.id !== wid)(shownIn(w.id)) }));
      const [tabs, setTabs] = createSignal(tabsNow());
      const onWs = () => setTabs(tabsNow());
      wsSubs.add(onWs);
      // The Project's name, and a dot while anything is unsaved, as most editors show it.
      const projNow = () => {
        const f = project.folder();
        const dirty = store.documents().some(d => !registry.kinds().get(d.kind)?.transient && project.unsaved(d.id));
        return { name: f?.name ?? 'Unsaved', dirty, saved: !!f };
      };
      const [proj, setProj] = createSignal(projNow());
      const titleFor = (p: ReturnType<typeof projNow>) => (view.document.title = `${p.dirty ? '● ' : ''}${p.name} — ${appTitle}`);
      const offProj = project.onChange(() => {
        const p = projNow();
        setProj(p);
        titleFor(p);
      });
      titleFor(proj());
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
        project,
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
        const ws = wsOf(wsId);
        if (ws) ws.layout = l;
      }
      /** Show another Workspace: this one's editors are closed, with their state kept in its Layout. */
      function showWorkspace(id: string) {
        const ws = wsOf(id);
        if (!ws || closed || !o.main || id === wsId) return;
        const old = wsOf(wsId);
        if (old) old.layout = capture(current);
        instances.disposeAll();
        activeId = hoverId = undefined;
        setActive(undefined);
        wsId = id;
        setWsSig(id);
        show(fit(ws.layout));
        wsChanged();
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
        // A main window's step belongs to its Workspace, wherever that is shown when it is undone.
        const target = wsId;
        const apply = (l: Layout) => (target ? applyLayout(target, l) : show(fit(l)));
        undo.push({ label, undo: () => apply(base), redo: () => apply(after) });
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
          wsSubs.delete(onWs);
          offProj();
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
        workspaceId: () => wsId,
        showWorkspace,
        remount: () => {
          if (closed) return;
          const l = capture(current);
          instances.disposeAll();
          activeId = hoverId = undefined;
          setActive(undefined);
          show(fit(l));
        },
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
          scheduleSave();
        },
        close: () => {},
        dispose: () => {},
      };

      // ---- Workspace tabs ----
      let tabsEl!: HTMLDivElement;
      const [editingWs, setEditingWs] = createSignal<string | null>(null);
      const [dragWs, setDragWs] = createSignal<string | null>(null);
      let dragged = false;
      const wsName = (id: string) => wsOf(id)?.name ?? '';
      const wsRun = (id: string, args: object) => wrun(id, args);
      function renameDone(id: string, el: HTMLInputElement, keep: boolean) {
        if (editingWs() !== id) return;
        setEditingWs(null);
        if (keep) run('workspace.rename', { workspace: id, name: el.value });
      }
      function tabDown(e: PointerEvent, id: string) {
        if (e.button !== 0) return;
        const x0 = e.clientX;
        dragged = false;
        const move = (ev: PointerEvent) => {
          if (!dragged && Math.abs(ev.clientX - x0) < 5) return;
          dragged = true;
          setDragWs(id);
        };
        const up = (ev: PointerEvent) => {
          view.removeEventListener('pointermove', move);
          view.removeEventListener('pointerup', up);
          setDragWs(null);
          if (!dragged) return;
          // The new place: how many of the other tabs have their middle left of the pointer.
          const others = [...tabsEl.querySelectorAll<HTMLElement>('.ck-wstab')].filter(t => t.dataset.ws !== id);
          const index = others.filter(t => (r => r.left + r.width / 2)(t.getBoundingClientRect()) < ev.clientX).length;
          run('workspace.move', { workspace: id, index });
        };
        view.addEventListener('pointermove', move);
        view.addEventListener('pointerup', up);
      }
      function tabMenu(e: MouseEvent, id: string) {
        e.preventDefault();
        const i = workspaces.findIndex(w => w.id === id);
        popup({ x: e.clientX, y: e.clientY }, [
          { header: wsName(id) },
          { label: 'Rename', run: () => setEditingWs(id) },
          { label: 'Duplicate', run: () => wsRun('workspace.add', { from: id }) },
          { label: 'Delete', disabled: workspaces.length < 2, run: () => run('workspace.delete', { workspace: id }) },
          'sep',
          { label: 'Move Left', disabled: i <= 0, run: () => run('workspace.move', { workspace: id, index: i - 1 }) },
          { label: 'Move Right', disabled: i >= workspaces.length - 1, run: () => run('workspace.move', { workspace: id, index: i + 1 }) },
          'sep',
          { label: 'Export…', run: () => wsRun('workspace.export', { workspace: id }) },
        ]);
      }
      function addMenu(el: HTMLElement) {
        popup(el, [
          { header: 'Add Workspace' },
          { label: 'Duplicate Current', disabled: !wsId, run: () => wsRun('workspace.add', { from: wsId }) },
          'sep',
          { header: 'Templates' },
          ...factory().map(t => ({ label: t.name, run: () => wsRun('workspace.add', { template: t.name }) })),
          'sep',
          { label: 'Import…', run: () => wsRun('workspace.import', {}) },
        ]);
      }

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
            <button
              type="button"
              class={['ck-project', { dirty: proj().dirty, none: !proj().saved }]}
              title={proj().saved ? `${proj().name}: the folder the Documents are saved in${proj().dirty ? ' (unsaved changes: Ctrl+S saves)' : ''}` : 'Not saved in a folder yet: Ctrl+S picks one'}
              onClick={() => run(proj().saved ? 'project.save' : 'project.saveAs')}
            >
              {proj().name}
              <span class="ck-dot" aria-label={proj().dirty ? 'unsaved changes' : undefined}>{proj().dirty ? '●' : ''}</span>
            </button>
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
            <div class="ck-wstabs" role="tablist" aria-label="Workspaces" ref={tabsEl}>
              <For each={tabs()}>
                {t => (
                  <Show
                    when={editingWs() === t.id}
                    fallback={
                      <button
                        type="button"
                        role="tab"
                        aria-selected={t.id === wsSig() ? 'true' : 'false'}
                        data-ws={t.id}
                        class={['ck-wstab', { active: t.id === wsSig(), elsewhere: t.elsewhere, dragging: dragWs() === t.id }]}
                        title={t.elsewhere ? `${t.name}: shown in another window` : `${t.name}: double-click to rename, drag to move, right-click for more`}
                        onPointerDown={e => tabDown(e, t.id)}
                        onClick={() => !dragged && wsRun('workspace.activate', { workspace: t.id })}
                        onDblClick={() => setEditingWs(t.id)}
                        onContextMenu={e => tabMenu(e, t.id)}
                      >
                        {t.name}
                      </button>
                    }
                  >
                    <input
                      class="ck-wsedit"
                      value={t.name}
                      aria-label="Workspace name"
                      size={Math.max(4, t.name.length + 1)}
                      ref={el => queueMicrotask(() => (el.focus(), el.select()))}
                      onKeyDown={e => {
                        e.stopPropagation();
                        if (e.key === 'Enter') renameDone(t.id, e.currentTarget, true);
                        if (e.key === 'Escape') renameDone(t.id, e.currentTarget, false);
                      }}
                      onBlur={e => renameDone(t.id, e.currentTarget, true)}
                    />
                  </Show>
                )}
              </For>
              <button type="button" class="ck-wsadd" title="Add Workspace" aria-label="Add Workspace" onClick={e => addMenu(e.currentTarget)}>
                +
              </button>
            </div>
            <span class="ck-spacer" />
            <button type="button" class="ck-tbtn" disabled={!undoLabel()} title={undoLabel() ? `Undo ${undoLabel()} (Ctrl+Z)` : 'Nothing to undo'} onClick={() => run('screen.undo')}>↶<span class="ck-tlabel"> Undo</span></button>
            <button type="button" class="ck-tbtn" disabled={!redoLabel()} title={redoLabel() ? `Redo ${redoLabel()} (Ctrl+Shift+Z)` : 'Nothing to redo'} onClick={() => run('screen.redo')}>↷<span class="ck-tlabel"> Redo</span></button>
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

  // The first window shows the Workspace asked for, else the one it showed last time, else the first.
  const saved0 = session?.windows[0];
  const startWs = workspaces.find(w => w.name === opts.start) ?? wsOf(saved0?.workspace) ?? workspaces[0]!;
  const firstWin = mountWindow(window, root, startWs.layout, { main: true, first: true, workspace: startWs.id, statusBar: saved0?.statusBar });
  activeWin = firstWin;
  for (const m of problems) {
    console.error(m);
    firstWin.notify(m, { kind: 'error' });
  }
  // Pop-ups are drawn by this page, so they cannot outlive it. Save first: the session keeps them.
  const closeAll = () => {
    void save({ final: true });
    for (const w of [...wins.values()]) if (w !== firstWin) w.close();
  };
  window.addEventListener('pagehide', closeAll);
  const onShow = (e: PageTransitionEvent) => e.persisted && (frozen = false);
  window.addEventListener('pageshow', onShow);

  // Reopen the other windows from last time. A browser blocks pop-ups nobody clicked for, unless they are allowed.
  if (session && session.windows.length > 1)
    void (async () => {
      const made: (Win | undefined)[] = [firstWin];
      let blocked = 0;
      for (const [i, sw] of session.windows.entries()) {
        if (i === 0) continue;
        if (sw.main && (!sw.workspace || shownIn(sw.workspace))) continue;
        const parent = sw.main ? undefined : made[sw.parent ?? 0]?.id;
        if (!sw.main && !parent) continue;
        const w = await openWindow(firstWin, sw.main, { ...(sw.main ? { workspace: sw.workspace } : { layout: sw.layout }), bounds: sw.bounds, statusBar: sw.statusBar, parent, quiet: true });
        made[i] = w || undefined;
        if (!w) blocked++;
      }
      focusWindow(firstWin);
      // Their Workspaces are kept; a child window's own Layout is not.
      if (blocked) firstWin.notify(`${blocked} ${blocked === 1 ? 'window' : 'windows'} from last time could not be reopened, because pop-ups are blocked. Their Workspaces are still in the tabs.`);
    })();

  return {
    commands, keymap, undo, data: store, files, menus, plugins: registry, settings,
    getLayout: () => firstWin.capture(),
    setLayout: l => firstWin.setLayout(l),
    windows: () => [...wins.values()].map(w => ({ id: w.id, main: w.main, ...(w.parent ? { parent: w.parent } : {}), ...(w.workspaceId() ? { workspace: w.workspaceId() } : {}), layout: w.capture() })),
    workspaces: () => workspaces.map(w => ({ id: w.id, name: w.name, ...(shownIn(w.id) ? { window: shownIn(w.id)!.id } : {}) })),
    save,
    notify: (m, o) => activeWin.notify(m, o),
    openUrl: url => {
      if (!activeWin.view.open(url, '_blank', 'noopener')) activeWin.notify(`Could not open ${url}`, { kind: 'error' });
    },
    dispose() {
      clearInterval(autosave);
      window.removeEventListener('pagehide', closeAll);
      window.removeEventListener('pageshow', onShow);
      closeAll();
      firstWin.dispose();
      registry.dispose();
    },
  };
}
