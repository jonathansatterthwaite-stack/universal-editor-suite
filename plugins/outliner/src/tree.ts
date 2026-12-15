/**
 * The Outliner's Files mode without the DOM: a folder's listing as a Document, the rows that are visible, and
 * where the keys move. The editor (index.ts) draws the rows; these functions decide what they are.
 */
import type { FolderEntry, Json, PropertyPanel } from '@chimerikal/plugin-api';

/** One entry of a Folder Document. `children` is set once the folder has been read. */
export interface FileNode {
  kind: 'file' | 'folder';
  children?: string[];
  size?: number;
  modified?: number;
  type?: string;
}
/** The data of a Folder Document. Item ids are paths inside the folder; '' is the folder itself. */
export interface FolderData {
  folder: string;
  /** The folder's own name. */
  name: string;
  items: Record<string, FileNode>;
}
export interface Row {
  path: string;
  name: string;
  depth: number;
  kind: 'file' | 'folder';
  expanded: boolean;
}

/** Hidden by default, as in VS Code (files.exclude). */
export const EXCLUDE = ['.git', '.svn', '.hg', '.DS_Store', 'Thumbs.db'];

export const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
export const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const emptyFolder = (folder: string, name: string): FolderData => ({ folder, name, items: { '': { kind: 'folder' } } });
export const asFolder = (data: Json | undefined): FolderData | undefined =>
  data && typeof data === 'object' && !Array.isArray(data) && typeof data.folder === 'string' ? (data as unknown as FolderData) : undefined;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** Folders first, then by name the way people count: file2 before file10. */
export function sortEntries(entries: FolderEntry[]): FolderEntry[] {
  return [...entries].sort((a, b) => (a.kind === b.kind ? collator.compare(a.name, b.name) || (a.name < b.name ? -1 : 1) : a.kind === 'folder' ? -1 : 1));
}

/** The data with `path`'s listing put in: new entries added, gone ones removed with everything inside them. */
export function withListing(data: FolderData, path: string, entries: FolderEntry[], exclude = EXCLUDE): FolderData {
  const items = { ...data.items };
  const kept = sortEntries(entries.filter(e => !exclude.includes(e.name)));
  const names = new Set(kept.map(e => e.name));
  for (const old of items[path]?.children ?? []) {
    const p = join(path, old);
    const now = kept.find(e => e.name === old);
    if (names.has(old) && now?.kind === items[p]?.kind) continue;
    for (const k of Object.keys(items)) if (k === p || k.startsWith(p + '/')) delete items[k];
  }
  for (const e of kept) {
    const p = join(path, e.name);
    if (!items[p]) items[p] = { kind: e.kind };
  }
  items[path] = { ...(items[path] ?? { kind: 'folder' }), children: kept.map(e => e.name) };
  return { ...data, items };
}

/** The folders whose contents have been read, parents before children. */
export const loadedFolders = (data: FolderData) =>
  Object.keys(data.items)
    .filter(p => data.items[p]!.children)
    .sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.split('/').length - b.split('/').length));

/** The visible rows, top to bottom. The folder itself is not a row: its contents are the top level. */
export function rows(data: FolderData, expanded: ReadonlySet<string>): Row[] {
  const out: Row[] = [];
  const walk = (dir: string, depth: number) => {
    for (const name of data.items[dir]?.children ?? []) {
      const path = join(dir, name);
      const node = data.items[path];
      if (!node) continue;
      const open = node.kind === 'folder' && expanded.has(path);
      out.push({ path, name, depth, kind: node.kind, expanded: open });
      if (open) walk(path, depth + 1);
    }
  };
  walk('', 0);
  return out;
}

