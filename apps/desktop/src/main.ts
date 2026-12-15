/**
 * Reference host app: the shell, the Data Visualizer, the Outliner, Properties, Undo History and the demo editors.
 * Until Workspaces arrive (milestone 4), `?layout=shapes` picks the Shapes layout instead of the Data one.
 */
import { createLayout, isError, setEditorState, splitArea, switchEditor, type Layout } from '@chimerikal/layout-core';
import { mountShell } from '@chimerikal/shell';
import { demoDocumentKinds, demoEditors, sampleScene } from '@chimerikal/demo-editors';
import { propertiesEditor } from '@chimerikal/properties';
import { undoHistoryEditor } from '@chimerikal/undo-history';
import { folderKind, outlinerEditor } from '@chimerikal/outliner';
import { dataKind, dataVisualizer } from '@chimerikal/data-visualizer';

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
  editors: [dataVisualizer, outlinerEditor, propertiesEditor, undoHistoryEditor, ...demoEditors],
  documentKinds: [dataKind, folderKind, ...demoDocumentKinds],
  documents: [{ id: 'scene', kind: 'scene', name: 'Scene', data: sampleScene() }],
  layout: (LAYOUTS[which] ?? LAYOUTS.data!)(),
  title: 'Chimerikal',
});

// For poking at the shell from the dev tools console.
(window as unknown as { shell: typeof shell }).shell = shell;
