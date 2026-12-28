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
import { CommandRegistry, DataStore, KEYMAP_VERSION, Keymap, PluginRegistry, Settings, UndoStack, chordLabel, chordOf, isMacPlatform, normalizeChord, eachOf, readKeyChanges, type Command, type FormatInfo, type KindInfo, type KeyBinding, type KeyChange, type WhenContext } from '@chimerikal/core';
import { API_VERSION, type AttachmentsService, type DataService, type DocumentInfo, type DocumentTemplate, type EditorClipboard, type EditorContext, type FormatHost, type OutlineItem, type FilesService, type HistoryService, type Json, type MenuEntry, type MenuItemSpec, type MenusService, type Picture, type Plugin, type ProjectService, type SettingSpec, type TopBarMenu, type View3DService } from '@chimerikal/plugin-api';
import { Instances, type EditorSource } from './instances';
import { Menu, type MenuItem } from './menu';
import { createProperties, type HostField, type HostPanel } from './properties';
import { createFiles, type HostFiles } from './files';
import { Rich } from './rich';
import { openPopup } from './windows';
import { createFindBar, type FindBar, type FindMemory } from './findbar';
import { installTooltips, setTooltip, showTooltip, type TipOptions } from './tooltip';
import { openSearch, type SearchItem } from './search';
import { THEMES, TOKENS, applyTheme, readThemeFile, readThemeState, resolveTheme, themeFile, themeStateJSON, type ThemeState } from './theme';
import { SESSION_VERSION, editorTypes, readDefaults, readLayout, readSession, readWorkspaceFile, renameEditors, uniqueName, workspaceFile, type SavedWindow, type Session, type Workspace } from './session';
import { browserFileDialogs, decodeText, type FileDialogs } from './filedialogs';
import { besideOf, gather, maybeDocuments, pathOfAddress, type Incoming } from './dropped';
import { PAPERS, browserPrinter, paperOf, printable, type Paper, type Printer } from './print';
import { attachmentsIn, browserAttachments, createAttachments, typeOfFile } from './attachments';
import { pictureTaker } from './picture';
import { DELETE_KEY, createClipboard } from './clipboard';
import { linkTarget } from './links';
import { canShow, divide, editorsFor, PICTURES, reads, roomFor } from './opening';
import { ANY, endingsIn, fileTypes, giveEnding, openers, readChanges, setEndings, typeOf, writeChanges } from './filetypes';
import { DOC_FORMAT, VIEW, createProject, endingOf, readView, safeFileName } from './project';
import { mountSelector } from './docselector';
import { createPluginManager, opfsPluginStore, type PluginManager, type PluginStore } from './plugins';

/** Where the app keeps its files: `userprefs.json`, `theme.json`, `keymap.json`, `session.json`, `startup.json` and `plugins.json`. */
export interface ShellStorage {
  /** Undefined if the file does not exist. */
  read(name: string): Promise<string | undefined>;
  write(name: string, text: string): Promise<void>;
}

export interface ShellOptions {
  /** The Plugins built into the app: their manifests are read now, their code is loaded when first needed. */
  plugins: Plugin[];
  /**
   * The Plugins folder, where the user installs Plugins. Defaults to the browser's private storage for the site;
   * `null`: none, so nothing can be installed (Plugins can still be linked from a folder).
   */
  pluginStore?: PluginStore | null;
  /** How often to look for changes in linked Plugin folders, in ms (default 1000; 0: never). */
  watchPlugins?: number;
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
  /**
   * Zoom every window of the app, as a browser's own zoom does (the desktop app's webviews). With it, Preferences
   * have Resolution Scale; without it, the browser's zoom does the same job. Called again when a window opens.
   */
  zoom?: (scale: number) => unknown;
  /**
   * Folders on disk (`ctx.files`, the Project, linked Plugins). Defaults to the browser's File System Access API,
   * which only Chromium has; the desktop app passes its own, through the system's dialogs.
   */
  files?: HostFiles;
  /**
   * The host's own windows, when closing a pop-up from the page does not close the window itself (the desktop app's).
   * `list` gives an id for each window; the one a new pop-up adds is the one `destroy` closes.
   */
  windows?: { list(): Promise<string[]>; destroy(id: string): unknown };
  /** Saving and opening one text file (Workspace and theme files). Defaults to the browser's dialogs. */
  fileDialogs?: FileDialogs;
  /** Ask a question with OK and Cancel. Defaults to the browser's `confirm`, which the desktop app's pages cannot use. */
  ask?: (view: Window, message: string) => boolean | Promise<boolean>;
  /** How pages are printed, and made into PDFs. Defaults to the browser's print dialog. */
  printer?: Printer;
  /** Open a web, mail or phone address outside the app. Defaults to a new browser tab. */
  openUrl?: (view: Window, url: string) => unknown;
  /** What draws 3D pictures for Plugins (`ctx.view3d`). Loaded when one is first asked for; without it there are none. */
  view3d?: () => Promise<View3DService>;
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
  /** Installed and linked Plugins, and which are turned off. */
  pluginManager: PluginManager;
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
  notify(message: string, opts?: { kind?: 'info' | 'error'; area?: string }): void;
  dispose(): void;
}

type Corner = 'tl' | 'tr' | 'bl' | 'br';
type Overlay =
  | { kind: 'split'; area: string; dir: SplitDir; pos: number; ok: boolean; side: 'start' | 'end'; factor: number }
  | { kind: 'join'; keep: string; remove: string; ok: boolean; side: Side | null }
  | { kind: 'swap'; a: string; b: string }
  | { kind: 'drop'; area?: string }
  | { kind: 'edge'; orient: Divider['orient']; pos: number; from: number; to: number };
interface Toast { id: number; msg: string; kind: 'info' | 'error'; area?: string }

const DEFAULT_KEYS: KeyBinding[] = [
  { key: 'Ctrl+Space', command: 'screen.area.maximize' },
  { key: 'Mod+Z', command: 'screen.undo', when: '!ownUndo' },
  { key: 'Mod+Shift+Z', command: 'screen.redo', when: '!ownUndo' },
  { key: 'Ctrl+Y', command: 'screen.redo', when: '!ownUndo' },
  { key: 'F3', command: 'app.search' },
  { key: 'F6', command: 'screen.area.next' },
  { key: 'Shift+F6', command: 'screen.area.next', args: { back: true } },
  { key: 'Mod+P', command: 'data.print' },
  // The first three are the browser's too, and it does them (NATIVE).
  { key: 'Mod+X', command: 'edit.cut' },
  { key: 'Mod+C', command: 'edit.copy' },
  { key: 'Mod+V', command: 'edit.paste' },
  { key: 'Mod+D', command: 'edit.duplicate' },
  { key: 'Mod+A', command: 'edit.selectAll', when: '!inputFocused' },
  { key: 'Mod+F', command: 'find.open' },
  // Cmd+H hides the app on a Mac.
  { key: isMacPlatform() ? 'Mod+Alt+F' : 'Mod+H', command: 'find.open', args: { replace: true } },
  { key: 'Mod+G', command: 'find.next' },
  { key: 'Mod+Shift+G', command: 'find.previous' },
  { key: 'Escape', command: 'find.close' },
];

