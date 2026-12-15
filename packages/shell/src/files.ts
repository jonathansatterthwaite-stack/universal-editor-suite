/**
 * Folders on disk for the browser and the desktop app's webview, through the File System Access API
 * (Chromium: Chrome, Edge, and WebView2 on Windows). Opened folders are remembered in IndexedDB, so they can be
 * reopened after a reload; the browser asks the user again before a remembered folder can be read.
 */
import type { FileStat, FilesService, FolderEntry, FolderInfo } from '@chimerikal/plugin-api';

/** The parts of the File System Access API used here; TypeScript's DOM types leave some of them out. */
interface DirHandle {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<{ kind: 'file' | 'directory'; name: string }>;
  getDirectoryHandle(name: string): Promise<DirHandle>;
  getFileHandle(name: string): Promise<{ getFile(): Promise<File> }>;
  queryPermission?(d: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(d: { mode: 'read' }): Promise<PermissionState>;
}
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
}

type Picker = (o?: object) => Promise<DirHandle>;

/** `viewOf` is the window the user is working in: the browser opens the picker only from the window that was clicked. */
export function createFiles(viewOf: () => Window = () => window): HostFiles {
  const pickerOf = (v: Window) => (v as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker?.bind(v);
  const pickFolder = pickerOf(window);
  const saved = new Map<string, Saved>();
  const ready = new Set<string>();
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

  const permitted = async (h: DirHandle, ask: boolean) => {
    if (!h.queryPermission) return true;
    if ((await h.queryPermission({ mode: 'read' })) === 'granted') return true;
    return ask && !!h.requestPermission && (await h.requestPermission({ mode: 'read' })) === 'granted';
  };

  // Remembered folders come back as soon as IndexedDB answers.
  void tx('readonly', s => s.getAll()).then(async rows => {
    for (const r of (rows as Saved[] | undefined) ?? []) {
      if (saved.has(r.id)) continue;
      saved.set(r.id, r);
      if (await permitted(r.handle, false).catch(() => false)) ready.add(r.id);
    }
    emit();
  });

  async function add(handle: DirHandle): Promise<FolderInfo> {
    // The same folder picked again is the same folder (isSameEntry compares the place on disk, not the name).
    let found: Saved | undefined;
    for (const s of saved.values()) if (await (s.handle as unknown as FileSystemHandle).isSameEntry?.(handle as unknown as FileSystemHandle).catch(() => false)) found = s;
    const s: Saved = found ? { ...found, opened: Date.now() } : { id: `folder${Date.now().toString(36)}`, name: handle.name, handle, opened: Date.now() };
    saved.set(s.id, s);
    ready.add(s.id);
    await tx('readwrite', st => st.put(s));
    emit();
    return info(s);
  }
  const info = (s: Saved): FolderInfo => ({ id: s.id, name: s.name, ready: ready.has(s.id) });

  async function dir(folder: string, path: string): Promise<DirHandle> {
    const s = saved.get(folder);
    if (!s) throw new Error('That folder is not open.');
    if (!ready.has(folder)) throw new Error(`Access to “${s.name}” has not been allowed yet.`);
    let h = s.handle;
    for (const part of path.split('/').filter(Boolean)) h = await h.getDirectoryHandle(part);
    return h;
  }

  return {
    available: !!pickFolder,
    async pick() {
      if (!pickFolder) throw new Error('This browser cannot open folders. Use Chrome or Edge, or the desktop app on Windows.');
      try {
        return await add(await (pickerOf(viewOf()) ?? pickFolder)({ mode: 'read' }));
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return undefined;
        throw e;
      }
    },
    adopt: h => add(h as DirHandle),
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
      void tx('readwrite', s => s.delete(folder));
      emit();
    },
    async list(folder, path): Promise<FolderEntry[]> {
      const out: FolderEntry[] = [];
      for await (const e of (await dir(folder, path)).values()) out.push({ name: e.name, kind: e.kind === 'directory' ? 'folder' : 'file' });
      return out;
    },
    async stat(folder, path): Promise<FileStat> {
      const parts = path.split('/');
      const name = parts.pop()!;
      const f = await (await (await dir(folder, parts.join('/'))).getFileHandle(name)).getFile();
      return { size: f.size, modified: f.lastModified, ...(f.type ? { type: f.type } : {}) };
    },
    onChange(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}
