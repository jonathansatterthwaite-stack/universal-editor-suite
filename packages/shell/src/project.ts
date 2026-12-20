/**
 * The Project (docs/PLAN.md §8.1, ADR-0006): the folder on disk the app has open. Each Document is a file in it,
 * named after the Document, with its kind's extension (`Scene.scene.json`); folders inside it are the user's own.
 * Opening a folder reads every file whose name ends with a known extension. Save writes each Document that changed
 * since it was opened or saved: a new one goes in the top folder, a renamed one moves to its new name in the same
 * folder. Files the app did not open are never written over. docs/format.md says what is on disk, and in which order
 * a save changes it, so that a crash part-way loses nothing.
 *
 * The first half is plain functions over names and text, so it can be tested alone; `createProject` puts them to
 * work with the files service and the Documents.
 */
import { eachOf, type DataStore, type KindInfo, type UndoStack } from '@chimerikal/core';
import type { FilesService, FolderInfo, Json, ProjectService } from '@chimerikal/plugin-api';

export const DOC_FORMAT = 'chimerikal.document';
export const DOC_VERSION = 1;

export const joinPath = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
export const parentPath = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** A Document as a file: its kind and data, with a format name and version so later versions can read it. */
export function docFileText(kind: string, data: Json): string {
  return `${JSON.stringify({ format: DOC_FORMAT, version: DOC_VERSION, kind, data }, null, 2)}\n`;
}

/** A Document's data from its file, or why it cannot be read. `kind` is what the file's name says it is. */
/** `was`: other names a file may have for the kind, from before it was renamed. */
export function readDocFile(text: string, kind: string, was: readonly string[] = []): { data: Json } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: 'it is not a JSON file' };
  }
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.format !== DOC_FORMAT || !('data' in o)) return { error: 'it is not a Document file' };
  if (typeof o.version !== 'number' || o.version > DOC_VERSION) return { error: 'it is from a newer version of the app' };
  if (o.kind !== kind && !was.includes(String(o.kind))) return { error: `its name says it is a ${kind}, but it holds a ${String(o.kind)}` };
  return { data: o.data as Json };
}

/** A name that every file system accepts: no slashes, colons and the like, no trailing dots or spaces. */
export function safeFileName(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? `${s}_` : s || 'Untitled';
}

/** A name or path as Windows and macOS compare them: two that fold the same are one file there. */
export const foldName = (s: string) => s.normalize('NFC').toLowerCase();

/** `Name.ext`, or `Name.001.ext`… if that is taken (names compared as Windows and macOS do, ignoring case). */
export function fileNameFor(name: string, ext: string, taken: Iterable<string>): string {
  const lower = new Set([...taken].map(foldName));
  const base = safeFileName(name);
  if (!lower.has(foldName(`${base}${ext}`))) return `${base}${ext}`;
  const root = base.replace(/\.\d{3}$/, '');
  for (let n = 1; ; n++) {
    const f = `${root}.${String(n).padStart(3, '0')}${ext}`;
    if (!lower.has(foldName(f))) return f;
  }
}

/** Which kind a file is, by the longest extension its name ends with. */
export function kindOfFile(name: string, kinds: { id: string; extension: string }[]): { kind: string; docName: string } | undefined {
  const lower = name.toLowerCase();
  const k = kinds.filter(x => lower.endsWith(x.extension.toLowerCase()) && name.length > x.extension.length).sort((a, b) => b.extension.length - a.extension.length)[0];
  return k && { kind: k.id, docName: name.slice(0, name.length - k.extension.length) };
}

export interface SaveItem {
  id: string;
  name: string;
  ext: string;
  /** Its data as text, ready to compare with what was saved. */
  text: string;
  /** Where it is, or should go (a new Document's folder). */
  path?: string;
  /** What was last saved: the file is the app's own only then. */
  saved?: { path: string; text: string };
}

/**
 * Which Documents must be written, and where. `taken(dir)` lists the names in a folder now. A Document keeps its file
 * unless it was renamed; a new name never takes a name already in its folder, not even one that another Document is
 * leaving in this save: until the session knows it has left, that file may be its only copy.
 */
