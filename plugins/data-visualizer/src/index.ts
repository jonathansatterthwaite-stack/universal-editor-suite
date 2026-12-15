/**
 * The Data Visualizer as an Editor type (docs/DATA-VISUALIZER.md, phase DV2). The drawing, animation and
 * Operations are the DV1 prototype's code (dataviz.js, graph.js, motion.js, steps.js), ported to ES modules.
 * This file connects it to the framework:
 *
 * - The data is a **Document** of kind `dataviz.data`, outside the editor: two Areas can show the same one, and
 *   closing an Area loses nothing. Every Operation is one change to it, so one Undo step in the app's history.
 * - Undo and Redo are the app's (Ctrl+Z anywhere, or the Undo History editor). Replay plays this Document's
 *   Operations again without changing it.
 * - The **Selection** is the Document's, shared with Properties and any other editor.
 * - There is no sidebar: an Area shows one thing. The Document kind describes Items as Fields, which the
 *   Properties editor shows and edits (an edit there animates here). What is about this editor's view (Stored as,
 *   Code, Cost, Operations, Step through, the Graph's panels) goes to Properties too, as Editor panels.
 * - Messages use `ctx.notify`; menus use `ctx.menu`.
 */
import type { DocumentKind, EditorType, Field, Json, PluginContext, PropertyPanel } from '@chimerikal/plugin-api';
import { DataViz, type Coll, type Viz } from './dataviz.js';
import { Motion } from './motion.js';
import './base.css';
import './motion.css';
import './steps.css';
import './dataviz.css';
import './graph.css';

export const DATA_KIND = 'dataviz.data';

type Args = Record<string, any>;

/**
 * Every change is one of these, with full arguments, and so is one Undo step that says how it was made. The last
 * ones work on the Selection: they run `dataviz.op` with the Selection filled in.
 */
const COMMANDS: { id: string; run(viz: Viz, a: Args): unknown }[] = [
  { id: 'dataviz.op', run: (v, a) => (a.target ? v.exec.op(a.target, a.op, a.args) : v.opOnSelection(String(a.op ?? ''), a.args ?? {})) },
  { id: 'dataviz.load', run: (v, a) => v.exec.load(a.example) },
  { id: 'dataviz.new', run: (v, a) => v.exec.add(a.name, a.value) },
  { id: 'dataviz.schema', run: (v, a) => v.exec.schema(a.graph, a.schema) },
  { id: 'dataviz.graph', run: (v, a) => v.exec.graph(a.graph, a.label ?? 'Edit graph', a.change ?? {}) },
  { id: 'dataviz.replay', run: v => v.replay() },
  { id: 'dataviz.delete', run: v => v.deleteSelected() },
  { id: 'dataviz.sort', run: v => v.opOnSelection('sort') },
  { id: 'dataviz.reverse', run: v => v.opOnSelection('reverse') },
  { id: 'dataviz.convertToSet', run: v => v.opOnSelection('toSet') },
];

/** The open Data Visualizers, the one focused last first. A Command runs in the first that shows its Document. */
const live: { viz: Viz; doc: string }[] = [];
/** Set while an editor runs a Command itself: it runs there, and its result comes back. */
let acting: { viz: Viz; result?: unknown } | undefined;

export interface DataVizState {
  doc?: string;
  lang?: 'py' | 'js';
  speed?: number;
  rep?: string;
  preset?: string;
}

