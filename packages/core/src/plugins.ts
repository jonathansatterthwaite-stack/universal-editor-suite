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
import type { DocumentFormat, DocumentKind, DocumentTemplate, EditorType, MenusService, Plugin, PluginContext, PluginManifest, PluginModule, RegionSpec, SettingSpec, MenuId } from '@chimerikal/plugin-api';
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
  /** The kinds of Document it can show, `*.json` for every plain one whose files end so, `*` for every plain one, and `:pictures` for every one with pictures. */
  shows?: string[];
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
  /** Its files are its text (`{ text }`) as it is, not JSON, and can have any ending. */
  plain?: boolean;
  /** For a plain kind: its files are not text, and its `file` makes them so. */
  binary?: boolean;
  /** Whether `pictures` can say something: known before its code is loaded, which then has it. */
  paintable?: boolean;
  /** Its files open, but New does not offer it (see the manifest's `documentKinds`). */
  retired?: boolean;
  /** For a plain kind: other endings whose files open as this kind, and `*` for any text file no kind names. */
  opens?: string[];
  /** What it was called before, for what was saved then. */
  was?: { id: string; extension?: string }[];
}

/** A Document to start from (the manifest's `templates`). */
export interface TemplateInfo {
  id: string;
  kind: string;
  title: string;
  /** Made when the app starts with no saved session. */
  open?: boolean;
  plugin: string;
}

/** A format Documents are imported from or exported to (the manifest's `formats`). */
export interface FormatInfo {
  id: string;
  kind: string;
  title: string;
  extensions: string[];
  import?: boolean;
  export?: boolean;
  /** What it writes is a page to print. */
  print?: boolean;
  /** Its files in the Project can be opened to look at. */
  opens?: boolean;
  plugin: string;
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
  templates: Map<string, DocumentTemplate>;
  formats: Map<string, DocumentFormat>;
  deactivate?: () => void;
  /** Undo what the Plugin added to the app: its Commands, keys, menu items and settings. */
  off: (() => void)[];
}

const MENUS: MenuId[] = ['file', 'edit', 'view', 'window', 'help', 'search'];
/**
 * What a Plugin may ask for in `permissions`. Plugins run in the app's own page (§6.4), so a permission is the
 * user's consent, shown before installing, and the host API checks it: without `files`, `ctx.files` refuses.
 */
