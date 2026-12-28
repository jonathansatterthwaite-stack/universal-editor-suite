/**
 * The Document selector (`ctx.data.selector`), like Blender's data-block selector: in an editor's header, it
 * shows the Document the editor shows, with a menu of the other Documents of its kind, its name to rename it, and
 * buttons for New and Delete, and the formats it is imported from and exported to. Every change is a Command (`data.new`, `data.duplicate`, `data.delete`,
 * `data.rename`), so it is an Undo step that says how it was made.
 */
import type { DataStore } from '@chimerikal/core';
import type { DataEvent } from '@chimerikal/plugin-api';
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
  /** The kinds whose file is its text; with `of`, those it names (`DataService.selector`). */
  plain(of: true | readonly string[]): string[];
  /** The kinds whose Documents have pictures to paint. */
  pictures(): string[];
  /** Whether there is a picture in it now. */
  painted(doc: string): boolean;
  /** Its files open, but a new Document is of another kind. */
  retired(kind: string): boolean;
  /** Whether it can be opened again from its file. */
  canClose(doc: string): boolean;
  run(command: string, args: unknown): unknown;
  popup(anchor: HTMLElement, items: MenuItem[]): void;
}

const ICON =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 1.8V5.2h3.4"/></svg>';

export function mountSelector(el: HTMLElement, o: { kind: string | readonly string[]; plain?: boolean | readonly string[]; pictures?: boolean; pick(doc: string | undefined): void; empty?: HTMLElement }, d: SelectorDeps): () => void {
  const doc = el.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, title = '') => {
    const e = doc.createElement(tag);
    e.className = cls;
    if (title) e.title = title;
    return e;
  };
  const root = make('span', 'ck-docsel');
  const kinds = typeof o.kind === 'string' ? [o.kind] : o.kind;
  /** Those a new one can be. */
  const offered = kinds.filter(k => !d.retired(k));
  /** One that is here only for the pictures in it: a new one of its kind would have none. */
  const lent = (k: string) => !!o.pictures && !kinds.includes(k) && !(o.plain && d.plain(o.plain).includes(k));
  /** The kind of the Document shown, else the one to offer first. */
  const kind = () => (cur => (k => (k && !d.retired(k) && !lent(k) ? k : offered[0] ?? kinds[0]!))(cur && d.store.info(cur)?.kind))(d.current());
  const all = (offered.length ? offered : kinds).map(d.title).join(' or ');
  const browse = make('button', 'ck-docsel-browse', `Browse ${all} Documents`);
  browse.type = 'button';
  browse.innerHTML = `${ICON}<span class="chev">▾</span>`;
  const name = make('input', 'ck-docsel-name', 'Its name: type to rename it');
  name.spellcheck = false;
  const add = make('button', 'ck-docsel-btn');
  add.type = 'button';
  add.textContent = '+';
  const del = make('button', 'ck-docsel-btn end');
  del.type = 'button';
  // A bin: a cross would say it only closes.
  del.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 9h5.6l.7-9"/></svg>';
  const newBtn = make('button', 'ck-docsel-new', `New ${d.title(offered[0] ?? kinds[0]!)}`);
  newBtn.type = 'button';
  newBtn.textContent = `+ New ${d.title(offered[0] ?? kinds[0]!)}`;
  root.append(browse, name, add, del, newBtn);
  el.append(root);

  const of = (k: string) => d.store.documents().filter(x => x.kind === k);
  const ofKind = () => kinds.flatMap(of);
  /** Its own kinds, and the others it can show. */
  const shows = () => [...new Set([...kinds, ...(o.plain ? d.plain(o.plain) : []), ...(o.pictures ? d.pictures() : [])])];
  /** Those of a kind to go to: of a lent one, only what has a picture, and what is shown already. */
  const choices = (k: string) => (lent(k) ? of(k).filter(x => x.id === d.current() || d.painted(x.id)) : of(k));
  const every = () => shows().flatMap(choices);
  // `data.new` answers later when the kind's code has to load first.
  const picked = (id: unknown) => void Promise.resolve(id).then(x => typeof x === 'string' && o.pick(x));
  const create = (k = kind()) => picked(d.run('data.new', { kind: k }));
  const duplicate = (from: string) => picked(d.run('data.duplicate', { doc: from }));
  const canImport = () => kinds.some(k => d.formats(k).some(f => f.import));
  const importFile = () => picked(d.run('data.import', { kind: o.kind }));
  const templatesOf = () => kinds.flatMap(d.templates);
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
    const templates = templatesOf();
    blank.replaceChildren(Object.assign(doc.createElement('p'), { textContent: `No ${all} is open here.` }), ...offered.map(k => button(`New ${d.title(k)}`, `A new, empty ${d.title(k)}`, () => create(k))));
    if (canImport()) blank.append(button('Import…', `A ${all} from a file of another app`, importFile));
    const row = (says: string, buttons: HTMLElement[]) => {
      if (!buttons.length) return;
      const r = make('div', 'ck-docempty-templates');
      r.append(Object.assign(doc.createElement('span'), { textContent: says }), ...buttons);
      blank.append(r);
    };
    const there = every();
    // With many, the menu in the header is the place to look.
    row('Or go to', there.slice(0, 8).map(x => button(x.name, `Show “${x.name}” here`, () => o.pick(x.id))));
    if (there.length > 8) blank.lastElementChild!.append(button('More…', 'Every Document this editor can show', () => browse.click()));
    row('Or start from', templates.map(t => button(t.title, `A new Document from the template “${t.title}”`, () => fromTemplate(t.id))));
  }

  let shown: string | undefined;
  /** What it showed before that: where undoing New goes back to. */
  let before: string | undefined;
  /** Documents that were deleted while it showed them. */
  let lost: string[] = [];
  let none = !ofKind().length;
  const there = (id: string | undefined) => !!id && shows().includes(d.store.info(id)?.kind ?? '');
  /** Documents came, went or changed: whether what is shown still holds. */
  function changed(cause?: 'undo') {
    const had = !none;
    none = !ofKind().length;
    const back = lost.filter(there).pop();
    lost = lost.filter(x => !there(x));
    const cur = d.current();
    if (shown && !there(shown) && (!cur || cur === shown)) {
      // It is gone. Never show another one for it: the next press of a key or a button would be meant for this one.
      lost.push(shown);
      const to = cause === 'undo' && there(before) ? before : undefined;
      shown = before = undefined;
      o.pick(to);
    } else if (!cur && back) o.pick(back);
    // There was none to show, and now there is.
    else if (!cur && !had && !none) o.pick(ofKind()[0]!.id);
    draw();
  }
  function draw() {
    const cur = d.current();
    const info = cur ? d.store.info(cur) : undefined;
    // The editor noticed first that it was deleted.
    if (!cur && shown && !there(shown)) lost.push(shown);
    if (cur !== shown && (!cur || info)) {
      before = shown;
      shown = cur;
    }
    if (info) {
      add.title = `New ${d.title(kind())}`;
      del.title = `Delete this ${d.title(info.kind)} (Undo brings it back)`;
    }
    if (o.empty && !info) {
      fillBlank();
      o.empty.append(blank);
    } else blank.remove();
    for (const e of [name, add, del]) e.hidden = !info;
    newBtn.hidden = !!info;
    browse.disabled = !every().length;
    if (info && doc.activeElement !== name) name.value = info.name;
  }

  browse.addEventListener('click', () => {
    const cur = d.current();
    const templates = templatesOf();
    d.popup(browse, [
      ...shows().flatMap((k): MenuItem[] => (choices(k).length ? [{ header: `${d.title(k)} Documents` }, ...choices(k).map((x): MenuItem => ({ label: x.name, checked: x.id === cur, run: () => o.pick(x.id) }))] : [])),
      'sep',
      ...offered.map((k): MenuItem => ({ label: `New ${d.title(k)}`, run: () => create(k) })),
      { label: 'Duplicate', disabled: !cur, run: () => cur && duplicate(cur) },
      { label: 'Close', disabled: !cur || !d.canClose(cur), run: () => cur && d.run('project.close', { docs: [cur] }) },
      { label: 'Delete', disabled: !cur, run: () => cur && d.run('data.delete', { doc: cur }) },
      ...(d.formats(kind()).length || canImport() ? ['sep' as const] : []),
      ...(canImport() ? [{ label: 'Import…', run: importFile }] : []),
      ...d.formats(kind()).filter(f => f.export).map((f): MenuItem => ({ label: `Export as ${f.title}…`, disabled: !cur, run: () => cur && d.run('data.export', { doc: cur, format: f.id }) })),
      ...(templates.length ? ['sep' as const, { header: 'New from template' }, ...templates.map((t): MenuItem => ({ label: t.title, run: () => fromTemplate(t.id) }))] : []),
    ]);
  });
  add.addEventListener('click', () => create());
  newBtn.addEventListener('click', () => create());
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

  const offs = [d.store.onChange((e: DataEvent) => e.type === 'documents' && changed(e.cause)), d.onShown(draw)];
  draw();
  return () => {
    offs.forEach(f => f());
    root.remove();
    blank.remove();
  };
}
