import { describe, expect, it } from 'vitest';
import { DataStore, UndoStack, type KindInfo } from '@chimerikal/core';
import { createLayout } from '@chimerikal/layout-core';
import type { FilesService, FolderEntry } from '@chimerikal/plugin-api';
import { attachmentPath, attachmentsIn, createAttachments, newRef, type AttachmentStore } from '../src/attachments';
import { createProject, docFileText } from '../src/project';
import { readSession } from '../src/session';

const bytes = (s: string) => new TextEncoder().encode(s);
const png = (s: string) => new Blob([s], { type: 'image/png' });

describe('references', () => {
  it('are found anywhere in the data, and nowhere else', () => {
    expect([...attachmentsIn({ a: ['attachment:images/a.png', { b: 'attachment:b.png' }], c: 'see attachment:no.png', d: null, e: 3 })]).toEqual(['attachment:images/a.png', 'attachment:b.png']);
    // A file that is its text has the path itself. Only the app's own files have a fingerprint in their name.
    const text = '![](images/My%20tank-0ea042005795.png) <img src="../images/b-0123456789ab.svg"> ![](images/mine.png) ![](https://x.y/images/c-0123456789ab.png) [a](files/d-0123456789ab.pdf) images/%zz-0123456789ab.png';
    expect([...attachmentsIn({ text })]).toEqual(['attachment:images/My tank-0ea042005795.png', 'attachment:../images/b-0123456789ab.svg', 'attachment:files/d-0123456789ab.pdf']);
    expect([...attachmentsIn({ other: text })]).toEqual([]);
  });
  it('stay inside the Project', () => {
    expect(attachmentPath('art/old', 'attachment:images/a.png')).toBe('art/old/images/a.png');
    expect(attachmentPath('art/old', 'attachment:../../a.png')).toBe('a.png');
    for (const bad of ['attachment:../a.png', 'attachment:', 'attachment:..', 'https://x.y/a.png', 'attachment:c:/a.png', 'attachment:a\\..\\b.png']) expect(attachmentPath('', bad), bad).toBeUndefined();
  });
  it('have a name that means one file: the same for the same bytes, another for others', () => {
    const a = newRef(bytes('one'), 'image/png', 'My moon.png');
    expect(a).toMatch(/^attachment:images\/My moon-[0-9a-f]{12}\.png$/);
    expect(newRef(bytes('one'), 'image/png', 'My moon.png')).toBe(a);
    expect(newRef(bytes('onf'), 'image/png', 'My moon.png')).not.toBe(a);
    // Added again from where it was saved: the name does not grow.
    expect(newRef(bytes('one'), 'image/png', a.split('/')[1])).toBe(a);
    expect(newRef(bytes('x'), 'image/jpeg', '../../CON.exe')).toMatch(/^attachment:images\/[^/\\]+-[0-9a-f]{12}\.jpg$/);
    expect(newRef(bytes('x'), 'text/csv', 'rows.csv')).toMatch(/^attachment:files\/rows-/);
    expect(newRef(bytes('x'), 'image/png')).toMatch(/images\/image-/);
    const many = new Set(Array.from({ length: 20000 }, (_, i) => newRef(bytes(`picture ${i}`), 'image/png', 'p')));
    expect(many.size).toBe(20000);
  });
});

