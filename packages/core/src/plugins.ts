/**
 * The Plugin registry (docs/PLAN.md §6.1, §6.3): discover → validate → register contributions → activate on
 * first use.
 *
 * Adding a Plugin reads only its manifest. Its Editor types, Document kinds, Commands, keys, menu items and
 * settings are known from then on, so menus and the editor list are complete without running any Plugin code.
 * The code is loaded the first time something needs it: an Area shows one of its editors, one of its Commands
 * runs, or a Document of one of its kinds is open. A Command declared in the manifest runs as a stand-in until
 * then: it loads the Plugin and runs the real Command with the same arguments.
 */
import type { DocumentKind, EditorType, MenusService, Plugin, PluginContext, PluginManifest, PluginModule, RegionSpec, SettingSpec, TopBarMenu } from '@chimerikal/plugin-api';
import type { Command, CommandRegistry } from './commands';
import type { Keymap } from './keymap';
import { checkSetting, type Settings } from './settings';
import { parseVersion, satisfies, validRange } from './semver';

export type PluginStatus = 'idle' | 'loading' | 'active' | 'failed';

export interface EditorInfo {
  id: string;
  title: string;
  regions?: RegionSpec[];
  minSize?: { w: number; h: number };
  /** The Plugin it comes from. */
  plugin: string;
  /** Its code, once the Plugin is active. */
  type?: EditorType;
}

export interface KindInfo extends DocumentKind {
  title: string;
  plugin: string;
  /** Not saved with the session (see the manifest's `documentKinds`). */
  transient?: boolean;
  /** Its Documents are saved in the Project as files with this ending. */
  extension?: string;
}

export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  description?: string;
  status: PluginStatus;
  /** Why it failed to start. */
  error?: string;
}

export interface PluginHost {
  apiVersion: string;
  commands: CommandRegistry;
  keymap: Keymap;
  menus: MenusService;
  settings: Settings;
  /** The app's services for a Plugin's `activate`. The registry adds `plugin` and `commands`. */
  context(plugin: { id: string; name: string }): Omit<PluginContext, 'plugin' | 'commands'>;
  /** Tell the user about a problem. */
  error(message: string): void;
  /** A Plugin started loading, became active or failed: whatever waits for it can carry on. */
  changed(plugin: string): void;
}

interface Entry {
  manifest: PluginManifest;
  plugin: Plugin;
  status: PluginStatus;
  error?: string;
  started?: Promise<void>;
  editors: Map<string, EditorType>;
  kinds: Map<string, DocumentKind>;
  deactivate?: () => void;
}

