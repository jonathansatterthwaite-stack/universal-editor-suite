/**
 * The Data Visualizer as an Editor type (docs/DATA-VISUALIZER.md, phase DV2). The drawing, animation and
 * Operations are the DV1 prototype's code (dataviz.js, graph.js, motion.js, steps.js), ported to ES modules.
 * This file connects it to the framework:
 *
 * - The data is a **Document** of kind `dataviz.data`, outside the editor: two Areas can show the same one, and
 *   closing an Area loses nothing. Every Operation is one change to it, so one Undo step in the app's history.
 * - Undo and Redo are the app's (Ctrl+Z anywhere, or the timeline). The Operation timeline follows them.
 * - The **Selection** is the Document's, shared with Properties and any other editor.
 * - The Item panel is gone from the sidebar: the Document kind describes Items as Fields, so the same panels
 *   show here (through `ctx.properties`) and in the Properties editor, and editing a value there animates here.
 * - Messages use `ctx.notify`; menus use `ctx.menu`.
 */
import type { DocumentKind, EditorType, Field, Json, PropertyPanel } from '@blgui/plugin-api';
import { DataViz, type Coll, type Viz } from './dataviz.js';
import './base.css';
import './motion.css';
import './steps.css';
import './dataviz.css';
import './graph.css';

export const DATA_KIND = 'dataviz.data';

/** Commands on the Selection. Each is an Operation, so one Undo step; menus, keys and Command search can run them. */
const COMMANDS: { id: string; title: string; run(viz: Viz, args?: Record<string, unknown>): unknown }[] = [
  { id: 'dataviz.op', title: 'Data: Run Operation', run: (v, a) => v.opOnSelection(String(a?.op ?? ''), (a?.args as Record<string, unknown>) ?? {}) },
  { id: 'dataviz.delete', title: 'Data: Delete Selected Item', run: v => v.deleteSelected() },
  { id: 'dataviz.sort', title: 'Data: Sort', run: v => v.opOnSelection('sort') },
  { id: 'dataviz.reverse', title: 'Data: Reverse', run: v => v.opOnSelection('reverse') },
  { id: 'dataviz.convertToSet', title: 'Data: Convert to Set', run: v => v.opOnSelection('toSet') },
];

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
  title: 'Data Visualizer',
  regions: [{ id: 'header' }, { id: 'toolbar', size: 38 }, { id: 'sidebar', size: 272 }, { id: 'footer' }],
  minSize: { w: 560, h: 280 },
  create(ctx, initial) {
    const docs = () => ctx.data.documents().filter(d => d.kind === DATA_KIND);
    let doc = docs().find(d => d.id === initial?.doc)?.id ?? docs()[0]?.id;
    let viz: Viz | undefined;
    let focused = false;
    let stop = () => {};
    let offCommands = () => {};
    return {
      mount(r) {
        for (const el of Object.values(r)) el.classList.add('dv-scope');
        // The sidebar: the Item's Fields (drawn by the host, like Properties), then this editor's own panels.
        const props = document.createElement('div');
        props.className = 'dv-props';
        const own = document.createElement('div');
        r.sidebar?.append(props, own);
        viz = DataViz.create(
          { main: r.main, header: r.header, toolbar: r.toolbar, sidebar: own, footer: r.footer },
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
            },
          },
        );
        doc ??= ctx.data.add({ kind: DATA_KIND, name: 'Scratch' }, viz.state);
        ctx.data.show(doc);
        const d = doc;
        const offProps = ctx.properties.mount(props, { doc: d, selection: true });
        const offData = ctx.data.onChange(e => {
          if (e.type === 'data' && e.doc === d) viz!.fromHost(ctx.data.get(d)!, e.cause, e.label);
          else if (e.type === 'selection' && e.doc === d) viz!.fromHostSel(ctx.data.selection(d).active ?? null);
        });
        viz.fromHostSel(ctx.data.selection(d).active ?? null);
        ctx.area.setTitle(ctx.data.info(d)?.name ?? '');
        stop = () => {
          offData();
          offProps();
        };
      },
      // The focused Data Visualizer owns the dataviz.* Commands (a later registration replaces an earlier one).
      activate() {
        focused = true;
        offCommands();
        const offs = COMMANDS.map(c =>
          ctx.commands.register<Record<string, unknown> | undefined>({ id: c.id, title: c.title, when: 'editor == data-visualizer', run: a => viz && c.run(viz, a) }),
        );
        offCommands = () => offs.forEach(f => f());
      },
      deactivate() {
        focused = false;
        offCommands();
        offCommands = () => {};
      },
      getState: () => ({ doc, ...(viz ? { lang: viz.options.lang, speed: viz.options.speed, rep: viz.options.rep, preset: viz.options.preset } : {}) }),
      dispose() {
        offCommands();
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
  title: 'Data',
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

export default dataVisualizer;