export type KeyMove = { select?: string; toggle?: string };
/** What a navigation key does from the active row, as in VS Code's explorer. */
export function keyMove(list: Row[], active: string | undefined, key: string): KeyMove | undefined {
  const i = list.findIndex(r => r.path === active);
  const at = list[i];
  const to = (k: number) => list[Math.max(0, Math.min(list.length - 1, k))]?.path;
  switch (key) {
    case 'ArrowDown': return { select: i < 0 ? to(0) : to(i + 1) };
    case 'ArrowUp': return { select: i < 0 ? to(0) : to(i - 1) };
    case 'Home': return { select: to(0) };
    case 'End': return { select: to(list.length - 1) };
    case 'ArrowRight':
      if (!at || at.kind !== 'folder') return undefined;
      return at.expanded ? (list[i + 1]?.depth === at.depth + 1 ? { select: list[i + 1]!.path } : undefined) : { toggle: at.path };
    case 'ArrowLeft':
      if (!at) return undefined;
      if (at.kind === 'folder' && at.expanded) return { toggle: at.path };
      return parentOf(at.path) ? { select: parentOf(at.path) } : undefined;
    case 'Enter': case ' ':
      return at?.kind === 'folder' ? { toggle: at.path } : undefined;
  }
  return undefined;
}

/** The rows from `a` to `b`, inclusive, for Shift+click. */
export function rangeBetween(list: Row[], a: string | undefined, b: string): string[] {
  const i = list.findIndex(r => r.path === a), j = list.findIndex(r => r.path === b);
  if (i < 0 || j < 0) return [b];
  return list.slice(Math.min(i, j), Math.max(i, j) + 1).map(r => r.path);
}

// ---- How Properties describes a file ----

const TYPES: Record<string, string> = {
  ts: 'TypeScript', tsx: 'TypeScript (JSX)', js: 'JavaScript', mjs: 'JavaScript module', jsx: 'JavaScript (JSX)', json: 'JSON',
  md: 'Markdown', html: 'HTML', css: 'CSS', rs: 'Rust', toml: 'TOML', py: 'Python', sh: 'Shell script', yml: 'YAML', yaml: 'YAML',
  png: 'PNG image', jpg: 'JPEG image', jpeg: 'JPEG image', gif: 'GIF image', svg: 'SVG image', webp: 'WebP image', ico: 'Icon', icns: 'Icon',
  txt: 'Text', lock: 'Lockfile', gitignore: 'Git ignore list',
};
export const extOf = (name: string) => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '');
export const typeName = (name: string, kind: 'file' | 'folder') => (kind === 'folder' ? 'Folder' : TYPES[extOf(name)] ? `${TYPES[extOf(name)]} file` : extOf(name) ? `${extOf(name).toUpperCase()} file` : 'File');

export function formatSize(n: number): string {
  if (n < 1024) return `${n} bytes`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024, u = 0;
  while (v >= 1024 && u < units.length - 1) (v /= 1024), u++;
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[u]}`;
}

export function describe(data: Json, item: string | undefined): PropertyPanel[] {
  const d = asFolder(data);
  if (!d) return [];
  const folderName = d.name;
  if (item === undefined || item === '') {
    const files = Object.values(d.items).filter(n => n.kind === 'file').length, folders = Object.keys(d.items).length - files - 1;
    return [{ title: 'Folder', fields: [
      { label: 'Name', value: folderName },
      { label: 'Read so far', value: `${files} files, ${folders} folders` },
    ] }];
  }
  const node = d.items[item];
  if (!node) return [];
  const name = baseName(item);
  const fields = [
    { label: 'Name', value: name },
    { label: 'Type', value: typeName(name, node.kind) },
    { label: 'Path', value: `${folderName}/${item}` },
  ];
  if (node.kind === 'folder') fields.push({ label: 'Contains', value: node.children ? `${node.children.length} items` : 'Not opened yet' });
  else {
    fields.push({ label: 'Size', value: node.size === undefined ? '…' : formatSize(node.size) });
    fields.push({ label: 'Modified', value: node.modified === undefined ? '…' : new Date(node.modified).toLocaleString() });
  }
  return [{ title: node.kind === 'folder' ? 'Folder' : 'File', fields }];
}
