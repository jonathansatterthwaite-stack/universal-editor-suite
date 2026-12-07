import { describe, expect, it } from 'vitest';
import { CommandRegistry, Keymap, UndoStack, chordOf, evalWhen, normalizeChord } from '../src';

describe('when clauses', () => {
  const ctx = { editor: 'text', inputFocused: false, 'area.maximized': true, count: 2 };
  it.each([
    ['', true],
    ['editor == text', true],
    ['editor != text', false],
    ['editor == "text"', true],
    ['!inputFocused', true],
    ['editor == text && !inputFocused', true],
    ['editor == info || area.maximized', true],
    ['!(editor == text && area.maximized)', false],
    ['count == 2', true],
    ['missing', false],
  ])('%s → %s', (src, want) => expect(evalWhen(src, ctx)).toBe(want));

  it('reports syntax errors', () => {
    expect(() => evalWhen('editor ==', ctx)).toThrow(/value/);
    expect(() => evalWhen('(editor', ctx)).toThrow(/\)/);
    expect(() => evalWhen('a b', ctx)).toThrow(/end/);
  });
});

describe('keymap', () => {
  const ev = (key: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {}, code?: string) => ({
    key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods,
  });

  it('normalizes chords', () => {
    expect(normalizeChord('shift+ctrl+z')).toBe('Ctrl+Shift+Z');
    expect(normalizeChord('Mod+Space')).toBe('Ctrl+Space');
    expect(normalizeChord('Mod+Space', true)).toBe('Meta+Space');
    expect(normalizeChord('Ctrl++')).toBe('Ctrl++');
    expect(chordOf(ev(' ', { ctrlKey: true }, 'Space'))).toBe('Ctrl+Space');
    expect(chordOf(ev('Z', { ctrlKey: true, shiftKey: true }, 'KeyZ'))).toBe('Ctrl+Shift+Z');
    expect(chordOf(ev('Control', { ctrlKey: true }))).toBe('Ctrl');
  });

  it('later bindings win, and when clauses filter', () => {
    const k = new Keymap();
    k.add({ key: 'Ctrl+Z', command: 'undo', when: '!inputFocused' });
    expect(k.match(ev('z', { ctrlKey: true }, 'KeyZ'), { inputFocused: false })?.command).toBe('undo');
    expect(k.match(ev('z', { ctrlKey: true }, 'KeyZ'), { inputFocused: true })).toBeUndefined();
    const off = k.add({ key: 'Ctrl+Z', command: 'other' });
    expect(k.match(ev('z', { ctrlKey: true }, 'KeyZ'), {})?.command).toBe('other');
    off();
    expect(k.match(ev('z', { ctrlKey: true }, 'KeyZ'), {})?.command).toBe('undo');
    expect(k.chordsFor('undo')).toEqual(['Ctrl+Z']);
  });
});

describe('commands', () => {
  it('runs enabled commands only', () => {
    let ctx: Record<string, unknown> = { editor: 'text' };
    const reg = new CommandRegistry(() => ctx);
    const seen: unknown[] = [];
    const off = reg.register({ id: 't.save', title: 'Save', when: 'editor == text', run: a => seen.push(a) });
    expect(reg.run('t.save', 1)).toEqual({ ran: true, result: 1 });
    ctx = { editor: 'info' };
    expect(reg.run('t.save', 2).ran).toBe(false);
    off();
    expect(reg.get('t.save')).toBeUndefined();
    expect(seen).toEqual([1]);
  });
});

describe('undo stack', () => {
  it('undoes and redoes, and a new change clears redo', () => {
    let v = 0;
    const u = new UndoStack();
    const set = (to: number, from: number) => u.push({ label: `set ${to}`, undo: () => (v = from), redo: () => (v = to) });
    v = 1; set(1, 0);
    v = 2; set(2, 1);
    u.undo();
    expect(v).toBe(1);
    u.redo();
    expect(v).toBe(2);
    u.undo();
    v = 5; set(5, 1);
    expect(u.canRedo).toBe(false);
    expect(u.labels.done).toEqual(['set 1', 'set 5']);
  });

  it('drops the oldest past the limit', () => {
    const u = new UndoStack(2);
    for (let i = 0; i < 4; i++) u.push({ label: String(i), undo() {}, redo() {} });
    expect(u.labels.done).toEqual(['2', '3']);
  });
});
