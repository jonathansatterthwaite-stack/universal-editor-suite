/** The panels this editor puts in Properties. They fold as the host's own do, and stay folded for the next thing selected. */
const folded = new Set<string>();

const CHEVRON = '<svg class="ic" viewBox="0 0 16 16" width="11" height="11"><path d="M4 6l4 4 4-4"/></svg>';
/** `title` can have markup. What is in a tag in it, such as a count, is not part of its name. */
export function panel(title: string, inner: string, cls = ''): string {
  const name = title.replace(/<(\w+)[^>]*>.*?<\/\1>/g, '').trim();
  return `<details class="panel${cls ? ` ${cls}` : ''}" data-panel="${name.replace(/"/g, '&quot;')}"${folded.has(name) ? '' : ' open'}><summary class="panel-h">${CHEVRON}${title}</summary>${inner}</details>`;
}
/** Remember which panels in here are folded. */
export function keepFolds(el: HTMLElement): void {
  el.addEventListener('toggle', e => {
    const d = e.target as HTMLDetailsElement, name = d.dataset?.panel;
    if (name !== undefined) folded[d.open ? 'delete' : 'add'](name);
  }, true);
}

/**
 * Make an element hold this HTML by changing only what is different. A panel that is drawn again after each edit keeps
 * its focus, its scroll place and the press that is under way on a button. Listeners are on the panel, not in it.
 */
export function morph(el: Element, html: string): void {
  const t = document.createElement('template');
  t.innerHTML = html;
  children(el, t.content);
}

function children(was: Node, now: Node) {
  const next = [...now.childNodes];
  next.forEach((n, i) => {
    const o = was.childNodes[i];
    if (!o) was.appendChild(n);
    else if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) was.replaceChild(n, o);
    else if (n instanceof Element) one(o as Element, n);
    else if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue;
  });
  while (was.childNodes.length > next.length) was.lastChild!.remove();
}

function one(o: Element, n: Element) {
  for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) o.removeAttribute(name);
  for (const { name, value } of [...n.attributes]) if (o.getAttribute(name) !== value) o.setAttribute(name, value);
  children(o, n);
  // What a field shows is not its attribute once someone used it.
  if (o instanceof HTMLInputElement) {
    const value = o.getAttribute('value') ?? '';
    if (o.type === 'checkbox') o.checked = o.hasAttribute('checked');
    else if (o.value !== value) o.value = value;
  } else if (o instanceof HTMLSelectElement) {
    const i = [...o.options].findIndex(x => x.hasAttribute('selected'));
    o.selectedIndex = i < 0 ? 0 : i;
  }
}