/** The app over folders in memory; `folder` is the one the picker gives. */
function app(disk: Record<string, Map<string, string | Blob>>, o: { kept?: Map<string, { ref: string; file: Blob; added: number }>; full?: () => boolean; noDb?: boolean } = {}) {
  let picked = 'f';
  const files: FilesService = {
    available: true,
    pick: async () => ({ id: picked, name: picked, ready: true }),
    allowWrite: async () => true, reopen: async () => true, forget() {}, onChange: () => () => {},
    folders: () => Object.keys(disk).map(id => ({ id, name: id, ready: true })),
    async list(f, path) {
      const out = new Map<string, FolderEntry>();
      for (const p of disk[f]!.keys()) {
        if (path && !p.startsWith(`${path}/`)) continue;
        const [head, ...more] = (path ? p.slice(path.length + 1) : p).split('/');
        out.set(head!, { name: head!, kind: more.length ? 'folder' : 'file' });
      }
      return [...out.values()];
    },
    stat: async () => ({ size: 0, modified: 0 }),
    read: async (f, p) => disk[f]!.get(p) as string,
    async readBlob(f, p) {
      const b = disk[f]!.get(p);
      if (!(b instanceof Blob)) throw new Error('missing');
      return b;
    },
    async write(f, p, data) {
      if (typeof data !== 'string' && o.full?.()) throw new Error('the disk is full');
      disk[f]!.set(p, data);
    },
    remove: async (f, p) => void disk[f]!.delete(p),
    makeFolder: async () => {},
    async move(f, from, to) {
      for (const [k, v] of [...disk[f]!]) if (k === from || k.startsWith(`${from}/`)) disk[f]!.delete(k), disk[f]!.set(to + k.slice(from.length), v);
    },
  };
  const undo = new UndoStack(), store = new DataStore(undo), notes: string[] = [];
  const kept = o.kept ?? new Map();
  const db: AttachmentStore = {
    all: async () => [...kept.values()],
    put: async (ref, file, added) => { if (o.noDb) throw new Error('quota'); kept.set(ref, { ref, file, added }); },
    remove: async ref => void kept.delete(ref),
  };
  const kinds = new Map<string, KindInfo>([['flow', { id: 'flow', title: 'Flow', plugin: 'p', extension: '.flow.json' }]]);
  const project = createProject({
    files, store, undo, kinds: () => kinds, notify: m => notes.push(m), confirm: async () => true, replaced() {},
    attachments: { hold: (data, from) => attachments.hold(data, from), save: (...a) => attachments.save(...a), clear: () => attachments.clear() },
  });
  const start = (used: string[] = []) => createAttachments({ files, store: db, homes: d => project.homes(d), used: () => new Set(used), notify: m => notes.push(m) });
  let attachments = start();
  return {
    project, store, undo, notes, kept, pick: (f: string) => (picked = f),
    get attachments() { return attachments; },
    restart: (used: string[]) => (attachments = start(used)),
    text: async (doc: string, ref: string) => (await attachments.get(doc, ref))?.text(),
  };
}
const ids = (a: ReturnType<typeof app>) => Object.fromEntries(a.store.documents().map(d => [d.name, d.id]));