/** Notifications are plain text plus <b> (PLAN §7.5); the prototype wrote small HTML. */
const toNotification = (html: string) =>
  html
    .replace(/<(?!\/?b>)[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

export const dataVisualizer: EditorType<DataVizState> = {
  id: 'data-visualizer',
  create(ctx, initial) {
    const docs = () => ctx.data.documents().filter(d => d.kind === DATA_KIND);
    let doc = docs().find(d => d.id === initial?.doc)?.id ?? docs()[0]?.id;
    let viz: Viz | undefined;
    let focused = false;
    let stop = () => {};
    let toFront = (): unknown => undefined;
    return {
      mount(r) {
        for (const el of Object.values(r)) el.classList.add('dv-scope');
        // This editor's own panels: drawn here, shown in Properties (Editor panels), wherever that Area is.
        const own = document.createElement('div');
        own.className = 'dv-scope dv-panels';
        viz = DataViz.create(
          { main: r.main, header: r.header, toolbar: r.toolbar, sidebar: own },
          {
            // Only what was saved: the prototype's defaults fill in the rest.
            ...Object.fromEntries(Object.entries({ lang: initial?.lang, speed: initial?.speed, preset: initial?.preset, rep: initial?.rep }).filter(([, v]) => v !== undefined)),
            ...(doc ? { state: ctx.data.get(doc) } : {}),
            host: {
              notify: (html, kind) => ctx.notify(toNotification(html), { kind: kind === 'err' ? 'error' : 'info', area: true }),
              commit: (label, state) => doc && ctx.data.change(doc, label, () => state),
              select: id => doc && ctx.data.select(doc, id ? [id] : []),
              undo: () => ctx.commands.run('screen.undo'),
              redo: () => ctx.commands.run('screen.redo'),
              focused: () => focused,
              menu: (anchor, items) => ctx.menu.open(anchor, items),
              run(id, args) {
                const was = acting;
                const now: typeof acting = (acting = { viz: viz! });
                try {
                  ctx.commands.run(id, { doc, ...args });
                  return now.result ?? false;
                } finally {
                  acting = was;
                }
              },
            },
          },
        );
        doc ??= ctx.data.add({ kind: DATA_KIND, name: 'Scratch' }, viz.state);
        ctx.data.show(doc);
        const d = doc;
        // One live element: if two Properties views follow this Document, the one that drew last has it.
        const offPanels = ctx.properties.contribute({
          doc: d,
          mount(el) {
            el.append(own);
            return () => {
              if (own.parentElement === el) own.remove();
            };
          },
        });
        const offData = ctx.data.onChange(e => {
          if (e.type === 'data' && e.doc === d) viz!.fromHost(ctx.data.get(d)!, e.cause, e.label);
          else if (e.type === 'selection' && e.doc === d) viz!.fromHostSel(ctx.data.selection(d).active ?? null);
        });
        viz.fromHostSel(ctx.data.selection(d).active ?? null);
        ctx.area.setTitle(ctx.data.info(d)?.name ?? '');
        const entry = { viz, doc: d };
        live.push(entry);
        toFront = () => live.unshift(...live.splice(live.indexOf(entry), 1));
        stop = () => {
          live.splice(live.indexOf(entry), 1);
          offData();
          offPanels();
        };
      },
      activate() {
        focused = true;
        toFront();
      },
      deactivate() {
        focused = false;
      },
      getState: () => ({ doc, ...(viz ? { lang: viz.options.lang, speed: viz.options.speed, rep: viz.options.rep, preset: viz.options.preset } : {}) }),
      dispose() {
        stop();
        viz?.dispose();
      },
    };
  },
};

// ---- How Properties describes this data ----

type Found =
  | { coll: Coll; ptr: string; path: string; depth: number }
  | { item: Coll['items'][number]; parent: Coll; ptr: string; path: string; depth: number };

const isColl = (v: unknown): v is Coll => !!v && typeof v === 'object' && Array.isArray((v as Coll).items);
const pyLit = (v: unknown) => DataViz.lit(v, 'py');

/** Find a Collection or an Item by its id, with its JSON Pointer and its Path in Python Notation. */
function find(data: Json, id: string): Found | undefined {
  const vars = ((data as { vars?: Coll[] } | null)?.vars ?? []) as Coll[];
  const walk = (c: Coll, ptr: string, path: string, depth: number): Found | undefined => {
    if (c.id === id) return { coll: c, ptr, path, depth };
    for (let i = 0; i < c.items.length; i++) {
      const it = c.items[i]!;
      const sub =
        c.kind === 'dict' ? `${path}[${pyLit(it.k)}]` : c.kind === 'record' ? `${path}.${String(it.k)}` : c.kind === 'set' ? `${pyLit(it.v)} in ${path}` : c.kind === 'linked' ? `${path}.head${'.next'.repeat(i)}.value` : `${path}[${i}]`;
      if (it.id === id) return { item: it, parent: c, ptr: `${ptr}/items/${i}/v`, path: sub, depth };
      if (isColl(it.v)) {
        const f = walk(it.v, `${ptr}/items/${i}/v`, sub, depth + 1);
        if (f) return f;
      }
    }
    return undefined;
  };
  for (let i = 0; i < vars.length; i++) {
    const f = walk(vars[i]!, `/vars/${i}`, vars[i]!.name ?? '?', 0);
    if (f) return f;
  }
  return undefined;
}

const typeOf = (v: unknown) => (isColl(v) ? DataViz.typeName(v, 'py') : DataViz.LANG.py.elType(v));
const sizeOf = (c: Coll) => `${c.items.length} ${c.kind === 'record' ? (c.items.length === 1 ? 'field' : 'fields') : c.items.length === 1 ? 'item' : 'items'}`;

/** An editable Field for a plain value; nested values are shown, not edited. */
function scalarField(v: unknown, ptr: string, label: string): Field {
  if (isColl(v)) return { label, value: `${typeOf(v)} with ${sizeOf(v)}` };
  if (v === null || v === undefined) return { label, value: 'None' };
  return { path: ptr, label, type: typeof v === 'string' ? 'text' : typeof v === 'boolean' ? 'boolean' : 'number' };
}

export const dataKind: DocumentKind = {
  id: DATA_KIND,
  itemName(data, item) {
    const f = find(data, item);
    return f?.path;
  },
  describe(data, item): PropertyPanel[] {
    if (item === undefined) {
      const vars = ((data as { vars?: Coll[] } | null)?.vars ?? []) as Coll[];
      return [{ title: 'Bindings', fields: vars.map(v => ({ label: v.name ?? '?', value: `${typeOf(v)} · ${sizeOf(v)}` })) }];
    }
    const f = find(data, item);
    if (!f) return [];
    if ('coll' in f) {
      const c = f.coll;
      const facts = DataViz.KIND[c.kind]?.facts ?? [];
      return [
        {
          title: 'Collection',
          fields: [
            { label: 'Path', value: f.path },
            { label: 'Type', value: typeOf(c) },
            { label: 'Size', value: sizeOf(c) },
            ...(f.depth ? [{ label: 'Depth', value: f.depth }] : []),
          ],
        },
        { title: 'Rules', fields: facts.map(([a, b]) => ({ label: a, value: b })) },
      ];
    }
    const { item: it, parent } = f;
    const v = it.v;
    // A Tuple can't change and a Set Item can't change in place: their values are shown, not edited.
    const fixed = parent.kind === 'tuple' ? 'tuples can’t be changed' : parent.kind === 'set' ? 'set items can’t change in place' : '';
    const value: Field = { ...scalarField(v, f.ptr, 'Value'), ...(fixed ? { readonly: true } : {}) };
    // An Item holding a Record or a dict (a graph node, a row): its plain fields can be edited here, one by one.
    const inner: PropertyPanel[] =
      isColl(v) && (v.kind === 'record' || v.kind === 'dict')
        ? [{ title: typeOf(v), fields: v.items.map((x, j) => scalarField(x.v, `${f.ptr}/items/${j}/v`, String(x.k))) }]
        : [];
    return [
      {
        title: 'Item',
        fields: [
          { label: 'Path', value: f.path },
          ...(parent.kind === 'dict' ? [{ label: 'Key', value: pyLit(it.k) }] : parent.kind === 'record' ? [{ label: 'Field', value: String(it.k) }] : []),
          value,
          { label: 'Type', value: typeOf(v) + (fixed ? ` (${fixed})` : '') },
          { label: 'Depth', value: f.depth + 1 },
        ],
      },
      ...inner,
    ];
  },
};

// ---- The Plugin (plugin.json declares the rest) ----

export const editors = [dataVisualizer];
export const documentKinds = [dataKind];

const reducedOf = (v: Json) => (v === 'on' ? true : v === 'off' ? false : null);

export function activate(ctx: PluginContext) {
  // The Commands run in the Data Visualizer that shows their Document (`when: open.data-visualizer`).
  const offs = COMMANDS.map(c =>
    ctx.commands.register<Args | undefined>({
      id: c.id,
      run(a) {
        const on = acting;
        const v = on?.viz ?? live.find(l => !a?.doc || l.doc === a.doc)?.viz;
        if (!v) throw new Error('No Data Visualizer shows that Document.');
        const result = c.run(v, a ?? {});
        if (on) on.result = result;
        return result;
      },
    }),
  );
  // Reduced motion is the app's Preference. The Motion kit follows it, and the editor's Motion button sets it.
  const apply = () => Motion.setReduced(reducedOf(ctx.settings.get('app.reducedMotion')));
  apply();
  offs.push(
    ctx.settings.onChange(k => k === 'app.reducedMotion' && apply()),
    Motion.onReduced(on => {
      const want = reducedOf(ctx.settings.get('app.reducedMotion'));
      if ((want ?? Motion.prefersReduced()) !== on) ctx.settings.set('app.reducedMotion', on ? 'on' : 'off');
    }),
  );
  return () => offs.forEach(f => f());
}
