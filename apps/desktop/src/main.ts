/**
 * Reference host app: the shell, the Data Visualizer, the Outliner, Properties, Undo History and the demo editors.
 * Its factory Workspaces are Data and Shapes; `?layout=shapes` starts on Shapes. The session is saved in the
 * browser's local storage, or in the app-data folder in the desktop app (`src-tauri/src/lib.rs`).
 *
 * Each Plugin is its manifest, read now, and a dynamic import of its code, which the bundler splits into a file
 * of its own: it is fetched only when the Plugin is first needed (docs/PLAN.md §6.3).
 */
import { createLayout, isError, setEditorState, splitArea, switchEditor, type Layout } from '@chimerikal/layout-core';
import { mountShell, type ShellApi, type ShellStorage } from '@chimerikal/shell';
import type { Plugin, PluginManifest } from '@chimerikal/plugin-api';
import dataVisualizer from '@chimerikal/data-visualizer/plugin.json';
import outliner from '@chimerikal/outliner/plugin.json';
import properties from '@chimerikal/properties/plugin.json';
import undoHistory from '@chimerikal/undo-history/plugin.json';
import demoEditors from '@chimerikal/demo-editors/plugin.json';

// Manifests are data: the registry checks them, so they need no checking here.
const plugin = (manifest: object, load: Plugin['load']): Plugin => ({ manifest: manifest as PluginManifest, load });
const PLUGINS = [
  plugin(dataVisualizer, () => import('@chimerikal/data-visualizer')),
  plugin(outliner, () => import('@chimerikal/outliner')),
  plugin(properties, () => import('@chimerikal/properties')),
  plugin(undoHistory, () => import('@chimerikal/undo-history')),
  plugin(demoEditors, () => import('@chimerikal/demo-editors')),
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
  core: { invoke<T>(cmd: string, args?: object): Promise<T> };
  window: { getCurrentWindow(): { onCloseRequested(f: () => Promise<void> | void): Promise<unknown> } };
}
const tauri = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;

/** Files in the app-data folder, through the `store_read` and `store_write` commands. */
const appDataFiles = (t: TauriGlobal): ShellStorage => ({
  read: async name => (await t.core.invoke<string | null>('store_read', { name })) ?? undefined,
  write: (name, text) => t.core.invoke('store_write', { name, text }),
});

const params = new URLSearchParams(location.search);
const which = params.get('layout');
mountShell(document.getElementById('app')!, {
  plugins: PLUGINS,
  workspaces: [
    { name: 'Data', layout: LAYOUTS.data!() },
    { name: 'Shapes', layout: LAYOUTS.shapes!() },
  ],
  ...(which ? { start: which[0]!.toUpperCase() + which.slice(1) } : {}),
  ...(tauri ? { storage: appDataFiles(tauri) } : {}),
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
  for (const [id, title, url, order] of [
    ['help.docs', 'Documentation', `${REPO}#readme`, 10],
    ['help.plan', 'Framework Plan', `${REPO}/blob/main/docs/PLAN.md`, 11],
    ['help.bug', 'Report a Bug', `${REPO}/issues/new`, 20],
  ] as const) {
    shell.commands.register({ id, title, module: 'App', run: () => shell.openUrl(url) });
    shell.menus.add({ menu: 'help', command: id, order, group: order < 20 ? 'docs' : 'support' });
  }

  // The desktop app saves the session before its window closes.
  tauri?.window.getCurrentWindow().onCloseRequested(() => shell.save({ final: true }));

  // For poking at the shell from the dev tools console.
  (window as unknown as { shell: ShellApi }).shell = shell;
}
