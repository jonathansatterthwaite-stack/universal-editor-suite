// @vitest-environment jsdom
import { beforeAll, beforeEach, expect, it } from 'vitest';
import type { Json } from '@chimerikal/plugin-api';
import { settle, type Data } from '../src/code';
import { DataViz, type Viz, type VizHost } from '../src/dataviz.js';
import { Motion } from '../src/motion.js';

beforeAll(() => {
  Motion.setReduced(true);
  // jsdom has no layout: the box is as wide and high as this says.
  for (const [k, v] of [['clientWidth', 470], ['clientHeight', 234]] as const) Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() { return (this as HTMLElement).className === 'dv-plot-box' ? v : 0; } });
  for (const [k, side] of [['offsetLeft', 'left'], ['offsetTop', 'top']] as const) Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get() { return parseFloat((this as HTMLElement).style[side]) || 0; } });
  Element.prototype.animate ??= () => ({}) as Animation;
});
beforeEach(() => document.body.replaceChildren());

const TEXT = `{ "units": { "worker": { "name": "Worker", "cost": 50, "health": 40, "kind": "soldier" }, "heavy": { "name": "Heavy", "cost": 100, "health": 200, "kind": "soldier" }, "hq": { "name": "HQ", "cost": 400, "health": 1000, "kind": "building" }, "idea": { "name": "Idea", "cost": 10, "kind": "none" } }, "more": [{ "a": 1, "b": 2 }, { "a": 3, "b": 4 }] }`;
/** A Data Visualizer as the app has it, over a small Document. */
function open(options: object = {}, text = TEXT, name = 'a.json') {
  let data = settle({ text } as unknown as Json, { name }) as unknown as Data;
  const main = document.createElement('div'), header = document.createElement('div'), toolbar = document.createElement('div'), labels: string[] = [], said: string[] = [];
  document.body.append(header, toolbar, main);
  const state = () => ({ vars: data.vars, pins: data.pins, schemas: data.beside?.schemas ?? {} }) as unknown as Json;
  const host: VizHost = {
    notify: html => void said.push(html),
    commit(label, s) {
      const { vars, pins } = s as unknown as Data;
      labels.push(label);
      data = settle({ ...data, vars, pins } as unknown as Json, { name, was: data as unknown as Json } as never) as unknown as Data;
      return { state: state(), same: true };
    },
    language: () => data.lang, languages: { py: 'Python', json: 'JSON', js: 'JavaScript' }, setLanguage() {}, problem: () => undefined, showLine() {}, uses: () => false, stuck: () => undefined,
    select() {}, undo() {}, redo() {}, focused: () => true, menu() {}, editMenu: () => [],
    run: (_, a) => viz.exec.op(a.target as string, a.op as string, a.args as Record<string, unknown>),
  };
  const viz: Viz = DataViz.create({ main, header, toolbar }, { rep: 'plot', lang: data.lang, state: state(), host, ...options });
  const dot = (n: string) => [...main.querySelectorAll<HTMLElement>('.dv-dot')].find(d => d.textContent === n)!;
  const point = (el: Element, type: string, x: number, y: number) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }));
  const js = (v: unknown): unknown => (v && typeof v === 'object' ? Object.fromEntries((v as unknown as Data['vars'][number]).items.map((it, i) => [String(it.k ?? i), js(it.v)])) : v);
  return {
    viz, main, header, labels, said, dot,
    names: () => [...main.querySelectorAll('.dv-dot')].map(d => d.textContent),
    value: (n: string) => js(data.vars.find(v => v.name === n)) as Record<string, Record<string, unknown>>,
    pick(title: string, value: string) {
      const s = [...header.querySelectorAll('select'), ...main.querySelectorAll('select')].find(s => s.title.startsWith(title))!;
      s.value = value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    },
    drag(n: string, dx: number, dy: number, end = 'pointerup') {
      const d = dot(n);
      point(d, 'pointerdown', 100, 100);
      point(d, 'pointermove', 100 + dx, 100 + dy);
      if (end === 'Escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      point(d, 'pointerup', 100 + dx, 100 + dy);
      point(d, 'click', 100 + dx, 100 + dy);
    },
    click: (el: Element, x = 0, y = 0) => point(el, 'click', x, y),
    tool: (t: string) => toolbar.querySelector<HTMLElement>(`[data-tool="${t}"]`)!.click(),
  };
}