export const PERMISSIONS: Record<string, string> = {
  files: 'Open folders on disk, and read and change the files in them.',
};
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
  else for (const p of (m.permissions as string[] | undefined) ?? []) if (!(p in PERMISSIONS)) bad(`it asks for a permission called “${p}”, which does not exist (there is ${Object.keys(PERMISSIONS).join(', ')}).`);
  if (m.main !== undefined && !str(m.main)) bad('main must be the path of its code.');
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
  list('editors', x => idTitle(x) ?? (x.was !== undefined && !(Array.isArray(x.was) && x.was.every(str)) ? 'has a was that is not a list of ids' : x.minSize !== undefined && !(isObj(x.minSize) && typeof x.minSize.w === 'number' && typeof x.minSize.h === 'number') ? 'has a minSize without w and h' : x.shows !== undefined && !(Array.isArray(x.shows) && x.shows.every(str)) ? 'has a shows that is not a list of Document kinds' : undefined));
  list(
    'documentKinds',
    x =>
      idTitle(x) ??
      (x.transient !== undefined && typeof x.transient !== 'boolean'
        ? 'has a transient that is not true or false'
        : x.extension !== undefined && (typeof x.extension !== 'string' || !/^(\.[a-z0-9-]+)+$/.test(x.extension))
          ? 'has an extension that is not like ".scene.json"'
          : x.was !== undefined && !(Array.isArray(x.was) && x.was.every(w => isObj(w) && str(w.id) && (w.extension === undefined || typeof w.extension === 'string')))
            ? 'has a was that is not a list of { id, extension }'
            : x.plain !== undefined && (typeof x.plain !== 'boolean' || (x.plain && !x.extension))
              ? 'has a plain that is not true or false, or no extension for its files'
              : x.retired !== undefined && typeof x.retired !== 'boolean'
              ? 'has a retired that is not true or false'
              : x.pictures !== undefined && typeof x.pictures !== 'boolean'
              ? 'has a pictures that is not true or false'
              : x.binary !== undefined && (typeof x.binary !== 'boolean' || (x.binary && x.plain !== true))
              ? 'has a binary that is not true or false, or is not plain'
              : x.opens !== undefined && !(x.plain === true && Array.isArray(x.opens) && x.opens.every(e => typeof e === 'string' && /^(?:\*|\.[a-z0-9-]+)$/.test(e)))
                ? 'has an opens that is not a list of endings such as ".js", or is not plain'
                : undefined),
  );
  list('templates', x => idTitle(x) ?? (!str(x.kind) ? 'has no kind' : x.open !== undefined && typeof x.open !== 'boolean' ? 'has an open that is not true or false' : undefined));
  list(
    'formats',
    x =>
      idTitle(x) ??
      (!str(x.kind)
        ? 'has no kind'
        : !Array.isArray(x.extensions) || !x.extensions.length || !x.extensions.every(e => typeof e === 'string' && /^\.[a-z0-9]{1,15}$/.test(e))
          ? 'needs extensions, a list such as [".md"]'
          : x.import !== true && x.export !== true
            ? 'needs import or export to be true'
            : x.print === true && x.export !== true
              ? 'needs export to be true to print'
              : x.opens === true && x.import !== true
                ? 'needs import to be true to open files'
                : undefined),
  );
  list('commands', x => idTitle(x) ?? (x.when !== undefined && typeof x.when !== 'string' ? 'has a when that is not text' : undefined));
  list('keymap', x => (!str(x.key) ? 'has no key' : !str(x.command) ? 'has no command' : undefined));
  list('menus', x => (!MENUS.includes(x.menu as MenuId) ? `has no menu (one of ${MENUS.join(', ')})` : !str(x.command) ? 'has no command' : undefined));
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
  private kindOwner = new Map<string, { plugin: string; title: string; transient?: boolean; extension?: string; plain?: boolean; binary?: boolean; paintable?: boolean; retired?: boolean; opens?: string[]; was?: { id: string; extension?: string }[] }>();
  private commandOwner = new Map<string, { plugin: string; title: string; when?: string }>();
  private templateOwner = new Map<string, TemplateInfo>();
  private formatOwner = new Map<string, FormatInfo>();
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
    for (const t of c.templates ?? []) taken('template', t.id, this.templateOwner.get(t.id)?.plugin);
    for (const f of c.formats ?? []) taken('format', f.id, this.formatOwner.get(f.id)?.plugin);
    for (const x of c.commands ?? []) taken('Command', x.id, this.commandOwner.get(x.id)?.plugin ?? (this.host.commands.get(x.id) ? 'the app' : undefined));
    for (const k of Object.keys(c.settings ?? {})) taken('setting', k, this.host.settings.info(k)?.owner);
    if (errs.length) return errs;

    const entry: Entry = { manifest: m, plugin, status: 'idle', editors: new Map(), kinds: new Map(), templates: new Map(), formats: new Map(), off: [] };
    this.entries.set(m.id, entry);
    for (const e of c.editors ?? []) this.editorOwner.set(e.id, { plugin: m.id, info: { id: e.id, title: e.title, regions: e.regions, minSize: e.minSize, ...(e.shows ? { shows: [...e.shows] } : {}) } });
    for (const k of c.documentKinds ?? [])
      this.kindOwner.set(k.id, { plugin: m.id, title: k.title, ...(k.transient ? { transient: true } : {}), ...(k.extension ? { extension: k.extension } : {}), ...(k.plain ? { plain: true } : {}), ...(k.binary ? { binary: true } : {}), ...(k.pictures ? { paintable: true } : {}), ...(k.retired ? { retired: true } : {}), ...(k.opens ? { opens: k.opens } : {}), ...(k.was ? { was: k.was } : {}) });
    for (const t of c.templates ?? []) this.templateOwner.set(t.id, { id: t.id, kind: t.kind, title: t.title, ...(t.open ? { open: true } : {}), plugin: m.id });
    for (const f of c.formats ?? [])
      this.formatOwner.set(f.id, { id: f.id, kind: f.kind, title: f.title, extensions: [...f.extensions], ...(f.import ? { import: true } : {}), ...(f.export ? { export: true } : {}), ...(f.print ? { print: true } : {}), ...(f.opens ? { opens: true } : {}), plugin: m.id });
    for (const x of c.commands ?? []) {
      this.commandOwner.set(x.id, { plugin: m.id, title: x.title, when: x.when });
      const c: Command = { id: x.id, title: x.title, module: m.name, when: x.when, run: args => this.standIn(entry, x.id, args) };
      this.standIns.set(x.id, c);
      entry.off.push(this.host.commands.register(c));
    }
    if (c.keymap?.length) entry.off.push(this.host.keymap.add(...c.keymap));
    for (const e of c.menus ?? []) entry.off.push(this.host.menus.add(e));
    const keys = Object.keys(c.settings ?? {});
    errs.push(...this.host.settings.declare(m.name, c.settings ?? {}));
    entry.off.push(() => this.host.settings.undeclare(keys.filter(k => this.host.settings.info(k)?.owner === m.name)));
    return errs;
  }

  /**
   * Take a Plugin out of the app while it runs (turned off, removed, or about to be loaded again): deactivate it and
   * remove everything it added. Areas showing its Editor types become Placeholders (the host redraws them); its
   * Documents stay open. Returns its Editor types, or undefined if it was not added.
   */
  remove(id: string): string[] | undefined {
    const e = this.entries.get(id);
    if (!e) return undefined;
    if (e.status === 'active') {
      try {
        e.deactivate?.();
      } catch (err) {
        console.error(`Plugin ${id} failed to deactivate`, err);
      }
    }
    for (const f of e.off.splice(0).reverse()) f();
    const c = e.manifest.contributes ?? {};
    for (const x of c.editors ?? []) this.editorOwner.delete(x.id);
    for (const x of c.documentKinds ?? []) this.kindOwner.delete(x.id);
    for (const x of c.templates ?? []) this.templateOwner.delete(x.id);
    for (const x of c.formats ?? []) this.formatOwner.delete(x.id);
    for (const x of c.commands ?? []) {
      this.commandOwner.delete(x.id);
      this.standIns.delete(x.id);
    }
    this.entries.delete(id);
    // Anything still waiting for it (a stand-in, a loading Area) sees it is gone.
    e.status = 'failed';
    e.error = 'It was turned off.';
    this.host.changed(id);
    return (c.editors ?? []).map(x => x.id);
  }

  /** The Plugin's manifest. */
  manifest(id: string): PluginManifest | undefined {
    return this.entries.get(id)?.manifest;
  }

  /** What the Plugin asked for in its manifest (`PERMISSIONS`). */
  permissions(id: string): string[] {
    return this.entries.get(id)?.manifest.permissions ?? [];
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
    for (const id of this.kindOwner.keys()) out.set(id, this.kind(id)!);
    return out;
  }
  /** One kind, for what is asked about every Document. */
  kind(id: string): KindInfo | undefined {
    const o = this.kindOwner.get(id);
    return o && { ...this.entries.get(o.plugin)?.kinds.get(id), ...o, id };
  }

  /** Every template, in the order the Plugins were added. */
  templates(): TemplateInfo[] {
    return [...this.templateOwner.values()];
  }

  /** A template's code, once its Plugin is active. */
  template(id: string): DocumentTemplate | undefined {
    const o = this.templateOwner.get(id);
    return o && this.entries.get(o.plugin)?.templates.get(id);
  }

  /** Every format, in the order the Plugins were added. */
  formats(): FormatInfo[] {
    return [...this.formatOwner.values()];
  }

  /** A format's code, once its Plugin is active. */
  format(id: string): DocumentFormat | undefined {
    const o = this.formatOwner.get(id);
    return o && this.entries.get(o.plugin)?.formats.get(id);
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
    // Taken out while its code was loading: leave it out.
    if (this.entries.get(m.id) !== e) return;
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
    for (const t of mod?.templates ?? []) {
      if (declared(m.contributes?.templates, t.id)) e.templates.set(t.id, t);
      else problems.push(`its code has a template ${t.id} that the manifest does not declare`);
    }
    for (const f of mod?.formats ?? []) {
      if (declared(m.contributes?.formats, f.id)) e.formats.set(f.id, f);
      else problems.push(`its code has a format ${f.id} that the manifest does not declare`);
    }
    for (const x of m.contributes?.formats ?? [])
      for (const [can, f] of [['import', 'read'], ['export', 'write']] as const) if (x[can] && !e.formats.get(x.id)?.[f]) problems.push(`its code cannot ${can} the format ${x.id}`);
    for (const x of m.contributes?.editors ?? []) if (!e.editors.has(x.id)) problems.push(`its code has no Editor type ${x.id}`);
    for (const x of m.contributes?.templates ?? []) if (!e.templates.has(x.id)) problems.push(`its code has no template ${x.id}`);
    // What the Plugin adds while it runs is taken away with it (`remove`), even if its deactivate forgets.
    const track = (off: () => void) => {
      let done = false;
      const once = () => {
        if (done) return;
        done = true;
        off();
      };
      e.off.push(once);
      return once;
    };
    const host = this.host.context({ id: m.id, name: m.name });
    const ctx: PluginContext = {
      ...host,
      menus: { add: x => track(host.menus.add(x)) },
      plugin: { id: m.id, name: m.name },
      commands: {
        register: c => {
          const d = this.commandOwner.get(c.id);
          return track(this.host.commands.register({ id: c.id, title: c.title ?? d?.title ?? c.id, module: m.name, when: c.when ?? d?.when, run: (a: unknown) => c.run(a as never) }));
        },
        run: (id, a) => this.host.commands.run(id, a).ran,
        call: (id, a) => this.host.commands.run(id, a).result,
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
