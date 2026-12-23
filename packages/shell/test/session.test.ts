import { describe, expect, it } from 'vitest';
import { createLayout, splitArea, switchEditor, type Layout } from '@chimerikal/layout-core';
import type { SavedProject } from '../src/project';
import { editorTypes, readDefaults, readSession, readWorkspaceFile, renameEditors, uniqueName, workspaceFile } from '../src/session';

const two = (): Layout => {
  const l = splitArea(createLayout({ type: 'outliner', state: { folder: 'f1' } }), 'a1', 'vertical', 0.5);
  if (!('areas' in l)) throw l;
  return l;
};

describe('session file', () => {
  const good = () => ({
    version: 1,
    workspaces: [
      { id: 'ws1', name: 'Data', layout: two() },
      { id: 'ws2', name: 'Shapes', layout: createLayout({ type: 'shapes' }) },
    ],
    windows: [{ main: true, workspace: 'ws2', statusBar: false }, { main: false, parent: 0, layout: createLayout({ type: 'text' }), bounds: { x: 10, y: 20, w: 600, h: 400 } }],
    documents: [{ id: 'doc1', kind: 'scene', name: 'Scene', data: { shapes: [] }, selection: { items: ['a'], active: 'a' } }],
    activeDocument: 'doc1',
    editorPlugins: { shapes: { id: 'demo.editors', name: 'Demo Editors' } },
  });

  it('reads back what was saved', () => {
    const s = readSession(JSON.parse(JSON.stringify(good())))!;
    expect(s.workspaces.map(w => w.name)).toEqual(['Data', 'Shapes']);
    expect(s.workspaces[0]!.layout.areas.a1!.editor.state).toEqual({ folder: 'f1' });
    expect(s.windows).toEqual([
      { main: true, workspace: 'ws2', statusBar: false },
      { main: false, parent: 0, layout: expect.any(Object), bounds: { x: 10, y: 20, w: 600, h: 400 } },
    ]);
    expect(s.documents[0]).toEqual({ id: 'doc1', kind: 'scene', name: 'Scene', data: { shapes: [] }, selection: { items: ['a'], active: 'a' } });
    expect(s.activeDocument).toBe('doc1');
    expect(s.editorPlugins.shapes?.name).toBe('Demo Editors');
  });

  it('drops a Workspace whose Layout is broken, and says so', () => {
    const raw = good();
    (raw.workspaces[0]!.layout as any).areas.a1.v1 = 'nowhere';
    const problems: string[] = [];
    const s = readSession(raw, problems)!;
    expect(s.workspaces.map(w => w.name)).toEqual(['Shapes']);
    expect(problems[0]).toMatch(/“Data” could not be restored/);
  });

  it('keeps everything the Project needs to go on, and nothing that is not it', () => {
    // Every field, so that a new one cannot be left out on the way.
    const doc: Required<SavedProject['docs'][string]> = { path: 'a.py', unsaved: true, to: 'b.py', dir: 'art', from: 'f0', fromDir: 'old', seen: ['h1', 'h2'], view: ['h3'], look: { path: 'c.obj', stamp: '3:9' } };
    const project: Required<SavedProject> = { folder: 'f1', recent: ['f1', 'f2'], docs: { doc1: doc }, changes: [{ op: 'make', path: 'new' }], removed: ['c.py'] };
    expect(readSession(JSON.parse(JSON.stringify({ ...good(), project })))!.project).toEqual(project);
    const bad = { docs: { doc1: { path: 1, seen: 'x', view: [1, 'h'], look: { path: 'c.obj' } } } };
    expect(readSession({ ...good(), project: bad })!.project).toEqual({ docs: { doc1: { view: ['h'] } } });
  });

  it('keeps an Editor type no Plugin has, with its state', () => {
    const raw = good();
    raw.workspaces[1]!.layout = createLayout({ type: 'gone-editor', state: { zoom: 3 } });
    const s = readSession(raw)!;
    expect(s.workspaces[1]!.layout.areas.a1!.editor).toMatchObject({ type: 'gone-editor', state: { zoom: 3 } });
  });

  it('refuses a newer file, nonsense, or a file with no usable Workspace', () => {
    const problems: string[] = [];
    expect(readSession({ ...good(), version: 9 }, problems)).toBeUndefined();
    expect(problems[0]).toMatch(/newer version/);
    expect(readSession('nonsense', problems)).toBeUndefined();
    expect(readSession({ version: 1, workspaces: [] })).toBeUndefined();
    expect(readSession(null)).toBeUndefined();
  });

  it('makes names and ids unique, and the first window a main window', () => {
    const s = readSession({ version: 1, workspaces: [{ id: 'x', name: 'A', layout: two() }, { id: 'x', name: 'A', layout: two() }], windows: [{ main: false, layout: two() }], documents: [] })!;
    expect(s.workspaces.map(w => [w.id, w.name])).toEqual([['x', 'A'], ['ws2', 'A.001']]);
    expect(s.windows[0]).toEqual({ main: true });
    expect(s.windows[1]?.main).toBe(false);
  });

  it('reads Default workspaces', () => {
    expect(readDefaults({ version: 1, workspaces: good().workspaces })?.map(w => w.name)).toEqual(['Data', 'Shapes']);
    expect(readDefaults(undefined)).toBeUndefined();
  });
});

describe('workspace files', () => {
  it('round-trips', () => {
    const r = readWorkspaceFile(JSON.stringify(workspaceFile({ name: 'Mine', layout: two() })));
    expect(typeof r === 'object' && r.name).toBe('Mine');
  });
  it('says why a file cannot be used', () => {
    expect(readWorkspaceFile('{')).toMatch(/not a JSON file/);
    expect(readWorkspaceFile('{"a":1}')).toMatch(/not a Workspace file/);
    expect(readWorkspaceFile(JSON.stringify({ ...workspaceFile({ name: 'x', layout: two() }), version: 7 }))).toMatch(/newer version/);
  });
});

describe('names and types', () => {
  it('names copies as Blender does', () => {
    expect(uniqueName('Data', ['Shapes'])).toBe('Data');
    expect(uniqueName('Data', ['Data'])).toBe('Data.001');
    expect(uniqueName('Data.001', ['Data', 'Data.001'])).toBe('Data.002');
  });
  it('opens what was saved with an old Editor type in the one that took its place', () => {
    const old = switchEditor(createLayout({ type: 'text', state: { doc: 'd1' } }), 'a1', 'shapes') as Layout;
    const was = new Map([['text', 'flow']]);
    const s = renameEditors({ version: 1, workspaces: [{ id: 'w', name: 'W', layout: old }], windows: [{ main: false, layout: createLayout({ type: 'text', state: { doc: 'd2' } }) }], documents: [{ kind: 'text' }] }, was);
    expect(s.workspaces[0]!.layout.areas.a1!.editorHistory).toEqual({ flow: { doc: 'd1' } });
    expect(s.windows[0]!.layout.areas.a1!.editor).toMatchObject({ type: 'flow', state: { doc: 'd2' } });
    expect(s.documents).toEqual([{ kind: 'text' }]);
    // Where both were used in an Area, the one that is still there keeps its state.
    const both = switchEditor(old, 'a1', 'flow') as Layout;
    expect(renameEditors(both, was).areas.a1!.editorHistory).not.toHaveProperty('flow');
    expect(renameEditors(undefined, was)).toBeUndefined();
  });
  it('lists every Editor type a Layout uses', () => {
    expect(editorTypes(two()).sort()).toEqual(['outliner']);
  });
});
