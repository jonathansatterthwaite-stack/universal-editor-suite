import { describe as group, expect, it } from 'vitest';
import { describe, emptyFolder, formatSize, keyMove, loadedFolders, rangeBetween, rows, sortEntries, withListing, type FolderData } from '../src/tree';

const f = (name: string) => ({ name, kind: 'file' as const });
const d = (name: string) => ({ name, kind: 'folder' as const });

group('a folder as a Document', () => {
  it('sorts folders first, then names as people count', () => {
    expect(sortEntries([f('b.ts'), d('src'), f('file10'), f('file2'), d('Apps'), f('A.md')]).map(e => e.name)).toEqual(['Apps', 'src', 'A.md', 'b.ts', 'file2', 'file10']);
  });

  it('adds a listing, hides excluded names, and drops what is gone with everything inside it', () => {
    let data = withListing(emptyFolder('x', 'proj'), '', [d('src'), d('.git'), f('README.md')]);
    data = withListing(data, 'src', [d('lib'), f('main.ts')]);
    data = withListing(data, 'src/lib', [f('a.ts')]);
    expect(Object.keys(data.items).sort()).toEqual(['', 'README.md', 'src', 'src/lib', 'src/lib/a.ts', 'src/main.ts']);
    expect(loadedFolders(data)).toEqual(['', 'src', 'src/lib']);
    // lib is deleted on disk, and main.ts became a folder
    data = withListing(data, 'src', [d('main.ts')]);
    expect(Object.keys(data.items).sort()).toEqual(['', 'README.md', 'src', 'src/main.ts']);
    expect(data.items['src/main.ts']).toEqual({ kind: 'folder' });
  });

  it('keeps what it knew about entries that are still there', () => {
    let data = withListing(emptyFolder('x', 'proj'), '', [f('a.txt')]);
    data = { ...data, items: { ...data.items, 'a.txt': { kind: 'file', size: 5 } } };
    expect(withListing(data, '', [f('a.txt'), f('b.txt')]).items['a.txt']).toEqual({ kind: 'file', size: 5 });
  });
});

group('rows and keys', () => {
  const data: FolderData = withListing(withListing(withListing(emptyFolder('x', 'proj'), '', [d('src'), d('docs'), f('z.md')]), 'src', [d('lib'), f('main.ts')]), 'src/lib', [f('a.ts')]);
  const open = rows(data, new Set(['src', 'src/lib']));

  it('shows the contents of expanded folders only', () => {
    expect(rows(data, new Set()).map(r => r.path)).toEqual(['docs', 'src', 'z.md']);
    expect(open.map(r => `${r.depth}:${r.path}`)).toEqual(['0:docs', '0:src', '1:src/lib', '2:src/lib/a.ts', '1:src/main.ts', '0:z.md']);
  });

  it('moves like VS Code: right opens then enters, left closes then goes up', () => {
    const closed = rows(data, new Set());
    expect(keyMove(closed, 'src', 'ArrowRight')).toEqual({ toggle: 'src' });
    expect(keyMove(open, 'src', 'ArrowRight')).toEqual({ select: 'src/lib' });
    expect(keyMove(open, 'src/lib/a.ts', 'ArrowLeft')).toEqual({ select: 'src/lib' });
    expect(keyMove(open, 'src/lib', 'ArrowLeft')).toEqual({ toggle: 'src/lib' });
    expect(keyMove(open, 'z.md', 'ArrowLeft')).toBeUndefined();
    expect(keyMove(open, 'z.md', 'ArrowDown')).toEqual({ select: 'z.md' });
    expect(keyMove(open, undefined, 'ArrowDown')).toEqual({ select: 'docs' });
    expect(keyMove(open, 'docs', 'End')).toEqual({ select: 'z.md' });
    expect(rangeBetween(open, 'src/main.ts', 'src/lib')).toEqual(['src/lib', 'src/lib/a.ts', 'src/main.ts']);
  });

  it('describes a file and a folder for Properties', () => {
    const withStat: FolderData = { ...data, items: { ...data.items, 'src/main.ts': { kind: 'file', size: 2048, modified: 0 } } };
    const [file] = describe(withStat as never, 'src/main.ts');
    expect(file!.fields.slice(0, 4).map(x => `${x.label}=${x.value}`)).toEqual(['Name=main.ts', 'Type=TypeScript file', 'Path=proj/src/main.ts', 'Size=2.0 KB']);
    expect(describe(data as never, 'docs')[0]!.fields.at(-1)).toEqual({ label: 'Contains', value: 'Not opened yet' });
    expect(formatSize(5)).toBe('5 bytes');
    expect(formatSize(3 * 1024 ** 3)).toBe('3.0 GB');
  });
});
