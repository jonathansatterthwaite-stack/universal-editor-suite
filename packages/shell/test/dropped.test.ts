import { describe, expect, it } from 'vitest';
import { besideOf, gather, maybeDocuments, type Incoming } from '../src/dropped';

const at = (path: string, type = ''): Incoming => ({ path, file: new File([path], path.split('/').pop()!, { type }) });

describe('a file beside another', () => {
  const files = [at('Notes/trip.md'), at('Notes/pics/Moon 1.PNG'), at('Notes/pics/a.png', 'image/png'), at('Notes/old/a.png', 'image/png'), at('Notes/old/100%.png'), at('Notes/caf\u00e9.png')];
  const find = async (address: string, from = 'Notes/trip.md', of = files) => {
    const f = besideOf(from, address, of);
    return f && [await f.text(), f.type];
  };

  it('is found by its place, however it is written', async () => {
    expect(await find('pics/Moon%201.png')).toEqual(['Notes/pics/Moon 1.PNG', 'image/png']);
    expect(await find('./pics/../pics/a.png?v=2#x')).toEqual(['Notes/pics/a.png', 'image/png']);
    expect(await find('old\\a.png')).toEqual(['Notes/old/a.png', 'image/png']);
    expect(await find('../pics/a.png', 'Notes/old/x.md')).toEqual(['Notes/pics/a.png', 'image/png']);
    expect(await find('old/100%.png')).toEqual(['Notes/old/100%.png', 'image/png']);
    // A Mac writes the accent as a letter of its own.
    expect(await find('cafe\u0301.png')).toEqual(['Notes/caf\u00e9.png', 'image/png']);
  });

  it('is found by its name if only one has it: files dropped without their folders', async () => {
    expect(await find('assets/moon 1.png')).toEqual(['Notes/pics/Moon 1.PNG', 'image/png']);
    expect(await find('elsewhere/a.png')).toBeUndefined();
    expect(await find('pics/b.png', 'n.md', [at('n.md'), at('b.png')])).toEqual(['b.png', 'image/png']);
  });

  it('is nothing on the web or a disk', async () => {
    for (const a of ['https://x.y/a.png', '//x.y/Moon 1.png', 'file:///C:/Moon%201.png', 'C:\\pics\\Moon 1.png', '/pics/Moon 1.png', 'data:image/png;base64,AA', '', '#a', '..']) expect(await find(a), a).toBeUndefined();
  });
});

describe('a drop', () => {
  const drag = (types: string[], items: object[]) => ({ types, items }) as unknown as DataTransfer;
  const file = (type: string) => ({ kind: 'file', type });

  it('may be documents unless every file is known to be something else', () => {
    expect(maybeDocuments(drag(['Files'], [file('')]))).toBe(true);
    expect(maybeDocuments(drag(['Files'], [file('image/png'), file('text/markdown')]))).toBe(true);
    expect(maybeDocuments(drag(['Files'], [file('image/png'), file('video/mp4')]))).toBe(false);
    expect(maybeDocuments(drag(['Files'], []))).toBe(true);
    expect(maybeDocuments(drag(['text/plain'], [{ kind: 'string', type: 'text/plain' }]))).toBe(false);
    expect(maybeDocuments(null)).toBe(false);
  });

  type Tree = { [name: string]: Tree | null };
  const entry = (name: string, tree: Tree | null): object =>
    tree
      ? {
          name, isDirectory: true,
          createReader: () => {
            const all = Object.entries(tree).map(([n, t]) => entry(n, t));
            return { readEntries: (ok: (e: object[]) => void) => setTimeout(() => ok(all.splice(0, 100))) };
          },
        }
      : { name, isDirectory: false, file: (ok: (f: File) => void) => ok(new File([''], name)) };
  const item = (name: string, tree: Tree | null) => ({ kind: 'file', webkitGetAsEntry: () => entry(name, tree), getAsFile: () => new File([''], name) });

  it('holds what is in its folders, in order, without what other apps keep there', async () => {
    const many = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`n${i}.md`, null]));
    const got = await gather(drag(['Files'], [item('loose.md', null), { kind: 'string' }, item('Vault', { '.obsidian': { 'app.json': null }, '.DS_Store': null, node_modules: { 'x.md': null }, b: { 'in.md': null }, 'a10.md': null, 'a2.md': null }), item('Many', many)]));
    expect(got.folders).toEqual(['Vault', 'Many']);
    expect(got.files.slice(0, 4).map(f => f.path)).toEqual(['loose.md', 'Vault/a2.md', 'Vault/a10.md', 'Vault/b/in.md']);
    expect(got.files).toHaveLength(254);
  });
});
