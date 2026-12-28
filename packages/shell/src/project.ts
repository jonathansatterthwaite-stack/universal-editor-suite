/**
 * The Project (docs/PLAN.md §8.1, ADR-0006): the folder on disk the app has open. Each Document is a file in it,
 * named after the Document, with its kind's extension (`Scene.scene.json`); folders inside it are the user's own.
 * Opening a folder reads every file whose name ends with a known extension. Save writes each Document that changed
 * since it was opened or saved: a new one goes in the top folder, a renamed one moves to its new name in the same
 * folder. Files the app did not open are never written over. docs/format.md says what is on disk, and in which order
 * a save changes it, so that a crash part-way loses nothing.
 *
 * What the user does to the folder itself (new folders, files and folders moved, renamed or deleted) waits for Save
 * too, as a list of changes (changes.ts). `paths` and `saved` say where a Document's file is on the disk; everything
 * Plugins see is where it will be.
 *
 * The file of a plain kind (the manifest's `plain`) is the text itself, so any text file can be one. Those are opened
 * one at a time, when the user asks (`openFile`), and go by their whole name: `data.csv`. What such a Document has that
 * its text has no place for (`beside`) is in a file of its own next to it, which goes wherever the other one goes.
 * The file of a plain kind that is `binary`, such as a PNG, is no text, but its kind turns it into one as it is read and
 * back as it is written: everything here compares and keeps the text.
 *
 * The first half is plain functions over names and text, so it can be tested alone; `createProject` puts them to
 * work with the files service and the Documents.
 */
import { eachOf, type DataStore, type KindInfo, type UndoStack } from '@chimerikal/core';
import type { FileStat, FilesService, FolderEntry, FolderInfo, Json, ProjectEntry, ProjectService } from '@chimerikal/plugin-api';
import { typeOfFile } from './attachments';
import { after, back, deletions, forward, inside, results, withChange, type FolderChange } from './changes';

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

/**
 * The ending that says what kind of file a name is for, such as `.md`; empty if there is none. Not every dot starts
 * one: “v1.2”, “J.Smith” and “.gitignore” have no ending.
 */
export const endingOf = (name: string) => /[^.\s](\.(?:[a-z][a-z0-9]{0,11}|[A-Z][A-Z0-9]{0,3}))$/.exec(name)?.[1] ?? '';

/** The text in a file, every character of it, or why it cannot be edited as text and saved back the same. */
export function readText(bytes: Uint8Array): { text: string } | { error: string } {
  const other = { error: 'it is not in the character set UTF-8, and saving it would change it' };
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return other;
  if (bytes.includes(0)) return { error: 'it is not a text file' };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return other;
  }
}
/** More than this in one text field is too slow to write in. */
const MOST_TEXT = 2 * 1024 * 1024;

/** The file beside a plain one, for what its text has no place for. */
export const VIEW = '.view.json';
const VIEW_FORMAT = 'chimerikal.view';
export const viewText = (data: Json) => `${JSON.stringify({ format: VIEW_FORMAT, version: DOC_VERSION, data }, null, 2)}\n`;
export function readView(text: string): { data: Json } | { error: string } {
  let o;
  try {
    o = JSON.parse(text) as Record<string, unknown> | null;
  } catch {
    /* said below */
  }
  if (!o || typeof o !== 'object' || o.format !== VIEW_FORMAT || !o.data || typeof o.data !== 'object' || Array.isArray(o.data)) return { error: 'it does not hold settings of this app' };
  if (typeof o.version !== 'number' || o.version > DOC_VERSION) return { error: 'it is from a newer version of the app' };
  return { data: o.data as Json };
}

