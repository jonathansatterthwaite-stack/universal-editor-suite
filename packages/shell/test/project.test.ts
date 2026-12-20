import { describe, expect, it } from 'vitest';
import { CommandRegistry, DataStore, UndoStack, type KindInfo } from '@chimerikal/core';
import type { FilesService, FolderEntry } from '@chimerikal/plugin-api';
import { createProject, docFileText, fileNameFor, kindOfFile, planSave, readDocFile, safeFileName, type SaveItem } from '../src/project';

describe('file names', () => {
  it('makes names every file system accepts', () => {
    expect(safeFileName('a/b:c*?')).toBe('a_b_c__');
    expect(safeFileName('Notes. ')).toBe('Notes');
    expect(safeFileName('CON')).toBe('CON_');
    expect(safeFileName('  ')).toBe('Untitled');
  });
  it('numbers a name that is taken, ignoring case', () => {
    expect(fileNameFor('Scene', '.scene.json', [])).toBe('Scene.scene.json');
    expect(fileNameFor('Scene', '.scene.json', ['scene.SCENE.json'])).toBe('Scene.001.scene.json');
    expect(fileNameFor('Scene.001', '.scene.json', ['Scene.001.scene.json', 'Scene.002.scene.json'])).toBe('Scene.003.scene.json');
  });
  it('knows a kind by its longest extension', () => {
    const kinds = [{ id: 'json', extension: '.json' }, { id: 'scene', extension: '.scene.json' }];
    expect(kindOfFile('Hall.scene.json', kinds)).toEqual({ kind: 'scene', docName: 'Hall' });
    expect(kindOfFile('data.JSON', kinds)).toEqual({ kind: 'json', docName: 'data' });
    expect(kindOfFile('.scene.json', kinds)).toEqual({ kind: 'json', docName: '.scene' });
    expect(kindOfFile('notes.txt', kinds)).toBeUndefined();
  });
});

describe('Document files', () => {
  it('round-trips, and says why a file cannot be read', () => {
    expect(readDocFile(docFileText('scene', { shapes: [1] }), 'scene')).toEqual({ data: { shapes: [1] } });
    expect(readDocFile('{', 'scene')).toEqual({ error: 'it is not a JSON file' });
    expect(readDocFile('{"a":1}', 'scene')).toEqual({ error: 'it is not a Document file' });
    expect(readDocFile(docFileText('other', 1), 'scene')).toEqual({ error: 'its name says it is a scene, but it holds a other' });
    expect(readDocFile(docFileText('scene', 1).replace('"version": 1', '"version": 9'), 'scene')).toEqual({ error: 'it is from a newer version of the app' });
  });
});

describe('planning a save', () => {
  const item = (over: Partial<SaveItem>): SaveItem => ({ id: 'd', name: 'Scene', ext: '.scene.json', text: 'A', ...over });
  it('writes only what changed, where it already is', () => {
    const plan = planSave(
      [item({ id: 'a', path: 'art/Scene.scene.json', saved: { path: 'art/Scene.scene.json', text: 'A' } }), item({ id: 'b', name: 'Two', text: 'B', path: 'Two.scene.json', saved: { path: 'Two.scene.json', text: 'old' } })],
      () => new Set(),
    );
    expect(plan).toEqual([{ id: 'b', path: 'Two.scene.json' }]);
  });
  it('puts a new Document in the top folder, never over a file it did not open', () => {
    const plan = planSave([item({ id: 'n' })], dir => new Set(dir === '' ? ['Scene.scene.json'] : []));
    expect(plan).toEqual([{ id: 'n', path: 'Scene.001.scene.json' }]);
  });
  it('moves a renamed Document to its new name in the same folder', () => {
    const plan = planSave([item({ id: 'a', name: 'Hall', path: 'art/Scene.scene.json', saved: { path: 'art/Scene.scene.json', text: 'A' } })], dir => new Set(dir === 'art' ? ['Scene.scene.json'] : []));
    expect(plan).toEqual([{ id: 'a', path: 'art/Hall.scene.json' }]);
  });
  it('lets two new Documents with one name both be saved', () => {
    const plan = planSave([item({ id: 'a' }), item({ id: 'b' })], () => new Set());
    expect(plan.map(w => w.path)).toEqual(['Scene.scene.json', 'Scene.001.scene.json']);
  });
  it('gives a saved Document its own name before a new one takes it', () => {
    const plan = planSave([item({ id: 'new' }), item({ id: 'old', path: 'Scene.scene.json', saved: { path: 'Scene.scene.json', text: 'A' } })], () => new Set(['Scene.scene.json']));
    expect(plan).toEqual([{ id: 'new', path: 'Scene.001.scene.json' }]);
  });
});

