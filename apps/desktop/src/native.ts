/**
 * The desktop app's folders and file dialogs, through the system's own dialogs and the Rust commands in
 * `src-tauri/src/folders.rs`. They work the same in every webview (WebView2, WKWebView, WebKitGTK), where the
 * browser's File System Access API is Chromium only. The web side never sees a path: a picked folder is an id.
 */
import type { FileStat, FolderEntry, FolderInfo } from '@chimerikal/plugin-api';
import { browserPrinter, typeOfFile, type FileDialogs, type HostFiles, type Printer } from '@chimerikal/shell';

type Invoke = <T>(cmd: string, args?: object | Uint8Array, options?: { headers: Record<string, string> }) => Promise<T>;
type Row = FolderInfo & { opened: number };

export function nativeFiles(invoke: Invoke): HostFiles {
  let rows: Row[] = [];
  const subs = new Set<() => void>();
  const emit = () => subs.forEach(f => f());
  const refresh = async () => {
    rows = await invoke<Row[]>('folder_saved').catch(e => {
      console.error('The remembered folders could not be read', e);
      return [];
    });
    emit();
  };
  const loaded = refresh();
  const info = (r: Row): FolderInfo => ({ id: r.id, name: r.name, ready: r.ready, opened: r.opened });
  const split = (path: string) => {
    if (!path.split('/').pop()) throw new Error(`“${path}” is not a file.`);
  };
  return {
    available: true,
    async pick() {
      const r = await invoke<Row | null>('folder_pick');
      await refresh();
      return r ? info(r) : undefined;
    },
    // A folder the user picked with the system's dialog can be read and changed; nothing more to ask.
    allowWrite: async folder => rows.some(r => r.id === folder),
    adopt: async () => {
      throw new Error('Drop a folder on the desktop app’s window is not supported yet: use File › Open Folder….');
    },
    ready: () => loaded,
    folders: () => rows.map(info),
    async reopen(folder) {
      await refresh();
      return !!rows.find(r => r.id === folder)?.ready;
    },
    forget(folder) {
      void invoke('folder_forget', { id: folder }).then(refresh);
    },
    list: (folder, path) => invoke<FolderEntry[]>('folder_entries', { id: folder, path }),
    stat: (folder, path) => invoke<FileStat>('folder_stat', { id: folder, path }),
    read: (folder, path) => (split(path), invoke<string>('folder_read', { id: folder, path })),
    // Bytes travel as they are: the folder and the path go beside them.
    readBlob: async (folder, path) => (split(path), new Blob([new Uint8Array(await invoke<ArrayBuffer>('folder_read_bytes', { id: folder, path }))], { type: typeOfFile(path) })),
    write: async (folder, path, data) => {
      split(path);
      if (typeof data === 'string') return invoke<void>('folder_write', { id: folder, path, text: data });
      return invoke<void>('folder_write_bytes', new Uint8Array(await data.arrayBuffer()), { headers: { folder, path: encodeURIComponent(path) } });
    },
    remove: async (folder, path, kind) => (split(path), invoke<void>('folder_remove', { id: folder, path, all: kind === 'folder' })),
    makeFolder: (folder, path) => invoke<void>('folder_make', { id: folder, path }),
    move: async (folder, from, to) => (split(from), split(to), invoke<void>('folder_move', { id: folder, from, to })),
    onChange(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

/**
 * WebView2 can make a PDF without a dialog. WKWebView cannot print a frame, so a page gets a window of its own there.
 * WebKitGTK prints as a browser does.
 */
export function nativePrinter(invoke: Invoke, agent = navigator.userAgent): Printer {
  const bytes = (page: string) => new TextEncoder().encode(page);
  if (/Windows/.test(agent))
    return {
      ...browserPrinter,
      pdf: async page => new Blob([Uint8Array.from(atob(await invoke<string>('page_pdf', bytes(page))), c => c.charCodeAt(0))], { type: 'application/pdf' }),
    };
  return /Mac/.test(agent) ? { print: (_view, page) => invoke<void>('page_print', bytes(page)) } : browserPrinter;
}

export function nativeFileDialogs(invoke: Invoke): FileDialogs {
  const dots = (extensions: string[]) => extensions.map(e => e.slice(1));
  return {
    save: async (_view, name, data, type) =>
      invoke<boolean>('file_save', new Uint8Array(await new Blob([data]).arrayBuffer()), {
        headers: { name: encodeURIComponent(name), title: encodeURIComponent(type.title), extensions: dots(type.extensions).join(',') },
      }),
    open: async (_view, types, many = false) => {
      // For each file its name, its size and what it holds, with a zero after the first two; nothing if the user cancelled.
      const all = new Uint8Array(await invoke<ArrayBuffer>('file_open', { types: types.map(t => [t.title, dots(t.extensions)]), many }));
      const files: File[] = [];
      let at = 0;
      const word = () => {
        const end = all.indexOf(0, at);
        const text = new TextDecoder().decode(all.subarray(at, end));
        at = end + 1;
        return text;
      };
      while (at < all.length) {
        const name = word(), size = Number(word());
        files.push(new File([all.subarray(at, at + size)], name, { type: typeOfFile(name) }));
        at += size;
      }
      return files;
    },
  };
}
