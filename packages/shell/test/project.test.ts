import { describe, expect, it } from 'vitest';
import { CommandRegistry, DataStore, UndoStack, type KindInfo } from '@chimerikal/core';
import type { FilesService, FolderEntry } from '@chimerikal/plugin-api';
import { createProject, docFileText, endingOf, fileNameFor, hashOf, kindOfFile, planSave, readDocFile, safeFileName, viewText, type SaveItem } from '../src/project';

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
  it('knows what is an ending', () => {
    for (const [name, ending] of [['a.md', '.md'], ['a.b.csv', '.csv'], ['MAIN.R', '.R'], ['x.TXT', '.TXT'], ['README', ''], ['.gitignore', ''], ['v1.2', ''], ['J.Smith', ''], ['and so on. yes', ''], ['a.', '']])
      expect(endingOf(name!), name).toBe(ending);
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
  /** For files that are no text. */
  const bytes = new Map<string, Uint8Array<ArrayBuffer>>();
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
    stat: async (_f, p) => {
      const text = disk.get(p);
      if (text === undefined) throw new Error('not there');
      return { size: text.length, modified: [...text].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 1e9, 0) };
    },
    read: async (_f, p) => {
      const t = disk.get(p);
      if (t === undefined) throw new Error('missing');
      return t;
    },
    async readBlob(_f, p) {
      const t = disk.get(p);
      if (t === undefined) throw new Error('missing');
      return new Blob([bytes.get(p) ?? t]);
    },
    async write(_f, p, t) {
      if (typeof t !== 'string') bytes.set(p, new Uint8Array(await t.arrayBuffer())), (t = await t.text());
      disk.set(p, t);
    },
    async remove(_f, p) {
      for (const k of [...disk.keys()]) if (k === p || k.startsWith(`${p}/`)) disk.delete(k);
    },
    // An empty folder is kept as a file with a name nobody uses.
    makeFolder: async (_f, p) => void disk.set(`${p}/.keep`, ''),
    async move(_f, from, to) {
      for (const [k, v] of [...disk]) {
        if (k !== from && !k.startsWith(`${from}/`)) continue;
        disk.delete(k);
        disk.set(to + k.slice(from.length), v);
      }
    },
    onChange: () => () => {},
  };
  return { files, disk, bytes, deny: () => (canWrite = false) };
}