describe('attachments', () => {
  it('can be shown at once, and go next to the Document at Save, also after Undo and Redo', async () => {
    const disk = { f: new Map<string, string | Blob>() };
    const a = app(disk);
    await a.project.open();
    const doc = a.store.add({ kind: 'flow', name: 'Guide' }, { src: null });
    const ref = await a.attachments.add(png('moon'), 'moon.png');
    a.store.change(doc, 'Insert', () => ({ src: ref }));
    expect(await a.text(doc, ref)).toBe('moon');
    a.undo.undo();
    await a.project.save();
    // Not used now, so not written.
    expect([...disk.f.keys()]).toEqual(['Guide.flow.json']);
    a.undo.redo();
    await a.project.save();
    expect([...disk.f.keys()]).toEqual(['Guide.flow.json', ref.slice('attachment:'.length)]);
  });

  it('are shared by Documents in one folder, and never written over', async () => {
    const ref = newRef(bytes('moon'), 'image/png', 'moon.png'), path = ref.slice('attachment:'.length);
    const disk = { f: new Map<string, string | Blob>([['A.flow.json', docFileText('flow', { src: ref })], [path, png('touched up in another program')]]) };
    const a = app(disk);
    await a.project.open();
    await a.attachments.add(png('moon'), 'moon.png');
    a.store.add({ kind: 'flow', name: 'B' }, { src: ref });
    await a.project.save();
    expect(await (disk.f.get(path) as Blob).text()).toBe('touched up in another program');
    // What is on disk is what is shown.
    expect(await a.text(ids(a).A!, ref)).toBe('touched up in another program');
  });

  it('follow a duplicate, which goes in the same folder, through a restart', async () => {
    const disk = { f: new Map<string, string | Blob>([['art/A.flow.json', docFileText('flow', { src: 'attachment:pics/mine.png' })], ['art/pics/mine.png', png('mine')]]) };
    const a = app(disk);
    await a.project.open();
    const A = ids(a).A!;
    const b = a.store.add({ kind: 'flow', name: 'B' }, a.store.get(A)!);
    a.project.beside(b, A);
    expect(await a.text(b, 'attachment:pics/mine.png')).toBe('mine');
    expect(a.project.snapshot().docs[b]).toMatchObject({ dir: 'art' });
    const c = app(disk);
    for (const d of a.store.documents()) c.store.add(d, a.store.get(d.id)!);
    c.project.restore(a.project.snapshot());
    expect(await c.text(b, 'attachment:pics/mine.png')).toBe('mine');
    await c.project.save();
    expect(disk.f.has('art/B.flow.json')).toBe(true);
  });

  it('go along to a Document in another folder, and stay there when the first is gone', async () => {
    const ref = newRef(bytes('moon'), 'image/png', 'moon.png'), path = `art/${ref.slice('attachment:'.length)}`;
    const disk = { f: new Map<string, string | Blob>([['art/A.flow.json', docFileText('flow', { src: ref })], [path, png('moon')]]) };
    const a = app(disk);
    await a.project.open();
    expect(await a.text(ids(a).A!, ref)).toBe('moon');
    const b = a.store.add({ kind: 'flow', name: 'B' }, { src: ref });
    expect(await a.text(b, ref)).toBe('moon');
    disk.f.delete(path);
    await a.project.save();
    expect(disk.f.get(ref.slice('attachment:'.length))).toBeInstanceOf(Blob);
  });

  it('are copied by Save As, the user’s own too, and one that is not there is named', async () => {
    const disk = { f: new Map<string, string | Blob>([['art/A.flow.json', docFileText('flow', { src: ['attachment:../own.png', 'attachment:gone.png'] })], ['own.png', png('own')]]), g: new Map<string, string | Blob>() };
    const a = app(disk);
    await a.project.open();
    a.pick('g');
    expect(await a.project.saveAs()).toBe(true);
    expect([...disk.g.keys()].sort()).toEqual(['art/A.flow.json', 'own.png']);
    expect(a.notes.some(n => n.includes('Not found, so not copied: art/gone.png'))).toBe(true);
    expect(a.project.snapshot().docs[ids(a).A!]!.from).toBeUndefined();
    // It was already missing there: the next save does not say it again.
    a.notes.length = 0;
    a.store.change(ids(a).A!, 'Edit', d => void (d.x = 1));
    await a.project.save();
    expect(a.notes.join()).not.toContain('Not found');
  });

  it('that cannot be written stop their Document, and the next save does both, even after a restart', async () => {
    const disk = { f: new Map<string, string | Blob>([['A.flow.json', docFileText('flow', { src: 'attachment:own.png' })], ['own.png', png('own')]]), g: new Map<string, string | Blob>() };
    let full = true;
    const a = app(disk, { full: () => full });
    await a.project.open();
    a.pick('g');
    expect(await a.project.saveAs()).toBe(false);
    expect(disk.g.size).toBe(0);
    const b = app(disk);
    for (const d of a.store.documents()) b.store.add(d, a.store.get(d.id)!);
    b.project.restore(a.project.snapshot());
    expect(await b.text(ids(b).A!, 'attachment:own.png')).toBe('own');
    full = false;
    expect(await b.project.save()).toBe(true);
    expect([...disk.g.keys()].sort()).toEqual(['A.flow.json', 'own.png']);
  });

  it('outlive the app until nothing needs them, and say so when they cannot', async () => {
    const a = app({ f: new Map() });
    const ref = await a.attachments.add(png('moon'), 'moon.png');
    const old = await a.attachments.add(png('old'), 'old.png'), fresh = await a.attachments.add(png('fresh'), 'fresh.png');
    for (const r of [ref, old]) a.kept.get(r)!.added -= 48 * 3600e3;
    a.restart([ref]);
    expect(await a.text('any', ref)).toBe('moon');
    expect([...a.kept.keys()]).toEqual([ref, fresh]);
    const b = app({ f: new Map() }, { noDb: true });
    const error = console.error;
    console.error = () => {};
    const r = await b.attachments.add(png('moon'), 'moon.png');
    console.error = error;
    expect(await b.text('any', r)).toBe('moon');
    expect(b.notes.join()).toContain('no room');
  });
});

it('the session keeps where a Document’s files are', () => {
  const layout = createLayout({ type: 'text' });
  const s = readSession(JSON.parse(JSON.stringify({ version: 1, workspaces: [{ id: 'w', name: 'W', layout }], windows: [{ main: true, workspace: 'w', statusBar: true }], documents: [], editorPlugins: {}, project: { docs: { d: { dir: 'art', from: 'old', to: 'x', junk: 1 } } } })));
  expect(s?.project?.docs.d).toEqual({ dir: 'art', from: 'old', to: 'x' });
});
