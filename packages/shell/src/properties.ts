/**
 * The one renderer for property Panels (GLOSSARY: Panel). The Properties editor calls `ctx.properties.mount`,
 * so a Field looks and behaves the same everywhere, and every edit is one Undo step. A Document kind describes
 * its Items as Panels of Fields and lists (fields.ts); without a description, the host derives one. The user's own
 * properties (customprops.ts) come last.
 *
 * Editors have no Sidebar. What an Editor has to say about its own view (code, Step through, actions) it adds
 * as Editor panels (`ctx.properties.contribute`). A view that follows the Selection shows them below the Fields,
 * from the Editor focused last among those showing the same Document.
 *
 * The same renderer shows the app's Preferences (target `'preferences'`): one Panel per Plugin, a Field per setting.
 */
import type { DocumentKind, EditorPanels, Json, MenuItemSpec, PropertyPanel, PropertyTarget, PropertiesService } from '@chimerikal/plugin-api';
import { type DataStore, type Settings, getAt, joinPointer, parsePointer } from '@chimerikal/core';
import { customList } from './customprops';
import { type HostField, type HostList, accepts, createFields, humanize } from './fields';

export type { HostField } from './fields';
/** `closed`: shown folded until the user opens it (a long list, such as the Keymap). */
export type HostPanel = { title: string; fields: HostField[]; list?: HostList; closed?: boolean };

/** The host's own description: every field of the value at the Item's JSON Pointer. */
export function derivePanels(data: Json | undefined, item?: string): PropertyPanel[] {
  let base = '';
  let value: Json | undefined = data;
  if (item !== undefined) {
    try {
      parsePointer(item);
    } catch {
      return [];
    }
    base = item;
    value = getAt(data, item);
  }
  if (value === undefined) return [];
  if (value === null || typeof value !== 'object') {
    return [{ title: item === undefined ? 'Data' : 'Value', fields: [{ path: base, label: 'Value', readonly: base === '' }] }];
  }
  const keys = Array.isArray(value) ? value.map((_, i) => String(i)) : Object.keys(value);
  return [{ title: item === undefined ? 'Data' : 'Item', fields: keys.map(k => ({ path: base + joinPointer([k]), label: humanize(k) })) }];
}

/** The host's side of Properties: the editor-facing service, plus who contributed what and who was focused last. */
export interface HostProperties {
  mount: PropertiesService['mount'];
  resolve: PropertiesService['resolve'];
  /** `owner` is the contributing Editor's key. */
  contribute(owner: string, panels: EditorPanels): () => void;
  /** An Editor's Area was focused: its Editor panels win over others for the same Document. */
  focus(owner: string): void;
  /** Draw every view again (a Document kind's code has just loaded). */
  refresh(): void;
}

type Contribution = { owner: string; panels: EditorPanels; seq: number };

/** Whether the browser can draw a picture: not if it is broken. */
async function canShow(file: Blob): Promise<boolean> {
  const url = URL.createObjectURL(file), img = new Image();
  img.src = url;
  return img.decode().then(() => true, () => false).finally(() => URL.revokeObjectURL(url));
}

