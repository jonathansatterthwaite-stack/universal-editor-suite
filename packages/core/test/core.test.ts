import fc from 'fast-check';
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
  it('undoes and redoes, and after a new change there is nothing to redo', () => {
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

describe('timelines', () => {
  /** A history of texts, where each step can only be undone and redone between its own two. */
  const setup = (limit?: number) => {
    let v = '';
    const u = new UndoStack(limit);
    const to = (from: string, next: string) => {
      if (v !== from) throw new Error(`at “${v}”, not “${from}”`);
      v = next;
    };
    const add = (c: string) => {
      const from = v, next = v + c;
      v = next;
      u.push({ label: c, undo: () => to(next, from), redo: () => to(from, next) });
      return u.at;
    };
    return { u, add, get v() { return v; } };
  };
  const line = (u: UndoStack) => u.steps().map(s => s.label).join('');

  it('keeps what was undone when something else is done, and goes between them', () => {
    const t = setup(), a = t.add('a'), b = t.add('b'), c = t.add('c');
    t.u.goTo(1);
    const d = t.add('d');
    expect([line(t.u), t.u.all().map(s => [s.id, s.after])]).toEqual(['ad', [[a, 0], [b, a], [c, b], [d, a]]]);
    let heard = 0;
    t.u.onChange(() => heard++);
    expect([t.u.goToStep(c), t.v, line(t.u), heard]).toEqual([true, 'abc', 'abc', 1]);
    // Redo goes the way the app went last.
    t.u.goToStep(a);
    t.u.redo();
    expect([t.v, line(t.u)]).toEqual(['ab', 'abc']);
    t.u.goToStep(d);
    t.u.undo();
    t.u.redo();
    expect([t.v, line(t.u), t.u.goToStep(99), t.v]).toEqual(['ad', 'ad', false, 'ad']);
    t.u.goToStep(0);
    expect([t.v, t.u.at, t.u.position]).toEqual(['', 0, 0]);
  });
  it('keeps the limit on this timeline, and as many on the others', () => {
    const t = setup(3), a = t.add('a');
    for (const c of 'bcde') {
      t.add(c);
      t.u.undo();
    }
    expect(t.u.all().map(s => s.label).join('')).toBe('abcde');
    t.add('f');
    // Four others are one too many: the oldest goes.
    expect(t.u.all().map(s => s.label).join('')).toBe('acdef');
    t.u.setPicture(a, 'A');
    t.add('g');
    // “a” is Start now, and what split off after it can still be reached.
    t.add('h');
    expect([line(t.u), t.u.all().length, t.u.picture(0)]).toEqual(['fgh', 6, 'A']);
    t.u.goToStep(t.u.all().find(s => s.label === 'c')!.id);
    expect(t.v).toBe('ac');
    t.u.goTo(0);
    expect([t.v, t.u.canUndo]).toEqual(['a', false]);
    t.u.redo();
    t.add('i');
    t.add('j');
    // Now “c” is Start: the rest hung on “a”.
    t.add('k');
    expect(t.u.all().map(s => s.label).join('')).toBe('ijk');
  });
  it('whatever is done, each step is only run from its own state', () => {
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.constant('add'), fc.constant('undo'), fc.constant('redo'), fc.nat(30)), { maxLength: 60 }), fc.integer({ min: 1, max: 8 }), (acts, limit) => {
        const t = setup(limit), was = new Map<number, string>([[0, '']]);
        let c = 97;
        for (const a of acts) {
          const start = t.u.steps()[0]?.after;
          if (a === 'add') was.set(t.add(String.fromCharCode(c++)), t.v);
          else if (a === 'undo') t.u.undo();
          else if (a === 'redo') t.u.redo();
          else t.u.goToStep(a as number);
          expect(start ?? 0).toBe(0);
          if (t.u.at) expect(t.v).toBe(was.get(t.u.at));
          expect(t.u.position).toBeLessThanOrEqual(limit);
          const all = t.u.all(), ids = new Set([0, ...all.map(s => s.id)]);
          expect(all.every(s => ids.has(s.after) && s.after < s.id)).toBe(true);
          expect(all.length).toBeLessThanOrEqual(limit * 2 + Math.max(0, t.u.steps().length - limit));
        }
      }),
    );
  });
});
