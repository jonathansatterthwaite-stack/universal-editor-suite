/**
 * Reference host app: the shell, the Data Visualizer, the Outliner, Properties, Undo History and the demo editors.
 * Until Workspaces arrive (milestone 4), `?layout=shapes` picks the Shapes layout instead of the Data one.
 *
 * Each Plugin is its manifest, read now, and a dynamic import of its code, which the bundler splits into a file
 * of its own: it is fetched only when the Plugin is first needed (docs/PLAN.md §6.3).
 */
import { createLayout, isError, setEditorState, splitArea, switchEditor, type Layout } from '@chimerikal/layout-core';
import { mountShell } from '@chimerikal/shell';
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

const which = new URLSearchParams(location.search).get('layout') ?? 'data';
const shell = mountShell(document.getElementById('app')!, {
  plugins: PLUGINS,
  layout: (LAYOUTS[which] ?? LAYOUTS.data!)(),
  title: 'Chimerikal',
});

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

// For poking at the shell from the dev tools console.
(window as unknown as { shell: typeof shell }).shell = shell;