/** The app's own settings, shown first in Preferences. */
const APP_SETTINGS: Record<string, SettingSpec> = {
  'app.reducedMotion': {
    type: 'choice', default: 'system', title: 'Reduced Motion',
    description: 'Turn off movement in every editor. System follows the operating system’s setting.',
    options: [{ value: 'system', label: 'Same as system' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
  },
  'app.openIn': {
    type: 'choice', default: 'largest', title: 'Open Documents In',
    description: 'Where a Document opens when no editor on screen can show it.',
    options: [
      { value: 'largest', label: 'The largest Area' }, { value: 'split', label: 'A part of the largest Area' },
      { value: 'workspace', label: 'A Workspace with an editor for it' }, { value: 'window', label: 'A new window' },
    ],
  },
  // Shown as a Panel of its own: one field for each editor.
  'app.fileTypes': { type: 'text', default: '', title: 'File Types', hidden: true },
  'app.undoSteps': { type: 'number', default: 200, title: 'Undo Steps', description: 'How many steps Undo keeps.', min: 10, max: 1000, step: 10 },
  'app.undoPictures': { type: 'boolean', default: true, title: 'Undo Pictures', description: 'Keep a small picture of the Workspace with each Undo step, for its tooltip in the Undo History. They are in memory only.' },
  'app.paper': {
    type: 'choice', default: 'region', title: 'Paper Size', description: 'The paper Documents are printed on, and the size of the pages in a PDF.',
    options: [{ value: 'region', label: 'Usual for my region' }, ...Object.entries(PAPERS).map(([value, label]) => ({ value, label }))],
  },
  'app.pageNumbers': { type: 'boolean', default: true, title: 'Page Numbers', description: 'Number the pages of what is printed, and of PDFs.' },
  'app.tooltips': { type: 'boolean', default: true, title: 'Tooltips', description: 'Show a tooltip when the pointer rests on a button or other control.' },
  'app.tooltipDelay': { type: 'number', default: 500, title: 'Tooltip Delay', description: 'How long the pointer rests before the first tooltip shows. Moving on to the next control shows its tooltip at once.', min: 0, max: 2000, step: 50, unit: 'ms' },
  'app.commandTooltips': { type: 'boolean', default: false, title: 'Command Tooltips', description: 'Show the id of the Command a control runs, for writing Plugins and scripts (Blender’s Python Tooltips).' },
};

/** The Area corner's tooltip: a diagram in the theme's colours of a corner being dragged to split an Area. */
const CORNER_TIP = {
  title: 'Split or join Areas',
  text: 'Drag a corner into its Area to split it in two, or out over the Area next to it to join them. Shift+drag opens a copy of the Area in a new window.',
  media: {
    alt: 'A corner dragged to the left splits the Area with a vertical line.',
    width: 200,
    height: 100,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
  <rect x="1.5" y="1.5" width="197" height="97" rx="5" style="fill:var(--area-bg);stroke:var(--field-border)"/>
  <path d="M1.5 18V6.5a5 5 0 0 1 5-5h187a5 5 0 0 1 5 5V18z" style="fill:var(--header-bg)"/>
  <rect y="2" height="96" style="fill:var(--accent-soft)">
    <animate attributeName="x" values="112;112;197;112" keyTimes="0;.3;.4;1" dur="2.8s" repeatCount="indefinite"/>
    <animate attributeName="width" values="85;85;0;85" keyTimes="0;.3;.4;1" dur="2.8s" repeatCount="indefinite"/>
  </rect>
  <line y1="2" y2="98" style="stroke:var(--accent);stroke-width:2;stroke-dasharray:5 3">
    <animate attributeName="x1" values="112;112;197;112" keyTimes="0;.3;.4;1" dur="2.8s" repeatCount="indefinite"/>
    <animate attributeName="x2" values="112;112;197;112" keyTimes="0;.3;.4;1" dur="2.8s" repeatCount="indefinite"/>
  </line>
  <path d="M188 4h8v8" style="fill:none;stroke:var(--text-dim);stroke-width:1.5"/>
  <g>
    <animateTransform attributeName="transform" type="translate" values="-85 0;-85 0;0 0;-85 0" keyTimes="0;.3;.4;1" dur="2.8s" repeatCount="indefinite"/>
    <path d="M192 44l0 15 4-4 3 7 2.5-1-3-7h5.5z" style="fill:var(--text);stroke:var(--app-bg);stroke-width:1"/>
  </g>
</svg>`,
  },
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

/**
 * The Items of a Document whose kind has no code to list them: each field of its data, by JSON Pointer (the item
 * ids Properties reads too), a few levels deep.
 */
function deriveItems(data: Json, base = '', depth = 0): OutlineItem[] {
  if (!data || typeof data !== 'object' || depth > 3) return [];
  const entries: [string, Json][] = Array.isArray(data) ? data.map((v, i) => [String(i), v]) : Object.entries(data);
  return entries.slice(0, 200).map(([k, v]) => {
    const id = `${base}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`;
    const named = v && typeof v === 'object' && !Array.isArray(v) && typeof (v as { name?: unknown }).name === 'string' ? (v as { name: string }).name : undefined;
    const children = deriveItems(v, id, depth + 1);
    return {
      id,
      name: named ?? (Array.isArray(data) ? `[${k}]` : k),
      ...(named === undefined ? {} : { rename: `${id}/name` }),
      type: Array.isArray(v) ? 'list' : v === null ? 'null' : typeof v === 'object' ? 'record' : typeof v,
      ...(children.length ? { children } : {}),
    };
  });
}

const isMac = isMacPlatform();
/** A chord as this platform shows it (⇧⌘Z on a Mac). */
const keyLabel = (c: string | undefined) => (c ? chordLabel(c, isMac) : c);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
// By tag name, not instanceof: an element in another window may come from that window's classes.
const isTextInput = (el: Element | null) =>
  !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'range'].includes((el as HTMLInputElement).type)) || (el as HTMLElement).isContentEditable);
/** A text field undoes its own typing, unless an editor marks it as text of a Document (`data-undo="app"`). */
const ownUndo = (el: Element | null) => isTextInput(el) && !el!.closest('[data-undo="app"]');
/**
 * Keys that are left to the browser, which answers with an event of its own (`clipboard.listen`): only that may use the
 * system's clipboard without asking. On another key the Command does it.
 */
const NATIVE: Record<string, string> = { 'edit.cut': 'X', 'edit.copy': 'C', 'edit.paste': 'V' };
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
  /** The text the user is writing in, also while a menu they opened from there has the focus. */
  writing(): HTMLElement | undefined;
  /** What the editor worked in does with Cut, Copy and Paste itself. */
  clipboard(): EditorClipboard | undefined;
  /** The Workspace a main window shows. */
  workspaceId(): string | undefined;
  /** Show another Workspace (main windows). */
  showWorkspace(id: string): void;
  /** Start every editor again, with its state (after the Documents were replaced). */
  remount(): void;
  /** Close the editors of these types, keeping their state; the function returned opens them again. */
  restart(types: Set<string>): () => void;
  titleOf(key: string): string;
  size(): { w: number; h: number };
  current(): Layout;
  capture(): Layout;
  setLayout(l: Layout): void;
  commit(label: string, op: (l: Layout) => Layout | LayoutError): boolean;
  minFor(a: Area): { w: number; h: number };
  targetArea(id?: string): string;
  /** The Find bar of the Area that is searched now; none if no editor here has text to search. */
  find(): FindBar | undefined;
  pickSplit(dir: SplitDir): void;
  /** Move the keyboard to the next Area, or the one before with -1. */
  nextArea(by: 1 | -1): void;
  notify(msg: string, o?: { kind?: 'info' | 'error'; area?: string }): void;
  /**
   * Show a Document in an editor of its kind that is on screen: in `area` if it can, else the one worked in last. False if
   * there is none. `made`: not in one that only shows its text.
   */
  show(doc: string, area?: string, made?: boolean): boolean;
  /** Show it in an editor of this type: one on screen, else a new one beside `area` (default: the one worked in). */
  showIn(doc: string, type: string, area?: string): boolean;
  /** Show it in an editor of this type that takes the largest Area, or a part of it (`split`). */
  open(doc: string, type: string, split: boolean): boolean;
  /** The next editor made in this Area starts with the Document. */
  hand(area: string, doc: string): void;
  /** Whether an editor on screen shows the Document now. */
  displays(doc: string): boolean;
  /** Its Area gets another editor: that one goes on with the Document this one shows, if it can. */
  handOver(area: string): void;
  /** Something dragged from outside the app is over the window, or dropped on it. */
  fileDrag(e: DragEvent): void;
  /** The kind of Document the editor in an Area can be given. */
  shows(area: string | undefined): string | undefined;
  /** `closed` is called when it closes, however it does: before the item that was picked runs. */
  popup(anchor: HTMLElement | { x: number; y: number }, items: MenuItem[], closed?: () => void): void;
  /** Open Command search in this window, or focus it if it is open. */
  search(): void;
  barButton(menu: TopBarMenu): HTMLElement | undefined;
  statusBar(): boolean;
  setStatusBar(on: boolean): void;
  /** Close Window: refused for the first window, which holds the app. */
  close(): void;
  /** Take the window down, whichever it is. */
  dispose(): void;
}

/** An item as Plugins write it, for the app's menu. */
const menuItem = (it: MenuItemSpec): MenuItem => (it === 'separator' ? 'sep' : 'header' in it ? it : { label: it.label, sub: it.detail, checked: it.checked, disabled: it.disabled, run: it.run, tip: it.tooltip });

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
  const [prefsSaved, sessionSaved, startupSaved, themeSaved, keysSaved] = await Promise.all(['userprefs.json', 'session.json', 'startup.json', 'theme.json', 'keymap.json'].map(readFile));
  const pluginState = readFile('plugins.json');
  /** Editor types that took the place of others (a manifest's `was`): what was saved with an old one opens the new. */
  const was = new Map((opts.plugins ?? []).flatMap(p => (p.manifest.contributes?.editors ?? []).flatMap(e => (e.was ?? []).map(id => [id, e.id] as const))));
  const renamed = <T,>(v: T): T => (was.size ? renameEditors(v, was) : v);
  const session = opts.restore === false ? undefined : renamed(readSession(sessionSaved, problems));
  let userDefaults = renamed(readDefaults(startupSaved, problems));
  const writeFile = (name: string, text: string) =>
    storage.write(name, text).catch(e => {
      const m = `${name} could not be saved: ${e instanceof Error ? e.message : String(e)}`;
      console.error(m);
      if (activeWin) activeWin.notify(m, { kind: 'error' });
    });

  const baseMin = opts.minAreaPx ?? { w: 48, h: 30 };
  const undo = new UndoStack(undefined, () => commands.running);
  /** A kind's code, once there is a registry to ask. */
  let kindNow: (id: string) => KindInfo | undefined = () => undefined;
  const store = new DataStore(undo, (kind, data, o) => kindNow(kind)?.settle?.(data, o) ?? data);
  const files = opts.files ?? createFiles(() => activeWin?.view ?? window);
  const fileDialogs = opts.fileDialogs ?? browserFileDialogs;
  /** Only a plain yes is a yes: no window to ask in, or a question that fails, is a no. */
  const ask = async (message: string) => {
    try {
      return !!activeWin && (await (opts.ask ? opts.ask(activeWin.view, message) : activeWin.view.confirm(message))) === true;
    } catch (e) {
      activeWin.notify(`The question could not be shown, so nothing was done: ${e instanceof Error ? e.message : String(e)}`, { kind: 'error' });
      return false;
    }
  };
  const printer = opts.printer ?? browserPrinter;
  const jsonFile = (title: string) => ({ title, extensions: ['.json'] });
  if (session) {
    // Kinds that were renamed, as `was` above.
    const kindWas = new Map((opts.plugins ?? []).flatMap(p => (p.manifest.contributes?.documentKinds ?? []).flatMap(k => (k.was ?? []).map(w => [w.id, k.id] as const))));
    for (const d of session.documents) {
      store.add({ ...d, kind: kindWas.get(d.kind) ?? d.kind }, d.data);
      if (d.selection?.items.length) store.select(d.id, d.selection.items, d.selection.active);
    }
    if (session.activeDocument && store.info(session.activeDocument)) store.setActive(session.activeDocument);
  } else for (const d of opts.documents ?? []) store.add(d, d.data);
  const keymap = new Keymap(isMac);
  keymap.add(...DEFAULT_KEYS, ...(opts.keymap ?? []));
  // The user's changes to the keys (Preferences › Keymap), over every binding the app and Plugins make.
  keymap.setUser(readKeyChanges(keysSaved));
  const setKeys = (changes: KeyChange[]) => {
    keymap.setUser(changes);
    void writeFile('keymap.json', JSON.stringify({ version: KEYMAP_VERSION, changes: keymap.userChanges() }, null, 1));
    properties.refresh();
  };
  const settings = new Settings(prefsSaved, p => void writeFile('userprefs.json', JSON.stringify(p, null, 1)));
  // ---- the theme (§7.4): not a Preference value, since the user's colours are a set of tokens; kept in theme.json ----
  let theme: ThemeState = readThemeState(themeSaved);
  function setTheme(s: ThemeState) {
    theme = s;
    void writeFile('theme.json', JSON.stringify(themeStateJSON(s), null, 1));
    for (const w of wins.values()) applyTheme(w.view, s);
    properties.refresh();
  }
  const appTitle = opts.title ?? 'Chimerikal';

  // ---- windows ----
  const wins = new Map<string, Win>();
  let first!: Win;
  let activeWin!: Win;
  let winSeq = 0;
  /** What Find last looked for, the same in every Area and window. */
  const findMemory: FindMemory = { text: '', by: '' };
  const focusWindow = (w: Win) => (activeWin = w);

  const whenContext = (): WhenContext => {
    const c: WhenContext = { ...(activeWin ? activeWin.when() : {}), 'undo.can': undo.labels.done.length > 0 || store.editing, 'redo.can': undo.labels.undone.length > 0, ...clipboard?.when() };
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
  }, () => pluginPreferences(), (anchor, items) => ([...wins.values()].find(w => w.view.document === anchor.ownerDocument) ?? activeWin).popup(anchor, items.map(menuItem)), file => attachments.add(file, file.name));
  const history: HistoryService = { steps: () => undo.steps(), position: () => undo.position, goTo: n => undo.goTo(n), all: () => undo.all(), goToStep: id => void undo.goToStep(id), picture: id => undo.picture(id), onChange: f => undo.onChange(f) };
  let clipboard: ReturnType<typeof createClipboard> | undefined;
  /** Documents for editors and Plugins (an editor adds `show`). */
  const itemLists = new WeakMap<object, { by: unknown; list: OutlineItem[] }>();
  const paintings = new WeakMap<object, { by: unknown; version: unknown; of: Map<string, Picture | undefined> }>();
  const dataApi: Omit<DataService, 'show' | 'selector' | 'initial'> = {
    documents: () => store.documents(),
    info: d => store.info(d),
    get: d => store.get(d),
    add: (d, v) => store.add(d, v),
    change: (d, label, edit) => store.change(d, label, edit),
    convert: (d, kind, data, label, name) => {
      const file = project.pathOf(d);
      // Only a plain file goes by its whole name.
      store.convert(d, kind, data, label, name ?? (registry.kind(kind)?.plain ? (store.info(d)?.name ?? '') : bareName(d)));
      if (file) activeWin.notify(`At the next Save, <b>${project.fileName(d)}</b> takes the place of <b>${file}</b>. Undo changes it back.`);
    },
    set: (d, p, v, label) => void run('data.set', { doc: d, path: p, value: v, ...(label ? { label } : {}) }),
    preview: (d, p, v) => store.preview(d, p, v),
    endPreview: d => store.endPreview(d),
    reload: (d, v) => store.reload(d, v),
    selection: d => store.selection(d),
    select: (d, items, act) => store.select(d, items, act),
    active: () => store.active(),
    setActive: d => store.setActive(d),
    onChange: f => store.onChange(f),
    defer: (d, commit) => store.defer(d, commit),
    flush: d => store.flush(d),
    kinds: () =>
      [...registry.kinds().values()].map(k => ({
        id: k.id,
        title: k.title,
        ...(k.extension ? { extension: k.extension } : {}),
        ...(k.transient ? { transient: true } : {}),
        ...(k.plain ? { plain: true } : {}),
        ...(k.paintable ? { pictures: true } : {}),
        ...(k.retired ? { retired: true } : {}),
        templates: registry.templates().filter(t => t.kind === k.id).map(t => ({ id: t.id, title: t.title })),
        formats: formatsOf(k.id),
        editors: showers(k).map(e => ({ id: e.id, title: e.title })),
      })),
    place(d, item) {
      const info = store.info(d), k = info && registry.kind(info.kind);
      try {
        return k?.place?.(store.get(d) ?? null, item);
      } catch (e) {
        console.error(`The ${k!.title} Document kind could not say where an Item is`, e);
        return undefined;
      }
    },
    itemAt(d, at) {
      const info = store.info(d), k = info && registry.kind(info.kind);
      try {
        return k?.itemAt?.(store.get(d) ?? null, at);
      } catch (e) {
        console.error(`The ${k!.title} Document kind could not say which Item is at a place`, e);
        return undefined;
      }
    },
    items: d => {
      const info = store.info(d);
      if (!info) return [];
      const k = registry.kind(info.kind);
      const data = store.get(d) ?? null;
      if (k?.items) {
        // Asked for every Document whenever one changes: the same data has the same Items.
        const had = typeof data === 'object' && data ? itemLists.get(data) : undefined;
        if (had?.by === k.items) return had.list;
        try {
          const list = k.items(data);
          if (typeof data === 'object' && data) itemLists.set(data, { by: k.items, list });
          return list;
        } catch (e) {
          console.error(`The ${k.title} Document kind could not list its Items`, e);
          return [];
        }
      }
      if (!k) return deriveItems(data);
      // A kind that names its Items its own way but cannot list them, or whose code is not loaded yet: none to show.
      if (k.describe || k.itemName || registry.status(k.plugin) !== 'active') return [];
      return deriveItems(data);
    },
    pictures(d) {
      const info = store.info(d), k = info && registry.kind(info.kind);
      try {
        return k?.pictures?.list(store.get(d) ?? null) ?? [];
      } catch (e) {
        console.error(`The ${k!.title} Document kind could not list its pictures`, e);
        return [];
      }
    },
    picture(d, item) {
      const info = store.info(d), k = info && registry.kind(info.kind), data = store.get(d) ?? null;
      if (!k?.pictures) return undefined;
      const key = typeof data === 'object' && data ? data : undefined, version = k.pictures.version?.(), was = key && paintings.get(key);
      const had = was?.by === k.pictures && was.version === version ? was : undefined;
      if (had?.of.has(item)) return had.of.get(item);
      let made: Picture | undefined;
      try {
        made = k.pictures.get(data, item);
      } catch (e) {
        console.error(`The ${k.title} Document kind could not give a picture`, e);
      }
      if (key) (had ?? paintings.set(key, { by: k.pictures, version, of: new Map() }).get(key)!).of.set(item, made);
      return made;
    },
    paint(d, item, layer, cells, label) {
      const k = registry.kind(store.info(d)?.kind ?? '');
      if (!k?.pictures) throw new Error('There is no picture in this Document.');
      store.change(d, label, (draft: Json) => k.pictures!.paint(draft, item, layer, cells));
    },
    editMenu: o => clip.menu(o),
  };

  const clip = (clipboard = createClipboard({
    store,
    kind: id => registry.kind(id),
    items: d => dataApi.items(d),
    run: (id, a) => void run(id, a),
    can: id => commands.enabled(id),
    keys: id => keyLabel(keymap.chordsFor(id)[0]),
    notify: (m, o) => activeWin.notify(m, o),
    writing: () => activeWin?.writing(),
    own: () => activeWin?.clipboard(),
    system: { read: () => activeWin.view.navigator.clipboard.readText(), write: t => activeWin.view.navigator.clipboard.writeText(t) },
  }));

  // ---- the Project: the folder on disk the Documents are saved in ----
  const project = createProject({
    files, store, undo,
    kinds: () => registry.kinds(),
    notify: (m, o) => activeWin.notify(m, o),
    confirm: ask,
    attachments: { save: (doc, data, to) => attachments.save(doc, data, to), hold: (data, from) => attachments.hold(data, from), clear: () => attachments.clear() },
    keepSession: () => save(),
    prepare: kind => registry.activateFor('kind', kind),
    fileKind: name => typeOf(typesNow(), name)?.kind ?? null,
    look: name => {
      const looks = registry.formats().filter(f => f.opens && f.import), given = typeOf(typesNow(), name)?.kind;
      // The kind's own files are opened as what they are, though it also has a format for looking at others.
      const k = registry.kind(given ?? ''), own = !!k?.plain && [k.extension, ...(k.opens ?? [])].some(e => e && name.toLowerCase().endsWith(e));
      const format = looks.find(f => endingIn(f, name)) ?? (own ? undefined : looks.find(f => f.kind === given));
      return format && { kind: format.kind, read: async (folder, path) => {
        const code = await formatCode(format), notes: string[] = [];
        if (!code?.read) throw new Error('the plugin for it could not start.');
        const get = async (p: string) => new File([await files.readBlob(folder, p)], baseName(p), { type: typeOfFile(p) });
        const host = { ...formatHost(notes), beside: async (address: string) => (p => (p ? get(p).catch(() => undefined) : undefined))(pathOfAddress(path, address)) };
        const data = await code.read(await get(path), host);
        if (notes.length) activeWin.notify(andOthers(notes).trim(), { kind: 'error' });
        return { name: freshName(format.kind, name.slice(0, name.length - (endingIn(format, name) ?? endingOf(name)).length) || name), data };
      } };
    },
    // Editors hold on to their Documents: start every one again on the new ones, as Blender does on loading a file.
    replaced: () => wins.forEach(w => w.remount()),
  });
  // ---- which editor a file opens in: Preferences › File Types ----
  const known = () => ({ editors: registry.editors().map(e => ({ id: e.id, title: e.title, plugin: e.plugin, shows: showsOf(e.id) })), kinds: [...registry.kinds().values()], formats: registry.formats() });
  const fileChanges = () => readChanges(settings.get<string>('app.fileTypes'));
  const typesNow = () => fileTypes(known(), fileChanges());
  const isOwnFile = (name: string) => [...registry.kinds().values()].some(k => !k.transient && [...(k.plain ? [] : [k]), ...(k.was ?? [])].some(x => !!x.extension && name.toLowerCase().endsWith(x.extension)));
  /** The editor the user gave the files of a Document's type to, where that is another than its kind goes to by itself. */
  const givenTo = (doc: string): string | undefined => {
    const path = project.pathOf(doc) ?? project.looksAt(doc), kind = registry.kind(store.info(doc)?.kind ?? '');
    if (path === undefined || !kind || isOwnFile(path)) return undefined;
    const type = typeOf(typesNow(), baseName(path)), editor = type && fileChanges().has(type.ending) ? type.editor : undefined;
    return editor && canShow({ shows: showsOf(editor) }, kind) ? editor : undefined;
  };
  const opensIn: ProjectService['opensIn'] = path => {
    const name = baseName(path);
    if (isOwnFile(name)) return undefined;
    const type = typeOf(typesNow(), name), ending = type && type.ending !== ANY ? type.ending : endingOf(name).toLowerCase();
    return ending ? { ending, ...(type?.editor ? { editor: type.editor } : {}), editors: openers(known()).map(e => ({ id: e.id, title: e.title })) } : undefined;
  };
  const attachments = createAttachments({
    files,
    store: browserAttachments(),
    homes: doc => project.homes(doc),
    used: () => new Set(store.documents().flatMap(x => [...attachmentsIn(store.get(x.id))])),
    notify: (m, o) => (activeWin ? activeWin.notify(m, o) : problems.push(m)),
  });
  const view3d: View3DService = {
    open: async (canvas, o) => {
      if (!opts.view3d) throw new Error('This app shows no 3D.');
      return (await opts.view3d()).open(canvas, o);
    },
  };
  const attachmentsApi: AttachmentsService = { add: attachments.add, get: attachments.get, onChange: attachments.onChange };
  /** A template's data, with its files where Documents find theirs. */
  const fromTemplate = (t: DocumentTemplate) => {
    for (const [ref, file] of Object.entries(t.attachments?.() ?? {})) void attachments.keep(ref, file);
    return t.data();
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
  /** The format a kind's Documents are printed from. */
  const pageFormat = (kind: string | undefined) => registry.formats().find(f => f.print && f.kind === kind);
  /** A PDF is the app's own format, for every kind that can be printed. */
  const PDF = 'app.pdf';
  const allFormats = (kind: string | undefined): FormatInfo[] => {
    const page = pageFormat(kind);
    return [...registry.formats().filter(f => f.kind === kind), ...(page ? [{ id: PDF, kind: page.kind, title: 'PDF', extensions: ['.pdf'], export: true, plugin: page.plugin }] : [])];
  };
  const formatsOf = (kind: string) =>
    allFormats(kind).map(f => ({ id: f.id, title: f.title, ...(f.import ? { import: true } : {}), ...(f.export ? { export: true } : {}) }));
  /** The File menu's New, one for each kind of Document, then Import, and an Export for each format the active Document can be written in. */
  function formatEntries(): MenuEntry[] {
    const doc = store.active();
    const kind = doc && store.info(doc)?.kind;
    const at = { menu: 'file', group: 'format' } as const;
    return [
      // Not what only mirrors something else, such as a folder on disk.
      ...[...registry.kinds().values()].filter(k => !k.transient && !k.retired).map((k, i): MenuEntry => ({ menu: 'file', group: 'new', command: 'data.new', args: { kind: k.id, show: true }, label: `New ${k.title}`, order: 1 + i / 100 })),
      { ...at, command: 'data.import', order: 17 },
      ...allFormats(kind).filter(f => f.export).map((f, i): MenuEntry => ({ ...at, command: 'data.export', args: { format: f.id }, label: `Export as ${f.title}…`, order: 18 + i / 100 })),
      { ...at, command: 'data.print', order: 19 },
    ];
  }
  const allEntries = () => [...entries, ...formatEntries()];
  /** A menu's items now: only Commands that exist, once each, sorted, with separators between groups. */
  function menuItems(menu: TopBarMenu): MenuItem[] {
    const seen = new Set<string>();
    const list = allEntries()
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
      const keys = keyLabel(keymap.chordsFor(e.command, e.args)[0]) ?? e.keys;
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

  /** The Commands of the last runs from Command search, the newest first. */
  const recentSearch: string[] = [];
  /**
   * What Command search offers: every item of every menu, once (the `search` menu has no button and is only here).
   * A menu item runs as it is, so nothing here needs arguments it cannot have.
   */
  function searchItems(): SearchItem[] {
    const seen = new Set<string>();
    const out: SearchItem[] = [];
    for (const e of allEntries()) {
      const c = commands.get(e.command);
      const id = e.command + JSON.stringify(e.args ?? null);
      if (!c || seen.has(id)) continue;
      seen.add(id);
      const keys = keyLabel(keymap.chordsFor(e.command, e.args)[0]) ?? e.keys;
      const path = TOP_MENUS.find(m => m.id === e.menu)?.label;
      out.push({
        id,
        label: e.label ?? c.title,
        ...(path ? { path } : {}),
        command: e.command,
        ...(e.args !== undefined ? { args: e.args } : {}),
        ...(keys ? { keys } : {}),
        disabled: !commands.enabled(e.command),
        run: () => {
          const w = activeWin;
          try {
            const r = commands.run(e.command, e.args === undefined ? undefined : structuredClone(e.args));
            if (!r.ran) w.notify(`“${e.label ?? c.title}” cannot run now.`, { kind: 'error' });
            else if (r.result instanceof Promise) r.result.catch(err => w.notify(err instanceof Error ? err.message : String(err), { kind: 'error' }));
          } catch (err) {
            w.notify(err instanceof Error ? err.message : String(err), { kind: 'error' });
          }
        },
      });
    }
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
  // Lists in a Document, for Properties: `path` ends in the place in the list.
  command<{ doc: string; path: string; value: Json; label?: string }>({ id: 'data.insert', title: 'Add to List', run: a => store.insertAt(a.doc, a.path, a.value, a.label) });
  command<{ doc: string; path: string; label?: string; tidy?: boolean }>({ id: 'data.remove', title: 'Remove from List', run: a => store.removeAt(a.doc, a.path, a.label, a.tidy) });
  command<{ doc: string; path: string; to: number; label?: string }>({ id: 'data.move', title: 'Move in List', run: a => store.moveAt(a.doc, a.path, a.to, a.label) });
  command<{ doc: string; name: string }>({ id: 'data.rename', title: 'Rename Document', run: a => store.rename(a.doc, project.nameFor(a.doc, a.name)) });
  // New, Duplicate and Delete are Undo steps; the new Document becomes the active one.
  const docNames = () => store.documents().map(d => d.name);
  /** A name no Document has yet: a number goes before the ending of a plain file's name. */
  const freshName = (kind: string, name: string, taken = docNames()) => uniqueName(name, taken, registry.kind(kind)?.plain ? endingOf(name) : '');
  /** A Document's name without the ending that a plain file's has. */
  const bareName = (doc: string) => {
    const { kind, name } = store.info(doc)!;
    return registry.kind(kind)?.plain ? name.slice(0, name.length - endingOf(name).length) : name;
  };
  /** A Document asked for while no editor could show it: the next editor of its kind that opens does. */
  let awaited: string | undefined;
  /** Show a Document on screen: where it is already, else in an editor of its kind, in this window before others. */
  function showDocument(w: Win, doc: string, area?: string): boolean {
    awaited = undefined;
    const kind = registry.kind(store.info(doc)?.kind ?? ''), text = onlyText(doc);
    const others = [...wins.values()].filter(x => x !== w);
    // An editor that reads it, if there is one, is worth opening. One that shows its text does where there is none.
    const made = !!kind && !text && !!showers(kind)[0] && reads(showers(kind)[0]!, kind);
    const inOne = (made: boolean) => {
      if ((!area && w.displays(doc)) || w.show(doc, area, made)) return true;
      const other = others.find(x => x.displays(doc)) ?? others.find(x => x.show(doc, undefined, made));
      other?.view.focus();
      return !!other;
    };
    if (inOne(made) || openAnew(w, doc) || (made && inOne(false))) return true;
    awaited = doc;
    return false;
  }
  /** What the editors of Plugins that do not say so in their manifest turned out to show, once they were on screen. */
  const learned = new Map<string, string[]>();
  /** What an editor tells `data.selector`, as a manifest says it. */
  const showsBy = (o: { kind: string | readonly string[]; plain?: boolean | readonly string[]; pictures?: boolean } | undefined): string[] =>
    !o ? [] : [...[o.kind].flat(), ...(o.plain === true ? ['*'] : (o.plain || []).map(e => `*${e}`)), ...(o.pictures ? [PICTURES] : [])];
  const showsOf = (type: string) => registry.editor(type)?.shows ?? learned.get(type);
  const showers = (kind: KindInfo, text = false) => editorsFor(registry.editors().map(e => ({ id: e.id, title: e.title, plugin: e.plugin, shows: showsOf(e.id) })), kind, text);
  /** Text is all there is to see in it: nothing in it was understood by the editor made for its kind. */
  const onlyText = (doc: string) => {
    const kind = registry.kind(store.info(doc)?.kind ?? ''), data = store.get(doc) as { text?: unknown } | null | undefined;
    return !!kind?.items && typeof data?.text === 'string' && data.text.trim() !== '' && !dataApi.items(doc).length;
  };
  /** Open a Document in a new editor, where the Preference `app.openIn` says. False if there is none for it. */
  function openAnew(w: Win, doc: string, as?: string): boolean {
    const kind = registry.kind(store.info(doc)?.kind ?? '');
    const type = as ?? (kind && showers(kind, onlyText(doc))[0]?.id);
    if (!type || !kind) return false;
    const how = settings.get<string>('app.openIn');
    if (how === 'window') {
      const layout = createLayout({ type });
      // A browser may refuse the window. Then it goes here.
      void openWindow(w, false, { layout, quiet: true, size: { w: Math.min(900, w.view.outerWidth), h: Math.min(700, w.view.outerHeight) }, give: { area: Object.keys(layout.areas)[0]!, doc } }).then(x => x || w.closed || w.open(doc, type, false));
      return true;
    }
    if (how === 'workspace') {
      const to = w.main ? w : [...wins.values()].find(x => x.id === w.parent && x.main);
      const has = (x: Workspace, can: (t: string) => boolean) => Object.values(x.layout.areas).find(a => can(a.editor.type));
      const free = workspaces.filter(x => !shownIn(x.id));
      const ws = free.find(x => has(x, t => t === type));
      if (to && ws) {
        to.hand(has(ws, t => t === type)!.id, doc);
        to.showWorkspace(ws.id);
        if (to !== w) to.view.focus();
        return true;
      }
    }
    return w.open(doc, type, how === 'split');
  }
  /** The same, as the user asks for it: it becomes the active one, and they are told if it cannot be seen yet. */
  function bringUp(w: Win, info: DocumentInfo, area?: string): boolean {
    store.setActive(info.id);
    const given = area === undefined ? givenTo(info.id) : undefined;
    const seen = (!!given && w.showIn(info.id, given)) || showDocument(w, info.id, area);
    if (!seen) w.notify(`No editor here is known to show ${registry.kind(info.kind)?.title ?? info.kind} Documents. “${info.name}” will show in the next one you open that can.`);
    return seen;
  }
  command<W & { doc?: string; area?: string; editor?: string }>({
    id: 'data.show', title: 'Show Document',
    run: a => {
      const w = winOf(a);
      const info = store.info(a?.doc ?? store.active() ?? '');
      // In an editor of one type, such as a Text Editor for the text of data: beside this one if none is on screen.
      if (w && info && a?.editor) return w.showIn(info.id, a.editor, a.area);
      if (w && !info) w.notify(a?.doc ? `There is no Document “${a.doc}”.` : 'No Document is active.', { kind: 'error' });
      return !!w && !!info && bringUp(w, info, a?.area);
    },
  });
  command<{ kind?: string; template?: string; name?: string; data?: Json; show?: boolean; dir?: string }>({
    id: 'data.new', title: 'New Document',
    run: a => {
      const t = a?.template !== undefined ? registry.templates().find(x => x.id === a.template) : undefined;
      if (a?.template !== undefined && !t) return activeWin.notify(`There is no template called “${a.template}”.`, { kind: 'error' }), false;
      const k = registry.kind(t?.kind ?? a?.kind ?? '');
      if (!k) return activeWin.notify(`There is no kind of Document called “${t?.kind ?? a?.kind}”.`, { kind: 'error' }), false;
      // What a new one holds comes from code (the template's Plugin, or the kind's): load it first, then run again,
      // so the call in the Undo History is the one the user made.
      const owner = t ? t.plugin : a.data === undefined ? k.plugin : undefined;
      const st = owner && registry.status(owner);
      if (owner && st !== 'active' && st !== 'failed') return registry.activate(owner).then(() => commands.run('data.new', a).result);
      const code = t && registry.template(t.id);
      const data = t ? code && fromTemplate(code) : (a.data ?? k.create?.() ?? {});
      if (data === undefined) return false;
      const id = store.create({ kind: k.id, name: freshName(k.id, a.name ?? t?.title ?? k.title) }, data, `New ${t ? t.title : k.title}`);
      if (a.dir) project.place(id, a.dir);
      store.setActive(id);
      if (a.show) bringUp(activeWin, store.info(id)!);
      return id;
    },
  });
  // Files of other apps' formats (a Plugin's `formats`). The Plugin reads and writes; the dialogs, the Document made
  // and what the user is told are the same for all.
  const andOthers = (notes: string[]) => [...new Set(notes)].map(n => ` ${n}`).join('');
  const why = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const formatHost = (notes: string[], doc?: string, beside?: (address: string) => File | undefined): FormatHost => ({
    text: decodeText,
    beside: async address => beside?.(address),
    keep: attachments.add,
    attachment: async ref => (doc ? attachments.get(doc, ref) : undefined),
    warn: m => void notes.push(m),
  });
  /** The formats' code, loaded if it has to be. */
  const formatCode = async (f: FormatInfo) => {
    await registry.activate(f.plugin);
    return registry.format(f.id);
  };
  command<W & { kind?: string | string[]; format?: string }>({
    id: 'data.import', title: 'Import Document…', when: 'data.canImport',
    run: async a => {
      const w = winOf(a);
      const offered = registry.formats().filter(f => f.import && (a?.kind === undefined || [a.kind].flat().includes(f.kind)) && (a?.format === undefined || f.id === a.format));
      if (!w) return false;
      if (!offered.length) return w.notify('No plugin here can import that.', { kind: 'error' }), false;
      // One that takes them all first: two kinds of Document can read the same files.
      const types = [...new Map(offered.map(f => [f.title, { title: f.title, extensions: f.extensions }])).values()];
      const every = { title: 'All that can be imported', extensions: endingsOf(offered) };
      let files: File[];
      try {
        files = await fileDialogs.open(w.view, types.length > 1 ? [every, ...types] : types, true);
      } catch (e) {
        return w.notify(`That cannot be imported: ${why(e)}`, { kind: 'error' }), false;
      }
      return importFiles(w, files.map(file => ({ path: file.name, file })), { offered });
    },
  });
  command<{ documents: { kind: string; name: string; data: Json }[] }>({
    id: 'data.add', title: 'Add Documents',
    run: a => {
      const names = docNames();
      const docs = (a?.documents ?? []).map(d => {
        const name = freshName(d.kind, d.name, names);
        names.push(name);
        return { kind: d.kind, name, data: d.data };
      });
      const not = docs.find(d => !registry.kind(d.kind));
      if (not) return activeWin.notify(`There is no kind of Document called “${not.kind}”.`, { kind: 'error' }), false;
      const ids = store.createAll(docs, `Add ${docs.length} Documents`);
      store.setActive(ids[0]);
      return ids;
    },
  });
  const endingsOf = (formats: readonly FormatInfo[]) => [...new Set(formats.flatMap(f => f.extensions))];
  const endingIn = (f: FormatInfo, name: string) => f.extensions.find(x => name.toLowerCase().endsWith(x));
  const baseName = (path: string) => path.split('/').pop()!;
  /** "a, b and 3 others" */
  const listed = (names: string[], most = 3) => (names.length > most + 1 ? `${names.slice(0, most).join(', ')} and ${names.length - most} others` : names.join(', ').replace(/, ([^,]*)$/, ' and $1'));
  const MOST_AT_ONCE = 500;
  /**
   * Make Documents of the files that came together, from the dialog or a drop: those a format can read. The others may
   * be pictures of theirs (`FormatHost.beside`). `area`: where they were dropped, which also says what a file that
   * more than one kind reads should be. Returns the new Document's id, or all of them.
   */
  async function importFiles(w: Win, files: Incoming[], o: { offered: FormatInfo[]; area?: string; folders?: string[] }): Promise<string | string[] | false> {
    const loose = (f: Incoming) => !f.path.includes('/');
    const cannot = (m: string) => (w.notify(m, { kind: 'error' }), false as const);
    // The settings beside a plain file come with it.
    const paths = new Set(files.map(f => f.path));
    const list = files.filter(f => !(f.path.endsWith(VIEW) && paths.has(f.path.slice(0, -VIEW.length)))).map(f => ({ ...f, name: baseName(f.path), fits: o.offered.filter(x => endingIn(x, f.path)) }));
    const readable = list.filter(f => f.fits.length);
    if (!readable.length) {
      if (o.folders?.length) return cannot(`${listed(o.folders)}: nothing in there can be imported.`);
      return files.length ? cannot(`${listed(list.map(f => f.name))} cannot be imported: only ${endingsOf(o.offered).join(', ')} can.`) : false;
    }
    if (readable.length > MOST_AT_ONCE) return cannot(`That is ${readable.length.toLocaleString('en')} files to import. At most ${MOST_AT_ONCE} can be imported at once.`);
    // What to make of a file that two kinds read: what the Area it was dropped on shows, or else ask, once for each choice.
    const here = w.shows(o.area);
    const chosen = new Map<string, FormatInfo>();
    for (const f of readable) {
      const choice = f.fits.map(x => x.id).join();
      if (chosen.has(choice)) continue;
      const same = readable.filter(x => x.fits.map(y => y.id).join() === choice);
      const pick = f.fits.length === 1 ? f.fits[0] : (f.fits.find(x => x.kind === here) ?? (await pickFormat(w, same.length > 1 ? `${same.length} files` : f.name, f.fits)));
      if (!pick) return false;
      chosen.set(choice, pick);
    }
    if (readable.length > 10) w.notify(`Importing ${readable.length} files…`);
    /** Files that became part of another: a picture of a Document. */
    const lent = new Set<string>();
    // The formats' code first: if a Plugin cannot start, the registry has said why.
    for (const f of chosen.values()) if (!(await formatCode(f))?.read) return false;
    type Read = { name: string; own: string[]; failed?: string; doc?: { kind: string; name: string; data: Json } };
    const read = async (f: (typeof readable)[number]): Promise<Read> => {
      const format = chosen.get(f.fits.map(x => x.id).join())!;
      const own: string[] = [];
      try {
        const data = await registry.format(format.id)!.read!(f.file, formatHost(own, undefined, address => {
          const file = besideOf(f.path, address, files);
          if (file) lent.add(file.name);
          return file;
        }));
        const k = registry.kind(format.kind), ending = endingIn(format, f.name)!;
        if (!k?.plain) return { name: f.name, own, doc: { kind: format.kind, name: f.name.slice(0, -ending.length) || f.name, data } };
        // A plain file is its text, and may have settings of this app beside it. An ending that is not the usual one of
        // its kind stays in the name: it says what the text is written in.
        const beside = besideOf(f.path, encodeURIComponent(f.name + VIEW), files);
        const view = beside && readView(await beside.text());
        if (view && 'error' in view) own.push(`its settings were left out, as ${view.error}.`);
        return { name: f.name, own, doc: { kind: format.kind, name: ending === k.extension || !(k.opens ?? []).some(o => o === '*' || o === ending) ? f.name.slice(0, -ending.length) || f.name : f.name, data: { ...(data as { [key: string]: Json }), ...(view && 'data' in view ? { beside: view.data } : {}) } } };
      } catch (e) {
        return { name: f.name, own, failed: `${f.name} cannot be imported: ${why(e)}` };
      }
    };
    const all = await eachOf(readable, read);
    // One that is in another is a part of that, such as a picture of a page.
    const done = all.filter(r => r.doc && !lent.has(r.name)), made = done.map(r => r.doc!), failed = all.flatMap(r => r.failed ?? []);
    const notes = done.flatMap(r => r.own), lacking = done.filter(r => r.own.length).map(r => r.name);
    // What was dropped on its own and nothing became of. In a folder, other files are to be expected.
    const left = list.filter(f => !f.fits.length && loose(f) && !lent.has(f.name)).map(f => f.name);
    const also = `${failed.length ? ` ${failed.slice(0, 3).join(' ')}${failed.length > 3 ? ` So cannot ${failed.length - 3} others.` : ''}` : ''}${left.length ? ` Left out: ${listed(left)}.` : ''}`;
    if (!made.length) return cannot(also.trim());
    const one = made.length === 1;
    const ids = one ? commands.run('data.new', { ...made[0]! }).result : commands.run('data.add', { documents: made }).result;
    if (ids === false || ids === undefined) return false;
    const first = (Array.isArray(ids) ? ids : [ids as string]) as string[];
    const show = first.find(id => store.info(id)?.kind === here) ?? first[0]!;
    const seen = showDocument(w, show, o.area);
    const said = one ? andOthers(notes) : lacking.length ? ` Not everything in ${listed(lacking)} came along.` : '';
    w.notify(`Imported ${one ? `<b>${done[0]!.name}</b>` : `${made.length} Documents`}.${said}${also}${seen ? '' : ` ${one ? 'It' : `“${store.info(show)?.name}”`} will show in the next editor you open for it.`}`, failed.length || left.length ? { kind: 'error' } : undefined);
    return one ? first[0]! : first;
  }
  /** What was dropped on a window: whatever one of the Import items of the menus takes. */
  async function takeDrop(w: Win, d: DataTransfer, area?: string) {
    let files: Incoming[], folders: string[];
    try {
      ({ files, folders } = await gather(d));
    } catch (e) {
      return w.notify(`That cannot be imported: ${why(e)}`, { kind: 'error' });
    }
    const own = files.filter(f => /\.json$/i.test(f.path));
    for (const f of own.filter(x => !x.path.includes('/'))) {
      const take = /\.workspace\.json$/i.test(f.path) ? importWorkspace : /\.theme\.json$/i.test(f.path) ? importTheme : undefined;
      if (!take) continue;
      await take(w, f.file);
      files = files.filter(x => x !== f);
    }
    if (!files.length && own.length) return;
    // A Project is opened, not copied into this one. A few files are enough to tell.
    for (const f of own.slice(0, 20))
      if (files.includes(f) && (await f.file.slice(0, 200).text().catch(() => '')).includes(DOC_FORMAT))
        return w.notify(`${folders.length ? listed(folders) : f.path} belongs to a Project. To open one, use File › Open Folder….`, { kind: 'error' });
    await importFiles(w, files, { offered: registry.formats().filter(f => f.import), area, folders });
  }
  /** Which kind of Document to make, where more than one reads this file. Undefined if the menu is closed. */
  const pickFormat = (w: Win, name: string, fits: FormatInfo[]) =>
    new Promise<FormatInfo | undefined>(resolve => {
      const at = { x: Math.max(8, w.view.innerWidth / 2 - 110), y: w.view.innerHeight / 3 };
      const title = (f: FormatInfo) => registry.kind(f.kind)?.title ?? f.kind;
      w.popup(at, [{ header: `Import “${name}” as` }, ...fits.map((f): MenuItem => ({ label: title(f), sub: f.title, run: () => resolve(f) }))], () => setTimeout(() => resolve(undefined)));
    });
  /** A Document as a file; undefined if its Plugin could not start, which the registry has said. */
  const written = async (f: FormatInfo, info: DocumentInfo, notes: string[]) =>
    (await formatCode(f))?.write?.({ name: info.name, data: store.get(info.id) ?? null }, formatHost(notes, info.id));
  /** A Document as a page to print, on the paper the user has. */
  const pageOf = async (info: DocumentInfo, notes: string[]) => {
    const f = pageFormat(info.kind);
    const file = f && (await written(f, info, notes));
    if (!f || file === undefined) return undefined;
    const paper = settings.get<string>('app.paper');
    return printable(typeof file === 'string' ? file : await file.text(), {
      name: info.name,
      html: /^\.html?$/.test(f.extensions[0]!),
      paper: paper in PAPERS ? (paper as Paper) : paperOf(navigator.language),
      numbers: settings.get<boolean>('app.pageNumbers'),
    });
  };
  /** After what was just changed is on screen: a print dialog stops all drawing. */
  const drawn = (view: Window) => new Promise<void>(r => (view.requestAnimationFrame(() => view.setTimeout(r, 30)), view.setTimeout(r, 300)));
  command<W & { doc?: string }>({
    id: 'data.print', title: 'Print…', when: 'data.canPrint',
    run: async a => {
      const w = winOf(a);
      const doc = a?.doc ?? store.active();
      if (doc) store.flush(doc);
      const info = doc === undefined ? undefined : store.info(doc);
      if (!w || !info) return false;
      const notes: string[] = [];
      try {
        const page = await pageOf(info, notes);
        if (page === undefined) return w.notify(`“${info.name}” cannot be printed.`, { kind: 'error' }), false;
        if (notes.length) {
          w.notify(andOthers(notes).trim());
          await drawn(w.view);
        }
        await printer.print(w.view, page);
      } catch (e) {
        return w.notify(`“${info.name}” cannot be printed: ${why(e)}`, { kind: 'error' }), false;
      }
      return true;
    },
  });
  command<W & { doc?: string; format: string }>({
    id: 'data.export', title: 'Export Document',
    run: async a => {
      const w = winOf(a);
      const doc = a?.doc ?? store.active();
      if (doc) store.flush(doc);
      const info = doc === undefined ? undefined : store.info(doc);
      if (!w || !info) return false;
      const f = allFormats(info.kind).find(x => x.export && x.id === a?.format);
      if (!f) return w.notify(`“${info.name}” cannot be exported in that format.`, { kind: 'error' }), false;
      const notes: string[] = [];
      try {
        let file: Blob | string | undefined;
        if (f.id !== PDF) file = await written(f, info, notes);
        else {
          const page = await pageOf(info, notes);
          if (page === undefined) return false;
          if (!printer.pdf) {
            w.notify(`To make a PDF, choose “Save as PDF” in the print dialog.${andOthers(notes)}`);
            await drawn(w.view);
            await printer.print(w.view, page);
            return true;
          }
          file = await printer.pdf(page);
        }
        if (file === undefined) return false;
        if (!(await fileDialogs.save(w.view, safeFileName(bareName(info.id)) + f.extensions[0], file, { title: f.title, extensions: f.extensions }))) return false;
      } catch (e) {
        return w.notify(`“${info.name}” cannot be exported: ${why(e)}`, { kind: 'error' }), false;
      }
      w.notify(`Exported <b>${info.name}</b> as ${f.title}.${andOthers(notes)}`);
      return true;
    },
  });
  command<{ doc: string; name?: string; show?: boolean }>({
    id: 'data.duplicate', title: 'Duplicate Document',
    run: a => {
      const info = store.info(a?.doc);
      if (!info) return false;
      const id = store.create({ kind: info.kind, name: freshName(info.kind, a.name ?? info.name) }, store.get(info.id) ?? null, `Duplicate “${info.name}”`);
      project.beside(id, info.id);
      store.setActive(id);
      if (a.show) bringUp(activeWin, store.info(id)!);
      return id;
    },
  });
  command<{ doc: string }>({
    id: 'data.delete', title: 'Delete Document',
    run: a => {
      const info = store.info(a?.doc);
      if (!info) return false;
      const file = project.pathOf(info.id);
      store.delete(info.id, `Delete “${info.name}”`);
      if (file) activeWin.notify(`Deleted “${info.name}”. Save removes <b>${file}</b> from the Project; Undo brings it back.`);
      return true;
    },
  });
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
  command<W & { back?: boolean }>({ id: 'screen.area.next', title: 'Go to Next Area', run: a => winOf(a)?.nextArea(a?.back ? -1 : 1) });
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
      if (a.area && named(a)) w.handOver(a.area);
      return a.area && named(a) ? w.commit('Change Editor', l => switchEditor(l, a.area!, a.type)) : run('screen.area.editor', withWin(w, { area: w.targetArea(a.area), type: a.type }));
    },
  });
  command<W & { replace?: boolean }>({ id: 'find.open', title: 'Find…', when: 'find.can', run: a => winOf(a)?.find()?.open({ replace: a?.replace }) });
  command<W>({ id: 'find.next', title: 'Find Next', when: 'find.can', run: a => winOf(a)?.find()?.step(1) });
  command<W>({ id: 'find.previous', title: 'Find Previous', when: 'find.can', run: a => winOf(a)?.find()?.step(-1) });
  command<W>({ id: 'find.close', title: 'Close Find', when: 'find.open', run: a => winOf(a)?.find()?.close() });
  command({ id: 'edit.cut', title: 'Cut', when: 'edit.can', run: () => clip.edit.copy(true) });
  command({ id: 'edit.copy', title: 'Copy', when: 'edit.can', run: () => clip.edit.copy() });
  command({ id: 'edit.paste', title: 'Paste', when: 'edit.canPaste', run: () => clip.edit.paste() });
  command({ id: 'edit.duplicate', title: 'Duplicate', when: 'edit.canDuplicate', run: () => clip.edit.duplicate() });
  command({ id: 'edit.delete', title: 'Delete', when: 'edit.can', run: () => clip.edit.remove() });
  command({ id: 'edit.selectAll', title: 'Select All', when: 'edit.canSelectAll', run: () => clip.edit.selectAll() });
  command<{ doc: string; items: string[]; label?: string }>({ id: 'items.delete', title: 'Delete Items', run: a => clip.items.remove(a) });
  command<{ doc: string; at?: string } & ({ items: Json } | { text: string })>({ id: 'items.paste', title: 'Paste Items', run: a => clip.items.paste(a) });
  command<{ doc: string; items: string[] }>({ id: 'items.duplicate', title: 'Duplicate Items', run: a => clip.items.duplicate(a) });
  command({ id: 'screen.undo', title: 'Undo', when: 'undo.can', run: () => undo.undo() });
  command({ id: 'screen.redo', title: 'Redo', when: 'redo.can', run: () => undo.redo() });
  command({
    id: 'screen.undo.history', title: 'Undo History…',
    run: () => {
      const w = activeWin;
      const steps = undo.steps(), at = undo.position;
      const look = (id: number, title: string) => () => {
        const image = undo.picture(id);
        return image ? { title, media: { image, alt: 'The Workspace after this step', width: 320 } } : undefined;
      };
      const items: MenuItem[] = [{ header: 'Undo History' }];
      items.push({ label: 'Start', checked: at === 0, run: () => undo.goTo(0), tip: look(0, 'Start') });
      steps.forEach((st, i) => items.push({ label: st.label, ...(st.call ? { sub: st.call.command } : {}), checked: i + 1 === at, run: () => undo.goTo(i + 1), tip: look(st.id, st.label) }));
      // The end of each other timeline, the newest first.
      const all = undo.all(), mine = new Set(steps.map(s => s.id)), has = new Set(all.map(s => s.after));
      const ends = all.filter(s => !mine.has(s.id) && !has.has(s.id)).reverse().slice(0, 10);
      w.popup(w.barButton('edit') ?? { x: w.size().w / 2 - 100, y: 60 }, [
        ...items.slice(0, 1).concat(items.slice(1).slice(-30)),
        ...(ends.length ? [{ header: 'Other Timelines' }, ...ends.map((s): MenuItem => ({ label: s.label, ...(s.call ? { sub: s.call.command } : {}), run: () => undo.goToStep(s.id), tip: look(s.id, s.label) }))] : []),
      ]);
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
  command<W>({ id: 'app.search', title: 'Command Search…', run: a => winOf(a)?.search() });
  command<W>({ id: 'screen.statusbar', title: 'Status Bar', run: a => winOf(a)?.setStatusBar(!winOf(a)!.statusBar()) });
  // With an Area, a copy of it (Blender's Duplicate Area into New Window); without, the biggest Area's editor.
  command<W & { area?: string }>({
    id: 'window.new', title: 'New Window',
    run: a => {
      const w = winOf(a);
      if (a?.area && !w?.current().areas[a.area]) return activeWin.notify(`There is no Area “${a.area}” in that window.`, { kind: 'error' }), false;
      return openWindow(w, false, a?.area ? { area: a.area } : {});
    },
  });
  command<W & { area?: string }>({
    id: 'screen.area.window', title: 'Duplicate Area into New Window',
    run: a => {
      const w = winOf(a);
      if (!w) return false;
      return run('window.new', withWin(w, { area: w.targetArea(a?.area) }));
    },
  });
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

  // Plugins: not Undo steps, as in Blender. Install, Link and Allow access open the system's folder picker, so they
  // run from a click.
  type PluginArg = { id: string };
  command({ id: 'plugins.install', title: 'Install Plugin…', run: () => pluginManager.install() });
  command({ id: 'plugins.link', title: 'Link Plugin Folder…', run: () => pluginManager.link() });
  command<PluginArg & { on: boolean }>({ id: 'plugins.enable', title: 'Turn Plugin On or Off', run: a => pluginManager.setEnabled(a.id, a.on !== false) });
  command<PluginArg>({ id: 'plugins.remove', title: 'Remove Plugin', run: a => pluginManager.remove(a.id) });
  command<PluginArg>({ id: 'plugins.reload', title: 'Reload Plugin', run: a => pluginManager.reload(a.id) });
  command<PluginArg>({ id: 'plugins.reconnect', title: 'Allow Access to Plugin Folder', run: a => pluginManager.reconnect(a.id) });

  // Themes: Preferences, so not Undo steps.
  command<{ theme: string }>({
    id: 'theme.set', title: 'Set Theme',
    run: a => {
      if (!THEMES[a?.theme]) return activeWin.notify(`There is no theme called “${a?.theme}”.`, { kind: 'error' }), false;
      setTheme({ base: a.theme, tokens: {} });
    },
  });
  command<{ token: string; value?: string }>({
    id: 'theme.color', title: 'Set Theme Colour',
    run: a => {
      const t = TOKENS.find(x => x.key === a?.token);
      if (!t) return activeWin.notify(`There is no theme colour called “${a?.token}”.`, { kind: 'error' }), false;
      const tokens = { ...theme.tokens };
      const same = a.value === undefined || a.value.trim() === '' || THEMES[theme.base]!.tokens[t.key] === a.value.trim();
      if (same) delete tokens[t.key];
      else {
        const v = a.value!.trim();
        if (!CSS.supports('color', v)) return activeWin.notify(`“${v}” is not a colour.`, { kind: 'error' }), false;
        tokens[t.key] = v;
      }
      const { name: _n, ...rest } = theme;
      setTheme({ ...rest, tokens });
    },
  });
  // Keys: Preferences, so not Undo steps. A binding is named by its Command, arguments and the chord it came with.
  type KeyArg = { command: string; args?: Json; from?: string };
  const sameKey = (c: KeyChange, a: KeyArg) =>
    c.command === a.command && JSON.stringify(c.args ?? null) === JSON.stringify(a.args ?? null) && (c.from ?? '') === (a.from ? keymap.normalize(a.from) : '');
  command<KeyArg & { key?: string }>({
    id: 'keymap.set', title: 'Set Key',
    run: a => {
      if (!a?.command) return false;
      const rest = keymap.userChanges().filter(c => !sameKey(c, a));
      const key = a.key?.trim() ? keymap.normalize(a.key) : undefined;
      const from = a.from ? keymap.normalize(a.from) : undefined;
      if (key && !/[^+]$|\+\+$/.test(key)) return activeWin.notify(`“${a.key}” is only modifier keys.`, { kind: 'error' }), false;
      // Back to the chord it came with: no change to keep.
      if (from && key === from) return setKeys(rest);
      if (!from && !key) return setKeys(rest);
      setKeys([...rest, { command: a.command, ...(a.args !== undefined ? { args: a.args } : {}), ...(from ? { from } : {}), ...(key ? { key } : {}) }]);
    },
  });
  command<KeyArg>({ id: 'keymap.reset', title: 'Reset Key', run: a => setKeys(keymap.userChanges().filter(c => !sameKey(c, a))) });
  command({ id: 'keymap.resetAll', title: 'Reset Keymap', run: () => setKeys([]) });
  command({ id: 'theme.reset', title: 'Reset Theme Colours', run: () => setTheme({ base: theme.base, tokens: {} }) });
  command<W>({
    id: 'theme.export', title: 'Export Theme…',
    run: async a => {
      const w = winOf(a);
      if (!w) return false;
      const name = theme.name ?? (Object.keys(theme.tokens).length ? `My ${THEMES[theme.base]!.title}` : THEMES[theme.base]!.title);
      const ok = await fileDialogs.save(w.view, `${name}.theme.json`, JSON.stringify(themeFile(theme, name), null, 1), jsonFile('Theme'));
      if (ok) w.notify(`Exported the theme <b>${name}</b>.`);
    },
  });
  async function importTheme(w: Win, f: File) {
    const r = readThemeFile(await f.text());
    if (typeof r === 'string') return w.notify(`${f.name} cannot be imported: ${r}`, { kind: 'error' });
    setTheme(r);
    w.notify(`The theme is now <b>${r.name ?? f.name}</b>.`);
  }
  command<W>({
    id: 'theme.import', title: 'Import Theme…',
    run: async a => {
      const w = winOf(a);
      const [f] = w ? await fileDialogs.open(w.view, [jsonFile('Theme')]) : [];
      return w && f ? importTheme(w, f) : false;
    },
  });

  for (const e of [
    { menu: 'file', command: 'window.close', order: 90, group: 'close' },
    { menu: 'edit', command: 'screen.undo', order: 10, group: 'undo' },
    { menu: 'edit', command: 'screen.redo', order: 11, group: 'undo' },
    { menu: 'edit', command: 'screen.undo.history', order: 12, group: 'undo' },
    { menu: 'edit', command: 'edit.cut', order: 14, group: 'clipboard' },
    { menu: 'edit', command: 'edit.copy', order: 15, group: 'clipboard' },
    { menu: 'edit', command: 'edit.paste', order: 16, group: 'clipboard' },
    { menu: 'edit', command: 'edit.duplicate', order: 17, group: 'clipboard' },
    { menu: 'edit', command: 'edit.delete', order: 18, group: 'clipboard', keys: DELETE_KEY },
    { menu: 'edit', command: 'edit.selectAll', order: 19, group: 'clipboard' },
    { menu: 'edit', command: 'screen.repeat', order: 20, group: 'repeat' },
    { menu: 'edit', command: 'find.open', order: 24, group: 'find' },
    { menu: 'edit', command: 'find.open', args: { replace: true }, label: 'Find and Replace…', order: 25, group: 'find' },
    { menu: 'edit', command: 'find.next', order: 26, group: 'find' },
    { menu: 'edit', command: 'find.previous', order: 27, group: 'find' },
    { menu: 'edit', command: 'app.search', order: 30, group: 'search' },
    { menu: 'edit', command: 'app.preferences', order: 90, group: 'prefs' },
    { menu: 'view', command: 'screen.area.maximize', order: 10, group: 'area' },
    { menu: 'view', command: 'screen.area.split.interactive', args: { dir: 'vertical' }, label: 'Vertical Split', order: 11, group: 'area' },
    { menu: 'view', command: 'screen.area.split.interactive', args: { dir: 'horizontal' }, label: 'Horizontal Split', order: 12, group: 'area' },
    { menu: 'view', command: 'screen.area.next', order: 13, group: 'area' },
    { menu: 'view', command: 'screen.area.window', order: 20, group: 'window' },
    { menu: 'view', command: 'screen.statusbar', order: 80, group: 'bars', checked: () => activeWin.statusBar() },
    { menu: 'window', command: 'window.new', order: 10, group: 'new' },
    { menu: 'window', command: 'window.new.main', order: 11, group: 'new' },
    { menu: 'window', command: 'window.fullscreen', order: 20, group: 'screen', checked: () => !!activeWin.view.document.fullscreenElement },
    { menu: 'help', command: 'app.about', order: 90, group: 'about' },
    ...Object.entries(THEMES).map(([id, t]) => ({ menu: 'search' as const, command: 'theme.set', args: { theme: id }, label: `Theme: ${t.title}` })),
    { menu: 'search', command: 'theme.import' },
    { menu: 'search', command: 'theme.export' },
    { menu: 'search', command: 'theme.reset' },
    { menu: 'search', command: 'keymap.resetAll' },
  ] satisfies MenuEntry[]) menus.add(e);

  // ---- settings and Plugins ----
  problems.push(...settings.declare('App', APP_SETTINGS));
  // Resolution Scale, as Blender calls it: page zoom, so every editor's pointer and size sums stay right.
  const zoom = opts.zoom;
  const applyScale = () => {
    if (!zoom) return;
    try {
      void Promise.resolve(zoom(settings.get<number>('app.scale'))).catch(e => console.error('Resolution Scale could not be set', e));
    } catch (e) {
      console.error('Resolution Scale could not be set', e);
    }
  };
  if (zoom) {
    problems.push(...settings.declare('App', {
      'app.scale': { type: 'number', default: 1, title: 'Resolution Scale', description: 'Make everything in every window larger or smaller.', min: 0.5, max: 2, step: 0.05, unit: '×' },
    }));
    settings.onChange(k => k === 'app.scale' && applyScale());
  }
  const applyUndoSteps = () => undo.setLimit(settings.get<number>('app.undoSteps'));
  applyUndoSteps();
  settings.onChange(k => k === 'app.undoSteps' && applyUndoSteps());
  const pictures = pictureTaker({
    at: () => undo.at,
    wanted: id => settings.get<boolean>('app.undoPictures') && undo.picture(id) === undefined,
    window: () => activeWin?.view,
    keep: (id, p) => undo.setPicture(id, p),
  });
  undo.onChange(pictures.changed);
  // In place of the DataStore's own: a step it makes of an edit that was going on is on screen already.
  undo.beforeMove(() => {
    const at = undo.at;
    store.flush();
    pictures.leaving(undo.at !== at);
  });
  const registry = new PluginRegistry({
    apiVersion: API_VERSION, commands, keymap, menus, settings,
    context: p => ({ notify: (m, o) => activeWin.notify(m, { kind: o?.kind }), data: dataApi, settings, menus, files: filesFor(p.id), attachments: attachmentsApi, project: projectFor(p.id), history }),
    error: m => (activeWin ? activeWin.notify(m, { kind: 'error' }) : problems.push(m)),
    // A Document kind's code arrived: Properties can describe its Items now.
    changed: id => {
      properties.refresh();
      // Its kinds' code is in: views that list Items (the Outliner) read them again.
      if (registry.status(id) === 'active' && registry.manifest(id)?.contributes?.documentKinds?.length) project.settling(() => store.kindsChanged());
    },
  });
  kindNow = id => registry.kind(id);
  /** The folders on disk, for a Plugin that asked for the `files` permission; one that did not is refused. */
  const filesFor = (plugin: string | undefined): FilesService => {
    if (!plugin || registry.permissions(plugin).includes('files')) return files;
    const no = () => {
      throw new Error(`The plugin “${registry.pluginOf(plugin)?.name ?? plugin}” cannot use files: its plugin.json does not ask for the “files” permission.`);
    };
    const later = async () => no();
    return { available: false, pick: later, allowWrite: later, read: later, readBlob: later, write: later, remove: later, makeFolder: later, move: later, reopen: later, list: later, stat: later, folders: no, forget: no, onChange: () => () => {} };
  };
  /** The Project, which lists the user's files only for those Plugins too. */
  const projectFor = (plugin: string | undefined): ProjectService => {
    const { list, stat } = filesFor(plugin) === files ? project : filesFor(plugin);
    return { ...project, opensIn, list: path => (list as ProjectService['list'])(path), stat: path => (stat as ProjectService['stat'])(path) };
  };
  /** Which Plugin each saved Editor type came from: kept from the last session, so missing ones can be named. */
  const editorPlugins: Session['editorPlugins'] = { ...session?.editorPlugins };
  const pluginManager = createPluginManager({
    registry,
    builtIn: opts.plugins,
    store: opts.pluginStore === null ? undefined : opts.pluginStore ?? opfsPluginStore(),
    files,
    read: () => pluginState,
    write: text => writeFile('plugins.json', text),
    notify: (m, o) => (activeWin ? activeWin.notify(m, o) : problems.push(m)),
    confirm: ask,
    // Preferences are shown by this editor: without it they could not be turned on again.
    required: () => opts.plugins.filter(p => p.manifest?.contributes?.editors?.some(e => e.id === PREFERENCES_EDITOR)).map(p => p.manifest.id),
    restart: types => {
      const set = new Set(types);
      const reopen = [...wins.values()].map(w => w.restart(set));
      return () => reopen.forEach(f => f());
    },
    forget: m => {
      for (const e of m.contributes?.editors ?? []) editorPlugins[e.id] = { id: m.id, name: m.name };
    },
    watch: opts.watchPlugins ?? 1000,
  });
  problems.push(...(await pluginManager.start()));
  // Now that it is known which kinds there are: how a Document is saved depends on that.
  if (session?.project) project.restore(session.project);
  // A fresh start (no saved session): open the templates that ask to be, as Blender's startup file opens a scene.
  // Not Undo steps, like any Document the user did not make.
  if (!session) {
    for (const t of registry.templates().filter(x => x.open)) {
      await registry.activate(t.plugin);
      const code = registry.template(t.id);
      if (!code || !registry.kinds().has(t.kind)) continue;
      try {
        store.add({ kind: t.kind, name: uniqueName(t.title, store.documents().map(d => d.name)) }, fromTemplate(code));
      } catch (e) {
        console.error(`The template ${t.id} could not be opened`, e);
      }
    }
  }
  pluginManager.onChange(() => properties.refresh());
  /** The Plugins Panel in Preferences: each Plugin with a switch, where it comes from, and what can be done with it. */
  function pluginPreferences(): HostPanel[] {
    const FROM = { app: 'comes with the app', installed: 'installed', linked: 'linked' } as const;
    const STATE: Record<string, string> = { active: 'loaded', loading: 'loading', failed: 'failed', broken: 'cannot be added', access: 'needs access', off: 'off', idle: '' };
    const fields = pluginManager.rows().map((r): HostField => {
      const actions: NonNullable<HostField['actions']> = [];
      if (r.status === 'access') actions.push({ label: 'Allow Access', run: () => run('plugins.reconnect', { id: r.id }), title: `Let the app read “${r.folder ?? r.name}” again.` });
      else if (r.source === 'linked' && r.status !== 'off') actions.push({ label: 'Reload', run: () => run('plugins.reload', { id: r.id }), title: 'Read its folder again and start it again. This also happens by itself when its files change.' });
      if (r.source !== 'app') actions.push({ label: r.source === 'linked' ? 'Unlink' : 'Remove', run: () => run('plugins.remove', { id: r.id }) });
      const state = STATE[r.status] ?? '';
      return {
        label: r.name,
        type: 'boolean',
        value: r.enabled,
        ...(r.required ? { actionsOnly: true } : { set: v => void run('plugins.enable', { id: r.id, on: v === true }) }),
        note: [r.version, FROM[r.source] + (r.folder ? ` from “${r.folder}”` : ''), r.required ? 'always on: Preferences need it' : state].filter(Boolean).join(' · '),
        actions,
        hint: [r.description, `${r.id}${r.version ? ' ' + r.version : ''}`, r.permissions.length ? `Permissions: ${r.permissions.join(', ')}` : 'No permissions', r.error].filter(Boolean).join('\n'),
      };
    });
    const where = opts.pluginStore === null ? undefined : (opts.pluginStore ?? undefined)?.where;
    fields.push({
      label: 'Add',
      actionsOnly: true,
      note: where ? `Plugins folder: ${where}` : '',
      hint: 'Install copies a plugin folder (plugin.json and its code) into the Plugins folder. Link runs it from where it is and loads it again whenever its files change, for writing plugins.',
      actions: [
        ...(opts.pluginStore === null ? [] : [{ label: 'Install Plugin…', run: () => void run('plugins.install') }]),
        { label: 'Link Plugin Folder…', run: () => void run('plugins.link') },
      ],
    });
    return [fileTypePreferences(), ...themePreferences(), keymapPreferences(), { title: 'Plugins', fields }];
  }
  /** The File Types Panel in Preferences: for each editor that opens files, their endings. */
  function fileTypePreferences(): HostPanel {
    const k = known(), changes = fileChanges(), types = fileTypes(k, changes);
    const fields = openers(k).map((e): HostField => ({
      label: e.title,
      type: 'text',
      value: endingsIn(types, e.id),
      ...(types.some(t => t.ending === ANY && t.editor === e.id) ? { note: '* is every other text file' } : {}),
      hint: 'The files that a double-click opens in this editor, by their endings, with commas between them. One that you add here leaves the editor that had it. One that you take out goes back to its usual editor. * is every text file that is not listed.',
      set: v => {
        const r = setEndings(k, changes, e.id, String(v));
        settings.set('app.fileTypes', writeChanges(r.changes));
        if (r.not.length) activeWin.notify(`Not ${r.not.length === 1 ? 'an ending' : 'endings'} of a file: ${r.not.join(', ')}. One looks like .md.`, { kind: 'error' });
        properties.refresh();
      },
    }));
    if (changes.size) fields.push({ label: 'All of them', actionsOnly: true, actions: [{ label: 'Use the Defaults', run: () => void settings.reset('app.fileTypes'), title: 'Every ending goes back to its usual editor.' }] });
    return { title: 'File Types', fields };
  }
  /**
   * The Keymap Panel in Preferences: every binding the app and Plugins make, and everything Command search offers
   * that has no key yet, each with its key. Click one and press keys to change it.
   */
  function keymapPreferences(): HostPanel {
    const items = searchItems();
    const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const nameOf = (command: string, args?: unknown) => {
      const it = items.find(i => i.command === command && same(i.args, args)) ?? (args === undefined ? undefined : items.find(i => i.command === command && i.args === undefined));
      return it ? (it.path ? `${it.path} › ${it.label}` : it.label) : (commands.get(command)?.title ?? command);
    };
    const entries = keymap.entries();
    type Row = { name: string; field: HostField };
    const rows: Row[] = entries.map(e => {
      const arg: KeyArg = { command: e.command, ...(e.args !== undefined ? { args: e.args as Json } : {}), ...(e.default ? { from: e.default } : {}) };
      // Others on the same chord: the one added last wins where both apply.
      const clash = e.chord ? entries.filter(o => o !== e && o.chord === e.chord && (!o.when || !e.when || o.when === e.when)).map(o => nameOf(o.command, o.args)) : [];
      return {
        name: nameOf(e.command, e.args),
        field: {
          label: nameOf(e.command, e.args),
          type: 'text',
          keys: true,
          value: e.chord ?? '',
          set: v => void run('keymap.set', { ...arg, key: String(v) }),
          note: [e.changed ? (e.default ? (e.chord ? `was ${keyLabel(e.default)}` : `off, was ${keyLabel(e.default)}`) : 'added') : '', clash.length ? `also ${clash.join(', ')}` : ''].filter(Boolean).join(' · '),
          actions: e.changed ? [{ label: 'Reset', run: () => void run('keymap.reset', arg), title: e.default ? `Put back ${keyLabel(e.default)}.` : 'Take this key off.' }] : [],
          hint: [e.command + (e.args !== undefined ? ` ${JSON.stringify(e.args)}` : ''), e.when ? `When: ${e.when}` : ''].filter(Boolean).join('\n'),
        },
      };
    });
    for (const it of items) {
      if (!it.command || entries.some(e => e.command === it.command && same(e.args, it.args))) continue;
      const arg: KeyArg = { command: it.command, ...(it.args !== undefined ? { args: it.args as Json } : {}) };
      rows.push({
        name: nameOf(it.command, it.args),
        field: { label: nameOf(it.command, it.args), type: 'text', keys: true, value: '', set: v => void run('keymap.set', { ...arg, key: String(v) }), note: '', actions: [], hint: it.command + (it.args !== undefined ? ` ${JSON.stringify(it.args)}` : '') },
      });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    const changed = keymap.userChanges().length;
    return {
      title: 'Keymap',
      closed: true,
      fields: [
        {
          label: 'Keymap',
          actionsOnly: true,
          note: changed ? `${changed} change${changed > 1 ? 's' : ''}` : 'Click a key, then press the new one. Backspace takes it off; Esc keeps it.',
          actions: changed ? [{ label: 'Reset All', run: () => void run('keymap.resetAll'), title: 'Put back every key the app and Plugins set.' }] : [],
        },
        ...rows.map(r => r.field),
      ],
    };
  }
  /** The Theme Panels in Preferences: the theme to start from, its file, and every colour. */
  function themePreferences(): HostPanel[] {
    const changed = Object.keys(theme.tokens).length;
    const { tokens } = resolveTheme(theme);
    return [
      {
        title: 'Theme',
        fields: [
          {
            label: 'Theme',
            type: 'choice',
            value: theme.base,
            options: Object.entries(THEMES).map(([value, t]) => ({ value, label: t.title })),
            set: v => void run('theme.set', { theme: v }),
            note: theme.name ? `from “${theme.name}”` : changed ? `${changed} colour${changed > 1 ? 's' : ''} changed` : '',
            hint: 'The colours to start from. Choosing one puts back all its colours.',
          },
          {
            label: 'File',
            actionsOnly: true,
            actions: [
              { label: 'Import…', run: () => void run('theme.import'), title: 'Use a theme file (.theme.json).' },
              { label: 'Export…', run: () => void run('theme.export'), title: 'Save the colours as a theme file, to share or keep.' },
              ...(changed ? [{ label: 'Reset Colours', run: () => void run('theme.reset'), title: 'Put back every colour of the theme.' }] : []),
            ],
            hint: 'A theme file holds every colour, so it looks the same wherever it is imported.',
          },
        ],
      },
      {
        title: 'Theme Colours',
        closed: true,
        fields: TOKENS.map((t): HostField => {
          const own = t.key in theme.tokens;
          return {
            label: t.label,
            type: t.type,
            value: tokens[t.key] ?? '',
            set: v => void run('theme.color', { token: t.key, value: String(v) }),
            note: '',
            actions: own ? [{ label: 'Reset', run: () => void run('theme.color', { token: t.key }), title: `Put back the ${THEMES[theme.base]!.title} theme's colour.` }] : [],
            hint: `${t.group}: ${t.hint}\n${t.key}`,
          };
        }),
      },
    ];
  }
  const editorSource: EditorSource = {
    info: t => registry.editor(t),
    load: t => registry.activateFor('editor', t),
    failure: t => registry.failure(registry.ownerOf('editor', t) ?? ''),
    retry: t => registry.retry(registry.ownerOf('editor', t) ?? ''),
    missingPlugin: t => (p => p && { ...p, off: pluginManager.isOff(p.id) })(editorPlugins[t]),
  };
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
        const l = renamed(readLayout(a.layout));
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
      const ok = await fileDialogs.save(w.view, `${ws.name}.workspace.json`, JSON.stringify(workspaceFile({ name: ws.name, layout: layoutOf(ws) }), null, 1), jsonFile('Workspace'));
      if (ok) w.notify(`Exported <b>${ws.name}</b>.`);
    },
  });
  async function importWorkspace(w: Win, f: File) {
    const r = renamed(readWorkspaceFile(await f.text()));
    if (typeof r === 'string') return w.notify(`${f.name} cannot be imported: ${r}`, { kind: 'error' });
    run('workspace.add', withWin(w, { layout: r.layout, name: r.name }));
  }
  command<W>({
    id: 'workspace.import', title: 'Import Workspace…',
    run: async a => {
      const w = winOf(a);
      const [f] = w ? await fileDialogs.open(w.view, [jsonFile('Workspace')]) : [];
      return w && f ? importWorkspace(w, f) : false;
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
    const before = { list: snapshotWorkspaces(), show: first.workspaceId(), prefs: settings.toJSON(), theme, keys: keymap.userChanges() };
    const after = makeWorkspaces(list);
    const apply = () => {
      replaceWorkspaces(after, after[0]?.id);
      if (prefs) {
        settings.restore({ version: 1, values: {} });
        setTheme(readThemeState(undefined));
        setKeys([]);
      }
    };
    apply();
    undo.push({
      label,
      undo: () => {
        replaceWorkspaces(before.list, before.show);
        if (prefs) {
          settings.restore(before.prefs);
          setTheme(before.theme);
          setKeys(before.keys);
        }
      },
      redo: apply,
    });
  };
  command({ id: 'app.defaults.load', title: 'Load Default Workspaces', run: () => resetTo('Load Default Workspaces', userDefaults ?? factory(), false) });
  command({ id: 'app.factory', title: 'Load Factory Settings', run: () => resetTo('Load Factory Settings', factory(), true) });
  command<{ folder?: string }>({ id: 'project.open', title: 'Open Folder…', run: a => project.open(a?.folder) });
  command({ id: 'project.new', title: 'New Project', when: 'project.any', run: () => project.start() });
  command({
    id: 'project.recent', title: 'Open Recent…', when: 'project.hasRecent',
    run: () => {
      const w = activeWin;
      w.popup(w.barButton('file') ?? { x: w.size().w / 2 - 100, y: 60 }, [
        { header: 'Recent folders' },
        // Two of the same name: the app is not told where on the disk they are, but it knows when they were open.
        ...project.recent().map((f): MenuItem => ({
          label: f.name,
          ...(f.opened && files.folders().some(x => x.id !== f.id && x.name === f.name) ? { sub: `opened ${new Date(f.opened).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` } : {}),
          run: () => void run('project.open', { folder: f.id }),
        })),
        'sep',
        { label: 'Clear This List', run: () => project.forgetRecent() },
      ]);
    },
  });
  command({ id: 'project.save', title: 'Save', run: () => project.save() });
  command({ id: 'project.saveAs', title: 'Save As…', run: () => project.saveAs() });
  command<{ docs?: string[] }>({
    id: 'project.close', title: 'Close Document', when: 'project.canClose',
    run: a => project.closeDocs(a?.docs ?? [store.active() ?? ''].filter(Boolean)),
  });
  command<{ path: string }>({ id: 'project.keep', title: 'Don’t Delete', run: a => project.keepEntry(a.path) });
  // `show: false`: only open it, as a Plugin does that reads or changes a file. What is on screen stays.
  command<{ path: string; as?: string; editor?: string; show?: boolean }>({
    id: 'project.openFile', title: 'Open File',
    run: async a => {
      const id = await project.openFile(a.path, a.as);
      if (id && a.show !== false && !(a.editor && activeWin.showIn(id, a.editor))) bringUp(activeWin, store.info(id)!);
      return id ?? false;
    },
  });
  command<{ ending: string; editor: string }>({
    id: 'project.fileType', title: 'Open Files of a Type In',
    run: a => {
      const e = openers(known()).find(x => x.id === a?.editor);
      if (!e || !/^\.[^\s:,]+$/.test(a.ending)) return activeWin.notify(`${e ? `“${a.ending}” is no ending of a file` : `No editor called “${a?.editor}” opens files`}.`, { kind: 'error' }), false;
      settings.set('app.fileTypes', writeChanges(giveEnding(known(), fileChanges(), a.ending.toLowerCase(), e.id)));
      activeWin.notify(`Files that end in ${a.ending} open in the ${e.title}. Preferences › File Types has the whole list.`);
      return true;
    },
  });
  // Every link in the app: in the text of Documents, and in the Help menu.
  command<{ url: string; doc?: string }>({
    id: 'app.openLink', title: 'Open Link',
    run: async a => {
      const w = activeWin, to = linkTarget(a.url, a.doc === undefined ? '' : project.dirOf(a.doc));
      const no = (why: string) => w.notify(`“${a.url}” was not opened: ${why}.`, { kind: 'error' });
      if (!to) return no('it is not a web address or a file');
      if ('file' in to) return project.folder() ? void (await run('project.openFile', { path: to.file })) : no('it is a file, and no folder is open to find it in');
      try {
        // A tab opened with `noopener` cannot be asked whether it did open.
        await (opts.openUrl ? opts.openUrl(w.view, to.address) : w.view.open(to.address, '_blank', 'noopener,noreferrer'));
      } catch (e) {
        no(e instanceof Error ? e.message : String(e));
      }
    },
  });
  // What the user does to the Project's folder. The disk follows at the next Save.
  command<{ path: string }>({ id: 'project.newFolder', title: 'New Folder', run: a => project.newFolder(a.path) });
  command<{ path: string; name: string }>({ id: 'project.rename', title: 'Rename', run: a => project.renameEntry(a.path, a.name) });
  command<{ paths?: string[]; docs?: string[]; to: string }>({ id: 'project.move', title: 'Move to Folder', run: a => project.moveEntries(a) });
  command<{ paths?: string[]; docs?: string[] }>({ id: 'project.delete', title: 'Delete', run: a => project.deleteEntries(a) });
  keymap.add({ key: 'Mod+S', command: 'project.save' }, { key: 'Mod+Shift+S', command: 'project.saveAs' }, { key: 'Mod+O', command: 'project.open' });
  for (const e of [
    { menu: 'file', command: 'project.new', order: 9, group: 'open' },
    { menu: 'file', command: 'project.open', order: 10, group: 'open' },
    { menu: 'file', command: 'project.recent', order: 11, group: 'open' },
    { menu: 'file', command: 'project.save', order: 14, group: 'save' },
    { menu: 'file', command: 'project.saveAs', order: 15, group: 'save' },
    { menu: 'file', command: 'project.close', order: 16, group: 'save' },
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
    if (o.final) store.flush();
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
    o: { layout?: Layout; area?: string; workspace?: string; size?: { w: number; h: number }; bounds?: SavedWindow['bounds']; statusBar?: boolean; parent?: string; quiet?: boolean; give?: { area: string; doc: string } } = {},
  ): Promise<Win | false> {
    if (!from) return false;
    const fv = from.view;
    let layout = o.layout, workspace = o.workspace, w = o.size?.w ?? fv.outerWidth, h = o.size?.h ?? fv.outerHeight;
    let at: { x: number; y: number } | undefined;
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
      const big = (o.area && cur.areas[o.area]) || Object.values(cur.areas).sort((x, y) => area(y.id) - area(x.id))[0]!;
      layout = createLayout({ type: big.editor.type, state: big.editor.state });
      w = Math.max(480, (px[big.id]?.w ?? 600) + 16);
      h = Math.max(360, (px[big.id]?.h ?? 400) + 64);
      // A copy of one Area opens over where that Area is. Both windows have the same frame, so the frame cancels out.
      const top = fv.document.querySelector('.ck-screen')?.getBoundingClientRect();
      if (o.area && px[big.id]) at = { x: fv.screenX + (top?.left ?? 0) + px[big.id]!.x, y: fv.screenY + (top?.top ?? 32) + px[big.id]!.y };
    }
    const b = o.bounds ?? { x: at?.x ?? fv.screenX + 40, y: at?.y ?? fv.screenY + 40, w, h };
    // Opened by the first window, which holds the app: the desktop app allows new windows only from it.
    const before = await opts.windows?.list().catch(() => undefined);
    const p = await openPopup(first.view, { title: appTitle, left: b.x, top: b.y, width: b.w, height: b.h });
    const native = before && p ? (await opts.windows!.list().catch(() => [])).find(id => !before.includes(id)) : undefined;
    if (!p) {
      if (!o.quiet) from.notify('The new window was blocked. Allow pop-ups for this site, then try again.', { kind: 'error' });
      return false;
    }
    const win = mountWindow(p.view, p.root, layout!, { main, workspace, ...(o.give ? { give: o.give } : {}), statusBar: o.statusBar, parent: main ? undefined : o.parent ?? (from.main ? from.id : from.parent), onClose: () => (p.stop(), native && opts.windows!.destroy(native)) });
    focusWindow(win);
    wsChanged();
    return win;
  }

  /** Tooltips follow the Preferences, and Reduced Motion as the window's system reports it. */
  const tipOptions = (view: Window): TipOptions => ({
    enabled: () => settings.get<boolean>('app.tooltips') !== false,
    delay: () => settings.get<number>('app.tooltipDelay') ?? 500,
    commandIds: () => settings.get<boolean>('app.commandTooltips') === true,
    reducedMotion: () => {
      const v = settings.get<string>('app.reducedMotion');
      return v === 'on' || (v !== 'off' && view.matchMedia('(prefers-reduced-motion: reduce)').matches);
    },
    shortcut: (id, args) => keyLabel(keymap.chordsFor(id, args)[0]),
  });

  /** Draw a window of the app into `rootEl`, in the window `view`. */
  function mountWindow(
    view: Window,
    rootEl: HTMLElement,
    startLayout: Layout,
    o: { main: boolean; first?: boolean; workspace?: string; statusBar?: boolean; parent?: string; give?: { area: string; doc: string }; onClose?: () => void },
  ): Win {
    const wid = `w${++winSeq}`;
    applyTheme(view, theme);
    let wsId = o.main ? o.workspace : undefined;
    // Plain mirrors of reactive state, for event handlers (signal reads lag writes until the next microtask).
    let current: Layout = startLayout;
    let sizeNow = { w: 0, h: 0 };
    let hoverId: string | undefined;
    let activeId: string | undefined;
    /** The Areas worked in, the last one first. */
    let lastUsed: string[] = [];
    let gestureActive = false;
    let closed = false;
    let win!: Win;
    /** The Area being written in: the mouse may rest anywhere then, so this goes before the one under it. */
    const typingArea = () => {
      const el = view.document.activeElement;
      const id = isTextInput(el) ? el?.closest<HTMLElement>('[data-area]')?.dataset.area : undefined;
      return id && current.areas[id] ? id : undefined;
    };
    /** Find in the Area being worked in, or if that has no text to search, in one that has. */
    let findArea: () => string | undefined = () => undefined;
    const targetArea = (id?: string) => (id && current.areas[id] ? id : typingArea() ?? (hoverId && current.areas[hoverId] ? hoverId : activeId && current.areas[activeId] ? activeId : Object.keys(current.areas)[0]!));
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
      let dragEnd: number | undefined;
      const [menu, setMenu] = createSignal<{ x: number; y: number; items: MenuItem[]; owner?: string; side?: (d: -1 | 1) => void; closed?: () => void } | null>(null);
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
        return { name: f?.name ?? 'Unsaved', dirty: project.pending(), saved: !!f };
      };
      const proj0 = projNow();
      const [proj, setProj] = createSignal(proj0);
      const titleFor = (p: ReturnType<typeof projNow>) => (view.document.title = `${p.dirty ? '● ' : ''}${p.name} — ${appTitle}`);
      const offProj = project.onChange(() => {
        const p = projNow();
        setProj(p);
        titleFor(p);
      });
      titleFor(proj0);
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
      /** Editors that start again because the Documents were replaced: what they showed means nothing now. */
      const restarted = new Set<string>();
      /** For an Area that gets another editor: the Document it showed. */
      const handed = new Map<string, string | undefined>(o.give ? [[o.give.area, o.give.doc]] : []);
      /** What had the keyboard last in each Area. */
      const lastFocus = new Map<string, HTMLElement>();
      /** The user's last press was a key, not the pointer. */
      let byKey = false;
      /** What had the focus before a menu took it: what the menu is about, and where the keys go again after it. */
      let hadFocus: HTMLElement | undefined;
      const inMenu = (el: Element | null) => !!el?.closest('.ck-menu, .ck-menubar');
      /** Document selectors to tell when their editor shows another Document. */
      const shownSubs = new Map<string, Set<() => void>>();
      const titleOf = (key: string) => {
        const t = instances.get(key)?.type;
        return (t && registry.editor(t)?.title) || 'Editor';
      };
      const activeKey = () => (activeId ? current.areas[activeId]?.editor.key : undefined);
      let menuAnchor: object | undefined;
      let lastClosed: { anchor: object; t: number } | undefined;
      function popup(anchor: HTMLElement | { x: number; y: number }, items: MenuItem[], closed?: () => void) {
        // A press on the anchor closes its open menu; the click that follows should not reopen it.
        if ('getBoundingClientRect' in anchor && lastClosed?.anchor === anchor && performance.now() - lastClosed.t < 400) return;
        const at = 'getBoundingClientRect' in anchor ? (({ left, bottom }) => ({ x: left, y: bottom + 4 }))(anchor.getBoundingClientRect()) : anchor;
        menuAnchor = anchor;
        setMenu({ ...at, items, ...(closed ? { closed } : {}) });
      }
      const openMenu = (anchor: HTMLElement | { x: number; y: number }, items: MenuItemSpec[]) =>
        popup(anchor, items.map(menuItem));
      /** The editors with a Document selector, by key: how the host shows one of them a Document. */
      const pickers = new Map<string, { kind: string | readonly string[]; plain?: boolean | readonly string[]; pictures?: boolean; pick(doc: string | undefined): void }>();
      /** Whether an editor reads this kind of Document, and whether it can show one at all. */
      const madeFor = (key: string, kind: string | undefined) => (k => !!k && reads({ shows: showsBy(pickers.get(key)) }, k))(registry.kind(kind ?? ''));
      /** An Area that shows no Documents, such as the Outliner: people open them from it. */
      const isTool = (a: Area) => !pickers.has(a.editor.key) && !showsOf(a.editor.type)?.length;
      const picks = (key: string, kind: string | undefined) => (k => !!k && canShow({ shows: showsBy(pickers.get(key)) }, k))(registry.kind(kind ?? ''));
      const makeContext = (key: string, type: string): EditorContext => ({
        commands: {
          // The title defaults to the one the manifest declares, which the Command's stand-in carries.
          register: c => commands.register({ id: c.id, title: c.title ?? commands.get(c.id)?.title ?? c.id, module: titleOf(key), when: c.when, run: (a: unknown) => c.run(a as never) }),
          run: (id, a) => commands.run(id, a).ran,
          call: (id, a) => commands.run(id, a).result,
        },
        notify: (m, o) => notify(m, { kind: o?.kind, area: o?.area ? areaOfKey(key) || undefined : undefined }),
        data: {
          ...dataApi,
          initial: (kind, saved, o) => {
            const kinds = [kind].flat();
            const all = store.documents().filter(x => kinds.includes(x.kind));
            const shows = (id: string) => (k => !!k && canShow({ shows: showsBy({ kind, ...o }) }, k))(registry.kind(store.info(id)?.kind ?? ''));
            const area = areaOfKey(key) || '', before = handed.get(area);
            handed.delete(area);
            if (!restarted.delete(key)) {
              if (before && shows(before)) return before;
              if (saved === null || (saved && store.wasDeleted(saved))) return undefined;
              if (saved && shows(saved)) return saved;
            }
            return all[0]?.id;
          },
          show: d => {
            shownDoc.set(key, d);
            if (d && (activeKey() === key || !store.active())) store.setActive(d);
            shownSubs.get(key)?.forEach(f => f());
          },
          selector: (el, o) => {
            learned.set(type, showsBy(o));
            const subs = shownSubs.get(key) ?? shownSubs.set(key, new Set()).get(key)!;
            pickers.set(key, o);
            // One asked for before there was an editor for it. Not at once: this editor is still being set up.
            if (awaited && picks(key, store.info(awaited)?.kind)) {
              const doc = awaited;
              awaited = undefined;
              queueMicrotask(() => store.info(doc) && pickers.get(key) === o && o.pick(doc));
            }
            const off = mountSelector(el, o, {
              store,
              title: k => registry.kind(k)?.title ?? k,
              templates: k => registry.templates().filter(t => t.kind === k).map(t => ({ id: t.id, title: t.title })),
              formats: formatsOf,
              current: () => shownDoc.get(key),
              plain: of => [...registry.kinds().values()].filter(k => k.plain && canShow({ shows: showsBy({ kind: [], plain: of }) }, k)).map(k => k.id),
              pictures: () => [...registry.kinds().values()].filter(k => k.paintable).map(k => k.id),
              painted: doc => dataApi.pictures(doc).length > 0,
              onShown: f => (subs.add(f), () => void subs.delete(f)),
              canClose: project.canClose,
              retired: k => !!registry.kind(k)?.retired,
              run: (id, a) => commands.run(id, a).result,
              popup: (anchor, items) => popup(anchor, items),
            });
            return () => {
              if (pickers.get(key) === o) pickers.delete(key);
              off();
            };
          },
        },
        project: projectFor(registry.ownerOf('editor', type)),
        properties: { mount: properties.mount, resolve: properties.resolve, contribute: p => properties.contribute(ownerOf(wid, key), p) },
        history,
        files: filesFor(registry.ownerOf('editor', type)),
        attachments: attachmentsApi,
        settings,
        tooltips: { set: setTooltip, show: showTooltip },
        view3d,
        menu: { open: openMenu },
        menus,
        area: {
          get id() {
            return areaOfKey(key) || '';
          },
          setTitle: t => setTitles(ts => ({ ...ts, [key]: t })),
        },
      });
      const instances = new Instances(editorSource, makeContext, () => setInstTick(t => t + 1), view, (inst, guard) => {
        const { key } = inst;
        const shown = () => shownDoc.get(key);
        const bar = createFindBar({ doc: view.document, target: inst.impl!.find!, memory: findMemory, guard, flush: () => (d => d && store.flush(d))(shown()) });
        const offData = store.onChange(e => e.type === 'data' && e.doc === shown() && bar.changed());
        const subs = shownSubs.get(key) ?? shownSubs.set(key, new Set()).get(key)!;
        subs.add(bar.changed);
        const { dispose } = bar;
        bar.dispose = () => (offData(), subs.delete(bar.changed), dispose());
        return bar;
      });
      const findOf = (id: string | undefined) => (id ? instances.get(current.areas[id]?.editor.key)?.find : undefined);
      findArea = () => [typingArea(), hoverId, activeId, ...Object.keys(current.areas)].find(id => findOf(id));
      const refsOf = (l: Layout) => {
        const refs = Object.values(l.areas).map(a => a.editor);
        if (l.maximized) refs.push(...Object.values(l.maximized.saved.areas).map(a => a.editor).filter(r => !refs.some(x => x.key === r.key)));
        return refs;
      };

      // ---- layout state ----
      // One Minimum size rule for every Area: the shell's floor, raised by the Editor type's own minimum.
      const minPx = (type: string) => {
        const t = registry.editor(type)?.minSize;
        return { w: Math.max(baseMin.w, t?.w ?? 0), h: Math.max(baseMin.h, t?.h ?? 0) };
      };
      const minFor = (a: Area) => {
        const m = minPx(a.editor.type);
        return { w: m.w / Math.max(sizeNow.w, 1), h: m.h / Math.max(sizeNow.h, 1) };
      };
      const fit = (l: Layout) => (sizeNow.w > 0 ? resolveWindowResize(l, sizeNow, a => minPx(a.editor.type)) : l);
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

      /** Split an Area for an editor of this type, which starts with the Document. */
      function beside(l: Layout, from: string, doc: string, type: string): Layout | LayoutError {
        // No room for two: it takes the place of this one.
        const to = divide(l, from, sizeNow, minPx(l.areas[from]!.editor.type), minPx(type)) ?? { layout: l, area: from };
        handed.set(to.area, doc);
        return switchEditor(to.layout, to.area, type);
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
        setTimeout(() => setToasts(ts => ts.filter(x => x.id !== t.id)), Math.max(3200, msg.length * 60));
      }

      // ---- gestures ----
      let endGesture: (() => void) | null = null;
      /** `key`: whether it took the key; `done` ends the gesture. */
      function gesture(h: { hint: string; cursor: string; move(e: PointerEvent): void; up(e: PointerEvent): void; key?(e: KeyboardEvent): boolean | 'done'; cancel(): void }) {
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
          const took = e.key === 'Escape' || h.key?.(e);
          if (!took) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape') cancel();
          else if (took === 'done') finish();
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
        if (e.shiftKey) return startDuplicate(e, id);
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
              setHint(side ? 'Release to <b>join</b>: the kept Area grows over the removed one · <b>Esc</b> cancels' : 'Can’t join: the Areas must share a full edge');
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

      /** Shift+drag from a corner: a copy of the Area in a new window, as in Blender. */
      function startDuplicate(e: PointerEvent, id: string) {
        const sx = e.clientX, sy = e.clientY;
        let far = false;
        gesture({
          hint: 'Drag out to open a copy of this Area in a <b>new window</b> · <b>Esc</b> cancels',
          cursor: 'copy',
          move(ev) {
            far = Math.hypot(ev.clientX - sx, ev.clientY - sy) > 24;
            setHint(far ? 'Release to open a copy of this Area in a <b>new window</b> · <b>Esc</b> cancels' : 'Drag out to open a copy of this Area in a <b>new window</b> · <b>Esc</b> cancels');
          },
          up() {
            if (far) wrun('window.new', { area: id });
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
        const split = (m: Overlay | null) => {
          if (m?.kind !== 'split') return;
          if (m.ok) wrun('screen.area.split', { area: m.area, dir, factor: m.factor });
          else notify('The Area is too small to split there.', { kind: 'error' });
        };
        // By the keyboard: the middle of the Area worked in, until the arrow keys or the pointer say otherwise.
        let now: Overlay | null = null;
        const half = (factor: number) => {
          const id = now?.kind === 'split' ? now.area : targetArea(), r = rectOf(current, current.areas[id]!);
          const lo = vertical ? r.x0 : r.y0, hi = vertical ? r.x1 : r.y1;
          now = { kind: 'split', area: id, dir, pos: lo + factor * (hi - lo), ok: !isError(splitArea(current, id, dir, factor, { min: minFor })), side: 'end', factor };
          setOverlay(now);
        };
        gesture({
          hint: `Click where to split (${vertical ? 'vertical' : 'horizontal'}), or arrow keys and <b>Enter</b> · <b>Esc</b> cancels`,
          cursor: vertical ? 'col-resize' : 'row-resize',
          move: ev => setOverlay((now = at(ev))),
          up: ev => split(at(ev)),
          key(e) {
            if (e.key === 'Enter') return now ? (split(now), 'done') : (half(0.5), true);
            const by = { ArrowLeft: -0.05, ArrowUp: -0.05, ArrowRight: 0.05, ArrowDown: 0.05 }[e.key];
            if (by === undefined) return false;
            half(clamp((now?.kind === 'split' ? now.factor : 0.5) + by, 0.05, 0.95));
            return true;
          },
          cancel() {},
        });
        if (byKey) half(0.5);
      }

      // ---- menus ----
      const typeTitle = (type: string) => registry.editor(type)?.title ?? type;
      function edgeMenu(e: MouseEvent, d: Divider) {
        e.preventDefault();
        // The menu key gives no place: the middle of the edge.
        const middle = (el => ({ clientX: el.left + el.width / 2, clientY: el.top + el.height / 2 }))((e.currentTarget as Element).getBoundingClientRect());
        const from = e.button === 2 ? e : middle;
        const p = norm(from);
        const vertical = d.orient === 'vertical';
        const off = 3 / Math.max(vertical ? sizeNow.w : sizeNow.h, 1);
        const A = vertical ? areaAt(current, d.pos - off, p.y) : areaAt(current, p.x, d.pos - off);
        const B = vertical ? areaAt(current, d.pos + off, p.y) : areaAt(current, p.x, d.pos + off);
        const [sa, sb] = vertical ? ['left', 'right'] : ['top', 'bottom'];
        const name = (id?: string) => (id ? typeTitle(current.areas[id]!.editor.type) : '');
        const canJoin = !!(A && B && sharedSide(current, A, B));
        // Pointing at an item shows what it will do on the Areas themselves.
        const show = (o: Overlay) => () => (setOverlay(o), () => setOverlay(null));
        const join = (keep: string, remove: string) => show({ kind: 'join', keep, remove, ok: true, side: sharedSide(current, keep, remove) });
        const items: MenuItem[] = [
          { header: 'Area' },
          { label: 'Vertical Split', run: () => wrun('screen.area.split.interactive', { dir: 'vertical' }) },
          { label: 'Horizontal Split', run: () => wrun('screen.area.split.interactive', { dir: 'horizontal' }) },
          'sep',
          ...(canJoin
            ? ([
                { label: `Join Areas, keep ${sa}`, sub: name(A), preview: join(A!, B!), run: () => wrun('screen.area.join', { keep: A, remove: B }) },
                { label: `Join Areas, keep ${sb}`, sub: name(B), preview: join(B!, A!), run: () => wrun('screen.area.join', { keep: B, remove: A }) },
              ] as MenuItem[])
            : [{ label: 'Join Areas', sub: 'the Areas must share a full edge', disabled: true }]),
          { label: 'Swap Areas', disabled: !(A && B), preview: A && B ? show({ kind: 'swap', a: A, b: B }) : undefined, run: () => wrun('screen.area.swap', { a: A, b: B }) },
        ];
        setMenu({ x: from.clientX, y: from.clientY, items });
      }
      /** An edge that has the keyboard: arrow keys move it, Enter opens its menu. */
      function edgeKey(e: KeyboardEvent & { currentTarget: HTMLElement }, d: Divider) {
        if (e.key === 'Enter') {
          e.preventDefault();
          return void e.currentTarget.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        }
        const by = (d.orient === 'vertical' ? { ArrowLeft: -1, ArrowRight: 1 } : { ArrowUp: -1, ArrowDown: 1 })[e.key as 'ArrowUp'];
        if (!by || e.ctrlKey || e.altKey || e.metaKey) return;
        e.preventDefault();
        wrun('screen.divider.move', { edge: d.edge, delta: by * (e.shiftKey ? 0.05 : 0.01) });
      }
      /** A right-click nothing else answered. The browser's own menu (Back, Reload…) is only for text: copying, spelling. */
      function anyMenu(e: MouseEvent) {
        const el = e.target as Element, sel = view.getSelection();
        if (e.defaultPrevented || e.shiftKey || isTextInput(el) || el.closest('[contenteditable="true"], a[href]') || (sel && !sel.isCollapsed && sel.containsNode(el, true))) return;
        e.preventDefault();
        const id = el.closest('.ck-area-header') && el.closest<HTMLElement>('[data-area]')?.dataset.area;
        if (!id || !current.areas[id]) return;
        // An Area's header: what can be done to the Area, as in the View menu.
        const to = (command: string, label: string, sub?: string): MenuItem => ({ label, sub, run: () => wrun(command, { area: id }) });
        setMenu({ x: e.clientX, y: e.clientY, items: [
          { header: typeTitle(current.areas[id]!.editor.type) },
          to('screen.area.maximize', current.maximized ? 'Restore Area' : 'Maximize Area', keyLabel(keymap.chordsFor('screen.area.maximize')[0])),
          { label: 'Vertical Split', run: () => wrun('screen.area.split.interactive', { dir: 'vertical' }) },
          { label: 'Horizontal Split', run: () => wrun('screen.area.split.interactive', { dir: 'horizontal' }) },
          to('screen.area.window', 'Duplicate Area into New Window'),
        ] });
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
          if (!b || (NATIVE[b.command] && chordOf(e) === normalizeChord(`Mod+${NATIVE[b.command]}`, isMac))) return;
          e.preventDefault();
          run(b.command, b.args);
        };
        const stopClipboard = clip.listen(view.document, isTextInput);
        const focused = () => {
          const el = view.document.activeElement as HTMLElement | null;
          if (!inMenu(el)) hadFocus = el && el !== view.document.body ? el : undefined;
          const area = el?.closest<HTMLElement>('.ck-area')?.dataset.area;
          if (el && area && !el.closest('.ck-area-header')) lastFocus.set(area, el);
        };
        // A press may also take the focus from everything, which no event tells.
        const pressed = (e: Event) => {
          byKey = false;
          if (!inMenu(e.target as Element) && !hadFocus?.contains(e.target as Node)) hadFocus = undefined;
          view.setTimeout(focused);
        };
        const typed = () => void (byKey = true);
        view.addEventListener('keydown', typed, true);
        view.addEventListener('focusin', focused);
        view.addEventListener('pointerdown', pressed, true);
        view.addEventListener('keydown', onKey);
        view.addEventListener('contextmenu', anyMenu);
        return () => {
          ro.disconnect();
          offUndo();
          stopClipboard();
          view.removeEventListener('keydown', typed, true);
          view.removeEventListener('focusin', focused);
          view.removeEventListener('pointerdown', pressed, true);
          view.removeEventListener('keydown', onKey);
          view.removeEventListener('contextmenu', anyMenu);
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
            editor: a?.editor.type, 'area.maximized': !!current.maximized, inputFocused: isTextInput(view.document.activeElement), ownUndo: ownUndo(view.document.activeElement), gesture: gestureActive,
            'find.can': !!findArea(), 'find.open': !!findOf(typingArea() ?? activeId)?.isOpen,
            'data.canImport': registry.formats().some(f => f.import),
            'data.canPrint': !!pageFormat(store.info(store.active() ?? '')?.kind),
            'project.any': !!project.folder() || store.documents().some(d => !registry.kind(d.kind)?.transient), 'project.hasRecent': project.recent().length > 0, 'project.canClose': project.canClose(store.active() ?? ''),
            'window.main': o.main, 'window.closable': !o.first,
          };
        },
        openTypes: () => instances.keys().map(k => instances.get(k)!).filter(i => i.status === 'ok').map(i => i.type),
        writing: () => {
          const el = view.document.activeElement;
          if (isTextInput(el)) return el as HTMLElement;
          return hadFocus?.isConnected && isTextInput(hadFocus) && (!el || el === view.document.body || inMenu(el)) ? hadFocus : undefined;
        },
        clipboard: () => (activeId ? instances.get(current.areas[activeId]?.editor.key)?.impl?.clipboard : undefined),
        workspaceId: () => wsId,
        showWorkspace,
        remount: () => {
          if (closed) return;
          const l = capture(current);
          for (const k of instances.keys()) restarted.add(k);
          instances.disposeAll();
          activeId = hoverId = undefined;
          setActive(undefined);
          show(fit(l));
        },
        restart: types => {
          if (closed || !instances.keys().some(k => types.has(instances.get(k)!.type))) return () => {};
          const l = capture(current);
          instances.drop(types);
          return () => !closed && show(fit(l));
        },
        titleOf,
        size: () => sizeNow,
        current: () => current,
        capture: () => capture(current),
        setLayout: l => show(fit(l)),
        commit,
        minFor,
        targetArea,
        find: () => findOf(findArea()),
        /**
         * Files dragged from outside, where no editor takes them: mark where the new Documents will show, and import
         * them when they are dropped. What cannot be imported is refused: the browser would open it in place of the app.
         */
        fileDrag(e) {
          const over = overlay();
          const clear = () => overlay()?.kind === 'drop' && setOverlay(null);
          const ours = !e.defaultPrevented && !!e.dataTransfer?.types.includes('Files');
          // Leaving one part of the window enters another, which says so first.
          if (e.type === 'dragleave') return void (e.relatedTarget || clear());
          view.clearTimeout(dragEnd);
          if (!ours) return void clear();
          e.preventDefault();
          const p = norm(e);
          const at = p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? areaAt(current, p.x, p.y) : undefined;
          const area = at && registry.formats().some(f => f.import && picks(current.areas[at]!.editor.key, f.kind)) ? at : undefined;
          const take = maybeDocuments(e.dataTransfer);
          if (e.type === 'drop') {
            clear();
            if (take) void takeDrop(win, e.dataTransfer!, area);
            return;
          }
          e.dataTransfer!.dropEffect = take ? 'copy' : 'none';
          if (!take) return void clear();
          if (over?.kind !== 'drop' || over.area !== area) setOverlay({ kind: 'drop', ...(area ? { area } : {}) });
          // Some browsers do not say when the drag is given up (Escape). While it goes on, this comes all the time.
          dragEnd = view.setTimeout(clear, 800);
        },
        shows: area => {
          const key = current.areas[area ?? '']?.editor.key ?? '';
          return store.info(shownDoc.get(key) ?? '')?.kind ?? [pickers.get(key)?.kind ?? []].flat()[0];
        },
        show(doc, area, made) {
          const kind = store.info(doc)?.kind;
          const can = Object.values(current.areas).filter(a => picks(a.editor.key, kind));
          // One made for it before one that shows its text, unless text is all there is to see.
          const text = onlyText(doc);
          const first = can.filter(a => madeFor(a.editor.key, kind) !== text);
          const at = made ? first : can.some(a => a.id === area) || !first.length ? can : first;
          const a = [area, ...lastUsed].map(id => at.find(x => x.id === id)).find(x => x) ?? at[0];
          if (a) pickers.get(a.editor.key)!.pick(doc);
          return !!a;
        },
        showIn(doc, type, area) {
          const can = Object.values(current.areas).filter(a => a.editor.type === type && picks(a.editor.key, store.info(doc)?.kind));
          const has = can.find(a => shownDoc.get(a.editor.key) === doc);
          const a = has ?? lastUsed.map(id => can.find(x => x.id === id)).find(x => x) ?? can[0];
          if (a) {
            if (!has) pickers.get(a.editor.key)!.pick(doc);
            return true;
          }
          const from = targetArea(area);
          // A tool such as the Outliner is not what it belongs beside.
          if (area === undefined && isTool(current.areas[from]!)) return openAnew(win, doc, type);
          return commit(`Open ${typeTitle(type)}`, l => {
            const back = l.maximized ? toggleMaximize(l, from) : l;
            return isError(back) ? back : beside(back, from, doc, type);
          });
        },
        open(doc, type, split) {
          return commit(`Open ${typeTitle(type)}`, l => {
            const to = roomFor(l, sizeNow, targetArea(), isTool);
            if (to.alone || split) {
              const back = to.layout.maximized ? toggleMaximize(to.layout, to.area) : to.layout;
              return isError(back) ? back : beside(back, to.area, doc, type);
            }
            handed.set(to.area, doc);
            return switchEditor(to.layout, to.area, type);
          });
        },
        hand: (area, doc) => void handed.set(area, doc),
        handOver: area => void handed.set(area, shownDoc.get(current.areas[area]?.editor.key ?? '')),
        displays: doc => Object.values(current.areas).some(a => pickers.has(a.editor.key) && shownDoc.get(a.editor.key) === doc),
        pickSplit,
        nextArea(by) {
          // In reading order: from the top, and from the left.
          const frames = [...screenEl.querySelectorAll<HTMLElement>(':scope > .ck-area')].map(el => ({ el, r: el.getBoundingClientRect() })).sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left).map(x => x.el);
          const on = view.document.activeElement?.closest<HTMLElement>('.ck-area') ?? frames.find(f => f.dataset.area === activeId);
          const to = frames[((on ? frames.indexOf(on) : by > 0 ? -1 : 0) + by + frames.length) % frames.length];
          if (!to) return;
          // Where the keyboard was in it, else what the editor has for it, such as a list or a text. Not its first
          // button, which may be a bin: then the editor itself, and Tab goes on from there.
          const can = (el: Element | null | undefined): el is HTMLElement => !!el?.isConnected && (el as HTMLElement).offsetParent !== null;
          const was = lastFocus.get(to.dataset.area!);
          const main = to.querySelector<HTMLElement>('.region-main');
          if (main && !main.hasAttribute('tabindex')) main.tabIndex = -1;
          const own = [...(main?.querySelectorAll('textarea, [contenteditable=true], [tabindex="0"]') ?? [])].find(can);
          (was && to.contains(was) && can(was) ? was : own ?? main)?.focus({ focusVisible: true } as FocusOptions);
        },
        notify,
        popup,
        search: showSearch,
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
        let hslot!: HTMLDivElement, body!: HTMLDivElement, finder!: HTMLDivElement, header!: HTMLDivElement;
        // A header whose editor's buttons do not fit folds: » opens it over the Area on as many rows as it needs,
        // and the mouse wheel scrolls it sideways, as in Blender. The buttons are the editor's own, so they are
        // never moved or copied, only laid out again.
        const [folded, setFolded] = createSignal(false);
        const [unfolded, setUnfolded] = createSignal(false);
        let open = false, check = () => {};
        createEffect(
          () => unfolded(),
          u => {
            open = u;
            hslot.scrollLeft = 0;
            if (!u) check();
          },
        );
        onSettled(() => {
          const V = view as Window & typeof globalThis;
          let frame = 0;
          check = () => {
            if (frame) return;
            frame = V.requestAnimationFrame(() => {
              frame = 0;
              // Laid out on rows, it fits by design: keep the button until it closes.
              if (!open) setFolded(hslot.scrollWidth > hslot.clientWidth + 1);
            });
          };
          const ro = new V.ResizeObserver(check);
          ro.observe(hslot);
          const mo = new V.MutationObserver(check);
          mo.observe(hslot, { childList: true, subtree: true, characterData: true, attributes: true });
          const wheel = (e: WheelEvent) => {
            if (open || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY) || hslot.scrollWidth <= hslot.clientWidth) return;
            e.preventDefault();
            hslot.scrollLeft += e.deltaY;
          };
          hslot.addEventListener('wheel', wheel, { passive: false });
          const outside = (e: Event) => {
            if (open && !header.contains(e.target as Node)) setUnfolded(false);
          };
          V.document.addEventListener('pointerdown', outside, true);
          check();
          return () => {
            ro.disconnect();
            mo.disconnect();
            V.cancelAnimationFrame(frame);
            V.document.removeEventListener('pointerdown', outside, true);
          };
        });
        createEffect(
          () => inst(),
          i => {
            const r = i?.regions;
            hslot.replaceChildren(...(r?.header ? [r.header] : []));
            finder.replaceChildren(...(i?.find ? [i.find.el] : []));
            body.replaceChildren(...[r?.toolbar, r?.main].filter((x): x is HTMLElement => !!x));
          },
        );
        const focus = (el: HTMLElement) => {
          const enter = () => {
            if (activeId === p.id) return;
            const old = activeId && current.areas[activeId]?.editor.key;
            // An editor that drags stops the press from moving the keyboard here: keys would still go to the text left behind.
            const held = view.document.activeElement as HTMLElement | null;
            if (held?.closest('[data-area]') && !el.contains(held)) held.blur();
            activeId = p.id;
            lastUsed = [p.id, ...lastUsed.filter(x => x !== p.id && current.areas[x])];
            setActive(p.id);
            instances.call(old || undefined, 'deactivate');
            const key = current.areas[p.id]?.editor.key;
            instances.call(key, 'activate');
            if (key) properties.focus(ownerOf(wid, key));
            const doc = key && shownDoc.get(key);
            if (doc) store.setActive(doc);
          };
          el.addEventListener('pointerdown', enter, true);
          // The keyboard came here from another Area.
          el.addEventListener('keyup', e => (e.key === 'Tab' || e.key === 'F6') && el.contains(view.document.activeElement) && enter(), true);
        };
        return (
          <div
            class={['ck-area', { active: active() === p.id }]}
            data-area={p.id}
            ref={focus}
            onPointerEnter={() => (hoverId = p.id)}
            style={{ left: (rect()?.x ?? 0) + 1 + 'px', top: (rect()?.y ?? 0) + 1 + 'px', width: Math.max(0, (rect()?.w ?? 0) - 2) + 'px', height: Math.max(0, (rect()?.h ?? 0) - 2) + 'px' }}
          >
            <div
              class={['ck-area-header', { unfolded: unfolded() }]}
              ref={header}
              onKeyDown={e => {
                if (e.key === 'Escape' && unfolded()) setUnfolded(false);
              }}
            >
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
              <Show when={folded()}>
                <button
                  type="button"
                  class={['hbtn', 'ck-fold', { on: unfolded() }]}
                  title={unfolded() ? 'Fold the header again (Esc)' : 'Show the whole header; the mouse wheel also scrolls it'}
                  aria-expanded={unfolded() ? 'true' : 'false'}
                  onClick={() => void setUnfolded(u => !u)}
                >
                  »
                </button>
              </Show>
              <button
                type="button"
                class={['hbtn', { on: !!layout().maximized }]}
                title={layout().maximized ? 'Restore (Ctrl+Space)' : 'Maximize (Ctrl+Space)'}
                onClick={() => wrun('screen.area.maximize', { area: p.id })}
              >
                {layout().maximized ? '⤡' : '⤢'}
              </button>
            </div>
            <Show when={unfolded()}>
              <div class="ck-hspacer" />
            </Show>
            <div class="ck-find-slot" ref={finder} />
            <div class="ck-area-body" ref={body} />
            <div class="ck-toasts">
              <For each={toasts().filter(t => t.area === p.id)}>
                {t => <div class={['ck-toast', { err: t.kind === 'error' }]} role={t.kind === 'error' ? 'alert' : 'status'}><Rich text={t.msg} /></div>}
              </For>
            </div>
            <Show when={!layout().maximized}>
              <For each={['tl', 'tr', 'bl', 'br'] as Corner[]}>
                {c => <div class={['ck-corner', c]} ref={el => setTooltip(el, CORNER_TIP)} onPointerDown={e => startCorner(e, p.id, c)} />}
              </For>
            </Show>
          </div>
        );
      };

      const OverlayView = () => (
        <Show when={overlay()}>
          {o => {
            const box = (id: string) => pixels()[id];
            const areaStyle = (b?: { x: number; y: number; w: number; h: number }) => ({ left: (b?.x ?? 0) + 1 + 'px', top: (b?.y ?? 0) + 1 + 'px', width: (b?.w ?? 0) - 2 + 'px', height: (b?.h ?? 0) - 2 + 'px' });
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
                    <>
                      {/* The Area that stays is marked in the accent colour, the one that goes in the error colour. */}
                      <Show when={j().ok}>
                        <div class="ck-ov-area keep" style={areaStyle(box(j().keep))}>
                          <span class="ck-ov-label">Kept: grows over the removed Area</span>
                        </div>
                      </Show>
                      <div class={['ck-ov-area remove', { bad: !j().ok }]} style={areaStyle(box(j().remove))}>
                        <span class="ck-ov-arrow">{j().ok && j().side ? ARROW[j().side!] : '✕'}</span>
                        <span class="ck-ov-label">{j().ok ? `Removed: its ${SIDE_WORD[OPPOSITE[j().side!]]} neighbour grows over it` : 'Can’t join: the Areas must share a full edge'}</span>
                      </div>
                    </>
                  )}
                </Show>
                <Show when={o().kind === 'swap' && (o() as Extract<Overlay, { kind: 'swap' }>)}>
                  {w => (
                    <For each={[w().a, w().b]}>
                      {id => (
                        <div class="ck-ov-area keep" style={areaStyle(box(id))}>
                          <span class="ck-ov-arrow">⇄</span>
                          <span class="ck-ov-label">Swapped with the other marked Area</span>
                        </div>
                      )}
                    </For>
                  )}
                </Show>
                <Show when={o().kind === 'drop' && (o() as Extract<Overlay, { kind: 'drop' }>)}>
                  {d => (
                    <div class="ck-ov-area keep" style={d().area ? areaStyle(box(d().area!)) : { inset: '1px' }}>
                      <span class="ck-ov-arrow">↓</span>
                      <span class="ck-ov-label">{d().area ? 'Drop to import here' : 'Drop to import'}</span>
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
                  role="separator"
                  tabindex="0"
                  aria-label="Edge between Areas"
                  aria-orientation={d().orient}
                  aria-valuenow={Math.round(d().pos * 100)}
                  onKeyDown={e => edgeKey(e, d())}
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
                  const el = view.document.activeElement;
                  if ((!el || el === view.document.body || inMenu(el)) && hadFocus?.isConnected) hadFocus.focus({ preventScroll: true });
                  setMenu(null);
                  m.closed?.();
                }}
              />
            )}
          </Show>
        </div>
      );
    };

    const disposeRender = render(() => <App />, rootEl);
    const stopTips = installTooltips(view, rootEl, tipOptions(view));
    let searchBox: ReturnType<typeof openSearch> | undefined;
    function showSearch() {
      if (searchBox) return searchBox.focus();
      searchBox = openSearch({
        view,
        parent: rootEl.querySelector<HTMLElement>('.ck-app') ?? rootEl,
        items: searchItems,
        recent: () => recentSearch,
        ran: it => {
          const i = recentSearch.indexOf(it.id);
          if (i >= 0) recentSearch.splice(i, 1);
          recentSearch.unshift(it.id);
          recentSearch.length = Math.min(recentSearch.length, 20);
        },
        onClose: () => (searchBox = undefined),
      });
    }
    wins.set(wid, win);
    // A new window starts at the webview's own zoom.
    applyScale();
    if (!first) first = win;
    for (const type of ['dragenter', 'dragover', 'dragleave', 'drop'] as const) view.addEventListener(type, win.fileDrag);
    view.addEventListener('focus', () => {
      focusWindow(win);
      // The user comes back from another program, which may have changed a file that is open here.
      void project.readAgain();
    });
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
      searchBox?.close();
      disposeRender();
      stopTips();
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
  pictures.changed();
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
    commands, keymap, undo, data: store, files, menus, plugins: registry, pluginManager, settings,
    getLayout: () => firstWin.capture(),
    setLayout: l => firstWin.setLayout(l),
    windows: () => [...wins.values()].map(w => ({ id: w.id, main: w.main, ...(w.parent ? { parent: w.parent } : {}), ...(w.workspaceId() ? { workspace: w.workspaceId() } : {}), layout: w.capture() })),
    workspaces: () => workspaces.map(w => ({ id: w.id, name: w.name, ...(shownIn(w.id) ? { window: shownIn(w.id)!.id } : {}) })),
    save,
    notify: (m, o) => activeWin.notify(m, o),
    dispose() {
      clearInterval(autosave);
      pictures.stop();
      window.removeEventListener('pagehide', closeAll);
      window.removeEventListener('pageshow', onShow);
      closeAll();
      firstWin.dispose();
      pluginManager.dispose();
      registry.dispose();
    },
  };
}