/** A short number for a long text, to see later whether a file still holds it (cyrb53). */
export function hashOf(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

export interface SaveItem {
  id: string;
  /** Its name without the ending. */
  name: string;
  ext: string;
  /** For a plain file, its name as it was opened: it keeps that, whatever `name` and `ext` would make of it. */
  file?: string;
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
    const path = joinPath(dir, own && [it.file, `${safeFileName(it.name)}${it.ext}`].includes(baseOf(own)) ? baseOf(own) : fileNameFor(it.name, it.ext, names));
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
  /** Load the code of a kind: only that can make a file of data from before its files were plain text. */
  prepare?: (kind: string) => Promise<void>;
  /** Write the session now. Every save waits for it, so after a crash the session is never older than the files, and it knows which new files the save was writing. */
  keepSession?: () => Promise<void>;
  /** Puts the files a Document refers to in the folder it is saved in (attachments.ts). */
  attachments?: { save(doc: string, data: Json, to: { folder: string; dir: string }): Promise<string[]>; hold(data: Json, from: { folder: string; dir: string }): Promise<void>; clear(): void };
  /**
   * How to read a file that is for looking at, such as a 3D model, by its name. Undefined for any other. What it
   * gives becomes a Document that has no file of its own until the user changes it.
   */
  look?: (name: string) => { kind: string; read(folder: string, path: string): Promise<{ name: string; data: Json }> } | undefined;
  /** The kind of Document that a file becomes by its name, as Preferences say. `null`: none. */
  fileKind?: (name: string) => string | null;
  /** Documents were replaced: editors showing the old ones should start again. */
  replaced: () => void;
}
/** A Document made from a file to look at. `path`: that file on the disk, unless it is gone. `stamp`: its size and date when it was read. */
export interface Look { path?: string; stamp: string }
/** What the session keeps of the Project. */
export interface SavedProject {
  folder?: string;
  /** The folders opened as Projects, by id, the last one first. */
  recent?: string[];
  /**
   * `to`: the new file a save is about to write for it. If the app dies, the file may be there or not.
   * `dir`: the folder a Document with no file yet goes in. `from`: the folder that still holds its attachments, until
   * Save As has copied them, and `fromDir` where in it, if not where the Document is now. `seen`: what its file may
   * hold, as far as the app knows (`hashOf`). `view`: the same for the file beside it.
   */
  docs: Record<string, { path?: string; unsaved?: boolean; to?: string; dir?: string; from?: string; fromDir?: string; seen?: string[]; view?: string[]; look?: Look }>;
  /** What else is to be done in the folder at the next Save. */
  changes?: FolderChange[];
  /** Files no Document has any more, removed at the next Save. */
  removed?: string[];
}

/** The files a folder walk skips: hidden ones and installed packages. */
const SKIP = (name: string) => name.startsWith('.') || name === 'node_modules';
const MAX_DEPTH = 8;
const MAX_ENTRIES = 5000;

export interface HostProject extends Omit<ProjectService, 'opensIn'> {
  snapshot(): SavedProject;
  restore(s: SavedProject): void;
  saveAs(): Promise<boolean>;
  /** Close this Project and go on with an empty one. False if the user would rather keep it. */
  start(): Promise<boolean>;
  forgetRecent(): void;
  /** Open one file of the folder as a Document, which is returned: a text file, or a Document that was not open yet. Says why if it cannot be. */
  openFile(path: string, as?: string): Promise<string | undefined>;
  /** Close Documents that can be opened again from their files, as one Undo step. Asks first if changes would be lost. */
  closeDocs(docs: string[]): boolean | Promise<boolean>;
  canClose(doc: string): boolean;
  /** Take back that something is to be deleted at the next Save, as one Undo step. */
  keepEntry(path: string): boolean;
  /** Read the plain files again that another program changed, but for those with changes here. */
  readAgain(): Promise<void>;
  /** The name a Document would get: that of a plain file keeps its ending if the new one has none. */
  nameFor(doc: string, name: string): string;
  /** The name its file has after the next Save, but for a number if that is taken. */
  fileName(doc: string): string | undefined;
  removed(): string[];
  /** Whether Save has something to do. */
  pending(): boolean;
  /** Let kinds whose code arrived fill in the Documents that are there. What was saved still is: the user changed nothing. */
  settling(f: () => void): void;
  /** Put a Document that has no file yet in a folder of the Project. */
  place(doc: string, dir: string): void;
  /** The user's changes to the folder, each one Undo step. They say so and change nothing if that cannot be done. */
  newFolder(path: string): string | false;
  renameEntry(path: string, name: string): boolean;
  moveEntries(o: { paths?: string[]; docs?: string[]; to: string }): boolean;
  deleteEntries(o: { paths?: string[]; docs?: string[] }): boolean;
  /** Where a Document's attachments are: the folder it is in or will be saved in, then the one Save As takes it from. */
  homes(doc: string): { folder: string; dir: string }[];
  /** A new Document made from another goes in the same folder, where its attachments are. */
  beside(doc: string, other: string): void;
}

export function createProject(d: ProjectDeps): HostProject {
  let folderId: string | undefined;
  /** The folders opened as Projects, the last one first. Not known from a session before there was a list. */
  let recent: string[] | undefined;
  const RECENT = 10;
  const used = (id: string) => {
    folderId = id;
    recent = [id, ...(recent ?? d.files.folders().map(f => f.id)).filter(x => x !== id)].slice(0, RECENT + 1);
  };
  const paths = new Map<string, string>();
  const saved = new Map<string, { path: string; text: string }>();
  /** What each file held when the app last read or wrote it (`hashOf`), and what a save the app died in may have put there since. */
  const seen = new Map<string, string[]>();
  /** The same for the file beside a plain one, for those that have one. */
  const views = new Map<string, string[]>();
  /** New files this app began to write: what is beside one of them is its own, whether or not that one got there. */
  const begun = new Set<string>();
  /** The folder a Document without a file goes in, if not the top one. */
  const dirs = new Map<string, string>();
  /** Where Save As takes a Document's attachments from, until it is saved in the new folder. */
  const from = new Map<string, { folder: string; dir: string }>();
  /**
   * Documents made from a file to look at, and what they held then. The file is the user's: it is never in `paths` or
   * `saved`, so no save writes or removes it. Until the Document is changed there is nothing to save. After that it is
   * a new Document like any other.
   */
  const looks = new Map<string, Look & { text: string }>();
  const looking = (doc: string) => !paths.has(doc) && looks.get(doc)?.text === textOf(doc);
  /** The file a Document only shows, where that is for the user. */
  const looksAt = (doc: string) => {
    const at = looks.get(doc)?.path;
    return at !== undefined && d.store.info(doc) && looking(doc) ? forward(changes, at) : undefined;
  };
  /** Documents that are gone because the user closed them, or wants to keep their files: those stay. Undo can bring them back. */
  const closed = new Set<string>();
  /** The size and date a file had when it was last found to hold what `seen` says: while it has them, it need not be read. */
  const stamps = new Map<string, string>();
  /** What the user did to the folder since the last save. */
  let changes: FolderChange[] = [];
  /** Counts what saves did: an Undo step from before one cannot just put the list back as it was. */
  let epoch = 0;
  const step = () => (epoch++, revision++);
  /** Where a Document is for the user, and the folder on the disk it is in or would be in now. */
  const placeOf = (doc: string) => (paths.has(doc) ? forward(changes, paths.get(doc)!) : undefined);
  const dirOf = (doc: string) => {
    const p = placeOf(doc) ?? looksAt(doc);
    return p === undefined ? (dirs.get(doc) ?? '') : parentPath(p);
  };
  const diskDir = (doc: string) => (paths.has(doc) ? parentPath(paths.get(doc)!) : (back(changes, dirs.get(doc) ?? '') ?? ''));
  /** New files a save is about to write. After a restart, with what was to be in them. */
  const moving = new Map<string, { path: string; text?: string }>();
  /** Files to remove that no Document has any more: a renamed one's old file, or a deleted one's. Kept until they are gone. */
  let leftover: string[] = [];
  /** Files whose Document was deleted (Undo can still bring it back, with its file). Save removes them. */
  const removed = () => [...new Set([...leftover, ...[...paths].filter(([id]) => !d.store.info(id) && saved.has(id) && !closed.has(id)).map(([, p]) => p)])];
  const subs = new Set<() => void>();
  /** The open Documents by where they are, worked out again after a change. */
  let byPlace: Map<string, string> | undefined;
  const docsByPlace = () => (byPlace ??= new Map(d.store.documents().flatMap(x => { const p = placeOf(x.id); return p === undefined ? [] : [[p, x.id] as const]; })));
  const emit = () => {
    byPlace = undefined;
    subs.forEach(f => f());
  };
  let revision = 0;
  d.store.onChange(e => {
    if (e.type === 'documents') revision++;
    if (e.type === 'data' || e.type === 'documents') emit();
  });
  d.files.onChange(emit);

  /** The data as text, kept for as long as the data is: whether a Document is saved is asked for all of them at every change. */
  const texts = new WeakMap<object, string>();
  const textOf = (doc: string) => {
    const data = d.store.get(doc) ?? null;
    let text = typeof data === 'object' && data ? texts.get(data) : undefined;
    if (text === undefined) {
      text = isPlain(doc) && typeof plainText(data) === 'string' ? `${plainText(data)}\n${viewOf(doc) ?? ''}` : JSON.stringify(data);
      if (typeof data === 'object' && data) texts.set(data, text);
    }
    return `${d.store.info(doc)?.name}\n${text}`;
  };
  const isPlain = (doc: string) => !!d.kinds().get(d.store.info(doc)?.kind ?? '')?.plain;
  const plainText = (data: Json | undefined) => (data && typeof data === 'object' && !Array.isArray(data) && typeof data.text === 'string' ? data.text : undefined);
  /** What is in a Document's file. Undefined for a plain one whose text is not made yet. */
  const fileText = (doc: string) => {
    const data = d.store.get(doc)!;
    return isPlain(doc) ? plainText(data) : docFileText(d.store.info(doc)!.kind, data);
  };
  /** What is in the file beside it, if it needs one. */
  const viewOf = (doc: string): string | undefined => {
    const data = isPlain(doc) ? d.store.get(doc) : undefined;
    const b = data && typeof data === 'object' && !Array.isArray(data) ? data.beside : undefined;
    return b && typeof b === 'object' && Object.keys(b).length ? viewText(b) : undefined;
  };
  const savable = () => {
    const kinds = d.kinds();
    return d.store.documents().filter(x => !kinds.get(x.kind)?.transient);
  };
  const extOf = (kind: string) => d.kinds().get(kind)?.extension;
  /** The endings of Document files. A kind that was renamed still reads its old files: they get the new ending at the next save. */
  const docEndings = () =>
    [...d.kinds().values()].filter(k => !k.transient).flatMap(k => [...(k.plain ? [] : [k]), ...(k.was ?? [])].flatMap(x => (x.extension ? [{ id: k.id, extension: x.extension }] : [])));
  /** What the file of a Document is called: for a plain one, the ending in its name, else the one its file has, else that of the kind. */
  function fileOf(doc: string): { name: string; ext: string; file?: string } | undefined {
    const { kind, name } = d.store.info(doc)!;
    const ext = extOf(kind);
    if (!ext) return undefined;
    if (!isPlain(doc)) return { name, ext };
    const isDoc = (n: string) => !!kindOfFile(n, docEndings());
    const own = isDoc(name) ? '' : endingOf(name);
    if (own) return { name: name.slice(0, -own.length), ext: own, file: name };
    const now = baseOf(paths.get(doc) ?? '');
    return { name, ext: now && !isDoc(now) ? endingOf(now) : ext, file: name };
  }
  /** The ending of a name that a Document's file has now, to put a number before it. */
  const endingIn = (doc: string | undefined, name: string) => (doc && d.store.info(doc) && !isPlain(doc) ? (extOf(d.store.info(doc)!.kind) ?? '') : endingOf(name));
  /** How the files of a kind become text and are written again, for one whose files are not text themselves. */
  async function codecOf(kind: string) {
    if (!d.kinds().get(kind)?.binary) return undefined;
    if (!d.kinds().get(kind)!.file) await d.prepare?.(kind);
    const codec = d.kinds().get(kind)?.file;
    if (!codec) throw new Error('the plugin for it is not loaded');
    return codec;
  }
  /** The text in a file exactly as it is, or what its kind reads it as. */
  async function readPlain(folder: string, path: string, kind: string): Promise<string> {
    const codec = await codecOf(kind), bytes = new Uint8Array(await (await d.files.readBlob(folder, path)).arrayBuffer());
    if (codec) return codec.read(bytes);
    const r = readText(bytes);
    if ('error' in r) throw new Error(r.error);
    return r.text;
  }
  /** What is beside a plain file. Nothing there is no error. */
  async function readBeside(folder: string, path: string): Promise<{ data: Json; text: string } | undefined> {
    const text = await d.files.read(folder, path + VIEW).catch(() => undefined);
    if (text === undefined) return undefined;
    const r = readView(text);
    if ('data' in r) return { ...r, text };
    d.notify(`The settings of “${baseOf(path)}” were left out. They are in “${baseOf(path)}${VIEW}”, and ${r.error}.`, { kind: 'error' });
    return undefined;
  }
  /** The text in a Document's file, as the app compares it. */
  const readOwn = (doc: string, folder: string, path: string) => (isPlain(doc) ? readPlain(folder, path, d.store.info(doc)!.kind) : d.files.read(folder, path));
  const unsaved = (doc: string) => saved.get(doc)?.text !== textOf(doc) && !looking(doc);
  const info = (): FolderInfo | undefined => (folderId ? d.files.folders().find(f => f.id === folderId) : undefined);
  const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

  async function walk(folder: string) {
    const kinds = docEndings();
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

  async function readDoc(folder: string, path: string, kind: string): Promise<{ data: Json; seen: string } | { error: string }> {
    const text = await d.files.read(folder, path);
    const r = readDocFile(text, kind, d.kinds().get(kind)?.was?.map(w => w.id));
    return 'error' in r ? r : { ...r, seen: hashOf(text) };
  }
  /** Add a Document that was read from `path`. Not an Undo step: nothing was changed. */
  function add(l: { path: string; kind: string; name: string; data: Json; seen: string; view?: string }, was?: string): string {
    // One that was closed is the same Document again. There are Undo steps about it, so this has to be one too.
    const id = was === undefined ? d.store.add({ kind: l.kind, name: l.name }, l.data) : d.undo.together(`Open ${nameThem([l.name])}`, () => {
      flip([was], false);
      return d.store.create({ id: was, kind: l.kind, name: l.name }, l.data);
    });
    paths.set(id, l.path);
    saved.set(id, { path: l.path, text: textOf(id) });
    seen.set(id, [l.seen]);
    if (l.view !== undefined) views.set(id, [l.view]);
    return id;
  }

  /** Whether this Project may close: the user is asked if that loses anything. */
  async function mayClose(to: string): Promise<boolean> {
    d.store.flush();
    const changed = savable().filter(x => unsaved(x.id));
    const lost = [changed.length && `the unsaved changes to ${changed.map(x => `“${x.name}”`).join(', ')}`, changes.length && 'what you moved, renamed, made or deleted in this folder since the last save'].filter(Boolean);
    return !lost.length || d.confirm(`${to} and lose ${lost.join(', and ')}?`);
  }
  /** The Documents of this Project close, and with them every Undo step that could bring them back. */
  function close() {
    d.store.together(() => savable().forEach(x => d.store.remove(x.id)));
    d.undo.clear();
    paths.clear();
    saved.clear();
    seen.clear();
    views.clear();
    begun.clear();
    moving.clear();
    dirs.clear();
    from.clear();
    looks.clear();
    closed.clear();
    stamps.clear();
    d.attachments?.clear();
    leftover = [];
    changes = [];
    known.clear();
    step();
    folderId = undefined;
  }
  /** Say of Documents that they are closed, or not any more, as part of an Undo step. */
  function flip(ids: string[], on: boolean) {
    const go = (to: boolean) => ids.forEach(id => (to ? closed.add(id) : closed.delete(id)));
    go(on);
    d.undo.push({ label: 'Close', undo: () => go(!on), redo: () => go(on) });
  }
  const canClose = (doc: string) => !!d.store.info(doc) && (saved.has(doc) || looking(doc));
  function closeDocs(ids: string[]): boolean | Promise<boolean> {
    d.store.flush();
    const docs = [...new Set(ids)].filter(id => d.store.info(id)), not = docs.find(id => !canClose(id));
    if (!docs.length) return false;
    if (not) return refuse(`“${d.store.info(not)!.name}” has no file yet. Save it first, or delete it.`);
    const label = `Close ${nameThem(docs.map(id => d.store.info(id)!.name))}`;
    const go = () => {
      d.undo.together(label, () => {
        flip(docs, true);
        d.store.together(() => docs.forEach(id => d.store.delete(id)));
      });
      return true;
    };
    const lost = docs.filter(unsaved);
    return lost.length ? d.confirm(`${label} and lose the changes that are not saved${docs.length > lost.length ? ` in ${lost.map(id => `“${d.store.info(id)!.name}”`).join(', ')}` : ''}?`).then(ok => ok && go()) : go();
  }
  /** An empty Project, with no folder until it is saved. */
  async function start(): Promise<boolean> {
    if (!(await mayClose('Start a new Project'))) return false;
    close();
    d.replaced();
    emit();
    return true;
  }

  async function open(folder?: string): Promise<boolean> {
    if (!(await mayClose('Open another folder'))) return false;
    let f: FolderInfo | undefined;
    try {
      if (folder) {
        const ok = await d.files.reopen(folder);
        f = d.files.folders().find(x => x.id === folder);
        if (!ok) return d.notify(`${f ? `“${f.name}”` : 'That folder'} was not opened: it is not there any more, or access was not allowed.`, { kind: 'error' }), false;
      } else f = await d.files.pick({ write: true });
    } catch (e) {
      d.notify(message(e), { kind: 'error' });
      return false;
    }
    if (!f) return false;
    const problems: string[] = [];
    const loaded: { path: string; kind: string; name: string; data: Json; seen: string }[] = [];
    try {
      const { id } = f;
      const read = async (file: { path: string; kind: string; docName: string }) => {
        try {
          const r = await readDoc(id, file.path, file.kind);
          return 'error' in r ? `${file.path} was not opened: ${r.error}.` : { path: file.path, kind: file.kind, name: file.docName, ...r };
        } catch (e) {
          return `${file.path} could not be read: ${message(e)}`;
        }
      };
      const found = await walk(id);
      for (const k of new Set(found.map(x => x.kind))) if (d.kinds().get(k)?.plain) await d.prepare?.(k);
      for (const r of await eachOf(found, read)) typeof r === 'string' ? problems.push(r) : loaded.push(r);
    } catch (e) {
      d.notify(`“${f.name}” could not be read: ${message(e)}`, { kind: 'error' });
      return false;
    }
    close();
    used(f.id);
    d.store.together(() => {
      loaded.forEach(l => add(l));
    });
    if (loaded[0]) d.store.setActive(d.store.documents().find(x => paths.get(x.id) === loaded[0]!.path)?.id);
    d.replaced();
    emit();
    for (const p of problems) d.notify(p, { kind: 'error' });
    d.notify(`Opened <b>${f.name}</b>: ${loaded.length === 1 ? '1 Document' : `${loaded.length} Documents`}.`);
    return true;
  }

  /** A Document is saved in `path` now. The file it had before is to be removed. */
  function took(id: string, path: string, text: string, file: string) {
    stamps.delete(id);
    const own = saved.get(id)?.path;
    if (own && own !== path) leftover.push(own);
    paths.set(id, path);
    saved.set(id, { path, text });
    seen.set(id, [hashOf(file)]);
    const view = viewOf(id);
    view === undefined ? views.delete(id) : views.set(id, [hashOf(view)]);
    from.delete(id);
    looks.delete(id);
    step();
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
      const there = await readOwn(id, f.id, m.path).catch(() => undefined);
      // Only if it holds what the app was writing: anything else is the user's.
      if (there === m.text) took(id, m.path, there === fileText(id) ? textOf(id) : '', there);
    }
  }

  /** Where each Document should go now. */
  async function plan(f: FolderInfo) {
    const items: SaveItem[] = savable()
      .filter(x => extOf(x.kind) && !looking(x.id))
      .map(x => ({ id: x.id, ...fileOf(x.id)!, text: textOf(x.id), ...(paths.has(x.id) || dirs.get(x.id) ? { path: paths.get(x.id) ?? joinPath(diskDir(x.id), 'new') } : {}), ...(saved.has(x.id) ? { saved: saved.get(x.id)! } : {}) }))
      // Its folder is not on the disk yet, because something before that went wrong: it waits for the next save.
      .filter(x => paths.has(x.id) || !dirs.get(x.id) || back(changes, dirs.get(x.id)!) !== undefined);
    // What each folder holds now, so a new file never takes the name of one the app did not open.
    const listing = new Map<string, Set<string>>();
    for (const dir of new Set(items.map(it => parentPath(it.saved?.path ?? it.path ?? '')))) {
      try {
        const names = (await d.files.list(f.id, dir)).map(e => e.name);
        // Beside a file that is gone: what takes its name would get those settings.
        const left = names.filter(n => n.endsWith(VIEW)).map(n => n.slice(0, -VIEW.length)).filter(n => !begun.has(joinPath(dir, n)));
        listing.set(dir, new Set([...names, ...left]));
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
    // The app can bring back its own Documents, but not these.
    const lost = deletions(changes);
    if (lost.length && !(await d.confirm(`Saving deletes ${lost.map(x => (x.kind === 'folder' ? `the folder “${x.path}” with everything in it` : `“${x.path}”`)).join(', ')} from “${f.name}” for good. Delete and save?`))) {
      d.notify('Nothing was saved. Undo brings back what you deleted.');
      return false;
    }
    for (const k of new Set(savable().filter(x => fileText(x.id) === undefined).map(x => x.kind))) await d.prepare?.(k);
    await finishMoves(f);
    const written = new Set<string>();
    const failed: string[] = [];
    const rearranged = await carryOut(f, failed);
    const trouble = failed.length;
    const missing = new Set<string>();
    /** Left as they are, because the user said so: another program changed their files. */
    const left = new Map<string, string>();
    for (let round = 0; round < 3 && failed.length === trouble; round++) {
      let writes = await plan(f);
      if (!round) {
        const changed = (await eachOf(writes, async w => ((await changedSince(f, w.id)) ? w.id : undefined))).filter(x => x !== undefined);
        const names = changed.map(id => `“${baseOf(saved.get(id)!.path)}”`).join(', ');
        if (changed.length && !(await d.confirm(`Another program changed ${names} since ${changed.length === 1 ? 'it was' : 'they were'} read here. Saving writes over what it did. Save what you have here?`))) for (const id of changed) left.set(id, baseOf(saved.get(id)!.path));
      }
      writes = writes.filter(w => !left.has(w.id));
      if (round && !writes.length) break;
      for (const w of writes) if (w.path !== saved.get(w.id)?.path) moving.set(w.id, { path: w.path }), begun.add(w.path);
      await d.keepSession?.();
      for (const w of writes) {
        const doc = d.store.info(w.id);
        if (!doc) continue;
        try {
          const text = textOf(w.id);
          const file = fileText(w.id), view = viewOf(w.id), there = w.path === saved.get(w.id)?.path;
          if (file === undefined) throw new Error('the plugin for it is not loaded.');
          // Its attachments first, so no file ever refers to one that is not there.
          for (const m of (await d.attachments?.save(w.id, d.store.get(w.id)!, { folder: f.id, dir: parentPath(w.path) })) ?? []) if (diskDir(w.id) !== parentPath(w.path) || from.has(w.id)) missing.add(m);
          // What is beside it too: settings for what is not in the file yet do no harm.
          if (view !== undefined && !(there && views.get(w.id)?.at(-1) === hashOf(view))) await d.files.write(f.id, w.path + VIEW, view);
          const codec = await codecOf(doc.kind);
          await d.files.write(f.id, w.path, codec ? new Blob([(await codec.write(file)) as Uint8Array<ArrayBuffer>], { type: typeOfFile(w.path) }) : file);
          // Not those of what had this name before, either.
          if (view === undefined && (views.has(w.id) || (!there && isPlain(w.id)))) await d.files.remove(f.id, w.path + VIEW);
          took(w.id, w.path, text, file);
          written.add(w.id);
        } catch (e) {
          failed.push(`“${doc.name}” was not saved: ${message(e)}`);
        }
      }
      moving.clear();
      // Old files go once the new ones are there. The app opened or wrote them, so they are its own to remove.
      leftover = removed();
      for (const [id] of [...paths]) {
        if (d.store.info(id) || closed.has(id)) continue;
        lose(id);
      }
      for (const r of [...leftover]) {
        try {
          if (!(await inUse(f, r))) {
            await d.files.remove(f.id, r);
            await d.files.remove(f.id, r + VIEW);
          }
          leftover = leftover.filter(x => x !== r);
          revision++;
        } catch (e) {
          failed.push(`${r} could not be removed: ${message(e)}`);
        }
      }
    }
    emit();
    if (left.size) failed.push(`${[...left.values()].map(x => `“${x}”`).join(', ')} stayed as another program left ${left.size === 1 ? 'it' : 'them'}. To keep yours too, duplicate it here and save.`);
    for (const x of without) d.notify(`“${x.name}” was not saved: its kind of Document has no file type.`, { kind: 'error' });
    if (missing.size) d.notify(`Not found, so not copied: ${[...missing].join(', ')}.`, { kind: 'error' });
    if (failed.length) d.notify(`The save did not finish. ${failed.join(' ')}`, { kind: 'error' });
    else if (!written.size && !gone.length && !rearranged) d.notify('Nothing has changed since the last save.');
    else if (!written.size && !gone.length) d.notify(`Saved what you changed in <b>${f.name}</b>.`);
    else {
      const parts = [written.size && `saved ${written.size === 1 ? '1 Document' : `${written.size} Documents`}`, gone.length && `removed ${gone.length === 1 ? 'the file of 1 deleted Document' : `the files of ${gone.length} deleted Documents`}`].filter(Boolean).join(' and ');
      d.notify(`${parts[0]!.toUpperCase()}${parts.slice(1)} in <b>${f.name}</b>.`);
    }
    return !failed.length;
  }

  /** Whether a Document's file holds something else than the app read or wrote there, and than it would write now. */
  async function changedSince(f: FolderInfo, doc: string): Promise<boolean> {
    const own = saved.get(doc)?.path, was = seen.get(doc);
    if (own === undefined || !was || !d.store.info(doc)) return false;
    const other = (there: string | undefined, was: string[], now: string | undefined) => there !== undefined && !was.includes(hashOf(there)) && there !== now;
    if (other(await readOwn(doc, f.id, own).catch(() => undefined), was, fileText(doc))) return true;
    return views.has(doc) && other(await d.files.read(f.id, own + VIEW).catch(() => undefined), views.get(doc)!, viewOf(doc));
  }

  async function readAgain(): Promise<void> {
    const f = info();
    if (!f?.ready) return;
    const now = last.then(async () => {
      const names: string[] = [];
      for (const { id, name } of savable()) {
        const path = saved.get(id)?.path;
        if (path === undefined || unsaved(id) || folderId !== f.id) continue;
        // Its size and date first: every Document of the folder is open, and most of their files are as they were.
        const stamp = await stampsOf(f.id, path);
        if (stamp === undefined || stamp === stamps.get(id)) continue;
        if (!(await changedSince(f, id).catch(() => true))) {
          if (saved.get(id)?.path === path) stamps.set(id, stamp);
          continue;
        }
        if (!isPlain(id)) {
          // A file that cannot be read now is left for Save to ask about: it may be half written.
          const { kind } = d.store.info(id)!, r = await readDoc(f.id, path, kind).catch(() => undefined);
          if (!r || 'error' in r || saved.get(id)?.path !== path || !d.store.info(id) || unsaved(id)) continue;
          d.store.reload(id, r.data);
          saved.set(id, { path, text: textOf(id) });
          seen.set(id, [r.seen]);
          stamps.set(id, stamp);
          names.push(name);
          continue;
        }
        const text = await readOwn(id, f.id, path).catch(() => undefined);
        const view = text === undefined ? undefined : await readBeside(f.id, path);
        if (text === undefined || !d.store.info(id) || unsaved(id)) continue;
        const { beside: _, ...data } = d.store.get(id) as { [k: string]: Json };
        d.store.reload(id, { ...data, text, ...(view ? { beside: view.data } : {}) });
        saved.set(id, { path, text: textOf(id) });
        seen.set(id, [hashOf(text)]);
        stamps.set(id, stamp);
        view ? views.set(id, [hashOf(view.text)]) : views.delete(id);
        names.push(name);
      }
      for (const id of [...looks.keys()]) if (folderId === f.id && (await lookAgain(id).catch(() => false))) names.push(baseOf(looks.get(id)!.path!));
      if (!names.length) return;
      emit();
      d.notify(`Read again, since another program changed ${names.length === 1 ? 'it' : 'them'}: ${names.map(n => `“${n}”`).join(', ')}.`);
    });
    last = now.catch(() => {});
    return now;
  }

  const stampOf = async (folder: string, path: string) => (s => `${s.size}:${s.modified}`)(await d.files.stat(folder, path));
  /** The same of a Document's file, and of the one beside it. Undefined if it is not there. */
  const stampsOf = async (folder: string, path: string) => {
    const own = await stampOf(folder, path).catch(() => undefined);
    return own && `${own}|${await stampOf(folder, path + VIEW).catch(() => '')}`;
  };
  /** Read a file that is looked at again if it changed, unless the user changed the Document. Says whether it did. */
  async function lookAgain(id: string): Promise<boolean> {
    const l = looks.get(id), folder = folderId;
    if (!l?.path || !folder || !d.store.info(id) || !looking(id)) return false;
    const { path } = l, stamp = await stampOf(folder, path);
    if (stamp === l.stamp) return false;
    const r = await d.look?.(baseOf(path))?.read(folder, path);
    if (!r || folder !== folderId || looks.get(id) !== l || !d.store.info(id) || !looking(id)) return false;
    d.store.reload(id, r.data);
    looks.set(id, { path, stamp, text: textOf(id) });
    return true;
  }
  const opening = new Map<string, Promise<string | undefined>>();
  /** The kinds of Document a file can be opened as, the usual one first: one to look at it, and one to edit it as text. */
  function opensAs(path: string): string[] {
    const name = baseOf(path), ofDoc = kindOfFile(name, docEndings());
    if (ofDoc) return [ofDoc.kind];
    const plain = [...d.kinds().values()].filter(k => k.plain);
    const own = d.fileKind?.(name);
    if (own === null) return [];
    const kind = kindOfFile(name, plain.flatMap(k => [k.extension!, ...(k.opens ?? []).filter(e => e !== '*')].map(extension => ({ id: k.id, extension }))))?.kind ?? plain.find(k => k.opens?.includes('*'))?.id;
    return [...new Set([own, d.look?.(name)?.kind, kind])].filter(k => k !== undefined);
  }
  function openFile(path: string, as?: string): Promise<string | undefined> {
    const doc = docsByPlace().get(path);
    if (doc && (as === undefined || d.store.info(doc)!.kind === as)) return Promise.resolve(doc);
    const shown = [...looks.keys()].find(id => looksAt(id) === path);
    if (shown && (as === undefined || d.store.info(shown)!.kind === as)) return lookAgain(shown).then(() => shown, () => shown);
    // A second double-click while it is still being read means the same Document.
    const key = `${as ?? ''}:${path}`, going = opening.get(key) ?? readIn(path, as).finally(() => opening.delete(key));
    opening.set(key, going);
    return going;
  }
  async function readIn(path: string, as?: string): Promise<string | undefined> {
    const no = (m: string) => (d.notify(m, { kind: 'error' }), undefined);
    if (!isOpen()) return undefined;
    const at = back(changes, path), name = baseOf(path), folder = folderId!;
    if (kindAt(path) !== 'file' || at === undefined) return no(unseen(path));
    const ofDoc = kindOfFile(name, docEndings());
    const kinds = opensAs(path), kind = as ?? kinds[0];
    if (!kind || !kinds.includes(kind)) return no(`No editor here opens “${name}”. Preferences › File Types says which editor opens which files.`);
    const look = ofDoc ? undefined : d.look?.(name);
    if (look && look.kind === kind)
      try {
        const stamp = await stampOf(folder, at), r = await look.read(folder, at);
        if (folder !== folderId || back(changes, path) !== at) return no(`“${name}” is not where it was. Try again.`);
        const id = d.store.add({ kind, name: r.name }, r.data);
        if (parentPath(path)) dirs.set(id, parentPath(path));
        looks.set(id, { path: at, stamp, text: textOf(id) });
        revision++;
        emit();
        return id;
      } catch (e) {
        return no(`“${name}” cannot be opened: ${message(e)}${/[.!?]$/.test(message(e)) ? '' : '.'}`);
      }
    let made: Parameters<typeof add>[0];
    try {
      if (d.kinds().get(kind)?.plain) await d.prepare?.(kind);
      if (ofDoc) {
        const r = await readDoc(folder, at, ofDoc.kind);
        if ('error' in r) return no(`“${name}” cannot be opened: ${r.error}.`);
        made = { path: at, kind: ofDoc.kind, name: ofDoc.docName, ...r };
      } else {
        const { size } = await d.files.stat(folder, at);
        // One that is no text has a limit of its own, by what is in it.
        if (size > MOST_TEXT && !d.kinds().get(kind)?.binary) return no(`“${name}” is too big to edit here: it is ${(size / 1024 / 1024).toFixed(1)} MB, and ${MOST_TEXT / 1024 / 1024} MB is the most.`);
        const text = await readPlain(folder, at, kind), view = await readBeside(folder, at);
        made = { path: at, kind, name, data: { text, ...(view ? { beside: view.data } : {}) }, seen: hashOf(text), ...(view ? { view: hashOf(view.text) } : {}) };
      }
    } catch (e) {
      return no(`“${name}” cannot be opened: ${message(e)}.`);
    }
    // Moved, deleted or saved while it was being read.
    if (folder !== folderId || back(changes, path) !== at) return no(`“${name}” is not where it was. Try again.`);
    const was = [...paths].find(([id, p]) => p === at && closed.has(id) && !d.store.info(id))?.[0];
    const id = d.store.together(() => add(made, was));
    revision++;
    emit();
    return id;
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
      const old = info();
      const arranged = changes.some(c => c.op !== 'make');
      // What was opened to look at stays open, but its file is not in the new folder.
      for (const [id, l] of looks) looks.set(id, { stamp: l.stamp, text: l.text });
      // Their attachments are still in the old folder, for those that are not on their way from one before it.
      if (folderId) for (const x of savable()) if (!from.has(x.id)) from.set(x.id, { folder: folderId, dir: diskDir(x.id) });
      for (const x of savable()) {
        const at = placeOf(x.id);
        if (at !== undefined) paths.set(x.id, at);
      }
      // Folders the user made go along, and what was done to the files of the old one stays undone there.
      changes = [...results(changes)].flatMap(([path, r]): FolderChange[] => (r.change === 'new' ? [{ op: 'make', path }] : []));
      known.clear();
      step();
      saved.clear();
      seen.clear();
      views.clear();
      begun.clear();
      moving.clear();
      leftover = [];
      if (old && arranged) d.notify(`“${old.name}” stays as it was: what you moved, renamed or deleted there was not saved.`);
    }
    used(f.id);
    return inTurn(f);
  }

  // ---- the folder itself ----

  /** What was seen on the disk, by its path there. */
  const known = new Map<string, FolderEntry['kind']>();

  /** A Document has no file any more: if it comes back, it goes where that was. */
  function lose(id: string) {
    const p = paths.get(id);
    if (p !== undefined) dirs.set(id, forward(changes, parentPath(p) || '') ?? '');
    paths.delete(id);
    saved.delete(id);
    seen.delete(id);
    views.delete(id);
  }

  /** Do the changes to the folder on the disk, one by one. Says whether there were any; what went wrong goes in `failed`. */
  async function carryOut(f: FolderInfo, failed: string[]): Promise<boolean> {
    let did = false;
    const names = async (dir: string) => (await d.files.list(f.id, dir).catch(() => [] as FolderEntry[])).map(e => e.name);
    const exact = async (p: string) => (await names(parentPath(p))).includes(baseOf(p));
    /** Also a file under another spelling that this disk takes for the same one: only the disk knows that. */
    const isThere = async (p: string, kind: FolderEntry['kind']) => (await exact(p)) || (kind === 'file' && (await taken(p)) && (await d.files.stat(f.id, p).then(() => true, () => false)));
    /** Also one whose name differs only in case: on many disks that is the same place. */
    const taken = async (p: string) => (await names(parentPath(p))).some(n => foldName(n) === foldName(baseOf(p)));
    const onDisk = (p: string) => d.files.read(f.id, p).then(t => JSON.parse(t) as Json).catch(() => null);
    while (changes.length) {
      let c = changes[0]!;
      if (c.op === 'move' && c.from !== c.to && foldName(c.from) === foldName(c.to)) {
        // Only the case changes: by another name in between, or the copy and the original could be one file.
        let by = `${c.to}.renaming`;
        for (let n = 1; await taken(by); n++) by = `${c.to}.renaming${n}`;
        changes = [{ ...c, to: by }, { op: 'move', from: by, to: c.to, kind: c.kind }, ...changes.slice(1)];
        c = changes[0]!;
      }
      try {
        const there = c.op !== 'move' || (await isThere(c.from, c.kind));
        if (c.op === 'move' && there && !c.started && (await taken(c.to))) throw new Error(`there is already a “${baseOf(c.to)}” there`);
        if (c.op === 'move' && there && !c.started && c.kind === 'file' && (await taken(c.to + VIEW))) throw new Error(`there is already a “${baseOf(c.to)}${VIEW}” there, which would be taken for its settings`);
        if (!c.started) changes = [(c = { ...c, started: true }), ...changes.slice(1)];
        // The session knows what was done before this, and that this has begun.
        await d.keepSession?.();
        if (c.op === 'move' && there) {
          // A Document that goes to another folder takes its attachments along, and first: its file never refers to one that is not there.
          const { from: own, to } = c;
          const doc = [...paths].find(([, p]) => p === own)?.[0];
          if (doc && parentPath(own) !== parentPath(to)) {
            // Those in the file too, and those of a deleted one: Undo may bring them back.
            const saved = await onDisk(own);
            await d.attachments?.save(doc, [d.store.get(doc) ?? null, saved], { folder: f.id, dir: parentPath(to) });
          }
        }
        // The pictures of the Documents in it go with the folder. Undo brings those Documents back, so they are kept in the app.
        if (c.op === 'delete') for (const p of paths.values()) if (inside(p, c.path) !== undefined) await d.attachments?.hold(await onDisk(p), { folder: f.id, dir: parentPath(p) });
        // What is beside a file goes where that goes, and first: if the app dies in between, the file is still to be moved.
        if (c.op === 'move' && there && c.kind === 'file' && (await exact(c.from + VIEW))) await d.files.move(f.id, c.from + VIEW, c.to + VIEW, 'file');
        if (c.op === 'make') await d.files.makeFolder(f.id, c.path);
        else if (c.op === 'delete') {
          await d.files.remove(f.id, c.path, c.kind);
          if (c.kind === 'file') await d.files.remove(f.id, c.path + VIEW);
        }
        // Gone from where it was: moved by a save the app died in, or by something else. Either way there is nothing to do.
        else if (there) await d.files.move(f.id, c.from, c.to, c.kind);
      } catch (e) {
        failed.push(`${c.op === 'move' ? `“${c.from}” could not be moved to “${c.to}”` : `“${c.path}” could not be ${c.op === 'make' ? 'made' : 'deleted'}`}: ${message(e)}.`);
        if (!(await started(f, c))) changes = [(({ started: _, ...x }) => x)(c) as FolderChange, ...changes.slice(1)];
        break;
      }
      did = true;
      done(c);
    }
    return did;
  }
  /** Whether a move that went wrong may have left something where it was going. */
  const started = async (f: FolderInfo, c: FolderChange) => c.op === 'move' && !!c.started && (await d.files.list(f.id, parentPath(c.to)).catch(() => [])).some(e => e.name === baseOf(c.to));

  /** The first change is on the disk now: what is known of the disk moves with it. */
  function done(c: FolderChange) {
    changes = changes.slice(1);
    step();
    for (const [id, p] of [...paths]) {
      const now = after(c, p);
      if (now === undefined) lose(id);
      else if (now !== p) {
        paths.set(id, now);
        const s = saved.get(id);
        if (s) saved.set(id, { ...s, path: after(c, s.path) ?? s.path });
      }
    }
    for (const [id, l] of looks) if (l.path !== undefined) looks.set(id, { ...l, path: after(c, l.path) } as Look & { text: string });
    leftover = leftover.flatMap(p => after(c, p) ?? []);
    const was = [...known];
    known.clear();
    for (const [p, k] of was) {
      const now = after(c, p);
      if (now !== undefined) known.set(now, k);
    }
    if (c.op === 'make') known.set(c.path, 'folder');
  }

  /** Every folder the user sees because a Document is in it, though it may not be on the disk. */
  const docDirs = () => new Set(savable().flatMap(x => { const parts = dirOf(x.id).split('/').filter(Boolean); return parts.map((_, i) => parts.slice(0, i + 1).join('/')); }));
  /** What is at a place, as the user sees it and as far as the app has looked. */
  function kindAt(path: string): FolderEntry['kind'] | undefined {
    if (path === '') return 'folder';
    const at = back(changes, path);
    return docsByPlace().has(path) ? 'file' : (results(changes).get(path)?.kind ?? (at === undefined ? undefined : known.get(at)) ?? (docDirs().has(path) ? 'folder' : undefined));
  }
  /** The names in a folder, as far as the app has looked, but not that of `but`. */
  function namesIn(dir: string, but?: string): Set<string> {
    const out = new Set<string>();
    const see = (p: string | undefined) => p !== undefined && p !== but && p !== '' && parentPath(p) === dir && out.add(foldName(baseOf(p)));
    for (const p of known.keys()) see(forward(changes, p));
    for (const p of results(changes).keys()) see(p);
    for (const p of docsByPlace().keys()) see(p);
    for (const p of docDirs()) see(p);
    return out;
  }
  const isOpen = () => {
    if (info()) return true;
    d.notify('That needs a Project: open a folder, or save in one, first.', { kind: 'error' });
    return false;
  };
  const refuse = (m: string) => (d.notify(m, { kind: 'error' }), false as const);

  /** Change the folder as one Undo step: `list` in order, and Documents with no file yet put in a folder. */
  function rearrange(label: string, list: FolderChange[], put: { docs: string[]; to: string } = { docs: [], to: '' }) {
    const was = { changes, epoch, dirs: new Map(dirs), folder: folderId };
    /** Save As may have gone to another folder since, which has none of these files. */
    const elsewhere = () => folderId !== was.folder && (d.notify('That was done in another folder, which stays as it is.'), true);
    const go = (cs: readonly FolderChange[]) => {
      for (const c of cs) {
        changes = withChange(changes, c);
        for (const [id, dir] of dirs) if (dir) dirs.set(id, after(c, dir) ?? dir);
      }
    };
    /** Put a Document in a folder, whether or not it has been saved since. */
    const send = (doc: string, dir: string) => {
      const p = placeOf(doc);
      if (p === undefined) dirs.set(doc, dir);
      else if (parentPath(p) !== dir) go([{ op: 'move', from: p, to: freeIn(dir, baseOf(p), p, endingIn(doc, baseOf(p))), kind: 'file' }]);
    };
    /** The Documents whose own files move: a save may give such a file another name. */
    const moved = new Map(list.flatMap(c => (c.op === 'move' ? [[c, docsByPlace().get(c.from)] as const] : [])));
    /** Move something once a save has come between: the name it had, or is to have, may be taken by now. */
    const shift = (c: FolderChange & { op: 'move' }, from: string, to: string) => {
      const doc = moved.get(c);
      if (doc && d.store.info(doc)) return send(doc, parentPath(to));
      go([{ ...c, from, to: freeIn(parentPath(to), baseOf(to), from) }]);
    };
    /** Do something that moves files: a plain one that goes by its file's name then goes by the new one. */
    const named = (f: () => void) => {
      const own = savable().filter(x => isPlain(x.id) && baseOf(placeOf(x.id) ?? '') === x.name);
      f();
      for (const x of own) {
        const now = baseOf(placeOf(x.id) ?? x.name);
        if (now === x.name) continue;
        const was = unsaved(x.id);
        d.store.retitle(x.id, now);
        if (!was) saved.set(x.id, { ...saved.get(x.id)!, text: textOf(x.id) });
      }
    };
    const redo = () => {
      if (elsewhere()) return;
      named(() => forth());
      revision++;
      emit();
    };
    const undo = () => {
      if (elsewhere()) return;
      named(() => backward());
      revision++;
      emit();
    };
    const forth = () => {
      if (epoch === was.epoch) go(list);
      else for (const c of list) c.op === 'move' ? shift(c, c.from, c.to) : go([c]);
      for (const id of put.docs) send(id, put.to);
    };
    const backward = () => {
      if (epoch === was.epoch) {
        // Nothing was saved since: the list is as it was, and so are the places of the Documents there were.
        for (const c of [...list].reverse()) if (c.op === 'move') for (const [id, dir] of dirs) dirs.set(id, after({ ...c, from: c.to, to: c.from }, dir) ?? dir);
        changes = was.changes;
        for (const id of put.docs) dirs.delete(id);
        for (const [id, dir] of was.dirs) dirs.set(id, dir);
      } else {
        for (const id of put.docs) send(id, was.dirs.get(id) ?? '');
        for (const c of [...list].reverse()) takeBack(c);
      }
    };
    /** Undo a change that a save may have carried out. */
    function takeBack(c: FolderChange) {
      if (c.op === 'make') return go([{ op: 'delete', path: c.path, kind: 'folder' }]);
      if (c.op === 'move') return shift(c, c.to, c.from);
      const last = changes.at(-1);
      if (last?.op === 'delete' && last.path === c.path) return void (changes = changes.slice(0, -1));
      if (c.kind === 'folder' && kindAt(c.path) === undefined) go([{ op: 'make', path: c.path }]);
      d.notify(`“${c.path}” was deleted from the disk when you saved${c.kind === 'folder' ? ', so only the Documents in it come back' : ', so it cannot come back'}.`, { kind: 'error' });
    }
    redo();
    d.undo.push({ label, project: true, undo, redo });
  }
  /** Where something goes in a folder: under its name, numbered before the ending if that is taken by anything but itself (`own`). */
  function freeIn(dir: string, name: string, own: string, ext = /[^.]\.[^.]+$/.exec(name) ? name.slice(name.lastIndexOf('.')) : ''): string {
    const names = namesIn(dir, own);
    return joinPath(dir, !names.has(foldName(name)) ? name : name.toLowerCase().endsWith(ext.toLowerCase()) && ext ? fileNameFor(name.slice(0, -ext.length), ext, names) : fileNameFor(name, '', names));
  }
  /** Those of these that are not inside another of them: that one takes them along. */
  const outermost = (list: string[]) => [...new Set(list)].filter(p => p && !list.some(q => q && inside(p, q)));
  const nameThem = (names: string[]) => (names.length === 1 ? `“${names[0]}”` : `${names.length} things`);

  /** Only what was listed can be changed, so a wrong path never becomes a change that Save stumbles over. */
  const unseen = (p: string) => `“${p}” was not found. If it is in the folder, open the folder it is in first.`;
  function newFolder(path: string): string | false {
    if (!isOpen()) return false;
    const dir = parentPath(path);
    if (kindAt(dir) !== 'folder') return refuse(`There is no folder “${dir}”.`);
    const at = joinPath(dir, fileNameFor(baseOf(path), '', namesIn(dir)));
    rearrange(`New folder “${baseOf(at)}”`, [{ op: 'make', path: at }]);
    return at;
  }
  /** A plain file that goes by its whole name keeps its ending when only the rest is typed. */
  const nameFor = (doc: string, name: string) => (isPlain(doc) && name && !endingOf(name) ? name + endingOf(d.store.info(doc)!.name) : name);
  function renameEntry(path: string, name: string): boolean {
    const to = name.trim();
    const doc = docsByPlace().get(path);
    if (doc) return d.store.rename(doc, nameFor(doc, to)), true;
    if (!isOpen()) return false;
    const kind = kindAt(path);
    if (!kind || !path) return refuse(unseen(path));
    if (!to || to === baseOf(path)) return false;
    if (safeFileName(to) !== to) return refuse(`“${to}” cannot be a name on every computer: leave out \\ / : * ? " < > | and a dot at the end.`);
    const at = joinPath(parentPath(path), to);
    if (namesIn(parentPath(path), path).has(foldName(to))) return refuse(`There is already a “${to}” there.`);
    rearrange(`Rename “${baseOf(path)}” to “${to}”`, [{ op: 'move', from: path, to: at, kind }]);
    return true;
  }
  function moveEntries(o: { paths?: string[]; docs?: string[]; to: string }): boolean {
    if (!isOpen()) return false;
    const { to } = o;
    if (kindAt(to) !== 'folder') return refuse(`There is no folder “${to}”.`);
    const list: FolderChange[] = [];
    const names: string[] = [];
    const taken = namesIn(to);
    for (const p of outermost([...(o.paths ?? []), ...(o.docs ?? []).flatMap(id => placeOf(id) ?? [])])) {
      const kind = kindAt(p);
      if (!kind) return refuse(unseen(p));
      if (parentPath(p) === to) continue;
      if (inside(to, p) !== undefined) return refuse(`“${baseOf(p)}” cannot go inside itself.`);
      const doc = docsByPlace().get(p);
      let at = joinPath(to, baseOf(p));
      if (taken.has(foldName(baseOf(p)))) {
        // A Document is known by its own name, so its file can have a number. The name of anything else is the user's.
        if (!doc) return refuse(`There is already a “${baseOf(p)}” in ${to ? `“${to}”` : 'the top folder'}.`);
        const ext = endingIn(doc, baseOf(p));
        at = joinPath(to, fileNameFor(baseOf(p).slice(0, baseOf(p).length - ext.length), ext, taken));
      }
      taken.add(foldName(baseOf(at)));
      list.push({ op: 'move', from: p, to: at, kind });
      names.push(doc ? d.store.info(doc)!.name : baseOf(p));
    }
    const docs = (o.docs ?? []).filter(id => d.store.info(id) && placeOf(id) === undefined && dirOf(id) !== to);
    names.push(...docs.map(id => d.store.info(id)!.name));
    if (!names.length) return false;
    rearrange(`Move ${nameThem(names)} to ${to ? `“${to}”` : 'the top folder'}`, list, { docs, to });
    return true;
  }
  function deleteEntries(o: { paths?: string[]; docs?: string[] }): boolean {
    const list: FolderChange[] = [];
    const docs = new Set((o.docs ?? []).filter(id => d.store.info(id)));
    const names = [...docs].map(id => d.store.info(id)!.name);
    let within = 0;
    for (const p of outermost(o.paths ?? [])) {
      const doc = docsByPlace().get(p), kind = kindAt(p);
      // What only shows the file goes with it.
      for (const id of looks.keys()) if (looksAt(id) === p) docs.add(id);
      if (doc) {
        if (!docs.has(doc)) docs.add(doc), names.push(d.store.info(doc)!.name);
        continue;
      }
      if (!kind) return refuse(unseen(p));
      names.push(baseOf(p));
      list.push({ op: 'delete', path: p, kind });
      // Its Documents close with it, also those that were not saved yet.
      if (kind === 'folder') for (const x of savable()) if (inside(dirOf(x.id), p) !== undefined && !docs.has(x.id)) docs.add(x.id), (within += looking(x.id) ? 0 : 1);
    }
    if (!names.length) return false;
    const label = `Delete ${nameThem(names)}`;
    const files = list.length || [...docs].some(id => saved.has(id));
    d.store.flush();
    d.undo.together(label, () => {
      if (list.length) rearrange(label, list);
      d.store.together(() => docs.forEach(id => d.store.delete(id)));
    });
    d.notify(`Deleted ${nameThem(names)}${within ? ` and the ${within === 1 ? 'Document' : `${within} Documents`} in ${names.length === 1 ? 'it' : 'them'}` : ''}. ${files ? `Save removes ${names.length === 1 ? 'it' : 'them'} from the Project; ` : ''}Undo brings ${names.length === 1 ? 'it' : 'them'} back.`);
    return true;
  }

  function keepEntry(path: string): boolean {
    const taken = () => kindAt(path) !== undefined && !removed().some(p => forward(changes, p) === path);
    const own = () => [...paths].find(([id, p]) => !d.store.info(id) && saved.has(id) && !closed.has(id) && forward(changes, p) === path)?.[0];
    /** The change that deletes it, and the Documents that were closed with it. */
    const found = () => {
      const i = changes.findIndex((c, i) => c.op === 'delete' && !c.started && deletions(changes.slice(i))[0]?.path === path);
      const c = changes[i];
      if (c?.op !== 'delete') return undefined;
      return { i, c, docs: [...paths].flatMap(([id, p]) => (!d.store.info(id) && !closed.has(id) && inside(forward(changes.slice(0, i), p) ?? '', c.path) !== undefined ? [id] : [])) };
    };
    const label = `Keep ${nameThem([baseOf(path)])}`, doc = own(), at = doc ? undefined : found();
    if (!doc && !at) return refuse(`“${baseOf(path)}” is not going to be deleted.`);
    if (at && taken()) return refuse(`There is something else called “${baseOf(path)}” there now.`);
    const was = { changes, epoch, folder: folderId }, docs = doc ? [doc] : at!.docs;
    const told = () => (revision++, emit());
    const redo = () => {
      const now = at && found();
      if (now) changes = changes.filter((_, i) => i !== now.i);
      docs.forEach(id => closed.add(id));
      told();
    };
    const undo = () => {
      if (folderId !== was.folder) return;
      docs.forEach(id => closed.delete(id));
      if (at) changes = epoch === was.epoch ? was.changes : withChange(changes, { op: 'delete', path, kind: at.c.kind });
      told();
    };
    redo();
    d.undo.push({ label, project: true, undo, redo });
    return true;
  }

  async function list(dir: string): Promise<ProjectEntry[]> {
    const f = info();
    if (!f?.ready) return [];
    const at = back(changes, dir);
    const found = at === undefined ? [] : (await d.files.list(f.id, at)).map(e => ({ ...e }));
    // A Document renamed only in case may keep its file under the old spelling, on a disk where that is one file.
    for (const p of at === undefined ? [] : paths.values()) {
      if (parentPath(p) !== at || found.some(e => e.name === baseOf(p))) continue;
      const same = found.find(e => foldName(e.name) === foldName(baseOf(p)));
      if (same) same.name = baseOf(p);
    }
    // Something was moved meanwhile: look where it is now.
    if (back(changes, dir) !== at) return list(dir);
    if (at !== undefined) {
      const now = new Map(found.map(e => [joinPath(at, e.name), e.kind]));
      for (const p of [...known.keys()]) if (parentPath(p) === at && !now.has(p)) known.delete(p);
      for (const [p, k] of now) known.set(p, k);
    }
    const out = new Map<string, ProjectEntry>();
    const names = new Set(found.map(e => e.name));
    for (const e of found) {
      // It goes wherever the file it is beside goes, so it is not shown as one of its own.
      if (e.name.endsWith(VIEW) && names.has(e.name.slice(0, -VIEW.length))) continue;
      const p = forward(changes, joinPath(at!, e.name));
      if (p !== undefined && parentPath(p) === dir) out.set(baseOf(p), { name: baseOf(p), kind: e.kind });
    }
    for (const [p, r] of results(changes)) {
      if (parentPath(p) !== dir) continue;
      const was = back(changes, p);
      out.set(baseOf(p), { name: baseOf(p), kind: r.kind, change: r.change, ...(r.change === 'moved' && was !== undefined ? { was } : {}) });
    }
    for (const p of docDirs()) if (parentPath(p) === dir && !out.has(baseOf(p))) out.set(baseOf(p), { name: baseOf(p), kind: 'folder', change: 'new' });
    // Not if something else has its name now.
    for (const x of deletions(changes)) if (parentPath(x.path) === dir && !out.has(baseOf(x.path))) out.set(baseOf(x.path), { name: baseOf(x.path), kind: x.kind, change: 'deleted' });
    for (const p of removed()) {
      const now = forward(changes, p);
      if (now !== undefined && parentPath(now) === dir && out.has(baseOf(now))) out.set(baseOf(now), { name: baseOf(now), kind: 'file', change: 'deleted' });
    }
    return [...out.values()];
  }
  async function stat(path: string): Promise<FileStat> {
    const at = back(changes, path);
    if (!folderId || at === undefined) throw new Error(`“${path}” is not on the disk yet.`);
    return d.files.stat(folderId, at);
  }

  return {
    folder: info,
    recent() {
      const all = new Map(d.files.folders().map(f => [f.id, f]));
      return (recent ?? [...all.keys()]).flatMap(id => (id !== folderId && all.has(id) ? [all.get(id)!] : [])).slice(0, RECENT);
    },
    forgetRecent() {
      recent = folderId ? [folderId] : [];
      emit();
    },
    start,
    pathOf: placeOf,
    looksAt,
    opensAs,
    docAt: path => docsByPlace().get(path),
    dirOf,
    list,
    revision: () => revision,
    stat,
    newFolder,
    renameEntry,
    moveEntries,
    deleteEntries,
    place(doc, dir) {
      if (!folderId || paths.has(doc)) return;
      dirs.set(doc, dir);
      revision++;
      emit();
    },
    pending: () => savable().some(x => unsaved(x.id)) || removed().length > 0 || changes.length > 0,
    unsaved,
    settling(f) {
      // The files of plain ones hold their text, which may be made only now.
      const same = savable().filter(x => saved.has(x.id) && !isPlain(x.id) && !unsaved(x.id)).map(x => x.id);
      const shown = [...looks.keys()].filter(id => d.store.info(id) && looking(id));
      f();
      for (const id of shown) if (d.store.info(id)) looks.set(id, { ...looks.get(id)!, text: textOf(id) });
      const filled = same.filter(id => d.store.info(id) && unsaved(id));
      for (const id of filled) saved.set(id, { ...saved.get(id)!, text: textOf(id) });
      if (filled.length) emit();
    },
    open,
    save,
    saveAs,
    openFile,
    closeDocs,
    canClose,
    keepEntry,
    readAgain,
    nameFor,
    fileName: doc => {
      const f = d.store.info(doc) && fileOf(doc);
      return f && safeFileName(f.name) + f.ext;
    },
    onChange(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
    removed,
    homes: doc => [...(folderId ? [{ folder: folderId, dir: diskDir(doc) }] : []), ...(from.has(doc) ? [from.get(doc)!] : [])],
    beside: (doc, other) => void (dirOf(other) && dirs.set(doc, dirOf(other))),
    snapshot: () => ({
      ...(folderId ? { folder: folderId } : {}),
      ...(recent ? { recent: [...recent] } : {}),
      ...(removed().length ? { removed: removed() } : {}),
      ...(changes.length ? { changes: [...changes] } : {}),
      docs: Object.fromEntries(savable().map(x => [x.id, { ...(paths.has(x.id) ? { path: paths.get(x.id) } : {}), ...(unsaved(x.id) ? { unsaved: true } : {}), ...(moving.has(x.id) ? { to: moving.get(x.id)!.path } : {}), ...(!paths.has(x.id) && dirs.get(x.id) ? { dir: dirs.get(x.id) } : {}), ...(seen.has(x.id) ? { seen: seen.get(x.id)! } : {}), ...(views.has(x.id) ? { view: views.get(x.id)! } : {}), ...(looking(x.id) ? { look: { ...(looks.get(x.id)!.path === undefined ? {} : { path: looks.get(x.id)!.path }), stamp: looks.get(x.id)!.stamp } } : {}), ...(from.has(x.id) ? { from: from.get(x.id)!.folder, ...(from.get(x.id)!.dir !== diskDir(x.id) ? { fromDir: from.get(x.id)!.dir } : {}) } : {}) }])),
    }),
    /** After a restart: the Documents come from the session, so what was saved is taken to be what they hold now. */
    restore(s) {
      folderId = s.folder;
      recent = s.recent;
      changes = s.changes ?? [];
      leftover = Array.isArray(s.removed) ? s.removed.filter(p => typeof p === 'string') : [];
      for (const [id, x] of Object.entries(s.docs)) {
        if (!d.store.info(id)) continue;
        // The session was written just before the save, so it holds what the save was writing.
        if (x.to) moving.set(id, { path: x.to, text: fileText(id) }), begun.add(x.to);
        if (x.dir) dirs.set(id, x.dir);
        if (x.path) paths.set(id, x.path);
        else if (x.look && typeof x.look.stamp === 'string') looks.set(id, { ...x.look, text: textOf(id) });
        if (x.from) from.set(id, { folder: x.from, dir: x.fromDir ?? diskDir(id) });
        if (!x.path) continue;
        // The app may have died just after it wrote what it holds now.
        // What may have been written just before the app stopped. First: the last one is what is known to be there.
        const also = (was: string[], now: string | undefined) => [...new Set([...(now === undefined ? [] : [hashOf(now)]), ...was.slice(-5)])];
        if (Array.isArray(x.seen)) seen.set(id, also(x.seen, fileText(id)));
        if (Array.isArray(x.view)) views.set(id, also(x.view, viewOf(id)));
        // An unsaved one still owns its file; its text is unknown, so it never matches.
        saved.set(id, { path: x.path, text: x.unsaved ? '' : textOf(id) });
      }
      emit();
    },
  };
}
