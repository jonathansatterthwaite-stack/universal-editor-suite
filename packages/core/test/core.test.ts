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

describe('reload', () => {
  it('replaces the data without an Undo step', async () => {
    const { DataStore } = await import('../src/data');
    const u = new UndoStack();
    const store = new DataStore(u);
    const doc = store.add({ kind: 'k', name: 'n' }, { a: 1 });
    const causes: string[] = [];
    store.onChange(e => e.type === 'data' && causes.push(e.cause));
    store.reload(doc, { a: 2 });
    store.reload(doc, { a: 2 });
    expect(store.get(doc)).toEqual({ a: 2 });
    expect(causes).toEqual(['reload']);
    expect(u.steps()).toEqual([]);
  });
});

describe('commands with the same id', () => {
  it('runs the newest, and the earlier one again when that is removed', () => {
    const r = new CommandRegistry();
    const offA = r.register({ id: 'a', title: 'A', run: () => 'first' });
    const offB = r.register({ id: 'a', title: 'A', run: () => 'second' });
    expect(r.run('a').result).toBe('second');
    expect(r.list()).toHaveLength(1);
    offB();
    expect(r.run('a').result).toBe('first');
    offA();
    expect(r.run('a').ran).toBe(false);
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

  it('goes to any position, telling listeners once', () => {
    let v = 0;
    let heard = 0;
    const u = new UndoStack();
    for (let i = 1; i <= 4; i++) {
      v = i;
      u.push({ label: `set ${i}`, doc: i === 3 ? 'd' : undefined, undo: () => (v = i - 1), redo: () => (v = i) });
    }
    u.onChange(() => heard++);
    u.goTo(1);
    expect([v, u.position, heard]).toEqual([1, 1, 1]);
    expect(u.steps().map(s => s.label)).toEqual(['set 1', 'set 2', 'set 3', 'set 4']);
    expect(u.steps()[2]!.doc).toBe('d');
    u.goTo(3);
    expect([v, u.position, heard]).toEqual([3, 3, 2]);
    u.goTo(3);
    expect(heard).toBe(2);
    u.goTo(-5);
    expect(v).toBe(0);
    u.goTo(99);
    expect([v, u.position]).toEqual([4, 4]);
  });

  it('keeps the innermost Command call with each step, as it was called', () => {
    const r = new CommandRegistry();
    const u = new UndoStack(undefined, () => r.running);
    const step = (label: string) => u.push({ label, undo() {}, redo() {} });
    r.register<{ n: number }>({ id: 'x.one', title: 'One', module: 'X', run: a => (step('one'), (a.n = 99)) });
    r.register({ id: 'x.both', title: 'Both', run: () => (r.run('x.one', { n: 1 }), step('outer')) });
    r.run('x.both');
    step('direct');
    expect(u.steps().map(s => s.call)).toEqual([
      { command: 'x.one', title: 'One', module: 'X', args: { n: 1 } },
      { command: 'x.both', title: 'Both', module: 'App' },
      undefined,
    ]);
    r.register({ id: 'x.bad', title: 'Bad', run: () => { throw new Error('no'); } });
    expect(() => r.run('x.bad')).toThrow('no');
    expect(r.running).toBeUndefined();
  });

  it('drops the oldest past the limit', () => {
    const u = new UndoStack(2);
    for (let i = 0; i < 4; i++) u.push({ label: String(i), undo() {}, redo() {} });
    expect(u.labels.done).toEqual(['2', '3']);
  });
});
