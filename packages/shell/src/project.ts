/**
 * The Project (docs/PLAN.md §8.1, ADR-0006): the folder on disk the app has open. Each Document is a file in it,
 * named after the Document, with its kind's extension (`Scene.scene.json`); folders inside it are the user's own.
 * Opening a folder reads every file whose name ends with a known extension. Save writes each Document that changed
 * since it was opened or saved: a new one goes in the top folder, a renamed one moves to its new name in the same
 * folder. Files the app did not open are never written over.
 *
 * The first half is plain functions over names and text, so it can be tested alone; `createProject` puts them to
 * work with the files service and the Documents.
 */
import type { DataStore, KindInfo, UndoStack } from '@chimerikal/core';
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
export function readDocFile(text: string, kind: string): { data: Json } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: 'it is not a JSON file' };
  }
  const o = raw as Record<string, unknown> | null;
  if (!o || typeof o !== 'object' || Array.isArray(o) || o.format !== DOC_FORMAT || !('data' in o)) return { error: 'it is not a Document file' };
  if (typeof o.version !== 'number' || o.version > DOC_VERSION) return { error: 'it is from a newer version of the app' };
  if (o.kind !== kind) return { error: `its name says it is a ${kind}, but it holds a ${String(o.kind)}` };
  return { data: o.data as Json };
}

/** A name that every file system accepts: no slashes, colons and the like, no trailing dots or spaces. */
export function safeFileName(name: string): string {
  const s = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? `${s}_` : s || 'Untitled';
}