/** A folder in memory, as the files service sees one. */
function memoryFiles(start: Record<string, string>) {
  const disk = new Map(Object.entries(start));
  let canWrite = true;
  const files: FilesService = {
    available: true,
    pick: async () => ({ id: 'f1', name: 'Proj', ready: true }),
    allowWrite: async () => canWrite,
    folders: () => [{ id: 'f1', name: 'Proj', ready: true }],
    reopen: async () => true,
    forget() {},
    async list(_f, path) {
      const out = new Map<string, FolderEntry>();
      for (const p of disk.keys()) {
        if (path && !p.startsWith(path + '/')) continue;
        const rest = path ? p.slice(path.length + 1) : p;
        const [head, ...more] = rest.split('/');
        out.set(head!, { name: head!, kind: more.length ? 'folder' : 'file' });
      }
      return [...out.values()];
    },
    stat: async () => ({ size: 0, modified: 0 }),
    read: async (_f, p) => {
      const t = disk.get(p);
      if (t === undefined) throw new Error('missing');
      return t;
    },
    readBlob: async () => { throw new Error('missing'); },
    write: async (_f, p, t) => void disk.set(p, t as string),
    remove: async (_f, p) => void disk.delete(p),
    onChange: () => () => {},
  };
  return { files, disk, deny: () => (canWrite = false) };
}

function setup(start: Record<string, string>, confirm = true) {
  const undo = new UndoStack();
  const store = new DataStore(undo);
  const fs = memoryFiles(start);
  const notes: string[] = [];
  let replaced = 0;
  const kinds = new Map<string, KindInfo>([
    ['scene', { id: 'scene', title: 'Scene', plugin: 'p', extension: '.scene.json' }],
    ['files.folder', { id: 'files.folder', title: 'Folder', plugin: 'o', transient: true }],
    ['plain', { id: 'plain', title: 'Plain', plugin: 'p' }],
  ]);
  const project = createProject({ files: fs.files, store, undo, kinds: () => kinds, notify: m => notes.push(m), confirm: async () => confirm, replaced: () => replaced++ });
  void new CommandRegistry();
  return { undo, store, fs, kinds, notes, project, replaced: () => replaced };
}

