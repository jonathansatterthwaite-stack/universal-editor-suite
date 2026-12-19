/**
 * Saving a Project never loses work (docs/format.md, "Saving"): the app is killed after every step of a save, starts
 * again from the session it had, and saves again. The disk here behaves as Linux's does, or as Windows' and macOS' do
 * (names that differ only in case are one file). That one file is never half written is the files services' part:
 * see apps/desktop/src-tauri/whole-file/tests/kill.rs.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DataStore, UndoStack, type KindInfo } from '@chimerikal/core';
import type { FilesService, FolderEntry, Json } from '@chimerikal/plugin-api';
import { attachmentPath, attachmentsIn, createAttachments, type AttachmentStore } from '../src/attachments';
import { createProject, docFileText, readDocFile, type SavedProject } from '../src/project';

const EXT = '.scene.json';
const kinds = new Map<string, KindInfo>([['scene', { id: 'scene', title: 'Scene', plugin: 'p', extension: EXT }]]);

/** A disk that outlives the app. With `fold`, names that differ only in case are the same file. */
class Disk {
  files = new Map<string, string>();
  blobs = new Map<string, Blob>();
  /** The browser's database: it outlives the app too. */
  kept = new Map<string, { ref: string; file: Blob; added: number }>();
  constructor(readonly fold: boolean) {}
  key(p: string) {
    return this.fold ? ([...this.files.keys()].find(k => k.toLowerCase() === p.toLowerCase()) ?? p) : p;
  }
}

interface Saved {
  docs: { id: string; name: string; data: Json }[];
  project: SavedProject;
}

/** The app on a disk. It dies just before its `dieAt`th change to the disk; `fail` makes some changes fail instead. */
function app(disk: Disk, from?: Saved, o: { dieAt?: number; fail?: (op: string, path: string) => boolean } = {}) {
  const undo = new UndoStack();
  const store = new DataStore(undo);
  const notes: string[] = [];
  let steps = 0;
  let died = () => {};
  const death = new Promise<'died'>(r => (died = () => r('died')));
  const step = async (op: string, path: string, f: () => void) => {
    if (steps++ === o.dieAt) {
      died();
      await new Promise(() => {});
    }
    if (o.fail?.(op, path)) throw new Error('the disk is full');
    f();
  };
  const files: FilesService = {
    available: true,
    pick: async () => ({ id: 'f', name: 'Proj', ready: true }),
    allowWrite: async () => true,
    folders: () => [{ id: 'f', name: 'Proj', ready: true }],
    reopen: async () => true,
    forget() {},
    async list(_f, path) {
      const out = new Map<string, FolderEntry>();
      for (const p of [...disk.files.keys(), ...disk.blobs.keys()]) {
        if (path && !p.startsWith(`${path}/`)) continue;
        const [head, ...more] = (path ? p.slice(path.length + 1) : p).split('/');
        out.set(head!, { name: head!, kind: more.length ? 'folder' : 'file' });
      }
      return [...out.values()];
    },
    stat: async () => ({ size: 0, modified: 0 }),
    async read(_f, p) {
      const t = disk.files.get(disk.key(p));
      if (t === undefined) throw new Error('missing');
      return t;
    },
    async readBlob(_f, p) {
      const b = disk.blobs.get(p);
      if (!b) throw new Error('missing');
      return b;
    },
    write: (_f, p, t) => step('write', p, () => void (typeof t === 'string' ? disk.files.set(disk.key(p), t) : disk.blobs.set(p, t))),
    remove: (_f, p) => step('remove', p, () => void disk.files.delete(disk.key(p))),
    onChange: () => () => {},
  };
  let session: Saved | undefined = from;
  const kept: AttachmentStore = {
    all: async () => [...disk.kept.values()],
    put: async (ref, file, added) => void disk.kept.set(ref, { ref, file, added }),
    remove: async ref => void disk.kept.delete(ref),
  };
  const project = createProject({
    attachments: { save: (...a) => attachments.save(...a), clear: () => attachments.clear() },
    files, store, undo, kinds: () => kinds, notify: m => notes.push(m), confirm: async () => true, replaced() {},
    keepSession: async () => void (session = capture()),
  });
  const capture = (): Saved => structuredClone({ docs: store.documents().map(d => ({ id: d.id, name: d.name, data: store.get(d.id)! })), project: project.snapshot() });
  for (const d of from?.docs ?? []) store.add({ id: d.id, kind: 'scene', name: d.name }, d.data);
  if (from) project.restore(from.project);
  const attachments = createAttachments({
    files, store: kept, notify: m => notes.push(m), homes: doc => project.homes(doc),
    used: () => new Set(store.documents().flatMap(d => [...attachmentsIn(store.get(d.id))])),
  });
  return { attachments, store, project, notes, capture, session: () => session, save: () => Promise.race([project.save(), death]), steps: () => steps };
}

/** No Document file on the disk refers to a picture that is not there. */
function expectPictures(disk: Disk) {
  for (const [path, text] of disk.files) {
    const r = readDocFile(text, 'scene');
    if ('data' in r) for (const ref of attachmentsIn(r.data)) expect(disk.blobs.has(attachmentPath(path.includes('/') ? 'art' : '', ref)!), `${ref} of ${path}`).toBe(true);
  }
}

/** Every open Document is complete in its file, and the Project holds nothing else but the user's own files. */
function expectSaved(a: ReturnType<typeof app>, disk: Disk, own: string[]) {
  const at = a.store.documents().map(d => {
    const path = disk.key(a.project.pathOf(d.id)!);
    expect(readDocFile(disk.files.get(path) ?? '', 'scene'), `${d.name} in ${path}`).toEqual({ data: a.store.get(d.id) });
    return path;
  });
  expect(new Set(at).size).toBe(at.length);
  expect([...disk.files.keys()].sort()).toEqual([...at, ...own].sort());
}