export function planSave(items: SaveItem[], taken: (dir: string) => Set<string>): { id: string; path: string }[] {
  const writes: { id: string; path: string }[] = [];
  const used = new Map<string, Set<string>>();
  const inDir = (dir: string) => {
    let s = used.get(dir);
    if (!s) used.set(dir, (s = new Set([...taken(dir)].map(foldName))));
    return s;
  };
  // Every file a Document has now, whether or not the folder lists it.
  for (const it of items) if (it.saved) inDir(parentPath(it.saved.path)).add(foldName(baseOf(it.saved.path)));
  for (const it of items) {
    const own = it.saved?.path;
    const dir = parentPath(own ?? it.path ?? '');
    const names = inDir(dir);
    const mine = own && foldName(baseOf(own));
    if (mine) names.delete(mine);
    const path = joinPath(dir, own && baseOf(own) === `${safeFileName(it.name)}${it.ext}` ? baseOf(own) : fileNameFor(it.name, it.ext, names));
    names.add(foldName(baseOf(path)));
    if (mine) names.add(mine);
    if (path !== own || it.text !== it.saved?.text) writes.push({ id: it.id, path });
  }
  return writes;
}

// ---- The service ----

export interface ProjectDeps {
  files: FilesService;
  store: DataStore;
  undo: UndoStack;
  kinds: () => Map<string, KindInfo>;
  notify: (m: string, o?: { kind?: 'error' | 'info' }) => void;
  confirm: (m: string) => Promise<boolean>;
  /** Write the session now. Every save waits for it, so after a crash the session is never older than the files, and it knows which new files the save was writing. */
  keepSession?: () => Promise<void>;
  /** Puts the files a Document refers to in the folder it is saved in (attachments.ts). */
  attachments?: { save(doc: string, data: Json, to: { folder: string; dir: string }): Promise<string[]>; clear(): void };
  /** Documents were replaced: editors showing the old ones should start again. */
  replaced: () => void;
}
/** What the session keeps of the Project. */
export interface SavedProject {
  folder?: string;
  /**
   * `to`: the new file a save is about to write for it. If the app dies, the file may be there or not.
   * `dir`: the folder a Document with no file yet goes in. `from`: the folder that still holds its attachments, until
   * Save As has copied them.
   */
  docs: Record<string, { path?: string; unsaved?: boolean; to?: string; dir?: string; from?: string }>;
  /** Files no Document has any more, removed at the next Save. */
  removed?: string[];
}

/** The files a folder walk skips: hidden ones and installed packages. */
const SKIP = (name: string) => name.startsWith('.') || name === 'node_modules';
const MAX_DEPTH = 8;
const MAX_ENTRIES = 5000;

export interface HostProject extends ProjectService {
  snapshot(): SavedProject;
  restore(s: SavedProject): void;
  saveAs(): Promise<boolean>;
  removed(): string[];
  /** Where a Document's attachments are: the folder it is in or will be saved in, then the one Save As takes it from. */
  homes(doc: string): { folder: string; dir: string }[];
  /** A new Document made from another goes in the same folder, where its attachments are. */
  beside(doc: string, other: string): void;
}