it('is offered for records with two numbers, and shows those that have both', () => {
  const p = open();
  expect(p.header.querySelector('.on')!.textContent).toBe('Plot');
  expect(p.names()).toEqual(['Worker', 'Heavy', 'HQ']);
  expect(p.main.querySelector('.dv-plot-note')!.textContent).toBe('1 of 4 not shown, without cost or health');
  expect(p.dot('HQ').getAttribute('aria-label')).toBe('HQ: cost 400, health 1000');
  const none = open({}, '{ "a": [{ "n": 1, "t": "x" }, { "n": 2, "t": "y" }] }');
  expect([...none.header.querySelectorAll('[data-rep]')].map(b => b.textContent)).toEqual(['Cards', 'Table']);
});

it('changes both numbers with one drag, as one step', () => {
  const p = open();
  // 400 pixels are 0 to 400 across, and 200 are 0 to 1000 up.
  p.drag('Heavy', 100, -40);
  expect(p.value('units').heavy).toMatchObject({ cost: 200, health: 400 });
  expect(p.labels).toEqual(["units['heavy']: health = 400, cost = 200"]);
  // Along one axis the other number stays.
  p.drag('Heavy', 3, 60);
  expect(p.value('units').heavy).toMatchObject({ cost: 200, health: 100 });
  p.drag('Heavy', 60, 60, 'Escape');
  p.drag('Heavy', 2, 2);
  expect(p.labels).toHaveLength(2);
  // Not out of the picture.
  p.drag('Worker', -900, 900);
  expect(p.value('units').worker).toMatchObject({ cost: 0, health: 0 });
});

it('selects, adds and removes as the Table does', () => {
  const p = open();
  p.click(p.dot('Heavy'));
  expect(p.dot('Heavy').classList.contains('sel')).toBe(true);
  p.tool('delete');
  p.click(p.dot('Heavy'));
  expect(Object.keys(p.value('units'))).toEqual(['worker', 'hq', 'idea']);
  p.tool('insert');
  p.click(p.main.querySelector('.dv-plot-dots')!, 200, 100);
  expect(p.value('units').new).toEqual({ name: '', cost: 200, health: 500, kind: '' });
  expect(p.names()).toContain('new');
});

it('has a group for records without one', () => {
  const p = open();
  p.tool('insert');
  p.click(p.main.querySelector('.dv-plot-dots')!, 200, 100);
  p.pick('The field that gives', 'kind');
  expect([...p.main.querySelectorAll('.dv-plot-group')].map(b => b.textContent)).toEqual(['soldier', 'building', 'none']);
});

it('shows other numbers, colours and collections, and has them again when it is opened again', () => {
  const p = open();
  p.pick('The number that goes from left', 'health');
  p.pick('The number that goes from bottom', 'cost');
  p.pick('The field that gives', 'kind');
  const groups = () => [...p.main.querySelectorAll<HTMLElement>('.dv-plot-group')];
  expect(groups().map(b => b.textContent)).toEqual(['soldier', 'building']);
  groups()[1]!.focus();
  groups()[1]!.click();
  expect(document.activeElement).toBe(groups()[1]);
  expect(p.names()).toEqual(['Worker', 'Heavy']);
  p.main.querySelector<HTMLElement>('.dv-plot-bar button')!.click();
  p.pick('Which collection', 'more');
  expect(p.names()).toEqual(['0', '1']);
  const { rep, target, plot } = p.viz.options;
  expect({ rep, target, plot }).toEqual({ rep: 'plot', target: 'more', plot: { units: { x: 'health', y: 'cost', by: 'kind', trend: true } } });
  const again = open({ target, plot });
  expect(again.names()).toEqual(['0', '1']);
  again.pick('Which collection', 'units');
  expect(again.dot('HQ').getAttribute('aria-label')).toBe('HQ: health 1000, cost 400, building');
});

it('writes a change of several fields in each language, and only those a record has', () => {
  const p = open({}, "p = [Point(x=1, y=2), Point(x=3, y=4)]\nd = {'a': 1}", 'a.py');
  p.viz.exec.op('p[0]', 'update', { values: { x: 5, y: 6, z: 7 } });
  p.viz.exec.op('d', 'update', { values: { a: 2, b: 3 } });
  expect([p.value('p')[0], p.value('d')]).toEqual([{ x: 5, y: 6 }, { a: 2, b: 3 }]);
  expect(p.labels).toEqual(['p[0]: x = 5, y = 6', 'd: a = 2, b = 3']);
});
