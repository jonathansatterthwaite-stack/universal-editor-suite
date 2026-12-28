import { describe, expect, it, vi } from 'vitest';
import type { MenuEntry, Plugin, PluginManifest, PluginModule } from '@chimerikal/plugin-api';
import { CommandRegistry, Keymap, PluginRegistry, Settings, migratePrefs, satisfies, validateManifest } from '../src';

describe('version ranges', () => {
  it.each([
    ['0.8.0', '^0.8.0', true],
    ['0.8.5', '^0.8.0', true],
    ['0.9.0', '^0.8.0', false],
    ['0.7.9', '^0.8.0', false],
    ['1.4.0', '^1.2.0', true],
    ['2.0.0', '^1.2.0', false],
    ['0.0.3', '^0.0.3', true],
    ['0.0.4', '^0.0.3', false],
    ['1.2.9', '~1.2.3', true],
    ['1.3.0', '~1.2.3', false],
    ['0.8.0', '>=0.7.0 <1.0.0', true],
    ['1.0.0', '>=0.7.0 <1.0.0', false],
    ['3.1.4', '*', true],
    ['0.8.0', '0.8.0', true],
    ['0.8.0', 'nonsense', false],
  ])('%s in %s → %s', (v, r, want) => expect(satisfies(v, r)).toBe(want));
});

describe('settings', () => {
  const make = (stored?: unknown) => {
    const saved: unknown[] = [];
    const s = new Settings(stored, p => saved.push(p));
    s.declare('Test', {
      'test.on': { type: 'boolean', default: true, title: 'On' },
      'test.size': { type: 'number', default: 12, title: 'Size', min: 6, max: 72 },
      'test.mode': { type: 'choice', default: 'a', title: 'Mode', options: [{ value: 'a' }, { value: 'b' }] },
    });
    return { s, saved };
  };

  it('reads defaults until the user changes them, and saves only changed values', () => {
    const { s, saved } = make();
    expect(s.get('test.size')).toBe(12);
    s.set('test.size', 20);
    expect(s.get('test.size')).toBe(20);
    expect(saved.at(-1)).toEqual({ version: 1, values: { 'test.size': 20 } });
    s.set('test.size', 12);
    expect(saved.at(-1)).toEqual({ version: 1, values: {} });
  });

  it('replaces every value at once, telling listeners about each change', () => {
    const { s, saved } = make({ version: 1, values: { 'test.size': 20, 'test.mode': 'b' } });
    const f = vi.fn();
    s.onChange(f);
    s.restore({ version: 1, values: { 'test.mode': 'b', 'other.kept': 1 } });
    expect(s.get('test.size')).toBe(12);
    expect(f.mock.calls).toEqual([['test.size']]);
    expect(saved.at(-1)).toEqual({ version: 1, values: { 'test.mode': 'b', 'other.kept': 1 } });
  });

  it('refuses values that do not fit, and unknown keys', () => {
    const { s } = make();
    expect(() => s.set('test.size', 100)).toThrow(/at most 72/);
    expect(() => s.set('test.mode', 'c')).toThrow(/one of a, b/);
    expect(() => s.set('test.on', 'yes')).toThrow(/true or false/);
    expect(() => s.get('test.nope')).toThrow(/No setting/);
  });

  it('tells listeners, and not when nothing changed', () => {
    const { s } = make();
    const f = vi.fn();
    s.onChange(f);
    s.set('test.mode', 'b');
    s.set('test.mode', 'b');
    s.reset('test.mode');
    expect(f.mock.calls).toEqual([['test.mode'], ['test.mode']]);
  });

  it('keeps saved values for settings nobody declares, and ignores ones that no longer fit', () => {
    const { s } = make({ version: 1, values: { 'gone.x': 1, 'test.size': 500 } });
    expect(s.get('test.size')).toBe(12);
    expect(s.toJSON().values['gone.x']).toBe(1);
  });

  it('reads anything unreadable as empty Preferences', () => {
    expect(migratePrefs(null)).toEqual({ version: 1, values: {} });
    expect(migratePrefs({ version: 99, values: { a: 1 } })).toEqual({ version: 1, values: {} });
    expect(migratePrefs({ version: 1, values: [1] })).toEqual({ version: 1, values: {} });
  });

  it('refuses a declaration whose default does not fit, or a key declared twice', () => {
    const { s } = make();
    expect(s.declare('Other', { 'test.on': { type: 'boolean', default: false, title: 'On' } })[0]).toMatch(/already declared by Test/);
    expect(s.declare('Other', { 'o.n': { type: 'number', default: 'x', title: 'N' } })[0]).toMatch(/does not fit/);
  });
});

