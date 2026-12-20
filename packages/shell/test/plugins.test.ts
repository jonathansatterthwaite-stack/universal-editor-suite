import { describe, expect, it } from 'vitest';
import { CommandRegistry, Keymap, PluginRegistry, Settings } from '@chimerikal/core';
import type { FolderInfo, MenuEntry, Plugin, PluginManifest, PluginModule } from '@chimerikal/plugin-api';
import { API_VERSION } from '@chimerikal/plugin-api';
import type { HostFiles } from '../src/files';
import { createPluginManager, readManifest, safePath, type PluginStore } from '../src/plugins';

const api = `^${API_VERSION}`;
const manifest = (id: string, over: Partial<PluginManifest> = {}): PluginManifest => ({
  id,
  name: id.split('.').pop()!.replace(/^./, c => c.toUpperCase()),
  version: '1.0.0',
  apiVersion: api,
  main: 'main.js',
  contributes: { editors: [{ id: `${id}-ed`, title: 'Ed' }], commands: [{ id: `${id}.hi`, title: 'Hi' }] },
  ...over,
});
/** A Plugin's code as text: its Command says which version of the code ran. */
const code = (id: string, says: string) => `
export const editors = [{ id: '${id}-ed', create: () => ({ mount() {}, getState: () => null, dispose() {} }) }];
export function activate(ctx) { ctx.commands.register({ id: '${id}.hi', run: () => (globalThis.said ??= []).push('${says}') }); }`;
const said = () => ((globalThis as { said?: string[] }).said ??= []);
// Node cannot import blob: URLs; a data: URL runs the same text.
const run = (text: string) => import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(text)}`) as Promise<PluginModule>;

function memoryStore(start: Record<string, Record<string, string>> = {}): PluginStore & { dirs: Map<string, Record<string, string>> } {
  const dirs = new Map(Object.entries(start));
  return {
    dirs,
    where: '/plugins',
    list: async () => [...dirs.keys()].sort(),
    read: async (d, p) => dirs.get(d)?.[p],
    write: async (d, f) => void dirs.set(d, { ...f }),
    remove: async d => void dirs.delete(d),
  };
}

/** Folders on disk: each a map of path to text; `pick` hands out the queued ones. */
function memoryFiles() {
  const folders = new Map<string, { name: string; ready: boolean; files: Map<string, { text: string; t: number }> }>();
  const queue: string[] = [];
  let t = 1;
  const get = (f: string) => {
    const x = folders.get(f);
    if (!x?.ready) throw new Error('no access');
    return x;
  };
  const info = (id: string): FolderInfo => ({ id, name: folders.get(id)!.name, ready: folders.get(id)!.ready });
  const files = {
    available: true,
    ready: async () => {},
    adopt: async () => info('x'),
    pick: async () => (queue.length ? info(queue.shift()!) : undefined),
    allowWrite: async () => true,
    folders: () => [...folders.keys()].map(info),
    reopen: async (f: string) => (folders.get(f) ? ((folders.get(f)!.ready = true), true) : false),
    forget: (f: string) => void folders.delete(f),
    list: async () => [],
    stat: async (f: string, p: string) => {
      const e = get(f).files.get(p);
      if (!e) throw new Error('missing');
      return { size: e.text.length, modified: e.t };
    },
    read: async (f: string, p: string) => {
      const e = get(f).files.get(p);
      if (!e) throw new Error('missing');
      return e.text;
    },
    write: async () => {},
    readBlob: async () => new Blob(),
    remove: async () => {},
    makeFolder: async () => {},
    move: async () => {},
    onChange: () => () => {},
  } satisfies HostFiles;
  return {
    files,
    folder(id: string, content: Record<string, string>, ready = true) {
      folders.set(id, { name: id, ready, files: new Map(Object.entries(content).map(([k, v]) => [k, { text: v, t: t++ }])) });
    },
    edit(id: string, path: string, text: string) {
      folders.get(id)!.files.set(path, { text, t: t++ });
    },
    queue,
  };
}

function setup<S extends PluginStore = ReturnType<typeof memoryStore>>(o: { builtIn?: Plugin[]; store?: S; state?: object; confirm?: boolean } = {}) {
  const commands = new CommandRegistry();
  const menus: MenuEntry[] = [];
  const settings = new Settings();
  const notes: string[] = [];
  const restarted: string[][] = [];
  const forgotten: string[] = [];
  let written: { disabled: string[]; linked: string[] } | undefined;
  const registry = new PluginRegistry({
    apiVersion: API_VERSION,
    commands,
    keymap: new Keymap(),
    menus: { add: e => (menus.push(e), () => void menus.splice(menus.indexOf(e), 1)) },
    settings,
    context: () => ({ menus: { add: () => () => {} } }) as never,
    error: m => notes.push(m),
    changed: () => {},
  });
  const fs = memoryFiles();
  const store = (o.store ?? memoryStore()) as S;
  const asked: string[] = [];
  const mgr = createPluginManager({
    registry,
    builtIn: o.builtIn ?? [],
    store,
    files: fs.files,
    read: async () => o.state,
    write: async t => void (written = JSON.parse(t)),
    notify: m => notes.push(m),
    confirm: async m => (asked.push(m), o.confirm ?? true),
    required: () => ['core.props'],
    restart: types => (restarted.push(types), () => {}),
    forget: m => forgotten.push(m.id),
    run,
  });
  return { mgr, registry, commands, store, fs, notes, restarted, forgotten, asked, written: () => written };
}

const app = (id: string): Plugin => ({ manifest: manifest(id), load: () => run(code(id, `${id} app`)) });

describe('plugin folders', () => {
  it('reads a manifest, and says what is wrong with one', () => {
    expect(readManifest(JSON.stringify(manifest('a.b')))).toHaveProperty('manifest');
    expect(readManifest(undefined)).toEqual({ error: 'it has no plugin.json' });
    expect(readManifest('{')).toEqual({ error: 'its plugin.json is not JSON' });
    expect(readManifest(JSON.stringify(manifest('a.b', { main: undefined })))).toMatchObject({ error: expect.stringMatching(/main/) });
    expect(readManifest(JSON.stringify(manifest('a.b', { main: '../x.js' })))).toMatchObject({ error: expect.stringMatching(/inside its folder/) });
    expect(readManifest(JSON.stringify(manifest('a.b', { apiVersion: '^0.1.0' })))).toMatchObject({ error: expect.stringMatching(/needs Plugin API/) });
  });

  it('keeps paths inside the folder', () => {
    expect(safePath('./dist/main.js')).toBe('dist/main.js');
    expect(safePath('../main.js')).toBeUndefined();
    expect(safePath('C:/x.js')).toBeUndefined();
    expect(safePath('a//b.js')).toBeUndefined();
  });
});

describe('plugin manager', () => {
  it('starts the app’s Plugins and the installed ones, leaving out those turned off', async () => {
    const store = memoryStore({
      'ext.maps': { 'plugin.json': JSON.stringify(manifest('ext.maps')), 'main.js': code('ext.maps', 'maps 1') },
      'ext.off': { 'plugin.json': JSON.stringify(manifest('ext.off')), 'main.js': code('ext.off', 'off') },
      broken: { 'plugin.json': '{' },
    });
    const { mgr, registry, commands } = setup({ builtIn: [app('core.props'), app('core.outline')], store, state: { version: 1, disabled: ['ext.off', 'core.props'], linked: [] } });
    const problems = await mgr.start();
    expect(problems.join()).toMatch(/folder “broken” was not added: its plugin.json is not JSON/);
    expect(registry.list().map(p => p.id)).toEqual(['core.props', 'core.outline', 'ext.maps']);
    expect(mgr.rows().map(r => [r.id, r.source, r.status, r.required])).toEqual([
      ['core.props', 'app', 'idle', true], // required: never off, whatever plugins.json says
      ['core.outline', 'app', 'idle', false],
      ['folder:broken', 'installed', 'broken', false], // the Plugins folder is read in name order
      ['ext.maps', 'installed', 'idle', false],
      ['ext.off', 'installed', 'off', false],
    ]);
    said().length = 0;
    await commands.run('ext.maps.hi').result;
    expect(said()).toEqual(['maps 1']);
  });

  it('turns a Plugin off and on, closing and opening its editors', async () => {
    const { mgr, registry, restarted, forgotten, written, notes } = setup({ builtIn: [app('core.props'), app('core.outline')] });
    await mgr.start();
    expect(await mgr.setEnabled('core.outline', false)).toBe(true);
    expect(registry.editor('core.outline-ed')).toBeUndefined();
    expect(mgr.isOff('core.outline')).toBe(true);
    expect(restarted.at(-1)).toEqual(['core.outline-ed']);
    expect(forgotten).toEqual(['core.outline']);
    expect(written()).toEqual({ version: 1, disabled: ['core.outline'], linked: [] });
    expect(await mgr.setEnabled('core.outline', true)).toBe(true);
    expect(registry.editor('core.outline-ed')).toBeDefined();
    expect(written()?.disabled).toEqual([]);
    expect(await mgr.setEnabled('core.props', false)).toBe(false);
    expect(notes.at(-1)).toMatch(/cannot be turned off: the app needs it/);
  });

  it('installs from a folder, after asking, and replaces an older version', async () => {
    const { mgr, registry, store, fs, asked, commands } = setup({ builtIn: [app('core.props')] });
    await mgr.start();
    fs.folder('picked', { 'plugin.json': JSON.stringify(manifest('ext.notes', { permissions: ['files'] })), 'main.js': code('ext.notes', 'notes 1') });
    fs.queue.push('picked');
    expect(await mgr.install()).toBe(true);
    expect(asked[0]).toMatch(/Install “Notes” 1.0.0\?/);
    expect(asked[0]).toMatch(/open folders on disk/);
    expect(fs.files.folders()).toEqual([]); // the picked folder is not remembered
    expect(Object.keys(store.dirs.get('ext.notes')!)).toEqual(['plugin.json', 'main.js']);
    expect(registry.status('ext.notes')).toBe('idle');
    fs.folder('picked2', { 'plugin.json': JSON.stringify(manifest('ext.notes', { version: '1.1.0' })), 'main.js': code('ext.notes', 'notes 2') });
    fs.queue.push('picked2');
    expect(await mgr.install()).toBe(true);
    expect(asked[1]).toMatch(/Replace “Notes” 1.0.0 with “Notes” 1.1.0\?/);
    said().length = 0;
    await commands.run('ext.notes.hi').result;
    expect(said()).toEqual(['notes 2']);
    // An app Plugin cannot be installed over.
    fs.folder('p3', { 'plugin.json': JSON.stringify(manifest('core.props')), 'main.js': '' });
    fs.queue.push('p3');
    expect(await mgr.install()).toBe(false);
  });

  it('does not install when the user says no, or the folder has no plugin', async () => {
    const { mgr, store, fs, notes } = setup({ confirm: false });
    await mgr.start();
    fs.folder('a', { 'plugin.json': JSON.stringify(manifest('ext.a')), 'main.js': code('ext.a', 'a') });
    fs.queue.push('a');
    expect(await mgr.install()).toBe(false);
    expect(store.dirs.size).toBe(0);
    fs.folder('b', { 'plugin.json': JSON.stringify(manifest('ext.b')) });
    fs.queue.push('b');
    expect(await mgr.install()).toBe(false);
    expect(notes.at(-1)).toMatch(/its code, main.js, is missing/);
  });

  it('removes an installed Plugin, but only turns off one that comes with the app', async () => {
    const store = memoryStore({ 'ext.maps': { 'plugin.json': JSON.stringify(manifest('ext.maps')), 'main.js': code('ext.maps', 'm') } });
    const { mgr, registry } = setup({ builtIn: [app('core.outline')], store });
    await mgr.start();
    expect(await mgr.remove('ext.maps')).toBe(true);
    expect(store.dirs.has('ext.maps')).toBe(false);
    expect(registry.status('ext.maps')).toBeUndefined();
    expect(mgr.rows().map(r => r.id)).toEqual(['core.outline']);
    expect(await mgr.remove('core.outline')).toBe(false);
  });

  it('keeps a Plugin when the answer to removing it is no', async () => {
    const store = memoryStore({ 'ext.maps': { 'plugin.json': JSON.stringify(manifest('ext.maps')), 'main.js': code('ext.maps', 'm') } });
    const { mgr } = setup({ store, confirm: false });
    await mgr.start();
    expect(await mgr.remove('ext.maps')).toBe(false);
    expect(store.dirs.has('ext.maps')).toBe(true);
  });

  it('runs a linked folder, and loads it again when its files change', async () => {
    const { mgr, registry, commands, fs, written, restarted } = setup();
    await mgr.start();
    fs.folder('dev', { 'plugin.json': JSON.stringify(manifest('dev.tool')), 'main.js': code('dev.tool', 'v1') });
    fs.queue.push('dev');
    expect(await mgr.link()).toBe(true);
    expect(written()?.linked).toEqual(['dev']);
    said().length = 0;
    await commands.run('dev.tool.hi').result;
    expect(said()).toEqual(['v1']);
    await mgr.check();
    expect(said()).toEqual(['v1']); // nothing changed, so nothing reloaded
    fs.edit('dev', 'main.js', code('dev.tool', 'v2'));
    const before = restarted.length;
    await mgr.check();
    expect(restarted.length).toBe(before + 1);
    expect(registry.status('dev.tool')).toBe('active'); // it was running, so it runs again
    await commands.run('dev.tool.hi').result;
    expect(said()).toEqual(['v1', 'v2']);
    // A mistake keeps the running version.
    fs.edit('dev', 'plugin.json', '{');
    await mgr.check();
    expect(registry.status('dev.tool')).toBe('active');
    expect(await mgr.remove('dev.tool')).toBe(true);
    expect(fs.files.folders()).toEqual([]);
    expect(written()?.linked).toEqual([]);
  });

  it('asks for access to a linked folder again after a restart', async () => {
    const { mgr, registry, fs } = setup({ state: { version: 1, disabled: [], linked: ['dev'] } });
    fs.folder('dev', { 'plugin.json': JSON.stringify(manifest('dev.tool')), 'main.js': code('dev.tool', 'v1') }, false);
    await mgr.start();
    expect(mgr.rows()).toMatchObject([{ id: 'linked:dev', status: 'access', source: 'linked', folder: 'dev' }]);
    expect(registry.status('dev.tool')).toBeUndefined();
    expect(await mgr.reconnect('linked:dev')).toBe(true);
    expect(mgr.rows()).toMatchObject([{ id: 'dev.tool', status: 'idle', source: 'linked' }]);
  });
});
