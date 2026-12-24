/**
 * The Plot: records as dots, by two of their numbers. The first part is plain functions, so the rules can be tested
 * without drawing anything; `plotView` draws. It changes nothing itself: a drag, a click with a Tool and a key are
 * told to the Data Visualizer, which makes ordinary Operations of them.
 */
import type { MenuItemSpec } from '@chimerikal/plugin-api';
import { track } from './drag.js';

export interface PlotRow {
  id: string;
  /** Its key or its place, which is there when it has no name. */
  key: string;
  values: Record<string, unknown>;
}
/** What a Plot shows: view state, so two Areas can show different ones of the same data. */
export interface PlotLook {
  x?: string;
  y?: string;
  /** The field that gives a dot its colour and shape. '' for none. */
  by?: string;
  trend?: boolean;
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const NAMES = ['name', 'title', 'label'];
const KEYS = new Set(['id', 'key', 'slug', 'code', ...NAMES]);
const allFields = (rows: readonly PlotRow[]) => [...new Set(rows.flatMap(r => Object.keys(r.values)))];

/** The fields that can be an axis: at least two records have a number there. Those that most records have come first. */
export function numberFields(rows: readonly PlotRow[]): string[] {
  const count = (f: string) => rows.filter(r => isNumber(r.values[f])).length;
  return allFields(rows).filter(f => !KEYS.has(f) && count(f) >= 2);
}
/** What a record is among, by a field: its text, true or false, or all of a list. */
export function groupOf(v: unknown): string | undefined {
  if (Array.isArray(v)) return v.length && v.every(x => typeof x === 'string') ? v.join(', ') : undefined;
  return typeof v === 'string' && v ? v : typeof v === 'boolean' ? String(v) : undefined;
}
/** The fields that say what a record is among: some records have the same there. */
export function groupFields(rows: readonly PlotRow[]): string[] {
  return allFields(rows).filter(f => {
    const groups = rows.map(r => groupOf(r.values[f])).filter(g => g !== undefined), kinds = new Set(groups).size;
    return !KEYS.has(f) && kinds >= 2 && kinds < groups.length;
  });
}
/** What to show: what was chosen, as far as the data still has it, and else the first that fits. */
export function lookOf(rows: readonly PlotRow[], chosen: PlotLook, by = ''): Required<PlotLook> {
  const numbers = numberFields(rows), groups = groupFields(rows);
  const most = [...numbers].sort((a, b) => rows.filter(r => isNumber(r.values[b])).length - rows.filter(r => isNumber(r.values[a])).length);
  const x = numbers.includes(chosen.x!) ? chosen.x! : (most.find(f => f !== chosen.y) ?? '');
  const y = numbers.includes(chosen.y!) ? chosen.y! : (most.find(f => f !== x) ?? x);
  const group = chosen.by ?? by;
  return { x, y, by: groups.includes(group) ? group : '', trend: !!chosen.trend };
}
export const nameOf = (r: PlotRow): string => String(NAMES.map(f => r.values[f]).find(v => typeof v === 'string' && v) ?? r.key);

/** 1, 2 or 5 times a power of ten, and not less than `least`. */
export function roundStep(least: number): number {
  const ten = 10 ** Math.floor(Math.log10(least)), times = [1, 2, 5, 10].find(t => t * ten >= least * (1 - 1e-9)) ?? 10;
  return Number((times * ten).toPrecision(1));
}
/** Without what binary fractions add: 0.1 + 0.2 is 0.3. */
export const clean = (v: number): number => Number(v.toPrecision(12)) || 0;

export interface Scale {
  min: number;
  max: number;
  ticks: number[];
}
/** An axis for these numbers with at most about `count` steps. It starts at 0 unless they are all far from it. */
export function scaleOf(values: readonly number[], count: number): Scale {
  let lo = Math.min(...values), hi = Math.max(...values);
  if (!values.length) [lo, hi] = [0, 1];
  if (lo >= 0 && lo <= hi / 2) lo = 0;
  else if (hi <= 0 && hi >= lo / 2) hi = 0;
  // One number, or so little between them that no step would tell them apart.
  const far = Math.max(Math.abs(lo), Math.abs(hi));
  if (far < 1e-100) [lo, hi] = [0, 1];
  else if (hi - lo < far * 1e-9) [lo, hi] = [Math.min(0, 2 * lo), Math.max(0, 2 * hi)];
  const step = roundStep((hi - lo) / Math.max(1, count)), first = Math.floor(clean(lo / step)), last = Math.ceil(clean(hi / step));
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => clean((first + i) * step));
  return { min: ticks[0]!, max: ticks.at(-1)!, ticks };
}
/** A number read off the axis, as exact as it can be aimed at: whole if all the others are. `size`: the axis in pixels. */
export function aimed(v: number, s: Scale, size: number, others: readonly number[]): number {
  const step = Math.max(roundStep((s.max - s.min) / Math.max(1, size)), others.every(Number.isInteger) ? 1 : 0);
  return clean(Math.round(v / step) * step);
}

