import { describe as group, expect, it } from 'vitest';
import { describe, emptyFolder, formatSize, loadedFolders, sortEntries, withListing, type FolderData } from '../src/tree';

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
    // What Save does to it is as the listing says now.
    const moved = withListing(data, '', [{ ...f('a.txt'), change: 'moved', was: 'b.txt' }]);
    expect(moved.items['a.txt']).toEqual({ kind: 'file', size: 5, change: 'moved', was: 'b.txt' });
    expect(describe(moved as never, 'a.txt')[0]!.fields.at(-1)).toEqual({ label: 'At the Next Save', value: 'Moved here from b.txt' });
    expect(withListing(moved, '', [f('a.txt')]).items['a.txt']).toEqual({ kind: 'file', size: 5 });
  });
});

group('Properties', () => {
  const data: FolderData = withListing(withListing(withListing(emptyFolder('x', 'proj'), '', [d('src'), d('docs'), f('z.md')]), 'src', [d('lib'), f('main.ts')]), 'src/lib', [f('a.ts')]);

  it('describes a file and a folder for Properties', () => {
    const withStat: FolderData = { ...data, items: { ...data.items, 'src/main.ts': { kind: 'file', size: 2048, modified: 0 } } };
    const [file] = describe(withStat as never, 'src/main.ts');
    expect(file!.fields.slice(0, 4).map(x => `${x.label}=${x.value}`)).toEqual(['Name=main.ts', 'Type=TypeScript file', 'Path=proj/src/main.ts', 'Size=2.0 KB']);
    expect(describe(data as never, 'docs')[0]!.fields.at(-1)).toEqual({ label: 'Contains', value: 'Not opened yet' });
    expect(formatSize(5)).toBe('5 bytes');
    expect(formatSize(3 * 1024 ** 3)).toBe('3.0 GB');
  });
});
