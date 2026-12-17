/**
 * Command search (docs/PLAN.md §7.1), like Blender's F3 Menu Search: one box that finds anything the menus offer,
 * by its name or the menu it is in, and runs it. Its items are every menu's items (the top bar menus and the
 * `search` menu, which has no button), so it never offers a Command that needs arguments it cannot give.
 */

export interface SearchItem {
  /** The same Command and arguments give the same id, so a recent one is found again. */
  id: string;
  label: string;
  /** Where else it is: a menu's name, such as Edit, or the module that added it. */
  path?: string;
  /** The Command's id, which matches too, and the arguments the item runs it with. */
  command?: string;
  args?: unknown;
  keys?: string;
  /** It cannot run now: shown dim, after the rest, and not run. */
  disabled?: boolean;
  run(): void;
}

/** How an item reads in the list: `Edit › Undo`. */
const shown = (it: SearchItem) => (it.path ? `${it.path} › ${it.label}` : it.label);
const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * The items that match `query`, best first. Every word of the query must appear in the label, path or Command id.
 * A label that starts with the query comes first, then labels whose words start with the query's words; then the
 * ones run most recently. With no query: the recent ones, then the rest as they read. Disabled ones go last.
 */
export function rankSearch(items: SearchItem[], query: string, recent: string[] = []): SearchItem[] {
  const q = query.trim().toLowerCase();
  const qw = words(q);
  const rec = (it: SearchItem) => (i => (i < 0 ? Infinity : i))(recent.indexOf(it.id));
  const scored: { it: SearchItem; s: number }[] = [];
  for (const it of items) {
    const label = it.label.toLowerCase();
    if (qw.length) {
      const hay = `${it.path ?? ''} ${label} ${it.command ?? ''}`.toLowerCase();
      if (!qw.every(w => hay.includes(w))) continue;
    }
    const lw = words(label);
    const s = !q ? 0 : label.startsWith(q) ? 0 : qw.every(w => lw.some(x => x.startsWith(w))) ? 1 : 2;
    scored.push({ it, s });
  }
  return scored
    .sort(
      (a, b) =>
        Number(!!a.it.disabled) - Number(!!b.it.disabled) ||
        a.s - b.s ||
        rec(a.it) - rec(b.it) ||
        shown(a.it).localeCompare(shown(b.it)),
    )
    .map(x => x.it);
}

let seq = 0;

/**
 * Show the search box at the top of `parent`'s window. Typing filters, Up and Down move, Enter or a click runs,
 * Esc or a click elsewhere closes. `recent` is read when the box opens and the caller adds to it on `ran`.
 */
export function openSearch(o: {
  view: Window;
  parent: HTMLElement;
  items: () => SearchItem[];
  recent: () => string[];
  ran: (it: SearchItem) => void;
  onClose: () => void;
}): { close(): void; focus(): void } {
  const d = o.view.document;
  const id = `ck-search-${++seq}`;
  const box = d.createElement('div');
  box.className = 'ck-search';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Command search');
  const input = d.createElement('input');
  input.type = 'text';
  input.spellcheck = false;
  input.placeholder = 'Search for a command…';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-controls', `${id}-list`);
  input.setAttribute('aria-autocomplete', 'list');
  const list = d.createElement('ul');
  list.id = `${id}-list`;
  list.setAttribute('role', 'listbox');
  const empty = d.createElement('div');
  empty.className = 'ck-search-empty';
  box.append(input, list, empty);
  o.parent.append(box);

  const all = o.items();
  const recent = o.recent();
  let shown: SearchItem[] = [];
  let at = 0;

  function draw() {
    shown = rankSearch(all, input.value, recent).slice(0, 200);
    at = Math.max(0, shown.findIndex(x => !x.disabled));
    list.replaceChildren(
      ...shown.map((it, i) => {
        const li = d.createElement('li');
        li.id = `${id}-${i}`;
        li.setAttribute('role', 'option');
        if (it.disabled) li.setAttribute('aria-disabled', 'true');
        const name = d.createElement('span');
        name.className = 'ck-search-name';
        if (it.path) {
          const p = d.createElement('span');
          p.className = 'ck-search-path';
          p.textContent = `${it.path} › `;
          name.append(p);
        }
        name.append(it.label);
        li.append(name);
        if (!input.value.trim() && recent.includes(it.id)) {
          const r = d.createElement('span');
          r.className = 'ck-search-recent';
          r.textContent = 'recent';
          li.append(r);
        }
        if (it.keys) {
          const k = d.createElement('span');
          k.className = 'ck-keys';
          k.textContent = it.keys;
          li.append(k);
        }
        li.addEventListener('pointermove', () => i !== at && !it.disabled && mark(i));
        li.addEventListener('click', () => choose(i));
        return li;
      }),
    );
    empty.textContent = shown.length ? '' : 'Nothing matches.';
    mark(at);
  }

  function mark(i: number) {
    list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    at = i;
    const li = list.children[i] as HTMLElement | undefined;
    if (!li) return input.removeAttribute('aria-activedescendant');
    li.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', li.id);
    li.scrollIntoView({ block: 'nearest' });
  }

  function move(by: number) {
    if (!shown.length) return;
    let i = at;
    for (let n = 0; n < shown.length; n++) {
      i = Math.max(0, Math.min(shown.length - 1, i + by));
      if (!shown[i]!.disabled) return mark(i);
      if (i === 0 || i === shown.length - 1) return;
    }
  }

  function choose(i: number) {
    const it = shown[i];
    if (!it || it.disabled) return;
    close();
    o.ran(it);
    it.run();
  }

  input.addEventListener('input', draw);
  input.addEventListener('keydown', e => {
    // Keys typed here are the search's, not shortcuts.
    e.stopPropagation();
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') move(k === 'ArrowDown' ? 1 : -1);
    else if (k === 'PageDown' || k === 'PageUp') move(k === 'PageDown' ? 8 : -8);
    else if (k === 'Enter') choose(at);
    else if (k === 'Escape' || k === 'F3') close();
    else return;
    e.preventDefault();
  });
  const outside = (e: PointerEvent) => !box.contains(e.target as Node) && close();
  o.view.addEventListener('pointerdown', outside, true);

  let open = true;
  function close() {
    if (!open) return;
    open = false;
    o.view.removeEventListener('pointerdown', outside, true);
    box.remove();
    o.onClose();
  }

  draw();
  input.focus();
  return { close, focus: () => input.focus() };
}