describe.each([['names with case', false], ['names without case', true]])('a disk of %s', (_n, fold) => {
  it('keeps a Document renamed only in case', async () => {
    const disk = new Disk(fold);
    disk.files.set(`scene${EXT}`, docFileText('scene', 1));
    const a = app(disk);
    await a.project.open('f');
    a.store.rename(a.store.documents()[0]!.id, 'Scene');
    await a.save();
    expectSaved(a, disk, []);
  });

  it('keeps every Document, and the user’s own files, however often it dies', async () => {
    const name = fc.constantFrom('a', 'A', 'b', 'B', 'c');
    const edit = fc.oneof(
      fc.record({ op: fc.constant('rename' as const), i: fc.nat(5), name }),
      fc.record({ op: fc.constant('change' as const), i: fc.nat(5) }),
      fc.record({ op: fc.constant('add' as const), name }),
      fc.record({ op: fc.constant('delete' as const), i: fc.nat(5) }),
      fc.record({ op: fc.constant('picture' as const), i: fc.nat(5), n: fc.nat(2) }),
    );
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.constantFrom('a', 'b', 'c', 'art/a', 'art/b'), { maxLength: 5 }), fc.array(edit, { minLength: 1, maxLength: 7 }), fc.array(fc.nat(8), { minLength: 1, maxLength: 3 }), fc.boolean(), fc.boolean(), async (start, edits, deaths, late, editAfter) => {
        const disk = new Disk(fold);
        // A file of the user's that looks like a Document but is not one: never opened, so never written over.
        const own = [`A.001${EXT}`, 'notes.txt'];
        for (const p of own) disk.files.set(p, 'mine');
        start.forEach((p, n) => disk.files.set(p + EXT, docFileText('scene', n)));
        let a = app(disk, undefined, { dieAt: deaths[0] });
        await a.project.open('f');
        let n = 100;
        for (const e of edits) {
          const docs = a.store.documents();
          const d = 'i' in e ? docs[e.i % docs.length] : undefined;
          if (e.op === 'add') a.store.add({ kind: 'scene', name: e.name }, n++);
          else if (!d) continue;
          else if (e.op === 'rename') a.store.rename(d.id, e.name);
          else if (e.op === 'change') a.store.change(d.id, 'Edit', () => n++);
          else if (e.op === 'picture') {
            const ref = await a.attachments.add(new Blob([`picture ${e.n}`], { type: 'image/png' }), 'p.png');
            a.store.change(d.id, 'Insert', was => ({ v: was, ref, n: n++ }));
          } else a.store.delete(d.id);
        }
        let want = a.capture().docs;
        let result = await a.save();
        for (let k = 1; result === 'died'; k++) {
          // The session written last: before the save, or any time during it.
          a = app(disk, late ? a.capture() : a.session(), k < deaths.length ? { dieAt: deaths[k] } : {});
          expect(a.capture().docs).toEqual(want);
          expectPictures(disk);
          // The user goes on working before saving again.
          const first = a.store.documents()[0];
          if (editAfter && k === 1 && first) {
            a.store.change(first.id, 'Edit', () => -1);
            want = a.capture().docs;
          }
          result = await a.save();
        }
        expect(result, a.notes.join('\n')).toBe(true);
        expectSaved(a, disk, own);
        expectPictures(disk);
        for (const p of own) expect(disk.files.get(p)).toBe('mine');
      }),
      { numRuns: 1500 },
    );
  });

  it('loses nothing when some writes fail, and saves the rest the next time', async () => {
    const disk = new Disk(fold);
    for (const [p, v] of [['a', 1], ['b', 2]] as const) disk.files.set(p + EXT, docFileText('scene', v));
    let full = true;
    const a = app(disk, undefined, { fail: (op, p) => full && op === 'write' && p.startsWith('b') });
    await a.project.open('f');
    const [x, y] = [a.project.docAt(`a${EXT}`)!, a.project.docAt(`b${EXT}`)!];
    // y takes x's name while x's new file cannot be written: x's old file is its only copy on disk.
    a.store.rename(x, 'b1');
    a.store.rename(y, 'a');
    expect(await a.save()).toBe(false);
    expect([...disk.files.values()].map(t => (readDocFile(t, 'scene') as { data: Json }).data)).toContain(1);
    full = false;
    expect(await a.save()).toBe(true);
    expectSaved(a, disk, []);
  });

  it('tries again to remove a file it could not', async () => {
    const disk = new Disk(fold);
    disk.files.set(`a${EXT}`, docFileText('scene', 1));
    let locked = true;
    const a = app(disk, undefined, { fail: op => locked && op === 'remove' });
    await a.project.open('f');
    a.store.delete(a.store.documents()[0]!.id);
    expect(await a.save()).toBe(false);
    expect(a.project.snapshot().removed).toEqual([`a${EXT}`]);
    locked = false;
    expect(await a.save()).toBe(true);
    expect(disk.files.size).toBe(0);
  });

  it('makes one file when Save is pressed twice at once', async () => {
    const disk = new Disk(fold);
    const a = app(disk);
    await a.project.open('f');
    a.store.add({ kind: 'scene', name: 'a' }, 1);
    await Promise.all([a.save(), a.save()]);
    expectSaved(a, disk, []);
  });
});

it('writes the session before the Project, so after a crash it is never older than the files', async () => {
  const disk = new Disk(true);
  const a = app(disk, undefined, { dieAt: 1 });
  await a.project.open('f');
  for (const n of ['a', 'b']) a.store.add({ kind: 'scene', name: n }, n);
  expect(await a.save()).toBe('died');
  expect(a.session()?.docs.map(d => d.data)).toEqual(['a', 'b']);
});
