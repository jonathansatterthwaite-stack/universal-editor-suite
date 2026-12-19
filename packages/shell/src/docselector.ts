/**
 * The Document selector (`ctx.data.selector`), like Blender's data-block selector: in an editor's header, it
 * shows the Document the editor shows, with a menu of the other Documents of its kind, its name to rename it, and
 * buttons for New and Delete, and the formats it is imported from and exported to. Every change is a Command (`data.new`, `data.duplicate`, `data.delete`,
 * `data.rename`), so it is an Undo step that says how it was made.
 */
import type { DataStore } from '@chimerikal/core';
import type { MenuItem } from './menu';

export interface SelectorDeps {
  store: DataStore;
  /** The kind's title, such as "Scene". */
  title(kind: string): string;
  /** The templates a new one can start from. */
  templates(kind: string): { id: string; title: string }[];
  /** The formats files of other apps are read from and written in. */
  formats(kind: string): { id: string; title: string; import?: boolean; export?: boolean }[];
  /** The Document the editor shows now. */
  current(): string | undefined;
  /** Hear when the editor shows another Document. */
  onShown(f: () => void): () => void;
  run(command: string, args: unknown): unknown;
  popup(anchor: HTMLElement, items: MenuItem[]): void;
}

const ICON =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 1.8V5.2h3.4"/></svg>';

export function mountSelector(el: HTMLElement, o: { kind: string; pick(doc: string | undefined): void; empty?: HTMLElement }, d: SelectorDeps): () => void {
  const doc = el.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, title = '') => {
    const e = doc.createElement(tag);
    e.className = cls;
    if (title) e.title = title;
    return e;
  };
  const root = make('span', 'ck-docsel');
  const title = d.title(o.kind);
  const browse = make('button', 'ck-docsel-browse', `Browse ${title} Documents`);
  browse.type = 'button';
  browse.innerHTML = `${ICON}<span class="chev">▾</span>`;
  const name = make('input', 'ck-docsel-name', `The ${title}'s name: type to rename it`);
  name.spellcheck = false;
  const add = make('button', 'ck-docsel-btn', `New ${title}`);
  add.type = 'button';
  add.textContent = '+';
  const del = make('button', 'ck-docsel-btn end', `Delete this ${title} (Undo brings it back)`);
  del.type = 'button';
  del.textContent = '×';
  const newBtn = make('button', 'ck-docsel-new', `New ${title}`);
  newBtn.type = 'button';
  newBtn.textContent = `+ New ${title}`;
  root.append(browse, name, add, del, newBtn);
  el.append(root);

  const ofKind = () => d.store.documents().filter(x => x.kind === o.kind);
  // `data.new` answers later when the kind's code has to load first.
  const picked = (id: unknown) => void Promise.resolve(id).then(x => typeof x === 'string' && o.pick(x));
  const create = () => picked(d.run('data.new', { kind: o.kind }));
  const duplicate = (from: string) => picked(d.run('data.duplicate', { doc: from }));
  const canImport = () => d.formats(o.kind).some(f => f.import);
  const importFile = () => picked(d.run('data.import', { kind: o.kind }));
  const fromTemplate = (id: string) => picked(d.run('data.new', { template: id }));
  // While the editor shows none: say so where its content goes, and offer a new one, empty or from a template.
  // Drawn each time, since the templates come and go with their Plugins.
  const blank = make('div', 'ck-docempty');
  const button = (label: string, tip: string, run: () => void, cls = '') => {
    const b = make('button', cls, tip);
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', run);
    return b;
  };
  function fillBlank() {
    const templates = d.templates(o.kind);
    blank.replaceChildren(Object.assign(doc.createElement('p'), { textContent: `No ${title} Document is open.` }), button(`New ${title}`, `A new, empty ${title}`, create));
    if (canImport()) blank.append(button('Import…', `A ${title} from a file of another app`, importFile));
    if (!templates.length) return;
    const row = make('div', 'ck-docempty-templates');
    row.append(Object.assign(doc.createElement('span'), { textContent: 'Or start from' }), ...templates.map(t => button(t.title, `A new ${title} from the template “${t.title}”`, () => fromTemplate(t.id))));
    blank.append(row);
  }

  let shown: string | undefined;
  function draw() {
    const cur = d.current();
    const info = cur ? d.store.info(cur) : undefined;
    // The Document it showed is gone (deleted here or elsewhere): show the next one of its kind.
    if (shown && cur === shown && !info) {
      shown = undefined;
      return o.pick(ofKind()[0]?.id);
    }
    // It shows none, and one of its kind is there now (made elsewhere, or brought back by Undo): show that.
    if (!cur && ofKind()[0]) return o.pick(ofKind()[0]!.id);
    shown = cur;
    if (o.empty && !info) {
      fillBlank();
      o.empty.append(blank);
    } else blank.remove();
    for (const e of [name, add, del]) e.hidden = !info;
    newBtn.hidden = !!info;
    browse.disabled = !ofKind().length;
    if (info && doc.activeElement !== name) name.value = info.name;
  }

  browse.addEventListener('click', () => {
    const cur = d.current();
    const templates = d.templates(o.kind);
    d.popup(browse, [
      { header: `${title} Documents` },
      ...ofKind().map((x): MenuItem => ({ label: x.name, checked: x.id === cur, run: () => o.pick(x.id) })),
      'sep',
      { label: `New ${title}`, run: create },
      { label: 'Duplicate', disabled: !cur, run: () => cur && duplicate(cur) },
      { label: 'Delete', disabled: !cur, run: () => cur && d.run('data.delete', { doc: cur }) },
      ...(d.formats(o.kind).length ? ['sep' as const] : []),
      ...(canImport() ? [{ label: 'Import…', run: importFile }] : []),
      ...d.formats(o.kind).filter(f => f.export).map((f): MenuItem => ({ label: `Export as ${f.title}…`, disabled: !cur, run: () => cur && d.run('data.export', { doc: cur, format: f.id }) })),
      ...(templates.length ? ['sep' as const, { header: 'New from template' }, ...templates.map((t): MenuItem => ({ label: t.title, run: () => fromTemplate(t.id) }))] : []),
    ]);
  });
  add.addEventListener('click', create);
  newBtn.addEventListener('click', create);
  del.addEventListener('click', () => {
    const cur = d.current();
    if (cur) d.run('data.delete', { doc: cur });
  });
  const rename = () => {
    const cur = d.current();
    const v = name.value.trim();
    if (cur && v && v !== d.store.info(cur)?.name) d.run('data.rename', { doc: cur, name: v });
    draw();
  };
  name.addEventListener('change', rename);
  name.addEventListener('keydown', e => {
    if (e.key === 'Enter') name.blur();
    if (e.key === 'Escape') {
      name.value = (d.current() && d.store.info(d.current()!)?.name) || '';
      name.blur();
    }
    e.stopPropagation();
  });

  const offs = [d.store.onChange(e => (e.type === 'documents' || e.type === 'active') && draw()), d.onShown(draw)];
  draw();
  return () => {
    offs.forEach(f => f());
    root.remove();
    blank.remove();
  };
}
