import { describe, expect, it } from 'vitest';
import type { OutlineItem, ProjectEntry } from '@chimerikal/plugin-api';
import { busyFolders, canDrop, canRename, dropDir, hasPlace, rowRange, treeKeyMove, treeRows, valueAt, type TreeDoc } from '../src/rows';
import { emptyFolder, withListing, type FolderData } from '../src/tree';

const f = (name: string, more: Partial<ProjectEntry> = {}): ProjectEntry => ({ name, kind: 'file', ...more });
const d = (name: string, more: Partial<ProjectEntry> = {}): ProjectEntry => ({ name, kind: 'folder', ...more });
const doc = (id: string, name: string, dir = '', path?: string): TreeDoc => ({ id, name, note: 'scene', dir, ...(path ? { path } : {}) });
const items: Record<string, OutlineItem[]> = { a: [{ id: 'sun', name: 'Sun' }, { id: 'grp', name: 'Group', children: [{ id: 'x', name: 'X' }] }, { id: 'tree', name: 'Tree' }] };
const itemsOf = (id: string) => items[id] ?? [];
const show = (rows: ReturnType<typeof treeRows>) => rows.map(r => `${'  '.repeat(r.depth)}${r.name}${r.change ? ` (${r.change})` : ''}`);

const folder: FolderData = [
  ['', [d('src'), d('art'), d('old', { change: 'deleted' }), f('z.md'), f('file10'), f('file2'), f('Hall.scene.json')]],
  ['art', [f('Yard.scene.json'), f('ref.png', { change: 'moved', was: 'ref.png' }), d('in', { change: 'new' })]],
].reduce((at, [path, list]) => withListing(at, path as string, list as ProjectEntry[]), emptyFolder('x', 'proj'));
const docs = [doc('b', 'Yard', 'art', 'art/Yard.scene.json'), doc('a', 'Hall', '', 'Hall.scene.json'), doc('n', 'file3'), doc('m', 'Notes', 'art/in')];

