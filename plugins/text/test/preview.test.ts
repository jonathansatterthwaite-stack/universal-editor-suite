// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parse } from '../src/model';
import { createView } from '../src/view';

function setup(locked = true) {
  const opened: string[] = [], state = { locked, typed: 0 };
  const el = document.createElement('div');
  document.body.replaceChildren(el);
  const link = { type: 'text', text: 'the notes', marks: [{ type: 'link', attrs: { href: 'notes.md' } }] };
  const v = createView(el, parse({ content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Read ' }, link] }] }), {
    typed: () => void state.typed++, moved() {}, focus() {}, blur() {}, undo() {}, redo() {}, files() {},
    images: { get: async () => undefined, onChange: () => () => {}, resize() {} },
    links: { open: href => void opened.push(href), tip() {} },
    locked: () => state.locked,
  });
  const press = (type: string, o: MouseEventInit = {}) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...o });
    el.querySelector('a')!.dispatchEvent(e);
    return e.defaultPrevented;
  };
  return { v, state, opened, press, dom: v.view.dom };
}

describe('a preview', () => {
  it('opens a link with a plain click, which the page itself never follows', () => {
    const { press, opened } = setup();
    expect(press('click')).toBe(true);
    expect(opened).toEqual(['notes.md']);
  });
  it('is not an edit field, and still takes the keyboard', () => {
    const { v, dom } = setup();
    expect([v.view.editable, dom.getAttribute('role'), dom.tabIndex, dom.getAttribute('spellcheck')]).toEqual([false, 'document', 0, 'false']);
  });
  it('becomes one that can be edited, and back, with the same text on screen', () => {
    const { v, state, press, opened, dom } = setup();
    const a = dom.querySelector('a');
    state.locked = false;
    v.relock();
    expect([v.view.editable, dom.getAttribute('role'), dom.querySelector('a') === a]).toEqual([true, 'textbox', true]);
    press('click');
    expect(opened).toEqual([]);
    press('click', { ctrlKey: true });
    expect(opened).toEqual(['notes.md']);
    state.locked = true;
    v.relock();
    expect(v.view.editable).toBe(false);
    expect(state.typed).toBe(0);
  });
  it('selects only its own text with Ctrl+A', () => {
    const { dom } = setup();
    document.body.append('elsewhere');
    dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(String(getSelection())).toBe('Read the notes');
  });
});