/** The line most of the dots are near: the middle of the slopes between any two, so that one far off does not turn it. */
export function trendOf(points: readonly { x: number; y: number }[]): { slope: number; at0: number } | undefined {
  const middle = (v: number[]) => (v.sort((a, b) => a - b), v.length % 2 ? v[(v.length - 1) / 2]! : (v[v.length / 2 - 1]! + v[v.length / 2]!) / 2);
  // Enough of many: the slopes between all of some hundreds are a hundred thousand.
  const every = Math.ceil(points.length / 300), some = points.filter((_, i) => i % every === 0);
  const slopes = some.flatMap((a, i) => some.slice(i + 1).filter(b => b.x !== a.x).map(b => (b.y - a.y) / (b.x - a.x)));
  if (some.length < 3 || !slopes.length) return undefined;
  const slope = middle(slopes);
  return { slope, at0: middle(some.map(p => p.y - slope * p.x)) };
}

export type Side = 'right' | 'left' | 'top' | 'bottom';
/** Where each name goes so that none is over another or over a dot: right of its dot if it can, or nowhere. */
export function placeNames(dots: readonly { x: number; y: number; w: number }[], width: number, height: number, r = 6, h = 14): (Side | undefined)[] {
  type Box = [left: number, top: number, right: number, bottom: number];
  const over = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const taken: Box[] = [], own = dots.map((d): Box => [d.x - r, d.y - r, d.x + r, d.y + r]);
  return dots.map((d, i) => {
    const boxes: [Side, Box][] = [
      ['right', [d.x + r + 1, d.y - h / 2, d.x + r + 3 + d.w, d.y + h / 2]],
      ['left', [d.x - r - 3 - d.w, d.y - h / 2, d.x - r - 1, d.y + h / 2]],
      ['top', [d.x - d.w / 2, d.y - r - h, d.x + d.w / 2, d.y - r]],
      ['bottom', [d.x - d.w / 2, d.y + r, d.x + d.w / 2, d.y + r + h]],
    ];
    const free = boxes.find(([, b]) => b[0] >= 0 && b[1] >= 0 && b[2] <= width && b[3] <= height && !taken.some(t => over(t, b)) && !own.some((o, j) => j !== i && over(o, b)));
    if (free) taken.push(free[1]);
    return free?.[0];
  });
}

// ---- Drawing ----

/** So that a dot can be told apart by more than its colour. */
const SHAPES = ['M8 3a5 5 0 1 0 .01 0z', 'M3.6 3.6h8.8v8.8H3.6z', 'M8 2l6 6-6 6-6-6z', 'M8 2.6l6 10.4H2z', 'M8 13.4L2 3h12z', 'M5.8 2.5h4.4v3.3h3.3v4.4h-3.3v3.3H5.8v-3.3H2.5V5.8h3.3z', 'M8 2l5.7 4.2-2.2 6.8h-7L2.3 6.2z', 'M5 2.8h6L14 8l-3 5.2H5L2 8z'];
/** Records without a group, or in one that there is no colour left for. No text of a file is this. */
const REST = '\0';
const ROOM = { left: 52, right: 18, top: 10, bottom: 24 };

