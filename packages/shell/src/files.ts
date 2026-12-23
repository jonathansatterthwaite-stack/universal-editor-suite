/**
 * Folders on disk for the browser and the desktop app's webview, through the File System Access API
 * (Chromium: Chrome and Edge; the desktop app passes its own, through Rust, as `ShellOptions.files`). Opened folders are remembered in IndexedDB, so they can be
 * reopened after a reload; the browser asks the user again before a remembered folder can be read, and asks
 * separately before its files can be changed. A file is written whole: the browser writes a copy and swaps it in
 * when it is complete.
 */
import type { FileStat, FilesService, FolderEntry, FolderInfo } from '@chimerikal/plugin-api';
import { typeOfFile } from './attachments';

/** The parts of the File System Access API used here; TypeScript's DOM types leave some of them out. */
interface DirHandle {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string }>;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FileHandle>;
  removeEntry(name: string, o?: { recursive?: boolean }): Promise<void>;
  queryPermission?(d: { mode: Mode }): Promise<PermissionState>;
  requestPermission?(d: { mode: Mode }): Promise<PermissionState>;
}
interface FileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(t: string | Blob): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>;
}
type Mode = 'read' | 'readwrite';
interface Saved {
  id: string;
  name: string;
  handle: DirHandle;
  opened: number;
}

const DB = 'chimerikal';
const STORE = 'folders';

export interface HostFiles extends FilesService {
  /** Open a folder from a handle the host already has: a dropped folder, or one made for a test. */
  adopt(handle: unknown): Promise<FolderInfo>;
  /** Resolves once the remembered folders are known (they are read from IndexedDB at start). */
  ready(): Promise<void>;
}

type Picker = (o?: object) => Promise<DirHandle>;

