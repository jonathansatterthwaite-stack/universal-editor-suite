import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { after, back, deletions, forward, inside, readChanges, results, withChange, type FolderChange } from '../src/changes';

/** A disk as a map of paths to what they are; every path's folders are on it too. */
type Disk = Map<string, string>;
const START: Disk = new Map([['a', 'dir a'], ['a/x', 'ax'], ['a/y', 'ay'], ['b', 'dir b'], ['b/x', 'bx'], ['b/in', 'dir in'], ['b/in/z', 'z'], ['t', 't']]);
const parent = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const isDir = (v: string | undefined) => !!v && /^(dir|new)/.test(v);

/** Do a change to the disk, or undefined if it cannot be done there. */
function carry(disk: Disk, c: FolderChange): Disk | undefined {
  const free = (p: string) => !disk.has(p) && (!parent(p) || isDir(disk.get(parent(p))));
  if (c.op === 'make') return free(c.path) ? new Map([...disk, [c.path, 'new']]) : undefined;
  const at = c.op === 'move' ? c.from : c.path;
  if (!disk.has(at)) return undefined;
  if (c.op === 'move' && (!free(c.to) || inside(c.to, c.from) !== undefined)) return undefined;
  return new Map([...disk].flatMap(([p, v]) => { const now = after(c, p); return now === undefined ? [] : [[now, v] as const]; }));
}
const sorted = (d: Disk) => [...d].sort(([a], [b]) => (a < b ? -1 : 1));

const path = fc.constantFrom('a', 'a/x', 'a/y', 'a/n', 'b', 'b/x', 'b/in', 'b/in/z', 'a/in', 'c', 'c/x', 'c/in', 'c/in/z', 't', 'n', 'b/in/n');
const change: fc.Arbitrary<FolderChange> = fc.oneof(
  fc.record({ op: fc.constant('make' as const), path }),
  fc.record({ op: fc.constant('move' as const), from: path, to: path, kind: fc.constant('file' as const) }),
  fc.record({ op: fc.constant('move' as const), from: path, to: path, kind: fc.constant('file' as const) }),
  fc.record({ op: fc.constant('delete' as const), path, kind: fc.constant('file' as const) }),
);

describe('changes to the folder', () => {
  it('end up the same made short, and each place is found both ways', () => {
    let used = 0;
    fc.assert(
      fc.property(fc.array(change, { maxLength: 40 }), tries => {
        let want: Disk = START, list: FolderChange[] = [];
        for (const c of tries) {
          const next = carry(want, c);
          if (!next) continue;
          used++;
          want = next;
          list = withChange(list, c);
        }
        let got: Disk | undefined = START;
        for (const c of list) {
          got = carry(got!, c);
          expect(got, `${JSON.stringify(c)} of ${JSON.stringify(list)}`).toBeDefined();
        }
        expect(sorted(got!)).toEqual(sorted(want));
        for (const [p, v] of START) {
          const now = forward(list, p);
          // Every value on the disk at the start is there once.
          expect(now === undefined ? undefined : want.get(now)).toBe(now === undefined ? undefined : v);
          if (now !== undefined) expect(back(list, now)).toBe(p);
        }
        for (const [p, v] of want) if (v === 'new') expect(back(list, p)).toBeUndefined();
        for (const [p, r] of results(list)) expect(want.has(p), p).toBe(true), expect(r.change === 'new').toBe(want.get(p) === 'new');
      }),
      { numRuns: 4000 },
    );
    expect(used).toBeGreaterThan(2000);
  });

  it('leave nothing to save when they cancel out', () => {
    const make = (...cs: FolderChange[]) => cs.reduce<FolderChange[]>(withChange, []);
    const mv = (from: string, to: string): FolderChange => ({ op: 'move', from, to, kind: 'file' });
    expect(make(mv('t', 'u'), mv('u', 't'))).toEqual([]);
    expect(make(mv('t', 'u'), mv('u', 'a/u'))).toEqual([mv('t', 'a/u')]);
    expect(make({ op: 'make', path: 'New Folder' }, mv('New Folder', 'art'))).toEqual([{ op: 'make', path: 'art' }]);
    expect(make({ op: 'make', path: 'art' }, { op: 'make', path: 'art/in' }, { op: 'delete', path: 'art', kind: 'folder' })).toEqual([]);
    expect(make(mv('t', 'u'), { op: 'delete', path: 'u', kind: 'file' })).toEqual([{ op: 'delete', path: 't', kind: 'file' }]);
    // Something moved into the new folder: it goes with it, so both are still to be done.
    expect(make({ op: 'make', path: 'art' }, mv('t', 'art/t'), { op: 'delete', path: 'art', kind: 'folder' })).toHaveLength(3);
    expect(make({ op: 'delete', path: 'a/x', kind: 'file' }, mv('a', 'c'))).toHaveLength(2);
  });

  it('say where what was deleted would be', () => {
    expect(deletions([{ op: 'delete', path: 'a/x', kind: 'file' }, { op: 'move', from: 'a', to: 'b/a', kind: 'folder' }])).toEqual([{ path: 'b/a/x', kind: 'file' }]);
    expect(deletions([{ op: 'delete', path: 'a/x', kind: 'file' }, { op: 'delete', path: 'a', kind: 'folder' }])).toEqual([{ path: 'a', kind: 'folder' }]);
  });

  it('are read from a session up to the first that is not one', () => {
    const ok: FolderChange[] = [{ op: 'make', path: 'a' }, { op: 'move', from: 'x', to: 'a/x', kind: 'folder', started: true }];
    expect(readChanges([...ok, { op: 'move', from: 1 }, { op: 'make', path: 'b' }])).toEqual(ok);
    expect(readChanges('no')).toEqual([]);
  });
});
