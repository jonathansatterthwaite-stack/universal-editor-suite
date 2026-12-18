/**
 * The desktop app's folders and file dialogs, through the system's own dialogs and the Rust commands in
 * `src-tauri/src/folders.rs`. They work the same in every webview (WebView2, WKWebView, WebKitGTK), where the
 * browser's File System Access API is Chromium only. The web side never sees a path: a picked folder is an id.
 */
import type { FileStat, FolderEntry, FolderInfo } from '@chimerikal/plugin-api';
import { typeOfFile, type HostFiles, type TextFiles } from '@chimerikal/shell';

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
  const info = (r: Row): FolderInfo => ({ id: r.id, name: r.name, ready: r.ready });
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
    remove: async (folder, path) => (split(path), invoke<void>('folder_remove', { id: folder, path })),
    onChange(f) {
      subs.add(f);
      return () => subs.delete(f);
    },
  };
}

export function nativeTextFiles(invoke: Invoke): TextFiles {
  return {
    save: (_view, name, text, what) => invoke<boolean>('text_save', { name, text, what }),
    open: async (_view, what) => (await invoke<{ name: string; text: string } | null>('text_open', { what })) ?? undefined,
  };
}
