/**
 * The Data Visualizer as an Editor type (docs/DATA-VISUALIZER.md, phase DV2). The drawing, animation and
 * Operations are the DV1 prototype's code (dataviz.js, graph.js, motion.js, steps.js), ported to ES modules.
 * This file connects it to the framework:
 *
 * - The data is a **Document** of kind `dataviz.data`, outside the editor: two Areas can show the same one, and
 *   closing an Area loses nothing. Every Operation is one change to it, so one Undo step in the app's history.
 *   Its file is code (code.ts): Python, JSON or JavaScript, which the Text Editor shows and edits as text.
 * - Undo and Redo are the app's (Ctrl+Z anywhere, or the Undo History editor). Replay plays this Document's
 *   Operations again without changing it.
 * - The **Selection** is the Document's, shared with Properties and any other editor.
 * - There is no sidebar: an Area shows one thing. The Document kind describes Items as Fields, which the
 *   Properties editor shows and edits (an edit there animates here). What is about this editor's view (Stored as,
 *   Code, Cost, Operations, Step through, the Graph's panels) goes to Properties too, as Editor panels.
 * - Messages use `ctx.notify`; menus use `ctx.menu`.
 */
import type { OutlineItem, DocumentKind, EditorType, Field, Json, PluginContext, PropertyPanel } from '@chimerikal/plugin-api';
import { LANGS, isCode, isColl, langOf, placeOf, read, reordered, settle, translated, usedElsewhere, type Coll, type Data, type Lang } from './code';
import { DataViz, type Viz } from './dataviz.js';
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
  // `{ name, value }` makes one Collection; `{ vars: [{ name, value }, …] }` makes several as one step (New › Graph).
  { id: 'dataviz.new', run: (v, a) => v.exec.add(Array.isArray(a.vars) ? a.vars : [{ name: a.name, value: a.value }]) },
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
  /** `null`: none, because the one shown was deleted. */
  doc?: string | null;
  speed?: number;
  rep?: string;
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

/** A Document's data. Its kind's `settle` has seen to it that it is all there. */
const dataOf = (data: Json | undefined) => data as unknown as Data;
/** What the drawing works on: the values, the cards that are open and the Graph settings. */
const stateOf = (d: Data): Json => ({ vars: d.vars, pins: d.pins, schemas: d.beside?.schemas ?? {} }) as unknown as Json;
const equal = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every(k => equal(x[k], y[k]));
};
/** What of a file cannot be shown, in words. */
export function problemOf(d: Data): string | undefined {
  const { problem } = read(d.text, d.lang);
  if (problem) return `Line ${problem.line}: ${problem.message}. ${d.vars.length ? 'What could be read is shown' : 'Nothing of it can be shown'} until that is put right in a Text Editor.`;
  return d.vars.length || !d.text.trim() ? undefined : `Nothing in this file is data to show: no list, dict or other collection is given a name in it. A Text Editor shows its text.`;
}