export function createProject(d: ProjectDeps): HostProject {
  let folderId: string | undefined;
  const paths = new Map<string, string>();
  const saved = new Map<string, { path: string; text: string }>();
  /** The folder a Document without a file goes in, if not the top one. */
  const dirs = new Map<string, string>();
  /** The folder on disk Save As takes a Document from, until it is saved in the new one. */
  const from = new Map<string, string>();
  const dirOf = (doc: string) => (paths.has(doc) ? parentPath(paths.get(doc)!) : (dirs.get(doc) ?? ''));
  /** New files a save is about to write. After a restart, with what was to be in them. */
  const moving = new Map<string, { path: string; text?: string }>();
  /** Files to remove that no Document has any more: a renamed one's old file, or a deleted one's. Kept until they are gone. */
  let leftover: string[] = [];
  /** Files whose Document was deleted (Undo can still bring it back, with its file). Save removes them. */
  const removed = () => [...new Set([...leftover, ...[...paths].filter(([id]) => !d.store.info(id) && saved.has(id)).map(([, p]) => p)])];
  const subs = new Set<() => void>();
  const emit = () => subs.forEach(f => f());
  d.store.onChange(e => (e.type === 'data' || e.type === 'documents') && emit());
  d.files.onChange(emit);

  /** The data as text, kept for as long as the data is: whether a Document is saved is asked for all of them at every change. */
  const texts = new WeakMap<object, string>();
  const textOf = (doc: string) => {
    const data = d.store.get(doc) ?? null;
    let text = typeof data === 'object' && data ? texts.get(data) : undefined;
    if (text === undefined) {
      text = JSON.stringify(data);
      if (typeof data === 'object' && data) texts.set(data, text);
    }
    return `${d.store.info(doc)?.name}\n${text}`;
  };
  const fileText = (doc: string) => docFileText(d.store.info(doc)!.kind, d.store.get(doc)!);
  const savable = () => {
    const kinds = d.kinds();
    return d.store.documents().filter(x => !kinds.get(x.kind)?.transient);
  };
  const extOf = (kind: string) => d.kinds().get(kind)?.extension;
  const unsaved = (doc: string) => saved.get(doc)?.text !== textOf(doc);
  const info = (): FolderInfo | undefined => (folderId ? d.files.folders().find(f => f.id === folderId) : undefined);
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  async function walk(folder: string) {
    // A kind that was renamed still reads its old files. They get the new extension at the next save.
    const kinds = [...d.kinds().values()].filter(k => !k.transient).flatMap(k => [k, ...(k.was ?? [])].flatMap(x => (x.extension ? [{ id: k.id, extension: x.extension }] : [])));
    const found: { path: string; kind: string; docName: string }[] = [];
    let seen = 0;
    const go = async (dir: string, depth: number): Promise<void> => {
      for (const e of await d.files.list(folder, dir)) {
        if (++seen > MAX_ENTRIES) return;
        if (SKIP(e.name)) continue;
        const p = joinPath(dir, e.name);
        if (e.kind === 'folder') {
          if (depth < MAX_DEPTH) await go(p, depth + 1);
        } else {
          const k = kindOfFile(e.name, kinds);
          if (k) found.push({ path: p, ...k });
        }
      }
    };
    await go('', 0);
    return found.sort((a, b) => a.path.localeCompare(b.path));
  }

  async function open(folder?: string): Promise<boolean> {
    d.store.flush();
    const changed = savable().filter(x => unsaved(x.id));
    if (changed.length && !(await d.confirm(`Open another folder and lose the unsaved changes to ${changed.map(x => `“${x.name}”`).join(', ')}?`))) return false;
    let f: FolderInfo | undefined;
    try {
      if (folder) {
        if (!(await d.files.reopen(folder))) return d.notify('Access was not allowed, so the folder stays closed.'), false;
        f = d.files.folders().find(x => x.id === folder);
      } else f = await d.files.pick({ write: true });
    } catch (e) {
      d.notify(message(e), { kind: 'error' });
      return false;
    }
    if (!f) return false;
    const problems: string[] = [];
    const loaded: { path: string; kind: string; name: string; data: Json }[] = [];
    try {
      const { id } = f;
      const read = async (file: { path: string; kind: string; docName: string }) => {
        try {
          const r = readDocFile(await d.files.read(id, file.path), file.kind, d.kinds().get(file.kind)?.was?.map(w => w.id));
          return 'error' in r ? `${file.path} was not opened: ${r.error}.` : { path: file.path, kind: file.kind, name: file.docName, data: r.data };
        } catch (e) {
          return `${file.path} could not be read: ${message(e)}`;
        }
      };
      for (const r of await eachOf(await walk(id), read)) typeof r === 'string' ? problems.push(r) : loaded.push(r);
    } catch (e) {
      d.notify(`“${f.name}” could not be read: ${message(e)}`, { kind: 'error' });
      return false;
    }
    // The old Project's Documents close, and with them every Undo step that could bring them back.
    d.store.together(() => savable().forEach(x => d.store.remove(x.id)));
    d.undo.clear();
    paths.clear();
    saved.clear();
    moving.clear();
    dirs.clear();
    from.clear();
    d.attachments?.clear();
    leftover = [];
    folderId = f.id;
    d.store.together(() => {
      for (const l of loaded) {
        const id = d.store.add({ kind: l.kind, name: l.name }, l.data);
        paths.set(id, l.path);
        saved.set(id, { path: l.path, text: textOf(id) });
      }
    });
    if (loaded[0]) d.store.setActive(d.store.documents().find(x => paths.get(x.id) === loaded[0]!.path)?.id);
    d.replaced();
    emit();
    for (const p of problems) d.notify(p, { kind: 'error' });
    d.notify(`Opened <b>${f.name}</b>: ${loaded.length === 1 ? '1 Document' : `${loaded.length} Documents`}.`);
    return true;
  }

  /** A Document is saved in `path` now. The file it had before is to be removed. */
  function took(id: string, path: string, text: string) {
    const own = saved.get(id)?.path;
    if (own && own !== path) leftover.push(own);
    paths.set(id, path);
    saved.set(id, { path, text });
    from.delete(id);
  }

  /** Whether an open Document is saved in this file, also where names that differ only in case are one file. */
  async function inUse(f: FolderInfo, path: string): Promise<boolean> {
    const same = [...paths].filter(([id, p]) => d.store.info(id) && foldName(p) === foldName(path)).map(([, p]) => p);
    if (!same.length || same.includes(path)) return same.length > 0;
    // Two files only if the folder lists both names.
    const names = new Set((await d.files.list(f.id, parentPath(path))).map(e => e.name));
    return !(names.has(baseOf(path)) && same.every(p => names.has(baseOf(p))));
  }

  /** A save the app died in may have written new files the session calls only planned: take those that are complete. */
  async function finishMoves(f: FolderInfo) {
    for (const [id, m] of [...moving]) {
      moving.delete(id);
      const doc = d.store.info(id);
      if (m.text === undefined || !doc) continue;
      const there = await d.files.read(f.id, m.path).catch(() => undefined);
      // Only if it holds what the app was writing: anything else is the user's.
      if (there === m.text) took(id, m.path, there === fileText(id) ? textOf(id) : '');
    }
  }

  /** Where each Document should go now. */
  async function plan(f: FolderInfo) {
    const items: SaveItem[] = savable()
      .filter(x => extOf(x.kind))
      .map(x => ({ id: x.id, name: x.name, ext: extOf(x.kind)!, text: textOf(x.id), ...(paths.has(x.id) || dirs.get(x.id) ? { path: paths.get(x.id) ?? joinPath(dirs.get(x.id)!, 'new') } : {}), ...(saved.has(x.id) ? { saved: saved.get(x.id)! } : {}) }));
    // What each folder holds now, so a new file never takes the name of one the app did not open.
    const listing = new Map<string, Set<string>>();
    for (const dir of new Set(items.map(it => parentPath(it.saved?.path ?? it.path ?? '')))) {
      try {
        listing.set(dir, new Set((await d.files.list(f.id, dir)).map(e => e.name)));
      } catch {
        listing.set(dir, new Set());
      }
    }
    return planSave(items, dir => listing.get(dir) ?? new Set());
  }

  /**
   * Save in rounds: say in the session what goes where, write the new files, then remove the old ones. Nearly always
   * one round does it; Documents that trade names need a second, once the names they leave are free.
   */
  async function writeAll(f: FolderInfo): Promise<boolean> {
    d.store.flush();
    const without = savable().filter(x => !extOf(x.kind));
    const gone = removed();
    await finishMoves(f);
    const written = new Set<string>();
    const failed: string[] = [];
    const missing = new Set<string>();
    for (let round = 0; round < 3 && !failed.length; round++) {
      const writes = await plan(f);
      if (round && !writes.length) break;
      for (const w of writes) if (w.path !== saved.get(w.id)?.path) moving.set(w.id, { path: w.path });
      await d.keepSession?.();
      for (const w of writes) {
        const doc = d.store.info(w.id);
        if (!doc) continue;
        try {
          const text = textOf(w.id);
          const file = fileText(w.id);
          // Its attachments first, so no file ever refers to one that is not there.
          for (const m of (await d.attachments?.save(w.id, d.store.get(w.id)!, { folder: f.id, dir: parentPath(w.path) })) ?? []) if (dirOf(w.id) !== parentPath(w.path) || from.has(w.id)) missing.add(m);
          await d.files.write(f.id, w.path, file);
          took(w.id, w.path, text);
          written.add(w.id);
        } catch (e) {
          failed.push(`“${doc.name}” was not saved: ${message(e)}`);
        }
      }
      moving.clear();
      // Old files go once the new ones are there. The app opened or wrote them, so they are its own to remove.
      leftover = removed();
      for (const [id] of [...paths]) {
        if (d.store.info(id)) continue;
        paths.delete(id);
        saved.delete(id);
      }
      for (const r of [...leftover]) {
        try {
          if (!(await inUse(f, r))) await d.files.remove(f.id, r);
          leftover = leftover.filter(x => x !== r);
        } catch (e) {
          failed.push(`${r} could not be removed: ${message(e)}`);
        }
      }
    }
    emit();
    for (const x of without) d.notify(`“${x.name}” was not saved: its kind of Document has no file type.`, { kind: 'error' });
    if (missing.size) d.notify(`Not found, so not copied: ${[...missing].join(', ')}.`, { kind: 'error' });
    if (failed.length) d.notify(`The save did not finish. ${failed.join(' ')}`, { kind: 'error' });
    else if (!written.size && !gone.length) d.notify('Nothing has changed since the last save.');
    else {
      const parts = [written.size && `saved ${written.size === 1 ? '1 Document' : `${written.size} Documents`}`, gone.length && `removed ${gone.length === 1 ? 'the file of 1 deleted Document' : `the files of ${gone.length} deleted Documents`}`].filter(Boolean).join(' and ');
      d.notify(`${parts[0]!.toUpperCase()}${parts.slice(1)} in <b>${f.name}</b>.`);
    }
    return !failed.length;
  }

  /** One save at a time: a second one waits, and then finds what the first one wrote. */
  let last: Promise<unknown> = Promise.resolve();
  function inTurn(f: FolderInfo): Promise<boolean> {
    const next = last.then(() => writeAll(f));
    last = next.catch(() => {});
    return next;
  }

  async function save(): Promise<boolean> {
    const f = info();
    if (!f) return saveAs();
    // Asked first, while the key press or click still counts as the user's.
    if (!(await d.files.allowWrite(f.id))) {
      d.notify(`Changing files in “${f.name}” was not allowed, so nothing was saved.`, { kind: 'error' });
      return false;
    }
    return inTurn(f);
  }

  async function saveAs(): Promise<boolean> {
    let f: FolderInfo | undefined;
    try {
      f = await d.files.pick({ write: true });
    } catch (e) {
      d.notify(message(e), { kind: 'error' });
      return false;
    }
    if (!f) return false;
    // Everything is new to that folder: keep each Document's place inside it, but own no file there yet.
    if (f.id !== folderId) {
      // Their attachments are still in the old folder, for those that are not on their way from one before it.
      if (folderId) for (const x of savable()) if (!from.has(x.id)) from.set(x.id, folderId);
      saved.clear();
      moving.clear();
      leftover = [];
    }
    folderId = f.id;
    return inTurn(f);
  }

  return {
    folder: info,
    pathOf: doc => paths.get(doc),
    docAt: path => [...paths].find(([, p]) => p === path)?.[0],
    unsaved,
    open,
    save,
    saveAs,
    onChange(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
    removed,
    homes: doc => [...(folderId ? [folderId] : []), ...(from.has(doc) ? [from.get(doc)!] : [])].map(folder => ({ folder, dir: dirOf(doc) })),
    beside: (doc, other) => void (dirOf(other) && dirs.set(doc, dirOf(other))),
    snapshot: () => ({
      ...(folderId ? { folder: folderId } : {}),
      ...(removed().length ? { removed: removed() } : {}),
      docs: Object.fromEntries(savable().map(x => [x.id, { ...(paths.has(x.id) ? { path: paths.get(x.id) } : {}), ...(unsaved(x.id) ? { unsaved: true } : {}), ...(moving.has(x.id) ? { to: moving.get(x.id)!.path } : {}), ...(!paths.has(x.id) && dirs.get(x.id) ? { dir: dirs.get(x.id) } : {}), ...(from.has(x.id) ? { from: from.get(x.id) } : {}) }])),
    }),
    /** After a restart: the Documents come from the session, so what was saved is taken to be what they hold now. */
    restore(s) {
      folderId = s.folder;
      leftover = Array.isArray(s.removed) ? s.removed.filter(p => typeof p === 'string') : [];
      for (const [id, x] of Object.entries(s.docs)) {
        if (!d.store.info(id)) continue;
        // The session was written just before the save, so it holds what the save was writing.
        if (x.to) moving.set(id, { path: x.to, text: fileText(id) });
        if (x.dir) dirs.set(id, x.dir);
        if (x.from) from.set(id, x.from);
        if (!x.path) continue;
        paths.set(id, x.path);
        // An unsaved one still owns its file; its text is unknown, so it never matches.
        saved.set(id, { path: x.path, text: x.unsaved ? '' : textOf(id) });
      }
      emit();
    },
  };
}
