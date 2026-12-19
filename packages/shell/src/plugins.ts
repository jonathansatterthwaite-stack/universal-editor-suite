/**
 * Plugins from outside the app (docs/PLAN.md §6.3, milestone 5; ADR-0007). Three places a Plugin comes from:
 *
 * - **app**: built into the host app (`ShellOptions.plugins`).
 * - **installed**: copied into the **Plugins folder** (`PluginStore`): the browser's private storage, or a folder in
 *   the desktop app's app-data folder, where a Plugin's folder can also be dropped by hand.
 * - **linked**: a folder on disk, for writing a Plugin. It is read from there, and loaded again whenever its files
 *   change (hot reload).
 *
 * An installed or linked Plugin is a folder with `plugin.json` and its code: one ES module (`main`) with no imports,
 * loaded from its text. The user can turn any Plugin off (except the one that shows Preferences), and that is kept
 * in `plugins.json` with the linked folders. Nothing here is an Undo step, as in Blender.
 */
import { validateManifest, type PluginRegistry, type PluginStatus } from '@chimerikal/core';
import { API_VERSION, type Plugin, type PluginManifest, type PluginModule } from '@chimerikal/plugin-api';
import type { HostFiles } from './files';

/** The Plugins folder: one folder per installed Plugin, named by its id. Paths inside use `/`. */
export interface PluginStore {
  /** Where it is, to tell the user (a path on disk). */
  where?: string;
  /** The folders in it. */
  list(): Promise<string[]>;
  /** A file's text; undefined if it does not exist. */
  read(dir: string, path: string): Promise<string | undefined>;
  /** Make the folder hold exactly these files. */
  write(dir: string, files: Record<string, string>): Promise<void>;
  remove(dir: string): Promise<void>;
}

export type PluginSource = 'app' | 'installed' | 'linked';

/** One Plugin as Preferences lists it. */
export interface PluginRow {
  /** Its id; for a folder whose manifest cannot be read, the folder's name. */
  id: string;
  name: string;
  version: string;
  description?: string;
  source: PluginSource;
  /** Not turned off by the user. */
  enabled: boolean;
  /** `off`: turned off. `access`: a linked folder the browser must be allowed to read again. `broken`: it cannot be added. */
  status: PluginStatus | 'off' | 'access' | 'broken';
  error?: string;
  permissions: string[];
  /** Cannot be turned off: the host app needs it. */
  required: boolean;
  /** A linked Plugin's folder name. */
  folder?: string;
}

interface Rec {
  key: string;
  source: PluginSource;
  manifest?: PluginManifest;
  plugin?: Plugin;
  /** The Plugins-folder folder, or the linked folder's id. */
  dir?: string;
  /** Why it cannot be added. */
  problem?: string;
  /** Linked: what its files looked like when read, to see them change. */
  stamp?: string;
}

interface State {
  version: 1;
  disabled: string[];
  linked: string[];
}

export interface PluginManagerOptions {
  registry: PluginRegistry;
  builtIn: Plugin[];
  store?: PluginStore;
  files: HostFiles;
  read(): Promise<unknown>;
  write(text: string): Promise<void>;
  notify(message: string, o?: { kind?: 'info' | 'error' }): void;
  confirm(message: string): Promise<boolean>;
  /** Plugins the host app cannot do without. */
  required(): string[];
  /**
   * Its Editor types are about to change: close their editors, keeping their state. Returns a function that opens
   * them again, once the change is made.
   */
  restart(types: string[]): () => void;
  /** Before a Plugin is taken out: remember which Plugin its Editor types come from, so Placeholders can name it. */
  forget(manifest: PluginManifest): void;
  /** How often to look at linked folders, in ms (0: never). */
  watch?: number;
  /** Run a Plugin's code from its text (default `importCode`). */
  run?: (code: string, name: string) => Promise<PluginModule>;
}