export const dataVisualizer: EditorType<DataVizState> = {
  id: 'data-visualizer',
  create(ctx, initial) {
    let doc = ctx.data.initial(DATA_KIND, initial?.doc);
    let viz: Viz | undefined;
    let options: Pick<DataVizState, 'speed' | 'rep'> = { speed: initial?.speed, rep: initial?.rep };
    let focused = false;
    let regions: Record<string, HTMLElement | undefined> = {};
    let stopDoc = () => {};
    let stopSelector = () => {};
    let entry: { viz: Viz; doc: string } | undefined;

    /** Show one Document: a fresh viz in fresh elements, so nothing of the last one's listeners stays behind. */
    function showDoc(next: string | undefined) {
      stopDoc();
      doc = next;
      ctx.data.show(doc);
      // The selector in the header names the Document; without a header the Area's title does.
      ctx.area.setTitle(doc && !regions.header ? (ctx.data.info(doc)?.name ?? '') : '');
      const part = (region: HTMLElement | undefined, cls: string) => {
        if (!region) return undefined;
        const el = document.createElement('div');
        el.className = cls;
        region.append(el);
        return el;
      };
      // Nothing to show: the selector says so in the main Region, with New and the templates.
      if (!doc) return void (stopDoc = () => {});
      const main = part(regions.main, 'dv-part-main')!;
      const header = part(regions.header, 'dv-part');
      const toolbar = part(regions.toolbar, 'dv-part');
      // This editor's own panels: drawn here, shown in Properties (Editor panels), wherever that Area is.
      const own = document.createElement('div');
      own.className = 'dv-scope dv-panels';
      const d: string = doc;
      const now = () => dataOf(ctx.data.get(d));
      const v = DataViz.create(
        { main, ...(header ? { header } : {}), ...(toolbar ? { toolbar } : {}), sidebar: own },
        {
          // Only what was saved: the prototype's defaults fill in the rest.
          ...Object.fromEntries(Object.entries(options).filter(([, x]) => x !== undefined)),
          state: stateOf(now()),
          lang: now().lang,
          host: {
            notify: (html, kind) => ctx.notify(toNotification(html), { kind: kind === 'err' ? 'error' : 'info', area: true }),
            commit(label, state) {
              const { vars, pins, schemas } = state as unknown as Data & { schemas: Record<string, Json> };
              try {
                ctx.data.change(d, label, (data: Data) => {
                  const { beside: _, ...rest } = data;
                  return { ...rest, vars, pins, ...(Object.keys(schemas).length ? { beside: { schemas } } : {}) };
                });
              } catch (e) {
                return { no: `That was not done: ${e instanceof Error ? e.message : String(e)}.` };
              }
              const got = stateOf(now());
              return { state: got, same: equal(got, state) };
            },
            language: () => langOf(ctx.data.info(d)?.name ?? ''),
            languages: Object.fromEntries(Object.entries(LANGS).map(([l, x]) => [l, x.title])) as Record<Lang, string>,
            setLanguage: language => void ctx.commands.run('dataviz.language', { doc: d, language }),
            problem: () => (ctx.data.info(d) ? problemOf(now()) : undefined),
            uses: name => usedElsewhere(now(), name),
            stuck: names => {
              const { text, lang } = now(), r = lang === 'json' ? undefined : reordered(text, lang, names);
              return r && 'stuck' in r ? r.stuck : undefined;
            },
            select: id => ctx.data.select(d, id ? [id] : []),
            undo: () => ctx.commands.run('screen.undo'),
            redo: () => ctx.commands.run('screen.redo'),
            focused: () => focused,
            menu: (anchor, items) => ctx.menu.open(anchor, items),
            run(id, args) {
              const was = acting;
              const call: typeof acting = (acting = { viz: v });
              try {
                ctx.commands.run(id, { doc: d, ...args });
                return call.result ?? false;
              } finally {
                acting = was;
              }
            },
          },
        },
      );
      viz = v;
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
      let lang = now().lang;
      const offData = ctx.data.onChange(e => {
        if (e.type === 'data' && e.doc === d) {
          v.fromHost(stateOf(now()), e.cause, e.label);
          if (now().lang !== lang) v.setLang((lang = now().lang));
        } else if (e.type === 'selection' && e.doc === d) v.fromHostSel(ctx.data.selection(d).active ?? null);
        else if (e.type === 'documents' && ctx.data.info(d) && !regions.header) ctx.area.setTitle(ctx.data.info(d)!.name);
      });
      v.fromHostSel(ctx.data.selection(d).active ?? null);
      entry = { viz: v, doc: d };
      const mine = entry;
      // A new viz in the Area the user is in goes first, as the old one was.
      if (focused) live.unshift(mine);
      else live.push(mine);
      stopDoc = () => {
        options = { speed: v.options.speed, rep: v.options.rep };
        live.splice(live.indexOf(mine), 1);
        offData();
        offPanels();
        v.dispose();
        own.remove();
        for (const el of [main, header, toolbar]) el?.remove();
        if (viz === v) viz = undefined;
      };
    }

    return {
      mount(r) {
        for (const el of Object.values(r)) el.classList.add('dv-scope');
        regions = r;
        const sel = document.createElement('div');
        sel.className = 'dv-docsel';
        r.header?.append(sel);
        showDoc(doc);
        stopSelector = r.header ? ctx.data.selector(sel, { kind: DATA_KIND, pick: showDoc, empty: r.main }) : () => {};
      },
      activate() {
        focused = true;
        if (entry && live.includes(entry)) live.unshift(...live.splice(live.indexOf(entry), 1));
      },
      deactivate() {
        focused = false;
      },
      getState: () => ({ doc: doc ?? null, ...(viz ? { speed: viz.options.speed, rep: viz.options.rep } : Object.fromEntries(Object.entries(options).filter(([, x]) => x !== undefined))) }),
      dispose() {
        stopDoc();
        stopSelector();
      },
    };
  },
};

