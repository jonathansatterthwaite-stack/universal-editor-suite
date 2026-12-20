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
import { forward, inside, type FolderChange } from '../src/changes';
import { createLayout } from '@chimerikal/layout-core';
import { readSession } from '../src/session';
import { createProject, docFileText, parentPath, readDocFile, viewText, type SavedProject } from '../src/project';

const EXT = '.scene.json';
const VIEW = '.view.json';
type Plain = { text: string; size?: number; beside?: Json };
const kinds = new Map<string, KindInfo>([
  ['scene', { id: 'scene', title: 'Scene', plugin: 'p', extension: EXT }],
  ['text', { id: 'text', title: 'Text', plugin: 'p', extension: '.txt', plain: true, opens: ['*'], was: [{ id: 'text', extension: '.text.json' }] }],
  // One that keeps something worked out of its text, and may have more than its text holds (`beside`).
  ['data', { id: 'data', title: 'Data', plugin: 'p', extension: '.py', plain: true, opens: ['.js'], settle: d => (((x: Plain) => (x.size === x.text.length ? d : { ...x, size: x.text.length })) as (x: Json) => Json)(d) }],
]);

/** A disk that outlives the app. With `fold`, names that differ only in case are the same file. */
class Disk {
  files = new Map<string, string>();
  blobs = new Map<string, Blob>();
  /** Folders, for those with nothing in them. */
  dirs = new Set<string>();
  /** The browser's database: it outlives the app too. */
  kept = new Map<string, { ref: string; file: Blob; added: number }>();
  constructor(readonly fold: boolean) {}
  key(p: string) {
    return this.fold ? ([...this.files.keys()].find(k => k.toLowerCase() === p.toLowerCase()) ?? p) : p;
  }
}

interface Saved {
  docs: { id: string; kind: string; name: string; data: Json }[];
  project: SavedProject;
}

/** The app on a disk. It dies just before its `dieAt`th change to the disk; `fail` makes some changes fail instead. */
function app(disk: Disk, from?: Saved, o: { dieAt?: number; fail?: (op: string, path: string) => boolean } = {}) {
  const undo = new UndoStack();
  const store = new DataStore(undo, (kind, data, o) => kinds.get(kind)?.settle?.(data, o) ?? data);
  const notes: string[] = [], asked: string[] = [];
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
      for (const p of [...disk.files.keys(), ...disk.blobs.keys(), ...[...disk.dirs].map(x => `${x}/`)]) {
        if (path && !p.startsWith(`${path}/`)) continue;
        const [head, ...more] = (path ? p.slice(path.length + 1) : p).split('/');
        if (head) out.set(head, { name: head, kind: more.length ? 'folder' : 'file' });
      }
      return [...out.values()];
    },
    async stat(_f, p) {
      if (!disk.files.has(disk.key(p)) && !disk.blobs.has(p)) throw new Error('missing');
      return { size: 0, modified: 0 };
    },
    async read(_f, p) {
      const t = disk.files.get(disk.key(p));
      if (t === undefined) throw new Error('missing');
      return t;
    },
    async readBlob(_f, p) {
      const t = disk.files.get(disk.key(p));
      const b = disk.blobs.get(p) ?? (t === undefined ? undefined : new Blob([t]));
      if (!b) throw new Error('missing');
      return b;
    },
    write: (_f, p, t) => step('write', p, () => void (typeof t === 'string' ? disk.files.set(disk.key(p), t) : disk.blobs.set(p, t))),
    async remove(_f, p, kind) {
      if (kind !== 'folder') return step('remove', p, () => void (disk.files.delete(disk.key(p)), disk.blobs.delete(p)));
      for (const m of [disk.files, disk.blobs]) for (const k of [...m.keys()]) if (inside(k, p)) await step('remove', k, () => void m.delete(k));
      await step('remove', p, () => disk.dirs.forEach(x => inside(x, p) !== undefined && disk.dirs.delete(x)));
    },
    makeFolder: (_f, p) => step('make', p, () => void disk.dirs.add(p)),
    // As the browser does it: one file after the other is copied, and then the old ones are deleted.
    async move(f, from, b, kind) {
      const a = kind === 'file' ? disk.key(from) : from;
      if (kind === 'folder') await files.makeFolder(f, b);
      for (const m of [disk.files, disk.blobs] as Map<string, string | Blob>[]) {
        for (const [k, v] of [...m]) {
          const rest = inside(k, a);
          if (rest !== undefined) await step('write', k, () => void m.set(m === disk.files ? disk.key(b + k.slice(a.length)) : b + k.slice(a.length), v));
        }
      }
      for (const x of [...disk.dirs]) if (inside(x, a)) disk.dirs.add(b + x.slice(a.length));
      await files.remove(f, a, kind);
    },
    onChange: () => () => {},
  };
  let session: Saved | undefined = from;
  const kept: AttachmentStore = {
    all: async () => [...disk.kept.values()],
    put: async (ref, file, added) => void disk.kept.set(ref, { ref, file, added }),
    remove: async ref => void disk.kept.delete(ref),
  };
  const project = createProject({
    attachments: { save: (...a) => attachments.save(...a), hold: (...a) => attachments.hold(...a), clear: () => attachments.clear() },
    files, store, undo, kinds: () => kinds, notify: m => notes.push(m), confirm: async m => (asked.push(m), true), replaced() {},
    keepSession: async () => void (session = capture()),
  });
  const capture = (): Saved => structuredClone({ docs: store.documents().map(d => ({ id: d.id, kind: d.kind, name: d.name, data: store.get(d.id)! })), project: project.snapshot() });
  for (const d of from?.docs ?? []) store.add({ id: d.id, kind: d.kind, name: d.name }, d.data);
  // As the app does it: what the session file does not bring back is not there.
  if (from) project.restore(readSession(JSON.parse(JSON.stringify({ version: 1, workspaces: [{ id: 'w', name: 'W', layout: createLayout({ type: 'x' }) }], project: from.project })))!.project!);
  const attachments = createAttachments({
    files, store: kept, notify: m => notes.push(m), homes: doc => project.homes(doc),
    used: () => new Set(store.documents().flatMap(d => [...attachmentsIn(store.get(d.id))])),
  });
  return { attachments, store, undo, project, notes, asked, capture, session: () => session, save: () => Promise.race([project.save(), death]), steps: () => steps };
}