const manifest = (over: Partial<PluginManifest> = {}): PluginManifest => ({
  id: 'test.notes',
  name: 'Notes',
  version: '1.0.0',
  apiVersion: '^0.8.0',
  contributes: {
    editors: [{ id: 'notes', title: 'Notes', minSize: { w: 100, h: 50 }, shows: ['notes.page'] }],
    documentKinds: [{ id: 'notes.page', title: 'Page' }],
    commands: [{ id: 'notes.add', title: 'Add Note' }],
    keymap: [{ key: 'Ctrl+N', command: 'notes.add' }],
    menus: [{ menu: 'file', command: 'notes.add', order: 5 }],
    settings: { 'notes.font': { type: 'number', default: 13, title: 'Font Size' } },
  },
  ...over,
});

function setup() {
  const commands = new CommandRegistry();
  const menus: MenuEntry[] = [];
  const errors: string[] = [];
  const changed: string[] = [];
  const settings = new Settings();
  const reg = new PluginRegistry({
    apiVersion: '0.8.0',
    commands,
    keymap: new Keymap(),
    menus: { add: e => (menus.push(e), () => void menus.splice(menus.indexOf(e), 1)) },
    settings,
    context: () => ({ menus: { add: (e: MenuEntry) => (menus.push(e), () => void menus.splice(menus.indexOf(e), 1)) } }) as never,
    error: m => errors.push(m),
    changed: id => changed.push(id),
  });
  return { commands, menus, errors, changed, settings, reg };
}

const added: string[] = [];
const module = (): PluginModule => ({
  editors: [{ id: 'notes', create: () => ({ mount() {}, getState: () => null, dispose() {} }) }],
  documentKinds: [{ id: 'notes.page', itemName: () => 'A note' }],
  activate(ctx) {
    ctx.commands.register<{ text: string }>({ id: 'notes.add', run: a => added.push(a.text) });
  },
});

describe('manifests', () => {
  it('accepts a good one', () => expect(validateManifest(manifest(), '0.8.0')).toEqual([]));

  it('says what is wrong with a bad one', () => {
    const errs = validateManifest({ id: 'Bad Id', version: 'one', apiVersion: '^0.9.0', contributes: { menus: [{ menu: 'tools', command: 'x' }], editors: [{ id: 'e' }] } }, '0.8.0');
    expect(errs.join('\n')).toMatch(/lower case/);
    expect(errs.join('\n')).toMatch(/no name/);
    expect(errs.join('\n')).toMatch(/1\.0\.0/);
    expect(errs.join('\n')).toMatch(/needs Plugin API \^0\.9\.0/);
    expect(errs.join('\n')).toMatch(/menus\[0\] has no menu/);
    expect(errs.join('\n')).toMatch(/editors\[0\] has no title/);
    expect(validateManifest(manifest({ contributes: { editors: [{ id: 'e', title: 'E', shows: 'text' as unknown as string[] }] } }), '0.8.0').join()).toMatch(/shows/);
  });
});

