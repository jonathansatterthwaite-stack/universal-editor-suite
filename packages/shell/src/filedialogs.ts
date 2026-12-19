/**
 * Save a file and open some through the window's own file dialogs (File System Access API in Chromium), falling back to
 * a download and an `<input type=file>` elsewhere. Call from a click or a key press.
 */
type Picker = {
  showSaveFilePicker?: (o: object) => Promise<{ createWritable(): Promise<{ write(t: Blob): Promise<void>; close(): Promise<void> }> }>;
  showOpenFilePicker?: (o: object) => Promise<{ getFile(): Promise<File> }[]>;
};

/** A kind of file, as the dialogs show it: a name, such as Workspace or Markdown, and its endings, such as `.md`. */
export interface FileType {
  title: string;
  extensions: string[];
}

/**
 * Save a file and open some: what the shell uses for Workspaces, themes, and importing and exporting Documents. A host
 * app with dialogs of its own (the desktop app's, through Rust) passes them as `ShellOptions.fileDialogs`.
 */
export interface FileDialogs {
  /** False if the user cancelled. */
  save(view: Window, name: string, data: Blob | string, type: FileType): Promise<boolean>;
  /** None if the user cancelled. The first type is the one the dialog starts with. Only one file, unless `many`. */
  open(view: Window, types: FileType[], many?: boolean): Promise<File[]>;
}

const MIME: Record<string, string> = {
  '.json': 'application/json', '.md': 'text/markdown', '.markdown': 'text/markdown', '.html': 'text/html', '.htm': 'text/html', '.txt': 'text/plain',
  '.csv': 'text/csv', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf',
};
const mimeOf = (ext: string) => MIME[ext] ?? 'application/octet-stream';
const pickerTypes = (types: FileType[]) =>
  types.map(t => {
    const accept: Record<string, string[]> = {};
    for (const x of t.extensions) (accept[mimeOf(x)] ??= []).push(x);
    return { description: t.title, accept };
  });
const aborted = (e: unknown) => (e as { name?: string })?.name === 'AbortError';
/** The browser shows its dialogs only for a short time after a click, which making a large file can use up. */
const tooLate = (e: unknown) => (e as { name?: string })?.name === 'SecurityError';

export const browserFileDialogs: FileDialogs = {
  async save(view, name, data, type) {
    const p = view as Window & Picker;
    const file = new Blob([data], { type: mimeOf(type.extensions[0] ?? '') });
    if (p.showSaveFilePicker) {
      try {
        const h = await p.showSaveFilePicker({ suggestedName: name, types: pickerTypes([type]) });
        const w = await h.createWritable();
        await w.write(file);
        await w.close();
        return true;
      } catch (e) {
        if (aborted(e)) return false;
        if (!tooLate(e)) throw e;
      }
    }
    const a = view.document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  },
  async open(view, types, many = false) {
    const p = view as Window & Picker;
    if (p.showOpenFilePicker) {
      try {
        return await Promise.all((await p.showOpenFilePicker({ types: pickerTypes(types), multiple: many })).map(h => h.getFile()));
      } catch (e) {
        if (aborted(e)) return [];
        throw e;
      }
    }
    return new Promise(resolve => {
      const i = view.document.createElement('input');
      i.type = 'file';
      i.multiple = many;
      i.accept = [...new Set(types.flatMap(t => t.extensions))].join(',');
      i.addEventListener('change', () => resolve([...(i.files ?? [])]));
      i.addEventListener('cancel', () => resolve([]));
      i.click();
    });
  },
};

/**
 * The text in a file from anywhere. It is UTF-8 unless the file says otherwise: with a byte order mark, or with a
 * character set named near its start, as in HTML. What is not UTF-8 and says nothing is taken for Western Windows text.
 */
export async function decodeText(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const as = (label: string, fatal = false) => new TextDecoder(label, { fatal }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return as('utf-16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return as('utf-16be');
  try {
    return as('utf-8', true);
  } catch {
    const label = /charset\s*=\s*["']?([\w-]+)/i.exec(String.fromCharCode(...bytes.subarray(0, 1024)))?.[1];
    try {
      if (label && !/^utf-?8$/i.test(label)) return as(label);
    } catch {
      // A character set nobody knows.
    }
    return as('windows-1252');
  }
}
