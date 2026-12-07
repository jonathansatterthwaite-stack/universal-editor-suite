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

export class Keymap {
  private bindings: (KeyBinding & { chord: string })[] = [];

  constructor(private mac = false) {}

  /** Add bindings. Later bindings win over earlier ones for the same chord, so user keymaps go last. */
  add(...bs: KeyBinding[]): () => void {
    const added = bs.map(b => ({ ...b, chord: normalizeChord(b.key, this.mac) }));
    this.bindings.push(...added);
    return () => {
      this.bindings = this.bindings.filter(b => !added.includes(b));
    };
  }

  /** The binding to run for this event in this context, if any. */
  match(e: KeyEventLike, ctx: WhenContext, enabled: (b: KeyBinding) => boolean = () => true): KeyBinding | undefined {
    const chord = chordOf(e);
    for (let i = this.bindings.length - 1; i >= 0; i--) {
      const b = this.bindings[i]!;
      if (b.chord === chord && compileWhen(b.when)(ctx) && enabled(b)) return b;
    }
    return undefined;
  }

  /** The chords bound to a command, for showing in menus. */
  chordsFor(command: string): string[] {
    return this.bindings.filter(b => b.command === command).map(b => b.chord);
  }
}
