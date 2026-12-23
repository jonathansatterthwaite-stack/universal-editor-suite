// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { copyOf, pictureSvg, pictureTaker, stylesOf } from '../src/picture';

describe('a copy of the window to draw', () => {
  const copy = (html: string, set: (el: HTMLElement) => void = () => {}) => {
    const el = document.createElement('div');
    el.innerHTML = html;
    set(el);
    return copyOf(el, window, { w: 800, h: 600 }) as HTMLElement;
  };
  it('has what is typed and chosen, which markup does not say', () => {
    const c = copy('<input value="old"><input type="checkbox"><textarea>old</textarea><select><option>a</option><option>b</option></select>', el => {
      el.querySelectorAll('input')[0]!.value = 'new';
      el.querySelectorAll('input')[1]!.checked = true;
      el.querySelector('textarea')!.value = 'new text';
      el.querySelector('select')!.selectedIndex = 1;
    });
    expect(c.innerHTML).toBe('<input value="new"><input type="checkbox" value="on" checked=""><textarea>new text</textarea><select><option>a</option><option selected="">b</option></select>');
  });
  it('is moved as far as the original is scrolled', () => {
    const c = copy('<div><p>one</p></div>', el => (el.firstElementChild!.scrollTop = 40));
    expect((c.querySelector('p') as HTMLElement).getAttribute('style')).toContain('-40px');
  });
  it('leaves out tooltips, messages and scripts, and changes nothing in the window', () => {
    const c = copy('<b>x</b><div class="ck-tip">t</div><div class="ck-toasts">m</div><script>1</script>');
    expect(c.innerHTML).toBe('<b>x</b>');
  });
  it('is an image that can be read, whatever is in the text', async () => {
    const el = document.createElement('div');
    el.textContent = 'a \u0001<&\uFFFF b';
    document.documentElement.style.setProperty('--text', '#123456');
    document.head.innerHTML = '<style>.a { font: 12px var(--f); } .b > .c { color: red; }</style>';
    const svg = new DOMParser().parseFromString(pictureSvg(window, el, await stylesOf(document)), 'image/svg+xml');
    expect(svg.querySelector('parsererror')).toBeNull();
    expect(svg.documentElement.getAttribute('style')).toContain('#123456');
    expect(svg.documentElement.textContent).toContain('font: 12px var(--f)');
    expect(svg.documentElement.textContent).toContain('a <& b');
  });
});

describe('when a picture is taken', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  it('is once the app rests in a state that has none', async () => {
    let at = 0;
    const asked: number[] = [], had = new Set([2]);
    // No window: only when it asks for one matters here.
    const t = pictureTaker({ at: () => at, wanted: id => !had.has(id), window: () => void asked.push(at), keep() {} }, 100);
    t.changed();
    await vi.advanceTimersByTimeAsync(60);
    at = 1;
    t.changed();
    await vi.advanceTimersByTimeAsync(60);
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(60);
    expect(asked).toEqual([1]);
    at = 2;
    t.changed();
    await vi.advanceTimersByTimeAsync(200);
    at = 3;
    t.changed();
    t.stop();
    await vi.advanceTimersByTimeAsync(200);
    expect(asked).toEqual([1]);
  });
});