/** `Name.ext`, or `Name.001.ext`… if that is taken (names compared as Windows and macOS do, ignoring case). */
export function fileNameFor(name: string, ext: string, taken: Iterable<string>): string {
  const lower = new Set([...taken].map(t => t.toLowerCase()));
  const base = safeFileName(name);
  if (!lower.has(`${base}${ext}`.toLowerCase())) return `${base}${ext}`;
  const root = base.replace(/\.\d{3}$/, '');
  for (let n = 1; ; n++) {
    const f = `${root}.${String(n).padStart(3, '0')}${ext}`;
    if (!lower.has(f.toLowerCase())) return f;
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
export interface SavePlan {
  writes: { id: string; path: string }[];
  /** Old files of renamed Documents. */
  removes: string[];
}

/**
 * Where each Document goes, and what must be written. `taken(dir)` lists the names in a folder now. A Document
 * keeps its file unless it was renamed; a new name never takes a name already in its folder.
 */
export function planSave(items: SaveItem[], taken: (dir: string) => Set<string>): SavePlan {
  const plan: SavePlan = { writes: [], removes: [] };
  const used = new Map<string, Set<string>>();
  const inDir = (dir: string) => {
    let s = used.get(dir);
    if (!s) used.set(dir, (s = new Set(taken(dir))));
    return s;
  };
  // Saved Documents first, so a new one cannot take the name of a file that is staying.
  const order = [...items].sort((a, b) => Number(!a.saved) - Number(!b.saved));
  for (const it of order) {
    const own = it.saved?.path;
    const dir = parentPath(own ?? it.path ?? '');
    const names = inDir(dir);
    let path: string;
    if (own && baseOf(own) === `${safeFileName(it.name)}${it.ext}`) path = own;
    else {
      if (own) names.delete(baseOf(own));
      path = joinPath(dir, fileNameFor(it.name, it.ext, names));
    }
    names.add(baseOf(path));
    if (path !== own || it.text !== it.saved?.text) plan.writes.push({ id: it.id, path });
    if (own && path !== own) plan.removes.push(own);
  }
  return plan;
}

// ---- The service ----

export interface ProjectDeps {
  files: FilesService;
  store: DataStore;
  undo: UndoStack;
  kinds: () => Map<string, KindInfo>;
  notify: (m: string, o?: { kind?: 'error' | 'info' }) => void;
  confirm: (m: string) => boolean;
  /** Documents were replaced: editors showing the old ones should start again. */
  replaced: () => void;
}
/** What the session keeps of the Project. */
export interface SavedProject {
  folder?: string;
  docs: Record<string, { path?: string; unsaved?: boolean }>;
  /** Files of deleted Documents, removed at the next Save. */
  removed?: string[];
}

/** The files a folder walk skips: hidden ones and installed packages. */
const SKIP = (name: string) => name.startsWith('.') || name === 'node_modules';
const MAX_DEPTH = 8;
const MAX_ENTRIES = 5000;

export function createProject(d: ProjectDeps): ProjectService & { snapshot(): SavedProject; restore(s: SavedProject): void; saveAs(): Promise<boolean>; removed(): string[] } {
  let folderId: string | undefined;
  const paths = new Map<string, string>();
  const saved = new Map<string, { path: string; text: string }>();
  /** Files left by deleted Documents in an earlier session. */
  let leftover: string[] = [];
  /** Files whose Document was deleted (Undo can still bring it back, with its file). Save removes them. */
  const removed = () => [...leftover, ...[...paths].filter(([id]) => !d.store.info(id) && saved.has(id)).map(([, p]) => p)];
  const subs = new Set<() => void>();
  const emit = () => subs.forEach(f => f());
  d.store.onChange(e => (e.type === 'data' || e.type === 'documents') && emit());
  d.files.onChange(emit);

  const textOf = (doc: string) => `${d.store.info(doc)?.name}\n${JSON.stringify(d.store.get(doc) ?? null)}`;
  const savable = () => {
    const kinds = d.kinds();
    return d.store.documents().filter(x => !kinds.get(x.kind)?.transient);
  };
  const extOf = (kind: string) => d.kinds().get(kind)?.extension;
  const unsaved = (doc: string) => saved.get(doc)?.text !== textOf(doc);
  const info = (): FolderInfo | undefined => (folderId ? d.files.folders().find(f => f.id === folderId) : undefined);
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  async function walk(folder: string) {
    const kinds = [...d.kinds().values()].filter((k): k is KindInfo & { extension: string } => !!k.extension && !k.transient);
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
    const changed = savable().filter(x => unsaved(x.id));
    if (changed.length && !d.confirm(`Open another folder and lose the unsaved changes to ${changed.map(x => `“${x.name}”`).join(', ')}?`)) return false;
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
      for (const file of await walk(f.id)) {
        try {
          const r = readDocFile(await d.files.read(f.id, file.path), file.kind);
          if ('error' in r) problems.push(`${file.path} was not opened: ${r.error}.`);
          else loaded.push({ path: file.path, kind: file.kind, name: file.docName, data: r.data });
        } catch (e) {
          problems.push(`${file.path} could not be read: ${message(e)}`);
        }
      }
    } catch (e) {
      d.notify(`“${f.name}” could not be read: ${message(e)}`, { kind: 'error' });
      return false;
    }
    // The old Project's Documents close, and with them every Undo step that could bring them back.
    for (const x of savable()) d.store.remove(x.id);
    d.undo.clear();
    paths.clear();
    saved.clear();
    leftover = [];
    folderId = f.id;
    for (const l of loaded) {
      const id = d.store.add({ kind: l.kind, name: l.name }, l.data);
      paths.set(id, l.path);
      saved.set(id, { path: l.path, text: textOf(id) });
    }
    if (loaded[0]) d.store.setActive(d.store.documents().find(x => paths.get(x.id) === loaded[0]!.path)?.id);
    d.replaced();
    emit();
    for (const p of problems) d.notify(p, { kind: 'error' });
    d.notify(`Opened <b>${f.name}</b>: ${loaded.length === 1 ? '1 Document' : `${loaded.length} Documents`}.`);
    return true;
  }

  async function writeAll(f: FolderInfo): Promise<boolean> {
    const docs = savable();
    const without = docs.filter(x => !extOf(x.kind));
    const items: SaveItem[] = docs
      .filter(x => extOf(x.kind))
      .map(x => ({ id: x.id, name: x.name, ext: extOf(x.kind)!, text: textOf(x.id), ...(paths.has(x.id) ? { path: paths.get(x.id)! } : {}), ...(saved.has(x.id) ? { saved: saved.get(x.id)! } : {}) }));
    // What each folder holds now, so a new file never takes the name of one the app did not open.
    const listing = new Map<string, Set<string>>();
    for (const dir of new Set(items.map(it => parentPath(it.saved?.path ?? it.path ?? '')))) {
      try {
        listing.set(dir, new Set((await d.files.list(f.id, dir)).map(e => e.name)));
      } catch {
        listing.set(dir, new Set());
      }
    }
    const plan = planSave(items, dir => listing.get(dir) ?? new Set());
    const failed: string[] = [];
    for (const w of plan.writes) {
      const doc = d.store.info(w.id)!;
      try {
        const text = textOf(w.id);
        await d.files.write(f.id, w.path, docFileText(doc.kind, d.store.get(w.id)!));
        paths.set(w.id, w.path);
        saved.set(w.id, { path: w.path, text });
      } catch (e) {
        failed.push(`“${doc.name}”: ${message(e)}`);
      }
    }
    // Deleted Documents: their files go too. The app opened or wrote them, so they are its own to remove.
    const gone = removed();
    for (const [id] of [...paths]) {
      if (d.store.info(id)) continue;
      paths.delete(id);
      saved.delete(id);
    }
    leftover = [];
    for (const r of [...plan.removes, ...gone]) {
      // Only once the new file is written: a failed rename keeps the old file.
      if ([...paths.values()].includes(r)) continue;
      await d.files.remove(f.id, r).catch(e => {
        if (!/not ?found|could not be found/i.test(message(e))) failed.push(`${r} could not be removed: ${message(e)}`);
      });
    }
    emit();
    for (const x of without) d.notify(`“${x.name}” was not saved: its kind of Document has no file type.`, { kind: 'error' });
    if (failed.length) d.notify(`Some Documents were not saved. ${failed.join(' ')}`, { kind: 'error' });
    else if (!plan.writes.length && !gone.length) d.notify('Nothing has changed since the last save.');
    else {
      const parts = [plan.writes.length && `saved ${plan.writes.length === 1 ? '1 Document' : `${plan.writes.length} Documents`}`, gone.length && `removed ${gone.length === 1 ? 'the file of 1 deleted Document' : `the files of ${gone.length} deleted Documents`}`].filter(Boolean).join(' and ');
      d.notify(`${parts[0]!.toUpperCase()}${parts.slice(1)} in <b>${f.name}</b>.`);
    }
    return !failed.length;
  }

  async function save(): Promise<boolean> {
    const f = info();
    if (!f) return saveAs();
    // Asked first, while the key press or click still counts as the user's.
    if (!(await d.files.allowWrite(f.id))) {
      d.notify(`Changing files in “${f.name}” was not allowed, so nothing was saved.`, { kind: 'error' });
      return false;
    }
    return writeAll(f);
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
      saved.clear();
      leftover = [];
    }
    folderId = f.id;
    return writeAll(f);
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
    snapshot: () => ({
      ...(folderId ? { folder: folderId } : {}),
      ...(removed().length ? { removed: removed() } : {}),
      docs: Object.fromEntries(savable().map(x => [x.id, { ...(paths.has(x.id) ? { path: paths.get(x.id) } : {}), ...(unsaved(x.id) ? { unsaved: true } : {}) }])),
    }),
    /** After a restart: the Documents come from the session, so what was saved is taken to be what they hold now. */
    restore(s) {
      folderId = s.folder;
      leftover = Array.isArray(s.removed) ? s.removed.filter(p => typeof p === 'string') : [];
      for (const [id, x] of Object.entries(s.docs)) {
        if (!d.store.info(id) || !x.path) continue;
        paths.set(id, x.path);
        // An unsaved one still owns its file; its text is unknown, so it never matches.
        saved.set(id, { path: x.path, text: x.unsaved ? '' : textOf(id) });
      }
      emit();
    },
  };
}
