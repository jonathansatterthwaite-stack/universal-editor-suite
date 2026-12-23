/**
 * Settings (docs/PLAN.md §7.3): two layers, the defaults Plugins declare in their manifests and the user's
 * Preferences on top. There is no per-Workspace layer. Changing a setting is not an Undo step.
 *
 * The user's values are saved as `{ version, values }`. Every saved file has a version and a migration chain,
 * so a later layout of the file can still read an old one. Values for settings nobody declares (a Plugin that is
 * not installed right now) are kept, so they come back with the Plugin.
 */
import type { Json, SettingSpec, SettingsService } from '@chimerikal/plugin-api';

export const PREFS_VERSION = 1;
export interface StoredPrefs {
  version: number;
  values: Record<string, Json>;
}

/** Migrations by the version they read: `MIGRATIONS[n]` turns version n into n + 1. None yet. */
const MIGRATIONS: Record<number, (old: any) => any> = {};

/** Read saved Preferences of any known version. Anything unreadable gives empty Preferences. */
export function migratePrefs(raw: unknown): StoredPrefs {
  let p = raw as StoredPrefs | undefined;
  if (!p || typeof p !== 'object' || typeof p.version !== 'number' || p.version > PREFS_VERSION) return { version: PREFS_VERSION, values: {} };
  while (p.version < PREFS_VERSION) {
    const m = MIGRATIONS[p.version];
    if (!m) return { version: PREFS_VERSION, values: {} };
    p = { ...m(p), version: p.version + 1 } as StoredPrefs;
  }
  return { version: PREFS_VERSION, values: p.values && typeof p.values === 'object' && !Array.isArray(p.values) ? { ...p.values } : {} };
}

/** The limits of a number: a factor goes from 0 to 1 and a percentage from 0 to 100, unless they say something else. `bar`: it is drawn as part of a whole. */
export function numberOf(f: { type?: string; min?: number; max?: number; step?: number; unit?: string; whole?: boolean }) {
  const bar = f.type === 'factor' || f.type === 'percent';
  return {
    ...(bar ? { min: 0, max: f.type === 'percent' ? 100 : 1, step: f.type === 'percent' ? 1 : 0.01 } : {}),
    ...(f.type === 'percent' ? { unit: '%' } : {}),
    ...Object.fromEntries((['min', 'max', 'step', 'unit', 'whole'] as const).flatMap(k => (f[k] === undefined || f[k] === null ? [] : [[k, f[k]]]))),
    bar,
  } as { min?: number; max?: number; step?: number; unit?: string; whole?: boolean; bar: boolean };
}
export const COLOR = /^#[0-9a-f]{6}$/i;
export const DATE = /^\d{4}-\d\d-\d\d$/;

/** Why `value` does not fit `spec`, or undefined if it does. */
export function checkSetting(spec: SettingSpec, value: unknown): string | undefined {
  switch (spec.type) {
    case 'boolean':
      return typeof value === 'boolean' ? undefined : 'it must be true or false';
    case 'text':
      return typeof value === 'string' ? undefined : 'it must be text';
    case 'color':
      return typeof value === 'string' && COLOR.test(value) ? undefined : 'it must be a colour such as #3366ff';
    case 'date':
      return typeof value === 'string' && (!value || DATE.test(value)) ? undefined : 'it must be a date such as 2026-12-31';
    case 'number':
    case 'factor':
    case 'percent': {
      const { min, max } = numberOf(spec);
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'it must be a number';
      if (min !== undefined && value < min) return `it must be at least ${min}`;
      if (max !== undefined && value > max) return `it must be at most ${max}`;
      return undefined;
    }
    case 'choice':
      return (spec.options ?? []).some(o => o.value === value) ? undefined : `it must be one of ${(spec.options ?? []).map(o => o.value).join(', ')}`;
    default:
      return `“${(spec as SettingSpec).type}” is not a kind of setting`;
  }
}

export interface SettingInfo {
  key: string;
  /** Who declared it: a Plugin's name, or "App". */
  owner: string;
  spec: SettingSpec;
}

export class Settings implements SettingsService {
  private specs = new Map<string, SettingInfo>();
  private values: Record<string, Json>;
  private subs = new Set<(key: string) => void>();

  constructor(stored?: unknown, private save: (p: StoredPrefs) => void = () => {}) {
    this.values = migratePrefs(stored ?? { version: PREFS_VERSION, values: {} }).values;
  }

  /** Add settings. Returns the problems; a setting with a problem is left out. */
  declare(owner: string, specs: Record<string, SettingSpec>): string[] {
    const errors: string[] = [];
    for (const [key, spec] of Object.entries(specs)) {
      const bad = this.specs.has(key)
        ? `The setting ${key} is already declared by ${this.specs.get(key)!.owner}.`
        : !spec || typeof spec.title !== 'string'
          ? `The setting ${key} has no title.`
          : (w => w && `The default of the setting ${key} does not fit: ${w}.`)(checkSetting(spec, spec.default));
      if (bad) errors.push(bad);
      else this.specs.set(key, { key, owner, spec });
    }
    return errors;
  }

  /** Take settings out (their Plugin was turned off). The user's values are kept for when they come back. */
  undeclare(keys: string[]) {
    for (const k of keys) this.specs.delete(k);
  }

  list(): SettingInfo[] {
    return [...this.specs.values()];
  }

  info(key: string): SettingInfo | undefined {
    return this.specs.get(key);
  }

  get<T extends Json = Json>(key: string): T {
    const s = this.specs.get(key);
    if (!s) throw new Error(`No setting is called ${key}.`);
    const v = this.values[key];
    // A saved value that no longer fits (the setting changed) reads as the default.
    return (v !== undefined && !checkSetting(s.spec, v) ? v : s.spec.default) as T;
  }

  /** Whether the user changed it from its default. */
  isSet(key: string) {
    const s = this.specs.get(key);
    return !!s && this.values[key] !== undefined && !checkSetting(s.spec, this.values[key]);
  }

  set(key: string, value: Json) {
    const s = this.specs.get(key);
    if (!s) throw new Error(`No setting is called ${key}.`);
    const bad = checkSetting(s.spec, value);
    if (bad) throw new Error(`“${s.spec.title}” was not changed: ${bad}.`);
    if (JSON.stringify(this.get(key)) === JSON.stringify(value)) return;
    // The default is not stored, so a later default applies again.
    if (JSON.stringify(value) === JSON.stringify(s.spec.default)) delete this.values[key];
    else this.values[key] = structuredClone(value);
    this.changed(key);
  }

  reset(key: string) {
    if (!(key in this.values)) return;
    delete this.values[key];
    this.changed(key);
  }

  /** Replace every value at once (Load Factory Settings, or its Undo). Listeners hear about each one that changed. */
  restore(stored: unknown) {
    const before = new Map(this.list().map(s => [s.key, JSON.stringify(this.get(s.key))]));
    this.values = migratePrefs(stored).values;
    this.save(this.toJSON());
    for (const [key, was] of before) if (JSON.stringify(this.get(key)) !== was) for (const f of [...this.subs]) f(key);
  }

  onChange(f: (key: string) => void) {
    this.subs.add(f);
    return () => void this.subs.delete(f);
  }

  toJSON(): StoredPrefs {
    return { version: PREFS_VERSION, values: structuredClone(this.values) };
  }

  private changed(key: string) {
    this.save(this.toJSON());
    for (const f of [...this.subs]) {
      try {
        f(key);
      } catch (e) {
        console.error('A settings listener failed', e);
      }
    }
  }
}