describe('plugin registry', () => {
  it('registers contributions from the manifest without loading the code', () => {
    const { reg, commands, menus, settings } = setup();
    const load = vi.fn(module);
    expect(reg.add({ manifest: manifest(), load })).toEqual([]);
    expect(load).not.toHaveBeenCalled();
    expect(reg.editor('notes')).toMatchObject({ title: 'Notes', minSize: { w: 100, h: 50 }, shows: ['notes.page'], plugin: 'test.notes' });
    expect(reg.editor('notes')?.type).toBeUndefined();
    expect(reg.kinds().get('notes.page')?.title).toBe('Page');
    expect(commands.get('notes.add')?.title).toBe('Add Note');
    expect(menus).toEqual([{ menu: 'file', command: 'notes.add', order: 5 }]);
    expect(settings.get('notes.font')).toBe(13);
    expect(reg.status('test.notes')).toBe('idle');
  });

  it('says which kinds are transient, and names a Plugin', () => {
    const { reg } = setup();
    reg.add({ manifest: manifest({ contributes: { documentKinds: [{ id: 'notes.page', title: 'Page' }, { id: 'notes.folder', title: 'Folder', transient: true }] } }), load: module });
    expect(reg.kinds().get('notes.folder')?.transient).toBe(true);
    expect(reg.kinds().get('notes.page')?.transient).toBeUndefined();
    expect(reg.pluginOf('test.notes')).toEqual({ id: 'test.notes', name: 'Notes' });
    expect(validateManifest(manifest({ contributes: { documentKinds: [{ id: 'k', title: 'K', transient: 'yes' as unknown as boolean }] } }), '0.8.0').join()).toMatch(/transient/);
  });

  it('loads the Plugin when one of its Commands first runs, then runs the real Command', () => {
    const { reg, commands } = setup();
    added.length = 0;
    reg.add({ manifest: manifest(), load: module });
    expect(commands.run('notes.add', { text: 'hi' }).ran).toBe(true);
    expect(added).toEqual(['hi']);
    expect(reg.status('test.notes')).toBe('active');
    expect(commands.get('notes.add')?.module).toBe('Notes');
    expect(commands.get('notes.add')?.title).toBe('Add Note');
    expect(reg.editor('notes')?.type).toBeDefined();
    expect(reg.kinds().get('notes.page')?.itemName?.(null, 'x')).toBe('A note');
  });

  it('waits for code that loads later', async () => {
    const { reg, commands, changed } = setup();
    added.length = 0;
    reg.add({ manifest: manifest(), load: () => Promise.resolve(module()) });
    const r = commands.run('notes.add', { text: 'later' }).result as Promise<unknown>;
    expect(reg.status('test.notes')).toBe('loading');
    await r;
    expect(added).toEqual(['later']);
    expect(changed).toEqual(['test.notes', 'test.notes']);
  });

  it('activates once, however often it is asked', async () => {
    const { reg } = setup();
    const load = vi.fn(module);
    reg.add({ manifest: manifest(), load });
    await Promise.all([reg.activateFor('editor', 'notes'), reg.activateFor('kind', 'notes.page'), reg.activate('test.notes')]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('marks a Plugin whose code fails as failed, and says so', async () => {
    const { reg, commands, errors } = setup();
    reg.add({ manifest: manifest(), load: () => Promise.reject(new Error('network down')) });
    await commands.run('notes.add', { text: 'x' }).result;
    expect(reg.status('test.notes')).toBe('failed');
    expect(reg.list()[0]?.error).toBe('network down');
    expect(errors[0]).toMatch(/“Notes” could not start: network down/);
    expect(commands.run('notes.add', { text: 'x' }).result).toBe(false);
    expect(errors[1]).toMatch(/could not start, so notes.add cannot run/);
  });

  it('reports code that does not match the manifest', () => {
    const { reg, commands, errors } = setup();
    reg.add({ manifest: manifest(), load: () => ({ editors: [{ id: 'other', create: () => ({ mount() {}, getState: () => null, dispose() {} }) }] }) });
    commands.run('notes.add', {});
    expect(errors[0]).toMatch(/Editor type other that the manifest does not declare/);
    expect(errors[0]).toMatch(/no Editor type notes/);
    expect(errors[0]).toMatch(/did not register its Command notes.add/);
    expect(reg.editor('other')).toBeUndefined();
  });

  it('refuses a Plugin that takes ids another one has', () => {
    const { reg } = setup();
    reg.add({ manifest: manifest(), load: module });
    const errs = reg.add({ manifest: manifest({ id: 'test.other' }), load: module });
    expect(errs.join('\n')).toMatch(/Editor type notes already comes from Notes/);
    expect(errs.join('\n')).toMatch(/setting notes.font already comes from Notes/);
    expect(reg.list()).toHaveLength(1);
  });

  it('takes a Plugin out while it runs, and can add it again', () => {
    const { reg, commands, menus, settings } = setup();
    const off = vi.fn();
    const load = () => ({ ...module(), activate: (ctx: Parameters<NonNullable<PluginModule['activate']>>[0]) => {
      ctx.commands.register<{ text: string }>({ id: 'notes.add', run: a => added.push(a.text) });
      ctx.menus.add({ menu: 'view', command: 'notes.add' });
      return off;
    } });
    reg.add({ manifest: manifest(), load });
    settings.set('notes.font', 20);
    reg.activate('test.notes');
    expect(menus).toHaveLength(2);
    expect(reg.remove('test.notes')).toEqual(['notes']);
    expect(off).toHaveBeenCalledTimes(1);
    expect(commands.get('notes.add')).toBeUndefined();
    expect(menus).toEqual([]);
    expect(settings.info('notes.font')).toBeUndefined();
    expect(reg.editor('notes')).toBeUndefined();
    expect(reg.kinds().has('notes.page')).toBe(false);
    expect(reg.list()).toEqual([]);
    expect(reg.remove('test.notes')).toBeUndefined();
    // Back again: the user's value for its setting was kept.
    expect(reg.add({ manifest: manifest(), load })).toEqual([]);
    expect(settings.get('notes.font')).toBe(20);
    added.length = 0;
    expect(commands.run('notes.add', { text: 'again' }).ran).toBe(true);
    expect(added).toEqual(['again']);
  });

  it('leaves out a Plugin taken out while its code was loading', async () => {
    const { reg, commands } = setup();
    let done!: (m: PluginModule) => void;
    reg.add({ manifest: manifest(), load: () => new Promise<PluginModule>(r => (done = r)) });
    const p = reg.activate('test.notes');
    reg.remove('test.notes');
    done(module());
    await p;
    expect(commands.get('notes.add')).toBeUndefined();
  });

  it('knows the permissions, and refuses unknown ones', () => {
    const { reg } = setup();
    reg.add({ manifest: manifest({ permissions: ['files'] }), load: module });
    expect(reg.permissions('test.notes')).toEqual(['files']);
    expect(validateManifest(manifest({ permissions: ['network'] }), '0.8.0').join()).toMatch(/permission called “network”, which does not exist/);
  });

  it('refuses a Plugin for another Plugin API', () => {
    const { reg } = setup();
    expect(reg.add({ manifest: manifest({ apiVersion: '^1.0.0' }), load: module } as Plugin)[0]).toMatch(/needs Plugin API \^1\.0\.0, and this app has 0\.8\.0/);
  });

  it('offers templates from the manifest, of any Plugin’s kind, with their data from the code', async () => {
    const { reg, errors } = setup();
    reg.add({ manifest: manifest(), load: module } as Plugin);
    const examples = {
      id: 'examples',
      name: 'Examples',
      version: '1.0.0',
      apiVersion: '^0.8.0',
      contributes: { templates: [{ id: 'ex.page', kind: 'notes.page', title: 'Shopping list', open: true }] },
    } as PluginManifest;
    const load = vi.fn((): PluginModule => ({ templates: [{ id: 'ex.page', data: () => ({ items: ['milk'] }) }] }));
    expect(reg.add({ manifest: examples, load })).toEqual([]);
    expect(reg.templates()).toEqual([{ id: 'ex.page', kind: 'notes.page', title: 'Shopping list', open: true, plugin: 'examples' }]);
    expect(reg.template('ex.page')).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
    await reg.activate('examples');
    expect(reg.template('ex.page')?.data()).toEqual({ items: ['milk'] });
    expect(errors).toEqual([]);
    reg.remove('examples');
    expect(reg.templates()).toEqual([]);
    expect(validateManifest({ ...examples, contributes: { templates: [{ id: 'x', title: 'X' }] } }, '0.8.0')[0]).toMatch(/templates\[0\] has no kind/);
  });

  it('offers formats from the manifest, with the code that reads and writes them once it is loaded', async () => {
    const { reg, errors } = setup();
    const ex = (formats: object[]) => ({ id: 'ex', name: 'Ex', version: '1.0.0', apiVersion: '^0.8.0', contributes: { formats } }) as unknown as PluginManifest;
    const md = { id: 'ex.md', kind: 'notes.page', title: 'Markdown', extensions: ['.md'], import: true, opens: true };
    const txt = { id: 'ex.txt', kind: 'notes.page', title: 'Text', extensions: ['.txt'], import: true, export: true };
    const read = async () => null;
    expect(reg.add({ manifest: ex([md, txt]), load: () => ({ formats: [{ id: 'ex.md', read }, { id: 'ex.txt', read }] }) })).toEqual([]);
    expect(reg.formats()).toEqual([{ ...md, plugin: 'ex' }, { ...txt, plugin: 'ex' }]);
    expect(reg.format('ex.md')).toBeUndefined();
    await reg.activate('ex');
    expect(reg.format('ex.md')?.read).toBe(read);
    expect(errors[0]).toMatch(/its code cannot export the format ex\.txt/);
    expect(reg.add({ manifest: { ...ex([md]), id: 'other' }, load: () => ({}) })[0]).toMatch(/the format ex\.md already comes from Ex/);
    reg.remove('ex');
    expect(reg.formats()).toEqual([]);
    for (const [f, why] of [[{ ...md, extensions: [] }, /needs extensions/], [{ ...md, extensions: ['md'] }, /needs extensions/], [{ ...md, import: false }, /needs import or export/], [{ ...md, kind: '' }, /has no kind/], [{ ...md, print: true }, /needs export to be true to print/], [{ ...md, import: false, export: true, opens: true }, /needs import to be true to open/]] as const)
      expect(validateManifest(ex([f]), '0.8.0')[0]).toMatch(why);
  });
  it('knows which files open as a kind', () => {
    const { reg } = setup();
    const ex = (kind: object) => ({ id: 'ex', name: 'Ex', version: '1.0.0', apiVersion: '^0.8.0', contributes: { documentKinds: [{ id: 'ex.code', title: 'Code', ...kind }] } }) as unknown as PluginManifest;
    const code = { extension: '.py', plain: true, opens: ['.js', '*'] };
    expect(reg.add({ manifest: ex(code), load: () => ({}) })).toEqual([]);
    expect(reg.kind('ex.code')).toMatchObject(code);
    for (const bad of [{ ...code, opens: ['js'] }, { ...code, opens: '.js' }, { extension: '.py', opens: ['.js'] }]) expect(validateManifest(ex(bad), '0.8.0')[0]).toMatch(/opens/);
  });
});
