/**
 * Files that come into the app together, dropped or picked (docs/PLAN.md §7.10): what is in a dropped folder, and
 * which of them a file means by an address in it, such as a picture beside a Markdown file.
 */
import { typeOfFile } from './attachments';

/** A file, and its path from where the user took it: only a name if it was not in a dropped folder. */
export interface Incoming {
  path: string;
  file: File;
}

/** More than this is hardly a folder of documents: a disk, or a folder of code. */
const MOST_FILES = 20_000;

/**
 * Whether a drag holds files an app like this can do something with. While it is over the window a browser tells only
 * the types, and none for a folder or an ending it does not know.
 */
export function maybeDocuments(d: DataTransfer | null): boolean {
  if (!d?.types.includes('Files')) return false;
  const items = [...d.items].filter(i => i.kind === 'file');
  return !items.length || items.some(i => !/^(image|audio|video|font)\//.test(i.type));
}

const all = (d: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> => {
  const reader = d.createReader(), out: FileSystemEntry[] = [];
  // A browser gives them a hundred at a time, and none when there are no more.
  return new Promise((resolve, reject) => {
    const next = () => reader.readEntries(some => (some.length ? (out.push(...some), next()) : resolve(out)), reject);
    next();
  });
};

/** Every file of a drop, with those in folders. Call it in the event itself: the drop is empty after that. */
export function gather(d: DataTransfer): Promise<{ files: Incoming[]; folders: string[] }> {
  const files: Incoming[] = [], folders: string[] = [];
  const dirs: FileSystemDirectoryEntry[] = [];
  for (const item of d.items) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry?.();
    const file = entry?.isDirectory ? undefined : item.getAsFile();
    if (entry?.isDirectory) dirs.push(entry as FileSystemDirectoryEntry), folders.push(entry.name);
    else if (file) files.push({ path: file.name, file });
  }
  let seen = 0;
  const walk = async (dir: FileSystemDirectoryEntry, path: string): Promise<Incoming[]> => {
    // Not what other apps keep beside the user's files: .git, .obsidian.
    const here = (await all(dir)).filter(e => !e.name.startsWith('.') && e.name !== 'node_modules');
    if ((seen += here.length) > MOST_FILES) throw new Error(`it holds more than ${MOST_FILES.toLocaleString('en')} files.`);
    here.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const found = here.map(async e => {
      const at = `${path}/${e.name}`;
      if (e.isDirectory) return walk(e as FileSystemDirectoryEntry, at);
      return [{ path: at, file: await new Promise<File>((resolve, reject) => (e as FileSystemFileEntry).file(resolve, reject)) }];
    });
    return (await Promise.all(found)).flat();
  };
  return (async () => {
    for (const dir of dirs) files.push(...(await walk(dir, dir.name)));
    return { files, folders };
  })();
}

const same = (path: string) => path.normalize('NFC').toLowerCase();

/** The path that an address in the file at `from` means; `..` stops at the top. Nothing for one on the web or a disk. */
export function pathOfAddress(from: string, address: string): string | undefined {
  if (/^([a-z][a-z0-9+.-]*:|[\\/])/i.test(address.trim())) return undefined;
  const plain = address.trim().split(/[?#]/)[0]!.replace(/\\/g, '/');
  let path = plain;
  try {
    path = decodeURIComponent(plain);
  } catch {
    // A percent sign that is only that.
  }
  const at = from.split('/').slice(0, -1);
  for (const p of path.split('/')) {
    if (p === '..') at.pop();
    else if (p && p !== '.') at.push(p);
  }
  return path.split('/').pop() ? at.join('/') : undefined;
}

/**
 * The file that an address in the file at `from` means, among those that came with it: the one at that place, or else
 * the only one of that name, for files dropped without their folders. Nothing for an address on the web or a disk.
 */
export function besideOf(from: string, address: string, files: readonly Incoming[]): File | undefined {
  const path = pathOfAddress(from, address);
  if (path === undefined) return undefined;
  const name = path.split('/').pop()!;
  const there = files.find(f => same(f.path) === same(path));
  const named = there ? [there] : files.filter(f => same(f.path.split('/').pop()!) === same(name));
  const file = named.length === 1 ? named[0]!.file : undefined;
  return file && !file.type ? new File([file], file.name, { type: typeOfFile(file.name) }) : file;
}