const MENUS: TopBarMenu[] = ['file', 'edit', 'view', 'window', 'help'];
const ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => typeof v === 'string' && v.trim() !== '';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** What is wrong with a manifest, if anything. Manifests are data from outside, so everything is checked. */
export function validateManifest(m: unknown, apiVersion: string): string[] {
  if (!isObj(m)) return ['The manifest is not an object.'];
  const errs: string[] = [];
  const where = str(m.id) ? `Plugin ${m.id}` : 'A Plugin';
  const bad = (what: string) => errs.push(`${where}: ${what}`);
  if (!str(m.id) || !ID.test(m.id as string)) bad('its id must be lower case words joined by dots or dashes, such as core.outliner.');
  if (!str(m.name)) bad('it has no name.');
  if (!str(m.version) || !parseVersion(m.version as string)) bad('its version must look like 1.0.0.');
  if (!str(m.apiVersion) || !validRange(m.apiVersion as string)) bad('its apiVersion must be a range such as ^0.8.0.');
  else if (!satisfies(apiVersion, m.apiVersion as string)) bad(`it needs Plugin API ${m.apiVersion}, and this app has ${apiVersion}.`);
  if (m.permissions !== undefined && (!Array.isArray(m.permissions) || !m.permissions.every(str))) bad('permissions must be a list of names.');
  const c = m.contributes;
  if (c === undefined) return errs;
  if (!isObj(c)) return bad('contributes must be an object.'), errs;
  const list = (name: string, check: (x: Record<string, unknown>) => string | undefined) => {
    const v = c[name];
    if (v === undefined) return;
    if (!Array.isArray(v)) return void bad(`contributes.${name} must be a list.`);
    v.forEach((x, i) => {
      const w = isObj(x) ? check(x) : 'is not an object';
      if (w) bad(`contributes.${name}[${i}] ${w}.`);
    });
  };
  const idTitle = (x: Record<string, unknown>) => (!str(x.id) ? 'has no id' : !str(x.title) ? 'has no title' : undefined);
  list('editors', x => idTitle(x) ?? (x.minSize !== undefined && !(isObj(x.minSize) && typeof x.minSize.w === 'number' && typeof x.minSize.h === 'number') ? 'has a minSize without w and h' : undefined));
  list(
    'documentKinds',
    x =>
      idTitle(x) ??
      (x.transient !== undefined && typeof x.transient !== 'boolean'
        ? 'has a transient that is not true or false'
        : x.extension !== undefined && (typeof x.extension !== 'string' || !/^(\.[a-z0-9-]+)+$/.test(x.extension))
          ? 'has an extension that is not like ".scene.json"'
          : undefined),
  );
  list('commands', x => idTitle(x) ?? (x.when !== undefined && typeof x.when !== 'string' ? 'has a when that is not text' : undefined));
  list('keymap', x => (!str(x.key) ? 'has no key' : !str(x.command) ? 'has no command' : undefined));
  list('menus', x => (!MENUS.includes(x.menu as TopBarMenu) ? `has no menu (one of ${MENUS.join(', ')})` : !str(x.command) ? 'has no command' : undefined));
  if (c.settings !== undefined) {
    if (!isObj(c.settings)) bad('contributes.settings must be an object.');
    else
      for (const [k, s] of Object.entries(c.settings)) {
        if (!isObj(s) || !str(s.title)) bad(`the setting ${k} has no title.`);
        else {
          const w = checkSetting(s as unknown as SettingSpec, s.default);
          if (w) bad(`the default of the setting ${k} does not fit: ${w}.`);
        }
      }
  }
  return errs;
}

export class PluginRegistry {
  private entries = new Map<string, Entry>();
  private editorOwner = new Map<string, { plugin: string; info: Omit<EditorInfo, 'type' | 'plugin'> }>();
  private kindOwner = new Map<string, { plugin: string; title: string; transient?: boolean; extension?: string }>();
  private commandOwner = new Map<string, { plugin: string; title: string; when?: string }>();
  private standIns = new Map<string, Command>();

  constructor(private host: PluginHost) {}

  /** Read a Plugin's manifest and register what it contributes. Returns the problems; with any, nothing is added. */
  add(plugin: Plugin): string[] {
    const m = plugin.manifest;
    const errs = validateManifest(m, this.host.apiVersion);
    if (errs.length) return errs;
    const c = m.contributes ?? {};
    const taken = (what: string, id: string, owner: string | undefined) => owner && errs.push(`Plugin ${m.id}: the ${what} ${id} already comes from ${this.entries.get(owner)?.manifest.name ?? owner}.`);
    if (this.entries.has(m.id)) errs.push(`Plugin ${m.id} is already added.`);
    for (const e of c.editors ?? []) taken('Editor type', e.id, this.editorOwner.get(e.id)?.plugin);
    for (const k of c.documentKinds ?? []) taken('Document kind', k.id, this.kindOwner.get(k.id)?.plugin);
    for (const x of c.commands ?? []) taken('Command', x.id, this.commandOwner.get(x.id)?.plugin ?? (this.host.commands.get(x.id) ? 'the app' : undefined));
    for (const k of Object.keys(c.settings ?? {})) taken('setting', k, this.host.settings.info(k)?.owner);
    if (errs.length) return errs;

    const entry: Entry = { manifest: m, plugin, status: 'idle', editors: new Map(), kinds: new Map() };
    this.entries.set(m.id, entry);
    for (const e of c.editors ?? []) this.editorOwner.set(e.id, { plugin: m.id, info: { id: e.id, title: e.title, regions: e.regions, minSize: e.minSize } });
    for (const k of c.documentKinds ?? [])
      this.kindOwner.set(k.id, { plugin: m.id, title: k.title, ...(k.transient ? { transient: true } : {}), ...(k.extension ? { extension: k.extension } : {}) });
    for (const x of c.commands ?? []) {
      this.commandOwner.set(x.id, { plugin: m.id, title: x.title, when: x.when });
      const c: Command = { id: x.id, title: x.title, module: m.name, when: x.when, run: args => this.standIn(entry, x.id, args) };
      this.standIns.set(x.id, c);
      this.host.commands.register(c);
    }
    if (c.keymap?.length) this.host.keymap.add(...c.keymap);
    for (const e of c.menus ?? []) this.host.menus.add(e);
    errs.push(...this.host.settings.declare(m.name, c.settings ?? {}));
    return errs;
  }

