/**
 * The Project's folder as a Document: its listing, read folder by folder as they are opened, and how Properties
 * describes what is in it. rows.ts makes the rows of the tree from it.
 */
import type { Field, Json, ProjectEntry, PropertyPanel } from '@chimerikal/plugin-api';

/** One entry of a Folder Document. `children` is set once the folder has been read. */
export interface FileNode {
  kind: 'file' | 'folder';
  children?: string[];
  size?: number;
  modified?: number;
  type?: string;
  /** What the next Save does to it, and where it is on the disk until then. */
  change?: ProjectEntry['change'];
  was?: string;
}
/** The data of a Folder Document. Item ids are paths inside the folder; '' is the folder itself. */
export interface FolderData {
  folder: string;
  /** The folder's own name. */
  name: string;
  items: Record<string, FileNode>;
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
/** Names the way people count: file2 before file10. */
export const byName = (a: string, b: string) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
/** Folders first, then by name. */
export function sortEntries(entries: ProjectEntry[]): ProjectEntry[] {
  return [...entries].sort((a, b) => (a.kind === b.kind ? byName(a.name, b.name) : a.kind === 'folder' ? -1 : 1));
}

/** The data with `path`'s listing put in: new entries added, gone ones removed with everything inside them. */
export function withListing(data: FolderData, path: string, entries: ProjectEntry[], exclude = EXCLUDE): FolderData {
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
    const { change: _c, was: _w, ...known } = items[p] ?? { kind: e.kind };
    items[p] = { ...known, ...(e.change ? { change: e.change } : {}), ...(e.was ? { was: e.was } : {}) };
  }
  items[path] = { ...(items[path] ?? { kind: 'folder' }), children: kept.map(e => e.name) };
  return { ...data, items };
}

/** The folders whose contents have been read, parents before children. */
export const loadedFolders = (data: FolderData) =>
  Object.keys(data.items)
    .filter(p => data.items[p]!.children)
    .sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a.split('/').length - b.split('/').length));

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
  const fields: Field[] = [
    node.change === 'deleted' ? { label: 'Name', value: name } : { label: 'Name', value: name, type: 'text', required: true, command: { id: 'outliner.rename', arg: 'name', args: { path: item } } },
    { label: 'Type', value: typeName(name, node.kind) },
    { label: 'Path', value: `${folderName}/${item}` },
  ];
  if (node.kind === 'folder') fields.push({ label: 'Contains', value: node.children ? `${node.children.length} items` : 'Not opened yet' });
  else {
    fields.push({ label: 'Size', value: node.size === undefined ? '…' : formatSize(node.size) });
    fields.push({ label: 'Modified', value: node.modified === undefined ? '…' : new Date(node.modified).toLocaleString() });
  }
  if (node.change) fields.push({ label: 'At the Next Save', value: node.change === 'deleted' ? 'Deleted' : node.change === 'new' ? 'Made' : `Moved here from ${node.was ?? 'elsewhere'}` });
  return [{ title: node.kind === 'folder' ? 'Folder' : 'File', fields }];
}
