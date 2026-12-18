import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataStore, UndoStack } from '../src';

describe('an edit that is still going on', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const setup = () => {
    const undo = new UndoStack(), store = new DataStore(undo);
    const id = store.add({ kind: 'k', name: 'n' }, { text: '', n: 0 });
    let typed = '';
    const commit = vi.fn(() => typed !== (store.get(id) as any).text && store.change(id, 'Type', d => void (d.text = typed)));
    const type = (s: string) => ((typed += s), store.defer(id, commit));
    return { undo, store, id, commit, type, text: () => (store.get(id) as any).text };
  };

  it('is one step for each pause', () => {
    const { undo, type, text, commit } = setup();
    for (const c of 'abc') type(c), vi.advanceTimersByTime(600);
    expect(commit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect([text(), undo.labels.done]).toEqual(['abc', ['Type']]);
    vi.advanceTimersByTime(5000);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('comes before a change from elsewhere, Undo and Redo, and is never lost', () => {
    const { undo, store, id, type, text } = setup();
    type('a');
    store.change(id, 'Other', d => void d.n++);
    expect(undo.labels.done).toEqual(['Type', 'Other']);
    type('b');
    undo.undo();
    // The undo took back what was typed last, as it would have after the pause.
    expect([text(), undo.labels]).toEqual(['a', { done: ['Type', 'Other'], undone: ['Type'] }]);
    vi.advanceTimersByTime(5000);
    expect(undo.canRedo).toBe(true);
    store.flush(id);
    undo.goTo(0);
    expect(text()).toBe('');
  });

  it('is finished by flush, only in the Document named, and goes on after an error', () => {
    const { store, id, type, text } = setup();
    const other = store.add({ kind: 'k', name: 'm' }, {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    store.defer(other, () => { throw new Error('no'); });
    type('x');
    store.flush(other);
    expect(error).toHaveBeenCalledTimes(1);
    expect(text()).toBe('');
    store.flush();
    expect(text()).toBe('x');
    error.mockRestore();
  });
});
