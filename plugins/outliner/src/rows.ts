/**
 * The Outliner's tree without the DOM. One tree of everything: the Project's folder, with each open Document in its
 * place in it and the Document's Items (`ctx.data.items`) under it; or just the Documents while no folder is open.
 * These functions decide what the rows are and where the keys move; the editor (index.ts) draws them.
 */
import type { Json, OutlineItem, ProjectEntry } from '@chimerikal/plugin-api';
import { byName, join, type FolderData } from './tree';

export interface Row {
  /** `f:<path>` for a folder or a file, `d:<doc>` for a Document, `i:<doc>:<item>` for an Item. */
  key: string;
  kind: 'folder' | 'file' | 'doc' | 'item';
  name: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** The row it is under. */
  parent?: string;
  /** The folder it is in, and for a folder or file where it is itself. A Document has a `path` only if it just shows that file. */
  dir: string;
  path?: string;
  doc?: string;
  item?: string;
  /** For an Item: where its name is in the data, if it can be changed. */
  rename?: string;
  /** Items in it without a row of their own. */
  holds?: string[];
  /** The kind's title for a Document, the Item's type for an Item. */
  note?: string;
  /** For a folder or a file: what Save does to it. */
  change?: ProjectEntry['change'];
  was?: string;
}

/** An open Document, as the tree needs it. `path`: its file in the Project, if it has one. */
export interface TreeDoc {
  id: string;
  name: string;
  note: string;
  dir: string;
  path?: string;
  /** The file it only shows: they are one row, the file's. */
  looksAt?: string;
}

export const docKey = (doc: string) => `d:${doc}`;
export const itemKey = (doc: string, item: string) => `i:${doc}:${item}`;
export const pathKey = (path: string) => `f:${path}`;

/** The rows to show. `open` holds the keys of what is expanded: everything is closed until it is opened. */
export function treeRows(folder: FolderData | undefined, docs: readonly TreeDoc[], itemsOf: (doc: string) => OutlineItem[], open: ReadonlySet<string>): Row[] {
  const out: Row[] = [];
  const addDoc = (d: TreeDoc, depth: number, parent?: string, file?: Partial<Row> & { name: string }) => {
    const key = docKey(d.id);
    const items = itemsOf(d.id);
    const expanded = items.length > 0 && open.has(key);
    const under = parent === undefined ? {} : { parent };
    out.push({ key, kind: 'doc', name: d.name, note: d.note, depth, hasChildren: items.length > 0, expanded, dir: d.dir, doc: d.id, ...under, ...file });
    const walk = (list: OutlineItem[], at: number, above: string) => {
      for (const it of list) {
        const k = itemKey(d.id, it.id), kids = it.children ?? [];
        const ex = kids.length > 0 && open.has(k);
        out.push({ key: k, kind: 'item', name: it.name, ...(it.type ? { note: it.type } : {}), ...(it.holds ? { holds: it.holds } : {}), ...(it.rename === undefined ? {} : { rename: it.rename }), depth: at, hasChildren: kids.length > 0, expanded: ex, parent: above, dir: d.dir, doc: d.id, item: it.id });
        if (ex) walk(kids, at + 1, k);
      }
    };
    if (expanded) walk(items, depth + 1, key);
  };
  if (!folder) {
    for (const d of [...docs].sort((a, b) => byName(a.name, b.name))) addDoc(d, 0);
    return out;
  }
  const inDir = new Map<string, TreeDoc[]>(), files = new Set<string>();
  const looks = new Map<string, TreeDoc>(), own = new Set(docs.map(d => d.path));
  for (const d of docs) {
    if (d.looksAt !== undefined && !own.has(d.looksAt) && !looks.has(d.looksAt) && folder.items[d.looksAt]?.kind === 'file') {
      looks.set(d.looksAt, d);
      continue;
    }
    const there = inDir.get(d.dir);
    if (there) there.push(d);
    else inDir.set(d.dir, [d]);
    if (d.path !== undefined) files.add(d.path);
  }
  const walk = (dir: string, depth: number, parent?: string) => {
    const under = parent === undefined ? {} : { parent };
    const leaves: ({ name: string } & ({ path: string } | { doc: TreeDoc }))[] = (inDir.get(dir) ?? []).map(doc => ({ name: doc.name, doc }));
    for (const name of folder.items[dir]?.children ?? []) {
      const path = join(dir, name), node = folder.items[path];
      if (!node) continue;
      if (node.kind === 'file') {
        // A Document's file is the Document.
        if (!files.has(path)) leaves.push({ name, path });
        continue;
      }
      const key = pathKey(path), gone = node.change === 'deleted';
      const expanded = !gone && open.has(key);
      out.push({ key, kind: 'folder', name, depth, hasChildren: !gone, expanded, dir, path, ...under, ...marks(node) });
      if (expanded) walk(path, depth + 1, key);
    }
    for (const x of leaves.sort((a, b) => byName(a.name, b.name))) {
      if ('doc' in x) addDoc(x.doc, depth, parent);
      else if (looks.has(x.path)) addDoc(looks.get(x.path)!, depth, parent, { name: x.name, path: x.path, ...marks(folder.items[x.path]!) });
      else out.push({ key: pathKey(x.path), kind: 'file', name: x.name, depth, hasChildren: false, expanded: false, dir, path: x.path, ...under, ...marks(folder.items[x.path]!) });
    }
  };
  walk('', 0);
  return out;
}
const marks = (n: { change?: ProjectEntry['change']; was?: string }) => ({ ...(n.change ? { change: n.change } : {}), ...(n.was ? { was: n.was } : {}) });

