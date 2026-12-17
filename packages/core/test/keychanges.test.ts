import { describe, expect, it } from 'vitest';
import { Keymap, chordLabel, normalizeChord, readKeyChanges } from '../src';

const ev = (key: string, mods: Partial<{ ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }> = {}) => ({
  key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : undefined, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods,
});

describe('the user’s key changes', () => {
  const make = () => {
    const k = new Keymap();
    k.add({ key: 'Mod+Z', command: 'undo' }, { key: 'Ctrl+Y', command: 'redo' }, { key: 'Mod+Shift+Z', command: 'redo' });
    return k;
  };

  it('moves a binding to another chord', () => {
    const k = make();
    k.setUser([{ command: 'undo', from: 'Ctrl+Z', key: 'Alt+U' }]);
    expect(k.match(ev('z', { ctrlKey: true }), {})).toBeUndefined();
    expect(k.match(ev('u', { altKey: true }), {})?.command).toBe('undo');
    expect(k.chordsFor('undo')).toEqual(['Alt+U']);
  });

  it('turns one binding off and leaves the other of the same Command', () => {
    const k = make();
    k.setUser([{ command: 'redo', from: 'Ctrl+Y' }]);
    expect(k.chordsFor('redo')).toEqual(['Ctrl+Shift+Z']);
    const e = k.entries().find(x => x.default === 'Ctrl+Y')!;
    expect(e).toMatchObject({ command: 'redo', changed: true });
    expect(e.chord).toBeUndefined();
  });

  it('adds a binding of the user’s own, which wins over the app’s for the same chord', () => {
    const k = make();
    k.setUser([{ command: 'theme.set', args: { theme: 'light' }, key: 'Ctrl+Z' }]);
    expect(k.match(ev('z', { ctrlKey: true }), {})).toMatchObject({ command: 'theme.set', args: { theme: 'light' } });
    expect(k.chordsFor('theme.set', { theme: 'light' })).toEqual(['Ctrl+Z']);
    expect(k.chordsFor('theme.set', { theme: 'dark' })).toEqual([]);
  });

  it('applies to bindings a Plugin adds later, and goes when the Plugin does', () => {
    const k = make();
    k.setUser([{ command: 'note.stamp', from: 'Ctrl+Shift+D', key: 'F5' }]);
    const off = k.add({ key: 'Ctrl+Shift+D', command: 'note.stamp' });
    expect(k.chordsFor('note.stamp')).toEqual(['F5']);
    off();
    expect(k.chordsFor('note.stamp')).toEqual([]);
  });

  it('reads saved changes and drops what it cannot use', () => {
    expect(readKeyChanges({ version: 1, changes: [{ command: 'a', from: 'Ctrl+A' }, { command: 'b' }, { from: 'X' }, 'nonsense', { command: 'c', key: 'F2', args: { n: 1 } }] })).toEqual([
      { command: 'a', from: 'Ctrl+A' },
      { command: 'c', key: 'F2', args: { n: 1 } },
    ]);
    expect(readKeyChanges({ version: 9, changes: [] })).toEqual([]);
    expect(readKeyChanges(undefined)).toEqual([]);
  });
});

describe('chordLabel', () => {
  it('leaves chords alone off a Mac', () => {
    expect(chordLabel('Ctrl+Shift+Z')).toBe('Ctrl+Shift+Z');
  });
  it('shows a Mac its own symbols, in its own order', () => {
    expect(chordLabel('Shift+Meta+Z', true)).toBe('⇧⌘Z');
    expect(chordLabel('Ctrl+Alt+Shift+Meta+F3', true)).toBe('⌃⌥⇧⌘F3');
    expect(chordLabel('Ctrl+Space', true)).toBe('⌃Space');
    expect(chordLabel('Meta++', true)).toBe('⌘+');
    expect(chordLabel(normalizeChord('Mod+Shift+Z', true), true)).toBe('⇧⌘Z');
  });
});