/** No Document file on the disk refers to a picture that is not there, but for one that this save deletes: nothing can bring that back. */
function expectPictures(disk: Disk, { changes = [], removed = [] }: { changes?: FolderChange[]; removed?: string[] } = {}) {
  const going = new Set(removed.map(p => forward(changes, p)));
  for (const [path, text] of disk.files) {
    const now = forward(changes, path);
    if (now === undefined || going.has(now)) continue;
    const r = readDocFile(text, 'scene');
    if ('data' in r) for (const ref of attachmentsIn(r.data)) expect(disk.blobs.has(attachmentPath(parentPath(path), ref)!), `${ref} of ${path}`).toBe(true);
  }
}

/** Every open Document is complete in its file, and the Project holds nothing else but the user's own files. */
function expectSaved(a: ReturnType<typeof app>, disk: Disk, own: string[]) {
  const at = a.store.documents().flatMap(d => {
    const path = disk.key(a.project.pathOf(d.id)!);
    if (d.kind !== 'scene') {
      const { text, beside } = a.store.get(d.id) as Plain;
      expect(disk.files.get(path), `${d.name} in ${path}`).toBe(text);
      const view = disk.files.get(disk.key(path + VIEW));
      expect(view === undefined ? undefined : JSON.parse(view).data, `beside ${d.name} in ${path}`).toEqual(beside);
      return beside ? [path, disk.key(path + VIEW)] : [path];
    }
    expect(readDocFile(disk.files.get(path) ?? '', 'scene'), `${d.name} in ${path}`).toEqual({ data: a.store.get(d.id) });
    return [path];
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
    const name = fc.constantFrom('a', 'A', 'b', 'B', 'c', 'a.md', 'data.CSV', 'a.py', 'calc.js');
    const edit = fc.oneof(
      fc.record({ op: fc.constant('rename' as const), i: fc.nat(5), name }),
      fc.record({ op: fc.constant('change' as const), i: fc.nat(5) }),
      fc.record({ op: fc.constant('add' as const), name }),
      fc.record({ op: fc.constant('delete' as const), i: fc.nat(5) }),
      fc.record({ op: fc.constant('picture' as const), i: fc.nat(5), n: fc.nat(2) }),
      // What is done to the folder: to anything in it, the user's own files and the Documents' alike.
      fc.record({ op: fc.constant('folder' as const), i: fc.nat(9), name }),
      fc.record({ op: fc.constant('move' as const), i: fc.nat(9), to: fc.nat(9) }),
      fc.record({ op: fc.constant('move' as const), i: fc.nat(9), to: fc.nat(9) }),
      fc.record({ op: fc.constant('name' as const), i: fc.nat(9), name }),
      fc.record({ op: fc.constant('drop' as const), i: fc.nat(9) }),
      // One of the user's text files becomes a Document.
      fc.record({ op: fc.constant('open' as const), i: fc.nat(4) }),
      fc.record({ op: fc.constant('write' as const), name, kind: fc.constantFrom('text', 'data', 'data') }),
      // What its text has no place for, or that no more.
      fc.record({ op: fc.constant('beside' as const), i: fc.nat(5), n: fc.nat(2) }),
      fc.record({ op: fc.constant('beside' as const), i: fc.nat(5), n: fc.nat(2) }),
      fc.record({ op: fc.constant('undo' as const) }),
      fc.record({ op: fc.constant('save' as const) }),
    );
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.constantFrom('a', 'b', 'c', 'art/a', 'art/b'), { maxLength: 5 }), fc.array(edit, { minLength: 1, maxLength: 7 }), fc.array(fc.nat(8), { minLength: 1, maxLength: 3 }), fc.boolean(), fc.boolean(), async (start, edits, deaths, late, editAfter) => {
        const disk = new Disk(fold);
        // A file of the user's that looks like a Document but is not one: never opened, so never written over.
        const texts = ['data.csv', 'art/README', 'art/a.md', 'calc.js', 'old.text.json'];
        const own = [`A.001${EXT}`, 'notes.txt', 'art/mine.txt', 'art/in/deep.txt', ...texts.slice(0, 4)];
        for (const p of own) disk.files.set(p, `mine ${p}`);
        // One with something beside it, which goes where it goes whether or not it is open.
        const beside = { view: 'mine' };
        disk.files.set(`calc.js${VIEW}`, viewText(beside));
        disk.files.set(texts[4]!, docFileText('text', { text: 'old' }));
        // Some have a picture that is only on the disk.
        start.forEach((p, n) => {
          const ref = `attachment:images/old-00000000000${n}.png`;
          disk.files.set(p + EXT, docFileText('scene', n % 2 ? n : { n, ref }));
          if (!(n % 2)) disk.blobs.set(attachmentPath(parentPath(p), ref)!, new Blob([`old ${n}`]));
        });
        let a = app(disk, undefined, { dieAt: deaths[0] });
        await a.project.open('f');
        /** Everything in the folder as the user sees it, folders first. */
        const all = async () => {
          const folders = [''], files: string[] = [];
          for (const dir of folders) for (const x of await a.project.list(dir)) if (x.change !== 'deleted') (x.kind === 'folder' ? folders : files).push(dir ? `${dir}/${x.name}` : x.name);
          // The app looks after the pictures.
          const own = (p: string) => !/(^|\/)images(\/|$)/.test(p);
          return { folders: folders.filter(own), both: [...folders.slice(1), ...files].filter(own) };
        };
        /** Where the user's own files are to be; the saves in between have done their part already. */
        let mine = own.map(p => ({ was: p, now: p as string | undefined }));
        const settle = () => mine.map(m => ({ ...m, now: m.now === undefined ? undefined : forward(a.project.snapshot().changes ?? [], m.now) }));
        let n = 100;
        for (const e of edits) {
          const { folders, both } = await all();
          if (e.op === 'folder') a.project.newFolder(`${folders[e.i % folders.length]}/${e.name}`.replace(/^\//, ''));
          else if (e.op === 'move' && both.length) a.project.moveEntries({ paths: [both[e.i % both.length]!], to: folders[e.to % folders.length]! });
          else if (e.op === 'name' && both.length) a.project.renameEntry(both[e.i % both.length]!, e.name);
          else if (e.op === 'drop' && both.length) a.project.deleteEntries({ paths: [both[e.i % both.length]!] });
          else if (e.op === 'undo') a.undo.undo();
          else if (e.op === 'write') a.store.add({ kind: e.kind, name: e.name }, { text: `new ${n++}` });
          else if (e.op === 'open') {
            const f = settle().find(x => x.was === texts[e.i]);
            // Not one that was deleted, or is open.
            if (!f?.now || !both.includes(f.now)) continue;
            expect(await a.project.openFile(f.now), a.notes.at(-1)).toBeTypeOf('string');
            const id = a.project.docAt(f.now)!;
            expect(a.store.info(id)?.name).toBe(f.now.slice(f.now.lastIndexOf('/') + 1));
            expect((a.store.get(id) as Plain).beside).toEqual(f.was === 'calc.js' ? beside : undefined);
            mine = mine.filter(x => x.was !== f.was);
          }
          else if (e.op === 'save' && deaths[0]! > 6) {
            const then = settle();
            if ((await a.save()) === 'died') return;
            mine = then;
          }
          if (!['rename', 'change', 'add', 'delete', 'picture', 'beside'].includes(e.op)) continue;
          const docs = a.store.documents();
          const d = 'i' in e ? docs[e.i % docs.length] : undefined;
          if (e.op === 'add') a.store.add({ kind: 'scene', name: e.name }, n++);
          else if (!d) continue;
          else if (e.op === 'rename') a.store.rename(d.id, e.name);
          else if (e.op === 'change') a.store.change(d.id, 'Edit', x => (d.kind === 'scene' ? n++ : void (x.text = `typed ${n++}`)));
          else if (e.op === 'beside') d.kind === 'data' && a.store.change(d.id, 'Set', (x: Plain) => void (e.n ? (x.beside = { n: e.n }) : delete x.beside));
          else if ((e.op !== 'picture' && e.op !== 'delete') || (e.op === 'picture' && d.kind !== 'scene')) continue;
          else if (e.op === 'picture') {
            const ref = await a.attachments.add(new Blob([`picture ${e.n}`], { type: 'image/png' }), 'p.png');
            a.store.change(d.id, 'Insert', was => ({ v: was, ref, n: n++ }));
          } else a.store.delete(d.id);
        }
        let want = a.capture().docs;
        mine = settle();
        const dirs = new Map(a.store.documents().map(d => [d.id, a.project.dirOf(d.id)]));
        let result = await a.save();
        for (let k = 1; result === 'died'; k++) {
          // The session written last: before the save, or any time during it.
          a = app(disk, late ? a.capture() : a.session(), k < deaths.length ? { dieAt: deaths[k] } : {});
          expect(a.capture().docs).toEqual(want);
          // While a folder is copied, the old one is the complete one.
          const doing = a.project.snapshot().changes?.[0];
          if (!(doing?.started && doing.op !== 'make' && doing.kind === 'folder')) expectPictures(disk, a.project.snapshot());
          for (const m of mine) if (m.now !== undefined) expect([...disk.files.values()], m.was).toContain(`mine ${m.was}`);
          for (const d of a.store.documents()) expect(a.project.dirOf(d.id)).toBe(dirs.get(d.id));
          // The user goes on working before saving again.
          const first = a.store.documents()[0];
          if (editAfter && k === 1 && first) {
            a.store.change(first.id, 'Edit', x => (first.kind === 'scene' ? -1 : void (x.text = 'later')));
            want = a.capture().docs;
          }
          result = await a.save();
        }
        expect(result, a.notes.join('\n')).toBe(true);
        expectSaved(a, disk, mine.flatMap(m => (m.now === undefined ? [] : m.was === 'calc.js' ? [m.now, m.now + VIEW] : m.now)));
        for (const m of mine) if (m.now !== undefined && m.was === 'calc.js') expect(disk.files.get(m.now + VIEW)).toBe(viewText(beside));
        expectPictures(disk);
        for (const m of mine) if (m.now !== undefined) expect(disk.files.get(m.now)).toBe(`mine ${m.was}`);
        for (const d of a.store.documents()) expect(a.project.dirOf(d.id)).toBe(dirs.get(d.id));
        expect(a.project.pending()).toBe(false);
        expect(a.asked.filter(m => m.includes('Another program'))).toEqual([]);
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