describe('the tree', () => {
  it('is the Documents alone while no folder is open', () => {
    expect(show(treeRows(undefined, docs, itemsOf, new Set()))).toEqual(['file3', 'Hall', 'Notes', 'Yard']);
    const open = treeRows(undefined, docs, itemsOf, new Set(['d:a', 'i:a:grp']));
    expect(show(open)).toEqual(['file3', 'Hall', '  Sun', '  Group', '    X', '  Tree', 'Notes', 'Yard']);
    expect(open[4]).toMatchObject({ kind: 'item', doc: 'a', item: 'x', parent: 'i:a:grp' });
  });

  it('is the folder, with each Document in its place under its own name', () => {
    expect(show(treeRows(folder, docs, itemsOf, new Set()))).toEqual(['art', 'old (deleted)', 'src', 'file2', 'file3', 'file10', 'Hall', 'z.md']);
    const rows = treeRows(folder, docs, itemsOf, new Set(['f:art', 'f:art/in', 'f:old']));
    expect(show(rows).slice(0, 6)).toEqual(['art', '  in (new)', '    Notes', '  ref.png (moved)', '  Yard', 'old (deleted)']);
    expect(rows[2]).toMatchObject({ key: 'd:m', dir: 'art/in', parent: 'f:art/in' });
    expect(rows[3]).toMatchObject({ key: 'f:art/ref.png', was: 'ref.png', dir: 'art' });
    expect(rows[5]).toMatchObject({ hasChildren: false, expanded: false });
  });

  it('shows a file and the Document that only shows it as one row, unless the file is open as something else', () => {
    const seen: TreeDoc = { id: 'a', name: 'z', note: 'scene', dir: '', looksAt: 'z.md' };
    const row = (docs: TreeDoc[]) => treeRows(folder, docs, itemsOf, new Set()).filter(r => r.name.startsWith('z'));
    expect(row([seen])).toMatchObject([{ key: 'd:a', kind: 'doc', name: 'z.md', path: 'z.md', doc: 'a', hasChildren: true }]);
    expect(row([seen, doc('t', 'z.md', '', 'z.md')]).map(r => [r.key, r.path])).toEqual([['d:a', undefined], ['d:t', undefined]]);
    // Its file is not in the folder any more.
    expect(row([{ ...seen, looksAt: 'gone.md' }]).map(r => r.key)).toEqual(['d:a', 'f:z.md']);
  });
  it('knows which Items can be renamed, and what they are called now', () => {
    const rows = treeRows(undefined, [doc('q', 'Q')], () => [{ id: '1', name: '[\'k\'] = 5', rename: '/a~1b/0/k' }, { id: '2', name: '[0]' }], new Set(['d:q']));
    expect(rows.map(canRename)).toEqual([true, true, false]);
    expect([valueAt({ 'a/b': [{ k: 'k' }] }, rows[1]!.rename!), valueAt({}, '/x/y')]).toEqual(['k', undefined]);
  });

  it('says which folders hold something to save', () => {
    expect([...busyFolders(folder, ['src/a/b'])].sort()).toEqual(['art', 'src', 'src/a', 'src/a/b']);
    expect(busyFolders(undefined, ['']).size).toBe(0);
  });

  it('moves with the keys as any tree does', () => {
    const rows = treeRows(folder, docs, itemsOf, new Set(['f:art', 'd:a']));
    const key = (at: string | undefined, k: string, last?: number) => treeKeyMove(rows, at, k, last);
    expect(key('f:art', 'ArrowRight')).toEqual({ select: 'f:art/in' });
    expect(key('f:src', 'ArrowRight')).toEqual({ toggle: 'f:src' });
    expect(key('f:old', 'ArrowRight')).toBeUndefined();
    expect(key('d:b', 'ArrowLeft')).toEqual({ select: 'f:art' });
    expect(key('i:a:sun', 'ArrowLeft')).toEqual({ select: 'd:a' });
    expect(key('d:a', 'ArrowLeft')).toEqual({ toggle: 'd:a' });
    expect(key('f:art', 'Enter')).toEqual({ toggle: 'f:art' });
    expect(key('i:a:sun', 'Enter')).toEqual({ open: 'i:a:sun' });
    expect(key('f:z.md', 'Enter')).toEqual({ open: 'f:z.md' });
    expect(key('d:n', ' ')).toBeUndefined();
    expect(key('f:z.md', 'ArrowDown')).toEqual({ select: 'f:z.md' });
    expect(key(undefined, 'ArrowDown')).toEqual({ select: 'f:art' });
    // The row that was third is gone: the arrows go on from there.
    expect(key('d:gone', 'ArrowDown', 2)).toEqual({ select: rows[2]!.key });
    expect(key('d:gone', 'ArrowUp', 2)).toEqual({ select: rows[1]!.key });
  });

  it('picks a range of Items in one Document, or of things with a place', () => {
    const rows = treeRows(folder, docs, itemsOf, new Set(['d:a']));
    expect(rowRange(rows, 'i:a:tree', 'i:a:sun').map(r => r.item)).toEqual(['sun', 'grp', 'tree']);
    expect(rowRange(rows, 'f:art', 'i:a:grp').map(r => r.item)).toEqual(['grp']);
    expect(rowRange(rows, 'd:n', 'f:z.md').map(r => r.name)).toEqual(['file3', 'file10', 'Hall', 'z.md']);
    expect(rowRange(rows, 'f:z.md', 'f:art').map(r => r.name)).not.toContain('old');
    expect(rowRange(rows, undefined, 'd:a').map(r => r.name)).toEqual(['Hall']);
  });

  it('knows where a drag can end', () => {
    const rows = treeRows(folder, docs, itemsOf, new Set(['f:art', 'd:a']));
    const at = (key: string) => rows.find(r => r.key === key)!;
    expect(['f:art', 'd:b', 'i:a:sun', 'f:old'].map(k => dropDir(at(k)))).toEqual(['art', 'art', '', '']);
    expect(dropDir(undefined)).toBe('');
    expect(canDrop([at('d:a')], 'art')).toBe(true);
    expect(canDrop([at('d:a')], '')).toBe(false);
    expect(canDrop([at('f:art')], 'art/in')).toBe(false);
    expect(canDrop([at('f:art'), at('d:a')], 'art')).toBe(false);
    expect(canDrop([at('f:src')], 'art')).toBe(true);
    expect([hasPlace(at('i:a:sun')), hasPlace(at('f:old')), hasPlace(at('d:a'))]).toEqual([false, false, true]);
  });
});