  list(): PluginInfo[] {
    return [...this.entries.values()].map(e => ({ id: e.manifest.id, name: e.manifest.name, version: e.manifest.version, description: e.manifest.description, status: e.status, ...(e.error ? { error: e.error } : {}) }));
  }

  status(plugin: string): PluginStatus | undefined {
    return this.entries.get(plugin)?.status;
  }

  /** The Plugin's id and name. */
  pluginOf(id: string): { id: string; name: string } | undefined {
    const m = this.entries.get(id)?.manifest;
    return m && { id: m.id, name: m.name };
  }

  /** Every Editor type, in the order the Plugins were added. */
  editors(): EditorInfo[] {
    return [...this.editorOwner.keys()].map(id => this.editor(id)!);
  }

  editor(id: string): EditorInfo | undefined {
    const o = this.editorOwner.get(id);
    if (!o) return undefined;
    const type = this.entries.get(o.plugin)?.editors.get(id);
    return { ...o.info, plugin: o.plugin, ...(type ? { type } : {}) };
  }

  /** Every Document kind: its title from the manifest, and its code once the Plugin is active. */
  kinds(): Map<string, KindInfo> {
    const out = new Map<string, KindInfo>();
    for (const [id, o] of this.kindOwner) out.set(id, { ...this.entries.get(o.plugin)?.kinds.get(id), ...o, id });
    return out;
  }

  /** The Plugin that contributes this Editor type, Document kind or Command. */
  ownerOf(what: 'editor' | 'kind' | 'command', id: string): string | undefined {
    return (what === 'editor' ? this.editorOwner : what === 'kind' ? this.kindOwner : this.commandOwner).get(id)?.plugin;
  }