export function createProperties(
  store: DataStore,
  kinds: () => Map<string, DocumentKind & { title?: string; transient?: boolean }>,
  settings: Settings,
  onError: (msg: string) => void,
  /** Edits run as Commands, so each Undo step says which call made it. */
  run: (command: string, args: unknown) => unknown,
  titleOf: (owner: string) => string = () => 'Editor',
  /** The host's own Panels in Preferences, after the app's settings (the Plugins list). */
  hostPreferences: () => HostPanel[] = () => [],
  openMenu: (anchor: HTMLElement, items: MenuItemSpec[]) => void = () => {},
  attach: (file: File) => Promise<string> = () => Promise.reject(new Error('Files cannot be kept here.')),
): HostProperties {
  const resolve = (t: PropertyTarget) => {
    if (t === 'preferences') return undefined;
    if (typeof t === 'object') {
      if (!store.info(t.doc)) return undefined;
      return { doc: t.doc, item: t.item };
    }
    const doc = store.active();
    if (!doc) return undefined;
    if (t === 'document') return { doc };
    // With nothing selected, what everything else is in.
    const item = store.selection(doc).active;
    return item === undefined ? { doc } : { doc, item };
  };

  const itemName = (doc: string, item: string) => {
    const info = store.info(doc)!;
    try {
      const n = kinds().get(info.kind)?.itemName?.(store.get(doc)!, item);
      if (n) return n;
    } catch {}
    return humanize(item.split('/').at(-1) || item);
  };

  function describe(doc: string, item?: string): HostPanel[] {
    const info = store.info(doc)!;
    const kind = kinds().get(info.kind);
    const data = store.get(doc);
    let panels: PropertyPanel[];
    try {
      panels = kind?.describe ? kind.describe(data!, item) : derivePanels(data, item);
    } catch (e) {
      onError(`The “${kind?.title ?? info.kind}” Document kind could not describe this: ${e instanceof Error ? e.message : String(e)}`);
      panels = derivePanels(data, item);
    }
    let at: string | undefined;
    try {
      at = kind?.custom?.(data!, item);
    } catch {
      // It has no place for them after all.
    }
    const own: HostPanel[] = at === undefined ? [] : [{
      title: 'Custom Properties',
      fields: [],
      list: customList(getAt(data, at), at, (path, value, label) => void run('data.set', { doc, path, value, label })),
    }];
    if (item !== undefined) return [...panels, ...own];
    const host: HostPanel = {
      title: 'Document',
      fields: [
        { label: 'Name', type: 'text', value: info.name, set: v => typeof v === 'string' && run('data.rename', { doc, name: v.trim() }) },
        { label: 'Kind', type: 'text', readonly: true, value: kind?.title ?? info.kind },
      ],
    };
    // An open folder is no Document to the user: it has its own name, and is of no kind.
    return [...(kind?.transient ? [] : [host]), ...panels, ...own];
  }

  /** Preferences: a Panel for each Plugin that declares settings, the app's own first. */
  function preferencePanels(): HostPanel[] {
    const by = new Map<string, HostField[]>();
    for (const { key, owner, spec } of settings.list()) {
      if (spec.hidden) continue;
      const fields = by.get(owner) ?? by.set(owner, []).get(owner)!;
      fields.push({
        label: spec.title,
        path: undefined,
        value: settings.get(key),
        type: spec.type === 'choice' ? 'choice' : spec.type,
        ...(spec.options ? { options: spec.options } : {}),
        ...(spec.min !== undefined ? { min: spec.min } : {}),
        ...(spec.max !== undefined ? { max: spec.max } : {}),
        ...(spec.step !== undefined ? { step: spec.step } : {}),
        ...(spec.unit ? { unit: spec.unit } : {}),
        hint: `${spec.description ? spec.description + '\n' : ''}${key}`,
        set: v => settings.set(key, v),
      });
    }
    const panels = [...by].map(([title, fields]) => ({ title, fields }));
    const app = panels.findIndex(p => p.title === 'App');
    panels.splice(app + 1, 0, ...hostPreferences());
    return panels;
  }

  const renders = new Set<() => void>();

  // ---- Editor panels ----
  let seq = 0;
  const contributions = new Set<Contribution>();
  const focusedAt = new Map<string, number>();
  const watchers = new Set<() => void>();
  const changed = () => watchers.forEach(f => f());
  /** The Editor panels for a Document: from the Editor focused last, else the one that contributed last. */
  const panelsFor = (doc: string) => {
    let best: Contribution | undefined;
    const rank = (c: Contribution) => [focusedAt.get(c.owner) ?? 0, c.seq] as const;
    for (const c of contributions) {
      if (c.panels.doc !== doc) continue;
      const [a, b] = rank(c);
      if (!best || a > rank(best)[0] || (a === rank(best)[0] && b > rank(best)[1])) best = c;
    }
    return best;
  };
  function contribute(owner: string, panels: EditorPanels) {
    const c = { owner, panels, seq: ++seq };
    contributions.add(c);
    changed();
    return () => {
      if (contributions.delete(c)) changed();
    };
  }
  function focus(owner: string) {
    focusedAt.set(owner, ++seq);
    changed();
  }

  function mount(el: HTMLElement, target: PropertyTarget): () => void {
    const root = document.createElement('div');
    root.className = 'ck-props';
    // Editor panels, below the Fields: only while following the Selection, since they are about the view's own.
    const extra = document.createElement('section');
    extra.className = 'ck-editor-panels';
    const extraHead = document.createElement('div');
    extraHead.className = 'ck-editor-panels-head';
    const extraBody = document.createElement('div');
    extra.append(extraHead, extraBody);
    el.append(root);
    let shown: { c: Contribution; stop: () => void } | undefined;
    function showExtra() {
      const doc = target === 'selection' ? store.active() : undefined;
      const c = doc ? panelsFor(doc) : undefined;
      if (c === shown?.c) return;
      shown?.stop();
      shown = undefined;
      extraBody.replaceChildren();
      if (!c) return extra.remove();
      extraHead.textContent = titleOf(c.owner);
      el.append(extra);
      try {
        shown = { c, stop: c.panels.mount(extraBody) };
      } catch (e) {
        onError(`${titleOf(c.owner)} could not draw its panels: ${e instanceof Error ? e.message : String(e)}`);
        shown = { c, stop: () => {} };
      }
    }
    watchers.add(showExtra);
    const closed = new Set<string>();
    /** Panels seen already: one that starts folded is folded only the first time. */
    const seen = new Set<string>();
    let shape = '';
    let drawn: { title: string; update(p: HostPanel): void }[] = [];
    /** The row picked in each list, for as long as this view is there. */
    const picks = new Map<string, { at?: number }>();
    let at: { doc: string; item?: string } = { doc: '' };
    let head: HTMLElement[] = [];

    const valueOf = (f: HostField) => (f.path === undefined || 'value' in f ? f.value : getAt(store.get(at.doc), f.path));
    /** Do what the user asked for, and draw what came of it. */
    function act(f: () => void): boolean {
      try {
        f();
        return true;
      } catch (e) {
        onError(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        render();
      }
    }
    const commit = ({ doc, item }: typeof at, f: HostField, v: Json) => void act(() => {
      if (f.set) f.set(v);
      else if (f.command) run(f.command.id, { doc, ...(item === undefined ? {} : { item }), ...f.command.args, [f.command.arg]: v });
      else if (f.path !== undefined) run('data.set', { doc, path: f.path, value: v, label: `Change ${f.label}` });
    });
    const fields = createFields({
      // An Area can go to another window.
      get doc() {
        return root.ownerDocument;
      },
      valueOf,
      commit: (f, v) => commit(at, f, v),
      attach: (f, file) => void (async () => {
        // By the time it is read, something else may be shown, or changed.
        const where = at, was = valueOf(f), now = () => (f.path === undefined ? was : getAt(store.get(where.doc), f.path));
        if (!accepts(f.accept, file.type) || (file.type.startsWith('image/') && !(await canShow(file)))) return onError(`“${file.name}” cannot be used here.`);
        const ref = await attach(file);
        if (now() === was && ref !== was) commit(where, f, ref);
      })().catch(e => onError(e instanceof Error ? e.message : String(e))),
      preview(f, v) {
        if (f.set || f.command || f.path === undefined) return;
        try {
          store.preview(at.doc, f.path, v);
        } catch {
          // Letting go says why it cannot be so.
        }
      },
      cancel: () => at.doc && store.endPreview(at.doc),
      menu: openMenu,
      length: l => (v => (Array.isArray(v) ? v.length : 0))(getAt(store.get(at.doc), l.path)),
      add: (l, value, label) => act(() => run('data.insert', { doc: at.doc, path: `${l.path}/-`, value, label })),
      remove: (l, i) => act(() => {
        const { doc } = at, row = l.rows[i];
        run('data.remove', { doc, path: `${l.path}/${i}`, label: `Remove ${row?.name ?? l.noun}`, ...(l.tidy ? { tidy: true } : {}) });
        const sel = store.selection(doc);
        if (row?.item !== undefined && sel.items.includes(row.item)) store.select(doc, sel.items.filter(x => x !== row.item));
      }),
      move: (l, i, to) => act(() => run('data.move', { doc: at.doc, path: `${l.path}/${i}`, to, label: `Move ${l.rows[i]?.name ?? l.noun}` })),
      // Where the view follows the Selection, it would leave the list for the Item.
      picked: row => void (row.item !== undefined && target !== 'selection' && store.select(at.doc, [row.item])),
      active: () => (at.doc && target !== 'selection' ? store.selection(at.doc).active : undefined),
    });

    function message(text: string) {
      shape = 'msg:' + text;
      drawn = [];
      const m = document.createElement('div');
      m.className = 'ck-props-empty';
      m.textContent = text;
      root.replaceChildren(m);
    }

    function render() {
      if (target === 'preferences') return draw('Preferences', 'The same in every Workspace and window', '', preferencePanels());
      const now = resolve(target);
      showExtra();
      if (!now) return message(typeof target === 'object' ? 'The pinned Document is gone.' : 'No Document is active. Click in an editor that shows one.');
      const { doc, item } = now;
      const sel = store.selection(doc);
      const name = item !== undefined ? itemName(doc, item) : store.info(doc)!.name;
      const sub = item !== undefined ? store.info(doc)!.name + (sel.items.length > 1 && sel.items.includes(item) ? ` · ${sel.items.length} selected, showing the active one` : '') : `${kinds().get(store.info(doc)!.kind)?.title ?? store.info(doc)!.kind} ${kinds().get(store.info(doc)!.kind)?.transient ? '' : 'Document'}`.trim();
      draw(name, sub, doc, describe(doc, item), item);
    }

    /** Draw these Panels, making them again only when they are other ones. `doc` is '' for Preferences. */
    function draw(name: string, sub: string, doc: string, panels: HostPanel[], item?: string) {
      at = { doc, ...(item === undefined ? {} : { item }) };
      const sig = JSON.stringify([doc, item, panels.map(p => [p.title, !!p.list])]);
      if (sig !== shape) {
        shape = sig;
        const h = document.createElement('div');
        h.className = 'ck-props-head';
        head = [document.createElement('b'), document.createElement('span')];
        h.append(...head);
        const out: HTMLElement[] = [h];
        if (!panels.length) {
          const m = document.createElement('div');
          m.className = 'ck-props-empty';
          m.textContent = 'Nothing to show for this Item.';
          out.push(m);
        }
        drawn = panels.map(p => {
          const d = document.createElement('details');
          d.className = 'ck-panel';
          if (!seen.has(p.title)) {
            seen.add(p.title);
            if (p.closed) closed.add(p.title);
          }
          d.open = !closed.has(p.title);
          d.addEventListener('toggle', () => (d.open ? closed.delete(p.title) : closed.add(p.title)));
          const sm = document.createElement('summary');
          sm.textContent = p.title;
          const grid = fields.grid();
          const key = `${doc}\n${item ?? ''}\n${p.list?.path}`;
          const list = p.list && fields.list(p.title, picks.get(key) ?? picks.set(key, {}).get(key)!);
          d.append(sm, grid.el, ...(list ? [list.el] : []));
          out.push(d);
          return { title: p.title, update: now => (grid.update(now.fields), now.list && list?.update(now.list)) };
        });
        root.replaceChildren(...out);
      }
      head[0]!.textContent = name;
      head[1]!.textContent = sub;
      drawn.forEach((d, i) => d.update(panels[i]!));
    }

    // A change made with Tab may draw the next field again just as it gets the focus: go on to the new one.
    root.addEventListener('keydown', e => {
      if (e.key !== 'Tab' || e.ctrlKey || e.altKey) return;
      const all = () => [...root.querySelectorAll<HTMLElement>('input,select,textarea,button,summary')].filter(x => x.tabIndex >= 0 && !(x as HTMLInputElement).disabled && x.getClientRects().length);
      const next = all().indexOf(e.target as HTMLElement) + (e.shiftKey ? -1 : 1);
      setTimeout(() => {
        const now = root.ownerDocument.activeElement;
        if (next > 0 && (!now || now === root.ownerDocument.body)) all()[next]?.focus();
      });
    });

    let queued = false;
    const later = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (root.isConnected || el.isConnected) render();
      });
    };
    const off = store.onChange(later);
    const offSettings = target === 'preferences' ? settings.onChange(later) : () => {};
    renders.add(later);
    render();
    return () => {
      if (at.doc) store.endPreview(at.doc);
      off();
      offSettings();
      renders.delete(later);
      watchers.delete(showExtra);
      shown?.stop();
      root.remove();
      extra.remove();
    };
  }

  return { mount, resolve, contribute, focus, refresh: () => renders.forEach(f => f()) };
}