export interface PluginManager {
  /** Read `plugins.json`, the Plugins folder and the linked folders, and add every Plugin not turned off. */
  start(): Promise<string[]>;
  rows(): PluginRow[];
  /** Whether the Plugin is known here and turned off. */
  isOff(id: string): boolean;
  /** Pick a folder and install the Plugin in it (from a click). */
  install(): Promise<boolean>;
  /** Pick a folder and run the Plugin in it from there, loading it again when it changes (from a click). */
  link(): Promise<boolean>;
  setEnabled(id: string, on: boolean): Promise<boolean>;
  /** Uninstall, or unlink. */
  remove(id: string): Promise<boolean>;
  /** Read it again and start it again. */
  reload(id: string): Promise<boolean>;
  /** Ask again for access to a linked folder (from a click). */
  reconnect(id: string): Promise<boolean>;
  /** Look at the linked folders now; reload those that changed. */
  check(): Promise<void>;
  onChange(f: () => void): () => void;
  dispose(): void;
}

const STATE_VERSION = 1;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A path inside a Plugin's folder: no `..`, no drive, no backslashes. */
export function safePath(p: string): string | undefined {
  const parts = p.replace(/^\.\//, '').split('/');
  return parts.every(x => x && x !== '.' && x !== '..' && !/[\\:*?"<>|]/.test(x)) ? parts.join('/') : undefined;
}

/** Read `plugin.json`. */
export function readManifest(text: string | undefined): { manifest: PluginManifest } | { error: string } {
  if (text === undefined) return { error: 'it has no plugin.json' };
  let m: unknown;
  try {
    m = JSON.parse(text);
  } catch {
    return { error: 'its plugin.json is not JSON' };
  }
  const errs = validateManifest(m, API_VERSION);
  if (errs.length) return { error: errs.join(' ') };
  const manifest = m as PluginManifest;
  if (!manifest.main) return { error: `Plugin ${manifest.id}: its manifest does not say where its code is (main).` };
  if (!safePath(manifest.main)) return { error: `Plugin ${manifest.id}: main must be a path inside its folder.` };
  return { manifest };
}

/**
 * Run a Plugin's code from its text: one ES module, imported from a `blob:` URL. It cannot import anything, since
 * there is nowhere to import from, so the error says so.
 */
export async function importCode(text: string, name: string): Promise<PluginModule> {
  const url = URL.createObjectURL(new Blob([`${text}\n//# sourceURL=plugin/${encodeURIComponent(name)}`], { type: 'text/javascript' }));
  try {
    return (await import(/* @vite-ignore */ url)) as PluginModule;
  } catch (e) {
    const m = message(e);
    if (/specifier|resolve module|import/i.test(m)) throw new Error(`its code imports another module (${m}). A Plugin's code must be one file: bundle what it imports into it.`);
    throw e;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The browser's private storage for this site (the Origin Private File System), folder `plugins`. */
export function opfsPluginStore(): PluginStore | undefined {
  const storage = (globalThis.navigator as Navigator | undefined)?.storage as (StorageManager & { getDirectory?(): Promise<FileSystemDirectoryHandle> }) | undefined;
  if (!storage?.getDirectory) return undefined;
  type Dir = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
  const root = async () => (await storage.getDirectory!()).getDirectoryHandle('plugins', { create: true }) as Promise<Dir>;
  const walk = async (dir: Dir, path: string, create: boolean) => {
    let h = dir;
    for (const p of path.split('/').filter(Boolean)) h = (await h.getDirectoryHandle(p, { create })) as Dir;
    return h;
  };
  return {
    async list() {
      const out: string[] = [];
      for await (const h of (await root()).values()) if (h.kind === 'directory') out.push(h.name);
      return out.sort();
    },
    async read(dir, path) {
      const p = safePath(path);
      if (!p) return undefined;
      const parts = p.split('/');
      const name = parts.pop()!;
      try {
        const d = await walk(await root(), [dir, ...parts].join('/'), false);
        return await (await (await d.getFileHandle(name)).getFile()).text();
      } catch (e) {
        if (e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return undefined;
        throw e;
      }
    },
    async write(dir, files) {
      const r = await root();
      await r.removeEntry(dir, { recursive: true }).catch(() => {});
      for (const [path, text] of Object.entries(files)) {
        const p = safePath(path);
        if (!p) throw new Error(`“${path}” is not a path inside the Plugin's folder.`);
        const parts = p.split('/');
        const name = parts.pop()!;
        const d = await walk(r, [dir, ...parts].join('/'), true);
        const w = await (await d.getFileHandle(name, { create: true })).createWritable();
        await w.write(text);
        await w.close();
      }
    },
    async remove(dir) {
      await (await root()).removeEntry(dir, { recursive: true }).catch(e => {
        if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e;
      });
    },
  };
}

export function createPluginManager(o: PluginManagerOptions): PluginManager {
  const { registry, files } = o;
  const recs = new Map<string, Rec>();
  let disabled = new Set<string>();
  let linked: string[] = [];
  const subs = new Set<() => void>();
  const emit = () => subs.forEach(f => f());
  let timer: ReturnType<typeof setInterval> | undefined;
  let checking = false;

  const save = () => o.write(JSON.stringify({ version: STATE_VERSION, disabled: [...disabled].sort(), linked } satisfies State, null, 1)).catch(e => o.notify(`plugins.json could not be saved: ${message(e)}`, { kind: 'error' }));
  const nameOf = (id: string) => recs.get(id)?.manifest?.name ?? id;
  const editorTypes = (m?: PluginManifest) => (m?.contributes?.editors ?? []).map(e => e.id);

  /** A Plugin whose code is read from text each time it loads. */
  const fromText = (manifest: PluginManifest, readCode: () => Promise<string | undefined>): Plugin => ({
    manifest,
    load: async () => {
      const code = await readCode();
      if (code === undefined) throw new Error(`its code, ${manifest.main}, is missing.`);
      return (o.run ?? importCode)(code, `${manifest.id}/${manifest.main}`);
    },
  });

  /** Add a Plugin to the registry, unless turned off. Returns the problems. */
  function enter(r: Rec): string[] {
    if (!r.plugin || disabled.has(r.key)) return [];
    const errs = registry.add(r.plugin);
    if (errs.length) r.problem = errs.join(' ');
    else delete r.problem;
    return errs;
  }

  /** Take it out of the registry, closing its editors first; `then` runs before they open again. */
  function swap(id: string, then: () => void, types: string[] = []) {
    const old = recs.get(id)?.manifest;
    const all = [...new Set([...editorTypes(old), ...types])];
    if (old) o.forget(old);
    const reopen = o.restart(all);
    registry.remove(id);
    try {
      then();
    } finally {
      reopen();
    }
  }

  async function readLinked(folder: string): Promise<{ manifest: PluginManifest; stamp: string } | { error: string }> {
    const r = readManifest(await files.read(folder, 'plugin.json').catch(() => undefined));
    if ('error' in r) return r;
    return { manifest: r.manifest, stamp: await stampOf(folder, r.manifest.main!) };
  }
  async function stampOf(folder: string, main: string) {
    const st = await Promise.all(['plugin.json', main].filter(Boolean).map(p => files.stat(folder, p).then(s => `${s.modified}:${s.size}`, () => '-')));
    return st.join('|');
  }

  function linkedRec(folder: string, manifest: PluginManifest, stamp: string): Rec {
    return { key: manifest.id, source: 'linked', manifest, dir: folder, stamp, plugin: fromText(manifest, () => files.read(folder, manifest.main!)) };
  }

  /** Read a linked folder again that could not be added (no access, or a mistake in it), and open its editors. */
  async function relink(r: Rec): Promise<string[]> {
    recs.delete(r.key);
    const errs = await addLinked(r.dir!);
    const m = [...recs.values()].find(x => x.source === 'linked' && x.dir === r.dir)?.manifest;
    // Its editors were Placeholders until now.
    if (m) o.restart(editorTypes(m))();
    return errs;
  }

  async function addLinked(folder: string): Promise<string[]> {
    const f = files.folders().find(x => x.id === folder);
    const key = `linked:${folder}`;
    if (!f) return [];
    if (!f.ready) {
      recs.set(key, { key, source: 'linked', dir: folder, problem: `Access to the folder “${f.name}” must be allowed again.` });
      return [];
    }
    const r = await readLinked(folder);
    if ('error' in r) {
      recs.set(key, { key, source: 'linked', dir: folder, problem: `The folder “${f.name}”: ${r.error}`, stamp: await stampOf(folder, '') });
      return [r.error];
    }
    if (recs.has(r.manifest.id)) {
      const e = `The linked folder “${f.name}” has the plugin ${r.manifest.id}, which is already here (${recs.get(r.manifest.id)!.source}).`;
      recs.set(key, { key, source: 'linked', dir: folder, problem: e });
      return [e];
    }
    const rec = linkedRec(folder, r.manifest, r.stamp);
    recs.set(rec.key, rec);
    return enter(rec);
  }

  /** Pick a folder and read the Plugin in it. */
  async function pickPlugin(): Promise<{ folder: string; name: string; manifest: PluginManifest; text: string; code: string } | undefined> {
    let f;
    try {
      f = await files.pick();
    } catch (e) {
      o.notify(message(e), { kind: 'error' });
      return undefined;
    }
    if (!f) return undefined;
    const fail = (m: string) => {
      o.notify(`The folder “${f.name}” has no plugin that can be added: ${m}`, { kind: 'error' });
      return undefined;
    };
    const text = await files.read(f.id, 'plugin.json').catch(() => undefined);
    const r = readManifest(text);
    if ('error' in r) return fail(r.error);
    const code = await files.read(f.id, r.manifest.main!).catch(() => undefined);
    if (code === undefined) return fail(`its code, ${r.manifest.main}, is missing.`);
    return { folder: f.id, name: f.name, manifest: r.manifest, text: text!, code };
  }

  const describePermissions = (m: PluginManifest) => {
    const p = m.permissions ?? [];
    return p.length ? `It asks to:\n${p.map(x => `• ${x === 'files' ? 'open folders on disk, and read and change the files in them' : x}`).join('\n')}` : 'It asks for no permissions.';
  };
  const trust = (m: PluginManifest, what: string) =>
    o.confirm(`${what} “${m.name}” ${m.version}?\n\nA plugin runs inside the app, like the app's own code, so only add plugins you trust.\n${describePermissions(m)}`);

  return {
    async start() {
      const problems: string[] = [];
      const s = (await o.read().catch(() => undefined)) as Partial<State> | undefined;
      if (s && typeof s === 'object') {
        disabled = new Set(Array.isArray(s.disabled) ? s.disabled.filter(x => typeof x === 'string') : []);
        linked = Array.isArray(s.linked) ? s.linked.filter(x => typeof x === 'string') : [];
      }
      // The app cannot do without these: they are never off.
      for (const id of o.required()) disabled.delete(id);
      for (const p of o.builtIn) {
        const rec: Rec = { key: p.manifest?.id ?? '?', source: 'app', manifest: p.manifest, plugin: p };
        // The host's own Plugins are checked by the registry; a bad one is reported and left out.
        if (!disabled.has(rec.key)) {
          const errs = registry.add(p);
          if (errs.length) {
            problems.push(...errs);
            continue;
          }
        }
        recs.set(rec.key, rec);
      }
      if (o.store) {
        let dirs: string[] = [];
        try {
          dirs = await o.store.list();
        } catch (e) {
          problems.push(`The Plugins folder could not be read: ${message(e)}`);
        }
        for (const dir of dirs) {
          const r = readManifest(await o.store.read(dir, 'plugin.json').catch(() => undefined));
          if ('error' in r) {
            recs.set(`folder:${dir}`, { key: `folder:${dir}`, source: 'installed', dir, problem: r.error });
            problems.push(`The plugin in the folder “${dir}” was not added: ${r.error}`);
            continue;
          }
          const m = r.manifest;
          if (recs.has(m.id)) {
            problems.push(`The plugin in the folder “${dir}” is ${m.id}, which the app already has, so it was left out.`);
            continue;
          }
          const store = o.store;
          const rec: Rec = { key: m.id, source: 'installed', manifest: m, dir, plugin: fromText(m, () => store.read(dir, m.main!)) };
          recs.set(m.id, rec);
          problems.push(...enter(rec));
        }
      }
      if (linked.length) {
        await files.ready();
        for (const folder of linked) problems.push(...(await addLinked(folder)));
      }
      if (o.watch) timer = setInterval(() => void this.check(), o.watch);
      emit();
      return problems;
    },

    rows() {
      const required = new Set(o.required());
      return [...recs.values()].map((r): PluginRow => {
        const m = r.manifest;
        const folder = r.source === 'linked' ? files.folders().find(f => f.id === r.dir)?.name : undefined;
        const st = registry.status(r.key);
        const access = r.source === 'linked' && !files.folders().find(f => f.id === r.dir)?.ready;
        const status: PluginRow['status'] = disabled.has(r.key) ? 'off' : st ?? (access ? 'access' : 'broken');
        const error = status === 'failed' ? registry.failure(r.key) : status === 'broken' || status === 'access' ? r.problem : undefined;
        return {
          id: r.key,
          name: m?.name ?? folder ?? r.dir ?? r.key,
          version: m?.version ?? '',
          ...(m?.description ? { description: m.description } : {}),
          source: r.source,
          enabled: !disabled.has(r.key),
          status,
          ...(error ? { error } : {}),
          permissions: m?.permissions ?? [],
          required: required.has(r.key),
          ...(folder ? { folder } : {}),
        };
      });
    },

    isOff: id => disabled.has(id),

    async install() {
      if (!o.store) return o.notify('This app has no Plugins folder to install into.', { kind: 'error' }), false;
      const p = await pickPlugin();
      if (!p) return false;
      files.forget(p.folder);
      const m = p.manifest;
      const had = recs.get(m.id);
      if (had && had.source !== 'installed') return o.notify(`“${m.name}” (${m.id}) ${had.source === 'app' ? 'comes with the app' : 'is linked from a folder'}, so it cannot be installed as well.`, { kind: 'error' }), false;
      if (!(await trust(m, had ? `Replace “${had.manifest?.name}” ${had.manifest?.version} with` : 'Install'))) return false;
      const store = o.store;
      try {
        await store.write(m.id, { 'plugin.json': p.text, [safePath(m.main!)!]: p.code });
      } catch (e) {
        return o.notify(`“${m.name}” could not be installed: ${message(e)}`, { kind: 'error' }), false;
      }
      if (had?.dir && had.dir !== m.id) await store.remove(had.dir).catch(() => {});
      const rec: Rec = { key: m.id, source: 'installed', manifest: m, dir: m.id, plugin: fromText(m, () => store.read(m.id, m.main!)) };
      for (const [k, r] of recs) if (r.source === 'installed' && r.dir === m.id && k !== m.id) recs.delete(k);
      let errs: string[] = [];
      swap(m.id, () => {
        recs.set(m.id, rec);
        disabled.delete(m.id);
        errs = enter(rec);
      }, editorTypes(m));
      void save();
      emit();
      if (errs.length) o.notify(`“${m.name}” was installed, but cannot be added: ${errs.join(' ')}`, { kind: 'error' });
      else o.notify(`Installed <b>${m.name}</b> ${m.version}.`);
      return !errs.length;
    },

    async link() {
      const p = await pickPlugin();
      if (!p) return false;
      const m = p.manifest;
      const had = recs.get(m.id);
      if (had) {
        if (!(had.source === 'linked' && had.dir === p.folder)) files.forget(p.folder);
        return o.notify(`“${m.name}” (${m.id}) is already here (${had.source === 'app' ? 'it comes with the app' : had.source}). Remove it first.`, { kind: 'error' }), false;
      }
      if (!(await trust(m, 'Run'))) return files.forget(p.folder), false;
      const rec = linkedRec(p.folder, m, await stampOf(p.folder, m.main!));
      for (const [k, r] of recs) if (r.source === 'linked' && r.dir === p.folder) recs.delete(k);
      let errs: string[] = [];
      swap(m.id, () => {
        recs.set(m.id, rec);
        errs = enter(rec);
      }, editorTypes(m));
      if (!linked.includes(p.folder)) linked.push(p.folder);
      void save();
      emit();
      if (errs.length) o.notify(`“${m.name}” cannot be added: ${errs.join(' ')}`, { kind: 'error' });
      else o.notify(`Linked <b>${m.name}</b> from “${p.name}”. It loads again when its files change.`);
      return !errs.length;
    },

    async setEnabled(id, on) {
      const r = recs.get(id);
      if (!r) return o.notify(`No plugin is called ${id}.`, { kind: 'error' }), false;
      if (!on && o.required().includes(id)) return o.notify(`“${nameOf(id)}” cannot be turned off: the app needs it.`, { kind: 'error' }), false;
      if (on === !disabled.has(id)) return true;
      let errs: string[] = [];
      if (on) {
        disabled.delete(id);
        swap(id, () => (errs = enter(r)));
      } else {
        swap(id, () => disabled.add(id));
      }
      void save();
      emit();
      if (errs.length) o.notify(`“${nameOf(id)}” cannot be turned on: ${errs.join(' ')}`, { kind: 'error' });
      return !errs.length;
    },

    async remove(id) {
      const r = recs.get(id);
      if (!r) return false;
      if (r.source === 'app') return o.notify(`“${nameOf(id)}” comes with the app. It can be turned off, not removed.`, { kind: 'error' }), false;
      const name = nameOf(id);
      if (r.source === 'installed') {
        if (!(await o.confirm(`Remove “${name}”? Its files are deleted from the Plugins folder.`))) return false;
        try {
          if (r.dir) await o.store?.remove(r.dir);
        } catch (e) {
          return o.notify(`“${name}” could not be removed: ${message(e)}`, { kind: 'error' }), false;
        }
      } else {
        linked = linked.filter(f => f !== r.dir);
        if (r.dir) files.forget(r.dir);
      }
      swap(id, () => {
        recs.delete(id);
        disabled.delete(id);
      });
      void save();
      emit();
      o.notify(r.source === 'installed' ? `Removed <b>${name}</b>.` : `Unlinked <b>${name}</b>. Its folder was not changed.`);
      return true;
    },

    async reload(id) {
      const r = recs.get(id);
      if (!r?.manifest) return false;
      let next: Rec;
      if (r.source === 'linked') {
        const x = await readLinked(r.dir!);
        if ('error' in x) return o.notify(`“${r.manifest.name}” was not reloaded: ${x.error}`, { kind: 'error' }), false;
        if (x.manifest.id !== id) return o.notify(`“${r.manifest.name}” was not reloaded: its id changed to ${x.manifest.id}. Unlink it and link it again.`, { kind: 'error' }), false;
        next = linkedRec(r.dir!, x.manifest, x.stamp);
      } else if (r.source === 'installed' && o.store) {
        const store = o.store;
        const x = readManifest(await store.read(r.dir!, 'plugin.json').catch(() => undefined));
        if ('error' in x) return o.notify(`“${r.manifest.name}” was not reloaded: ${x.error}`, { kind: 'error' }), false;
        next = { ...r, manifest: x.manifest, plugin: fromText(x.manifest, () => store.read(r.dir!, x.manifest.main!)) };
      } else next = r;
      if (disabled.has(id)) {
        recs.set(id, next);
        return emit(), true;
      }
      const wasActive = registry.status(id) === 'active';
      let errs: string[] = [];
      swap(id, () => {
        recs.set(id, next);
        errs = enter(next);
      }, editorTypes(next.manifest));
      if (wasActive && !errs.length) await registry.activate(id);
      emit();
      if (errs.length) o.notify(`“${next.manifest!.name}” cannot be added: ${errs.join(' ')}`, { kind: 'error' });
      return !errs.length;
    },

    async reconnect(id) {
      const r = recs.get(id);
      if (r?.source !== 'linked' || !r.dir) return false;
      if (!(await files.reopen(r.dir))) return o.notify('Access was not allowed, so the plugin stays off.', { kind: 'error' }), false;
      const errs = await relink(r);
      emit();
      if (errs.length) o.notify(errs.join(' '), { kind: 'error' });
      return !errs.length;
    },

    async check() {
      if (checking) return;
      checking = true;
      try {
        for (const r of [...recs.values()]) {
          if (r.source !== 'linked' || !r.dir || disabled.has(r.key)) continue;
          if (!files.folders().find(f => f.id === r.dir)?.ready) continue;
          if (!r.manifest) {
            // A mistake in it: try again once its plugin.json changes.
            const stamp = await stampOf(r.dir, '');
            if (stamp !== r.stamp && !(await relink(r)).length) o.notify(`Added <b>${nameOf([...recs.values()].find(x => x.dir === r.dir)?.key ?? '')}</b>.`), emit();
            continue;
          }
          const stamp = await stampOf(r.dir, r.manifest.main!);
          if (stamp === r.stamp || stamp.includes('-')) continue;
          r.stamp = stamp;
          if (await this.reload(r.key)) o.notify(`Reloaded <b>${nameOf(r.key)}</b>.`);
        }
      } finally {
        checking = false;
      }
    },

    onChange(f) {
      subs.add(f);
      return () => void subs.delete(f);
    },

    dispose() {
      clearInterval(timer);
    },
  };
}
