/**
 * Reference host app: the shell, the Text Editor, the Data Visualizer, the Image Editor, the 3D Viewer, the Outliner, Properties, Undo History and the demo editors.
 * Its factory Workspaces are Data, Writing, Drawing and 3D; `?layout=drawing` starts on Drawing. The session is saved in the
 * browser's local storage, or in the app-data folder in the desktop app (`src-tauri/src/lib.rs`), which also holds
 * the Plugins folder there (in the browser it is the site's private storage).
 *
 * Each Plugin is its manifest, read now, and a dynamic import of its code, which the bundler splits into a file
 * of its own: it is fetched only when the Plugin is first needed (docs/PLAN.md §6.3).
 */
import { createLayout, isError, setEditorState, splitArea, switchEditor, type Layout } from '@chimerikal/layout-core';
import { mountShell, type PluginStore, type ShellApi, type ShellStorage } from '@chimerikal/shell';
import { nativeFiles, nativeFileDialogs, nativePrinter } from './native';
import type { Plugin, PluginManifest } from '@chimerikal/plugin-api';
import dataVisualizer from '@chimerikal/data-visualizer/plugin.json';
import outliner from '@chimerikal/outliner/plugin.json';
import properties from '@chimerikal/properties/plugin.json';
import undoHistory from '@chimerikal/undo-history/plugin.json';
import text from '@chimerikal/text/plugin.json';
import image from '@chimerikal/image/plugin.json';
import viewer3d from '@chimerikal/viewer3d/plugin.json';
import demoEditors from '@chimerikal/demo-editors/plugin.json';
import examples from '@chimerikal/example-documents/plugin.json';

// Manifests are data: the registry checks them, so they need no checking here.
const plugin = (manifest: object, load: Plugin['load']): Plugin => ({ manifest: manifest as PluginManifest, load });
const PLUGINS = [
  plugin(text, () => import('@chimerikal/text')),
  plugin(dataVisualizer, () => import('@chimerikal/data-visualizer')),
  plugin(outliner, () => import('@chimerikal/outliner')),
  plugin(properties, () => import('@chimerikal/properties')),
  plugin(undoHistory, () => import('@chimerikal/undo-history')),
  plugin(image, () => import('@chimerikal/image')),
  plugin(viewer3d, () => import('@chimerikal/viewer3d')),
  plugin(demoEditors, () => import('@chimerikal/demo-editors')),
  // Example Documents, for trying the app: development builds only (or VITE_EXAMPLES=1). In a release build the
  // condition is false, so the bundler leaves the Plugin and its data out.
  ...(import.meta.env.DEV || import.meta.env.VITE_EXAMPLES === '1' ? [plugin(examples, () => import('@chimerikal/example-documents'))] : []),
];

type Step = (l: Layout) => ReturnType<typeof splitArea>;

/** Layouts are built from ordinary operations, so they are valid by construction. */
function build(first: string, steps: Step[]): Layout {
  let l = createLayout({ type: first });
  for (const s of steps) {
    const r = s(l);
    if (isError(r)) throw r;
    l = r;
  }
  return l;
}

const LAYOUTS: Record<string, () => Layout> = {
  /** The "Data" Workspace template (DATA-VISUALIZER.md §2): the Data Visualizer, the Outliner over Properties (as in Blender), the Undo History, and a second Document. */
  data: () =>
    build('data-visualizer', [
      l => splitArea(l, 'a1', 'vertical', 0.74), // a1 left | a2 Properties, full height
      l => splitArea(l, 'a1', 'horizontal', 0.72), // a1 Data Visualizer | a3 below it
      l => splitArea(l, 'a3', 'vertical', 0.5), // a3 Undo History | a4 Shapes
      l => splitArea(l, 'a2', 'horizontal', 0.42), // a2 Outliner over a5 Properties
      l => switchEditor(l, 'a2', 'outliner'),
      l => switchEditor(l, 'a5', 'properties'),
      l => switchEditor(l, 'a3', 'undo-history'),
      l => switchEditor(l, 'a4', 'shapes'),
    ]),
  /** Writing: the text, with its headings in the Outliner over Properties. */
  writing: () =>
    build('text', [
      l => splitArea(l, 'a1', 'vertical', 0.76),
      l => splitArea(l, 'a2', 'horizontal', 0.5),
      l => switchEditor(l, 'a2', 'outliner'),
      l => switchEditor(l, 'a3', 'properties'),
    ]),
  /** 3D: a scene, with its objects and their layers in the Outliner over Properties. */
  threeD: () =>
    build('viewer3d', [
      l => splitArea(l, 'a1', 'vertical', 0.72),
      l => splitArea(l, 'a2', 'horizontal', 0.3),
      l => switchEditor(l, 'a2', 'outliner'),
      l => switchEditor(l, 'a3', 'properties'),
    ]),
  shapes: () =>
    build('text', [
      l => splitArea(l, 'a1', 'vertical', 0.7),
      l => splitArea(l, 'a1', 'horizontal', 0.72),
      l => splitArea(l, 'a2', 'horizontal', 0.6),
      l => switchEditor(l, 'a1', 'shapes'),
      l => switchEditor(l, 'a2', 'properties'),
      l => switchEditor(l, 'a4', 'properties'),
      l => setEditorState(l, 'a4', { target: 'document' }),
    ]),
};

