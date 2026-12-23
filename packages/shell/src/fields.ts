/**
 * What Properties draws a Field and a list with (docs/PLAN.md §10.1). One control for each type, whoever describes the
 * Field: a Document kind, the user (custom properties) or a setting in Preferences.
 *
 * A number is typed or dragged. While it is dragged the Document shows what it would be (`preview`); letting go is the
 * one Undo step (`commit`).
 */
import type { Field, FieldType, Json, MenuItemSpec, PropertyList, PropertyRow } from '@chimerikal/plugin-api';
import { COLOR, DATE, chordLabel, chordOf, isMacPlatform, numberOf } from '@chimerikal/core';

/**
 * A Field plus, for the host's own Fields, a setter that isn't a JSON Pointer, a dim `note` after the control,
 * and buttons that run something (`actions`). A Field with `actionsOnly` has no value, only its buttons.
 */
export type HostField = Field & { set?: (v: Json) => void; hint?: string; note?: string; actions?: { label: string; run: () => void; title?: string }[]; actionsOnly?: boolean; keys?: boolean };
export type HostRow = Omit<PropertyRow, 'field' | 'fields'> & { field?: HostField; fields?: HostField[] };
/** `tidy`: the list itself goes with the last one in it. */
export type HostList = Omit<PropertyList, 'rows'> & { rows: HostRow[]; tidy?: boolean };

export interface FieldsEnv {
  /** The document it is drawn in, which may be another window's. */
  doc: Document;
  valueOf(f: HostField): Json | undefined;
  commit(f: HostField, v: Json): void;
  /** Show what a value would be; `cancel` goes back. */
  preview(f: HostField, v: Json): void;
  cancel(): void;
  /** Keep a file that was chosen, and make it the value. */
  attach(f: HostField, file: File): void;
  menu(anchor: HTMLElement, items: MenuItemSpec[]): void;
  /** How many values a list has, which can be more than its rows. */
  length(l: HostList): number;
  add(l: HostList, value: Json, label: string): boolean;
  remove(l: HostList, i: number): boolean;
  move(l: HostList, i: number, to: number): boolean;
  /** A row was picked. */
  picked(row: HostRow): void;
  /** The Item that is active in the Document. */
  active(): string | undefined;
}
interface Control {
  el: HTMLElement;
  update(v: Json | undefined, f: HostField): void;
}

export const humanize = (k: string) => (/^\d+$/.test(k) ? `Item ${k}` : k.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()));
const upper = (s: string) => s.replace(/^./, c => c.toUpperCase());

export function inferType(v: Json | undefined): FieldType | undefined {
  if (typeof v === 'number') return 'number';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'string') return COLOR.test(v) ? 'color' : 'text';
  return undefined;
}

export function summary(v: Json | undefined): string {
  if (v === undefined) return '—';
  if (v === null) return 'none';
  if (Array.isArray(v)) return `list of ${v.length}`;
  if (typeof v === 'object') return `record of ${Object.keys(v).length}`;
  return String(v);
}

// ---- dragging a number ----

const decimals = (n: number) => {
  const [m = '', e] = String(Math.abs(n)).split('e');
  return Math.min(12, Math.max(0, (m.split('.')[1]?.length ?? 0) - Number(e ?? 0)));
};
/** How much one step of a number without a step of its own is: the last of its decimals, but no smaller than a thousandth. */
const stepOf = (f: { step?: number; whole?: boolean }, start: number) => f.step ?? (f.whole ? 1 : 10 ** -Math.min(3, decimals(start)));
/** Pixels for one step, where no bar says how far it is from end to end. */
const PER_STEP = 3;

/**
 * The value while it is dragged. `raw` is where the pointer has taken it, kept between moves; `width` is that of the bar.
 * `fine` (Shift) goes ten times slower, in smaller steps.
 */
