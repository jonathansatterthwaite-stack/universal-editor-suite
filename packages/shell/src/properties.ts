/**
 * The one renderer for property Panels (GLOSSARY: Panel). The Properties editor calls `ctx.properties.mount`,
 * so a Field looks and behaves the same everywhere, and every edit is one Undo step. A Document kind describes
 * its Items as Panels of Fields; without a description, the host derives one.
 *
 * Editors have no Sidebar. What an Editor has to say about its own view (code, Step through, actions) it adds
 * as Editor panels (`ctx.properties.contribute`). A view that follows the Selection shows them below the Fields,
 * from the Editor focused last among those showing the same Document.
 *
 * The same renderer shows the app's Preferences (target `'preferences'`): one Panel per Plugin, a Field per setting.
 */
import type { DocumentKind, EditorPanels, Field, FieldType, Json, PropertyPanel, PropertyTarget, PropertiesService } from '@chimerikal/plugin-api';
import { type DataStore, type Settings, chordLabel, chordOf, getAt, isMacPlatform, joinPointer, parsePointer } from '@chimerikal/core';

/**
 * A Field plus, for the host's own Fields, a setter that isn't a JSON Pointer, a dim `note` after the control,
 * and buttons that run something (`actions`). A Field with `actionsOnly` has no value, only its buttons.
 */
export type HostField = Field & { set?: (v: Json) => void; hint?: string; note?: string; actions?: { label: string; run: () => void; title?: string }[]; actionsOnly?: boolean; keys?: boolean };
/** `closed`: shown folded until the user opens it (a long list, such as the Keymap). */
export type HostPanel = { title: string; fields: HostField[]; closed?: boolean };

const COLOR = /^#[0-9a-f]{6}$/i;
const humanize = (k: string) => (/^\d+$/.test(k) ? `Item ${k}` : k.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()));

function inferType(v: Json | undefined): FieldType | undefined {
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'string') return COLOR.test(v) ? 'color' : 'text';
  return undefined;
}

function summary(v: Json | undefined): string {
  if (v === undefined) return '—';
  if (v === null) return 'none';
  if (Array.isArray(v)) return `list of ${v.length}`;
  if (typeof v === 'object') return `record of ${Object.keys(v).length}`;
  return String(v);
}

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