/** The desktop app's Tauri bridge (`app.withGlobalTauri`); absent in a browser. */
interface TauriGlobal {
  core: { invoke<T>(cmd: string, args?: object | Uint8Array, options?: { headers: Record<string, string> }): Promise<T> };
  window: { getCurrentWindow(): { onCloseRequested(f: () => Promise<void> | void): Promise<unknown> } };
}
const tauri = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;

/** Files in the app-data folder, through the `store_read` and `store_write` commands. */
const appDataFiles = (t: TauriGlobal): ShellStorage => ({
  read: async name => (await t.core.invoke<string | null>('store_read', { name })) ?? undefined,
  write: (name, text) => t.core.invoke('store_write', { name, text }),
});

/**
 * The Plugins folder, `plugins` in the app-data folder, through the `plugins_*` commands. A Plugin's folder can be
 * dropped there by hand too; it is found at the next start.
 */
const appDataPlugins = (t: TauriGlobal): PluginStore => {
  const store: PluginStore = {
    list: () => t.core.invoke<string[]>('plugins_list'),
    read: async (dir, path) => (await t.core.invoke<string | null>('plugin_read', { dir, path })) ?? undefined,
    write: (dir, files) => t.core.invoke('plugin_write', { dir, files }),
    remove: dir => t.core.invoke('plugin_remove', { dir }),
  };
  void t.core.invoke<string>('plugins_where').then(w => (store.where = w), () => {});
  return store;
};

const params = new URLSearchParams(location.search);
// `shapes` is what the Drawing Workspace was called before: old links still work.
const which = params.get('layout')?.replace(/^shapes$/, 'drawing');
mountShell(document.getElementById('app')!, {
  plugins: PLUGINS,
  workspaces: [
    { name: 'Data', layout: LAYOUTS.data!() },
    { name: 'Writing', layout: LAYOUTS.writing!() },
    { name: 'Drawing', layout: LAYOUTS.shapes!() },
    { name: '3D', layout: LAYOUTS.threeD!() },
  ],
  ...(which ? { start: which === '3d' ? '3D' : which[0]!.toUpperCase() + which.slice(1) } : {}),
  // The desktop app zooms its windows for Resolution Scale; a browser has its own zoom (Ctrl + plus or minus).
  ...(tauri ? { storage: appDataFiles(tauri), pluginStore: appDataPlugins(tauri), zoom: (scale: number) => tauri.core.invoke('set_zoom', { scale }),
    // Folders and file dialogs through the system's own, the same on Windows, macOS and Linux.
    files: nativeFiles((c, a, o) => tauri.core.invoke(c, a, o)), fileDialogs: nativeFileDialogs((c, a, o) => tauri.core.invoke(c, a, o)), printer: nativePrinter((c, a, o) => tauri.core.invoke(c, a, o)),
    openUrl: (_view: Window, url: string) => tauri.core.invoke('open_url', { url }),
    ask: (_view: Window, message: string) => tauri.core.invoke<boolean>('ask', { message }),
    // A pop-up closed from the page stays in the taskbar: the window itself is closed from Rust.
    windows: {
      list: () => tauri.core.invoke<string[]>('window_labels'),
      destroy: (label: string) => tauri.core.invoke('window_destroy', { label }).catch(() => {}),
    } } : {}),
  view3d: async () => (await import('@chimerikal/viewer3d/view')).view3d,
  // `?fresh` starts from the factory Workspaces without reading the last session (it is still saved over).
  restore: !params.has('fresh'),
  title: 'Chimerikal',
}).then(setUp, e => {
  document.getElementById('app')!.textContent = `The app could not start: ${e instanceof Error ? e.message : String(e)}`;
  throw e;
});

function setUp(shell: ShellApi) {
  // Help links for this app. Plugins and apps add to the top bar's menus the same way.
  const REPO = 'https://github.com/jonathansatterthwaite-stack/universal-editor-suite';
  for (const [label, url, order] of [
    ['User Guide', `${REPO}/blob/main/docs/guide/README.md`, 10],
    ['Framework Plan', `${REPO}/blob/main/docs/PLAN.md`, 11],
    ['Report a Bug', `${REPO}/issues/new`, 20],
  ] as const)
    shell.menus.add({ menu: 'help', command: 'app.openLink', args: { url }, label, order, group: order < 20 ? 'docs' : 'support' });

  // The desktop app saves the session before its window closes.
  tauri?.window.getCurrentWindow().onCloseRequested(() => shell.save({ final: true }));

  // For poking at the shell from the dev tools console.
  (window as unknown as { shell: ShellApi }).shell = shell;
}
