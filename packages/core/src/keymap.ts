/** Keymap: key chords bound to command ids, as data (docs/PLAN.md §5.1, §9). */
import { compileWhen, type WhenContext } from './when';

export interface KeyBinding {
  /** Like `Ctrl+Shift+Z`, `Mod+Space`, `F3`. `Mod` is Ctrl, or Cmd on macOS. */
  key: string;
  command: string;
  args?: unknown;
  when?: string;
}

export interface KeyEventLike {
  key: string;
  code?: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

const ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const;
const ALIASES: Record<string, string> = {
  ' ': 'Space', spacebar: 'Space', esc: 'Escape', del: 'Delete', cmd: 'Meta', command: 'Meta', control: 'Ctrl', option: 'Alt',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
};

const keyName = (k: string) => {
  const a = ALIASES[k.toLowerCase()] ?? ALIASES[k] ?? k;
  return a.length === 1 ? a.toUpperCase() : a[0]!.toUpperCase() + a.slice(1);
};

/** Canonical form of a chord written by hand: modifiers in a fixed order, `Mod` resolved for the platform. */
export function normalizeChord(chord: string, mac = false): string {
  const parts = chord.split('+').map(p => p.trim()).filter(Boolean);
  // A trailing "+" means the plus key itself.
  if (chord.trim().endsWith('++') || chord.trim() === '+') parts.push('+');
  const mods = new Set<string>();
  let key = '';
  for (const p of parts) {
    const n = p.toLowerCase() === 'mod' ? (mac ? 'Meta' : 'Ctrl') : keyName(p);
    if ((ORDER as readonly string[]).includes(n)) mods.add(n);
    else key = n;
  }
  return [...ORDER.filter(m => mods.has(m)), key].join('+');
}

/** Whether this is a Mac (or an iPad), where `Mod` is Cmd and chords are shown with ⌘ ⌥ ⇧ ⌃. */
export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
}

const MAC_MODS: Record<string, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Meta: '⌘' };
/**
 * A canonical chord as people read it on this platform: unchanged on Windows and Linux (`Ctrl+Shift+Z`), and with
 * the Mac's symbols in the Mac's order on a Mac (`⇧⌘Z`).
 */
export function chordLabel(chord: string, mac = false): string {
  if (!mac || !chord) return chord;
  const parts = chord.endsWith('++') ? [...chord.slice(0, -2).split('+').filter(Boolean), '+'] : chord.split('+');
  const key = parts.pop()!;
  const order = ['Ctrl', 'Alt', 'Shift', 'Meta'];
  const mods = parts.sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(m => MAC_MODS[m] ?? m + '+');
  return mods.join('') + (MAC_MODS[key] ?? key);
}

/** The chord a key event represents, in canonical form. Letters and digits come from the physical key, so Shift does not change them. */
export function chordOf(e: KeyEventLike): string {
  let key = e.key;
  if (e.code?.startsWith('Key')) key = e.code.slice(3);
  else if (e.code?.startsWith('Digit')) key = e.code.slice(5);
  const name = keyName(key);
  const mods = ORDER.filter(m => (m === 'Ctrl' ? e.ctrlKey : m === 'Alt' ? e.altKey : m === 'Shift' ? e.shiftKey : e.metaKey));
  if ((ORDER as readonly string[]).includes(name)) return mods.join('+'); // a modifier on its own
  return [...mods, name].join('+');
}

/**
 * One change the user made to the keys (the Keymap in Preferences). `from` names a binding the app or a Plugin set,
 * by its chord; without it the change adds a binding of the user's own. Without `key` the binding is turned off.
 */
export interface KeyChange {
  command: string;
  args?: unknown;
  /** The chord of the binding it changes, in canonical form. None: a binding the user added. */
  from?: string;
  /** The chord it has now. None: turned off. */
  key?: string;
}

/** One row of the keymap as the user sees it: a binding with the chord it has now and the one it came with. */
export interface KeymapEntry {
  command: string;
  args?: unknown;
  when?: string;
  /** Its chord now; none if the user turned it off. */
  chord?: string;
  /** The chord the app or a Plugin gave it; none for a binding the user added. */
  default?: string;
  /** The user changed it (or added it). */
  changed: boolean;
}

export const KEYMAP_VERSION = 1;