function setup(start: Record<string, string>, confirm: boolean | ((m: string) => boolean) = true) {
  const undo = new UndoStack();
  const store = new DataStore(undo, (kind, data, o) => (ready.has(kind) ? kinds.get(kind)?.settle?.(data, o) ?? data : data));
  /** Kinds whose code is loaded. */
  const ready = new Set<string>();
  const fs = memoryFiles(start);
  const notes: string[] = [];
  let replaced = 0;
  const kinds = new Map<string, KindInfo>([
    ['scene', { id: 'scene', title: 'Scene', plugin: 'p', extension: '.scene.json' }],
    ['text', { id: 'text', title: 'Text', plugin: 'p', extension: '.txt', plain: true, opens: ['*'], was: [{ id: 'text', extension: '.text.json' }] }],
    ['data', { id: 'data', title: 'Data', plugin: 'p', extension: '.py', plain: true, opens: ['.js'], was: [{ id: 'data', extension: '.data.json' }], settle: d => (d && typeof d === 'object' && !Array.isArray(d) && typeof d.text !== 'string' ? { text: `x = ${String(d.x)}\n`, beside: { was: 'old' } } : d) }],
    // Its files hold every letter as a number one higher, after a byte that no text has.
    ['pic', { id: 'pic', title: 'Picture', plugin: 'p', extension: '.pic', plain: true, binary: true }],
    ['files.folder', { id: 'files.folder', title: 'Folder', plugin: 'o', transient: true }],
    ['plain', { id: 'plain', title: 'Plain', plugin: 'p' }],
    ['full', { id: 'full', title: 'Full', plugin: 'p', extension: '.full.json', settle: d => ({ size: 1, ...(d as object) }) }],
  ]);
  const project = createProject({ files: fs.files, store, undo, kinds: () => kinds, notify: m => notes.push(m), confirm: async m => (typeof confirm === 'function' ? confirm(m) : confirm), replaced: () => replaced++, prepare: async k => {
      ready.add(k);
      if (k === 'pic')
        kinds.get(k)!.file = {
          async read(b) {
            if (b[0] !== 0) throw new Error('it is not a picture');
            return String.fromCharCode(...b.subarray(1).map(x => x - 1));
          },
          write: async t => Uint8Array.from([0, ...[...t].map(c => c.charCodeAt(0) + 1)]),
        };
    },
    // A model is a scene to look at.
    look: n => (n.endsWith('.obj') ? {
      kind: 'scene',
      async read(f, p) {
        const text = await fs.files.read(f, p);
        if (text === 'bad') throw new Error('it is damaged');
        return { name: n.slice(0, -4), data: { model: text } };
      },
    } : undefined),
  });
  void new CommandRegistry();
  return { undo, store, fs, kinds, ready, notes, project, replaced: () => replaced };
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

  it('a file whose kind fills in what it left out is as saved as before', async () => {
    const t = setup({ 'a.full.json': docFileText('full', { n: 1 }), 'b.full.json': docFileText('full', { n: 2 }) });
    await t.project.open();
    const [a, b] = t.store.documents().map(x => x.id) as [string, string];
    t.store.change(b, 'Edit', () => ({ n: 3 }));
    // Its code arrives later.
    t.ready.add('full');
    t.project.settling(() => t.store.kindsChanged());
    expect([t.store.get(a), t.store.get(b)]).toEqual([{ size: 1, n: 1 }, { size: 1, n: 3 }]);
    expect([t.project.unsaved(a), t.project.unsaved(b)]).toEqual([false, true]);
    await t.project.save();
    expect([t.fs.disk.get('a.full.json'), t.fs.disk.get('b.full.json')]).toEqual([docFileText('full', { n: 1 }), docFileText('full', { size: 1, n: 3 })]);
    // And with the code there from the start.
    await t.project.open();
    expect(t.project.pending()).toBe(false);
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

  it('starts an empty Project, and asks first if something would be lost', async () => {
    let yes = false, asked: string[] = [];
    const t = setup({ 'Hall.scene.json': docFileText('scene', 1) }, m => (asked.push(m), yes));
    await t.project.open();
    t.store.change(t.store.documents()[0]!.id, 'Edit', () => 2);
    expect(await t.project.start()).toBe(false);
    expect([asked, t.store.documents().length]).toEqual([['Start a new Project and lose the unsaved changes to “Hall”?'], 1]);
    yes = true;
    expect(await t.project.start()).toBe(true);
    expect([t.project.folder(), t.store.documents(), t.undo.position, t.project.pending(), t.replaced()]).toEqual([undefined, [], 0, false, 2]);
    // The folder is as it was, and nothing of the new Project goes there.
    expect(t.fs.disk.get('Hall.scene.json')).toBe(docFileText('scene', 1));
    asked = [];
    expect([await t.project.start(), asked]).toEqual([true, []]);
  });

  it('knows the folders that were open before, the last one first', async () => {
    const t = setup({});
    const all = [{ id: 'f1', name: 'Proj', ready: true }, { id: 'f2', name: 'Other', ready: false }, { id: 'p', name: 'Plugin', ready: true }];
    t.fs.files.folders = () => all;
    // From before there was a list: all there are.
    const ids = () => t.project.recent().map(f => f.id);
    expect(ids()).toEqual(['f1', 'f2', 'p']);
    t.project.restore({ docs: {}, recent: ['f2', 'gone', 'f1'] });
    expect(ids()).toEqual(['f2', 'f1']);
    await t.project.open('f1');
    expect([ids(), t.project.snapshot().recent]).toEqual([['f2'], ['f1', 'f2', 'gone']]);
    await t.project.start();
    expect(ids()).toEqual(['f1', 'f2']);
    await t.project.open('f2');
    t.project.forgetRecent();
    expect(ids()).toEqual([]);
    await t.project.start();
    expect(ids()).toEqual(['f2']);
    // One that is not there any more.
    t.fs.files.reopen = async () => false;
    expect(await t.project.open('f1')).toBe(false);
    expect(t.notes.at(-1)).toContain('“Proj” was not opened');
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
    expect(snap).toEqual({ folder: 'f1', recent: ['f1'], docs: { [hall]: { seen: [hashOf(docFileText('scene', { n: 1 }))], path: 'Hall.scene.json', unsaved: true } } });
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

describe('changing the folder', () => {
  const scene = (n: number) => docFileText('scene', { n });
  async function opened(start: Record<string, string>, confirm = true) {
    const t = setup(start, confirm);
    await t.project.open();
    for (const dir of ['', ...new Set(Object.keys(start).flatMap(p => (p.includes('/') ? [p.slice(0, p.lastIndexOf('/'))] : [])))]) await t.project.list(dir);
    const tree = async (dir = ''): Promise<string[]> => {
      const out: string[] = [];
      for (const e of (await t.project.list(dir)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const p = dir ? `${dir}/${e.name}` : e.name;
        if (e.name === '.keep') continue;
        out.push(p + (e.change ? ` (${e.change}${e.was ? ` from ${e.was}` : ''})` : ''));
        if (e.kind === 'folder' && e.change !== 'deleted') out.push(...(await tree(p)));
      }
      return out;
    };
    const disk = () => [...t.fs.disk.keys()].filter(k => !k.endsWith('.keep')).sort();
    return { ...t, tree, disk, doc: (p: string) => t.project.docAt(p)! };
  }

  it('waits for Save, and Undo takes each change back', async () => {
    const t = await opened({ 'art/Hall.scene.json': scene(1), 'art/ref.png': 'png', 'notes.txt': 'hi' });
    const before = t.disk();
    expect(t.project.newFolder('old')).toBe('old');
    expect(t.project.moveEntries({ paths: ['art'], to: 'old' })).toBe(true);
    expect(t.project.renameEntry('notes.txt', 'read me.txt')).toBe(true);
    expect(t.project.deleteEntries({ paths: ['old/art/ref.png'] })).toBe(true);
    expect(t.disk()).toEqual(before);
    expect(t.project.pending()).toBe(true);
    expect(await t.tree()).toEqual(['old (new)', 'old/art (moved from art)', 'old/art/Hall.scene.json', 'old/art/ref.png (deleted)', 'read me.txt (moved from notes.txt)']);
    const hall = t.doc('old/art/Hall.scene.json');
    expect([t.project.dirOf(hall), t.project.unsaved(hall)]).toEqual(['old/art', false]);
    expect(t.undo.labels.done).toEqual(['New folder “old”', 'Move “art” to “old”', 'Rename “notes.txt” to “read me.txt”', 'Delete “ref.png”']);
    while (t.undo.canUndo) t.undo.undo();
    expect(await t.tree()).toEqual(['art', 'art/Hall.scene.json', 'art/ref.png', 'notes.txt']);
    expect(t.project.pending()).toBe(false);
    while (t.undo.canRedo) t.undo.redo();
    expect(await t.project.save()).toBe(true);
    expect(t.disk()).toEqual(['old/art/Hall.scene.json', 'read me.txt']);
    expect(t.project.pending()).toBe(false);
    expect(t.project.pathOf(hall)).toBe('old/art/Hall.scene.json');
  });

  it('gives way when Undo after a save finds the old name taken', async () => {
    const t = await opened({ 'Hall.scene.json': scene(1), 'a.b.txt': 'a' });
    t.project.newFolder('art');
    t.project.moveEntries({ paths: ['a.b.txt', 'Hall.scene.json'], to: 'art' });
    await t.project.save();
    const hall = t.doc('art/Hall.scene.json');
    t.store.add({ kind: 'scene', name: 'Hall' }, { n: 2 });
    t.fs.disk.set('a.b.txt', 'another');
    await t.project.list('');
    await t.project.save();
    expect(t.disk()).toEqual(['Hall.scene.json', 'a.b.txt', 'art/Hall.scene.json', 'art/a.b.txt']);
    t.undo.goTo(1);
    expect(await t.project.save()).toBe(true);
    expect(t.disk()).toEqual(['Hall.001.scene.json', 'Hall.scene.json', 'a.b.001.txt', 'a.b.txt']);
    expect(t.project.pathOf(hall)).toBe('Hall.001.scene.json');
  });

  it('undoes after a save by doing the opposite, and says what is gone for good', async () => {
    const t = await opened({ 'art/Hall.scene.json': scene(1), 'a.txt': 'a', 'b.txt': 'b' });
    t.project.moveEntries({ paths: ['a.txt', 'art/Hall.scene.json'], to: 'art' });
    t.project.renameEntry('art', 'pictures');
    t.project.deleteEntries({ paths: ['b.txt'] });
    await t.project.save();
    expect(t.disk()).toEqual(['pictures/Hall.scene.json', 'pictures/a.txt']);
    t.undo.undo();
    expect(t.notes.at(-1)).toMatch(/“b.txt” was deleted from the disk when you saved, so it cannot come back/);
    t.undo.undo();
    t.undo.undo();
    expect(await t.tree()).toEqual(['a.txt (moved from pictures/a.txt)', 'art (moved from pictures)', 'art/Hall.scene.json']);
    t.undo.redo();
    t.undo.redo();
    expect(await t.tree()).toEqual(['pictures', 'pictures/Hall.scene.json', 'pictures/a.txt']);
    t.undo.undo();
    t.undo.undo();
    await t.project.save();
    expect(t.disk()).toEqual(['a.txt', 'art/Hall.scene.json']);
  });

  it('deletes a folder with its Documents, and brings both back', async () => {
    const t = await opened({ 'art/Hall.scene.json': scene(1), 'art/x.txt': 'x', 'Yard.scene.json': scene(2) });
    const fresh = t.store.create({ kind: 'scene', name: 'Fresh' }, { n: 3 });
    t.project.place(fresh, 'art');
    expect(t.project.deleteEntries({ paths: ['art', 'art/x.txt'], docs: [t.doc('Yard.scene.json')] })).toBe(true);
    expect(t.store.documents()).toEqual([]);
    expect(await t.tree()).toEqual(['Yard.scene.json (deleted)', 'art (deleted)']);
    expect(t.notes.at(-1)).toBe('Deleted 2 things and the 2 Documents in them. Save removes them from the Project; Undo brings them back.');
    t.undo.undo();
    expect(t.store.documents().map(d => [d.name, t.project.dirOf(d.id)]).sort()).toEqual([['Fresh', 'art'], ['Hall', 'art'], ['Yard', '']]);
    t.undo.redo();
    expect(await t.project.save()).toBe(true);
    expect(t.disk()).toEqual([]);
    // The folder was removed from the disk: the Documents still come back, where they were.
    t.undo.undo();
    expect(t.notes.at(-1)).toMatch(/only the Documents in it come back/);
    await t.project.save();
    expect(t.disk()).toEqual(['Yard.scene.json', 'art/Fresh.scene.json', 'art/Hall.scene.json']);
  });

  it('asks before it deletes what the app cannot bring back', async () => {
    const t = await opened({ 'a.txt': 'a', 'Hall.scene.json': scene(1) }, false);
    t.project.deleteEntries({ paths: ['Hall.scene.json'] });
    expect(await t.project.save()).toBe(true);
    t.project.deleteEntries({ paths: ['a.txt'] });
    expect(await t.project.save()).toBe(false);
    expect(t.disk()).toEqual(['a.txt']);
    expect(t.notes.at(-1)).toMatch(/Nothing was saved/);
  });

  it('refuses what cannot be, and numbers only Documents', async () => {
    const t = await opened({ 'art/in/z.txt': 'z', 'art/a.txt': '1', 'a.txt': '2', 'art/Hall.scene.json': scene(1), 'Hall.scene.json': scene(2), 'Über.txt': 'u' });
    expect(t.project.moveEntries({ paths: ['art'], to: 'art/in' })).toBe(false);
    expect(t.project.moveEntries({ paths: ['a.txt'], to: 'art' })).toBe(false);
    expect(t.notes.at(-1)).toBe('There is already a “a.txt” in “art”.');
    expect(t.project.renameEntry('a.txt', 'über.TXT')).toBe(false);
    for (const bad of ['a/b', 'con', 'x.', '..']) expect(t.project.renameEntry('a.txt', bad), bad).toBe(false);
    expect(t.project.renameEntry('no.txt', 'x')).toBe(false);
    expect(t.project.pending()).toBe(false);
    const hall = t.doc('Hall.scene.json');
    expect(t.project.moveEntries({ paths: ['Hall.scene.json'], to: 'art' })).toBe(true);
    expect(t.project.pathOf(hall)).toBe('art/Hall.001.scene.json');
    expect(t.project.newFolder('art')).toBe('art.001');
    await t.project.save();
    expect(t.store.info(hall)!.name).toBe('Hall');
    expect(t.disk()).toEqual(['a.txt', 'art/Hall.001.scene.json', 'art/Hall.scene.json', 'art/a.txt', 'art/in/z.txt', 'Über.txt'].sort());
  });

  it('puts new Documents in their folder, wherever that goes', async () => {
    const t = await opened({ 'art/x.txt': 'x' });
    const a = t.store.create({ kind: 'scene', name: 'A' }, { n: 1 });
    t.project.newFolder('new');
    t.project.moveEntries({ docs: [a], to: 'new' });
    t.project.renameEntry('new', 'drawings');
    t.project.moveEntries({ paths: ['drawings'], to: 'art' });
    expect(t.project.dirOf(a)).toBe('art/drawings');
    expect(await t.tree()).toEqual(['art', 'art/drawings (new)', 'art/x.txt']);
    t.undo.undo();
    t.undo.undo();
    expect(t.project.dirOf(a)).toBe('new');
    t.undo.undo();
    expect(t.project.dirOf(a)).toBe('');
    for (let i = 0; i < 3; i++) t.undo.redo();
    await t.project.save();
    expect(t.disk()).toEqual(['art/drawings/A.scene.json', 'art/x.txt']);
    // It was new when it was moved, and has a file now.
    for (let i = 0; i < 3; i++) t.undo.undo();
    expect(t.project.pathOf(a)).toBe('A.scene.json');
  });

  it('leaves the old folder alone when everything is saved in another', async () => {
    const t = await opened({ 'Hall.scene.json': scene(1), 'a.txt': 'a' });
    t.project.newFolder('art');
    t.project.moveEntries({ paths: ['Hall.scene.json', 'a.txt'], to: 'art' });
    const old = new Map(t.fs.disk);
    t.fs.disk.clear();
    t.fs.files.pick = async () => ({ id: 'f2', name: 'Other', ready: true });
    t.fs.files.folders = () => [{ id: 'f2', name: 'Other', ready: true }];
    expect(await t.project.saveAs()).toBe(true);
    expect(t.disk()).toEqual(['art/Hall.scene.json']);
    expect(old.has('a.txt')).toBe(true);
    t.undo.undo();
    expect(t.notes.at(-1)).toMatch(/another folder/);
    expect(t.project.pending()).toBe(false);
  });

  it('keeps what is not saved yet across a restart', async () => {
    const t = await opened({ 'art/Hall.scene.json': scene(1) });
    t.project.renameEntry('art', 'pictures');
    const snap = JSON.parse(JSON.stringify(t.project.snapshot()));
    expect(snap.changes).toEqual([{ op: 'move', from: 'art', to: 'pictures', kind: 'folder' }]);
    const u = setup(Object.fromEntries(t.fs.disk));
    const hall = t.doc('pictures/Hall.scene.json');
    u.store.add({ id: hall, kind: 'scene', name: 'Hall' }, { n: 1 });
    u.project.restore(snap);
    expect(u.project.pathOf(hall)).toBe('pictures/Hall.scene.json');
    await u.project.save();
    expect([...u.fs.disk.keys()]).toEqual(['pictures/Hall.scene.json']);
  });
});

describe('a file to look at', () => {
  const start = { 'art/shed.obj': 'v1', 'bad.obj': 'bad', 'x.scene.json': docFileText('scene', 1) };
  async function opened(files: Record<string, string> = start) {
    const t = setup(files);
    await t.project.open();
    for (const dir of ['', 'art']) await t.project.list(dir);
    return t;
  }
  const edit = (t: ReturnType<typeof setup>, id: string) => t.store.change(id, 'Edit', d => ({ ...(d as object), n: 1 }));

  it('is shown without leaving anything to save, and once however often it is opened', async () => {
    const t = await opened();
    const [a, b] = await Promise.all([t.project.openFile('art/shed.obj'), t.project.openFile('art/shed.obj')]);
    expect([a, await t.project.openFile('art/shed.obj')]).toEqual([b, b]);
    expect([t.store.info(a!), t.store.get(a!)]).toMatchObject([{ kind: 'scene', name: 'shed' }, { model: 'v1' }]);
    expect([t.project.pathOf(a!), t.project.dirOf(a!), t.project.unsaved(a!), t.project.pending(), t.undo.steps().length]).toEqual([undefined, 'art', false, false, 0]);
    await t.project.save();
    expect(Object.fromEntries(t.fs.disk)).toEqual(start);
    // Closing it asks nothing and leaves the file.
    t.store.delete(a!);
    expect([t.project.pending(), t.project.removed()]).toEqual([false, []]);
  });
  it('says why it cannot be opened', async () => {
    const t = await opened();
    expect(await t.project.openFile('bad.obj')).toBeUndefined();
    expect(t.notes.at(-1)).toBe('“bad.obj” cannot be opened: it is damaged.');
  });
  it('becomes a new Document beside the file once it is changed, and the file can be looked at again', async () => {
    const t = await opened();
    const a = (await t.project.openFile('art/shed.obj'))!;
    edit(t, a);
    expect(t.project.unsaved(a)).toBe(true);
    t.undo.undo();
    expect(t.project.unsaved(a)).toBe(false);
    t.undo.redo();
    const b = (await t.project.openFile('art/shed.obj'))!;
    expect(b).not.toBe(a);
    await t.project.save();
    expect([t.project.pathOf(a), t.project.pathOf(b), t.fs.disk.size]).toEqual(['art/shed.scene.json', undefined, 4]);
    expect(t.fs.disk.get('art/shed.obj')).toBe('v1');
    // It has a file now: back at what the model gave, it is a changed Document, not one to look at.
    t.undo.undo();
    expect(t.project.unsaved(a)).toBe(true);
  });
  it('is read again when another program changed it, but not over the user’s changes', async () => {
    const t = await opened();
    const a = (await t.project.openFile('art/shed.obj'))!;
    t.fs.disk.set('art/shed.obj', 'longer');
    await t.project.readAgain();
    expect([t.store.get(a), t.project.unsaved(a), t.notes.at(-1)]).toEqual([{ model: 'longer' }, false, 'Read again, since another program changed it: “shed.obj”.']);
    edit(t, a);
    t.fs.disk.set('art/shed.obj', 'v3');
    await t.project.readAgain();
    expect(t.store.get(a)).toEqual({ model: 'longer', n: 1 });
  });
  it('reads any Document file again, but not over the user’s changes, and not one that is damaged', async () => {
    const t = await opened();
    const x = t.store.documents().find(d => d.kind === 'scene')!.id, own = t.fs.disk.get('x.scene.json')!;
    await t.project.readAgain();
    const reads = t.notes.length;
    t.fs.disk.set('x.scene.json', docFileText('scene', { n: 7 }));
    await t.project.readAgain();
    expect([t.store.get(x), t.project.unsaved(x), t.undo.steps().length, t.notes.length]).toEqual([{ n: 7 }, false, 0, reads + 1]);
    t.fs.disk.set('x.scene.json', own.slice(0, 10));
    await t.project.readAgain();
    expect(t.store.get(x)).toEqual({ n: 7 });
    t.store.change(x, 'Set', d => void (d.n = 8));
    t.fs.disk.set('x.scene.json', docFileText('scene', { n: 9 }));
    await t.project.readAgain();
    expect(t.store.get(x)).toEqual({ n: 8 });
  });
  it('is still only looked at after a restart and a move of the file', async () => {
    const t = await opened();
    const a = (await t.project.openFile('art/shed.obj'))!;
    const s = JSON.parse(JSON.stringify(t.project.snapshot()));
    expect(s.docs[a].look.path).toBe('art/shed.obj');
    t.project.restore(s);
    expect(t.project.pending()).toBe(false);
    expect(t.project.renameEntry('art/shed.obj', 'hut.obj')).toBe(true);
    expect(await t.project.openFile('art/hut.obj')).toBe(a);
    await t.project.save();
    expect(await t.project.openFile('art/hut.obj')).toBe(a);
    expect(t.project.pending()).toBe(false);
    expect([...t.fs.disk.keys()].sort()).toEqual(['art/hut.obj', 'bad.obj', 'x.scene.json']);
  });
});

describe('closing and keeping', () => {
  const start = { 'hall.scene.json': docFileText('scene', { n: 1 }), 'notes.txt': 'hi', 'shed.obj': 'v1', 'art/a.scene.json': docFileText('scene', { n: 2 }), 'art/b.txt': 'b' };
  async function opened(confirm: boolean | ((m: string) => boolean) = true) {
    const t = setup(start, confirm);
    await t.project.open();
    for (const dir of ['', 'art']) await t.project.list(dir);
    return { ...t, hall: t.project.docAt('hall.scene.json')!, a: t.project.docAt('art/a.scene.json')! };
  }
  const row = async (t: { project: ReturnType<typeof createProject> }, dir: string, name: string) => (await t.project.list(dir)).find(e => e.name === name);

  it('closes a Document and keeps its file, and opening it again is the same Document', async () => {
    const t = await opened();
    expect(t.project.closeDocs([t.hall])).toBe(true);
    expect([t.store.info(t.hall), t.project.pending(), t.project.removed(), await row(t, '', 'hall.scene.json')]).toEqual([undefined, false, [], { name: 'hall.scene.json', kind: 'file' }]);
    await t.project.save();
    expect(t.fs.disk.has('hall.scene.json')).toBe(true);
    expect(await t.project.openFile('hall.scene.json')).toBe(t.hall);
    t.store.change(t.hall, 'Edit', () => ({ n: 5 }));
    // All the way back and forth again.
    const ends = () => t.store.get(t.hall);
    for (const want of [{ n: 1 }, undefined, { n: 1 }]) t.undo.undo(), expect(ends()).toEqual(want);
    expect(t.project.pathOf(t.hall)).toBe('hall.scene.json');
    for (const want of [undefined, { n: 1 }, { n: 5 }]) t.undo.redo(), expect(ends()).toEqual(want);
    await t.project.save();
    expect(t.fs.disk.get('hall.scene.json')).toBe(docFileText('scene', { n: 5 }));
    expect(t.fs.disk.size).toBe(5);
    // Deleting it now does remove the file.
    t.store.delete(t.hall);
    expect(t.project.removed()).toEqual(['hall.scene.json']);
  });
  it('asks before changes are lost, and does not close what has no file', async () => {
    const asked: string[] = [];
    let yes = false;
    const t = await opened(m => (asked.push(m), yes));
    t.store.change(t.hall, 'Edit', () => ({ n: 5 }));
    expect(await t.project.closeDocs([t.hall])).toBe(false);
    expect([asked, !!t.store.info(t.hall)]).toEqual([['Close “hall” and lose the changes that are not saved?'], true]);
    yes = true;
    expect(await t.project.closeDocs([t.hall, t.a])).toBe(true);
    expect(asked[1]).toBe('Close 2 things and lose the changes that are not saved in “hall”?');
    t.undo.undo();
    expect([t.store.get(t.hall), t.project.unsaved(t.hall), t.project.unsaved(t.a)]).toEqual([{ n: 5 }, true, false]);
    const fresh = t.store.add({ kind: 'scene', name: 'New' }, {});
    expect([t.project.canClose(fresh), t.project.closeDocs([fresh])]).toEqual([false, false]);
    expect(t.notes.at(-1)).toMatch(/“New” has no file yet/);
  });
  it('says which file a Document only shows, and opens that as text too', async () => {
    const t = await opened();
    expect([t.project.opensAs('shed.obj'), t.project.opensAs('notes.txt'), t.project.opensAs('hall.scene.json')]).toEqual([['scene', 'text'], ['text'], ['scene']]);
    const a = (await t.project.openFile('shed.obj'))!;
    expect([t.project.looksAt(a), t.project.dirOf(a), t.project.canClose(a)]).toEqual(['shed.obj', '', true]);
    t.project.moveEntries({ paths: ['shed.obj'], to: 'art' });
    expect([t.project.looksAt(a), t.project.dirOf(a)]).toEqual(['art/shed.obj', 'art']);
    // Its file goes, and what shows it.
    t.project.deleteEntries({ paths: ['art/shed.obj'] });
    expect(t.store.info(a)).toBeUndefined();
    t.undo.undo();
    expect(t.project.looksAt(a)).toBe('art/shed.obj');
    const b = (await t.project.openFile('art/shed.obj', 'text'))!;
    expect([t.store.info(b)!.kind, t.project.pathOf(b), await t.project.openFile('art/shed.obj', 'scene'), await t.project.openFile('art/shed.obj', 'text')]).toEqual(['text', 'art/shed.obj', a, b]);
    expect(await t.project.openFile('notes.txt', 'scene')).toBeUndefined();
    t.store.change(a, 'Edit', () => ({ n: 1 }));
    expect(t.project.looksAt(a)).toBeUndefined();
  });
  it('keeps one thing that was to be deleted, whatever was done since', async () => {
    const t = await opened();
    t.project.deleteEntries({ paths: ['art'] });
    t.project.deleteEntries({ paths: ['notes.txt'] });
    t.store.delete(t.hall);
    expect((await row(t, '', 'art'))?.change).toBe('deleted');
    expect(t.project.keepEntry('art')).toBe(true);
    expect(t.project.keepEntry('hall.scene.json')).toBe(true);
    expect(Object.fromEntries((await t.project.list('')).map(e => [e.name, e.change]))).toEqual({ 'hall.scene.json': undefined, 'notes.txt': 'deleted', 'shed.obj': undefined, art: undefined });
    expect(await t.project.openFile('art/a.scene.json')).toBe(t.a);
    // Back to where all three go, and forth again.
    for (let i = 0; i < 3; i++) t.undo.undo();
    expect((await t.project.list('')).filter(e => e.change === 'deleted').map(e => e.name).sort()).toEqual(['art', 'hall.scene.json', 'notes.txt']);
    for (let i = 0; i < 3; i++) t.undo.redo();
    await t.project.save();
    expect([...t.fs.disk.keys()].sort()).toEqual(['art/a.scene.json', 'art/b.txt', 'hall.scene.json', 'shed.obj']);
    expect(t.project.keepEntry('shed.obj')).toBe(false);
  });
  it('does not keep what has lost its name', async () => {
    const t = await opened();
    t.project.deleteEntries({ paths: ['notes.txt'] });
    t.project.renameEntry('shed.obj', 'notes.txt');
    expect(t.project.keepEntry('notes.txt')).toBe(false);
    expect(t.notes.at(-1)).toMatch(/something else/);
  });
});

describe('plain files', () => {
  const now = (t: ReturnType<typeof setup>) => t.store.documents().map(d => [d.name, t.project.pathOf(d.id)]);
  async function opened(start: Record<string, string>, confirm?: (m: string) => boolean) {
    const t = setup(start, confirm);
    await t.project.open();
    for (const dir of ['', ...[...t.fs.disk.keys()].flatMap(p => (p.includes('/') ? [p.slice(0, p.lastIndexOf('/'))] : []))]) await t.project.list(dir);
    return t;
  }
  const type = (t: ReturnType<typeof setup>, doc: string | undefined, text: string) => t.store.change(doc!, 'Type', () => ({ text }));

  it('opens one when asked, and saves it as it was, with its own ending', async () => {
    const mixed = '\ufeffa,b\r\n1,2\n3,4\r';
    const t = await opened({ 'data.csv': mixed, 'art/README': 'hi', 'x.scene.json': docFileText('scene', 1) });
    expect(now(t)).toEqual([['x', 'x.scene.json']]);
    const [a, b] = await Promise.all([t.project.openFile('data.csv'), t.project.openFile('data.csv')]);
    expect(a).toBe(b);
    const readme = await t.project.openFile('art/README');
    expect(now(t)).toEqual([['x', 'x.scene.json'], ['data.csv', 'data.csv'], ['README', 'art/README']]);
    expect(t.store.get(a!)).toEqual({ text: mixed });
    expect([t.project.pending(), t.undo.steps().length]).toEqual([false, 0]);
    type(t, a, `${mixed}5`);
    type(t, readme, 'hello');
    expect(await t.project.save()).toBe(true);
    expect([t.fs.disk.get('data.csv'), t.fs.disk.get('art/README'), t.fs.disk.size]).toEqual([`${mixed}5`, 'hello', 3]);
  });
  it('opens a file that is no text as what its kind reads in it, and writes it back that way', async () => {
    const t = await opened({ 'a.pic': '\0bc', 'b.pic': 'xy', 'notes.txt': '\0' });
    const a = await t.project.openFile('a.pic');
    expect(t.store.get(a!)).toEqual({ text: 'ab' });
    expect([t.project.pending(), t.project.canClose(a!)]).toEqual([false, true]);
    expect(await t.project.openFile('b.pic')).toBeUndefined();
    expect(t.notes.at(-1)).toContain('it is not a picture');
    expect(await t.project.openFile('notes.txt')).toBeUndefined();
    type(t, a, 'abc');
    const b = t.store.create({ kind: 'pic', name: 'New' }, { text: 'z' });
    expect(await t.project.save()).toBe(true);
    expect([[...t.fs.bytes.get('a.pic')!], [...t.fs.bytes.get('New.pic')!]]).toEqual([[0, 98, 99, 100], [0, 123]]);
    expect([t.project.pending(), t.project.pathOf(b)]).toEqual([false, 'New.pic']);
    // Another program changed it: it is read again, or asked about.
    t.fs.disk.set('a.pic', '\0c');
    t.fs.bytes.delete('a.pic');
    await t.project.readAgain();
    expect(t.store.get(a!)).toEqual({ text: 'b' });
    t.fs.disk.set('a.pic', '\0cc');
    type(t, a, 'mine');
    const asked: string[] = [];
    const before = t.notes.length;
    expect(await t.project.save()).toBe(true);
    expect([asked, t.notes.length > before, [...t.fs.bytes.get('a.pic')!]]).toEqual([[], true, [0, ...[...'mine'].map(c => c.charCodeAt(0) + 1)]]);
  });
  it('saves a new Text as .txt, or as the ending in its name, and never takes another file’s name', async () => {
    const t = await opened({ 'Notes.txt': 'mine' });
    for (const name of ['Notes', 'to do.md', 'v1.2', 'x.scene.json']) t.store.add({ kind: 'text', name }, { text: name });
    await t.project.save();
    expect([...t.fs.disk]).toEqual([['Notes.txt', 'mine'], ['Notes.001.txt', 'Notes'], ['to do.md', 'to do.md'], ['v1.2.txt', 'v1.2'], ['x.scene.json.txt', 'x.scene.json']]);
    const u = await opened(Object.fromEntries(t.fs.disk));
    await u.project.openFile('v1.2.txt');
    expect(now(u)).toEqual([['v1.2.txt', 'v1.2.txt']]);
  });
  it('turns a Text from before into a .txt file at the next save', async () => {
    const t = await opened({ 'Notes.text.json': docFileText('text', { text: 'hi' }) });
    expect(now(t)).toEqual([['Notes', 'Notes.text.json']]);
    await t.project.save();
    expect([...t.fs.disk]).toEqual([['Notes.txt', 'hi']]);
  });
  it('keeps the ending when only the name is changed, and goes by the name its file has', async () => {
    const t = await opened({ 'a.md': 'a', 'art/a.md': 'b' });
    const id = (await t.project.openFile('a.md'))!;
    t.project.renameEntry('a.md', 'b');
    expect(now(t)[0]![0]).toBe('b.md');
    await t.project.save();
    expect([...t.fs.disk.keys()]).toEqual(['art/a.md', 'b.md']);
    t.project.renameEntry('b.md', 'b.html');
    await t.project.save();
    expect([...t.fs.disk.keys()]).toEqual(['art/a.md', 'b.html']);
    t.project.renameEntry('art/a.md', 'c.md');
    await t.project.openFile('art/c.md');
    expect(t.project.pending()).toBe(true);
    t.undo.undo();
    expect([now(t)[1], t.project.pending()]).toEqual([['a.md', 'art/a.md'], false]);
    t.project.moveEntries({ docs: [id], to: 'art' });
    expect(now(t)[0]).toEqual(['b.html', 'art/b.html']);
  });
  it('says why a file cannot be opened', async () => {
    const t = await opened({ 'a.png': '', 'b.txt': '', 'c.txt': '', 'big.log': 'x'.repeat(2 * 1024 * 1024 + 1), 'bad.scene.json': '{' });
    t.fs.bytes.set('a.png', new Uint8Array([137, 80, 0, 1]));
    t.fs.bytes.set('b.txt', new Uint8Array([99, 97, 102, 0xe9]));
    t.fs.bytes.set('c.txt', new Uint8Array([0xff, 0xfe, 104, 0]));
    t.notes.length = 0;
    for (const p of ['a.png', 'b.txt', 'c.txt', 'big.log', 'bad.scene.json', 'no.txt']) expect(await t.project.openFile(p)).toBeUndefined();
    expect(t.notes).toEqual([
      '“a.png” cannot be opened: it is not a text file.',
      '“b.txt” cannot be opened: it is not in the character set UTF-8, and saving it would change it.',
      '“c.txt” cannot be opened: it is not in the character set UTF-8, and saving it would change it.',
      '“big.log” is too big to edit here: it is 2.0 MB, and 2 MB is the most.',
      '“bad.scene.json” cannot be opened: it is not a JSON file.',
      '“no.txt” was not found. If it is in the folder, open the folder it is in first.',
    ]);
    t.fs.disk.set('bad.scene.json', docFileText('scene', 2));
    expect(t.store.get((await t.project.openFile('bad.scene.json'))!)).toBe(2);
  });
  it('never writes over what another program did without asking', async () => {
    const asked: string[] = [];
    let yes = false;
    const t = await opened({ 'a.md': 'a', 'b.md': 'b' }, m => (asked.push(m), yes));
    const a = await t.project.openFile('a.md'), b = await t.project.openFile('b.md');
    t.fs.disk.set('a.md', 'theirs');
    await t.project.readAgain();
    expect([t.store.get(a!), t.project.pending(), t.notes.at(-1)]).toEqual([{ text: 'theirs' }, false, 'Read again, since another program changed it: “a.md”.']);
    type(t, a, 'mine');
    type(t, b, 'mine');
    t.fs.disk.set('a.md', 'theirs again');
    await t.project.readAgain();
    expect(t.store.get(a!)).toEqual({ text: 'mine' });
    expect(await t.project.save()).toBe(false);
    expect(asked).toEqual(['Another program changed “a.md” since it was read here. Saving writes over what it did. Save what you have here?']);
    expect([...t.fs.disk]).toEqual([['a.md', 'theirs again'], ['b.md', 'mine']]);
    yes = true;
    expect(await t.project.save()).toBe(true);
    expect(t.fs.disk.get('a.md')).toBe('mine');
    expect(await t.project.save()).toBe(true);
    expect(asked).toHaveLength(2);
  });

  // ---- what is beside a file ----
  const view = (n: number) => viewText({ n });
  const beside = (t: ReturnType<typeof setup>, doc: string | undefined) => (t.store.get(doc!) as { beside?: unknown }).beside;

  it('opens a file with the kind its ending is for, and with what is beside it', async () => {
    const t = await opened({ 'a.py': 'x = 1', 'a.py.view.json': view(1), 'b.js': '', 'c.json': '{}', 'd.view.json': 'mine', 'bad.py': '', 'bad.py.view.json': '[]' });
    expect((await t.project.list('')).map(e => e.name)).toEqual(['a.py', 'b.js', 'c.json', 'd.view.json', 'bad.py']);
    const [a, b, c, bad] = [await t.project.openFile('a.py'), await t.project.openFile('b.js'), await t.project.openFile('c.json'), await t.project.openFile('bad.py')];
    expect([a, b, c].map(x => t.store.info(x!)?.kind)).toEqual(['data', 'data', 'text']);
    expect(t.store.get(a!)).toEqual({ text: 'x = 1', beside: { n: 1 } });
    expect(beside(t, bad)).toBeUndefined();
    expect(t.notes.at(-1)).toBe('The settings of “bad.py” were left out. They are in “bad.py.view.json”, and it does not hold settings of this app.');
    expect(t.project.pending()).toBe(false);
  });
  it('saves what is beside a file only when that changed, and takes it along', async () => {
    const t = await opened({ 'a.py': 'x = 1', 'sub/z.txt': '' });
    const a = await t.project.openFile('a.py');
    t.store.change(a!, 'Set', d => void (d.beside = { n: 1 }));
    expect(t.project.unsaved(a!)).toBe(true);
    await t.project.save();
    expect([...t.fs.disk]).toEqual([['a.py', 'x = 1'], ['sub/z.txt', ''], ['a.py.view.json', view(1)]]);
    t.project.moveEntries({ paths: ['a.py'], to: 'sub' });
    await t.project.save();
    expect([...t.fs.disk.keys()].sort()).toEqual(['sub/a.py', 'sub/a.py.view.json', 'sub/z.txt']);
    t.store.rename(a!, 'b.py');
    await t.project.save();
    expect([...t.fs.disk.keys()].sort()).toEqual(['sub/b.py', 'sub/b.py.view.json', 'sub/z.txt']);
    t.store.change(a!, 'Clear', d => void delete d.beside);
    await t.project.save();
    expect([...t.fs.disk.keys()].sort()).toEqual(['sub/b.py', 'sub/z.txt']);
  });
  it('takes it along for a file that is not open, and never gives it to another one', async () => {
    const t = await opened({ 'a.py': 'a', 'a.py.view.json': view(1), 'left.py.view.json': view(2), 'c.py': 'c' });
    t.project.renameEntry('a.py', 'b.py');
    await t.project.save();
    expect([...t.fs.disk].filter(([p]) => p.startsWith('b'))).toEqual([['b.py.view.json', view(1)], ['b.py', 'a']]);
    t.store.add({ kind: 'data', name: 'left' }, { text: 'new' });
    await t.project.save();
    expect(t.fs.disk.get('left.001.py')).toBe('new');
    t.project.renameEntry('c.py', 'left.py');
    expect(await t.project.save()).toBe(false);
    expect([t.notes.at(-1), t.fs.disk.get('c.py')]).toEqual([expect.stringContaining('would be taken for its settings'), 'c']);
    t.undo.undo();
    t.project.deleteEntries({ paths: ['b.py'] });
    await t.project.save();
    expect([...t.fs.disk.keys()].filter(p => p.startsWith('b'))).toEqual([]);
  });
  it('reads it again when another program changed it, and asks before writing over that', async () => {
    const asked: string[] = [];
    const t = await opened({ 'a.py': 'a', 'a.py.view.json': view(1) }, m => (asked.push(m), false));
    const a = await t.project.openFile('a.py');
    t.fs.disk.set('a.py.view.json', view(2));
    await t.project.readAgain();
    expect(beside(t, a)).toEqual({ n: 2 });
    t.store.change(a!, 'Set', d => void (d.beside = { n: 3 }));
    t.fs.disk.set('a.py.view.json', view(4));
    expect(await t.project.save()).toBe(false);
    expect([asked.length, t.fs.disk.get('a.py.view.json')]).toEqual([1, view(4)]);
  });
  it('makes a file of data from before its files were text, once the code for it is there', async () => {
    const t = await opened({ 'Old.data.json': docFileText('data', { x: 5 }) });
    expect(now(t)).toEqual([['Old', 'Old.data.json']]);
    await t.project.save();
    expect([...t.fs.disk]).toEqual([['Old.py.view.json', viewText({ was: 'old' })], ['Old.py', 'x = 5\n']]);
  });
});