export function createProperties(
  store: DataStore,
  kinds: () => Map<string, DocumentKind & { title?: string }>,
  settings: Settings,
  onError: (msg: string) => void,
  /** Edits run as Commands, so each Undo step says which call made it. */
  run: (command: string, args: unknown) => unknown,
  titleOf: (owner: string) => string = () => 'Editor',
  /** The host's own Panels in Preferences, after the app's settings (the Plugins list). */
  hostPreferences: () => HostPanel[] = () => [],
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
    const item = store.selection(doc).active;
    return item === undefined ? undefined : { doc, item };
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
    if (item !== undefined) return panels;
    const host: HostPanel = {
      title: 'Document',
      fields: [
        { label: 'Name', type: 'text', value: info.name, set: v => typeof v === 'string' && run('data.rename', { doc, name: v.trim() }) },
        { label: 'Kind', type: 'text', readonly: true, value: kind?.title ?? info.kind },
      ],
    };
    return [host, ...panels];
  }

  /** Preferences: a Panel for each Plugin that declares settings, the app's own first. */
  function preferencePanels(): HostPanel[] {
    const by = new Map<string, HostField[]>();
    for (const { key, owner, spec } of settings.list()) {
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
    let controls: { field: HostField; doc: string; el: HTMLElement; update(v: Json | undefined): void }[] = [];

    const valueOf = (f: HostField, doc: string) => (f.path === undefined || 'value' in f ? f.value : getAt(store.get(doc), f.path));

    function commit(f: HostField, doc: string, v: Json) {
      try {
        if (f.set) f.set(v);
        else if (f.path !== undefined) run('data.set', { doc, path: f.path, value: v, label: `Change ${f.label}` });
      } catch (e) {
        onError(e instanceof Error ? e.message : String(e));
      }
      render();
    }

    function control(f: HostField, doc: string): { el: HTMLElement; update(v: Json | undefined): void } {
      if (!f.actions?.length && f.note === undefined) return valueControl(f, doc);
      const box = document.createElement('span');
      box.className = 'ck-fwith';
      const c = f.actionsOnly ? undefined : valueControl(f, doc);
      if (c) box.append(c.el);
      const note = document.createElement('span');
      note.className = 'ck-fnote';
      if (f.note !== undefined) box.append(note);
      for (const a of f.actions ?? []) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ck-fbtn';
        b.textContent = a.label;
        if (a.title) b.title = a.title;
        b.addEventListener('click', e => {
          e.preventDefault();
          (controls.find(x => x.el === box)?.field.actions?.find(x => x.label === a.label) ?? a).run();
        });
        box.append(b);
      }
      return {
        el: box,
        update: v => {
          c?.update(v);
          note.textContent = (controls.find(x => x.el === box)?.field ?? f).note ?? '';
        },
      };
    }

    function valueControl(f: HostField, doc: string): { el: HTMLElement; update(v: Json | undefined): void } {
      if (f.keys && f.set) return keyControl(f, doc);
      const v0 = valueOf(f, doc);
      const type = f.type ?? inferType(v0);
      if (f.readonly || !type || (f.path === undefined && !f.set)) {
        const s = document.createElement('span');
        s.className = 'ck-fval';
        return { el: s, update: v => (s.textContent = summary(v) + (f.unit && typeof v === 'number' ? ` ${f.unit}` : '')) };
      }
      if (type === 'boolean') {
        const c = document.createElement('input');
        c.type = 'checkbox';
        c.addEventListener('change', () => commit(f, doc, c.checked));
        return { el: c, update: v => (c.checked = v === true) };
      }
      if (type === 'choice') {
        const s = document.createElement('select');
        for (const o of f.options ?? []) s.append(new Option(o.label ?? humanize(o.value), o.value));
        s.addEventListener('change', () => commit(f, doc, s.value));
        return { el: s, update: v => (s.value = String(v ?? '')) };
      }
      if (type === 'color') {
        const wrap = document.createElement('span');
        wrap.className = 'ck-fcolor';
        const c = document.createElement('input');
        c.type = 'color';
        const hex = document.createElement('span');
        wrap.append(c, hex);
        c.addEventListener('change', () => commit(f, doc, c.value));
        return { el: wrap, update: v => ((c.value = typeof v === 'string' && COLOR.test(v) ? v : '#000000'), (hex.textContent = String(v ?? '').toUpperCase())) };
      }
      const i = document.createElement('input');
      i.type = type === 'number' ? 'number' : 'text';
      i.spellcheck = false;
      if (type === 'number') {
        if (f.min !== undefined) i.min = String(f.min);
        if (f.max !== undefined) i.max = String(f.max);
        i.step = String(f.step ?? 'any');
      }
      let shown = '';
      i.addEventListener('change', () => {
        if (type !== 'number') return commit(f, doc, i.value);
        const n = f.whole ? Math.round(Number(i.value)) : Number(i.value);
        if (i.value.trim() === '' || !Number.isFinite(n)) return void (i.value = shown);
        commit(f, doc, Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, n)));
      });
      i.addEventListener('keydown', e => {
        if (e.key === 'Enter') i.blur();
        if (e.key === 'Escape') {
          i.value = shown;
          i.blur();
          e.stopPropagation();
        }
      });
      const box = document.createElement('span');
      box.className = 'ck-finput';
      box.append(i);
      if (f.unit) {
        const u = document.createElement('span');
        u.className = 'ck-funit';
        u.textContent = f.unit;
        box.append(u);
      }
      return { el: box, update: v => (shown = i.value = v === undefined || v === null ? '' : String(v)) };
    }

    /**
     * A key: a button that shows its chord. Click it and press keys to change it; Backspace or Delete takes it off,
     * Esc or a click elsewhere keeps it.
     */
    function keyControl(f: HostField, doc: string): { el: HTMLElement; update(v: Json | undefined): void } {
      const b = root.ownerDocument.createElement('button');
      b.type = 'button';
      b.className = 'ck-fkeys';
      let shown = '';
      let stop: (() => void) | undefined;
      const view = () => root.ownerDocument.defaultView ?? window;
      const done = () => {
        stop?.();
        stop = undefined;
        b.classList.remove('rec');
        b.textContent = chordLabel(shown, isMacPlatform()) || 'None';
      };
      b.addEventListener('click', e => {
        e.preventDefault();
        if (stop) return done();
        b.classList.add('rec');
        b.textContent = 'Press a key…';
        const onKey = (ev: KeyboardEvent) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (['Control', 'Shift', 'Alt', 'Meta'].includes(ev.key)) return;
          done();
          const plain = !ev.ctrlKey && !ev.altKey && !ev.metaKey && !ev.shiftKey;
          if (ev.key === 'Escape' && plain) return;
          commit(f, doc, (ev.key === 'Backspace' || ev.key === 'Delete') && plain ? '' : chordOf(ev));
        };
        const away = (ev: PointerEvent) => ev.target !== b && done();
        view().addEventListener('keydown', onKey, true);
        view().addEventListener('pointerdown', away, true);
        stop = () => {
          view().removeEventListener('keydown', onKey, true);
          view().removeEventListener('pointerdown', away, true);
        };
      });
      return {
        el: b,
        update: v => {
          shown = typeof v === 'string' ? v : '';
          if (!stop) b.textContent = chordLabel(shown, isMacPlatform()) || 'None';
          b.classList.toggle('none', !shown);
        },
      };
    }

    function message(text: string) {
      shape = 'msg:' + text;
      controls = [];
      const m = document.createElement('div');
      m.className = 'ck-props-empty';
      m.textContent = text;
      root.replaceChildren(m);
    }

    function render() {
      if (target === 'preferences') return draw('Preferences', 'The same in every Workspace and window', '', preferencePanels());
      const at = resolve(target);
      showExtra();
      if (!at) {
        const doc = store.active();
        if (typeof target === 'object') return message('The pinned Document is gone.');
        if (!doc) return message('No Document is active. Click in an editor that shows one.');
        return message(`Nothing is selected in “${store.info(doc)?.name}”.`);
      }
      const { doc, item } = at;
      const sel = store.selection(doc);
      const head = item !== undefined ? itemName(doc, item) : store.info(doc)!.name;
      const sub = item !== undefined ? store.info(doc)!.name + (sel.items.length > 1 && sel.items.includes(item) ? ` · ${sel.items.length} selected, showing the active one` : '') : `${kinds().get(store.info(doc)!.kind)?.title ?? store.info(doc)!.kind} Document`;
      draw(head, sub, doc, describe(doc, item), item);
    }

    /** Draw these Panels, rebuilding only when their shape changed. `doc` is '' for Preferences. */
    function draw(head: string, sub: string, doc: string, panels: HostPanel[], item?: string) {
      const sig = JSON.stringify([doc, item, head, sub, panels.map(p => [p.title, p.fields.map(f => [f.path, f.label, f.type ?? inferType(valueOf(f, doc)) ?? '-', f.readonly, f.options, f.unit, f.note !== undefined, f.actions?.map(a => a.label), f.actionsOnly, f.keys])])]);
      if (sig !== shape) {
        shape = sig;
        controls = [];
        const h = document.createElement('div');
        h.className = 'ck-props-head';
        const b = document.createElement('b');
        b.textContent = head;
        const s = document.createElement('span');
        s.textContent = sub;
        h.append(b, s);
        const out: HTMLElement[] = [h];
        if (!panels.length) {
          const m = document.createElement('div');
          m.className = 'ck-props-empty';
          m.textContent = 'Nothing to show for this Item.';
          out.push(m);
        }
        for (const p of panels) {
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
          const grid = document.createElement('div');
          grid.className = 'ck-fields';
          for (const f of p.fields) {
            const lab = document.createElement('label');
            lab.className = 'ck-field';
            const l = document.createElement('span');
            l.className = 'ck-flabel';
            l.textContent = f.label;
            l.title = (f as HostField).hint ?? (f.path || f.label);
            const c = control(f, doc);
            lab.append(l, c.el);
            grid.append(lab);
            controls.push({ field: f, doc, el: c.el, update: c.update });
          }
          d.append(sm, grid);
          out.push(d);
        }
        root.replaceChildren(...out);
      }
      // Refresh values in place, from the Fields just described (a computed value changes without changing the
      // shape), but never under the user's cursor.
      const fresh = panels.flatMap(p => p.fields);
      controls.forEach((c, i) => (c.field = fresh[i] ?? c.field));
      // The Properties editor may be in another window: ask its own document what has focus.
      const focused = root.ownerDocument.activeElement as HTMLInputElement | null;
      const typing = focused?.tagName === 'INPUT' && (focused.type === 'text' || focused.type === 'number') ? focused : null;
      for (const c of controls) if (!typing || !c.el.contains(typing)) c.update(valueOf(c.field, c.doc));
    }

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
