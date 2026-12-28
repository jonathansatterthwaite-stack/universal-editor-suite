/* Data Visualizer prototype (DV1 + nesting). See docs/DATA-VISUALIZER.md.
 *
 *   const viz = DataViz.create({ main, sidebar?, toolbar?, header? }, options);
 *
 * Model: a Collection is { id, kind, items, name?, type? }. An Item is { id, v } or { id, k, v },
 * and its value v is either a scalar or another Collection (nesting, to any depth).
 * Every Item has a stable id. render() rebuilds the DOM from state; play() matches old and new
 * elements by data-key and animates the difference (FLIP + Web Animations API), across levels.
 */
import { Motion } from './motion.js';
import { Steps } from './steps.js';
import { GraphView } from './graph.js';
import { track } from './drag.js';
import { isCode, nameFor, readValue } from './code';
import { applyLook, lookChanges } from './look';
import { keepFolds, morph, panel } from './panel';
import { numberFields, plotView } from './plot';


  let UID = 0, INST = 0;
  // Ids must stay unique across sessions once Documents are saved, so each session gets its own prefix.
  const SESSION = Math.random().toString(36).slice(2, 6);
  const uid = () => 'i' + SESSION + (++UID).toString(36);
  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Easing, effects, reduced motion and Notify come from the shared motion kit (shared/motion.js).
  const { EASE, EASE_OUT } = Motion;
  const isColl = v => !!v && typeof v === 'object' && Array.isArray(v.items);
  const keyOf = v => isCode(v) ? 'x:' + v.$code : isColl(v) ? 'c:' + v.id : typeof v + ':' + v;

  // ---------- Notation ----------
  const quoted = (s, q) => q + s.replace(/\\/g, '\\\\').split(q).join(`\\${q}`).replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t') + q;
  const LANG = {
    py: {
      label: 'Python', nul: 'None',
      type: { list: 'list', tuple: 'tuple', set: 'set', dict: 'dict', linked: 'LinkedList', record: 'dataclass' },
      open: { list: '[', tuple: '(', set: '{' }, close: { list: ']', tuple: ')', set: '}' },
      str: s => quoted(s, s.includes("'") && !s.includes('"') ? '"' : "'"), elType: v => isCode(v) ? 'code' : v === null ? 'None' : typeof v === 'string' ? 'str' : typeof v === 'boolean' ? 'bool' : Number.isInteger(v) ? 'int' : 'float',
    },
    js: {
      label: 'JavaScript', nul: 'null',
      type: { list: 'Array', tuple: 'frozen Array', set: 'Set', dict: 'Map', linked: 'LinkedList', record: 'object' },
      open: { list: '[', tuple: '[', set: '{' }, close: { list: ']', tuple: ']', set: '}' },
      str: s => quoted(s, '"'), elType: v => isCode(v) ? 'code' : v === null ? 'null' : typeof v === 'string' ? 'string' : typeof v === 'boolean' ? 'boolean' : 'number',
    },
  };
  // JSON in its own words. It has lists and dicts only, and no code of its own: a Code echo is Python.
  LANG.json = { ...LANG.js, label: 'JSON', type: { ...LANG.py.type, list: 'array', dict: 'object' }, elType: v => isColl(v) ? 'object' : v === null ? 'null' : typeof v };
  const codeLang = l => l === 'js' ? 'js' : 'py';
  const typeName = (c, l) => c.kind === 'record' ? (c.type || LANG[l].type.record) : LANG[l].type[c.kind];

  // A Value written as code in a Notation; nested Collections are written as literals, up to `cap` levels deep.
  function lit(v, l, depth = 0, cap = 2) {
    if (v === null || v === undefined) return LANG[l].nul;
    if (isCode(v)) return v.$code;
    if (!isColl(v)) return typeof v === 'string' ? LANG[l].str(v) : typeof v === 'boolean' ? (l === 'py' ? (v ? 'True' : 'False') : String(v)) : String(v);
    if (depth > cap) return l === 'py' ? '...' : '/* … */';
    const sub = x => lit(x, l, depth + 1, cap);
    if (l === 'json') return v.kind === 'dict' || v.kind === 'record' ? `{${v.items.map(it => `${sub(String(it.k))}: ${sub(it.v)}`).join(', ')}}` : `[${v.items.map(it => sub(it.v)).join(', ')}]`;
    const xs = v.items.map(it => sub(it.v)).join(', ');
    const kv = sep => v.items.map(it => `${sub(it.k)}${sep}${sub(it.v)}`).join(', ');
    switch (v.kind) {
      case 'list': return `[${xs}]`;
      case 'tuple': return l === 'py' ? `(${xs}${v.items.length === 1 ? ',' : ''})` : `Object.freeze([${xs}])`;
      case 'set': return l === 'py' ? (v.items.length ? `{${xs}}` : 'set()') : `new Set([${xs}])`;
      case 'dict': return l === 'py' ? `{${kv(': ')}}` : `new Map([${v.items.map(it => `[${lit(it.k, l)}, ${sub(it.v)}]`).join(', ')}])`;
      case 'record': return l === 'py' ? `${v.type || 'Record'}(${v.items.map(it => `${it.k}=${sub(it.v)}`).join(', ')})` : `{ ${v.items.map(it => `${it.k}: ${sub(it.v)}`).join(', ')} }`;
      case 'linked': return `${l === 'py' ? '' : 'new '}LinkedList(${xs})`;
    }
  }
  // ---------- What each Collection kind is ----------
  const KIND = {
    list: {
      caption: 'Ordered · indexed from 0 · duplicates allowed',
      facts: [['Ordered', 'yes'], ['Duplicates', 'allowed'], ['Mutable', 'yes'], ['Access', 'by index']],
      cost: [['Read by index', 'O(1)'], ['Append', 'O(1)*'], ['Insert / remove at i', 'O(n)'], ['Search', 'O(n)']],
    },
    tuple: {
      caption: 'Ordered · fixed length · can’t be changed',
      facts: [['Ordered', 'yes'], ['Duplicates', 'allowed'], ['Mutable', 'no'], ['Access', 'by index']],
      cost: [['Read by index', 'O(1)'], ['Search', 'O(n)'], ['Change', 'not allowed']],
    },
    set: {
      caption: 'No order · no duplicates',
      facts: [['Ordered', 'no'], ['Duplicates', 'never'], ['Mutable', 'yes'], ['Access', 'by membership']],
      cost: [['Add / remove', 'O(1) avg'], ['Contains?', 'O(1) avg'], ['Read by index', 'not supported']],
    },
    dict: {
      caption: 'Unique keys · insertion order kept',
      facts: [['Ordered', 'insertion order'], ['Duplicates', 'keys unique'], ['Mutable', 'yes'], ['Access', 'by key']],
      cost: [['Get / set by key', 'O(1) avg'], ['Delete key', 'O(1) avg'], ['Find a value', 'O(n)']],
    },
    record: {
      caption: 'Fixed fields · read and write by name',
      facts: [['Ordered', 'field order'], ['Duplicates', 'field names unique'], ['Mutable', 'values only'], ['Access', 'by field name']],
      cost: [['Read / write a field', 'O(1)'], ['Add a field', 'not allowed']],
    },
    linked: {
      caption: 'Each node points to the next',
      facts: [['Ordered', 'yes'], ['Duplicates', 'allowed'], ['Mutable', 'yes'], ['Access', 'walk from head']],
      cost: [['Insert after a node', 'O(1)'], ['Remove after a node', 'O(1)'], ['Read by position', 'O(n)']],
    },
  };
  const NEGATIVE = /^(no|never|not)/;

  const OPS = {
    list: [['append', 'Append'], ['insert', 'Insert at index'], ['removeAt', 'Remove at index'], ['pop', 'Pop last'],
      ['setAt', 'Set at index'], ['reverse', 'Reverse'], ['sort', 'Sort'], ['toSet', 'Convert to set']],
    tuple: [['tupleSet', 'Change item'], ['tupleNew', 'New tuple + value']],
    set: [['add', 'Add'], ['discard', 'Remove'], ['has', 'Contains?']],
    dict: [['put', 'Set key'], ['get', 'Look up key'], ['del', 'Delete key']],
    record: [['setField', 'Set field'], ['addField', 'Add new field']],
    linked: [['insertAfter', 'Insert after node'], ['llRemove', 'Remove value']],
  };
  const FIELDS = { list: ['value', 'index'], tuple: ['value', 'index'], set: ['value'], dict: ['key', 'value'], record: ['key', 'value'], linked: ['value', 'after'] };
  const FIELD_LABEL = { value: 'Value', index: 'Index', key: 'Key', after: 'After node' };

  // ---------- Icons ----------
  const svg = (p, s = 14) => `<svg class="ic" viewBox="0 0 16 16" width="${s}" height="${s}">${p}</svg>`;
  const ICON = {
    plus: svg('<path d="M8 3.5v9M3.5 8h9"/>', 12),
    close: svg('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>', 12),
    lock: svg('<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/>', 12),
    chev: svg('<path d="M4 6l4 4 4-4"/>', 11),
    right: svg('<path d="M6 4l4 4-4 4"/>', 10),
    down: svg('<path d="M4 6l4 4 4-4"/>', 10),
    pin: svg('<path d="M9.5 2.5h4v4M13.5 2.5L8 8M6.5 3.5h-3v9h9v-3"/>', 12),
    up: svg('<path d="M8 13V3M4 7l4-4 4 4"/>', 12),
    select: svg('<path d="M4 2.5l8 5.5-3.5.8 2 3.7-1.6.9-2-3.7L4 12z"/>', 16),
    insert: svg('<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M8 5v6M5 8h6"/>', 16),
    trash: svg('<path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 9h5.6l.7-9"/>', 16),
    bin: svg('<path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.7 9h5.6l.7-9"/>', 13),
    newcol: svg('<path d="M8 2l6 3-6 3-6-3zM2 8l6 3 3-1.5"/><path d="M12.5 9.5v4M10.5 11.5h4"/>', 16),
    undo: svg('<path d="M5.5 4L2.5 7l3 3"/><path d="M2.5 7h7a3.5 3.5 0 010 7H7"/>', 13),
    redo: svg('<path d="M10.5 4l3 3-3 3"/><path d="M13.5 7h-7a3.5 3.5 0 000 7H9"/>', 13),
    play: svg('<path d="M5 3.5l8 4.5-8 4.5z" fill="currentColor"/>', 12),
  };

  const POOL = { num: [42, 9, 14, 21, 36, 50, 3, 63, 28], word: ['teal', 'gold', 'pink', 'gray', 'navy', 'lime'], key: ['dee', 'eli', 'fay', 'gus', 'hal', 'ivy'], node: ['C', 'E', 'F', 'G', 'H', 'K'] };

  // ---------- Building Values ----------
  // Plain JS → model. Arrays become lists, objects become dicts, unless tagged:
  //   { $tuple: [...] }, { $set: [...] }, { $linked: [...] }, { $record: 'Type', ...fields }.
  function fromJS(x, kindHint) {
    if (x === null || typeof x !== 'object') return x;
    if (isColl(x) || isCode(x)) return x;
    if (Array.isArray(x)) return { id: uid(), kind: kindHint || 'list', items: x.map(v => ({ id: uid(), v: fromJS(v) })) };
    if ('$tuple' in x) return fromJS(x.$tuple, 'tuple');
    if ('$set' in x) return fromJS(x.$set, 'set');
    if ('$linked' in x) return fromJS(x.$linked, 'linked');
    if ('$dict' in x) return { id: uid(), kind: 'dict', items: x.$dict.map(([k, v]) => ({ id: uid(), k: fromJS(k), v: fromJS(v) })) };
    if ('$record' in x) {
      const { $record, ...fields } = x;
      return { id: uid(), kind: 'record', type: $record, items: Object.entries(fields).map(([k, v]) => ({ id: uid(), k, v: fromJS(v) })) };
    }
    return { id: uid(), kind: 'dict', items: Object.entries(x).map(([k, v]) => ({ id: uid(), k, v: fromJS(v) })) };
  }
  // The other way: a Value as plain data that fromJS() reads back, for the arguments of a Command.
  function toArg(v) {
    if (!isColl(v)) return v;
    const vals = () => v.items.map(it => toArg(it.v)), fields = () => Object.fromEntries(v.items.map(it => [it.k, toArg(it.v)]));
    switch (v.kind) {
      case 'list': return vals();
      case 'record': return { $record: v.type || '', ...fields() };
      case 'dict': return v.items.every(it => typeof it.k === 'string' && it.k[0] !== '$') && !v.items.some(it => it.k === 'items')
        ? fields() : { $dict: v.items.map(it => [toArg(it.k), toArg(it.v)]) };
      default: return { [`$${v.kind}`]: vals() };   // $tuple, $set, $linked
    }
  }
  // What each Operation reads, so a recorded call has only the arguments that matter.
  const OP_ARGS = {
    append: ['value'], insert: ['index', 'value'], removeAt: ['index'], pop: [], setAt: ['index', 'value'], reverse: [], sort: ['algorithm'], move: ['from', 'to'],
    sortSteps: ['algorithm'], toSet: [], tupleSet: ['index', 'value'], tupleNew: ['value'], add: ['value'], discard: ['value'], replace: ['value', 'with'], has: ['value'],
    put: ['key', 'value'], del: ['key'], get: ['key'], setField: ['key', 'value'], addField: ['key', 'value'], update: ['values'],
    insertAfter: ['value', 'after'], llRemove: ['value'], llSet: ['index', 'value'], find: ['value'], drop: [], rename: ['to'], place: ['to'], rekey: ['key', 'to'], pin: [], unpin: [],
  };
  const callArgs = (op, a) => Object.fromEntries((OP_ARGS[op] || Object.keys(a)).filter(k => a[k] !== undefined && a[k] !== '').map(k => [k, toArg(a[k])]));
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  // What a graph gesture changed, as the smallest plain description; patchSnap() applies it again.
  function diffSnap(was, now) {
    const out = {}, put = (k, v) => { if (Array.isArray(v) ? v.length : Object.keys(v).length) out[k] = v; };
    const rec = (a, b) => ({ set: Object.fromEntries(Object.entries(b).filter(([k, v]) => !(k in a) || !same(a[k], v))), unset: Object.keys(a).filter(k => !(k in b)) });
    const part = (name, a, b) => {
      const set = {}, unset = {};
      Object.entries(b).forEach(([id, r]) => { const c = rec(a[id] || {}, r); if (!a[id] || Object.keys(c.set).length) set[id] = c.set; if (c.unset.length) unset[id] = c.unset; });
      put(`${name}`, set); put(`${name}Unset`, unset); put(`${name}Removed`, Object.keys(a).filter(id => !(id in b)));
    };
    const byId = conns => Object.fromEntries(conns.map(c => [c.id, c.rec]));
    put('look', lookChanges(was.schema, now.schema));
    part('nodes', was.nodes, now.nodes);
    part('connections', byId(was.conns), byId(now.conns));
    put('progress', now.progress.filter(k => !was.progress.includes(k)));
    put('progressRemoved', was.progress.filter(k => !now.progress.includes(k)));
    return out;
  }
  function patchSnap(was, c) {
    const part = (name, recs) => {
      const r = Object.assign({}, recs);
      (c[`${name}Removed`] || []).forEach(id => { delete r[id]; });
      Object.entries(c[`${name}Unset`] || {}).forEach(([id, ks]) => { if (r[id]) { r[id] = Object.assign({}, r[id]); ks.forEach(k => { delete r[id][k]; }); } });
      Object.entries(c[name] || {}).forEach(([id, set]) => { r[id] = Object.assign({}, r[id], set); });
      return r;
    };
    const conns = part('connections', Object.fromEntries(was.conns.map(x => [x.id, x.rec])));
    const gone = c.progressRemoved || [], more = (c.progress || []).filter(k => !was.progress.includes(k));
    return { schema: applyLook(c.schema || was.schema, c.look || []), nodes: part('nodes', was.nodes), conns: Object.entries(conns).map(([id, rec]) => ({ id, rec })), progress: was.progress.filter(k => !gone.includes(k)).concat(more) };
  }
  function mk(name, kind, vals) {
    let c;
    if (kind === 'dict') c = { id: uid(), kind, items: vals.map(([k, v]) => ({ id: uid(), k, v: fromJS(v) })) };
    else if (kind === 'record') c = fromJS(vals);
    else c = fromJS(vals, kind);
    return Object.assign(c, { name });
  }

  const pairKey = s => s.bind.nodes + '|' + s.bind.connections;

  const cmp = (a, b) => {
    const ta = isColl(a.v) ? 2 : typeof a.v === 'number' ? 0 : 1, tb = isColl(b.v) ? 2 : typeof b.v === 'number' ? 0 : 1;
    if (ta !== tb) return ta - tb;
    if (ta === 0) return a.v - b.v;
    if (ta === 1) return String(a.v).localeCompare(b.v);
    return a.v.items.length - b.v.items.length;
  };

  // =====================================================================
  function create(R, opts = {}) {
    const id = ++INST;
    const o = Object.assign({
      lang: 'py', speed: 1, compact: false,
    }, opts);
    // Reduced motion is the app-wide Preference (shared/motion.js). A page may pin it with opts.reduced
    // (the mockups do, to render frames); the header button clears the pin and sets the Preference.
    let pinnedReduced = opts.reduced;
    const reduced = () => pinnedReduced === undefined ? Motion.reduced() : pinnedReduced;
    // State is the data: Bindings, opened cards, and any Graph schemas (they travel with the data, so Undo covers them).
    // Example data lives in plugins/examples as Document files; a page may still pass its own `vars`.
    const json = () => !!host && host.language() === 'json';   // which has only lists and dicts
    const initial = () => ({ vars: (opts.vars || []).map(s => mk(s.name, s.kind, s.values)), pins: [], schemas: {} });
    // In the app, `opts.host` connects this editor to the framework: the data is a Document (opts.state),
    // every Operation is a change to it (one Undo step), the Selection is shared, and messages use ctx.notify.
    const host = opts.host || null;
    let S = opts.state ? clone(opts.state) : initial();
    let sel = null, tool = 'select', busy = false, lastCode = null;
    // The Selection the host was last told. None at first: one made before this opened stays.
    let writing = false, pushedSel = null;
    // In the app, every change is a Command with full arguments (host.run), which comes back through exec(): what
    // the Undo History shows is the call that really ran, and it can run again from anywhere.
    let direct = !host;
    const exec = fn => { const was = direct; direct = true; try { return fn(); } finally { direct = was; } };
    const open = new Set(), shut = new Set();   // UI state: which nested Values the user expanded/collapsed
    let hist = [{ label: 'start', code: null, state: clone(S) }], cur = 0;
    const fields = { value: '42', index: '1', key: 'dee', after: 'B' };
    const arrowEls = new Map();
    let pi = 0;
    const pick = (arr, avoid = []) => { for (let n = 0; n < arr.length; n++) { const x = arr[(pi++) % arr.length]; if (!avoid.includes(x)) return x; } return arr[(pi++) % arr.length] + pi; };

    const L = () => LANG[o.lang];
    // Speed is Editor state, one per Area: the header, the Step bar and the hosted Graph all use o.speed.
    const D = () => reduced() ? 0 : 420 / o.speed;
    const setSpeed = v => { o.speed = v; header(); };
    const M = Motion.kit(D);
    const fmt = v => lit(v, o.lang);
    const C = (py, js) => ({ py, js });

    // ---------- Index: every Collection by id, with the Item that holds it ----------
    let IDX = new Map();
    function reindex() {
      IDX = new Map();
      const walk = (c, parent) => { IDX.set(c.id, { c, parent }); c.items.forEach(it => { if (isColl(it.v)) walk(it.v, { c, it }); }); };
      S.vars.forEach(v => walk(v, null));
    }
    const getVar = vid => { reindex(); const e = IDX.get(vid); return e && e.c; };
    function accessor(c, it, l) {
      const k = c.items.indexOf(it);
      switch (c.kind) {
        case 'list': case 'tuple': return `[${k}]`;
        case 'dict': return l === 'js' ? `.get(${lit(it.k, l)})` : `[${lit(it.k, l)}]`;
        case 'record': return `.${it.k}`;
        case 'linked': return `.head${'.next'.repeat(k)}.value`;
        default: return '';
      }
    }
    function pathOf(c, l = o.lang) {
      const e = IDX.get(c.id) || (reindex(), IDX.get(c.id));
      if (!e || !e.parent) return c.name || '?';
      return pathOf(e.parent.c, l) + accessor(e.parent.c, e.parent.it, l);
    }
    const depthOf = c => { let d = 0, e = IDX.get(c.id); while (e && e.parent) { d++; e = IDX.get(e.parent.c.id); } return d; };

    // ---------- DOM scaffold ----------
    const main = R.main;
    main.classList.add('dv-main');
    main.innerHTML = `<div class="dv-problem" role="status" hidden></div><div class="dv-canvas${o.compact ? ' compact' : ''}">
        ${o.compact ? '' : '<div class="dv-help">Click to select · double-click to edit · drag a card or a list item to move it · ▸ expands nested values · ⤢ opens one as its own card · <kbd>Del</kbd> removes · <kbd>Ctrl Z</kbd> undo</div>'}
        <div class="dv-detect" hidden></div><div class="dv-grid"></div><div class="dv-overlay"></div><div class="ui-toasts"></div></div>
      <div class="dv-altview" style="display:none"><div class="dv-altbody"></div><div class="ui-toasts"></div></div>`;
    const canvas = main.querySelector('.dv-canvas'), problemEl = main.firstElementChild, altView = main.querySelector('.dv-altview'), altEl = altView.querySelector('.dv-altbody');
    const grid = canvas.querySelector('.dv-grid'), overlay = canvas.querySelector('.dv-overlay');
    // Notify's standard place: the bottom of whichever Representation is showing. Hosted views (the Graph) use it too.
    const toastBox = () => GRAPHISH.has(o.rep) && gvHost ? gvHost.querySelector('.ui-toasts') : (o.rep === 'cards' ? canvas : altView).querySelector(':scope > .ui-toasts');
    const elOf = itemId => grid.querySelector(`[data-item="${itemId}"]`);
    const cardOf = vid => grid.querySelector(`[data-var="${vid}"]`);

    // ---------- Rendering ----------
    const ic = it => sel && sel.itemId === it.id ? ' sel' : '';
    // Open by default unless deep, large, or one of many siblings (a dict of 16 records shows 16 summary chips).
    const crowded = c => { const e = IDX.get(c.id); return !!(e && e.parent && e.parent.c.items.length > 8); };
    const isOpen = (c, depth) => !S.pins.includes(c.id) && (open.has(c.id) || (!shut.has(c.id) && depth < 3 && c.items.length <= 6 && !crowded(c)));
    // What a record calls itself, so that one can be told from the next while they are folded.
    const NAMES = ['name', 'title', 'label', 'id', 'key', 'slug', 'code'];
    const calls = c => {
      if (c.kind !== 'dict' && c.kind !== 'record') return '';
      const v = NAMES.map(k => c.items.find(it => it.k === k)?.v).find(x => typeof x === 'string' && x);
      return v ? (v.length > 24 ? v.slice(0, 23) + '…' : v) : '';
    };
    function summary(c) {
      const n = c.items.length, own = calls(c);
      if (S.pins.includes(c.id)) return `<span class="dv-sum k-${c.kind} pinned" data-act="focus" data-target="${c.id}" title="Opened as its own card">${ICON.pin}${esc(own || typeName(c, o.lang))}</span>`;
      return `<span class="dv-sum k-${c.kind}" data-toggle="${c.id}" title="Expand">${ICON.right}${own ? `<span class="dv-sum-name">${esc(own)}</span>` : esc(typeName(c, o.lang))}<span class="dv-sum-n">${c.kind === 'record' ? '' : n}</span></span>`;
    }
    // A Value in a slot: a scalar, a collapsed summary, or the nested Collection drawn in place.
    function value(v, depth) {
      if (!isColl(v)) return esc(fmt(v));
      if (!isOpen(v, depth)) return summary(v);
      return `<div class="dv-nest k-${v.kind}${sel && sel.varId === v.id && !sel.itemId ? ' sel' : ''}" data-var="${v.id}">
        <div class="dv-nest-h"><span class="dv-tog" data-toggle="${v.id}" title="Collapse">${ICON.down}</span><span class="dv-type">${esc(typeName(v, o.lang))}</span>${v.kind === 'tuple' ? `<span class="dv-lock">${ICON.lock}</span>` : ''}<span class="dv-len">${v.kind === 'record' ? '' : v.items.length}</span><span class="dv-sp"></span>${o.compact ? '' : `<button class="dv-x" data-act="pin" title="Open as its own card">${ICON.pin}</button>`}</div>
        <div class="dv-nest-b">${body(v, depth + 1)}</div></div>`;
    }
    const vkey = (it, key) => isColl(it.v) ? '' : ` data-vkey="${key}"`;
    function body(v, depth = 0) {
      const T = L();
      if (v.kind === 'list' || v.kind === 'tuple') {
        const rows = v.items.length > 1 && v.items.every(it => isColl(it.v) && (it.v.kind === 'list' || it.v.kind === 'tuple') && isOpen(it.v, depth));
        const cells = v.items.map((it, i) => `<div class="dv-slot"><div class="dv-cell${v.kind === 'tuple' ? ' tup' : ''}${isColl(it.v) ? ' has-nest' : ''}${ic(it)}" data-key="${it.id}" data-item="${it.id}"${vkey(it, it.id)}>${value(it.v, depth)}</div><div class="dv-idx" data-key="${v.id}-i${i}">${i}</div></div>`).join('');
        return `<div class="dv-seq${rows ? ' rows' : ''}"><span class="dv-br">${T.open[v.kind]}</span>${cells}<span class="dv-br" data-key="${v.id}-close">${T.close[v.kind]}</span></div>`;
      }
      if (v.kind === 'set') {
        return `<div class="dv-set"><span class="dv-br">${T.open.set}</span><div class="dv-chips">${v.items.map(it =>
          `<span class="dv-chip${isColl(it.v) ? ' has-nest' : ''}${ic(it)}" data-key="${it.id}" data-item="${it.id}"${vkey(it, it.id)}>${value(it.v, depth)}</span>`).join('')}</div><span class="dv-br">${T.close.set}</span></div>`;
      }
      if (v.kind === 'dict' || v.kind === 'record') {
        const rec = v.kind === 'record';
        return `<div class="dv-dict${rec ? ' rec' : ''}">${v.items.map(it => `<div class="dv-row${ic(it)}" data-key="${it.id}" data-item="${it.id}">${rec ? `<span class="dv-f">${esc(it.k)}</span><span class="dv-colon">=</span>` : `<span class="dv-k">${esc(fmt(it.k))}</span><span class="dv-colon">→</span>`}<span class="dv-v${isColl(it.v) ? ' has-nest' : ''}"${vkey(it, it.id + '-v')}>${value(it.v, depth)}</span></div>`).join('') || '<span class="dv-empty">empty</span>'}</div>`;
      }
      return `<div class="dv-ll" data-ll="${v.id}"><svg class="dv-arrows"><defs><marker id="dvm${id}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L8 4L0 8z" fill="#9aa1ab"/></marker></defs></svg>
        <span class="dv-head" data-key="${v.id}-head">head</span>${v.items.map(it =>
        `<div class="dv-node${ic(it)}" data-key="${it.id}" data-item="${it.id}"${vkey(it, it.id)}><span class="dv-nv">${value(it.v, depth)}</span><span class="dv-np"></span></div>`).join('')}<span class="dv-null" data-key="${v.id}-null">${T.nul}</span></div>`;
    }
    function card(v, pinned) {
      const n = v.items.length;
      const len = v.kind === 'record' ? `${n} fields` : v.kind === 'dict' ? `${n} ${n === 1 ? 'key' : 'keys'}` : `len ${n}`;
      const title = pinned
        ? `<button class="dv-x" data-act="unpin" title="Back into its parent">${ICON.up}</button><span class="dv-name dv-crumb">${esc(pathOf(v))}</span>`
        : `<span class="dv-name"${o.compact ? '' : ' title="Double-click to rename"'}>${esc(v.name)}</span>`;
      const acts = o.compact ? '' : `${pinned ? '' : `<button class="dv-x" data-act="quick" title="Add a value">${ICON.plus}</button>`}<button class="dv-x" data-act="${pinned ? 'unpin' : 'drop'}" title="${pinned ? 'Close this card' : 'Delete this collection'}">${pinned ? ICON.close : ICON.bin}</button>`;
      return `<div class="dv-card k-${v.kind}${pinned ? ' pinned' : ''}${sel && sel.varId === v.id && !sel.itemId ? ' sel' : ''}" data-key="card-${v.id}" data-var="${v.id}">
        <div class="dv-card-h">${title}<span class="dv-type">${esc(typeName(v, o.lang))}</span>${v.kind === 'tuple' ? `<span class="dv-lock" title="Immutable">${ICON.lock}</span>` : ''}<span class="dv-len">${len}</span><span class="dv-sp"></span>${acts}</div>
        <div class="dv-body">${body(v, pinned ? depthOf(v) : 0)}</div><div class="dv-note">${esc(KIND[v.kind].caption)}</div></div>`;
    }
    function render(animateNewArrows = false) {
      reindex();
      S.pins = S.pins.filter(p => IDX.has(p) && IDX.get(p).parent);
      if (sel && (!IDX.has(sel.varId) || (sel.itemId && !IDX.get(sel.varId).c.items.some(it => it.id === sel.itemId)))) sel = null;
      // Draw only the Representation on screen; the others catch up when they are shown.
      if (o.rep === 'cards') {
        grid.innerHTML = S.vars.map(v => card(v, false)).join('') + S.pins.map(p => card(IDX.get(p).c, true)).join('');
        syncArrows(animateNewArrows);
      } else if (o.rep === 'table') renderTable();
      else if (o.rep === 'plot') renderPlot();
      else if (gv && !fromGraph) {
        const s = curSchema();
        if (s && graphOk(s)) gv.setData(graphData(s));
      }
      canvas.classList.toggle('busy', busy);
      updateDetect();
      // What of the file is not here, and why.
      const p = host && host.problem();
      problemEl.hidden = !p;
      if (p) {
        const go = document.createElement('button');
        go.type = 'button'; go.className = 'dv-goline'; go.textContent = `Show Line ${p.line}`;
        go.title = 'Go to that line in a Text Editor. If none is open, one opens beside this.';
        go.onclick = () => host.showLine(p.line);
        problemEl.replaceChildren(p.text + ' ', go);
      } else problemEl.textContent = '';
    }

    // ---------- Linked-list Reference arrows ----------
    function syncArrows(animateNew) {
      const live = new Set();
      grid.querySelectorAll('.dv-ll').forEach(ll => {
        const svgEl = ll.querySelector('svg'), v = IDX.get(ll.dataset.ll).c;
        const chain = [`${v.id}-head`, ...v.items.map(it => it.id), `${v.id}-null`];
        for (let i = 0; i < chain.length - 1; i++) {
          const k = chain[i] + '>' + chain[i + 1];
          live.add(k);
          let p = arrowEls.get(k);
          const fresh = !p;
          if (fresh) {
            p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            p.setAttribute('pathLength', '1');
            p.setAttribute('marker-end', `url(#dvm${id})`);
            p.dataset.from = chain[i]; p.dataset.to = chain[i + 1];
            arrowEls.set(k, p);
          }
          svgEl.appendChild(p);
          if (fresh && animateNew && D()) {
            p.animate([{ strokeDashoffset: 1, stroke: '#ffb020', strokeWidth: 2.4 }, { strokeDashoffset: 0, stroke: '#ffb020', strokeWidth: 2.4, offset: .55 }, { strokeDashoffset: 0, stroke: '#9aa1ab', strokeWidth: 1.6 }],
              { duration: D() * 2.6, delay: D() * .3, easing: EASE, fill: 'backwards' });
          }
        }
      });
      for (const k of [...arrowEls.keys()]) if (!live.has(k)) arrowEls.delete(k);
      drawArrows();
    }
    function drawArrows() {
      grid.querySelectorAll('.dv-ll').forEach(ll => {
        const base = ll.getBoundingClientRect();
        ll.querySelectorAll(':scope > svg > path[data-from]').forEach(p => {
          const a = ll.querySelector(`[data-key="${p.dataset.from}"]`), b = ll.querySelector(`[data-key="${p.dataset.to}"]`);
          if (!a || !b) return;
          const np = a.querySelector(':scope > .dv-np'), ra = (np || a).getBoundingClientRect(), rb = b.getBoundingClientRect();
          const x1 = (np ? ra.left + ra.width / 2 : ra.right) - base.left, y1 = ra.top + ra.height / 2 - base.top;
          const x2 = rb.left - 3 - base.left, y2 = rb.top + rb.height / 2 - base.top;
          const dx = Math.max(16, Math.abs(x2 - x1) * .45);
          p.setAttribute('d', `M${x1.toFixed(1)} ${y1.toFixed(1)} C${(x1 + dx).toFixed(1)} ${y1.toFixed(1)} ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
        });
      });
    }
    let tracking = false;
    function trackArrows() {
      if (!grid.querySelector('.dv-ll')) return;
      Promise.allSettled(grid.getAnimations({ subtree: true }).map(a => a.finished)).then(() => drawArrows());
      if (tracking) return;
      tracking = true;
      requestAnimationFrame(function f() {
        drawArrows();
        if (grid.getAnimations({ subtree: true }).some(a => a.playState === 'running')) requestAnimationFrame(f);
        else tracking = false;
      });
    }

    // ---------- FLIP ----------
    function snapshot() {
      const base = canvas.getBoundingClientRect(), m = new Map(), texts = new Map();
      grid.querySelectorAll('[data-key]').forEach(el => {
        const r = el.getBoundingClientRect(), pk = el.parentElement.closest('[data-key]');
        m.set(el.dataset.key, { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height, el, pk: pk ? pk.dataset.key : null });
      });
      grid.querySelectorAll('[data-vkey]').forEach(el => texts.set(el.dataset.vkey, el.textContent));
      return { m, texts };
    }
    function play(first, { flash = true } = {}) {
      const d = D();
      if (!d) { drawArrows(); return; }
      const now = snapshot().m;
      for (const [k, N] of now) {
        const F = first.m.get(k);
        if (F) {
          let dx = F.x - N.x, dy = F.y - N.y;
          // Moving with a keyed parent already moves this element: animate only the difference.
          if (N.pk && first.m.has(N.pk) && now.has(N.pk)) { const pf = first.m.get(N.pk), pn = now.get(N.pk); dx -= pf.x - pn.x; dy -= pf.y - pn.y; }
          M.move(N.el, dx, dy);
        } else if (!(N.pk && !first.m.has(N.pk))) {
          // A new container whose children arrive from elsewhere (drill-in) must not fade them out mid-flight.
          const carriesOld = [...N.el.querySelectorAll('[data-key]')].some(c => first.m.has(c.dataset.key));
          if (carriesOld) N.el.animate([{ opacity: .55, scale: '.97' }, { opacity: 1, scale: '1' }], { duration: d, easing: EASE });
          else M.enter(N.el, { delay: d * .25 });
        }
      }
      for (const [k, F] of first.m) {
        if (now.has(k) || (F.pk && first.m.has(F.pk) && !now.has(F.pk))) continue;
        ghost(F, d);
      }
      if (flash) grid.querySelectorAll('[data-vkey]').forEach(el => {
        const before = first.texts.get(el.dataset.vkey);
        if (before !== undefined && before !== el.textContent) flashEl(el);
      });
      trackArrows();
    }
    function ghost(F, d) {
      const g = F.el.cloneNode(true);
      g.removeAttribute('data-key');
      g.querySelectorAll('[data-key]').forEach(n => n.removeAttribute('data-key'));
      g.classList.remove('sel');
      Object.assign(g.style, { position: 'absolute', left: F.x + 'px', top: F.y + 'px', width: F.w + 'px', height: F.h + 'px', margin: '0', transform: 'none', translate: 'none', scale: 'none', boxSizing: 'border-box' });
      overlay.appendChild(g);
      const a = g.animate([{ opacity: 1, scale: '1', translate: '0 0' }, { opacity: 0, scale: '.45', translate: '0 16px' }], { duration: d * .9, easing: EASE, fill: 'forwards' });
      a.onfinish = () => g.remove();
    }

    // ---------- Effects ----------
    // From the shared kit, so every editor moves the same way and reduced motion is handled once.
    const notify = Motion.notifier(() => toastBox(), { life: 3000 });
    function toast(html, kind) { if (host) host.notify(html, kind); else notify(html, kind); }
    function flashEl(el) { M.flash(el); }
    function pulse(el, delay) { M.pulse(el, delay); }
    function shake(el) { M.shake(el); }
    function ring(el, color) { M.ring(el, color); }
    const TONES = ['cmp', 'ok', 'cur', 'out', 'found'];
    function mark(marks) {   // Step-through highlights: [{ ids, tone }]
      grid.querySelectorAll(TONES.map(t => '.' + t).join(', ')).forEach(x => x.classList.remove(...TONES));
      marks.forEach(m => m.ids.forEach(i => { const e = elOf(i); if (e) e.classList.add(m.tone); }));
    }

    // ---------- Running Operations ----------
    function record(label, code) {
      const was = hist, at = cur;
      hist = hist.slice(0, cur + 1);
      hist.push({ label, code, state: clone(S) });
      cur = hist.length - 1;
      if (!host) return;
      writing = true;
      let r;
      try { r = host.commit(label, clone(S)); } finally { writing = false; }
      if (r.no) {
        // The file cannot hold it: as it was.
        hist = was; cur = at;
        S = clone(hist[cur].state); sel = null;
        render(); toast(r.no, 'err');
        return;
      }
      hist[cur].state = r.state;
      // It has other names or kinds there, as a set is a list in JSON.
      if (!r.same) { S = clone(r.state); render(); }
    }
    // ---------- The Document changed outside this editor: Undo/Redo (here or anywhere), Properties, another Area ----------
    // `hist` is this Document's part of the one Undo history, kept for Replay: Undo and Redo move along it, and a
    // change made elsewhere becomes a new step. The list the user sees is the Undo History editor. Its states are the
    // Document's own: frozen, and sharing what did not change, so a long history of a big Document stays small.
    function fromHost(state, cause, label) {
      if (writing) return;
      if (stepper.running) stepper.stop();   // the data it was showing is gone
      const st = JSON.stringify(state), at = i => hist[i] && JSON.stringify(hist[i].state) === st;
      if (cause === 'undo' && at(cur - 1)) cur--;
      else if (cause === 'redo' && at(cur + 1)) cur++;
      else if (cause !== 'undo') { hist = hist.slice(0, cur + 1); hist.push({ label, code: null, state }); cur = hist.length - 1; }
      else { hist = [{ label: 'start', code: null, state }]; cur = 0; }
      showState(clone(state), hist[cur].code);
    }
    // Can the Representation on screen draw this state? A Graph needs its schema and Bindings, a Table its Binding.
    function repFits(st) {
      const has = n => st.vars.some(v => v.name === n);
      if (o.rep === 'table' || o.rep === 'plot') return has(target.table);
      if (!GRAPHISH.has(o.rep)) return true;
      const sc = target.graph && st.schemas[target.graph];
      return !!sc && has(sc.bind.nodes) && has(sc.bind.connections);
    }
    function showState(state, code) {
      const first = snapshot();
      S = state; lastCode = code;
      // Undoing past the moment a graph got its schema (or its Bindings) leaves nothing to draw: back to Cards.
      if (!repFits(S)) { setRep('cards'); return; }
      render(true); play(first);
      refresh();
    }
    const selId = s => s ? (s.itemId || s.varId) : null;
    function syncSel() {
      const id = selId(sel);
      if (id !== pushedSel) { pushedSel = id; host.select(id); }
    }
    // Another editor (or Properties) picked something in this Document.
    function fromHostSel(id) {
      if (id === selId(sel)) return;
      pushedSel = id;
      reindex();
      let s = null;
      if (id && IDX.has(id)) s = { varId: id };
      else if (id) for (const { c } of IDX.values()) if (c.items.some(it => it.id === id)) { s = { varId: c.id, itemId: id }; break; }
      select(s);
      if (gv) { const gs = selToGraph(); if (gs) gv.selectQuiet(gs); }
    }
    function run(label, code, mutate, after, { rec = true } = {}) {
      if (busy) return false;
      const first = snapshot();
      if (mutate && mutate() === false) return false;
      render(true); play(first);
      if (code) lastCode = code;
      if (after) after(first);
      if (rec) record(label, code);
      refresh();
      return true;
    }
    function info(code, after) { lastCode = code; if (after) after(); refresh(); return true; }
    function reject(code, msg, el) { lastCode = code; shake(el); toast(msg, 'err'); refresh(); return false; }
    const q = (v, l) => lit(v, l);
    const unhashable = (v, what) => C(`${what}\n# TypeError: unhashable type: '${LANG.py.type[v.kind] || v.type}'`, `${what.replace(/'/g, '"')};  // allowed: compared by reference`);

    function doOp(v, op, a = {}) {
      if (!v || busy) return false;
      reindex();
      if (!direct) return host.run('dataviz.op', { target: pathOf(v, 'py'), op, args: callArgs(op, a) });
      if (a.value && typeof a.value === 'object' && !isColl(a.value)) a = Object.assign({}, a, { value: fromJS(a.value) });
      const P = pathOf(v, 'py'), J = pathOf(v, 'js'), items = v.items, i = Math.trunc(Number(a.index));
      const at = idx => items[idx];
      const newItem = val => ({ id: uid(), v: fromJS(val) });
      switch (op) {
        // ----- Sequence -----
        case 'append': return run(`append ${fmt(a.value)}`, C(`${P}.append(${q(a.value, 'py')})`, `${J}.push(${q(a.value, 'js')});`), () => { const it = newItem(a.value); items.push(it); sel = { varId: v.id, itemId: it.id }; });
        case 'insert': {
          const k = Math.max(0, Math.min(items.length, isNaN(i) ? 0 : i));
          return run(`insert ${fmt(a.value)} at ${k}`, C(`${P}.insert(${k}, ${q(a.value, 'py')})`, `${J}.splice(${k}, 0, ${q(a.value, 'js')});`), () => { const it = newItem(a.value); items.splice(k, 0, it); sel = { varId: v.id, itemId: it.id }; });
        }
        case 'removeAt': case 'pop': {
          const k = op === 'pop' ? items.length - 1 : i;
          if (!at(k)) return reject(C(op === 'pop' ? `${P}.pop()\n# IndexError: pop from empty list` : `del ${P}[${k}]\n# IndexError: list index out of range`, op === 'pop' ? `${J}.pop();  // → undefined` : `${J}.splice(${k}, 1);  // removes nothing`), `Nothing at index ${esc(k)}`, cardOf(v.id));
          const val = at(k).v;
          return run(op === 'pop' ? `pop → ${fmt(val)}` : `remove at ${k}`, op === 'pop' ? C(`${P}.pop()  # → ${q(val, 'py')}`, `${J}.pop();  // → ${q(val, 'js')}`) : C(`del ${P}[${k}]`, `${J}.splice(${k}, 1);`), () => { items.splice(k, 1); });
        }
        case 'setAt': {
          if (!at(i)) return reject(C(`${P}[${i}] = ${q(a.value, 'py')}\n# IndexError: list assignment index out of range`, `${J}[${i}] = ${q(a.value, 'js')};  // leaves a hole`), `Nothing at index ${esc(i)}`, cardOf(v.id));
          return run(`${P}[${i}] = ${fmt(a.value)}`, C(`${P}[${i}] = ${q(a.value, 'py')}`, `${J}[${i}] = ${q(a.value, 'js')};`), () => { at(i).v = fromJS(a.value); sel = { varId: v.id, itemId: at(i).id }; });
        }
        case 'reverse': return run(`${P}.reverse()`, C(`${P}.reverse()`, `${J}.reverse();`), () => { items.reverse(); });
        case 'sort': if (a.algorithm) {
          // A finished Step-through: the same algorithm, run to the end at once for its result, label and code.
          const alg = Steps.get(a.algorithm), t = stepTarget(v);
          if (!alg || alg.group !== 'sort' || !t || !alg.fits(t)) return false;
          const before = items.slice(), it = alg.run(t);
          let r; while (!(r = it.next()).done) if (r.value.act) r.value.act();
          const after = items.splice(0, items.length, ...before);
          return run(r.value.label, C(r.value.code.py, r.value.code.js), () => { items.splice(0, items.length, ...after); });
        }
        return run(`${P}.sort()`, C(`${P}.sort()`, items.every(x => typeof x.v === 'number') ? `${J}.sort((a, b) => a - b);` : `${J}.sort();`), () => { items.sort(cmp); });
        case 'move': {
          const { from, to } = a;
          return run(`move ${from} → ${to}`, C(`${P}.insert(${to}, ${P}.pop(${from}))`, `${J}.splice(${to}, 0, ...${J}.splice(${from}, 1));`), () => { const [it] = items.splice(from, 1); items.splice(to, 0, it); sel = { varId: v.id, itemId: it.id }; });
        }
        case 'sortSteps': return stepThrough(v, a.algorithm || 'insertion');   // kept for scripts; the UI uses the Step-through panel
        case 'toSet': {
          const nested = items.find(x => isColl(x.v));
          if (nested && o.lang === 'py') return reject(unhashable(nested.v, `unique = set(${P})`), `A Python set can’t hold a <b>${esc(LANG.py.type[nested.v.kind] || nested.v.type)}</b>: it is mutable, so it has no hash`, elOf(nested.id));
          return toSet(v);
        }

        // ----- Tuple -----
        case 'tupleSet': {
          const k = isNaN(i) ? 0 : i;
          return reject(C(`${P}[${k}] = ${q(a.value, 'py')}\n# TypeError: 'tuple' object does not support item assignment`, `${J}[${k}] = ${q(a.value, 'js')};\n// TS2540: Cannot assign to '${k}' because it is a read-only property.`),
            'Tuples can’t be changed. Use <b>New tuple + value</b> to make a new one.', (at(k) && elOf(at(k).id)) || cardOf(v.id));
        }
        case 'tupleNew': return run(`new tuple + ${fmt(a.value)}`, C(`${P} = (*${P}, ${q(a.value, 'py')})`, `${J} = Object.freeze([...${J}, ${q(a.value, 'js')}]);`),
          () => { v.items = items.map(it => ({ id: uid(), v: it.v })).concat(newItem(a.value)); },
          () => toast('A <b>new</b> tuple replaced the old one. The old one was never changed.'));

        // ----- Set -----
        case 'replace': {
          const k = items.findIndex(it => it.v === a.value), nv = a.with;
          if (k < 0) return false;
          if (items.some(x => x.v === nv)) return reject(C(`${P}.add(${q(nv, 'py')})  # already present`, `${J}.add(${q(nv, 'js')});  // already present`), `<b>${esc(fmt(nv))}</b> is already in the set`, elOf(items[k].id));
          return run(`replace ${fmt(a.value)} → ${fmt(nv)}`, C(`${P}.discard(${q(a.value, 'py')})\n${P}.add(${q(nv, 'py')})`, `${J}.delete(${q(a.value, 'js')});\n${J}.add(${q(nv, 'js')});`),
            () => { items.splice(k, 1); const ni = newItem(nv); items.push(ni); sel = { varId: v.id, itemId: ni.id }; },
            () => toast('Set items can’t change in place: the old value is removed and the new one added'));
        }
        case 'add': {
          if (isColl(a.value) || (a.value && typeof a.value === 'object')) {
            const nv = fromJS(a.value);
            if (o.lang === 'py') return reject(unhashable(nv, `${P}.add(${q(nv, 'py')})`), `A Python set can’t hold a <b>${esc(LANG.py.type[nv.kind])}</b>: mutable values have no hash`, cardOf(v.id));
            return run(`add ${fmt(nv)}`, C(`${P}.add(${q(nv, 'py')})`, `${J}.add(${q(nv, 'js')});  // kept by reference`), () => { const it = { id: uid(), v: nv }; items.push(it); sel = { varId: v.id, itemId: it.id }; });
          }
          const ex = items.find(it => it.v === a.value);
          if (ex) return run(`add ${fmt(a.value)} (no change)`, C(`${P}.add(${q(a.value, 'py')})  # already present`, `${J}.add(${q(a.value, 'js')});  // already present`), null,
            () => { pulse(elOf(ex.id)); toast(`<b>${esc(fmt(a.value))}</b> is already in the set, so nothing changes`); });
          return run(`add ${fmt(a.value)}`, C(`${P}.add(${q(a.value, 'py')})`, `${J}.add(${q(a.value, 'js')});`), () => { const it = newItem(a.value); items.push(it); sel = { varId: v.id, itemId: it.id }; });
        }
        case 'discard': {
          const k = items.findIndex(it => it.v === a.value);
          if (k < 0) return reject(C(`${P}.discard(${q(a.value, 'py')})  # not present: no error`, `${J}.delete(${q(a.value, 'js')});  // → false`), `${esc(fmt(a.value))} isn’t in the set`, cardOf(v.id).querySelector('.dv-chips'));
          return run(`discard ${fmt(a.value)}`, C(`${P}.discard(${q(a.value, 'py')})`, `${J}.delete(${q(a.value, 'js')});`), () => { items.splice(k, 1); });
        }
        case 'has': {
          const ex = items.find(it => it.v === a.value);
          return info(C(`${q(a.value, 'py')} in ${P}  # → ${ex ? 'True' : 'False'}`, `${J}.has(${q(a.value, 'js')});  // → ${ex ? 'true' : 'false'}`), () => {
            if (ex) { ring(elOf(ex.id), '#5ccf8a'); toast(`Found <b>${esc(fmt(a.value))}</b> in one hash lookup, without scanning`); }
            else { shake(cardOf(v.id).querySelector('.dv-chips')); toast(`<b>${esc(fmt(a.value))}</b> is not in the set`, 'err'); }
          });
        }

        // ----- Mapping -----
        case 'put': {
          if (a.key && typeof a.key === 'object') return reject(unhashable(fromJS(a.key), `${P}[${q(fromJS(a.key), 'py')}] = ...`), 'Keys must be hashable: use a string, number or tuple', cardOf(v.id));
          const ex = items.find(it => it.k === a.key);
          const label = `${P}[${fmt(a.key)}] = ${fmt(a.value)}`, code = C(`${P}[${q(a.key, 'py')}] = ${q(a.value, 'py')}`, `${J}.set(${q(a.key, 'js')}, ${q(a.value, 'js')});`);
          if (ex) return run(label, code, () => { ex.v = fromJS(a.value); sel = { varId: v.id, itemId: ex.id }; }, () => toast(`Key <b>${esc(fmt(a.key))}</b> already exists, so its value is replaced`));
          return run(label, code, () => { const it = { id: uid(), k: a.key, v: fromJS(a.value) }; items.push(it); sel = { varId: v.id, itemId: it.id }; });
        }
        case 'del': {
          const k = items.findIndex(it => it.k === a.key);
          if (k < 0) return reject(C(`del ${P}[${q(a.key, 'py')}]\n# KeyError: ${q(a.key, 'py')}`, `${J}.delete(${q(a.key, 'js')});  // → false`), `No key <b>${esc(fmt(a.key))}</b>`, cardOf(v.id));
          return run(`del ${P}[${fmt(a.key)}]`, C(`del ${P}[${q(a.key, 'py')}]`, v.kind === 'record' ? `delete ${J}.${a.key};` : `${J}.delete(${q(a.key, 'js')});`), () => { items.splice(k, 1); });
        }
        case 'get': {
          const ex = items.find(it => it.k === a.key);
          return info(C(`${P}[${q(a.key, 'py')}]  # → ${ex ? q(ex.v, 'py') : 'KeyError'}`, `${J}.get(${q(a.key, 'js')});  // → ${ex ? q(ex.v, 'js') : 'undefined'}`), () => {
            if (ex) { const row = elOf(ex.id); ring(row.querySelector('.dv-k'), '#f0b43c'); flashEl(row.querySelector('.dv-v')); toast(`<b>${esc(fmt(a.key))}</b> → <b>${esc(fmt(ex.v))}</b>: one lookup, straight to the key`); }
            else { shake(cardOf(v.id)); toast(`No key <b>${esc(fmt(a.key))}</b>`, 'err'); }
          });
        }

        // Several fields of a dict or a record at once, as one step.
        case 'update': {
          const now = (isColl(a.values) ? a.values.items.map(x => [x.k, x.v]) : Object.entries(a.values || {})).filter(([k]) => v.kind === 'dict' || items.some(x => x.k === k));
          if (!['dict', 'record'].includes(v.kind) || !now.length) return false;
          const each = (l, f) => now.map(([k, x]) => f(l === 'py' ? P : J, k, q(x, l))).join('\n');
          return run(`${P}: ${now.map(([k, x]) => `${k} = ${fmt(x)}`).join(', ')}`, v.kind === 'dict'
            ? C(`${P}.update({${now.map(([k, x]) => `${q(k, 'py')}: ${q(x, 'py')}`).join(', ')}})`, each('js', (p, k, x) => `${p}.set(${q(k, 'js')}, ${x});`))
            : C(each('py', (p, k, x) => `${p}.${k} = ${x}`), each('js', (p, k, x) => `${p}.${k} = ${x};`)),
          () => now.forEach(([k, x]) => { const it = items.find(y => y.k === k); if (it) it.v = x; else items.push({ id: uid(), k, v: x }); }));
        }

        // ----- Record -----
        case 'setField': {
          const ex = items.find(it => it.k === String(a.key));
          if (!ex) return doOp(v, 'addField', a);
          return run(`${P}.${ex.k} = ${fmt(a.value)}`, C(`${P}.${ex.k} = ${q(a.value, 'py')}`, `${J}.${ex.k} = ${q(a.value, 'js')};`), () => { ex.v = fromJS(a.value); sel = { varId: v.id, itemId: ex.id }; });
        }
        case 'addField': if (items.some(it => it.k === String(a.key))) return doOp(v, 'setField', a);
          // A plain object takes any field. One with a type has those of its type.
          if (!v.type) return run(`${P}.${a.key} = ${fmt(a.value)}`, C(`${P}.${a.key} = ${q(a.value, 'py')}`, `${J}.${a.key} = ${q(a.value, 'js')};`), () => { const it = { id: uid(), k: String(a.key), v: fromJS(a.value) }; items.push(it); sel = { varId: v.id, itemId: it.id }; });
          return reject(C(`${P}.${a.key} = ${q(a.value, 'py')}\n# AttributeError: '${v.type || 'Record'}' object has no attribute '${a.key}'  (slots)`, `${J}.${a.key} = ${q(a.value, 'js')};\n// TS2339: Property '${a.key}' does not exist on type '${v.type || 'Record'}'.`),
          `<b>${esc(v.type || 'Record')}</b> has a fixed set of fields. Change the type to add one.`, cardOf(v.id));

        // ----- Linked list -----
        case 'insertAfter': {
          if (a.after === undefined || a.after === '') {
            return run(`append ${fmt(a.value)}`, C(`${P}.append(${q(a.value, 'py')})`, `${J}.append(${q(a.value, 'js')});`), () => { const it = newItem(a.value); items.push(it); sel = { varId: v.id, itemId: it.id }; });
          }
          const k = items.findIndex(it => it.v === a.after);
          if (k < 0) return reject(C(`${P}.find(${q(a.after, 'py')})  # → None`, `${J}.find(${q(a.after, 'js')});  // → null`), `No node <b>${esc(fmt(a.after))}</b>`, cardOf(v.id));
          return run(`insert ${fmt(a.value)} after ${fmt(a.after)}`,
            C(`node = ${P}.find(${q(a.after, 'py')})\nnode.next = Node(${q(a.value, 'py')}, node.next)`, `const node = ${J}.find(${q(a.after, 'js')});\nnode.next = { value: ${q(a.value, 'js')}, next: node.next };`),
            () => { const it = newItem(a.value); items.splice(k + 1, 0, it); sel = { varId: v.id, itemId: it.id }; },
            () => toast('Only one Reference changed: the old next node never moved in memory'));
        }
        case 'llRemove': {
          const k = items.findIndex(it => it.v === a.value);
          if (k < 0) return reject(C(`${P}.remove(${q(a.value, 'py')})  # ValueError`, `${J}.remove(${q(a.value, 'js')});  // not found`), `No node <b>${esc(fmt(a.value))}</b>`, cardOf(v.id));
          return run(`remove ${fmt(a.value)}`, k === 0 ? C(`${P}.head = ${P}.head.next`, `${J}.head = ${J}.head.next;`) : C(`prev.next = prev.next.next  # unlink ${q(a.value, 'py')}`, `prev.next = prev.next.next;  // unlink ${q(a.value, 'js')}`), () => { items.splice(k, 1); });
        }
        case 'llSet': {
          if (!at(i)) return false;
          return run(`${fmt(at(i).v)} → ${fmt(a.value)}`, C(`node.value = ${q(a.value, 'py')}`, `node.value = ${q(a.value, 'js')};`), () => { at(i).v = fromJS(a.value); });
        }
        case 'find': return stepThrough(v, 'linear', a.value);

        // ----- The Binding itself, and its card -----
        case 'drop': if (!v.name) return false;
          // A Graph schema that binds it goes too: it describes this Binding, and Undo brings both back.
          return run(`del ${v.name}`, C(`del ${v.name}`, `${v.name} = undefined;`), () => {
            S.vars = S.vars.filter(x => x !== v);
            Object.keys(S.schemas).forEach(pk => { const b = S.schemas[pk].bind; if (b.nodes === v.name || b.connections === v.name) delete S.schemas[pk]; });
          });
        // Its Graph settings follow (code.ts), and so does its place in the file.
        case 'rename': {
          const to = nameFor(String(a.to ?? '').trim(), codeLang(o.lang)), was = v.name;
          if (!was || !String(a.to ?? '').trim() || to === was) return false;
          if (S.vars.some(x => x.name === to)) return reject(C(`${to} = ${was}\n# there is a ${to} already`, `const ${to} = ${was};\n// there is a ${to} already`), `There is a collection called <b>${esc(to)}</b> already`, cardOf(v.id));
          const used = host && host.uses(was);
          return run(`rename ${was} to ${to}`, C(`${to} = ${was}\ndel ${was}`, `const ${to} = ${was};`), () => {
            v.name = to;
            if (direct) Object.keys(S.schemas).forEach(pk => { const s = S.schemas[pk], b = s.bind; if (b.nodes !== was && b.connections !== was) return; delete S.schemas[pk]; if (b.nodes === was) b.nodes = to; if (b.connections === was) b.connections = to; S.schemas[pairKey(s)] = s; });
            if (target.table === was) target.table = to;
            target.graph = target.graph && target.graph.split('|').map(n => n === was ? to : n).join('|');
          }, () => { if (used) toast(`Other code in the file still says <b>${esc(was)}</b>. Change it there too.`, 'err'); });
        }
        // Another place among the cards is another place in the file.
        case 'place': {
          const was = S.vars.indexOf(v), to = Math.max(0, Math.min(S.vars.length - 1, Math.trunc(Number(a.to))));
          if (was < 0 || isNaN(to) || to === was) return false;
          const next = S.vars.filter(x => x !== v); next.splice(to, 0, v);
          const no = host && host.stuck(next.map(x => x.name));
          if (no) return reject(no.first ? C(`# ${no.then} is made from ${no.first}`, `// ${no.then} is made from ${no.first}`) : C('# other code is in the way', '// other code is in the way'), no.first ? `<b>${esc(no.then)}</b> is made from <b>${esc(no.first)}</b>, so it has to come after it` : `Other code in the file${no.word ? ` uses <b>${esc(no.word)}</b> and` : ''} is in the way. Move it in a <b>Text Editor</b>.`, cardOf(v.id));
          const said = `${v.name} is now ${to ? `after ${next[to - 1].name}` : 'the first one'} in the file`;
          return run(`move ${v.name}`, C(`# ${said}`, `// ${said}`), () => { S.vars = next; sel = { varId: v.id }; });
        }
        case 'rekey': {
          const ex = items.find(it => same(it.k, a.key)), to = v.kind === 'record' ? String(a.to ?? '') : a.to;
          if (!ex || to === undefined || to === '' || same(to, ex.k)) return false;
          if (v.type) return reject(C(`${P}.${a.key}\n# the fields of ${v.type} are set by its class`, `${J}.${a.key};\n// the fields of ${v.type} are set by its class`), `The fields of <b>${esc(v.type)}</b> come from its type: change them there, in a Text Editor`, cardOf(v.id));
          if (items.some(it => it !== ex && same(it.k, to))) return reject(C(`${P}[${q(to, 'py')}]  # is there already`, `${J}.has(${q(to, 'js')});  // → true`), `<b>${esc(fmt(to))}</b> is there already`, cardOf(v.id));
          const was = ex.k, dictJs = v.kind === 'dict';
          return run(`rename ${fmt(was)} to ${fmt(to)} in ${P}`,
            C(`${P} = {${q(to, 'py')} if k == ${q(was, 'py')} else k: v for k, v in ${P}.items()}`,
              dictJs ? `${J} = new Map([...${J}].map(([k, v]) => [k === ${q(was, 'js')} ? ${q(to, 'js')} : k, v]));` : `${J} = Object.fromEntries(Object.entries(${J}).map(([k, v]) => [k === ${q(was, 'js')} ? ${q(to, 'js')} : k, v]));`),
            () => { ex.k = to; sel = { varId: v.id, itemId: ex.id }; });
        }
        case 'pin': if (v.name || S.pins.includes(v.id)) return false;   // a Binding already has a card
          return run(`open ${pathOf(v)}`, null, () => { S.pins.push(v.id); sel = { varId: v.id }; }, () => toast(`<b>${esc(pathOf(v))}</b> opened as its own card. It is the same Value, not a copy.`));
        case 'unpin': if (!S.pins.includes(v.id)) return false;
          return run(`close ${pathOf(v)}`, null, () => { S.pins = S.pins.filter(p => p !== v.id); open.add(v.id); shut.delete(v.id); });
      }
      return false;
    }

    // ---------- Step-through ----------
    // One engine (shared/steps.js) runs every algorithm; this file only says how a Value is read and
    // swapped, and how each step's marks look. The Step bar, speed, pausing and Stop are the engine's.
    const stepper = Steps.player({ bar: () => { const b = toastBox(); return b && b.parentElement; }, pause: () => reduced() ? 380 : 546, speed: { get: () => o.speed, set: setSpeed }, scroller: () => main });
    function stepTarget(v) {
      if (!v || (v.kind !== 'list' && v.kind !== 'linked')) return null;
      const items = v.items;
      return {
        kind: 'sequence', linked: v.kind === 'linked', get length() { return items.length; },
        id: i => items[i].id, val: i => items[i].v, fmt: i => fmt(items[i].v), cmp: (i, j) => cmp(items[i], items[j]),
        swap: (i, j) => { [items[i], items[j]] = [items[j], items[i]]; },
        name: { py: pathOf(v, 'py'), js: pathOf(v, 'js') }, lit: (x, l) => l ? q(x, l) : fmt(x),
      };
    }
    // What can be stepped through for the Selection, from the Representation on screen: a target and how to
    // run on it. Cards: the selected list or linked list. Graph: traversals from the selected node.
    function stepSource() {
      if (GRAPHISH.has(o.rep)) return gv ? gv.stepSource() : null;
      if (o.rep !== 'cards') return null;
      const v = sel && getVar(sel.varId), t = stepTarget(v);
      return t && { target: t, run: (alg, input) => stepThrough(v, alg, input) };
    }
    const stepAlg = {};   // the algorithm last chosen, per kind of target
    // The one Step through panel, whichever Representation supplies the target.
    function stepPanel() {
      const src = stepSource(), t = src && src.target, algs = t ? Steps.list(t) : [];
      const off = busy || stepper.running ? ' disabled' : '';
      const [ra, rb] = replayRange(), again = rb > ra ? `<button class="dv-op" data-replay title="Play this Document's Operations again from the start"${off}>Replay Operations</button>` : '';
      const keys = undoes => `<div class="dv-hint dv-tiny">Space pauses, → steps once, Esc stops${undoes ? ' and undoes' : ''}.</div>`;
      if (!algs.length) return again && panel('Step through', `<div class="dv-ops">${again}</div>` + keys(false));
      if (!algs.some(a => a.id === stepAlg[t.kind])) stepAlg[t.kind] = algs[0].id;
      const groups = [...new Set(algs.map(a => a.group))];
      const opts = groups.map(g => `<optgroup label="${Steps.GROUPS[g]}">${algs.filter(a => a.group === g).map(a => `<option value="${a.id}"${a.id === stepAlg[t.kind] ? ' selected' : ''}>${esc(Steps.labelOf(a, t))}</option>`).join('')}</optgroup>`).join('');
      return panel('Step through', `<div class="row"><label>${src.from ? 'From here' : 'Algorithm'}</label><select class="field dv-in" data-stepalg="${t.kind}">${opts}</select></div>` +
        (groups.includes('search') ? '<div class="dv-hint dv-tiny">Searches look for the Value in Operations.</div>' : '') +
        (src.from ? `<div class="dv-hint dv-tiny">Starts from <b>${src.from}</b>.</div>` : '') +
        `<div class="dv-ops"><button class="dv-op primary" data-steprun${off}>Run step by step</button>${again}</div>` + keys(t.kind === 'sequence'));
    }
    function stepThrough(v, id, input) {
      const alg = Steps.get(id), t = stepTarget(v);
      if (busy || !alg || !t || (alg.fits && !alg.fits(t))) return false;
      if (alg.needs && alg.needs(t)) return stepper.run(alg, t, input, { refuse: msg => { shake(cardOf(v.id)); toast(msg, 'err'); } });
      busy = true; render(); refresh();
      return stepper.run(alg, t, input, {
        prepare: step => step.act ? snapshot() : null,
        show(step, { fast, before }) {
          if (fast) return;
          if (before) { render(); play(before, { flash: false }); }
          mark(step.marks);
        },
        end(sum) {
          busy = false;
          mark([]);
          if (!sum) {   // Stopped: put back what was there before the run
            const first = snapshot(); S = clone(hist[cur].state); render(true); play(first);
            toast('Stopped. Nothing was changed.'); refresh(); return;
          }
          if (host && alg.group === 'sort') {
            // Record it as the sort Operation with this algorithm, so it is an ordinary call that can run again.
            S = clone(hist[cur].state);
            doOp(getVar(v.id), 'sort', { algorithm: alg.id });
            toast(sum.text, sum.kind);
            return;
          }
          lastCode = C(sum.code.py, sum.code.js);
          render();
          if (alg.group === 'sort') record(sum.label, lastCode);
          if (sum.found) ring(elOf(sum.found), '#ffb020');
          toast(sum.text, sum.kind);
          refresh();
        },
      });
    }

    function toSet(v) {
      if (json()) { toast('JSON has no sets. Make the file <b>Python</b> or <b>JavaScript</b> in the header to have one.', 'err'); return false; }
      const map = new Map(), uniq = [];
      v.items.forEach(it => {
        if (map.has(keyOf(it.v))) return;
        const ni = { id: uid(), v: it.v }; map.set(keyOf(it.v), ni); uniq.push(ni);
      });
      let target = S.vars.find(x => x.name === 'unique' && x.kind === 'set');
      const P = pathOf(v, 'py'), J = pathOf(v, 'js');
      return run(`set(${P}) → ${uniq.length} unique`, C(`unique = set(${P})`, `const unique = new Set(${J});`), () => {
        if (target) target.items = uniq;
        else { target = { id: uid(), name: 'unique', kind: 'set', items: uniq }; S.vars.push(target); }
      }, first => {
        const d = D();
        const merged = v.items.length - uniq.length;
        toast(merged ? `<b>${merged}</b> duplicate${merged > 1 ? 's' : ''} merged. A set keeps each value once.` : 'No duplicates to merge');
        if (!d) return;
        const base = canvas.getBoundingClientRect(), stagger = d * .2, flight = d * 2;
        const landed = new Set();
        v.items.forEach((it, k) => {
          const src = first.m.get(it.id), cell = elOf(it.id), chipItem = map.get(keyOf(it.v)), chip = chipItem && elOf(chipItem.id);
          if (!src || !cell || !chip) return;
          const r = chip.getBoundingClientRect();
          const dx = r.left - base.left - src.x + (r.width - src.w) / 2, dy = r.top - base.top - src.y + (r.height - src.h) / 2;
          const g = cell.cloneNode(true);
          g.removeAttribute('data-key'); g.classList.remove('sel');
          Object.assign(g.style, { position: 'absolute', left: src.x + 'px', top: src.y + 'px', width: src.w + 'px', height: src.h + 'px', margin: '0', zIndex: 2 });
          overlay.appendChild(g);
          const delay = k * stagger;
          const a = g.animate([{ translate: '0 0', scale: '1', opacity: 1 }, { translate: `${dx * .5}px ${dy * .5 - 30}px`, scale: '1.1', opacity: 1, offset: .45 }, { translate: `${dx}px ${dy}px`, scale: '.85', opacity: 1, offset: .9 }, { translate: `${dx}px ${dy}px`, scale: '.6', opacity: 0 }],
            { duration: flight, delay, easing: 'ease-in-out', fill: 'both' });
          a.onfinish = () => g.remove();
          const land = delay + flight * .9;
          if (!landed.has(chipItem.id)) {
            landed.add(chipItem.id);
            chip.animate([{ opacity: 0, scale: '.5' }, { opacity: 1, scale: '1' }], { duration: d * .6, delay: land, easing: EASE_OUT, fill: 'backwards' });
          } else pulse(chip, land);
        });
      });
    }

    // ---------- Nesting UI: expand, collapse, open as a card ----------
    function toggle(cid) {
      const c = getVar(cid); if (!c) return;
      const wasOpen = isOpen(c, depthOf(c));
      if (wasOpen) { open.delete(cid); shut.add(cid); } else { shut.delete(cid); open.add(cid); }
      run(null, null, null, null, { rec: false });
    }
    function pin(cid) {
      doOp(getVar(cid), 'pin');
    }
    function unpin(cid) {
      doOp(getVar(cid), 'unpin');
    }

    // ---------- Selection & editing ----------
    function prefill() {
      const v = sel && getVar(sel.varId); if (!v) return;
      const it = sel.itemId && v.items.find(x => x.id === sel.itemId);
      if (it) {
        fields.value = isColl(it.v) || isCode(it.v) ? lit(it.v, 'py') : String(it.v);
        if (v.kind === 'list' || v.kind === 'tuple') fields.index = String(v.items.indexOf(it));
        if (v.kind === 'dict' || v.kind === 'record') fields.key = String(it.k);
        if (v.kind === 'linked') fields.after = String(it.v);
      } else if (v.kind === 'linked' && v.items.length) fields.after = String(v.items[v.items.length - 1].v);
      else if (v.kind === 'record' && v.items.length) fields.key = String(v.items[0].k);
    }
    function select(s) {
      sel = s;
      grid.querySelectorAll('.sel').forEach(x => x.classList.remove('sel'));
      if (s) { const el = s.itemId ? elOf(s.itemId) : cardOf(s.varId); if (el) el.classList.add('sel'); }
      if (o.rep === 'plot' && plot) plot.mark();
      if (o.rep === 'table') markTable();
      prefill(); refresh();
    }
    // Typed input: numbers, strings, [lists], (tuples), {dicts} — single or double quotes.
    function parse(s) {
      s = String(s).trim();
      if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
      if (/^(true|false|True|False)$/.test(s)) return /^t/i.test(s);
      if (/^(null|None)$/.test(s)) return null;
      if (/^[[{(]|^(new )?[A-Z]\w*\(|^set\(/.test(s)) {
        const v = readValue(s, o.lang);
        if (v !== undefined) return v;
      }
      if (/^[[{(]/.test(s)) {
        try {
          let j = s.replace(/'/g, '"').replace(/\(/g, '{"$tuple":[').replace(/\)/g, ']}');
          j = j.replace(/([{,]\s*)([A-Za-z_][\w-]*)\s*:/g, '$1"$2":');
          return JSON.parse(j);
        } catch (e) { /* fall through to a plain string */ }
      }
      return s.replace(/^['"]|['"]$/g, '');
    }
    const args = () => ({ value: parse(fields.value), index: parse(fields.index), key: parse(fields.key), after: parse(fields.after) });

    function quick(v) {
      const vals = v.items.map(x => x.v);
      switch (v.kind) {
        case 'list': return doOp(v, 'append', { value: pick(POOL.num) });
        case 'tuple': return doOp(v, 'tupleNew', { value: pick(POOL.num) });
        case 'set': return doOp(v, 'add', { value: pick(POOL.word, vals) });
        case 'dict': return doOp(v, 'put', { key: pick(POOL.key, v.items.map(x => x.k)), value: pick(POOL.num) });
        case 'record': { let k = 'field', n = 2; while (v.items.some(x => x.k === k)) k = 'field' + n++; return doOp(v, 'addField', { key: k, value: 'new' }); }
        case 'linked': return doOp(v, 'insertAfter', { value: pick(POOL.node, vals), after: vals.length ? vals[vals.length - 1] : undefined });
      }
    }
    function toolAct(v, it, which) {
      const k = v.items.indexOf(it);
      if (which === 'delete') {
        switch (v.kind) {
          case 'list': return doOp(v, 'removeAt', { index: k });
          case 'tuple': return reject(C(`del ${pathOf(v, 'py')}[${k}]\n# TypeError: 'tuple' object doesn't support item deletion`, `${pathOf(v, 'js')}.splice(${k}, 1);\n// TS2339: Property 'splice' does not exist on type 'readonly [...]'.`), 'Tuples can’t shrink. Make a new tuple instead.', elOf(it.id));
          case 'record': if (!v.type) return doOp(v, 'del', { key: it.k });
            return reject(C(`del ${pathOf(v, 'py')}.${it.k}\n# a dataclass field can't be removed`, `delete ${pathOf(v, 'js')}.${it.k};\n// TS2790: The operand of a 'delete' operator must be optional.`), `<b>${esc(v.type || 'Record')}</b> fields can’t be removed`, elOf(it.id));
          case 'set': return doOp(v, 'discard', { value: it.v });
          case 'dict': return doOp(v, 'del', { key: it.k });
          case 'linked': return doOp(v, 'llRemove', { value: it.v });
        }
      } else {
        switch (v.kind) {
          case 'list': return doOp(v, 'insert', { index: k, value: pick(POOL.num) });
          case 'tuple': return doOp(v, 'tupleSet', { index: k, value: pick(POOL.num) });
          case 'linked': return doOp(v, 'insertAfter', { after: it.v, value: pick(POOL.node, v.items.map(x => x.v)) });
          default: return quick(v);
        }
      }
    }
    function editValue(v, it, nv) {
      const k = v.items.indexOf(it);
      switch (v.kind) {
        case 'list': return doOp(v, 'setAt', { index: k, value: nv });
        case 'dict': return doOp(v, 'put', { key: it.k, value: nv });
        case 'record': return doOp(v, 'setField', { key: it.k, value: nv });
        case 'linked': return doOp(v, 'llSet', { index: k, value: nv });
        case 'set': return doOp(v, 'replace', { value: it.v, with: nv });
      }
    }
    function startEdit(el, v, it, apply) {
      if (isCode(it.v)) { toast('This is code, not a value. Change it in a <b>Text Editor</b>.', 'err'); return; }
      el.contentEditable = 'true'; el.classList.add('editing');
      el.textContent = String(it.v); el.focus();
      document.getSelection().selectAllChildren(el);
      let done = false;
      const finish = commit => {
        if (done) return; done = true;
        const txt = el.textContent.trim();
        el.contentEditable = 'false'; el.classList.remove('editing');
        const nv = parse(txt);
        if (!commit || txt === '' || nv === it.v) { render(); refresh(); return; }
        if (!(apply ? apply(nv, txt) : editValue(v, it, nv))) render();
      };
      el.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); finish(true); } else if (ev.key === 'Escape') finish(false); });
      el.addEventListener('blur', () => finish(true), { once: true });
    }

    canvas.addEventListener('click', e => {
      if (busy) return;
      const sg = e.target.closest('[data-suggest]');
      if (sg) { const r = sg.dataset.suggest; r === 'graph' ? startGraph(sg.dataset.target) : setRep(r, sg.dataset.target); return; }
      const dm = e.target.closest('[data-dismiss]');
      if (dm) { dismissed.add(dm.dataset.dismiss); updateDetect(); return; }
      const tg = e.target.closest('[data-toggle]');
      if (tg) { toggle(tg.dataset.toggle); return; }
      const btn = e.target.closest('[data-act]');
      const cardEl = e.target.closest('[data-var]');
      if (btn && cardEl) {
        const v = getVar(btn.dataset.target || cardEl.dataset.var);
        switch (btn.dataset.act) {
          case 'quick': quick(v); break;
          case 'pin': pin(v.id); break;
          case 'unpin': unpin(v.id); break;
          case 'focus': { const c = cardOf(v.id); if (c) { c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); ring(c, '#4a8cff'); } break; }
          case 'drop': doOp(v, 'drop'); break;
        }
        return;
      }
      let itemEl = e.target.closest('[data-item]');
      // A click on a nested block's own header selects that nested Collection, not the Item holding it.
      if (itemEl && cardEl && itemEl.contains(cardEl)) itemEl = null;
      if (itemEl && (tool === 'insert' || tool === 'delete')) {
        const v = getVar(itemEl.parentElement.closest('[data-var]').dataset.var);
        toolAct(v, v.items.find(x => x.id === itemEl.dataset.item), tool);
        return;
      }
      if (itemEl) select({ varId: itemEl.parentElement.closest('[data-var]').dataset.var, itemId: itemEl.dataset.item });
      else if (cardEl) select({ varId: cardEl.dataset.var });
      else select(null);
    });
    canvas.addEventListener('dblclick', e => {
      if (busy || tool !== 'select') return;
      const head = e.target.closest('.dv-card-h');
      if (head) { const v = getVar(head.closest('[data-var]').dataset.var); if (e.target.closest('.dv-name') && v && v.name) renameColl(v); return; }
      const key = e.target.closest('.dv-k, .dv-f');
      if (key) return renameKey(key.closest('[data-item]'));
      const el = e.target.closest('.dv-cell, .dv-chip, .dv-v, .dv-nv');
      if (!el || el.querySelector('.dv-nest, .dv-sum') || e.target.closest('.dv-nest-h')) return;
      editItem(el.closest('[data-item]'), el);
    });
    function renameColl(v) {
      const el = cardOf(v.id)?.querySelector(':scope > .dv-card-h .dv-name');
      if (el && v.name) startEdit(el, v, { v: v.name }, (_, text) => doOp(v, 'rename', { to: text }));
    }
    function renameKey(itemEl) {
      const v = getVar(itemEl.parentElement.closest('[data-var]').dataset.var), it = v.items.find(x => x.id === itemEl.dataset.item);
      const el = itemEl.querySelector(':scope > .dv-k, :scope > .dv-f');
      if (!el || !it) return;
      if (isColl(it.k)) return toast('This key is a collection. Change it in a <b>Text Editor</b>.', 'err');
      startEdit(el, v, { v: it.k }, (nv, text) => doOp(v, 'rekey', { key: it.k, to: v.kind === 'record' || typeof it.k === 'string' ? text.replace(/^(['"])(.*)\1$/, '$2') : nv }));
    }
    function editItem(itemEl, el = [itemEl, ...itemEl.querySelectorAll('.dv-cell, .dv-chip, .dv-v, .dv-nv')].filter(x => x.matches('.dv-cell, .dv-chip, .dv-v, .dv-nv')).pop()) {
      const v = getVar(itemEl.parentElement.closest('[data-var]').dataset.var), it = v.items.find(x => x.id === itemEl.dataset.item);
      if (!el || !it || isColl(it.v)) return;
      if (v.kind === 'tuple') return doOp(v, 'tupleSet', { index: v.items.indexOf(it), value: it.v });
      startEdit(el, v, it);
    }
    // What is selected goes one place on or back: a card among the cards, an Item in its list.
    function shift(dir) {
      const v = sel && getVar(sel.varId);
      if (!v || busy) return false;
      const items = sel.itemId ? v.kind === 'list' && v.items : v.name && S.vars;
      if (!items) return false;
      const from = items.findIndex(x => x.id === (sel.itemId || v.id)), to = from + dir;
      if (from < 0 || !items[to]) return false;
      doOp(v, sel.itemId ? 'move' : 'place', sel.itemId ? { from, to } : { to });
      (sel && (sel.itemId ? elOf(sel.itemId) : cardOf(sel.varId)))?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return true;
    }
    const shiftItems = (list, x) => [...(list.indexOf(x) > 0 ? [{ label: 'Move Earlier', detail: 'Alt+Up', run: () => shift(-1) }] : []), ...(list.indexOf(x) < list.length - 1 ? [{ label: 'Move Later', detail: 'Alt+Down', run: () => shift(1) }] : [])];
    // A right-click selects what is under it, and offers what the tools and the card's buttons do.
    if (host) canvas.addEventListener('contextmenu', e => {
      if (busy || o.compact || GRAPHISH.has(o.rep) || e.target.isContentEditable) return;
      const cardEl = e.target.closest('[data-var]');
      let itemEl = e.target.closest('[data-item]');
      if (itemEl && cardEl && itemEl.contains(cardEl)) itemEl = null;
      const v = cardEl && getVar(itemEl ? itemEl.parentElement.closest('[data-var]').dataset.var : cardEl.dataset.var);
      if (!v) return;
      e.preventDefault();
      const it = itemEl && v.items.find(x => x.id === itemEl.dataset.item);
      select(it ? { varId: v.id, itemId: it.id } : { varId: v.id });
      host.menu({ x: e.clientX, y: e.clientY }, [
        ...(it ? [
          { header: 'Value' },
          ...(isColl(it.v) ? [] : [{ label: 'Edit', detail: 'Enter', run: () => { const el = elOf(it.id); if (el) editItem(el); } }]),
          ...(v.kind === 'dict' || (v.kind === 'record' && !v.type) ? [{ label: v.kind === 'dict' ? 'Rename Key' : 'Rename Field', run: () => { const el = elOf(it.id); if (el) renameKey(el); } }] : []),
          'separator', ...host.editMenu(), 'separator',
          { label: 'Insert Another Here', run: () => toolAct(v, it, 'insert') },
          ...(v.kind === 'list' ? shiftItems(v.items, it) : []),
          { label: 'Delete', detail: 'Delete', run: () => toolAct(v, it, 'delete') },
          'separator',
        ] : []),
        { header: pathOf(v) },
        ...(it ? [] : [...host.editMenu(), 'separator']),
        { label: 'Add a Value', run: () => quick(v) },
        ...(cardEl.querySelector(':scope > .dv-card-h [data-act="drop"]') ? [{ label: 'Rename Collection', detail: 'F2', run: () => renameColl(v) }, ...(it ? [] : shiftItems(S.vars, v)), { label: 'Delete Collection', detail: it ? '' : 'Delete', run: () => doOp(v, 'drop') }] : []),
      ]);
    });
    canvas.addEventListener('pointerdown', e => {
      if (busy || e.button !== 0 || tool !== 'select') return;
      if (e.target.closest('[data-toggle], [data-act]')) return;
      const head = e.target.closest('.dv-card-h');
      if (head) return dragCard(e, head);
      const cell = e.target.closest('.dv-cell');
      if (!cell || cell.isContentEditable) return;
      const nest = e.target.closest('.dv-nest');
      if (nest && cell.contains(nest)) return;   // grabbed nested content, not this cell
      const owner = cell.parentElement.closest('[data-var]'), v = getVar(owner.dataset.var);
      const from = v.items.findIndex(it => it.id === cell.dataset.item);
      const seq = cell.closest('.dv-seq');
      const others = [...seq.querySelectorAll(':scope > .dv-slot > .dv-cell')].filter(c => c !== cell);
      if (!others.length) return;
      const rows = seq.classList.contains('rows');
      const sx = e.clientX, sy = e.clientY;
      let to = from, marker = null;
      const putBack = () => { const first = snapshot(); render(); play(first); };
      // The shared drag (drag.js): 5px to start, Esc puts the Item back.
      track(e, {
        threshold: 5,
        start() {
          if (v.kind === 'tuple') { reject(C(`${pathOf(v, 'py')}.sort()\n# AttributeError: 'tuple' object has no attribute 'sort'`, `${pathOf(v, 'js')}.sort();\n// TS2339: Property 'sort' does not exist on type 'readonly [...]'.`), 'Tuples can’t be reordered', cell); return false; }
          cell.classList.add('dragging');
          marker = document.createElement('div'); marker.className = 'dv-marker' + (rows ? ' h' : ''); overlay.appendChild(marker);
        },
        move(ev) {
          cell.style.translate = `${ev.clientX - sx}px ${ev.clientY - sy}px`;
          to = others.filter(c => { const r = c.getBoundingClientRect(); return rows ? ev.clientY > r.top + r.height / 2 : (ev.clientY > r.bottom + 4 || (ev.clientY > r.top - 12 && ev.clientX > r.left + r.width / 2)); }).length;
          const base = canvas.getBoundingClientRect();
          const ref = others[Math.min(to, others.length - 1)].getBoundingClientRect();
          if (rows) {
            const y = to < others.length ? ref.top - 3 : ref.bottom + 1;
            Object.assign(marker.style, { left: ref.left - base.left + 'px', top: y - base.top + 'px', width: ref.width + 'px', height: '3px' });
          } else {
            const x = to < others.length ? ref.left - 4 : ref.right + 2;
            Object.assign(marker.style, { left: x - base.left + 'px', top: ref.top - base.top + 'px', height: ref.height + 'px' });
          }
        },
        drop() { marker.remove(); if (to !== from) doOp(v, 'move', { from, to }); else putBack(); },
        cancel() { marker.remove(); putBack(); },
      });
    });
    // A card goes by its header. The line shows where it would land: beside a card, or above it when there is one column.
    function dragCard(e, head) {
      const el = head.closest('.dv-card'), v = getVar(el.dataset.var);
      const others = [...grid.querySelectorAll(':scope > .dv-card:not(.pinned)')].filter(c => c !== el);
      if (o.compact || !v || !v.name || !others.length || e.target.isContentEditable) return;
      const from = S.vars.indexOf(v), sx = e.clientX, sy = e.clientY;
      let to = from, marker = null, last = e, timer = 0, top = 0, most = 0;
      let box = main; while (box && box.scrollHeight <= box.clientHeight + 1) box = box.parentElement;
      const end = () => { clearInterval(timer); marker?.remove(); };
      const putBack = () => { const first = snapshot(); render(); play(first); };
      function follow() {
        const { clientX: x, clientY: y } = last;
        el.style.translate = `${x - sx}px ${y - sy + (box ? box.scrollTop - top : 0)}px`;
        const rects = others.map(c => c.getBoundingClientRect()), far = r => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
        const i = rects.reduce((b, r, j) => (far(r) < far(rects[b]) ? j : b), 0), r = rects[i];
        const column = getComputedStyle(grid).gridTemplateColumns.split(' ').length < 2;
        const after = column ? y > r.top + r.height / 2 : x > r.left + r.width / 2;
        to = i + (after ? 1 : 0);
        const base = canvas.getBoundingClientRect();
        marker.className = `dv-marker${column ? ' h' : ''}`;
        Object.assign(marker.style, column
          ? { left: r.left - base.left + 'px', top: (after ? r.bottom + 4 : r.top - 7) - base.top + 'px', width: r.width + 'px', height: '3px' }
          : { left: (after ? r.right + 4 : r.left - 7) - base.left + 'px', top: r.top - base.top + 'px', width: '3px', height: r.height + 'px' });
      }
      track(e, {
        start() {
          el.classList.add('dragging'); top = box ? box.scrollTop : 0; most = box ? box.scrollHeight - box.clientHeight : 0;
          marker = document.createElement('div'); overlay.appendChild(marker);
          // Near an edge the cards go by, for one that is out of sight.
          timer = setInterval(() => {
            if (!box) return;
            const r = box.getBoundingClientRect(), by = last.clientY < r.top + 36 ? -14 : last.clientY > r.bottom - 36 ? 14 : 0, was = box.scrollTop;
            // The card that is held makes the page longer: not further than it was.
            if (by) box.scrollTop = Math.min(most, box.scrollTop + by);
            if (box.scrollTop !== was) follow();
          }, 30);
        },
        move(ev) { last = ev; follow(); },
        drop() { end(); if (to === from || !doOp(v, 'place', { to })) putBack(); },
        cancel() { end(); putBack(); },
      });
    }
    const onKeyDown = e => {
      if (o.compact || !main.isConnected) return;
      // In the app, keys reach only the focused Area's editor, and Undo/Redo belong to the app's keymap.
      if (host && !host.focused()) return;
      const t = e.target;
      if (t.isContentEditable || /INPUT|SELECT|TEXTAREA/.test(t.tagName)) return;
      // Undo is the same in every Representation; Delete in the Graph is the Graph's own gesture.
      if (!host && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); jumpTo(e.shiftKey ? cur + 1 : cur - 1); }
      else if (!host && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); jumpTo(cur + 1); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel && sel.itemId && !GRAPHISH.has(o.rep)) {
        const v = getVar(sel.varId); toolAct(v, v.items.find(x => x.id === sel.itemId), 'delete');
      }
      // A whole card: the same keys, for the collection.
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !sel.itemId && o.rep === 'cards') { const v = getVar(sel.varId); if (v && v.name) doOp(v, 'drop'); }
      else if (e.key === 'F2' && !busy && sel && !sel.itemId && o.rep === 'cards') { const v = getVar(sel.varId); if (v && v.name) { e.preventDefault(); renameColl(v); } }
      else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && o.rep === 'cards' && /^Arrow/.test(e.key) && sel) { e.preventDefault(); shift(/Right|Down/.test(e.key) ? 1 : -1); }
      // The arrows go to the next value, and Enter edits it, as in a list or a spreadsheet.
      else if (!busy && !e.ctrlKey && !e.metaKey && !e.altKey && sel && sel.itemId && !GRAPHISH.has(o.rep) && t.tagName !== 'BUTTON' && /^(Enter|F2|Arrow(Left|Right|Up|Down))$/.test(e.key)) {
        const v = getVar(sel.varId), el = elOf(sel.itemId);
        if (!v || !el) return;
        e.preventDefault();
        if (!e.key.startsWith('Arrow')) return editItem(el);
        const next = v.items[v.items.findIndex(x => x.id === sel.itemId) + (/Right|Down/.test(e.key) ? 1 : -1)];
        if (next) { select({ varId: v.id, itemId: next.id }); elOf(next.id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      }
    };
    document.addEventListener('keydown', onKeyDown);

    // ---------- Operation timeline ----------
    function jumpTo(i) {
      if (busy || i < 0 || i >= hist.length || i === cur) return;
      if (host) {
        // One Undo history: step through it until this Document is at step i (fromHost moves `cur`).
        // Steps of other Documents or the Layout made in between are undone or redone too.
        for (let guard = 0; cur !== i && guard < 400; guard++) (cur > i ? host.undo : host.redo)();
        return;
      }
      const first = snapshot();
      S = clone(hist[i].state); cur = i;
      lastCode = hist[i].code;
      // Undoing past the moment a graph got its schema (or its Bindings) leaves nothing to draw: back to Cards.
      if (!repFits(S)) { setRep('cards'); return; }
      render(true); play(first);
      refresh();
    }
    // Replay is the Step-through engine's 'replay' over the timeline, so it gets the same Step bar:
    // pause, single steps, speed, Finish, and Stop (which returns to where you were). It covers the steps around
    // the current one that the Representation on screen can draw: a Graph starts where its graph was loaded.
    function replayRange() {
      let a = cur, b = cur;
      while (a > 0 && repFits(hist[a - 1].state)) a--;
      while (b < hist.length - 1 && repFits(hist[b + 1].state)) b++;
      return [a, b];
    }
    function replay() {
      const [a, b] = replayRange();
      if (busy) return false;
      if (a === b) { toast('Nothing to replay here yet.'); return false; }
      const from = cur;
      let pos = cur;
      // In the app, Replay only shows the old states; the Document changes only if it is finished.
      const go = i => { if (!hist[i]) return; busy = false; if (host) showState(clone(hist[i].state), hist[i].code); else jumpTo(i); busy = true; refresh(); };
      const t = { kind: 'timeline', length: b - a + 1, label: i => hist[a + i].label, goto: i => { pos = a + i; } };
      busy = true; refresh();
      return stepper.run(Steps.get('replay'), t, null, {
        show(step, { fast }) { if (!fast) go(pos); },
        end(sum) {
          if (host) { go(cur); busy = false; if (sum) jumpTo(b); }   // `cur` follows the Document
          else go(sum ? b : from);
          busy = false; refresh();
          toast(sum ? sum.text : host && cur !== from ? 'Stopped, because the data changed.' : 'Stopped. Back where you were.');
        },
      });
    }
    // ---------- Representations ----------
    // One menu for every way of drawing the data. Each Representation has a fit test (so the editor can
    // suggest it), a renderer, and turns its own gestures into ordinary Operations: one Undo, one timeline,
    // one Code echo, one Selection, whichever Representation is on screen.
    const REPS = [['cards', 'Cards'], ['table', 'Table'], ['plot', 'Plot'], ['graph', 'Graph'], ['matrix', 'Matrix'], ['tree', 'Tree']];
    const GRAPHISH = new Set(['graph', 'matrix', 'tree']);
    const target = { table: null, graph: null };   // which Binding (Table, Plot) or pair of Bindings (graph family) is shown
    const dismissed = new Set();
    let gv = null, gvHost = null, gvSide = null, gvPk = null, fromGraph = false, setup = null, lastAvail = '';
    const ghdr = document.createElement('span'); ghdr.className = 'dv-ghdr';   // the Graph's own header controls
    const varNamed = n => S.vars.find(v => v.name === n);
    const toJS = v => !isColl(v) ? v : (v.kind === 'dict' || v.kind === 'record') ? Object.fromEntries(v.items.map(it => [String(it.k), toJS(it.v)])) : v.items.map(it => toJS(it.v));
    const isRec = v => isColl(v) && (v.kind === 'dict' || v.kind === 'record');
    const recordsOf = v => !!v && ['list', 'tuple', 'dict'].includes(v.kind) && v.items.length >= 2 && v.items.every(it => isRec(it.v));

    // --- Fit tests ---
    function tableCands() {
      return S.vars.filter(recordsOf).map(v => {
        const recs = v.items.map(it => toJS(it.v)), shared = Object.keys(recs[0]).filter(k => recs.every(r => k in r));
        return { v, shared, fields: new Set(recs.flatMap(Object.keys)).size };
        // Records that leave out what is usual share little more than an id: still one row each.
      }).filter(c => c.shared.length >= 1 && c.fields >= 2);
    }
    // Two numbers to put a record between.
    const plotCands = () => tableCands().filter(c => numberFields(plotRows(c.v)).length >= 2);
    // Nodes are a Mapping of Records, or a Sequence of Records keyed by a unique text field.
    const KEY_FIELDS = ['id', 'key', 'slug', 'code', 'name'];
    function nodeSets() {
      return S.vars.filter(recordsOf).map(v => {
        if (v.kind === 'dict') return { v, key: null, keys: v.items.map(it => String(it.k)) };
        const recs = v.items.map(it => toJS(it.v));
        const kf = KEY_FIELDS.find(f => recs.every(r => typeof r[f] === 'string') && new Set(recs.map(r => r[f])).size === recs.length);
        return kf ? { v, key: kf, keys: recs.map(r => r[kf]) } : null;
      }).filter(Boolean);
    }
    const PAIRS = [['from', 'to'], ['source', 'target'], ['before', 'after'], ['parent', 'child'], ['src', 'dst'], ['start', 'end'], ['prerequisite', 'course']];
    const graphReady = () => !o.compact && !!GraphView;
    function detectGraphs() {
      if (!graphReady()) return [];
      const out = [];
      const lists = S.vars.filter(v => (v.kind === 'list' || v.kind === 'tuple') && v.items.length && v.items.every(it => isRec(it.v)));
      nodeSets().forEach(ns => {
        const keys = new Set(ns.keys);
        lists.forEach(l => {
          if (l === ns.v) return;
          const recs = l.items.map(it => toJS(it.v));
          const fields = [...new Set(recs.flatMap(r => Object.keys(r)))];
          const refs = fields.filter(f => recs.filter(r => typeof r[f] === 'string' && keys.has(r[f])).length >= Math.max(1, Math.ceil(recs.length * .8)));
          if (refs.length < 2) return;
          const pair = PAIRS.find(([a, b]) => refs.includes(a) && refs.includes(b)) || [refs[0], refs[1]];
          out.push({ nodes: ns.v.name, nodeKey: ns.key, connections: l.name, from: pair[0], to: pair[1], refs, pk: ns.v.name + '|' + l.name });
        });
      });
      return out;
    }
    const plural = w => /(s|x|ch|sh)$/.test(w) ? w + 'es' : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's';
    function fits() {
      const out = [];
      detectGraphs().forEach(c => out.push({ rep: 'graph', target: c.pk, score: .9, btn: 'Show as Graph',
        why: S.schemas[c.pk] ? `<b>${esc(c.nodes)}</b> and <b>${esc(c.connections)}</b> are set up to be drawn as a graph.`
          : `<b>${esc(c.nodes)}</b> and <b>${esc(c.connections)}</b> look like a graph: each record in <b>${esc(c.connections)}</b> links two ${c.nodeKey ? `<code>${esc(c.nodeKey)}</code>s` : 'keys'} of <b>${esc(c.nodes)}</b> through <code>${esc(c.from)}</code> → <code>${esc(c.to)}</code>.` }));
      tableCands().filter(c => c.shared.length >= 2).forEach(c => out.push({ rep: 'table', target: c.v.name, score: c.v.kind === 'dict' ? .55 : .6, btn: 'Show as Table',
        why: `<b>${esc(c.v.name)}</b> holds ${c.v.items.length} records with the same fields (${c.shared.slice(0, 3).map(f => `<code>${esc(f)}</code>`).join(', ')}${c.shared.length > 3 ? '…' : ''}): a Table shows one row each.` }));
      return out.sort((a, b) => b.score - a.score);
    }
    const available = () => new Set(['cards', ...(tableCands().length ? ['table'] : []), ...(plotCands().length ? ['plot'] : []), ...(detectGraphs().length ? ['graph', 'matrix', 'tree'] : [])]);
    function updateDetect() {
      const el = canvas.querySelector('.dv-detect'); if (!el) return;
      const f = o.rep === 'cards' && !o.compact ? fits().find(x => !dismissed.has(x.rep + '|' + x.target)) : null;
      if (!f) { el.hidden = true; return; }
      el.hidden = false;
      el.innerHTML = `<span class="dv-detect-ic">${f.rep === 'graph' ? '⤳' : '▦'}</span><span>${f.why}</span><button class="dv-op dv-detect-btn" data-suggest="${f.rep}" data-target="${esc(f.target)}">${f.btn}</button><button class="dv-x dv-detect-x" data-dismiss="${f.rep}|${esc(f.target)}" title="Not now">${ICON.close}</button>`;
    }

    // --- Graph schema: inferred from the values, confirmed by the user, then saved with the data ---
    const cap1 = s => s ? s[0].toUpperCase() + s.slice(1) : s;
    const singular = s => s.endsWith('ies') ? s.slice(0, -3) + 'y' : /(ss|x|ch|sh)es$/.test(s) ? s.slice(0, -2) : s.endsWith('s') && !s.endsWith('ss') ? s.slice(0, -1) : s;
    const mostCommon = a => { const c = new Map(); a.forEach(x => c.set(x, (c.get(x) || 0) + 1)); return [...c].sort((x, y) => y[1] - x[1])[0][0]; };
    // Infer a Quality declaration from the values a field actually holds. quality=false: a per-way
    // Quality (a key inside `when` / `whenBack`), which has no default (unset means "any") and no encoding.
    function inferType(key, vals, quality) {
      const present = vals.filter(v => v !== undefined && v !== null), label = cap1(key.replace(/_/g, ' '));
      if (!present.length) return null;
      if (present.every(v => typeof v === 'boolean')) return quality ? { key, label, type: 'bool', default: false, encode: 'badge' } : { key, label, type: 'choice', options: ['true', 'false'] };
      if (present.every(v => typeof v === 'number')) {
        if (quality && present.every(v => v >= 0 && v <= 1) && present.some(v => v > 0 && v < 1)) return { key, label, type: 'percent', default: 1, encode: 'opacity' };
        return quality ? { key, label, type: 'number', default: 0, encode: 'badge', badge: `${label} {v}` } : { key, label, type: 'number' };
      }
      if (present.every(v => typeof v === 'string')) {
        const d = [...new Set(present)];
        if (present.length === vals.length && d.length <= 6 && d.length < present.length) return quality ? { key, label, type: 'choice', options: d, default: mostCommon(present), encode: 'badge' } : { key, label, type: 'choice', options: d };
        if (!quality && d.length <= 4) return { key, label, type: 'choice', options: d };
        return quality ? { key, label, type: 'text', default: '', encode: 'badge' } : { key, label, type: 'text' };
      }
      return quality ? { key, label, type: 'text', default: '', encode: 'none' } : null;   // lists and objects: kept, not drawn
    }
    const nodeRecs = c => { const v = varNamed(c.nodes); return v ? v.items.map(it => toJS(it.v)) : []; };
    const nodeKeys = c => { const v = varNamed(c.nodes); return !v ? [] : c.nodeKey ? v.items.map(it => String(toJS(it.v)[c.nodeKey])) : v.items.map(it => String(it.k)); };
    // Progress is data too: a Set (or list) Binding whose values are all node keys.
    function progressCands(c) {
      const keys = new Set(nodeKeys(c));
      return S.vars.filter(v => v.name !== c.nodes && v.name !== c.connections && ['set', 'list', 'tuple'].includes(v.kind) && v.items.length && v.items.every(it => typeof it.v === 'string' && keys.has(it.v))).map(v => v.name);
    }
    function guessSchema(c, over = {}) {
      const recs = nodeRecs(c), conns = toJS(varNamed(c.connections));
      const nf = [...new Set(recs.flatMap(r => Object.keys(r)))].filter(f => f !== c.nodeKey);
      const prefer = (cs, names) => names.map(n => cs.find(f => f.toLowerCase() === n)).find(Boolean) || cs[0] || null;
      const strF = nf.filter(f => recs.every(r => typeof r[f] === 'string'));
      const intF = nf.filter(f => recs.every(r => Number.isInteger(r[f]) && r[f] >= 0 && r[f] <= 20) && new Set(recs.map(r => r[f])).size >= 2);
      const label = 'label' in over ? over.label : prefer(strF, ['name', 'title', 'label']) || c.nodeKey;
      const grpF = nf.filter(f => f !== label && (recs.every(r => Array.isArray(r[f]) && r[f].every(x => typeof x === 'string')) || (recs.every(r => typeof r[f] === 'string') && new Set(recs.map(r => r[f])).size < recs.length)));
      const tier = 'tier' in over ? over.tier : prefer(intF, ['stage', 'tier', 'level', 'year', 'step', 'rank', 'depth']);
      const group = 'group' in over ? over.group : prefer(grpF, ['group', 'type', 'category', 'kind', 'element', 'elements', 'dept', 'department', 'branch', 'phase', 'team']);
      const reserved = new Set([c.from, c.to, 'id', 'direction', 'when', 'whenBack', 'requires']);
      const whens = conns.flatMap(r => [r.when, r.whenBack]).filter(w => w && typeof w === 'object' && !Array.isArray(w));
      const perWay = [...new Set(whens.flatMap(w => Object.keys(w)))].map(k => inferType(k, whens.map(w => w[k]).filter(v => v !== undefined), false)).filter(Boolean).map(q => Object.assign({ perWay: true }, q));
      const qualities = perWay.concat([...new Set(conns.flatMap(r => Object.keys(r)))].filter(k => !reserved.has(k) && !perWay.some(q => q.key === k)).map(k => inferType(k, conns.map(r => r[k]), true)).filter(Boolean));
      // A Progress Binding: one that exists, or a new Set (named "reached") when the records have `requires`.
      const pc = progressCands(c);
      const progress = 'progress' in over ? over.progress : (pc[0] || (conns.some(r => Array.isArray(r.requires)) ? 'reached' : ''));
      const bind = { nodes: c.nodes, connections: c.connections, from: c.from, to: c.to };
      if (c.nodeKey) bind.key = c.nodeKey;
      return {
        bind,
        node: { noun: over.noun || singular(c.nodes.replace(/_?\d+$/, '') || c.nodes), label, tier: tier || null, tierLabel: tier ? cap1(tier) : 'Step', group: group || null, colors: {} },
        relations: { forward: 'forward', backward: 'backward', lateral: 'sideways' },
        progress: progress ? { bind: progress, label: cap1(progress), view: 'Progress view' } : null,
        qualities,
      };
    }
    const curSchema = () => target.graph && S.schemas[target.graph];
    const graphOk = s => !!(varNamed(s.bind.nodes) && varNamed(s.bind.connections));
    function startGraph(pk, rep = 'graph') {
      const cands = detectGraphs(), c = cands.find(x => x.pk === pk) || cands[0];
      if (!c) return;
      if (S.schemas[c.pk]) setRep(rep, c.pk); else openSetup(c.pk, undefined, rep);
    }
    function openSetup(pk, over, thenRep = 'graph') {
      const cands = detectGraphs(), found = cands.find(c => c.pk === pk) || cands[0];
      if (!found) return;
      const cand = Object.assign({}, found), saved = S.schemas[cand.pk];
      if (saved) { cand.from = saved.bind.from; cand.to = saved.bind.to; }
      setup = { cand, over: over || (saved ? overFrom(saved) : {}), thenRep };
      drawSetup(true);
    }
    const overFrom = sc => ({ label: sc.node.label, tier: sc.node.tier, group: sc.node.group, noun: sc.node.noun, progress: sc.progress ? (sc.progress.bind || '') : '' });
    function drawSetup(animate) {
      main.querySelector('.dv-gsetup')?.remove();
      if (!setup) return;
      const { cand, over } = setup, cands = detectGraphs(), sch = guessSchema(cand, over);
      const nf = [...new Set(nodeRecs(cand).flatMap(r => Object.keys(r)))];
      const pc = progressCands(cand), pv = sch.progress ? sch.progress.bind : '';
      const progOpts = [['', '— none'], ...pc.map(n => [n, n]), ...(pv && !pc.includes(pv) ? [[pv, `new set: ${pv}`]] : []), ...(!pc.length && pv !== 'reached' ? [['reached', 'new set: reached']] : [])];
      const pick = (name, list, val) => `<select class="field dv-in" data-gs="${name}">${list.map(([v, l]) => `<option value="${esc(v)}"${v === (val ?? '') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      const box = document.createElement('div');
      box.className = 'dv-gsetup';
      box.innerHTML = `<div class="dv-gs-card">
        <div class="dv-gs-h">${S.schemas[cand.pk] ? 'Set Up Graph' : 'Show as Graph'} <span class="dv-dim">· ${S.schemas[cand.pk] ? 'which fields it is drawn from. Colours and words are in Properties.' : 'worked out from the data. Correct anything that’s wrong; colours and words can be changed afterwards, in Properties.'}</span></div>
        <div class="dv-gs-grid">
          <div class="dv-gs-col"><div class="dv-sub">Where the graph is</div>
            <div class="row"><label>Data</label>${pick('cand', cands.map(c => [c.pk, `${c.nodes} + ${c.connections}`]), cand.pk)}</div>
            <div class="row"><label>From field</label>${pick('from', cand.refs.map(f => [f, f]), sch.bind.from)}</div>
            <div class="row"><label>To field</label>${pick('to', cand.refs.map(f => [f, f]), sch.bind.to)}</div></div>
          <div class="dv-gs-col"><div class="dv-sub">How nodes are drawn</div>
            <div class="row"><label>Label</label>${pick('label', nf.map(f => [f, f]), sch.node.label)}</div>
            <div class="row"><label>Tier</label>${pick('tier', [['', '— derive from connections'], ...nf.map(f => [f, f])], sch.node.tier || '')}</div>
            <div class="row"><label>Colour by</label>${pick('group', [['', '— none'], ...nf.map(f => [f, f])], sch.node.group || '')}</div>
            <div class="row"><label>Progress</label>${pick('progress', progOpts, pv)}</div></div>
        </div>
        <div class="dv-sub">Found in the data</div>
        <div class="dv-gs-found">
          <div><b>${nodeKeys(cand).length}</b> ${esc(plural(sch.node.noun))}${cand.nodeKey ? ` keyed by <code>${esc(cand.nodeKey)}</code>` : ''} · <b>${varNamed(cand.connections).items.length}</b> connections${sch.node.tier ? '' : ' · tiers will be <i>derived</i>'}${pc.length ? ` · progress already in <code>${esc(pc[0])}</code>` : ''}</div>
          ${S.schemas[cand.pk] || !sch.qualities.length ? '' : `<div><span class="dv-gs-k">Connections</span>${sch.qualities.map(q => `<span class="eg-qchip" title="${q.perWay ? 'Each direction has its own' : 'One for each connection'}. How it is drawn can be changed afterwards, in Properties.">${esc(q.label)}</span>`).join(' ')}</div>`}
        </div>
        <div class="dv-gs-btns"><button class="dv-op" data-gs-act="cancel">Cancel</button><button class="dv-op primary" data-gs-act="open">${S.schemas[cand.pk] ? 'OK' : 'Open as Graph'}</button></div></div>`;
      main.scrollTop = 0;
      main.appendChild(box);
      if (animate) M.enter(box.firstElementChild, { style: 'rise', duration: D() * .7 });
      box.addEventListener('change', e => {
        const k = e.target.dataset.gs; if (!k) return;
        if (k === 'cand') setup = Object.assign({}, setup, { cand: Object.assign({}, detectGraphs().find(x => x.pk === e.target.value)), over: {} });
        else if (k === 'from' || k === 'to') setup.cand = Object.assign({}, setup.cand, { [k]: e.target.value });
        else setup.over[k] = (k === 'tier' || k === 'group') ? (e.target.value || null) : e.target.value;
        drawSetup(false);
      });
      box.addEventListener('click', e => {
        const a = e.target.closest('[data-gs-act]'); if (!a) return;
        if (a.dataset.gsAct === 'cancel') { setup = null; box.remove(); return; }
        const schema = guessSchema(setup.cand, setup.over), rep = setup.thenRep, pk = setup.cand.pk;
        // Remapping keeps what the setup panel can't edit: Qualities, colours, tier names, relation words.
        const prev = S.schemas[pk];
        if (prev) {
          ['tierNames', 'colors', 'subtitle'].forEach(k => { if (prev.node[k]) schema.node[k] = prev.node[k]; });
          if (prev.node.tier === schema.node.tier) schema.node.tierLabel = prev.node.tierLabel;
          schema.relations = prev.relations; schema.qualities = prev.qualities;
          if (prev.progress && schema.progress && prev.progress.bind === schema.progress.bind) schema.progress = prev.progress;
        }
        setup = null; box.remove();
        saveSchema(pk, schema);
        unmountGraph();
        setRep(rep, pk);
      });
    }
    // Saving a schema is an Operation like any other: it is part of the data, so Undo covers it.
    function saveSchema(pk, schema) {
      if (!direct) return host.run('dataviz.schema', { graph: pk, schema });
      const pb = schema.progress && schema.progress.bind, makeSet = pb && !varNamed(pb);
      const was = !!S.schemas[pk];
      const code = C(`# ${was ? 'updated' : 'saved'} the Graph schema for ${schema.bind.nodes} + ${schema.bind.connections}`, `// ${was ? 'updated' : 'saved'} the Graph schema for ${schema.bind.nodes} + ${schema.bind.connections}`);
      if (makeSet) { code.py += `\n${pb} = set()`; code.js += `\nconst ${pb} = new Set();`; }
      run(`${was ? 'remap' : 'show'} ${schema.bind.connections} as a graph`, code, () => {
        S.schemas[pk] = schema;
        if (makeSet) S.vars.push({ id: uid(), name: pb, kind: json() ? 'list' : 'set', items: [] });
      });
    }

    // --- Switching Representation ---
    function setRep(rep, tgt) {
      if (busy) return;
      if (GRAPHISH.has(rep)) {
        const cands = detectGraphs();
        const pk = tgt || (curSchema() && graphOk(curSchema()) ? target.graph : null) || (cands.find(c => S.schemas[c.pk]) || cands[0] || {}).pk;
        if (!pk) return;
        if (!S.schemas[pk]) { openSetup(pk, undefined, rep); return; }
        if (gv && gvPk !== pk) unmountGraph();
        target.graph = pk;
      } else if (rep === 'table' || rep === 'plot') {
        const names = (rep === 'plot' ? plotCands() : tableCands()).map(c => c.v.name), selName = sel && IDX.get(sel.varId) && !IDX.get(sel.varId).parent ? IDX.get(sel.varId).c.name : null;
        target.table = names.includes(tgt) ? tgt : names.includes(target.table) ? target.table : names.includes(selName) ? selName : names[0];
        if (!target.table) return;
      }
      if (gv) sel = selFromGraph(gv.selection) || sel;
      const was = o.rep;
      o.rep = rep;
      showRep(was);
    }
    function showRep(was) {
      const g = GRAPHISH.has(o.rep);
      canvas.style.display = o.rep === 'cards' ? '' : 'none';
      altView.style.display = o.rep === 'table' || o.rep === 'plot' ? '' : 'none';
      altView.classList.toggle('plot', o.rep === 'plot');
      if (!TOOL_TIPS[o.rep][tool]) setTool('select');   // a Tool this Representation has no meaning for
      toolbar();
      if (g) mountGraph(); else unmountGraph();
      if (GRAPHISH.has(o.rep) !== g) return;   // mounting failed and fell back to Cards
      main.scrollTop = 0;
      render(true); header(); refresh();
      const shown = g ? gvHost : o.rep === 'cards' ? canvas : altView;
      if (was !== undefined && was !== o.rep && shown && !(GRAPHISH.has(was) && g)) M.enter(shown, { style: 'rise', duration: D() * .7 });
    }
    function mountGraph() {
      const s = curSchema();
      if (!s || !graphOk(s)) { o.rep = 'cards'; showRep(); return; }
      if (gv && gvPk === target.graph) { gv.setRep(o.rep); const gs = selToGraph(); if (gs) gv.selectQuiet(gs); return; }
      unmountGraph();
      gvHost = document.createElement('div'); gvHost.className = 'dv-ghost'; main.appendChild(gvHost);
      let sideHost = null;
      // The Graph's panels and their listeners live in their own box, which this editor's side() fills.
      if (R.sidebar) { R.sidebar.innerHTML = ''; sideHost = document.createElement('div'); sideHost.className = 'dv-gside'; R.sidebar.appendChild(sideHost); }
      gvSide = sideHost;
      gvPk = target.graph;
      gv = GraphView.create({ main: gvHost, sidebar: sideHost, header: R.header ? ghdr : null }, {
        dataset: graphData(s), rep: o.rep, notation: graphNotation, notify: (h, k) => toast(h, k), stepper,
        motion: { reduced, speed: () => o.speed },   // the host's motion setting and speed, read live
        tool,
        // In the app, keys pressed in another Area are not for this one.
        focused: () => !host || host.focused(), menu: host && host.menu, editMenu: host && host.editMenu,
        onEdit: graphEdit,
        onSelect: g => { sel = selFromGraph(g); if (host) syncSel(); },
        onInfo: code => { lastCode = code; },
        onRep: r => setRep(r),
        onSide: () => side(),
      });
      const gs = selToGraph(); if (gs) gv.selectQuiet(gs);
    }
    function unmountGraph() {
      if (!gv && !gvHost) return;
      gv = null; gvPk = null; gvSide = null;
      if (gvHost) gvHost.remove();
      gvHost = null;
      ghdr.innerHTML = '';
    }
    // What the Graph view needs, read from the Bindings each time: nothing is copied and kept.
    function graphData(s) {
      const b = s.bind, nv = varNamed(b.nodes), cv = varNamed(b.connections);
      const nodes = {};
      nv.items.forEach(it => { const r = toJS(it.v); nodes[b.key ? String(r[b.key]) : String(it.k)] = r; });
      const pv = s.progress && s.progress.bind ? varNamed(s.progress.bind) : null;
      return { schema: s, nodes, conns: cv.items.map(it => ({ id: it.id, rec: toJS(it.v) })), progress: pv ? pv.items.map(it => String(it.v)) : [] };
    }
    const nodeItem = (s, key) => { const nv = varNamed(s.bind.nodes); return nv && nv.items.find(it => (s.bind.key ? String(toJS(it.v)[s.bind.key]) : String(it.k)) === String(key)); };
    // Values the Graph writes (Step-through code) are in the current Notation, like every Code echo.
    const graphNotation = {
      get label() { return LANG[codeLang(o.lang)].label; },
      lit: v => lit(fromJS(v), codeLang(o.lang), 0, 3),
    };
    // One Selection: a graph node is an Item of the nodes Binding, a connection an Item of the connections Binding.
    function selFromGraph(g) {
      const s = curSchema(); if (!g || !s) return null;
      if (g.type === 'edge') { const cv = varNamed(s.bind.connections); return cv && cv.items.some(it => it.id === g.id) ? { varId: cv.id, itemId: g.id } : null; }
      const nv = varNamed(s.bind.nodes), it = nodeItem(s, g.id);
      return it ? { varId: nv.id, itemId: it.id } : null;
    }
    function selToGraph() {
      const s = curSchema(); if (!sel || !s) return null;
      reindex();
      const nv = varNamed(s.bind.nodes), cv = varNamed(s.bind.connections);
      let varId = sel.varId, itemId = sel.itemId;
      while (varId && varId !== nv.id && varId !== cv.id) { const e = IDX.get(varId); if (!e || !e.parent) return null; itemId = e.parent.it.id; varId = e.parent.c.id; }
      if (!itemId) return null;
      if (varId === cv.id) return { type: 'edge', id: itemId };
      const it = nv.items.find(x => x.id === itemId);
      return it ? { type: 'node', id: s.bind.key ? String(toJS(it.v)[s.bind.key]) : String(it.k) } : null;
    }

    // --- Graph gestures become Operations ---
    // The Graph reports a snapshot after each gesture; the difference from the Bindings becomes ordinary
    // Operations (append, set a field, delete, add to a Set), recorded as one timeline step with one Code echo.
    // It is the same snapshot diff that turns a reloaded Document into Operations (DATA-VISUALIZER.md §3).
    // In the app a gesture is the Command `dataviz.graph`, with only what changed.
    let gesture = false;
    function graphEdit(snap, label) {
      if (direct) return applyGraph(snap, label, target.graph, true);
      const change = diffSnap(graphData(curSchema()), snap);
      if (!Object.keys(change).length) return;
      gesture = true;
      try { host.run('dataviz.graph', { graph: target.graph, label, change }); } finally { gesture = false; }
    }
    function applyGraph(snap, label, pk, drawn) {
      const b = snap.schema.bind;
      const nv = varNamed(b.nodes), cv = varNamed(b.connections);
      if (!nv || !cv) return;
      const py = [], js = [];
      const out = (p, j) => { py.push(p); js.push(j); };
      const L1 = (v, l) => lit(v, l, 0, 3);
      // The type of the Records in there: '' for plain objects, undefined if they are dicts.
      const typeOf = c => (v => v && (v.type || ''))(c.items.find(it => isColl(it.v) && it.v.kind === 'record')?.v);
      const wrap = (rec, type) => fromJS(type !== undefined ? Object.assign({ $record: type }, rec) : rec);
      reindex();
      const P = c => pathOf(c, 'py'), J = c => pathOf(c, 'js');
      const kl = (k, l) => lit(k, l);
      // Replace a whole Item of a list or dict.
      const replaceLine = (parent, it, v) => parent.kind === 'dict'
        ? out(`${P(parent)}[${kl(it.k, 'py')}] = ${L1(v, 'py')}`, `${J(parent)}.set(${kl(it.k, 'js')}, ${L1(v, 'js')});`)
        : out(`${P(parent)}[${parent.items.indexOf(it)}] = ${L1(v, 'py')}`, `${J(parent)}[${parent.items.indexOf(it)}] = ${L1(v, 'js')};`);
      // One record changed: field by field where the model allows it; a typed Record that gains or loses a field is replaced.
      function patch(parent, it, rec, type) {
        const coll = it.v, old = toJS(coll);
        if (same(old, rec)) return;
        const added = Object.keys(rec).filter(k => !(k in old)), removed = Object.keys(old).filter(k => !(k in rec));
        const changed = Object.keys(rec).filter(k => k in old && !same(old[k], rec[k]));
        if (!isColl(coll) || (coll.kind === 'record' && coll.type && (added.length || removed.length))) { const nvv = wrap(rec, type); replaceLine(parent, it, nvv); it.v = nvv; return; }
        const ip = P(parent) + accessor(parent, it, 'py'), ij = J(parent) + accessor(parent, it, 'js'), isR = coll.kind === 'record';
        changed.concat(added).forEach(f => {
          const val = fromJS(rec[f]), fi = coll.items.find(x => String(x.k) === f);
          if (fi) fi.v = val; else coll.items.push({ id: uid(), k: f, v: val });
          out(isR ? `${ip}.${f} = ${L1(val, 'py')}` : `${ip}[${kl(f, 'py')}] = ${L1(val, 'py')}`, isR ? `${ij}.${f} = ${L1(val, 'js')};` : `${ij}.set(${kl(f, 'js')}, ${L1(val, 'js')});`);
        });
        removed.forEach(f => { coll.items = coll.items.filter(x => String(x.k) !== f); out(`del ${ip}[${kl(f, 'py')}]`, isR ? `delete ${ij}.${f};` : `${ij}.delete(${kl(f, 'js')});`); });
      }
      const delLine = (parent, it) => parent.kind === 'dict'
        ? out(`del ${P(parent)}[${kl(it.k, 'py')}]`, `${J(parent)}.delete(${kl(it.k, 'js')});`)
        : out(`del ${P(parent)}[${parent.items.indexOf(it)}]`, `${J(parent)}.splice(${parent.items.indexOf(it)}, 1);`);
      const addLine = (parent, k, v) => parent.kind === 'dict'
        ? out(`${P(parent)}[${kl(k, 'py')}] = ${L1(v, 'py')}`, `${J(parent)}.set(${kl(k, 'js')}, ${L1(v, 'js')});`)
        : out(`${P(parent)}.append(${L1(v, 'py')})`, `${J(parent)}.push(${L1(v, 'js')});`);

      // The schema (a Quality added from the editor).
      const oldS = S.schemas[pk];
      if (!same(oldS, snap.schema)) {
        const added = snap.schema.qualities.filter(q => !oldS.qualities.some(x => x.key === q.key));
        if (added.length) added.forEach(q => out(`schema['qualities'].append(${L1(fromJS(q), 'py')})`, `schema.qualities.push(${JSON.stringify(q)});`));
        else out('# only how the graph looks changed, not the data', '// only how the graph looks changed, not the data');
        S.schemas[pk] = clone(snap.schema);
      }
      // Nodes.
      const nType = typeOf(nv), keyOfIt = it => b.key ? String(toJS(it.v)[b.key]) : String(it.k);
      nv.items.filter(it => !(keyOfIt(it) in snap.nodes)).reverse().forEach(it => { delLine(nv, it); nv.items.splice(nv.items.indexOf(it), 1); });
      nv.items.forEach(it => patch(nv, it, snap.nodes[keyOfIt(it)], nType));
      const have = new Set(nv.items.map(keyOfIt));
      Object.entries(snap.nodes).filter(([k]) => !have.has(k)).forEach(([k, rec]) => {
        const v = wrap(rec, nType);
        addLine(nv, k, v);
        nv.items.push(nv.kind === 'dict' ? { id: uid(), k, v } : { id: uid(), v });
      });
      // Connections, matched by Item id.
      const cType = typeOf(cv), byId = new Map(snap.conns.map(c => [c.id, c.rec]));
      cv.items.filter(it => !byId.has(it.id)).reverse().forEach(it => { delLine(cv, it); cv.items.splice(cv.items.indexOf(it), 1); });
      cv.items.forEach(it => patch(cv, it, byId.get(it.id), cType));
      const haveC = new Set(cv.items.map(it => it.id));
      snap.conns.filter(c => !haveC.has(c.id)).forEach(c => { const v = wrap(c.rec, cType); addLine(cv, null, v); cv.items.push({ id: c.id, v }); });
      // Progress: a Set (or list) Binding.
      const pb = snap.schema.progress && snap.schema.progress.bind, pv = pb && varNamed(pb);
      if (pv) {
        const now = new Set(snap.progress), had = new Set(pv.items.map(it => String(it.v))), isSet = pv.kind === 'set';
        pv.items.filter(it => !now.has(String(it.v))).reverse().forEach(it => {
          out(isSet ? `${P(pv)}.discard(${kl(it.v, 'py')})` : `${P(pv)}.remove(${kl(it.v, 'py')})`, isSet ? `${J(pv)}.delete(${kl(it.v, 'js')});` : `${J(pv)}.splice(${J(pv)}.indexOf(${kl(it.v, 'js')}), 1);`);
          pv.items.splice(pv.items.indexOf(it), 1);
        });
        snap.progress.filter(k => !had.has(k)).forEach(k => { out(isSet ? `${P(pv)}.add(${kl(k, 'py')})` : `${P(pv)}.append(${kl(k, 'py')})`, isSet ? `${J(pv)}.add(${kl(k, 'js')});` : `${J(pv)}.push(${kl(k, 'js')});`); pv.items.push({ id: uid(), v: k }); });
      }
      if (!py.length) return;
      lastCode = C(py.join('\n'), js.join('\n'));
      record(label, lastCode);
      fromGraph = drawn; render(); fromGraph = false;   // the Graph already shows its own gesture
      if (!drawn) refresh();
    }

    // --- Table ---
    let tableRows = new Set();
    function renderTable() {
      const v = varNamed(target.table);
      if (!v || !recordsOf(v)) { altEl.innerHTML = '<div class="dv-alt-intro">Nothing here can be shown as a table.</div>'; return; }
      const before = new Map([...altEl.querySelectorAll('[data-cell]')].map(td => [td.dataset.cell, td.textContent]));
      const isMap = v.kind === 'dict', cols = [...new Set(v.items.flatMap(r => r.v.items.map(x => String(x.k))))];
      const cell = (row, f) => {
        const fi = row.v.items.find(x => String(x.k) === f), k = row.id + '|' + f;
        if (!fi) return `<td class="dv-tc missing" data-cell="${k}" data-rec="${row.v.id}" data-f="${esc(f)}"><span class="dv-dim">—</span></td>`;
        const nest = isColl(fi.v);
        return `<td class="dv-tc${nest ? ' nest' : ''}" data-cell="${k}" data-rec="${row.v.id}" data-fi="${fi.id}" title="${esc(lit(fi.v, o.lang, 0, 4))}">${nest ? `<span class="dv-tsum k-${fi.v.kind}">${esc(lit(fi.v, o.lang, 0, 1))}</span>` : esc(fmt(fi.v))}</td>`;
      };
      altEl.innerHTML = `<div class="dv-alt-intro"><b>${esc(v.name)}</b> as a Table: one row per ${isMap ? 'key' : 'item'}, one column per field. Double-click a cell to edit it. Every edit is an ordinary Operation, so it shows in the Cards and the timeline too.</div>
        <table class="dv-tbl"><thead><tr><th class="dv-ri">${isMap ? 'key' : '#'}</th>${cols.map(f => `<th>${esc(f)}</th>`).join('')}</tr></thead>
        <tbody>${v.items.map((row, i) => `<tr data-row="${row.id}"><th class="dv-ri" data-rowsel="${row.id}">${isMap ? esc(fmt(row.k)) : i}</th>${cols.map(f => cell(row, f)).join('')}</tr>`).join('')}</tbody></table>
        <button class="dv-op dv-addrow" data-addrow>+ Add ${isMap ? 'key' : 'row'}</button>`;
      markTable();
      if (D()) {
        altEl.querySelectorAll('[data-cell]').forEach(td => { const b0 = before.get(td.dataset.cell); if (b0 !== undefined && b0 !== td.textContent) flashEl(td); });
        if (tableRows.size) altEl.querySelectorAll('tr[data-row]').forEach(tr => { if (!tableRows.has(tr.dataset.row)) M.enter(tr, { style: 'rise' }); });
      }
      tableRows = new Set(v.items.map(r => r.id));
    }
    // The cell of the field that is selected, or the row of the record.
    function markTable() {
      altEl.querySelectorAll('.sel').forEach(x => x.classList.remove('sel'));
      if (!sel) return;
      const at = (a, id) => altEl.querySelector(`[data-${a}="${CSS.escape(id)}"]`);
      const el = sel.itemId ? at('fi', sel.itemId) || at('row', sel.itemId) : at('rec', sel.varId)?.parentElement;
      if (el) el.classList.add('sel');
    }
    // A new row takes the shape the others share, with empty values of the same types.
    function blankLike(x) {
      if (isColl(x)) return x.kind === 'record' || x.kind === 'dict' ? Object.assign(x.kind === 'record' ? { $record: x.type } : {}, Object.fromEntries(x.items.map(it => [String(it.k), blankLike(it.v)]))) : x.kind === 'set' ? { $set: [] } : x.kind === 'tuple' ? { $tuple: [] } : [];
      return typeof x === 'number' ? 0 : typeof x === 'boolean' ? false : '';
    }
    // A new row (after `after`, or at the end) takes the shape the others share, with empty values but for these.
    function addRow(v, after, values) {
      const tpl = Object.assign(blankLike((after || v.items[v.items.length - 1]).v), values);
      if (v.kind === 'dict') { let k = 'new', n = 2; while (v.items.some(it => it.k === k)) k = 'new' + n++; return doOp(v, 'put', { key: k, value: tpl }); }
      if (v.kind === 'tuple') return toolAct(v, after || v.items[v.items.length - 1], 'insert');   // refused, as in code
      return after ? doOp(v, 'insert', { index: v.items.indexOf(after) + 1, value: tpl }) : doOp(v, 'append', { value: tpl });
    }
    altEl.addEventListener('click', e => {
      if (busy || o.rep !== 'table') return;
      const v = varNamed(target.table); if (!v) return;
      if (e.target.closest('[data-addrow]')) { addRow(v, null); return; }
      // Tools: Insert adds a row after the clicked one, Delete removes the clicked row.
      const tr = e.target.closest('tr[data-row]'), row = tr && v.items.find(x => x.id === tr.dataset.row);
      if (row && tool === 'insert') { addRow(v, row); return; }
      if (row && tool === 'delete') { toolAct(v, row, 'delete'); return; }
      const rs = e.target.closest('[data-rowsel]'), td = e.target.closest('td[data-rec]');
      if (rs) select({ varId: v.id, itemId: rs.dataset.rowsel });
      else if (td) select(td.dataset.fi ? { varId: td.dataset.rec, itemId: td.dataset.fi } : { varId: td.dataset.rec });
    });
    altEl.addEventListener('dblclick', e => {
      if (busy || o.rep !== 'table') return;
      const td = e.target.closest('td[data-rec]'); if (!td) return;
      const rec = getVar(td.dataset.rec);
      if (td.dataset.fi) { const it = rec.items.find(x => x.id === td.dataset.fi); if (it && !isColl(it.v)) startEdit(td, rec, it); return; }
      // An empty cell: adding a field to a dict works; a typed Record refuses, as it would in code.
      const f = td.dataset.f;
      startEdit(td, rec, { id: null, k: f, v: '' }, nv => doOp(rec, rec.kind === 'record' ? 'addField' : 'put', { key: f, value: nv }));
    });

    // --- Plot ---
    // The same collections as the Table. What it shows of each (axes, colour, trend) is this editor's, not the data's.
    let plot = null;
    const plots = clone(opts.plot || {});
    const plotRows = v => v.items.map((r, i) => ({ id: r.id, key: v.kind === 'dict' ? (isColl(r.k) ? fmt(r.k) : String(r.k)) : String(i), values: toJS(r.v) }));
    function renderPlot() {
      if (!plot) {
        const v = () => varNamed(target.table), row = id => v().items.find(x => x.id === id);
        // A graph of these records has colours for them already.
        const drawn = () => Object.values(S.schemas).find(s => s.bind.nodes === target.table);
        plot = plotView({
          rows: () => (recordsOf(v()) ? plotRows(v()) : []),
          look: () => (Object.hasOwn(plots, target.table) ? plots[target.table] : {}),
          choose: change => Object.defineProperty(plots, target.table, { value: { ...plots[target.table], ...change }, enumerable: true, configurable: true, writable: true }),
          usual: () => drawn()?.node.group || '',
          palette: GraphView.PALETTE,
          ownColor: (by, g) => { const n = drawn()?.node; return n && n.group === by && n.colors && Object.hasOwn(n.colors, g) ? n.colors[g] : undefined; },
          tool: () => (busy ? 'none' : tool),
          // A field of a record is selected too when one was picked in the Table or in Properties.
          selected: () => sel && target.table && v() ? (sel.varId === v().id ? sel.itemId : v().items.find(x => x.v.id === sel.varId)?.id) : undefined,
          select: id => select({ varId: v().id, itemId: id }),
          change: (id, values) => { const r = row(id); return !!r && doOp(r.v, 'update', { values }) !== false; },
          add: values => addRow(v(), null, values),
          remove: id => toolAct(v(), row(id), 'delete'),
          menu: host && ((at, id) => host.menu(at, [...host.editMenu(), 'separator', { label: 'Delete', detail: 'Delete', run: () => toolAct(v(), row(id), 'delete') }])),
          move: (el, dx, dy) => M.move(el, dx, dy),
          enter: el => M.enter(el),
        });
      }
      if (plot.el.parentElement !== altEl) altEl.replaceChildren(plot.el);
      plot.draw();
    }

    // --- Code ---

    // ---------- Side regions ----------
    function hl(code) {
      const re = /('[^']*'|"[^"]*")|(#.*$|\/\/.*$)|\b(\d+(?:\.\d+)?)\b|\b(const|let|new|for|while|in|del|and|as|range|len|undefined|None|null|True|False)\b/g;
      return code.split('\n').map(line => {
        let out = '', i = 0, m;
        while ((m = re.exec(line))) { out += esc(line.slice(i, m.index)); out += `<span class="${m[1] ? 's' : m[2] ? 'c' : m[3] ? 'n' : 'k'}">${esc(m[0])}</span>`; i = re.lastIndex; }
        re.lastIndex = 0;
        return out + esc(line.slice(i));
      }).join('\n');
    }
    function itemPath(v, it) {
      const js = o.lang === 'js';
      if (v.kind === 'set') return js ? `${pathOf(v)}.has(${fmt(it.v)})` : `${fmt(it.v)} in ${pathOf(v)}`;
      return pathOf(v) + accessor(v, it, o.lang);
    }
    const kv = rows => `<dl class="dv-kv">${rows.map(([a, b, cls]) => `<dt>${a}</dt><dd class="${cls || ''}">${b}</dd>`).join('')}</dl>`;
    const codePanel = () => panel(`Code <span class="dv-dim">· ${LANG[codeLang(o.lang)].label}</span>`, `<pre class="dv-code">${lastCode ? hl(lastCode[codeLang(o.lang)]) : '<span class="dv-dim">Run an operation to see its code.</span>'}</pre>`, 'dv-codepanel');
    // What is stored at an Item, written as code: an assignment where the Notation has one.
    function storedAs(v, it) {
      const l = o.lang, val = lit(it.v, l, 0, 3);
      if (v.kind === 'set') return `${pathOf(v)}.add(${val})`;
      if (v.kind === 'dict' && l === 'js') return `${pathOf(v)}.set(${lit(it.k, l)}, ${val});`;
      return `${itemPath(v, it)} = ${val}${l === 'js' ? ';' : ''}`;
    }
    // The Item panel: the same in every Representation. A Representation may give it a title and extra rows.
    function itemPanel(v, it, rp) {
      const T = L(), coll = isColl(it.v);
      const val = coll ? `<code>${esc(typeName(it.v, o.lang))}</code> <span class="dv-dim">with ${it.v.items.length} ${it.v.kind === 'record' ? 'fields' : 'items'}</span>` : `<code>${esc(fmt(it.v))}</code>`;
      const rows = [['Path', `<code>${esc(itemPath(v, it))}</code>`], ...(v.kind === 'dict' ? [['Key', `<code>${esc(fmt(it.k))}</code>`]] : []), ['Value', val], ['Type', `<code>${coll ? esc(typeName(it.v, o.lang)) : T.elType(it.v)}</code>`], ['Depth', String(depthOf(v) + 1)], ...((rp && rp.rows) || [])];
      return panel(rp && rp.title ? rp.title : 'Item', kv(rows));
    }
    // For an Item that holds a Collection (a record, a nested list): exactly what is stored, in the Notation.
    const storedPanel = (v, it) => isColl(it.v) ? panel(`Stored as <span class="dv-dim">· ${L().label}</span>`, `<pre class="dv-code">${hl(storedAs(v, it))}</pre>`, 'dv-storedpanel') : '';
    function collPanel(v) {
      const K = KIND[v.kind], depth = depthOf(v);
      // In the app the facts are Fields in Properties (and in the Properties panels above); the cost table stays here.
      if (host) return panel(`Cost <span class="dv-dim">· ${esc(typeName(v, o.lang))}</span>`,
        (depth ? `<div class="dv-hint">Nested ${depth} level${depth > 1 ? 's' : ''} deep. Operations change it in place, so its parent sees the change too.</div>` : '') +
        kv(K.cost.map(([a, b]) => [a, `<code>${b}</code>`, NEGATIVE.test(b) ? 'no' : ''])));
      return panel(`${esc(pathOf(v))} <span class="dv-dim">· ${esc(typeName(v, o.lang))}</span>`,
        (depth ? `<div class="dv-hint">Nested ${depth} level${depth > 1 ? 's' : ''} deep. Operations change it in place, so its parent sees the change too.</div>` : '') +
        kv(K.facts.map(([a, b]) => [a, b, NEGATIVE.test(b) ? 'no' : ''])) + '<div class="dv-sub">Cost</div>' + kv(K.cost.map(([a, b]) => [a, `<code>${b}</code>`, NEGATIVE.test(b) ? 'no' : ''])));
    }
    function opsPanel(v) {
      const lab = f => f === 'key' && v.kind === 'record' ? 'Field' : FIELD_LABEL[f];
      return panel('Operations', FIELDS[v.kind].map(f => `<div class="row"><label>${lab(f)}</label><input class="field dv-in" data-field="${f}" value="${esc(fields[f])}" spellcheck="false"></div>`).join('') +
        `<div class="dv-hint dv-tiny">Values can be nested: <code>[1, 2]</code>, <code>(3, 4)</code>, <code>{'hp': 9}</code></div>` +
        `<div class="dv-ops">${OPS[v.kind].map(([op, label]) => `<button class="dv-op" data-op="${op}"${busy ? ' disabled' : ''}>${label}</button>`).join('')}</div>`);
    }
    // One sidebar contract, for every Representation: this editor draws the shared panels (Item, Stored as,
    // Code, the Collection, Operations where the Representation has no edit panels of its own, Step through);
    // a Representation adds a title and rows for the Item panel, its own panels and its action buttons.
    function side() {
      if (!R.sidebar) return;
      const graphish = GRAPHISH.has(o.rep);
      if (graphish && !gv) return;   // the Graph is still being created; showRep() draws the sidebar after
      reindex();
      const rp = graphish ? gv.sideParts() : null;
      const v = sel && getVar(sel.varId), it = v && sel.itemId && v.items.find(x => x.id === sel.itemId);
      let h = '';
      if (it && !host) h += itemPanel(v, it, rp);
      else if (rp && rp.title) h += panel(rp.title, kv(rp.rows));
      if (rp) h += rp.panels.join('');
      if (it) h += storedPanel(v, it);
      if (!v && !rp && !host) h += panel('Selection', '<div class="dv-hint">Select a collection or an item to see what it is, what it costs and what you can do with it.</div>');
      h += codePanel();
      if (v) h += collPanel(v);
      if (v && !rp) h += opsPanel(v);
      h += stepPanel();
      if (rp) h += rp.actions;
      morph(rp ? gvSide : R.sidebar, `<div class="dv-side">${h}</div>`);
    }
    if (R.sidebar) {
      keepFolds(R.sidebar);
      R.sidebar.addEventListener('input', e => { const f = e.target.dataset.field; if (f) fields[f] = e.target.value; });
      R.sidebar.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.field) { const b = R.sidebar.querySelector('.dv-op'); if (b) b.click(); } });
      R.sidebar.addEventListener('change', e => { if (e.target.matches('[data-stepalg]')) stepAlg[e.target.dataset.stepalg] = e.target.value; });
      R.sidebar.addEventListener('click', e => {
        const b = e.target.closest('[data-op]'); if (b && sel) doOp(getVar(sel.varId), b.dataset.op, args());
        if (e.target.closest('[data-replay]')) replay();
        if (e.target.closest('[data-steprun]')) { const src = stepSource(); if (src) src.run(stepAlg[src.target.kind], args().value); }
      });
    }
    function header() {
      if (!R.header) return;
      const avail = available(), g = GRAPHISH.has(o.rep);
      lastAvail = [...avail].join();
      const sw = `<div class="dv-seg dv-repsw" title="Representation">${REPS.filter(([k]) => avail.has(k) || k === o.rep).map(([k, l]) => `<button data-rep="${k}" class="${o.rep === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
      let tgt = '';
      if (o.rep === 'table' || o.rep === 'plot') { const cs = o.rep === 'plot' ? plotCands() : tableCands(); if (cs.length > 1) tgt = `<select class="dv-preset dv-tgt" data-tgt="table" title="Which collection">${cs.map(c => `<option${c.v.name === target.table ? ' selected' : ''}>${esc(c.v.name)}</option>`).join('')}</select>`; }
      if (g) { const cs = detectGraphs(); if (cs.length > 1) tgt = `<select class="dv-preset dv-tgt" data-tgt="graph" title="Which collections">${cs.map(c => `<option value="${esc(c.pk)}"${c.pk === target.graph ? ' selected' : ''}>${esc(c.nodes)} + ${esc(c.connections)}</option>`).join('')}</select>`; }
      R.header.innerHTML = `<div class="dv-hdr">
        ${sw}${tgt}${g ? '<button class="dv-motion" data-gs-edit title="Which fields are the nodes, the connections, the name, the tier and the colour. Colours and words are in Properties.">Set Up…</button><span class="dv-ghdr-slot"></span>' : ''}
        ${host ? Object.keys(host.languages).length < 2 ? '' : `<select class="dv-speed" data-file title="What the file is written in: the same values in another language, and another ending">${Object.entries(host.languages).map(([l, t]) => `<option value="${l}"${l === host.language() ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`
          : `<div class="dv-seg" title="Notation">${['py', 'js'].map(l => `<button data-lang="${l}" class="${o.lang === l ? 'on' : ''}">${LANG[l].label}</button>`).join('')}</div>`}
        <select class="dv-speed" title="Speed: animations and Step-through in this Area">${Motion.SPEEDS.map(s => `<option value="${s}"${s === o.speed ? ' selected' : ''}>${Motion.speedLabel(s)}</option>`).join('')}</select>
        <button class="dv-motion${reduced() ? ' off' : ''}" data-motion title="Reduced motion: a Preference, so every Area follows">${reduced() ? 'Motion off' : 'Motion on'}</button></div>`;
      const slot = R.header.querySelector('.dv-ghdr-slot'); if (slot) slot.replaceWith(ghdr);
    }
    if (R.header) {
      R.header.addEventListener('click', e => {
        if (e.target.closest('.dv-ghdr')) return;   // the Graph's own view switch
        const r = e.target.closest('[data-rep]');
        if (r) { if (r.dataset.rep !== o.rep) setRep(r.dataset.rep); return; }
        if (e.target.closest('[data-gs-edit]')) { const sc = curSchema(); if (sc) openSetup(pairKey(sc), overFrom(sc), o.rep); return; }
        const l = e.target.closest('[data-lang]');
        if (l) { o.lang = l.dataset.lang; render(); header(); refresh(); return; }
        if (e.target.closest('[data-motion]')) { const on = !reduced(); pinnedReduced = undefined; Motion.setReduced(on); header(); }
      });
      R.header.addEventListener('change', e => {
        if ('file' in e.target.dataset) { const to = e.target.value; header(); host.setLanguage(to); return; }
        if (e.target.classList.contains('dv-speed')) setSpeed(Number(e.target.value));
        if (e.target.dataset.tgt) setRep(o.rep, e.target.value);
      });
    }
    // Tools belong to the editor, not to Cards: each Representation says what Select, Insert and Delete mean
    // in it. Every result is an ordinary Operation; only the gesture differs. A missing entry: not available here.
    const TOOLS = [['select', ICON.select], ['insert', ICON.insert], ['delete', ICON.trash]];
    const TOOL_TIPS = {
      cards: { select: 'Select: click to select, double-click to edit, drag to reorder', insert: 'Insert: click an item to add one next to it', delete: 'Delete: click an item to remove it' },
      table: { select: 'Select: click a row or a cell, double-click a cell to edit it', insert: 'Insert: click a row to add one after it', delete: 'Delete: click a row to remove it' },
      plot: { select: 'Select: click a dot, drag it to change its numbers', insert: 'Insert: click where a new record should be', delete: 'Delete: click a dot to remove its record' },
      graph: { select: 'Select: click a node or a connection; drag a node to another tier; drag from a connector onto a node to connect', insert: 'Insert: click empty space to add a node, click a node to add one after it; drag a node to another tier; drag from a connector onto a node to connect', delete: 'Delete: click a node or a connection to remove it' },
      matrix: { select: 'Select: click a filled cell to select its connection', insert: 'Insert: click an empty cell to connect its row to its column', delete: 'Delete: click a filled cell to remove its connection' },
      tree: { select: 'Select: the Tree is a read-only outline' },
    };
    const NEWCOL = new Set(['cards']);   // where a new Binding can be seen
    function setTool(t) {
      tool = t;
      canvas.dataset.tool = t; altEl.dataset.tool = t;
      if (gv) gv.setTool(t);
    }
    function toolbar() {
      if (!R.toolbar) return;
      const tips = TOOL_TIPS[o.rep], repName = (REPS.find(([k]) => k === o.rep) || [, o.rep])[1];
      R.toolbar.innerHTML = TOOLS.map(([t, icn]) => `<button type="button" aria-pressed="${tool === t}" data-tool="${t}" title="${esc(tips[t] || `${t[0].toUpperCase() + t.slice(1)}: not available in ${repName}`)}"${tips[t] ? '' : ' disabled'}>${icn}</button>`).join('') +
        `<hr><button type="button" data-newcol title="${NEWCOL.has(o.rep) ? 'New collection' : `New collection: switch to Cards to see it`}"${NEWCOL.has(o.rep) ? '' : ' disabled'}>${ICON.newcol}</button>`;
    }
    const LITERAL = {
      list: { name: 'items', vals: [5, 3, 8] },
      tuple: { name: 'pair', vals: [1, 2] },
      set: { name: 'seen', vals: ['x', 'y'] },
      dict: { name: 'lookup', vals: [['k1', 1]] },
      record: { name: 'item', vals: { $record: 'Item', name: 'Moon Dew', qty: 1 } },
      linked: { name: 'chain', vals: ['P', 'Q'] },
    };
    // A graph is not a Collection kind: it is a node Collection plus a connection Collection whose records link
    // two node keys (see detectGraphs). New › Graph makes a small pair of them, then shows them as a Graph.
    const GRAPH_LITERAL = {
      nodes: { name: 'nodes', vals: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }] },
      edges: { name: 'edges', vals: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] },
    };
    // A free name, or a set of names that share one number (nodes2 + edges2).
    function freeNames(bases) {
      let k = 1;
      const at = n => bases.map(b => n === 1 ? b : b + n);
      while (at(k).some(n => S.vars.some(v => v.name === n))) k++;
      return at(k);
    }
    function newVar(kind) {
      const L0 = LITERAL[kind], [name] = freeNames([L0.name]);
      addVars([{ name, value: mk(name, kind, L0.vals) }]);
    }
    function newGraph() {
      const [nodes, edges] = freeNames([GRAPH_LITERAL.nodes.name, GRAPH_LITERAL.edges.name]);
      if (addVars([{ name: nodes, value: GRAPH_LITERAL.nodes.vals }, { name: edges, value: GRAPH_LITERAL.edges.vals }]) === false) return;
      const c = detectGraphs().find(x => x.nodes === nodes && x.connections === edges);
      if (!c) return;
      saveSchema(c.pk, guessSchema(c));
      unmountGraph();
      setRep('graph', c.pk);
    }
    const graphMenuItem = () => ({ label: 'Graph', detail: 'nodes + edges', disabled: !graphReady(), run: newGraph });
    // New Collections, one or more, as one Operation (one Undo step).
    function addVars(list) {
      if (!direct) return host.run('dataviz.new', list.length === 1 ? { name: list[0].name, value: toArg(list[0].value) } : { vars: list.map(x => ({ name: x.name, value: toArg(x.value) })) });
      const names = list.map(x => x.name), taken = names.find((n, i) => S.vars.some(x => x.name === n) || names.indexOf(n) !== i);
      if (taken !== undefined) { toast(`There is already a collection called <b>${esc(taken)}</b>.`, 'err'); return false; }
      const vs = list.map(x => Object.assign(fromJS(x.value), { name: x.name }));
      if (!vs.length || !vs.every(isColl)) return false;
      return run(`new ${names.join(', ')}`, C(vs.map(v => `${v.name} = ${lit(v, 'py')}`).join('\n'), vs.map(v => `const ${v.name} = ${lit(v, 'js')};`).join('\n')),
        () => { S.vars.push(...vs); sel = { varId: vs[0].id }; });
    }
    if (R.toolbar) R.toolbar.addEventListener('click', e => {
      const t = e.target.closest('[data-tool]');
      if (t) { if (!t.disabled) { setTool(t.dataset.tool); toolbar(); } return; }
      if (e.target.closest('[data-newcol]') && host) {
        host.menu(e.target.closest('[data-newcol]'), [{ header: 'New collection' }, ...Object.keys(LITERAL).filter(k => !json() || k === 'list' || k === 'dict').map(k => {
          const sample = mk('x', k, LITERAL[k].vals);
          return { label: typeName(sample, o.lang), detail: lit(sample, o.lang), run: () => newVar(k) };
        }), 'separator', graphMenuItem()]);
        return;
      }
      if (e.target.closest('[data-newcol]')) {
        const r = e.target.closest('[data-newcol]').getBoundingClientRect();
        const pop = document.createElement('div');
        pop.className = 'menu dv-pop';
        pop.style.left = r.right + 6 + 'px'; pop.style.top = r.top + 'px';
        pop.innerHTML = `<div class="mh">New collection</div>` + Object.keys(LITERAL).map(k => { const sample = mk('x', k, LITERAL[k].vals); return `<div class="mi" data-kind="${k}">${esc(typeName(sample, o.lang))}<span class="r"><span class="sub">${esc(lit(sample, o.lang))}</span></span></div>`; }).join('') +
          (graphReady() ? `<div class="mi" data-kind="graph">Graph<span class="r"><span class="sub">nodes + edges</span></span></div>` : '');
        document.body.appendChild(pop);
        const close = ev => { const m = ev.target.closest && ev.target.closest('[data-kind]'); if (m && pop.contains(m)) (m.dataset.kind === 'graph' ? newGraph() : newVar(m.dataset.kind)); pop.remove(); document.removeEventListener('pointerdown', close, true); };
        setTimeout(() => document.addEventListener('pointerdown', close, true));
      }
    });

    // The Representation menu lists what fits the data, so it changes when the data does.
    function refresh() { if (host) syncSel(); side(); canvas.classList.toggle('busy', busy); if (R.header && [...available()].join() !== lastAvail) header(); }

    // ---------- Start ----------
    o.rep = 'cards';
    setTool('select');
    render(); header(); toolbar(); refresh();
    if (REPS.some(([k]) => k === opts.rep) && opts.rep !== 'cards') setRep(opts.rep, opts.target);
    // The Reduced motion Preference changed (here or in another Area): show its state in this header.
    const offReduced = R.header ? Motion.onReduced(() => { if (main.isConnected) header(); }) : () => {};
    // Areas are resized by the user at any time; keep Reference arrows attached.
    const ro = window.ResizeObserver ? new ResizeObserver(() => drawArrows()) : null;
    if (ro) ro.observe(grid);

    const find = target => { reindex(); return S.vars.find(v => v.name === target) || [...IDX.values()].map(e => e.c).find(c => pathOf(c, 'py') === target); };
    return {
      op(target, op, a = {}) { return doOp(find(target), op, a); },
      select(target, index) { const v = find(target); select(v ? { varId: v.id, itemId: index === undefined ? undefined : v.items[index].id } : null); },
      pin(target) { const v = find(target); if (v) pin(v.id); },
      toggle(target) { const v = find(target); if (v) toggle(v.id); },
      replay, setRep, startGraph, openSetup, fits, detect: () => detectGraphs(),
      guessSchema: (pk, over) => guessSchema(detectGraphs().find(c => c.pk === pk) || detectGraphs()[0], over),
      // The dataset a Graph view needs for a pair of Bindings: its saved schema, or one inferred from the values.
      graphDataset(pk) { const c = detectGraphs().find(x => x.pk === pk) || detectGraphs()[0]; if (!c) return null; return graphData(S.schemas[c.pk] || guessSchema(c)); },
      undo() { jumpTo(cur - 1); }, redo() { jumpTo(cur + 1); },
      get timeline() { return hist.map(h => h.label); }, get code() { return lastCode; }, get selection() { return sel; },
      get graph() { return gv; }, get rep() { return o.rep; }, get mode() { return GRAPHISH.has(o.rep) ? 'graph' : o.rep; },
      // Pin reduced motion for this editor only (mockups render frames this way); undefined follows the Preference.
      pinReduced(v) { pinnedReduced = v; },
      quiet(fn) { const r = pinnedReduced; pinnedReduced = true; fn(this); pinnedReduced = r; },
      freeze(t) {
        main.getAnimations({ subtree: true }).forEach(a => { const end = a.effect.getComputedTiming().endTime; a.pause(); a.currentTime = Math.min(end, t * end); });
        drawArrows();
      },
      setLang(l) { o.lang = l; render(); header(); refresh(); },
      get state() { return S; },
      // The framework side (plugins/data-visualizer/src/index.ts).
      fromHost, fromHostSel,
      // Where Commands arrive. Each takes everything it needs, so it works whatever is selected or on screen.
      exec: {
        op: (t, op, a = {}) => {
          const v = find(t);
          if (!v) { toast(`There is no collection called <b>${esc(t)}</b>.`, 'err'); return false; }
          return exec(() => doOp(v, op, Object.fromEntries(Object.entries(a).map(([k, x]) => [k, fromJS(x)]))));
        },
        add: list => !busy && exec(() => addVars(list)),
        schema: (pk, schema) => !busy && exec(() => saveSchema(pk, clone(schema))),
        graph: (pk, label, change) => {
          const s = S.schemas[pk];
          if (busy || !s || !graphOk(s)) { toast('That graph is not in this data.', 'err'); return false; }
          const had = cur;
          exec(() => applyGraph(patchSnap(clone(graphData(s)), clone(change)), label, pk, gesture));
          return cur !== had;
        },
      },
      // Commands act on the selected Collection (or the Collection holding the selected Item).
      opOnSelection(op, a = {}) { const v = sel && getVar(sel.varId); return v ? doOp(v, op, Object.assign(args(), a)) : (toast('Select a collection first.', 'err'), false); },
      deleteSelected() { const v = sel && sel.itemId && getVar(sel.varId); if (!v) return false; return toolAct(v, v.items.find(x => x.id === sel.itemId), 'delete'); },
      get selectedKind() { const v = sel && getVar(sel.varId); return v ? v.kind : null; },
      get options() { return { lang: o.lang, speed: o.speed, rep: o.rep, compact: o.compact, plot: plots, target: o.rep === 'table' || o.rep === 'plot' ? target.table : undefined }; },
      dispose() { document.removeEventListener('keydown', onKeyDown); offReduced(); if (ro) ro.disconnect(); unmountGraph(); if (plot) plot.dispose(); stepper.stop && stepper.stop(); },
    };
  }

  export const DataViz = { create, fromJS, KIND, LANG, typeName, lit };