/** `viewOf` is the window the user is working in: the browser opens the picker only from the window that was clicked. */
export function createFiles(viewOf: () => Window = () => window): HostFiles {
  const pickerOf = (v: Window) => (v as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker?.bind(v);
  const pickFolder = pickerOf(window);
  const saved = new Map<string, Saved>();
  const ready = new Set<string>();
  const writable = new Set<string>();
  const subs = new Set<() => void>();
  const emit = () => subs.forEach(f => f());

  // ---- IndexedDB: a handle can be stored there, and nowhere else ----
  let db: Promise<IDBDatabase | undefined> | undefined;
  const open = () =>
    (db ??= new Promise(resolve => {
      if (typeof indexedDB === 'undefined') return resolve(undefined);
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(undefined);
    }));
  async function tx(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest | void) {
    const d = await open();
    if (!d) return undefined;
    return new Promise<unknown>(resolve => {
      const t = d.transaction(STORE, mode);
      const req = f(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = t.onabort = () => resolve(undefined);
    });
  }

  const permitted = async (h: DirHandle, ask: boolean, mode: Mode = 'read') => {
    if (!h.queryPermission) return true;
    if ((await h.queryPermission({ mode })) === 'granted') return true;
    return ask && !!h.requestPermission && (await h.requestPermission({ mode })) === 'granted';
  };

  // Remembered folders come back as soon as IndexedDB answers.
  const loaded = tx('readonly', s => s.getAll()).then(async rows => {
    for (const r of (rows as Saved[] | undefined) ?? []) {
      if (saved.has(r.id)) continue;
      saved.set(r.id, r);
      if (await permitted(r.handle, false).catch(() => false)) ready.add(r.id);
    }
    emit();
  });

  async function add(handle: DirHandle, write = false): Promise<FolderInfo> {
    // The same folder picked again is the same folder (isSameEntry compares the place on disk, not the name).
    let found: Saved | undefined;
    for (const s of saved.values()) if (await (s.handle as unknown as FileSystemHandle).isSameEntry?.(handle as unknown as FileSystemHandle).catch(() => false)) found = s;
    const s: Saved = found ? { ...found, opened: Date.now() } : { id: `folder${Date.now().toString(36)}`, name: handle.name, handle, opened: Date.now() };
    saved.set(s.id, s);
    ready.add(s.id);
    if (write) writable.add(s.id);
    await tx('readwrite', st => st.put(s));
    emit();
    return info(s);
  }
  const info = (s: Saved): FolderInfo => ({ id: s.id, name: s.name, ready: ready.has(s.id), opened: s.opened });

  async function dir(folder: string, path: string, create = false): Promise<DirHandle> {
    const s = saved.get(folder);
    if (!s) throw new Error('That folder is not open.');
    if (!ready.has(folder)) throw new Error(`Access to “${s.name}” has not been allowed yet.`);
    if (create && !writable.has(folder)) throw new Error(`Changing files in “${s.name}” has not been allowed yet.`);
    let h = s.handle;
    for (const part of path.split('/').filter(Boolean)) h = await h.getDirectoryHandle(part, create ? { create: true } : undefined);
    return h;
  }
  const split = (path: string) => {
    const parts = path.split('/');
    const name = parts.pop()!;
    if (!name) throw new Error(`“${path}” is not a file.`);
    return { dirPath: parts.join('/'), name };
  };

  async function remove(folder: string, path: string, kind?: FolderEntry['kind']) {
    const { dirPath, name } = split(path);
    if (!writable.has(folder)) throw new Error('Changing files in this folder has not been allowed yet.');
    await (async () => (await dir(folder, dirPath)).removeEntry(name, { recursive: kind === 'folder' }))().catch(e => {
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e;
    });
  }
  async function copyFile(from: DirHandle, name: string, to: DirHandle, as: string) {
    const file = await (await from.getFileHandle(name)).getFile();
    const target = await to.getFileHandle(as, { create: true });
    const w = await target.createWritable();
    try {
      await w.write(file);
      await w.close();
    } catch (e) {
      await w.abort().catch(() => {});
      throw e;
    }
    if ((await target.getFile()).size !== file.size) throw new Error(`“${name}” could not be copied whole.`);
  }
  async function copyAll(from: DirHandle, to: DirHandle) {
    for await (const e of from.values()) {
      if (e.kind === 'directory') await copyAll(await from.getDirectoryHandle(e.name), await to.getDirectoryHandle(e.name, { create: true }));
      else await copyFile(from, e.name, to, e.name);
    }
  }

  return {
    available: !!pickFolder,
    async pick(o) {
      if (!pickFolder) throw new Error('This browser cannot open folders. Use Chrome or Edge, or the desktop app.');
      try {
        return await add(await (pickerOf(viewOf()) ?? pickFolder)({ mode: o?.write ? 'readwrite' : 'read' }), o?.write);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return undefined;
        throw e;
      }
    },
    adopt: h => add(h as DirHandle),
    ready: () => loaded,
    folders: () => [...saved.values()].sort((a, b) => b.opened - a.opened).map(info),
    async reopen(folder) {
      const s = saved.get(folder);
      if (!s) return false;
      const ok = await permitted(s.handle, true).catch(() => false);
      if (ok) ready.add(folder);
      emit();
      return ok;
    },
    forget(folder) {
      saved.delete(folder);
      ready.delete(folder);
      writable.delete(folder);
      void tx('readwrite', s => s.delete(folder));
      emit();
    },
    async list(folder, path): Promise<FolderEntry[]> {
      const out: FolderEntry[] = [];
      for await (const e of (await dir(folder, path)).values()) out.push({ name: e.name, kind: e.kind === 'directory' ? 'folder' : 'file' });
      return out;
    },
    async stat(folder, path): Promise<FileStat> {
      const { dirPath, name } = split(path);
      const f = await (await (await dir(folder, dirPath)).getFileHandle(name)).getFile();
      return { size: f.size, modified: f.lastModified, ...(f.type ? { type: f.type } : {}) };
    },
    async allowWrite(folder) {
      const s = saved.get(folder);
      if (!s) return false;
      if (writable.has(folder)) return true;
      const ok = await permitted(s.handle, true, 'readwrite').catch(() => false);
      if (ok) {
        writable.add(folder);
        ready.add(folder);
        emit();
      }
      return ok;
    },
    async read(folder, path) {
      const { dirPath, name } = split(path);
      return (await (await (await dir(folder, dirPath)).getFileHandle(name)).getFile()).text();
    },
    async readBlob(folder, path) {
      const { dirPath, name } = split(path);
      const f = await (await (await dir(folder, dirPath)).getFileHandle(name)).getFile();
      return f.type ? f : f.slice(0, f.size, typeOfFile(name));
    },
    async write(folder, path, data) {
      const { dirPath, name } = split(path);
      const w = await (await (await dir(folder, dirPath, true)).getFileHandle(name, { create: true })).createWritable();
      await w.write(data);
      await w.close();
    },
    remove,
    async makeFolder(folder, path) {
      await dir(folder, path, true);
    },
    // The browser cannot move what is on the disk: copy it, then delete the old one once all of it is there.
    async move(folder, from, to, kind) {
      const a = split(from), b = split(to);
      const source = await dir(folder, a.dirPath), target = await dir(folder, b.dirPath);
      if (!writable.has(folder)) throw new Error('Changing files in this folder has not been allowed yet.');
      if (kind === 'folder') await copyAll(await source.getDirectoryHandle(a.name), await target.getDirectoryHandle(b.name, { create: true }));
      else await copyFile(source, a.name, target, b.name);
      await remove(folder, from, kind);
    },
    onChange(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}