export function dragged(o: { raw: number; start: number; dx: number; width: number; fine: boolean }, f: { type?: string; min?: number; max?: number; step?: number; whole?: boolean }): { raw: number; value: number } {
  const n = numberOf(f), { min = -Infinity, max = Infinity } = n, step = stepOf(n, o.start);
  const whole = n.bar && Number.isFinite(max - min) && max > min;
  const raw = o.raw + o.dx * (o.fine ? 0.1 : 1) * (whole ? (max - min) / Math.max(1, o.width) : step / PER_STEP);
  const unit = n.whole ? Math.max(1, Math.round(step)) : o.fine ? step / 10 : step;
  // A bar stops at round numbers; any other number keeps what it has behind its steps.
  const from = whole ? 0 : o.start, v = from + Math.round((raw - from) / unit) * unit;
  return { raw, value: Math.min(max, Math.max(min, Number(v.toFixed(Math.max(decimals(unit), decimals(from)))))) };
}

/** Whether a file is one of these media types, written as for a file input: `image/*,application/pdf`. */
export const accepts = (accept: string | undefined, type: string) =>
  !accept || accept.split(',').some(a => ((t: string) => (t.endsWith('/*') ? type.startsWith(t.slice(0, -1)) : t === type))(a.trim()));

export function createFields(env: FieldsEnv) {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string) => {
    const e = env.doc.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const button = (cls: string, text: string, title: string, run: (e: MouseEvent) => void) => {
    const b = make('button', cls, text);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', e => (e.preventDefault(), run(e)));
    return b;
  };
  const focused = () => env.doc.activeElement;

  function control(f0: HostField): Control {
    if (!f0.actions?.length && f0.note === undefined) return valueControl(f0);
    let f = f0;
    const box = make('span', 'ck-fwith');
    const c = f.actionsOnly ? undefined : valueControl(f);
    if (c) box.append(c.el);
    const note = make('span', 'ck-fnote');
    if (f.note !== undefined) box.append(note);
    for (const a of f.actions ?? []) {
      const b = make('button', 'ck-fbtn', a.label);
      b.type = 'button';
      if (a.title) b.title = a.title;
      b.addEventListener('click', e => {
        e.preventDefault();
        (f.actions?.find(x => x.label === a.label) ?? a).run();
      });
      box.append(b);
    }
    return {
      el: box,
      update: (v, now) => {
        f = now;
        c?.update(v, now);
        note.textContent = now.note ?? '';
      },
    };
  }

  function valueControl(f0: HostField): Control {
    let f = f0;
    const type = f.type ?? inferType(env.valueOf(f));
    if (f.readonly || !type || (f.path === undefined && !f.set && !f.command)) {
      const s = make('span', 'ck-fval');
      return { el: s, update: (v, now) => ((s.textContent = summary(v) + (now.unit && typeof v === 'number' ? ` ${now.unit}` : '')), (s.title = s.textContent.length > 24 ? s.textContent : '')) };
    }
    if (f.keys && f.set) return keyControl(f);
    if (type === 'number' || type === 'factor' || type === 'percent') return numberControl(f, type);
    if (type === 'boolean') {
      const c = make('input');
      c.type = 'checkbox';
      c.addEventListener('change', () => env.commit(f, c.checked));
      return { el: c, update: (v, now) => ((f = now), (c.checked = v === true)) };
    }
    if (type === 'choice') {
      const s = make('select');
      for (const o of f.options ?? []) s.append(Object.assign(make('option', '', o.label ?? humanize(o.value)), { value: o.value }));
      s.addEventListener('change', () => env.commit(f, s.value));
      // A value that is not one of the choices is shown too, until another is chosen.
      const other = make('option');
      return {
        el: s,
        update(v, now) {
          f = now;
          other.remove();
          other.value = String(v ?? '');
          other.textContent = other.value || '—';
          if (![...s.options].some(o => o.value === other.value)) s.prepend(other);
          s.value = other.value;
        },
      };
    }
    if (type === 'color') {
      const wrap = make('span', 'ck-fcolor'), c = make('input'), hex = make('span');
      c.type = 'color';
      wrap.append(c, hex);
      c.addEventListener('input', () => env.preview(f, c.value));
      c.addEventListener('change', () => env.commit(f, c.value));
      c.addEventListener('blur', () => env.cancel());
      return { el: wrap, update: (v, now) => ((f = now), (c.value = typeof v === 'string' && COLOR.test(v) ? v : '#000000'), (hex.textContent = String(v ?? '').toUpperCase())) };
    }
    if (type === 'file') return fileControl(f);
    // Text in one form or another.
    const many = type === 'lines' || !!f.multiline;
    const i = many ? make('textarea') : make('input');
    if (i.tagName === 'INPUT') (i as HTMLInputElement).type = type === 'date' ? 'date' : 'text';
    i.spellcheck = false;
    const read = (): Json => (type === 'lines' ? i.value.split('\n').map(x => x.trim()).filter(Boolean) : type === 'date' && !i.value && f.optional ? null : i.value);
    let shown = '';
    i.addEventListener('change', () => {
      const v = read();
      if (f.required && !(Array.isArray(v) ? v.length : String(v ?? '').trim())) return void (i.value = shown);
      env.commit(f, v);
    });
    typing(i, () => (i.value = shown), many);
    const box = make('span', many ? 'ck-finput ck-ftext' : 'ck-finput');
    box.append(i);
    return {
      el: box,
      update: (v, now) => {
        f = now;
        const text = Array.isArray(v) ? v.join('\n') : v === undefined || v === null ? '' : String(v);
        shown = type === 'date' && !DATE.test(text) ? '' : text;
        if (focused() !== i) i.value = shown;
      },
    };
  }
  /** Enter is done and Esc puts back what was there; on several lines, Enter is a new one and Ctrl+Enter is done. */
  function typing(i: HTMLElement & { blur(): void }, back: () => void, many = false) {
    i.addEventListener('keydown', e => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && (!many || e.ctrlKey || e.metaKey)) i.blur();
      if (e.key === 'Escape') {
        back();
        i.blur();
        e.stopPropagation();
      }
    });
  }

  /** The name of an attachment, and a button to choose another file. */
  function fileControl(f0: HostField): Control {
    let f = f0;
    const box = make('span', 'ck-ffile'), name = make('span', 'ck-fval'), i = make('input'), b = button('ck-fbtn', 'Replace…', 'Choose another file', () => i.click());
    // In the document the button is in: a browser opens a picker only for the window that was clicked.
    i.type = 'file';
    i.hidden = true;
    i.accept = f.accept ?? '';
    i.addEventListener('change', () => {
      const file = i.files?.[0];
      // The same one can be chosen again.
      if (file) env.attach(f, file);
      i.value = '';
    });
    box.append(name, b, i);
    return {
      el: box,
      update(v, now) {
        f = now;
        const has = typeof v === 'string' && v !== '';
        name.title = has ? v.replace(/^attachment:/, '') : '';
        name.textContent = has ? name.title.slice(name.title.lastIndexOf('/') + 1) : 'none';
        b.textContent = has ? 'Replace…' : 'Choose…';
      },
    };
  }

  function numberControl(f0: HostField, type: FieldType): Control {
    let f = f0, now: number | undefined, shown = '';
    let drag: { x: number; raw: number; start: number; value: number; moved: boolean; stop(): void } | undefined;
    const spec = () => numberOf({ ...f, type });
    const box = make('span', `ck-finput ck-fnum${spec().bar ? ' ck-fbar' : ''}`), i = make('input'), u = make('span', 'ck-funit');
    i.type = 'number';
    i.title = 'Drag sideways to change it, or click to type. Hold Shift for smaller steps.';
    if (f.optional) i.placeholder = 'none';
    box.append(i, u);
    const paint = (v: number | undefined) => {
      const { min = 0, max = 1, bar } = spec();
      if (bar) box.style.setProperty('--fill', `${v === undefined || max <= min ? 0 : Math.min(100, Math.max(0, ((v - min) / (max - min)) * 100))}%`);
    };
    const keep = (v: number) => {
      const { min = -Infinity, max = Infinity, whole } = spec();
      return Math.min(max, Math.max(min, whole ? Math.round(v) : v));
    };
    i.addEventListener('change', () => {
      const n = Number(i.value);
      // A number that is not one yet, such as "-", reads as empty too.
      if (i.value.trim() === '') return f.optional && !i.validity.badInput ? env.commit(f, null) : void (i.value = shown);
      if (!Number.isFinite(n)) return void (i.value = shown);
      env.commit(f, keep(n));
    });
    typing(i, () => (i.value = shown));
    // Not a press on a field that is being typed in: that places the caret.
    box.addEventListener('mousedown', e => focused() !== i && e.preventDefault());
    let after = false;
    box.addEventListener('click', e => after && (e.preventDefault(), (after = false)));
    box.addEventListener('pointerdown', e => {
      after = false;
      if (e.button || focused() === i || drag) return;
      const start = now ?? spec().min ?? 0, view = env.doc.defaultView!;
      const esc = (k: KeyboardEvent) => {
        if (k.key !== 'Escape') return;
        k.preventDefault();
        k.stopPropagation();
        end(false);
      };
      view.addEventListener('keydown', esc, true);
      drag = { x: e.clientX, raw: start, start, value: start, moved: false, stop: () => view.removeEventListener('keydown', esc, true) };
      box.setPointerCapture?.(e.pointerId);
    });
    box.addEventListener('pointermove', e => {
      if (!drag) return;
      if (!drag.moved && Math.abs(e.clientX - drag.x) < 3) return;
      const { raw, value } = dragged({ raw: drag.raw, start: drag.start, dx: e.clientX - drag.x, width: box.clientWidth, fine: e.shiftKey }, { ...f, type });
      if (!drag.moved) box.classList.add('drag');
      Object.assign(drag, { moved: true, x: e.clientX, raw });
      if (value === drag.value) return;
      drag.value = value;
      i.value = String(value);
      paint(value);
      env.preview(f, value);
    });
    const end = (done: boolean) => {
      const d = drag;
      if (!d) return;
      drag = undefined;
      d.stop();
      box.classList.remove('drag');
      after = d.moved;
      if (!d.moved) return void (done && (i.focus(), i.select()));
      env.cancel();
      i.value = shown;
      paint(now);
      if (done && d.value !== now) env.commit(f, d.value);
    };
    box.addEventListener('pointerup', () => end(true));
    box.addEventListener('pointercancel', () => end(false));
    return {
      el: box,
      update: (v, g) => {
        f = g;
        const { min, max, step, unit } = spec();
        i.min = min === undefined ? '' : String(min);
        i.max = max === undefined ? '' : String(max);
        i.step = step === undefined ? 'any' : String(step);
        // Its own numbers may lie between the steps.
        i.formNoValidate = true;
        u.textContent = unit ?? '';
        if (drag) return;
        now = typeof v === 'number' ? v : undefined;
        shown = v === undefined || v === null ? '' : String(v);
        if (focused() !== i) i.value = shown;
        paint(now);
      },
    };
  }

  /**
   * A key: a button that shows its chord. Click it and press keys to change it; Backspace or Delete takes it off,
   * Esc or a click elsewhere keeps it.
   */
  function keyControl(f0: HostField): Control {
    let f = f0;
    const b = make('button', 'ck-fkeys');
    b.type = 'button';
    let shown = '';
    let stop: (() => void) | undefined;
    const view = () => env.doc.defaultView ?? window;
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
        env.commit(f, (ev.key === 'Backspace' || ev.key === 'Delete') && plain ? '' : chordOf(ev));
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
      update: (v, now) => {
        f = now;
        shown = typeof v === 'string' ? v : '';
        if (!stop) b.textContent = chordLabel(shown, isMacPlatform()) || 'None';
        b.classList.toggle('none', !shown);
      },
    };
  }

  /** What of a Field its control is made for: with another one, it is made again. */
  const shapeOf = (f: HostField) => [f.path, f.label, f.type ?? inferType(env.valueOf(f)) ?? '-', f.readonly, f.options, f.multiline, f.accept, f.optional, f.description, f.note !== undefined, f.actions?.map(a => a.label), f.actionsOnly, f.keys, !!f.set, f.command?.id];

  /** Fields with their names, made again only when they are other ones: what is typed or dragged stays. */
  function grid(): { el: HTMLElement; update(fields: HostField[]): void } {
    const el = make('div', 'ck-fields');
    let shape = '';
    let controls: Control[] = [];
    return {
      el,
      update(fields) {
        const sig = JSON.stringify(fields.map(shapeOf));
        if (sig !== shape) {
          shape = sig;
          controls = fields.map(control);
          el.replaceChildren(...fields.map((f, i) => {
            const lab = make('label', 'ck-field'), l = make('span', 'ck-flabel', f.label);
            l.title = f.hint ?? f.description ?? f.label;
            lab.append(l, controls[i]!.el);
            return lab;
          }));
        }
        el.hidden = !fields.length;
        controls.forEach((c, i) => c.update(env.valueOf(fields[i]!), fields[i]!));
      },
    };
  }

  /** A list as Blender has them: rows to pick from, buttons beside them, and the Fields of the picked one below. */
  function list(title: string, memory: { at?: number }): { el: HTMLElement; update(l: HostList): void } {
    const el = make('div', 'ck-listbox'), top = make('div', 'ck-list'), rowsEl = make('div', 'ck-list-rows'), tools = make('div', 'ck-list-tools');
    rowsEl.setAttribute('role', 'group');
    rowsEl.setAttribute('aria-label', title);
    const below = grid();
    let l!: HostList, shape = '', controls: (Control | undefined)[] = [], renaming = false, seen: string | undefined;
    const names: HTMLButtonElement[] = [];

    const pick = (i: number | undefined, focus = false) => {
      memory.at = i;
      const row = i === undefined ? undefined : l.rows[i];
      show();
      if (focus) names[i ?? 0]?.focus();
      names[i ?? -1]?.scrollIntoView?.({ block: 'nearest' });
      if (row) env.picked(row);
    };
    const add = (o: { label: string; value: Json }) => env.add(l, o.value, `Add ${o.label}`) && pick(l.rows.length ? l.rows.length - 1 : undefined, true);
    const remove = () => {
      const i = memory.at;
      if (i === undefined || l.remove === false) return;
      // None is picked after it: a second press must not take its neighbour.
      memory.at = undefined;
      if (!env.remove(l, i)) memory.at = i;
      show();
      (names[Math.min(i, names.length - 1)] ?? addBtn).focus();
    };
    const move = (by: number) => {
      const i = memory.at;
      if (i === undefined || l.move === false || !l.rows[i + by]) return;
      memory.at = i + by;
      if (!env.move(l, i, i + by)) memory.at = i;
      pick(memory.at, focused()?.parentElement !== tools);
    };
    const rename = (i: number) => {
      const row = l.rows[i], name = names[i];
      if (!row?.rename || !name) return;
      const input = make('input', 'ck-list-name');
      input.value = row.name;
      input.spellcheck = false;
      input.setAttribute('aria-label', `Name of the ${l.noun}`);
      renaming = true;
      let done = false;
      const end = (save: boolean) => {
        if (done) return;
        done = true;
        renaming = false;
        const now = input.value.trim(), had = focused() === input;
        shape = '';
        if (save && now && now !== row.name) env.commit({ path: row.rename!, label: `${l.noun} name` }, now);
        show();
        if (had) names[i]?.focus();
      };
      input.addEventListener('keydown', e => {
        if (e.isComposing) return;
        if (e.key === 'Enter' || e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          end(e.key === 'Enter');
        }
      });
      input.addEventListener('blur', () => end(true));
      name.replaceWith(input);
      input.focus();
      input.select();
    };

    const addBtn = button('ck-list-btn', '+', '', () => {
      const all = l.add ?? [];
      if (all.length === 1) add(all[0]!);
      else env.menu(addBtn, [{ header: `Add ${l.noun}` }, ...all.map(o => ({ label: upper(o.label), run: () => void add(o) }))]);
    });
    const removeBtn = button('ck-list-btn', '−', '', remove);
    const upBtn = button('ck-list-btn', '▴', 'Move up (Alt+Up)', () => move(-1));
    const downBtn = button('ck-list-btn', '▾', 'Move down (Alt+Down)', () => move(1));
    tools.append(addBtn, removeBtn, upBtn, downBtn);
    top.append(rowsEl, tools);
    el.append(top, below.el);

    rowsEl.addEventListener('keydown', e => {
      const i = names.indexOf(e.target as HTMLButtonElement);
      if (i < 0) return;
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (step && e.altKey) memory.at === i && move(step);
      else if (step) l.rows[i + step] && pick(i + step, true);
      else if (e.key === 'F2') rename(i);
      else if (e.key === 'Delete' && memory.at === i) remove();
      else return;
      e.preventDefault();
      e.stopPropagation();
    });

    function show() {
      const { rows } = l;
      if (memory.at !== undefined && !rows[memory.at]) memory.at = undefined;
      const more = env.length(l) - rows.length;
      const sig = JSON.stringify([rows.map(r => [r.name, r.rename, r.detail, r.field && shapeOf(r.field)]), l.note, more]);
      if (!renaming && sig !== shape) {
        const at = names.indexOf(focused() as HTMLButtonElement);
        shape = sig;
        names.length = 0;
        controls = rows.map(r => r.field && control(r.field));
        rowsEl.replaceChildren(...rows.map((r, i) => {
          const row = make('div', 'ck-list-row'), name = make('button', 'ck-list-name', r.name);
          name.type = 'button';
          name.title = r.rename ? `${r.name}\nDouble-click or F2: rename` : r.name;
          names.push(name);
          // Anywhere in the row picks it, its value too.
          row.addEventListener('pointerdown', e => e.button === 0 && memory.at !== i && pick(i));
          name.addEventListener('click', () => memory.at !== i && pick(i));
          name.addEventListener('dblclick', () => rename(i));
          row.append(name);
          if (r.detail) row.append(make('span', 'ck-list-detail', r.detail));
          const c = controls[i]?.el;
          if (c) {
            const inner = c.matches('input,select') ? c : c.querySelector('input,select,textarea');
            inner?.setAttribute('aria-label', r.field!.label);
            row.append(c);
          }
          row.addEventListener('contextmenu', e => {
            e.preventDefault();
            pick(i);
            env.menu(name, [
              ...(r.rename ? [{ label: 'Rename', detail: 'F2', run: () => rename(i) }] : []),
              ...(l.move === false ? [] : [
                { label: 'Move Up', detail: 'Alt+Up', disabled: i === 0, run: () => move(-1) },
                { label: 'Move Down', detail: 'Alt+Down', disabled: i === l.rows.length - 1, run: () => move(1) },
              ]),
              ...(l.remove === false ? [] : [{ label: 'Remove', detail: 'Delete', run: remove }]),
            ]);
          });
          return row;
        }));
        if (more > 0) rowsEl.append(make('div', 'ck-list-note', `and ${more.toLocaleString()} more`));
        else if (!rows.length || l.note) rowsEl.append(make('div', 'ck-list-note', l.note ?? 'None yet'));
        if (at >= 0) names[Math.min(at, names.length - 1)]?.focus();
      }
      if (renaming) return;
      rows.forEach((r, i) => {
        controls[i]?.update(env.valueOf(r.field!), r.field!);
        const on = memory.at === i;
        rowsEl.children[i]!.classList.toggle('on', on);
        names[i]!.setAttribute('aria-pressed', String(on));
        names[i]!.tabIndex = on || (memory.at === undefined && i === 0) ? 0 : -1;
      });
      const row = memory.at === undefined ? undefined : rows[memory.at];
      addBtn.hidden = !l.add?.length;
      addBtn.title = l.add?.length === 1 ? `Add ${l.add[0]!.label}` : `Add ${l.noun}…`;
      removeBtn.hidden = l.remove === false;
      removeBtn.disabled = !row;
      removeBtn.title = row ? `Remove “${row.name}”` : `Remove the picked ${l.noun}`;
      upBtn.hidden = downBtn.hidden = l.move === false;
      upBtn.disabled = !row || !memory.at;
      downBtn.disabled = !row || memory.at === rows.length - 1;
      for (const b of [addBtn, removeBtn]) b.setAttribute('aria-label', b.title);
      tools.hidden = addBtn.hidden && removeBtn.hidden && upBtn.hidden;
      below.update(row?.fields ?? []);
    }
    return {
      el,
      update(now) {
        l = now;
        // An Item selected elsewhere is the row that is picked.
        const active = env.active(), i = active === undefined ? -1 : now.rows.findIndex(r => r.item === active);
        if (active !== seen && i >= 0) memory.at = i;
        seen = active;
        show();
      },
    };
  }
  return { grid, list };
}