  /**
   * Load and activate a Plugin, once. Resolves when it is active or has failed (see `status`); never rejects.
   * A Plugin whose `load` returns its module directly is active when this returns.
   */
  activate(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e) return Promise.resolve();
    if (e.started) return e.started;
    e.status = 'loading';
    this.host.changed(id);
    const fail = (err: unknown) => {
      e.status = 'failed';
      e.error = message(err);
      console.error(`Plugin ${id} could not start`, err);
      this.host.error(`The plugin “${e.manifest.name}” could not start: ${e.error}`);
      this.host.changed(id);
    };
    let loaded: PluginModule | Promise<PluginModule>;
    try {
      loaded = e.plugin.load();
    } catch (err) {
      fail(err);
      return (e.started = Promise.resolve());
    }
    if (loaded && typeof (loaded as Promise<PluginModule>).then === 'function') {
      e.started = (loaded as Promise<PluginModule>).then(mod => this.start(e, mod), fail).catch(fail);
    } else {
      try {
        this.start(e, loaded as PluginModule);
      } catch (err) {
        fail(err);
      }
      e.started = Promise.resolve();
    }
    return e.started;
  }

  /** Activate the Plugin behind an Editor type, Document kind or Command. */
  activateFor(what: 'editor' | 'kind' | 'command', id: string): Promise<void> {
    const p = this.ownerOf(what, id);
    return p ? this.activate(p) : Promise.resolve();
  }

  /** Let a Plugin that failed to start try again next time it is needed. */
  retry(id: string) {
    const e = this.entries.get(id);
    if (e?.status !== 'failed') return;
    e.status = 'idle';
    e.started = undefined;
    delete e.error;
  }

  /** Why a Plugin could not start. */
  failure(id: string): string | undefined {
    return this.entries.get(id)?.error;
  }

  /** Deactivate every Plugin (the app is closing). */
  dispose() {
    for (const e of this.entries.values()) {
      try {
        e.deactivate?.();
      } catch (err) {
        console.error(`Plugin ${e.manifest.id} failed to deactivate`, err);
      }
    }
  }

  private start(e: Entry, mod: PluginModule) {
    const m = e.manifest;
    const declared = (list: { id: string }[] | undefined, id: string) => (list ?? []).some(x => x.id === id);
    const problems: string[] = [];
    for (const t of mod?.editors ?? []) {
      if (declared(m.contributes?.editors, t.id)) e.editors.set(t.id, t);
      else problems.push(`its code has an Editor type ${t.id} that the manifest does not declare`);
    }
    for (const k of mod?.documentKinds ?? []) {
      if (declared(m.contributes?.documentKinds, k.id)) e.kinds.set(k.id, k);
      else problems.push(`its code has a Document kind ${k.id} that the manifest does not declare`);
    }
    for (const x of m.contributes?.editors ?? []) if (!e.editors.has(x.id)) problems.push(`its code has no Editor type ${x.id}`);
    const ctx: PluginContext = {
      ...this.host.context({ id: m.id, name: m.name }),
      plugin: { id: m.id, name: m.name },
      commands: {
        register: c => {
          const d = this.commandOwner.get(c.id);
          return this.host.commands.register({ id: c.id, title: c.title ?? d?.title ?? c.id, module: m.name, when: c.when ?? d?.when, run: (a: unknown) => c.run(a as never) });
        },
        run: (id, a) => this.host.commands.run(id, a).ran,
      },
    };
    const off = mod?.activate?.(ctx);
    if (typeof off === 'function') e.deactivate = off;
    for (const x of m.contributes?.commands ?? []) if (this.commandOwner.get(x.id)?.plugin === m.id && this.isStandIn(x.id)) problems.push(`it did not register its Command ${x.id}`);
    e.status = 'active';
    if (problems.length) this.host.error(`The plugin “${m.name}” does not match its manifest: ${problems.join('; ')}.`);
    this.host.changed(m.id);
  }

  /** Whether the Command that runs for this id is still the stand-in, not the Plugin's own. */
  private isStandIn(id: string) {
    return this.host.commands.get(id) === this.standIns.get(id);
  }

  /** A declared Command run before its Plugin registered it: load the Plugin, then run the real one. */
  private standIn(e: Entry, id: string, args: unknown): unknown {
    const name = e.manifest.name;
    const again = () => {
      if (this.isStandIn(id) || !this.host.commands.get(id)) {
        this.host.error(`The plugin “${name}” has no Command ${id}.`);
        return false;
      }
      return this.host.commands.run(id, args).result;
    };
    if (e.status === 'failed') return this.host.error(`The plugin “${name}” could not start, so ${id} cannot run.`), false;
    if (e.status === 'active') return again();
    const p = this.activate(e.manifest.id);
    // A Plugin loaded without waiting is active already: run now, so the call happens inside this one.
    const now = () => e.status as PluginStatus;
    return now() === 'active' ? again() : p.then(() => (now() === 'active' ? again() : false));
  }
}