// ---- How Properties describes this data ----

type Found =
  | { coll: Coll; ptr: string; path: string; depth: number }
  | { item: Coll['items'][number]; parent: Coll; ptr: string; path: string; depth: number };

const varsOf = (data: Json): Coll[] => (data as { vars?: Coll[] } | null)?.vars ?? [];
/** What the Document is written in: its values and types are named in that. Paths are as Python has them, where `[…]` is for all. */
const langIn = (data: Json): Lang => dataOf(data)?.lang ?? 'py';

/** Find a Collection or an Item by its id, with its JSON Pointer and its Path. */
function find(data: Json, id: string): Found | undefined {
  const vars = varsOf(data), l = langIn(data);
  const pyLit = (v: unknown) => DataViz.lit(v, l);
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

const typeOf = (v: unknown, l: Lang) => (isColl(v) ? DataViz.typeName(v, l) : DataViz.LANG[l].elType(v));
const sizeOf = (c: Coll) => `${c.items.length} ${c.kind === 'record' ? (c.items.length === 1 ? 'field' : 'fields') : c.items.length === 1 ? 'item' : 'items'}`;

/** An editable Field for a plain value; nested values are shown, not edited. */
function scalarField(v: unknown, ptr: string, label: string, l: Lang): Field {
  if (isColl(v)) return { label, value: `${typeOf(v, l)} with ${sizeOf(v)}` };
  if (isCode(v) || v === null || v === undefined) return { label, value: DataViz.lit(v, l) };
  return { path: ptr, label, type: typeof v === 'string' ? 'text' : typeof v === 'boolean' ? 'boolean' : 'number' };
}

/** The Bindings and what they hold, for the Outliner: each Item by its Path. */
function outline(data: Json): OutlineItem[] {
  const vars = varsOf(data), l = langIn(data);
  const pyLit = (v: unknown) => DataViz.lit(v, l);
  const walk = (c: Coll, path: string, depth: number): OutlineItem[] =>
    c.items.slice(0, 200).map((it, i) => {
      const sub = c.kind === 'dict' ? `[${pyLit(it.k)}]` : c.kind === 'record' ? `.${String(it.k)}` : c.kind === 'set' ? pyLit(it.v) : `[${i}]`;
      const kids = isColl(it.v) && depth < 6 ? walk(it.v, path + sub, depth + 1) : [];
      const name = isColl(it.v) || c.kind === 'set' ? sub : `${sub} = ${pyLit(it.v)}`;
      return { id: it.id, name: name.length > 48 ? `${name.slice(0, 47)}…` : name, type: typeOf(it.v, l), ...(kids.length ? { children: kids } : {}) };
    });
  return vars.map(v => {
    const kids = walk(v, v.name ?? '?', 0);
    return { id: v.id, name: v.name ?? '?', type: typeOf(v, l), ...(kids.length ? { children: kids } : {}) };
  });
}

export const dataKind: DocumentKind = {
  id: DATA_KIND,
  create: () => ({ text: '' }),
  settle,
  place: (data, item) => placeOf(dataOf(data), item),
  items: outline,
  itemName(data, item) {
    const f = find(data, item);
    return f?.path;
  },
  describe(data, item): PropertyPanel[] {
    const l = langIn(data);
    const pyLit = (v: unknown) => DataViz.lit(v, l);
    if (item === undefined) {
      const d = dataOf(data), problem = problemOf(d);
      return [
        { title: 'File', fields: [{ label: 'Written in', value: LANGS[l].title }, { label: 'Lines', value: d.text.split(/\r\n?|\n/).length }, ...(problem ? [{ label: 'Not shown', value: problem }] : [])] },
        { title: 'Collections', fields: varsOf(data).map(v => ({ label: v.name ?? '?', value: `${typeOf(v, l)} · ${sizeOf(v)}` })) },
      ];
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
            f.depth ? { label: 'Path', value: f.path } : { path: `${f.ptr}/name`, label: 'Name', type: 'text' },
            { label: 'Type', value: typeOf(c, l) },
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
    const value: Field = { ...scalarField(v, f.ptr, 'Value', l), ...(fixed ? { readonly: true } : {}) };
    // An Item holding a Record or a dict (a graph node, a row): its plain fields can be edited here, one by one.
    const inner: PropertyPanel[] =
      isColl(v) && (v.kind === 'record' || v.kind === 'dict')
        ? [{ title: typeOf(v, l), fields: v.items.map((x, j) => scalarField(x.v, `${f.ptr}/items/${j}/v`, String(x.k), l)) }]
        : [];
    return [
      {
        title: 'Item',
        fields: [
          { label: 'Path', value: f.path },
          ...(parent.kind !== 'dict' && parent.kind !== 'record' ? []
            : typeof it.k === 'string' && !parent.type ? [{ path: f.ptr.replace(/v$/, 'k'), label: parent.kind === 'dict' ? 'Key' : 'Field', type: 'text' } satisfies Field]
            : [{ label: parent.kind === 'dict' ? 'Key' : 'Field', value: parent.kind === 'dict' ? pyLit(it.k) : String(it.k) }]),
          value,
          { label: 'Type', value: typeOf(v, l) + (fixed ? ` (${fixed})` : '') },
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
  // The same values written in another language. It needs no editor: it changes the Document, and its name with it.
  offs.push(
    ctx.commands.register<{ doc?: string; language: Lang }>({
      id: 'dataviz.language',
      run(a) {
        const doc = a?.doc ?? live[0]?.doc, info = doc && ctx.data.info(doc);
        if (!info || info.kind !== DATA_KIND) throw new Error('No Data Document is open.');
        const to = LANGS[a.language];
        if (!to) throw new Error(`Data is written in ${Object.values(LANGS).map(l => l.title).join(', ')}, not in “${String(a.language)}”.`);
        ctx.data.flush(doc);
        const d = dataOf(ctx.data.get(doc));
        if (d.lang === a.language) return;
        const { problem } = read(d.text, d.lang);
        // What cannot be read would be gone.
        if (problem) return ctx.notify(`“${info.name}” was not changed. Line ${problem.line}: ${problem.message}.`, { kind: 'error' });
        const { data, lost } = translated(d, a.language);
        const ending = LANGS[langOf(info.name)].ending;
        const name = (info.name.toLowerCase().endsWith(ending) ? info.name.slice(0, -ending.length) : info.name) + to.ending;
        ctx.data.convert(doc, DATA_KIND, data as unknown as Json, `Change to ${to.title}`, name);
        if (lost.length) ctx.notify(`Not carried over to ${to.title}: ${lost.join('; ')}. Undo brings it back.`);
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