describe('the Project', () => {
  it('opens every Document file in the folder, and nothing else', async () => {
    const t = setup({ 'Hall.scene.json': docFileText('scene', { n: 1 }), 'art/Yard.scene.json': docFileText('scene', { n: 2 }), 'notes.txt': 'hi', '.git/x.scene.json': docFileText('scene', 0), 'bad.scene.json': '{' });
    t.store.add({ kind: 'scene', name: 'Old' }, {});
    t.store.change(t.store.documents()[0]!.id, 'Edit', () => ({ a: 1 }));
    expect(await t.project.open()).toBe(true);
    expect(t.store.documents().map(d => [d.name, t.project.pathOf(d.id)])).toEqual([
      ['Yard', 'art/Yard.scene.json'],
      ['Hall', 'Hall.scene.json'],
    ]);
    expect(t.undo.position).toBe(0);
    expect(t.replaced()).toBe(1);
    expect(t.notes.some(n => n.includes('bad.scene.json was not opened: it is not a JSON file'))).toBe(true);
    expect(t.project.docAt('art/Yard.scene.json')).toBe(t.store.documents()[0]!.id);
  });

  it('opens files from before their kind was renamed, and gives them its new extension at the next save', async () => {
    const t = setup({ 'Guide.sketch.json': docFileText('sketch', { n: 1 }), 'Hall.scene.json': docFileText('scene', { n: 2 }), 'No.sketch.json': docFileText('other', 3) });
    t.kinds.set('scene', { ...t.kinds.get('scene')!, was: [{ id: 'sketch', extension: '.sketch.json' }] });
    expect(await t.project.open()).toBe(true);
    expect(t.store.documents().map(d => [d.name, d.kind])).toEqual([['Guide', 'scene'], ['Hall', 'scene']]);
    expect(await t.project.save()).toBe(true);
    expect([...t.fs.disk.keys()].sort()).toEqual(['Guide.scene.json', 'Hall.scene.json', 'No.sketch.json']);
    expect(readDocFile(t.fs.disk.get('Guide.scene.json')!, 'scene')).toEqual({ data: { n: 1 } });
  });

  it('asks before throwing away unsaved changes', async () => {
    const t = setup({}, false);
    t.store.add({ kind: 'scene', name: 'Mine' }, {});
    expect(await t.project.open()).toBe(false);
    expect(t.store.documents().map(d => d.name)).toEqual(['Mine']);
  });

  it('saves only changed Documents, moves renamed ones, and keeps folders', async () => {
    const t = setup({ 'art/Hall.scene.json': docFileText('scene', { n: 1 }), 'Yard.scene.json': docFileText('scene', { n: 2 }) });
    await t.project.open();
    const [hall, yard] = ['art/Hall.scene.json', 'Yard.scene.json'].map(p => t.project.docAt(p)!);
    expect(t.project.unsaved(hall!)).toBe(false);
    t.store.change(hall!, 'Edit', () => ({ n: 10 }));
    t.store.rename(yard!, 'Garden');
    const added = t.store.add({ kind: 'scene', name: 'New' }, { n: 3 });
    t.store.add({ kind: 'files.folder', name: 'listing' }, {});
    expect([hall, yard, added].map(d => t.project.unsaved(d!))).toEqual([true, true, true]);
    t.fs.disk.set('Yard.scene.json.bak', 'keep');
    expect(await t.project.save()).toBe(true);
    expect([...t.fs.disk.keys()].sort()).toEqual(['Garden.scene.json', 'New.scene.json', 'Yard.scene.json.bak', 'art/Hall.scene.json']);
    expect(readDocFile(t.fs.disk.get('art/Hall.scene.json')!, 'scene')).toEqual({ data: { n: 10 } });
    expect([hall, yard, added].map(d => t.project.unsaved(d!))).toEqual([false, false, false]);
    await t.project.save();
    expect(t.notes.at(-1)).toMatch(/Nothing has changed/);
    // Undo back to what was saved counts as saved.
    t.store.change(hall!, 'Edit', () => ({ n: 11 }));
    expect(t.project.unsaved(hall!)).toBe(true);
    t.undo.undo();
    expect(t.project.unsaved(hall!)).toBe(false);
  });

  it('removes the file of a deleted Document at the next Save, unless Undo brought it back', async () => {
    const t = setup({ 'Hall.scene.json': docFileText('scene', { n: 1 }), 'Yard.scene.json': docFileText('scene', { n: 2 }) });
    await t.project.open();
    const [hall, yard] = ['Hall.scene.json', 'Yard.scene.json'].map(p => t.project.docAt(p)!);
    t.store.delete(hall!);
    t.store.delete(yard!);
    expect(t.project.removed().sort()).toEqual(['Hall.scene.json', 'Yard.scene.json']);
    t.undo.undo(); // Yard is back, with its file
    expect(t.project.removed()).toEqual(['Hall.scene.json']);
    expect(t.project.snapshot().removed).toEqual(['Hall.scene.json']);
    expect(await t.project.save()).toBe(true);
    expect([...t.fs.disk.keys()]).toEqual(['Yard.scene.json']);
    expect(t.notes.at(-1)).toMatch(/Removed the file of 1 deleted Document/);
    expect(t.project.removed()).toEqual([]);
  });

  it('saves nothing without permission, and says which Documents have no file type', async () => {
    const t = setup({});
    await t.project.open();
    t.store.add({ kind: 'plain', name: 'Loose' }, {});
    t.store.add({ kind: 'scene', name: 'S' }, {});
    t.fs.deny();
    expect(await t.project.save()).toBe(false);
    expect(t.fs.disk.size).toBe(0);
    expect(t.notes.at(-1)).toMatch(/not allowed/);
  });

  it('remembers where Documents are across a restart', async () => {
    const t = setup({ 'Hall.scene.json': docFileText('scene', { n: 1 }) });
    await t.project.open();
    const hall = t.project.docAt('Hall.scene.json')!;
    t.store.change(hall, 'Edit', () => ({ n: 2 }));
    const snap = t.project.snapshot();
    expect(snap).toEqual({ folder: 'f1', docs: { [hall]: { path: 'Hall.scene.json', unsaved: true } } });
    // A new app with the same Documents.
    const u = setup({ 'Hall.scene.json': docFileText('scene', { n: 1 }) });
    u.store.add({ id: hall, kind: 'scene', name: 'Hall' }, { n: 2 });
    u.project.restore(snap);
    expect(u.project.unsaved(hall)).toBe(true);
    await u.project.save();
    expect([...u.fs.disk.keys()]).toEqual(['Hall.scene.json']);
    expect(readDocFile(u.fs.disk.get('Hall.scene.json')!, 'scene')).toEqual({ data: { n: 2 } });
  });
});