export interface PlotHost {
  rows(): PlotRow[];
  /** What was chosen here, and choosing. */
  look(): PlotLook;
  choose(change: PlotLook): void;
  /** The field that tells the records apart elsewhere, such as in a graph of them. */
  usual(): string;
  /** The colours, in the order the groups are in, and those that were given to one. */
  palette: readonly string[];
  ownColor(by: string, group: string): string | undefined;
  tool(): string;
  selected(): string | undefined;
  select(id: string): void;
  /** These fields of a record get these numbers, as one Operation. False if that was refused. */
  change(id: string, values: Record<string, number>): boolean;
  add(values: Record<string, number>): void;
  remove(id: string): void;
  menu?(at: { x: number; y: number }, id: string): MenuItemSpec[] | undefined;
  move(el: Element, dx: number, dy: number): void;
  enter(el: Element): void;
}
export interface PlotView {
  readonly el: HTMLElement;
  draw(): void;
  /** Show what is selected now. */
  mark(): void;
  dispose(): void;
}

export function plotView(host: PlotHost): PlotView {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, props: Record<string, unknown> = {}): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), { className: cls }, props);
  const el = make('div', 'dv-plot'), bar = make('div', 'dv-plot-bar'), box = make('div', 'dv-plot-box'), tip = make('div', 'dv-plot-tip', { hidden: true });
  const foot = make('div', 'dv-plot-foot'), key = make('div', 'dv-plot-key'), note = make('span', 'dv-plot-note'), dots = make('div', 'dv-plot-dots');
  const choice = (name: string, title: string, field: 'x' | 'y' | 'by') => {
    const s = make('select', 'dv-preset', { title }), l = make('label', 'dv-plot-axis', { textContent: name });
    s.addEventListener('change', () => (hidden.clear(), host.choose({ [field]: s.value }), draw()));
    l.append(s);
    return { s, l };
  };
  const x = choice('Across', 'The number that goes from left to right', 'x'), y = choice('Up', 'The number that goes from bottom to top', 'y'), by = choice('Colour by', 'The field that gives a dot its colour and shape', 'by');
  const trend = make('button', 'dv-motion', { type: 'button', textContent: 'Trend', title: 'A line that most of the dots are near' });
  trend.addEventListener('click', () => (host.choose({ trend: !host.look().trend }), draw()));
  bar.append(y.l, make('span', 'dv-sp'), by.l, trend);
  foot.append(note, make('span', 'dv-sp'), x.l);
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  box.append(svg, dots, tip);
  el.append(bar, key, box, foot);

  /** Groups that were put out of the way with a click on their name. */
  const hidden = new Set<string>();
  const known = new Map<string, HTMLElement>();
  let at = new Map<string, { x: number; y: number }>();
  let axes: { x: Scale; y: Scale; w: number; h: number } | undefined, look: Required<PlotLook>, rows: PlotRow[] = [], size = '', dragging = false;

  const options = (s: HTMLSelectElement, fields: string[], now: string, none?: string) => {
    s.replaceChildren(...(none === undefined ? fields : ['', ...fields]).map(f => Object.assign(document.createElement('option'), { value: f, textContent: f || none, selected: f === now })));
  };
  const px = (v: number, s: Scale, length: number) => ((v - s.min) / (s.max - s.min)) * length;
  const say = (v: unknown) => (isNumber(v) ? String(clean(v)) : '—');

  function draw() {
    if (dragging) return;
    rows = host.rows();
    look = lookOf(rows, host.look(), host.usual());
    const numbers = numberFields(rows);
    options(x.s, numbers, look.x); options(y.s, numbers, look.y); options(by.s, groupFields(rows), look.by, 'Nothing');
    trend.classList.toggle('on', look.trend);
    trend.setAttribute('aria-pressed', String(look.trend));

    const both = rows.filter(r => isNumber(r.values[look.x]) && isNumber(r.values[look.y]));
    const groups = look.by ? [...new Set(rows.flatMap(r => groupOf(r.values[look.by]) ?? []))] : [], several = groups.length > host.palette.length;
    // More groups than colours: the last colour is not used twice, the rest are the others.
    const named = several ? groups.slice(0, host.palette.length - 1) : groups;
    const inGroup = (r: PlotRow) => (g => (g !== undefined && named.includes(g) ? g : look.by ? REST : ''))(groupOf(r.values[look.by]));
    const color = (g: string) => (named.includes(g) ? (host.ownColor(look.by, g) ?? host.palette[named.indexOf(g)]!) : look.by ? 'var(--text-faint)' : host.palette[0]!);
    const shape = (g: string) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${SHAPES[Math.max(0, named.indexOf(g)) % SHAPES.length]}"/></svg>`;
    const called = (g: string) => (g !== REST ? g : several ? 'others' : 'none');
    const there = [...named, REST].filter(g => look.by && both.some(r => inGroup(r) === g));
    key.hidden = !there.length;
    const focus = [...key.children].indexOf(document.activeElement as Element);
    key.replaceChildren(...there.map(g => {
      const off = hidden.has(g), b = make('button', `dv-plot-group${off ? ' off' : ''}`, { type: 'button', innerHTML: shape(g), title: off ? 'Show these again' : 'Put these out of the way' });
      b.setAttribute('aria-pressed', String(!off));
      b.style.setProperty('--dot', color(g));
      b.append(called(g));
      b.addEventListener('click', () => (off ? hidden.delete(g) : hidden.add(g), draw()));
      return b;
    }));
    (key.children[focus] as HTMLElement | undefined)?.focus();
    const shown = both.filter(r => !hidden.has(inGroup(r)));
    const lacking = rows.length - both.length;
    note.textContent = !numbers.length ? 'There are no numbers to plot here.' : lacking ? `${lacking} of ${rows.length} not shown, without ${look.x === look.y ? look.x : `${look.x} or ${look.y}`}` : '';

    const w = Math.max(40, box.clientWidth - ROOM.left - ROOM.right), h = Math.max(40, box.clientHeight - ROOM.top - ROOM.bottom);
    size = `${box.clientWidth} ${box.clientHeight}`;
    const num = (r: PlotRow, f: string) => r.values[f] as number;
    const sx = scaleOf(shown.map(r => num(r, look.x)), w / 70), sy = scaleOf(shown.map(r => num(r, look.y)), h / 44);
    axes = { x: sx, y: sy, w, h };
    Object.assign(dots.style, { left: `${ROOM.left}px`, top: `${ROOM.top}px`, width: `${w}px`, height: `${h}px` });
    svg.setAttribute('width', String(box.clientWidth)); svg.setAttribute('height', String(box.clientHeight));
    const line = (x1: number, y1: number, x2: number, y2: number, cls: string) => `<line class="${cls}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
    const t = look.trend ? trendOf(shown.map(r => ({ x: num(r, look.x), y: num(r, look.y) }))) : undefined;
    const trendAt = (v: number) => h - px(t!.slope * v + t!.at0, sy, h);
    svg.innerHTML = `<g transform="translate(${ROOM.left} ${ROOM.top})">${sx.ticks.map(v => line(px(v, sx, w), 0, px(v, sx, w), h, v === 0 ? 'zero' : 'grid') + `<text x="${px(v, sx, w).toFixed(1)}" y="${h + 16}" text-anchor="middle">${v}</text>`).join('')}${
      sy.ticks.map(v => line(0, h - px(v, sy, h), w, h - px(v, sy, h), v === 0 ? 'zero' : 'grid') + `<text x="-8" y="${(h - px(v, sy, h) + 4).toFixed(1)}" text-anchor="end">${v}</text>`).join('')}${
      t ? `<svg width="${w}" height="${h}" overflow="hidden">${line(0, trendAt(sx.min), w, trendAt(sx.max), 'trend')}</svg>` : ''}</g>`;

    const was = at;
    at = new Map(shown.map(r => [r.id, { x: px(num(r, look.x), sx, w), y: h - px(num(r, look.y), sy, h) }]));
    for (const [id, d] of known) if (!at.has(id)) d.remove(), known.delete(id);
    const old = new Set(known.keys());
    for (const r of shown) {
      const p = at.get(r.id)!, g = inGroup(r), name = nameOf(r);
      const d = known.get(r.id) ?? make('button', 'dv-dot', { type: 'button' });
      d.dataset.dot = r.id;
      d.style.setProperty('--dot', color(g));
      Object.assign(d.style, { left: `${p.x}px`, top: `${p.y}px` });
      d.innerHTML = shape(g);
      d.append(make('span', 'dv-dot-name', { textContent: name }));
      d.setAttribute('aria-label', `${name}: ${look.x} ${say(r.values[look.x])}, ${look.y} ${say(r.values[look.y])}${look.by ? `, ${called(g)}` : ''}`);
      known.set(r.id, d);
      dots.append(d);
    }
    const names = shown.map(r => known.get(r.id)!.lastElementChild as HTMLElement);
    // All are measured before any is changed. They may go into the room above and right of the axes. Too many to read are left for the pointer.
    const wide = names.map(n => n.offsetWidth), sides = shown.length > 150 ? [] : placeNames(shown.map((r, i) => (p => ({ x: p.x, y: p.y + ROOM.top, w: wide[i]! }))(at.get(r.id)!)), w + ROOM.right, h + ROOM.top);
    names.forEach((n, i) => (n.dataset.side = sides[i] ?? 'none'));
    for (const r of shown) {
      const d = known.get(r.id)!, p = at.get(r.id)!, o = was.get(r.id);
      if (o && old.has(r.id)) host.move(d, o.x - p.x, o.y - p.y);
      else if (was.size) host.enter(d);
    }
    mark();
  }

  function mark() {
    const id = host.selected();
    let first = true;
    // One of them is reached with Tab, and the arrow keys go on from there.
    const main = id !== undefined && known.has(id) ? id : [...at.keys()][0];
    for (const [i, d] of known) {
      d.classList.toggle('sel', i === id);
      d.tabIndex = i === main && first ? 0 : -1;
      if (i === main) first = false;
    }
  }

  const dotAt = (e: Event) => (e.target as Element).closest<HTMLElement>('[data-dot]');
  const rowOf = (id: string) => rows.find(r => r.id === id);
  function showTip(id: string, values?: Record<string, number>) {
    const r = rowOf(id), p = at.get(id);
    if (!r || !p) return;
    const same = [...at].filter(([i, q]) => i !== id && Math.hypot(q.x - p.x, q.y - p.y) < 5).map(([i]) => nameOf(rowOf(i)!));
    const row = (label: string, value: string) => [make('span', '', { textContent: label }), make('b', '', { textContent: value })];
    tip.replaceChildren(make('div', 'dv-plot-tip-h', { textContent: nameOf(r) }), ...[...new Set([look.x, look.y])].flatMap(f => row(f, say(values?.[f] ?? r.values[f]))),
      ...(look.by ? row(look.by, groupOf(r.values[look.by]) ?? '—') : []), ...(same.length && !values ? [make('div', 'dv-plot-tip-h', { textContent: `Also here: ${same.slice(0, 4).join(', ')}${same.length > 4 ? '…' : ''}` })] : []));
    tip.hidden = false;
    const d = known.get(id)!, left = d.offsetLeft + ROOM.left, top = d.offsetTop + ROOM.top;
    tip.style.left = `${left + 18 + tip.offsetWidth > box.clientWidth ? Math.max(0, left - 12 - tip.offsetWidth) : left + 18}px`;
    tip.style.top = `${Math.max(0, Math.min(box.clientHeight - tip.offsetHeight, top + 12))}px`;
  }
  const hideTip = () => void (dragging || (tip.hidden = true));
  dots.addEventListener('pointerover', e => (d => d && !dragging && showTip(d.dataset.dot!))(dotAt(e)));
  dots.addEventListener('pointerout', hideTip);
  dots.addEventListener('focusin', e => (d => d?.matches(':focus-visible') && showTip(d.dataset.dot!))(dotAt(e)));
  dots.addEventListener('focusout', hideTip);

  const valueAt = (left: number, top: number) => {
    const a = axes!, of = (f: string) => rows.map(r => r.values[f]).filter(isNumber);
    return { x: aimed(a.x.min + (left / a.w) * (a.x.max - a.x.min), a.x, a.w, of(look.x)), y: aimed(a.y.max - (top / a.h) * (a.y.max - a.y.min), a.y, a.h, of(look.y)) };
  };
  let dragged = false;
  dots.addEventListener('pointerdown', e => {
    const d = dotAt(e), id = d?.dataset.dot;
    dragged = false;
    if (!d || !id || e.button !== 0 || host.tool() !== 'select' || !axes) return;
    const p = at.get(id)!, { w, h } = axes, r = rowOf(id)!;
    let values: Record<string, number> = {};
    const back = () => (dragging = false, d.classList.remove('drag'), (tip.hidden = true));
    track(e, {
      threshold: 4,
      start() { dragging = true; d.classList.add('drag'); host.select(id); },
      move(ev: PointerEvent) {
        const near = 7, dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
        // Along one axis the other number stays as it is, without having to aim.
        const left = Math.abs(dx) < near ? p.x : Math.max(0, Math.min(w, p.x + dx)), top = Math.abs(dy) < near || look.x === look.y ? p.y : Math.max(0, Math.min(h, p.y + dy)), v = valueAt(left, top);
        values = { ...(top === p.y ? {} : { [look.y]: v.y }), ...(left === p.x ? {} : { [look.x]: v.x }) };
        Object.assign(d.style, { left: `${left}px`, top: `${top}px` });
        showTip(id, values);
      },
      drop() {
        back();
        const now = { x: d.offsetLeft, y: d.offsetTop }, change = Object.fromEntries(Object.entries(values).filter(([f, v]) => v !== r.values[f]));
        at.set(id, now);
        if (!Object.keys(change).length || !host.change(id, change)) draw();
      },
      cancel() { at.set(id, { x: d.offsetLeft, y: d.offsetTop }); back(); draw(); },
      after() { dragged = true; },
    });
  });
  dots.addEventListener('click', e => {
    if (dragged) return void (dragged = false);
    const id = dotAt(e)?.dataset.dot, tool = host.tool();
    if (tool === 'insert') {
      if (!axes || !rows.length) return;
      const r = dots.getBoundingClientRect(), v = valueAt(e.clientX - r.left, e.clientY - r.top);
      return host.add({ [look.x]: v.x, [look.y]: v.y });
    }
    if (!id) return;
    if (tool === 'delete') return hideTip(), host.remove(id);
    // Another click on dots that lie on each other goes to the next of them.
    const p = at.get(id)!, here = [...at].filter(([, q]) => Math.hypot(q.x - p.x, q.y - p.y) < 5).map(([i]) => i), i = here.indexOf(host.selected() ?? '');
    const next = here[(i + 1) % here.length]!;
    host.select(next);
    known.get(next)?.focus({ preventScroll: true });
  });
  dots.addEventListener('contextmenu', e => {
    const id = dotAt(e)?.dataset.dot;
    if (!id || !host.menu) return;
    e.preventDefault();
    host.select(id);
    host.menu({ x: e.clientX, y: e.clientY }, id);
  });
  dots.addEventListener('keydown', e => {
    if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    const id = dotAt(e)?.dataset.dot;
    if (!id) return;
    e.preventDefault(); e.stopPropagation();
    // The next dot in that direction, along the axis the key is for.
    const across = /Left|Right/.test(e.key), on = /Right|Up/.test(e.key) ? 1 : -1;
    const order = [...at].sort(([, a], [, b]) => (across ? a.x - b.x || b.y - a.y : b.y - a.y || a.x - b.x)).map(([i]) => i), next = order[order.indexOf(id) + on];
    if (next) host.select(next), known.get(next)!.focus({ preventScroll: true }), showTip(next);
  });

  const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => {
    if (!box.clientWidth || size === `${box.clientWidth} ${box.clientHeight}`) return;
    at = new Map();   // The Area is resized, not the data: nothing slides.
    draw();
  });
  ro?.observe(box);
  return { el, draw, mark, dispose: () => ro?.disconnect() };
}