/** Read saved key changes (`keymap.json`); anything unreadable is dropped. */
export function readKeyChanges(raw: unknown): KeyChange[] {
  const r = raw as { version?: unknown; changes?: unknown } | undefined;
  if (!r || typeof r !== 'object' || r.version !== KEYMAP_VERSION || !Array.isArray(r.changes)) return [];
  return r.changes.flatMap((c): KeyChange[] => {
    if (!c || typeof c !== 'object' || typeof c.command !== 'string' || !c.command) return [];
    const from = typeof c.from === 'string' && c.from ? c.from : undefined;
    const key = typeof c.key === 'string' && c.key ? c.key : undefined;
    if (!from && !key) return [];
    return [{ command: c.command, ...(c.args !== undefined ? { args: c.args } : {}), ...(from ? { from } : {}), ...(key ? { key } : {}) }];
  });
}

type LiveBinding = KeyBinding & { chord: string; default?: string; changed: boolean };
const sameArgs = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export class Keymap {
  private bindings: (KeyBinding & { chord: string })[] = [];
  private user: KeyChange[] = [];
  /** The bindings in effect: the app's and Plugins', with the user's changes, the user's own last so they win. */
  private live?: LiveBinding[];

  constructor(private mac = false) {}

  /** A chord in this platform's canonical form. */
  normalize(chord: string) {
    return normalizeChord(chord, this.mac);
  }

  /** Add bindings. Later bindings win over earlier ones for the same chord, so user keymaps go last. */
  add(...bs: KeyBinding[]): () => void {
    const added = bs.map(b => ({ ...b, chord: normalizeChord(b.key, this.mac) }));
    this.bindings.push(...added);
    this.live = undefined;
    return () => {
      this.bindings = this.bindings.filter(b => !added.includes(b));
      this.live = undefined;
    };
  }

  /** Replace the user's changes. */
  setUser(changes: KeyChange[]) {
    this.user = changes.map(c => ({ ...c, ...(c.from ? { from: this.normalize(c.from) } : {}), ...(c.key ? { key: this.normalize(c.key) } : {}) }));
    this.live = undefined;
  }

  userChanges(): KeyChange[] {
    return structuredClone(this.user);
  }

  private effective() {
    if (this.live) return this.live;
    const out: LiveBinding[] = [];
    for (const b of this.bindings) {
      const c = this.user.find(u => u.from === b.chord && u.command === b.command && sameArgs(u.args, b.args));
      if (!c) out.push({ ...b, default: b.chord, changed: false });
      else if (c.key) out.push({ ...b, key: c.key, chord: c.key, default: b.chord, changed: true });
    }
    for (const c of this.user) if (!c.from && c.key) out.push({ key: c.key, chord: c.key, command: c.command, ...(c.args !== undefined ? { args: c.args } : {}), changed: true });
    return (this.live = out);
  }

  /** Every binding, with the ones the user turned off, for the Keymap in Preferences. */
  entries(): KeymapEntry[] {
    const out: KeymapEntry[] = [];
    for (const b of this.bindings) {
      const c = this.user.find(u => u.from === b.chord && u.command === b.command && sameArgs(u.args, b.args));
      out.push({
        command: b.command,
        ...(b.args !== undefined ? { args: b.args } : {}),
        ...(b.when ? { when: b.when } : {}),
        ...(c ? (c.key ? { chord: c.key } : {}) : { chord: b.chord }),
        default: b.chord,
        changed: !!c,
      });
    }
    for (const c of this.user) if (!c.from && c.key) out.push({ command: c.command, ...(c.args !== undefined ? { args: c.args } : {}), chord: c.key, changed: true });
    return out;
  }

  /** The binding to run for this event in this context, if any. */
  match(e: KeyEventLike, ctx: WhenContext, enabled: (b: KeyBinding) => boolean = () => true): KeyBinding | undefined {
    const chord = chordOf(e);
    const live = this.effective();
    for (let i = live.length - 1; i >= 0; i--) {
      const b = live[i]!;
      if (b.chord === chord && compileWhen(b.when)(ctx) && enabled(b)) return b;
    }
    return undefined;
  }

  /** The chords bound to a command, for showing in menus; with `args`, only bindings with those arguments. */
  chordsFor(command: string, args?: unknown): string[] {
    return this.effective()
      .filter(b => b.command === command && (args === undefined || sameArgs(b.args, args)))
      .map(b => b.chord);
  }
}
