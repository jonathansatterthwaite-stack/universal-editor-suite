/**
 * Attachments (docs/format.md §5): files that belong to a Document but are not JSON, such as pictures. The Document's
 * data holds a reference, `attachment:images/moon-3f2a9c1b0d4e.png`: a path from the folder the Document is saved in.
 * The app finds references in any kind of data without its Plugin's code, so a save never leaves one behind. In a file
 * that is only its text, such as Markdown, it is the path itself, found by the fingerprint at the end of its name.
 *
 * A file added in the app gets a name with a fingerprint of what it holds. So one name always means the same file:
 * Undo, two Documents in one folder and a save all just need it to be there, and none ever writes over another.
 * Until a save has put it in the Project it is kept in the browser's database, as the session keeps the Documents.
 */
import type { AttachmentsService, FilesService, Json } from '@chimerikal/plugin-api';
import { baseOf, foldName, parentPath, safeFileName } from './project';

const SCHEME = 'attachment:';

/** The path of a file of the app's, as an address in a text has it. */
const IN_TEXT = /(?:[^\s()<>"`/]*\/)*(?:images|files)\/[^\s()<>"`/]+-[0-9a-f]{12}\.[a-z0-9]{1,8}(?![\w.-]*\/)/g;
function inText(text: string): string[] {
  return [...new Set(text.match(IN_TEXT) ?? [])].flatMap(p => {
    try {
      return /^(?:\/|[a-z][a-z0-9+.-]*:)/i.test(p) ? [] : [SCHEME + decodeURIComponent(p)];
    } catch {
      return [];
    }
  });
}

/** Every attachment a Document's data refers to. */
export function attachmentsIn(data: Json | undefined): Set<string> {
  const out = new Set<string>();
  const walk = (v: Json | undefined) => {
    if (typeof v === 'string') v.startsWith(SCHEME) && out.add(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(data);
  const text = data && typeof data === 'object' && !Array.isArray(data) ? data.text : undefined;
  if (typeof text === 'string') for (const ref of inText(text)) out.add(ref);
  return out;
}

/** Where an attachment of a Document in `dir` is in the Project; undefined if that is not a place inside it. */
export function attachmentPath(dir: string, ref: string): string | undefined {
  if (!ref.startsWith(SCHEME)) return undefined;
  const out = dir.split('/').filter(Boolean);
  for (const p of ref.slice(SCHEME.length).split('/')) {
    if (p === '..') {
      if (!out.length) return undefined;
      out.pop();
    } else if (!p || p === '.') continue;
    else if (/[\\:*?"<>|\u0000-\u001f]/.test(p)) return undefined;
    else out.push(p);
  }
  return out.length ? out.join('/') : undefined;
}

const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon',
};
/** A file's type by its name, for a disk that does not say. */
export const typeOfFile = (name: string) => TYPES[/\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** 48 bits that tell files apart (two rounds of a 32-bit mix, after cyrb53). Not a secure hash, and nothing relies on that. */
export function fingerprint(bytes: Uint8Array): string {
  let a = 0xdeadbeef ^ bytes.length, b = 0x41c6ce57 ^ bytes.length;
  for (let i = 0; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i]!, 2654435761);
    b = Math.imul(b ^ bytes[i]!, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(16).padStart(8, '0') + ((a >>> 0) & 0xffff).toString(16).padStart(4, '0');
}
const OWN = /-[0-9a-f]{12}\.[a-z0-9]+$/;

/** The reference a file gets: its own name, so it can be recognised on disk, and the fingerprint. */
export function newRef(bytes: Uint8Array, type: string, name = ''): string {
  const ext = (Object.entries(TYPES).find(([, t]) => t === type)?.[0] ?? /\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? 'bin').toLowerCase();
  const image = type.startsWith('image/');
  const stem = safeFileName(name.replace(/\.[^.]*$/, '').replace(/-[0-9a-f]{12}$/, '').replace(/^\.+/, '')).slice(0, 60).trim();
  const base = !stem || stem === 'Untitled' ? (image ? 'image' : 'file') : stem;
  return `${SCHEME}${image ? 'images' : 'files'}/${base}-${fingerprint(bytes)}.${ext}`;
}

/** Where files stay until they are saved in a Project. They outlive the app, as the session does. */
export interface AttachmentStore {
  all(): Promise<{ ref: string; file: Blob; added: number }[]>;
  put(ref: string, file: Blob, added: number): Promise<void>;
  remove(ref: string): Promise<void>;
}

/** The browser's database; undefined where there is none (then they last until the app closes). */
export function browserAttachments(): AttachmentStore | undefined {
  if (typeof indexedDB === 'undefined') return undefined;
  const STORE = 'files';
  let db: Promise<IDBDatabase> | undefined;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open('chimerikal.attachments', 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'ref' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  const tx = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const t = (await open()).transaction(STORE, mode, { durability: 'strict' });
    const q = f(t.objectStore(STORE));
    return new Promise((resolve, reject) => {
      t.oncomplete = () => resolve(q.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  };
  // Bytes, not Blobs: some webviews cannot keep a Blob in the database.
  return {
    all: async () => (await tx<{ ref: string; type: string; bytes: ArrayBuffer; added: number }[]>('readonly', s => s.getAll())).map(r => ({ ref: r.ref, added: r.added, file: new Blob([r.bytes], { type: r.type }) })),
    put: async (ref, file, added) => {
      const bytes = await file.arrayBuffer();
      await tx('readwrite', s => s.put({ ref, type: file.type, bytes, added }));
    },
    remove: async ref => void (await tx('readwrite', s => s.delete(ref))),
  };
}

/** A folder and a place in it. */
export interface Place {
  folder: string;
  dir: string;
}

export interface AttachmentDeps {
  files: FilesService;
  store?: AttachmentStore;
  /** Where a Document's own files are, or were: its place in the Project first. */
  homes(doc: string): Place[];
  /** References the open Documents hold, so what nothing needs any more can go. */
  used(): Set<string>;
  notify: (m: string, o?: { kind?: 'error' | 'info' }) => void;
}

/** Files nothing refers to are kept a day: another window or tab of the app may have just added them. */
const KEEP = 24 * 60 * 60 * 1000;

export interface HostAttachments extends AttachmentsService {
  /** Keep a file under a reference it already has (a template's). */
  keep(ref: string, file: Blob): Promise<void>;
  /** Put every file a Document refers to where `to` says, unless it is there. Returns those that were nowhere to be found. Throws if one cannot be written. */
  save(doc: string, data: Json, to: Place): Promise<string[]>;
  /** Keep every file a Document refers to from a place that is about to go: Undo may bring the Document back. */
  hold(data: Json, from: Place): Promise<void>;
  /** Another Project is open: forget what was only known from this one. */
  clear(): void;
}

export function createAttachments(d: AttachmentDeps): HostAttachments {
  const kept = new Map<string, Blob>();
  /** Where the app's own files were seen, for a picture copied to a Document in another folder. */
  const seen = new Map<string, Place>();
  /** The references files got under their own names. */
  let added = new WeakMap<Blob, string>();
  const subs = new Set<() => void>();
  const emit = () => subs.forEach(f => f());
  d.files.onChange(emit);

  const ready = (async () => {
    if (!d.store) return;
    const used = d.used();
    for (const r of await d.store.all()) {
      if (used.has(r.ref)) kept.has(r.ref) || kept.set(r.ref, r.file);
      else if (Date.now() - r.added > KEEP) await d.store.remove(r.ref);
    }
    if (kept.size) emit();
  })().catch(e => console.error('The files waiting to be saved could not be read', e));

  async function keep(ref: string, file: Blob) {
    if (kept.has(ref)) return;
    kept.set(ref, file);
    emit();
    try {
      await d.store?.put(ref, file, Date.now());
    } catch (e) {
      console.error('A file could not be kept for later', e);
      d.notify('There is no room to keep this file until it is saved. Save the Project soon: it would be lost if the app closed.', { kind: 'error' });
    }
  }

  const at = async (p: Place, ref: string) => {
    const path = attachmentPath(p.dir, ref);
    return path === undefined ? undefined : d.files.readBlob(p.folder, path).catch(() => undefined);
  };

  async function get(doc: string, ref: string): Promise<Blob | undefined> {
    await ready;
    for (const p of d.homes(doc)) {
      const f = await at(p, ref);
      if (!f) continue;
      if (OWN.test(ref)) seen.set(ref, p);
      return f;
    }
    if (kept.has(ref)) return kept.get(ref);
    const other = OWN.test(ref) ? seen.get(ref) : undefined;
    const f = other && (await at(other, ref));
    // From a Document in another folder: from here on this one has it too, whatever happens to that one.
    if (f) await keep(ref, f);
    return f;
  }

  return {
    async add(file, name) {
      // One picture in many Documents is read and kept once.
      const had = name === undefined || name === (file as File).name ? added.get(file) : undefined;
      if (had) return had;
      const ref = newRef(new Uint8Array(await file.arrayBuffer()), file.type, name ?? (file as File).name);
      if (!kept.has(ref)) await keep(ref, file);
      if (name === undefined || name === (file as File).name) added.set(file, ref);
      return ref;
    },
    get,
    keep,
    async save(doc, data, to) {
      const missing: string[] = [];
      const lists = new Map<string, Promise<Set<string>>>();
      const names = (dir: string) => lists.get(dir) ?? lists.set(dir, d.files.list(to.folder, dir).then(l => new Set(l.map(e => foldName(e.name))), () => new Set<string>())).get(dir)!;
      for (const ref of attachmentsIn(data)) {
        const path = attachmentPath(to.dir, ref);
        if (path === undefined || (await names(parentPath(path))).has(foldName(baseOf(path)))) continue;
        const file = await get(doc, ref);
        if (file) await d.files.write(to.folder, path, file);
        else missing.push(path);
      }
      return missing;
    },
    async hold(data, from) {
      await ready;
      for (const ref of attachmentsIn(data)) {
        const file = await at(from, ref);
        if (file) await keep(ref, file);
      }
    },
    clear() {
      kept.clear();
      seen.clear();
      added = new WeakMap();
    },
    onChange(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}
