/**
 * Save and open one text file through the window's own file dialogs (File System Access API in Chromium, which
 * includes WebView2), falling back to a download and an `<input type=file>` elsewhere. Call from a click.
 */
type Picker = {
  showSaveFilePicker?: (o: object) => Promise<{ createWritable(): Promise<{ write(t: string): Promise<void>; close(): Promise<void> }> }>;
  showOpenFilePicker?: (o: object) => Promise<{ getFile(): Promise<File> }[]>;
};
/**
 * Save and open one text file: what the shell uses for Workspace and theme files. A host app with dialogs of its own
 * (the desktop app's, through Rust) passes them as `ShellOptions.textFiles`; these are the browser's.
 */
export interface TextFiles {
  /** False if the user cancelled. `what` names the kind of file in the dialog, such as Workspace or Theme. */
  save(view: Window, name: string, text: string, what: string): Promise<boolean>;
  /** Undefined if the user cancelled. */
  open(view: Window, what: string): Promise<{ name: string; text: string } | undefined>;
}
export const browserTextFiles: TextFiles = { save: (v, n, t, w) => saveTextFile(v, n, t, w), open: (v, w) => openTextFile(v, w) };

/** `what` names the kind of file in the dialog, such as Workspace or Theme. */
const types = (what: string) => [{ description: what, accept: { 'application/json': ['.json'] } }];
const aborted = (e: unknown) => (e as { name?: string })?.name === 'AbortError';

/** False if the user cancelled. */
export async function saveTextFile(view: Window, name: string, text: string, what = 'Workspace'): Promise<boolean> {
  const p = view as Window & Picker;
  if (p.showSaveFilePicker) {
    try {
      const h = await p.showSaveFilePicker({ suggestedName: name, types: types(what) });
      const w = await h.createWritable();
      await w.write(text);
      await w.close();
      return true;
    } catch (e) {
      if (aborted(e)) return false;
      throw e;
    }
  }
  const a = view.document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}

/** Undefined if the user cancelled. */
export async function openTextFile(view: Window, what = 'Workspace'): Promise<{ name: string; text: string } | undefined> {
  const p = view as Window & Picker;
  if (p.showOpenFilePicker) {
    try {
      const [h] = await p.showOpenFilePicker({ types: types(what), multiple: false });
      const f = await h!.getFile();
      return { name: f.name, text: await f.text() };
    } catch (e) {
      if (aborted(e)) return undefined;
      throw e;
    }
  }
  return new Promise(resolve => {
    const i = view.document.createElement('input');
    i.type = 'file';
    i.accept = '.json,application/json';
    i.addEventListener('change', async () => {
      const f = i.files?.[0];
      resolve(f ? { name: f.name, text: await f.text() } : undefined);
    });
    i.addEventListener('cancel', () => resolve(undefined));
    i.click();
  });
}