/** Something that has a place in the Project, so it can be moved and deleted: not an Item, nor what is deleted already. */
export const hasPlace = (r: Row | undefined): r is Row => !!r && r.kind !== 'item' && r.change !== 'deleted';

/** It can be given another name here. */
export const canRename = (r: Row | undefined): r is Row => !!r && (r.rename !== undefined || hasPlace(r));

/** What is at a JSON Pointer in a Document's data. */
export const valueAt = (data: Json | undefined, pointer: string) =>
  pointer.split('/').slice(1).reduce<Json | undefined>((at, t) => (at && typeof at === 'object' ? (at as Record<string, Json>)[t.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined), data);

/** The folders that hold something Save has to do, so a closed one can say so. */
export function busyFolders(folder: FolderData | undefined, dirs: Iterable<string>): Set<string> {
  const out = new Set<string>();
  const add = (dir: string) => {
    for (let d = dir; d && !out.has(d); d = d.includes('/') ? d.slice(0, d.lastIndexOf('/')) : '') out.add(d);
  };
  for (const dir of dirs) add(dir);
  for (const [path, n] of Object.entries(folder?.items ?? {})) if (n.change && path.includes('/')) add(path.slice(0, path.lastIndexOf('/')));
  return out;
}

export type TreeMove = { select?: string; toggle?: string; open?: string };

/**
 * Where a key press moves in the rows, as in any tree view. `last`: where the row was that is not there any more, so
 * that the arrows go on from there.
 */
export function treeKeyMove(rows: readonly Row[], at: string | undefined, key: string, last = -1): TreeMove | undefined {
  const i = rows.findIndex(r => r.key === at);
  const r = rows[i];
  const to = (k: number) => rows[Math.max(0, Math.min(rows.length - 1, k))]?.key;
  switch (key) {
    case 'ArrowDown': return { select: to(i < 0 ? Math.max(0, last) : i + 1) };
    case 'ArrowUp': return { select: to(i < 0 ? Math.max(0, last - 1) : i - 1) };
    case 'Home': return { select: to(0) };
    case 'End': return { select: to(rows.length - 1) };
    case 'ArrowRight':
      if (!r?.hasChildren) return undefined;
      if (!r.expanded) return { toggle: r.key };
      return rows[i + 1]?.parent === r.key ? { select: rows[i + 1]!.key } : undefined;
    case 'ArrowLeft':
      if (!r) return undefined;
      if (r.hasChildren && r.expanded) return { toggle: r.key };
      return r.parent ? { select: r.parent } : undefined;
    case 'Enter':
      return r && (r.kind === 'folder' ? (r.hasChildren ? { toggle: r.key } : undefined) : { open: r.key });
    case ' ':
      return r?.hasChildren ? { toggle: r.key } : undefined;
  }
  return undefined;
}

/** The rows between two, for Shift+click: the Items of one Document, or the things with a place. */
export function rowRange(rows: readonly Row[], a: string | undefined, b: string): Row[] {
  const j = rows.findIndex(r => r.key === b), to = rows[j];
  if (!to) return [];
  const list = rows.filter(r => (to.kind === 'item' ? r.kind === 'item' && r.doc === to.doc : hasPlace(r)));
  const from = list.findIndex(r => r.key === a), end = list.indexOf(to);
  return from < 0 || end < 0 ? [to] : list.slice(Math.min(from, end), Math.max(from, end) + 1);
}

/** The folder something dragged over a row would go in: the folder itself, or the one that the row is in. */
export const dropDir = (r: Row | undefined) => (!r ? '' : r.kind === 'folder' && r.change !== 'deleted' ? r.path! : r.dir);

/** Whether these can go to a folder: at least one is not there yet, and none would be inside itself. */
export const canDrop = (moved: readonly Row[], dir: string) =>
  moved.some(r => r.dir !== dir) && !moved.some(r => r.kind === 'folder' && (dir === r.path || dir.startsWith(`${r.path}/`)));
