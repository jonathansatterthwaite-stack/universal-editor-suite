/* Graph Representation — universal, schema-driven. See docs/GRAPH-REPRESENTATION.md.
 *
 * A Representation, not an editor: the Data Visualizer owns the data, Undo, the Code echo and the
 * Selection. This file draws a graph and turns gestures into edits it reports back.
 *
 *   const g = GraphView.create({ main, sidebar?, header?, footer? }, {
 *     dataset: { schema, nodes: { key: record }, conns: [{ id, rec }], progress: [key] },
 *     rep: 'graph' | 'matrix' | 'tree',
 *     onEdit(snapshot, label)   – after every gesture; the host turns the change into Operations
 *     onSelect(sel), onInfo(code), onRep(rep), notation: { lit, label },
 *     onSide() – the host draws the sidebar (one sidebar contract); this view supplies sideParts():
 *                a title and rows for the host's Item panel, its own panels, and its action buttons
 *     tool: 'select' | 'insert' | 'delete' – the host's Tool; setTool(t) when it changes
 *     notify(html, kind) – the host's Notify; without one, messages appear in this view's own corner
 *     stepper, motion: { reduced(), speed() } – the host's Step-through player and its motion setting and speed
 *   });
 *   g.setData(dataset) – the host's data changed (undo, an edit elsewhere): redraw, animated
 *
 * The engine knows nothing about any domain. A Graph schema says:
 *   bind       – where the nodes and connections live in the data, and what the from/to fields are called
 *   node       – which field is the label, the tier (optional: derived when absent), the colour group, the subtitle
 *   relations  – words for forward / backward / sideways, and `colors` for their lines
 *   progress   – what "reached" means (owned, learned, completed…), or null
 *   qualities  – typed Qualities on every connection, each with a visual encoding. A Quality with
 *                perWay: true can differ for each direction; it is stored in `when` / `whenBack`
 *                and drawn as text on the label (level, item, grade, event, guard…).
 *                (Older schemas listed those separately as `conditions`; load() folds them in.)
 */
import { Motion } from './motion.js';
import { Steps } from './steps.js';
import { track as trackDrag } from './drag.js';
import { defaultOf, groupValue, optionsOf, renamedOption, withLook } from './look';
import { keepFolds, morph, panel } from './panel';


  const clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ease = p => 1 - Math.pow(1 - p, 3);
  const NW = 132, NH = 50, SLOT = 168, TIER_H = 132, TOP = 40, LEFT = 96;
  const PALETTE = ['#6aa5ff', '#5ccf8a', '#ff8a65', '#f0b43c', '#c792ea', '#4fd1c5', '#ff9ad5', '#a3e635'];
  const RESERVED = ['id', 'from', 'to', 'direction', 'when', 'whenBack', 'requires'];
  // In words. Only a percentage can make a line fainter.
  const ENCODINGS = { badge: 'a label', dash: 'a dashed line', dots: 'a dotted line', opacity: 'a fainter line', none: 'nothing' };
  const QTYPES = { choice: 'a choice', number: 'a number', percent: 'a percentage', text: 'text', bool: 'yes or no' };
  // `<input type=color>` takes only #rrggbb; a colour written in the file by hand can be any.
  const hexOf = c => { if (/^#[0-9a-f]{6}$/i.test(c)) return c; const x = document.createElement('canvas').getContext('2d'); x.fillStyle = '#888888'; x.fillStyle = c; return x.fillStyle.startsWith('#') ? x.fillStyle : '#888888'; };

  const SV = (p, s = 11) => `<svg viewBox="0 0 16 16" width="${s}" height="${s}">${p}</svg>`;
  const ICON = {
    lock: SV('<rect x="3.5" y="7" width="9" height="6.5" rx="1" fill="currentColor"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
    unlock: SV('<rect x="3.5" y="7" width="9" height="6.5" rx="1" fill="currentColor"/><path d="M5.5 7V5a2.5 2.5 0 015-.5" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
    check: SV('<path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2"/>', 10),
    eyeoff: SV('<path d="M2 8s2.3-4 6-4 6 4 6 4-2.3 4-6 4-6-4-6-4z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 13L13 3" stroke="currentColor" stroke-width="1.6"/>', 10),
    chev: '<svg class="ic" viewBox="0 0 16 16" width="11" height="11"><path d="M4 6l4 4 4-4"/></svg>',
  };
  const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

  let count = 0;
  function create(R, opts = {}) {
    const o = Object.assign({ rep: 'graph', view: 'all', speed: 1 }, opts);
    let S, nodes, conns, progress, sel = null, trace = null, busy = false, nextId = 1;
    // Hosted, the view reads its host's motion setting and speed (one per Area), as it uses the host's Notify
    // and player. Standalone, it follows the Reduced motion Preference unless the page pins opts.reduced.
    const host = opts.motion;
    const reduced = () => host ? host.reduced() : o.reduced === undefined ? Motion.reduced() : o.reduced;
    const speed = () => host ? host.speed() : o.speed;
    const D = () => reduced() ? 0 : 480 / speed();
    const M = Motion.kit(D);   // shared effects; reduced motion is handled inside the kit

    // ---------- Loading: external field names → one internal shape ----------
    // A connection's `id` is the host's Item id, so Selection and Undo line up with the Cards.
    // `rid` is the record's own stored id field, if it has one.
    function load(ds) {
      S = clone(ds.schema);
      S.qualities = S.qualities || [];
      if (S.conditions) { S.qualities = S.conditions.map(c => Object.assign({ perWay: true }, c)).concat(S.qualities); delete S.conditions; }
      const b = S.bind;
      nodes = clone(ds.nodes);
      conns = ds.conns.map(({ id, rec }) => {
        const raw = clone(rec);
        // `had` remembers which fields the record really stored, so saving keeps its shape.
        const e = { id, rid: raw.id, from: raw[b.from], to: raw[b.to], direction: raw.direction || 'one-way', when: raw.when || {}, requires: raw.requires || [], q: {}, had: Object.keys(raw) };
        if (raw.whenBack) e.whenBack = raw.whenBack;
        plainQ().forEach(q => { e.q[q.key] = raw[q.key] !== undefined ? raw[q.key] : q.default; });
        // Fields the graph knows nothing about stay as they are.
        const known = new Set([b.from, b.to, ...RESERVED.filter(k => k !== 'from' && k !== 'to'), ...plainQ().map(q => q.key)]);
        e.rest = Object.fromEntries(Object.entries(raw).filter(([k]) => !known.has(k)));
        return e;
      });
      progress = new Set(ds.progress || []);
    }
    // ...and back again: what is stored, in the dataset's own field names.
    // A field is written if the record had it originally, or if it now differs from its default.
    function snapshot() {
      return { schema: clone(S), nodes: clone(nodes), conns: conns.map(e => ({ id: e.id, rec: storeConn(e) })), progress: [...progress] };
    }
    const serialize = snapshot;
    // Every gesture ends here: the host records it as Operations (Undo, timeline, Code echo).
    function commit(label) { if (opts.onEdit) opts.onEdit(snapshot(), label); if (opts.onSelect) opts.onSelect(sel); }
    function storeConn(e) {
        const b = S.bind;
        const had = k => (e.had || []).includes(k);
        const r = {};
        if (had('id')) r.id = e.rid;
        r[b.from] = e.from; r[b.to] = e.to;
        if (e.direction !== 'one-way' || had('direction')) r.direction = e.direction;
        if (Object.keys(e.when).length || had('when')) r.when = e.when;
        if ((e.direction === 'two-way' && e.whenBack) || had('whenBack')) r.whenBack = e.whenBack || {};
        if (e.requires.length || had('requires')) r.requires = e.requires;
        plainQ().forEach(q => { if (e.q[q.key] !== q.default || had(q.key)) r[q.key] = e.q[q.key]; });
        return Object.assign(r, e.rest);
    }
    load(opts.dataset);

    // ---------- Vocabulary from the schema ----------
    const N = () => S.node;
    const plural = w => /(s|x|ch|sh)$/.test(w) ? w + 'es' : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's';
    const noun = () => N().noun, nouns = () => plural(N().noun);
    const nm = id => nodes[id] ? esc(nodes[id][N().label]) : esc(id);
    const groupsOf = id => { const g = N().group && nodes[id] ? nodes[id][N().group] : null; return g == null ? [] : Array.isArray(g) ? g : [g]; };
    const allGroups = () => [...new Set(Object.keys(nodes).flatMap(groupsOf))];
    const ownColor = g => N().colors && Object.hasOwn(N().colors, g) ? N().colors[g] : undefined;
    const colorOf = g => ownColor(g) || PALETTE[allGroups().indexOf(g) % PALETTE.length] || '#888';
    const progressOn = () => !!S.progress;
    const inProgressView = () => progressOn() && o.view === 'progress';
    const fillTpl = (tpl, obj) => tpl.replace(/\{(\w+)\}/g, (m, k) => obj[k] == null ? '' : obj[k]);
    // Per-way Qualities live in `when` / `whenBack`, one value per direction; the rest live on the record.
    function perWayQ() { return S.qualities.filter(q => q.perWay); }
    function plainQ() { return S.qualities.filter(q => !q.perWay); }
    function whenText(w) {
      if (!w) return '';
      return perWayQ().filter(c => w[c.key] !== undefined && w[c.key] !== '').map(c => `${c.prefix || ''}${w[c.key]}${c.suffix || ''}`).join(' · ');
    }

    // ---------- Tiers: from the tier field, or derived from the connections ----------
    // A node that stores a number in the tier field sits in that tier; any other node's tier is derived,
    // laid out after the stored ones. So moving one node of a derived graph stores only that node's tier.
    let TIER = {}, DERIVED = new Set();
    const storedTier = id => { const f = N().tier, v = f && nodes[id] ? nodes[id][f] : undefined; return v === undefined || v === null || v === '' || isNaN(Number(v)) ? undefined : Number(v); };
    function computeTiers() {
      const ids = Object.keys(nodes), fixed = {};
      ids.forEach(id => { const v = storedTier(id); if (v !== undefined) fixed[id] = v; });
      DERIVED = new Set(ids.filter(id => !(id in fixed)));
      if (!DERIVED.size) { TIER = fixed; return; }
      // Derived: drop back edges found by DFS, then longest-path layering.
      const out = Object.fromEntries(ids.map(i => [i, []]));
      conns.forEach(e => { if (out[e.from] && nodes[e.to]) out[e.from].push(e); });
      const color = {}, back = new Set(), order = [];
      const dfs = u => { color[u] = 1; out[u].forEach(e => { if (color[e.to] === 1) back.add(e.id); else if (!color[e.to]) dfs(e.to); }); color[u] = 2; order.push(u); };
      const hasIn = new Set(conns.map(e => e.to));
      ids.filter(i => !hasIn.has(i)).forEach(i => { if (!color[i]) dfs(i); });
      ids.forEach(i => { if (!color[i]) dfs(i); });
      const rank = Object.fromEntries(ids.map(i => [i, i in fixed ? fixed[i] : 1]));
      order.reverse().forEach(u => out[u].forEach(e => { if (!back.has(e.id) && !(e.to in fixed)) rank[e.to] = Math.max(rank[e.to], rank[u] + 1); }));
      TIER = rank;
    }
    const tierName = t => (N().tierNames && N().tierNames[t]) || `${N().tierLabel || 'Tier'} ${t}`;

    // ---------- Derived relations & traversal ----------
    const rel = e => { const d = TIER[e.to] - TIER[e.from]; return { dir: d > 0 ? 'forward' : d < 0 ? 'backward' : 'lateral', span: Math.abs(d) }; };
    const relWord = d => S.relations[d] || d;
    const RELATIONS = ['forward', 'backward', 'lateral'];
    const ownRelColor = d => { const c = S.relations.colors && S.relations.colors[d]; return typeof c === 'string' && CSS.supports('color', c) ? c : undefined; };
    const relText = e => { const r = rel(e); return `${relWord(r.dir)}${r.span > 1 ? ` · spans ${r.span}` : ''}`; };
    const glyph = (e, back) => { const r = rel(e).dir; const d = back ? { forward: 'backward', backward: 'forward', lateral: 'lateral' }[r] : r; return d === 'forward' ? '↓' : d === 'backward' ? '↑' : '↔'; };
    const gateOpen = e => !progressOn() || e.requires.every(r => progress.has(r));
    const hiddenQ = () => plainQ().filter(q => q.hideInProgressView);
    const shown = e => !inProgressView() || !hiddenQ().some(q => e.q[q.key] && e.q[q.key] !== q.default);
    const moves = id => conns.flatMap(e => e.from === id ? [{ e, to: e.to, back: false }] : e.to === id && e.direction === 'two-way' ? [{ e, to: e.from, back: true }] : []);
    const movesIn = id => conns.flatMap(e => e.to === id ? [{ e, from: e.from, back: false }] : e.from === id && e.direction === 'two-way' ? [{ e, from: e.to, back: true }] : []);
    function reach(start, dir = 'out', gate = true) {
      const seen = new Set([start]), edges = new Set(), q = [start];
      while (q.length) {
        const n = q.shift();
        for (const m of (dir === 'out' ? moves(n) : movesIn(n))) {
          if (!shown(m.e) || (gate && dir === 'out' && inProgressView() && !gateOpen(m.e))) continue;
          edges.add(m.e.id);
          const nx = dir === 'out' ? m.to : m.from;
          if (!seen.has(nx)) { seen.add(nx); q.push(nx); }
        }
      }
      return { nodes: seen, edges };
    }
    function checks() {
      const issues = [];
      const minT = Math.min(...Object.values(TIER));
      const roots = Object.keys(nodes).filter(id => TIER[id] === minT);
      const reachable = new Set();
      const all = id => { const seen = new Set([id]), q = [id]; while (q.length) { const n = q.shift(); moves(n).forEach(m => { if (!seen.has(m.to)) { seen.add(m.to); q.push(m.to); } }); } return seen; };
      roots.forEach(r => all(r).forEach(n => reachable.add(n)));
      Object.keys(nodes).forEach(id => { if (!reachable.has(id)) issues.push({ kind: 'warn', text: `<b>${nm(id)}</b> can’t be reached from any ${noun()} in ${esc(tierName(minT))}.` }); });
      const seenPair = new Map();
      conns.forEach(e => {
        if (!nodes[e.from] || !nodes[e.to]) return issues.push({ kind: 'err', text: `Connection ${e.id} points at a ${noun()} that doesn’t exist.` });
        const k = [e.from, e.to].sort().join('|');
        if (seenPair.has(k)) {
          const other = seenPair.get(k);
          if (other.direction === 'one-way' && e.direction === 'one-way' && other.from === e.to) issues.push({ kind: 'info', text: `${nm(e.from)} → ${nm(e.to)} and its reverse could be <b>one two-way</b> connection.`, fix: { a: other.id, b: e.id } });
          else issues.push({ kind: 'err', text: `${nm(e.from)} and ${nm(e.to)} are connected twice.` });
        } else seenPair.set(k, e);
        plainQ().filter(q => q.type === 'percent').forEach(q => { if (e.q[q.key] <= 0) issues.push({ kind: 'warn', text: `${nm(e.from)} → ${nm(e.to)} has ${esc(q.label)} 0%.` }); });
        e.requires.forEach(r => { if (!nodes[r]) issues.push({ kind: 'err', text: `A requirement names “${esc(r)}”, which doesn’t exist.` }); else if (!reachable.has(r)) issues.push({ kind: 'warn', text: `${nm(e.from)} → ${nm(e.to)} needs ${nm(r)}, which can never be reached.` }); });
      });
      return issues;
    }

    // ---------- Layout ----------
    function layout() {
      computeTiers();
      const ids = Object.keys(nodes);
      const tierVals = [...new Set(ids.map(id => TIER[id]))].sort((a, b) => a - b);
      const tiers = tierVals.map(s => ids.filter(id => TIER[id] === s));
      const idx = {};
      const setIdx = () => tiers.forEach(t => t.forEach((id, i) => { idx[id] = i - (t.length - 1) / 2; }));
      setIdx();
      const bary = (id, upward) => {
        const ns = [];
        conns.forEach(e => {
          if (e.from !== id && e.to !== id) return;
          const other = e.from === id ? e.to : e.from, ds = TIER[other] - TIER[id];
          if (ds === 0) ns.push([idx[other], .6]);
          else if ((upward && ds < 0) || (!upward && ds > 0)) ns.push([idx[other], 1 / Math.abs(ds)]);
        });
        if (!ns.length) return idx[id];
        const w = ns.reduce((s, [, k]) => s + k, 0);
        return ns.reduce((s, [x, k]) => s + x * k, 0) / w;
      };
      for (let pass = 0; pass < 6; pass++) {
        const down = pass % 2 === 0;
        (down ? tiers.slice(1) : tiers.slice(0, -1).reverse()).forEach(t => { const b = Object.fromEntries(t.map(id => [id, bary(id, down)])); t.sort((x, y) => b[x] - b[y] || x.localeCompare(y)); setIdx(); });
      }
      const maxN = Math.max(1, ...tiers.map(t => t.length));
      const width = LEFT + maxN * SLOT + 40, pos = {};
      tiers.forEach((t, ti) => t.forEach((id, i) => { pos[id] = { x: LEFT + (maxN - t.length) * SLOT / 2 + i * SLOT + (SLOT - NW) / 2, y: TOP + ti * TIER_H }; }));
      return { pos, tiers, tierVals, width, height: TOP + tierVals.length * TIER_H };
    }

    // ---------- DOM ----------
    R.main.classList.add('eg-main');
    // An id is for the whole page, and two graphs can have other colours: each has its own arrowheads.
    const uid = `eg${++count}`, MARKERS = [...RELATIONS, 'on', 'anc', 'blocked', 'sel'];
    R.main.innerHTML = `<div class="eg-wrap">
      <div class="eg-view eg-graph"><div class="eg-canvas"><div class="eg-bands"></div>
        <svg class="eg-svg"><defs>${MARKERS.map(m => `<marker id="${uid}-${m}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1L10 5L0 9z" class="eg-head ${RELATIONS.includes(m) ? `rel-${m}` : m}"/></marker>`).join('')}</defs>
          <g class="eg-req"></g><g class="eg-edges"></g><path class="eg-rubber" d=""/></svg>
        <div class="eg-labels"></div><div class="eg-nodes"></div></div></div>
      <div class="eg-view eg-alt"></div><div class="ui-toasts"></div>${R.footer ? '' : '<div class="eg-legendbar"></div>'}</div>`;
    const wrap = R.main.querySelector('.eg-wrap'), canvas = wrap.querySelector('.eg-canvas'), svgEl = wrap.querySelector('.eg-svg');
    // The legend belongs to the Representation: under the drawing, unless a footer element is given.
    const legendEl = R.footer || wrap.querySelector('.eg-legendbar');
    wrap.classList.toggle('has-legend', !R.footer);
    const gEdges = wrap.querySelector('.eg-edges'), gReq = wrap.querySelector('.eg-req'), labels = wrap.querySelector('.eg-labels'), nodesEl = wrap.querySelector('.eg-nodes');
    const bands = wrap.querySelector('.eg-bands'), alt = wrap.querySelector('.eg-alt'), toasts = wrap.querySelector('.ui-toasts'), rubber = wrap.querySelector('.eg-rubber');
    const NS = 'http://www.w3.org/2000/svg';
    const nodeEls = new Map(), edgeEls = new Map(), lblEls = new Map(), reqEls = new Map();
    let L, cur = {}, from = {}, t0 = 0, dur = 0, raf = 0, settle = 0;

    // Messages go through the host's Notify when there is a host; standalone, into this view's own corner.
    const notify = opts.notify || Motion.notifier(() => toasts);
    function toast(html, kind) { notify(html, kind); }
    function shake(el) { M.shake(el); }
    function pop(el) { M.pop(el); }
    function drawIn(p, delay) { M.drawIn(p, delay); }

    function syncNodes() {
      Object.keys(nodes).forEach(id => {
        let el = nodeEls.get(id);
        if (!el) {
          el = document.createElement('div'); el.className = 'eg-node'; el.dataset.id = id;
          nodesEl.appendChild(el); nodeEls.set(id, el);
          if (Object.keys(cur).length) M.enter(el, { delay: D() * .3 });
        }
        const gs = groupsOf(id), sub = N().subtitle ? fillTpl(N().subtitle, nodes[id]) : '';
        el.style.setProperty('--el', gs.length ? colorOf(gs[0]) : '#888');
        el.innerHTML = `<div class="eg-n-top"><span class="eg-name">${nm(id)}</span>${progressOn() && progress.has(id) ? `<span class="eg-owned" title="${esc(S.progress.label)}">${ICON.check}</span>` : ''}</div>
          <div class="eg-n-sub">${gs.map(x => `<span class="eg-el" style="--c:${colorOf(x)}">${esc(x)}</span>`).join('')}${sub ? `<span class="eg-n-txt">${esc(sub)}</span>` : ''}</div>
          <span class="eg-port in" data-port="in" title="Input: drag onto another ${esc(noun())} to connect it to this one"></span><span class="eg-port out" data-port="out" title="Output: drag onto another ${esc(noun())} to connect this one to it"></span>`;
      });
      for (const [id, el] of nodeEls) if (!nodes[id]) {
        nodeEls.delete(id);
        M.exit(el);
      }
    }
    // Every Quality draws itself through its declared encoding.
    function encodeOf(e) {
      const out = { opacity: 1, dash: null, dots: false, badges: [] };
      plainQ().forEach(q => {
        const v = e.q[q.key], on = v !== q.default && v !== '' && v !== undefined && v !== false;
        if (q.encode === 'opacity' && q.type === 'percent') { out.opacity = .35 + .65 * v; if (v < 1) out.badges.push(`<span class="eg-b" title="${esc(q.label)}">${Math.round(v * 100)}%</span>`); }
        else if (!on) return;
        else if (q.encode === 'dash') { out.dash = out.dash || q.key; out.badges.push(`<span class="eg-b temp" title="${esc(q.label)}">${esc(q.type === 'bool' ? (q.badge || q.label) : v)}</span>`); }
        else if (q.encode === 'dots') { out.dots = true; out.badges.push(`<span class="eg-b secret" title="${esc(q.label)}">${ICON.eyeoff}</span>`); }
        else if (q.encode === 'badge') out.badges.push(`<span class="eg-b" title="${esc(q.label)}">${esc(q.badge ? fillTpl(q.badge, { v }) : q.type === 'bool' ? q.label : v)}</span>`);
      });
      return out;
    }
    function syncEdges() {
      const ids = new Set(conns.map(e => e.id));
      conns.forEach(e => {
        let p = edgeEls.get(e.id);
        if (!p) {
          p = document.createElementNS(NS, 'path'); p.dataset.id = e.id;
          gEdges.appendChild(p); edgeEls.set(e.id, p);
          const lb = document.createElement('div'); lb.dataset.id = e.id; labels.appendChild(lb); lblEls.set(e.id, lb);
          if (Object.keys(cur).length) p.dataset.fresh = '1';
        }
        const lb = lblEls.get(e.id), enc = encodeOf(e);
        if (e.rid !== undefined) { p.dataset.rid = e.rid; lb.dataset.rid = e.rid; }
        const gate = progressOn() && e.requires.length ? `<span class="eg-gate ${gateOpen(e) ? 'open' : 'locked'}" title="Needs ${e.requires.map(r => nodes[r] ? nodes[r][N().label] : r).join(', ')}">${gateOpen(e) ? ICON.unlock : ICON.lock}</span>` : '';
        const w1 = whenText(e.when), w2 = e.direction === 'two-way' ? whenText(e.whenBack || e.when) : '';
        const cond = e.direction === 'two-way' && (w1 || w2) ? `${esc(w1 || '—')} <span class="eg-dim">⇄</span> ${esc(w2 || '—')}` : esc(w1);
        lb.innerHTML = `${gate}${cond ? `<span class="eg-cond">${cond}</span>` : ''}${enc.badges.join('')}`;
        lb.classList.toggle('empty', !lb.innerHTML);
        e.requires.forEach(r => {
          const k = e.id + '<' + r;
          if (!reqEls.has(k)) { const q = document.createElementNS(NS, 'path'); q.dataset.edge = e.id; q.dataset.req = r; if (e.rid !== undefined) q.dataset.rid = e.rid; gReq.appendChild(q); reqEls.set(k, q); }
        });
      });
      for (const [id, p] of edgeEls) if (!ids.has(id)) {
        edgeEls.delete(id);
        const lb = lblEls.get(id); lblEls.delete(id); lb.remove();
        if (D()) p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: D() * .7, fill: 'forwards' }).onfinish = () => p.remove(); else p.remove();
      }
      for (const [k, q] of reqEls) { const e = conns.find(x => x.id === q.dataset.edge); if (!e || !e.requires.includes(q.dataset.req)) { q.remove(); reqEls.delete(k); } }
    }

    // ---------- Geometry & routing ----------
    function gaps(ti, P) {
      const xs = (L.tiers[ti] || []).map(id => P[id].x).sort((a, b) => a - b);
      if (!xs.length) return [L.width / 2];
      const g = [xs[0] - (SLOT - NW) / 2];
      for (let i = 0; i < xs.length - 1; i++) g.push((xs[i] + NW + xs[i + 1]) / 2);
      g.push(xs[xs.length - 1] + NW + (SLOT - NW) / 2);
      return g;
    }
    function spline(pts) {
      let d = `M${pts[0][0]} ${pts[0][1]}`;
      for (let i = 0; i < pts.length - 1; i++) {
        const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
        d += ` C${p1[0] + (p2[0] - p0[0]) / 6} ${p1[1] + (p2[1] - p0[1]) / 6} ${p2[0] - (p3[0] - p1[0]) / 6} ${p2[1] - (p3[1] - p1[1]) / 6} ${p2[0]} ${p2[1]}`;
      }
      return d;
    }
    function portOffset(e, end, P) {
      const id = end === 'from' ? e.from : e.to, other = end === 'from' ? e.to : e.from, below = TIER[other] > TIER[id];
      const same = conns.filter(x => x.from === id || x.to === id).filter(x => { const s = TIER[x.from === id ? x.to : x.from] - TIER[id]; return s !== 0 && (s > 0) === below; })
        .sort((a, b) => P[a.from === id ? a.to : a.from].x - P[b.from === id ? b.to : b.from].x);
      return { off: (same.indexOf(e) - (same.length - 1) / 2) * 15, below };
    }
    function edgeGeom(e, P) {
      const a = P[e.from], b = P[e.to];
      if (!a || !b) return null;
      const r = rel(e);
      if (r.dir !== 'lateral') {
        const pa = portOffset(e, 'from', P), pb = portOffset(e, 'to', P);
        const sx = a.x + NW / 2 + pa.off, sy = pa.below ? a.y + NH : a.y, tx = b.x + NW / 2 + pb.off, ty = pb.below ? b.y + NH + 3 : b.y - 3, sgn = ty > sy ? 1 : -1;
        if (r.span === 1) { const dy = (ty - sy) * .5; return { d: `M${sx} ${sy} C${sx} ${sy + dy} ${tx} ${ty - dy} ${tx} ${ty}`, mx: (sx + tx) / 2, my: (sy + ty) / 2 }; }
        const ta = L.tierVals.indexOf(TIER[e.from]), tb = L.tierVals.indexOf(TIER[e.to]), step = ta < tb ? 1 : -1;
        const pts = [[sx, sy], [sx, sy + sgn * 18]];
        for (let t = ta + step; t !== tb; t += step) {
          const ideal = sx + (tx - sx) * (t - ta) / (tb - ta);
          pts.push([gaps(t, P).reduce((best, g) => Math.abs(g - ideal) < Math.abs(best - ideal) ? g : best), TOP + t * TIER_H + NH / 2]);
        }
        pts.push([tx, ty - sgn * 18], [tx, ty]);
        return { d: spline(pts), mx: (pts[1][0] + pts[2][0]) / 2, my: (pts[1][1] + pts[2][1]) / 2 + sgn * 6 };
      }
      const lr = a.x < b.x, gap = Math.abs(a.x - b.x);
      if (gap <= SLOT + 2) { const sx = lr ? a.x + NW : a.x, tx = lr ? b.x - 3 : b.x + NW + 3, y = a.y + NH / 2; return { d: `M${sx} ${y} L${tx} ${y}`, mx: (sx + tx) / 2, my: a.y - 10 }; }
      const h = 26 + gap * .12, sx = a.x + NW / 2 + (lr ? 22 : -22), tx = b.x + NW / 2 + (lr ? -22 : 22);
      return { d: `M${sx} ${a.y} C${sx} ${a.y - h} ${tx} ${a.y - h} ${tx} ${b.y - 3}`, mx: (sx + tx) / 2, my: a.y - h * .75 };
    }
    function paint(P = cur) {
      for (const [id, el] of nodeEls) { const p = P[id]; if (p) el.style.transform = `translate(${p.x}px, ${p.y}px)`; }
      conns.forEach(e => {
        const g = edgeGeom(e, P), p = edgeEls.get(e.id), lb = lblEls.get(e.id);
        if (!g || !p) return;
        p.setAttribute('d', g.d);
        lb.style.transform = `translate(${g.mx}px, ${g.my}px)`;
        e.requires.forEach(rq => {
          const q = reqEls.get(e.id + '<' + rq), s = P[rq];
          if (!q || !s) return;
          const sx = s.x + NW / 2, sy = s.y + NH / 2;
          q.setAttribute('d', `M${sx} ${sy} Q${(sx + g.mx) / 2 + (g.my - sy) * .25} ${(sy + g.my) / 2 - Math.abs(g.mx - sx) * .12} ${g.mx} ${g.my}`);
        });
        if (p.dataset.fresh) { delete p.dataset.fresh; drawIn(p, D() * .3); }
      });
    }
    function moveTo(target) {
      cancelAnimationFrame(raf); clearTimeout(settle);
      from = {}; Object.keys(target).forEach(id => { from[id] = cur[id] || target[id]; });
      const t = clone(target);
      dur = D(); t0 = performance.now();
      const done = () => { cur = clone(t); paint(); };
      if (!dur || !Object.keys(cur).length) { done(); return; }
      const step = now => {
        const p = Math.min(1, (now - t0) / dur), k = ease(p);
        Object.keys(t).forEach(id => { cur[id] = { x: from[id].x + (t[id].x - from[id].x) * k, y: from[id].y + (t[id].y - from[id].y) * k }; });
        paint();
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      settle = setTimeout(done, dur + 60);
    }
    function drawBands() {
      canvas.style.width = L.width + 'px'; canvas.style.height = L.height + 'px';
      svgEl.setAttribute('width', L.width); svgEl.setAttribute('height', L.height);
      bands.innerHTML = L.tierVals.map((s, i) => band(i, `${esc(tierName(s))}${L.tiers[i].every(id => DERIVED.has(id)) ? ' <i>derived</i>' : ''}`)).join('');
    }
    const band = (i, label) => `<div class="eg-band" style="top:${TOP + i * TIER_H - 30}px;height:${TIER_H}px"><span>${label}</span></div>`;

    // ---------- Highlight ----------
    // While the colour of a line is picked, what is selected does not cover it.
    let picking = false;
    function highlight() {
      const chosen = picking ? null : sel, run = picking ? null : trace;
      let on = null, anc = null, onEdges = new Set(), ancEdges = new Set(), blocked = new Set();
      if (run) { on = run.nodes; onEdges = run.edges; blocked = run.blocked; }
      else if (chosen && chosen.type === 'node' && nodes[chosen.id]) {
        const f = reach(chosen.id, 'out'), b = reach(chosen.id, 'in');
        on = f.nodes; onEdges = f.edges; anc = b.nodes; ancEdges = b.edges;
        if (inProgressView()) moves(chosen.id).forEach(m => { if (shown(m.e) && !gateOpen(m.e)) blocked.add(m.e.id); });
      } else if (chosen && chosen.type === 'edge') {
        const e = conns.find(x => x.id === chosen.id);
        if (e) { on = new Set([e.from, e.to, ...e.requires]); onEdges = new Set([e.id]); }
      }
      const any = !!on;
      for (const [id, el] of nodeEls) {
        el.classList.toggle('sel', !!chosen && chosen.type === 'node' && chosen.id === id);
        el.classList.toggle('on', any && on.has(id));
        el.classList.toggle('anc', any && !!anc && anc.has(id) && !on.has(id));
        el.classList.toggle('dim', any && !on.has(id) && !(anc && anc.has(id)));
        el.classList.toggle('owned', progressOn() && progress.has(id));
      }
      conns.forEach(e => {
        const p = edgeEls.get(e.id), lb = lblEls.get(e.id);
        if (!p) return;
        const r = rel(e), enc = encodeOf(e);
        const state = onEdges.has(e.id) ? 'on' : ancEdges.has(e.id) ? 'anc' : blocked.has(e.id) ? 'blocked' : any ? 'dim' : '';
        const hidden = !shown(e);
        const isSel = !!chosen && chosen.type === 'edge' && chosen.id === e.id;
        p.setAttribute('class', `eg-edge rel-${r.dir}${r.span > 1 ? ' skip' : ''}${enc.dash ? ' temp' : ''}${enc.dots ? ' secret' : ''} ${state}${isSel ? ' sel' : ''}${hidden ? ' hidden' : ''}`);
        p.style.strokeOpacity = String(enc.opacity);
        const m = `url(#${uid}-${isSel ? 'sel' : state && state !== 'dim' ? state : r.dir})`;
        p.setAttribute('marker-end', m);
        if (e.direction === 'two-way') p.setAttribute('marker-start', m); else p.removeAttribute('marker-start');
        lb.className = `eg-lbl rel-${r.dir} ${state}${hidden ? ' hidden' : ''}${lb.innerHTML ? '' : ' empty'}`;
      });
      for (const [, q] of reqEls) {
        const ed = conns.find(x => x.id === q.dataset.edge);
        const rl = (chosen && chosen.type === 'node' && (q.dataset.req === chosen.id || ed?.from === chosen.id || (ed?.direction === 'two-way' && ed?.to === chosen.id))) || (chosen && chosen.type === 'edge' && q.dataset.edge === chosen.id) || blocked.has(q.dataset.edge);
        q.setAttribute('class', `eg-reqlink${progress.has(q.dataset.req) ? ' met' : ''}${rl ? ' rel' : ''}${ed && !shown(ed) ? ' hidden' : ''}${progressOn() ? '' : ' hidden'}`);
      }
    }
    // The colours of the lines are one per relation: everything that shows a relation reads them in graph.css.
    const relPlaces = [wrap, legendEl, R.sidebar].filter(Boolean);
    function drawRelColors() {
      for (const el of relPlaces) for (const d of RELATIONS) { const c = ownRelColor(d); if (c) el.style.setProperty(`--eg-${d}`, c); else el.style.removeProperty(`--eg-${d}`); }
    }
    // The automatic colour of a relation comes from the stylesheet, and one of them from the Theme.
    function relColor(d) {
      const el = document.createElement('i');
      el.className = `eg-head rel-${d}`; wrap.appendChild(el);
      const c = getComputedStyle(el).color; el.remove();
      return c;
    }
    function renderGraph() { drawRelColors(); L = layout(); drawBands(); syncNodes(); syncEdges(); moveTo(L.pos); highlight(); }
    function refreshAll() { computeTiers(); syncNodes(); syncEdges(); paint(); highlight(); renderAlt(); side(); footer(); }

    // ---------- Other Representations ----------
    function renderAlt() {
      const ids = L.tiers.flat(), vis = conns.filter(shown);
      if (o.rep === 'matrix') {
        const head = ids.map(id => `<th class="eg-mx-col" data-col="${id}"><span>${nm(id)}</span></th>`).join('');
        const rows = ids.map(r => `<tr><th class="eg-mx-row" data-row="${r}"><i style="background:${colorOf(groupsOf(r)[0])}"></i>${nm(r)}<span class="eg-mx-st">${TIER[r]}</span></th>${ids.map(cid => {
          const st = TIER[cid] !== TIER[ids[ids.indexOf(cid) - 1]] ? ' st' : '';
          const e = vis.find(x => x.from === r && x.to === cid), m = vis.find(x => x.direction === 'two-way' && x.to === r && x.from === cid), hit = e || m;
          if (!hit) return `<td class="${r === cid ? 'diag' : ''}${st}" data-row="${r}" data-col="${cid}"></td>`;
          const dirc = rel(hit).dir, enc = encodeOf(hit);
          return `<td class="has rel-${e ? dirc : ({ forward: 'backward', backward: 'forward', lateral: 'lateral' })[dirc]}${e ? '' : ' mirror'}${enc.dash ? ' temp' : ''}${enc.dots ? ' secret' : ''}${st}${sel && sel.id === hit.id ? ' sel' : ''}" data-edge="${hit.id}" data-row="${r}" data-col="${cid}">${hit.direction === 'two-way' ? '⇄' : glyph(hit, false)}${progressOn() && hit.requires.length ? `<b class="${gateOpen(hit) ? 'open' : 'locked'}">${gateOpen(hit) ? ICON.unlock : ICON.lock}</b>` : ''}</td>`;
        }).join('')}</tr>`).join('');
        alt.innerHTML = `<div class="eg-alt-intro"><b>Adjacency matrix.</b> Rows connect to columns: ↓ ${esc(relWord('forward'))}, ↑ ${esc(relWord('backward'))}, ↔ ${esc(relWord('lateral'))}, ⇄ two-way (in both mirrored cells).</div><table class="eg-mx"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>`;
      } else if (o.rep === 'tree') {
        const minT = Math.min(...Object.values(TIER));
        const roots = sel && sel.type === 'node' && nodes[sel.id] ? [sel.id] : Object.keys(nodes).filter(id => TIER[id] === minT);
        const seen = new Set(); let dupes = 0;
        const line = (id, via, depth, path) => {
          const viaTxt = via ? `<span class="eg-tr-via rel-${rel(via.e).dir}">${via.e.direction === 'two-way' ? '⇄' : glyph(via.e, via.back)} ${esc(whenText(via.back ? (via.e.whenBack || via.e.when) : via.e.when))}</span>` : '';
          const dot = `<span class="eg-tr-dot" style="background:${colorOf(groupsOf(id)[0])}"></span>`;
          if (seen.has(id)) { dupes++; return `<div class="eg-tr" style="--d:${depth}">${dot}<span class="eg-tr-dup">↺ ${nm(id)}</span>${viaTxt}<span class="eg-tr-note">already shown above</span></div>`; }
          seen.add(id);
          return `<div class="eg-tr" style="--d:${depth}">${dot}<b>${nm(id)}</b><span class="eg-tr-st">${esc(tierName(TIER[id]))}</span>${viaTxt}</div>` + moves(id).filter(m => shown(m.e) && !path.includes(m.to)).map(m => line(m.to, m, depth + 1, path.concat(id))).join('');
        };
        const body = roots.map(r => line(r, null, 0, [])).join('');
        alt.innerHTML = `<div class="eg-alt-intro"><b>Tree outline</b> ${sel && sel.type === 'node' ? `from <b>${nm(sel.id)}</b>` : `from every ${noun()} in ${esc(tierName(minT))}`}. <b>${dupes}</b> repeat${dupes === 1 ? '' : 's'}: a tree can show this data but can’t store it.</div><div class="eg-tree">${body}</div>`;
      } else alt.innerHTML = '';
      wrap.dataset.rep = o.rep;
    }

    // ---------- Gestures ----------
    // How values and places are written comes from the host's Notation; a default keeps this file usable alone.
    const py = v => typeof v === 'string' ? `'${v}'` : typeof v === 'boolean' ? (v ? 'True' : 'False') : v && typeof v === 'object' ? JSON.stringify(v).replace(/"/g, "'").replace(/:/g, ': ').replace(/,/g, ', ') : String(v);
    // Used as given (not copied), so a Notation switch in the host shows up at once.
    const NT = opts.notation || { lit: py, label: 'Python' };
    const progName = () => (S.progress && S.progress.label || '').toLowerCase();
    function setRep(rep) {
      if (o.rep === rep) return;
      const was = o.rep; o.rep = rep; renderAlt(); header();
      if ((was === 'graph') !== (rep === 'graph')) [wrap.querySelector('.eg-graph'), alt].forEach(v => M.enter(v, { style: 'rise', duration: D() * .7 }));
    }
    function setView(v) { o.view = v; trace = null; header(); refreshAll(); }
    function select(s, quiet) { sel = s; trace = null; highlight(); if (o.rep !== 'graph') renderAlt(); if (!quiet && opts.onSelect) opts.onSelect(sel); side(); }
    function toggleProgress(id) {
      if (!progressOn()) return;
      const had = progress.has(id);
      had ? progress.delete(id) : progress.add(id);
      const opened = conns.filter(e => e.requires.includes(id));
      commit(`${nodes[id][N().label]} ${had ? 'not ' : ''}${progName()}`);
      refreshAll();
      opened.forEach(e => pop(lblEls.get(e.id)?.querySelector('.eg-gate')));
      const n = opened.filter(gateOpen).length;
      if (!had && n) toast(`Marking <b>${nm(id)}</b> ${esc(progName())} unlocks ${n} connection${n > 1 ? 's' : ''} elsewhere`);
      else if (had && opened.length) toast(`${opened.length} connection${opened.length > 1 ? 's' : ''} locked again`, 'err');
    }
    function defaultWhen(a, b) {
      const c0 = perWayQ()[0];
      if (!c0) return {};
      return { [c0.key]: c0.type === 'number' ? 10 + Math.max(0, TIER[b]) * 5 : c0.type === 'choice' ? c0.options[0] : (TIER[b] < TIER[a] ? 'back' : 'next') };
    }
    // A new connection's stored id follows the dataset's own pattern (e7, e8 → e9).
    function nextRid() {
      const ids = conns.map(e => String(e.rid ?? '')), m = ids.map(s => /^(.*?)(\d+)$/.exec(s)).filter(Boolean);
      if (!m.length) return 'c' + (conns.length + 1);
      const prefix = m[0][1];
      return prefix + (Math.max(...m.filter(x => x[1] === prefix).map(x => Number(x[2]))) + 1);
    }
    const freshId = () => { let id; do id = 'g' + (nextId++); while (conns.some(e => e.id === id)); return id; };
    // A new record takes the shape every existing record shares, so the list stays uniform.
    function newConn(a, b) {
      const shared = conns.length ? conns.map(c => c.had || []).reduce((acc, h) => acc.filter(k => h.includes(k))) : [];
      const e = { id: freshId(), from: a, to: b, direction: 'one-way', when: defaultWhen(a, b), requires: [], q: Object.fromEntries(plainQ().map(q => [q.key, q.default])), had: shared, rest: {} };
      if (shared.includes('id')) e.rid = nextRid();
      conns.push(e);
      return e;
    }
    function addConnection(a, b) {
      if (!nodes[a] || !nodes[b]) return;
      if (a === b) { shake(nodeEls.get(b)); return toast(`A ${noun()} can’t connect to itself`, 'err'); }
      const same = conns.find(e => (e.from === a && e.to === b) || (e.direction === 'two-way' && e.from === b && e.to === a));
      if (same) { shake(nodeEls.get(b)); pop(lblEls.get(same.id)); return toast(`${nm(a)} → ${nm(b)} already exists`, 'err'); }
      const rev = conns.find(e => e.from === b && e.to === a && e.direction === 'one-way');
      if (rev) {
        rev.direction = 'two-way'; rev.whenBack = defaultWhen(b, a);
        sel = { type: 'edge', id: rev.id };
        commit(`${nodes[b][N().label]} ⇄ ${nodes[a][N().label]}`);
        refreshAll(); pop(lblEls.get(rev.id));
        return toast(`${nm(b)} → ${nm(a)} already existed, so it became <b>one two-way</b> connection`);
      }
      const e = newConn(a, b);
      sel = { type: 'edge', id: e.id };
      commit(`connect ${nodes[a][N().label]} → ${nodes[b][N().label]}`);
      renderGraph();
      const r = rel(e);
      renderAlt(); side(); footer();
      toast(`<b>${esc(cap(relWord(r.dir)))}</b>${r.span > 1 ? `, across ${r.span} ${esc((N().tierLabel || 'tier').toLowerCase())}s: routed through the gaps` : ''}${N().tier ? '' : ' (tiers re-derived)'}`);
    }
    function removeEdge(id) {
      const e = conns.find(x => x.id === id); if (!e) return;
      conns = conns.filter(x => x.id !== id);
      sel = null;
      commit(`disconnect ${nodes[e.from]?.[N().label] ?? e.from} → ${nodes[e.to]?.[N().label] ?? e.to}`);
      renderGraph(); renderAlt(); side(); footer();
    }
    function mergePair(aId, bId) {
      const a = conns.find(x => x.id === aId), b = conns.find(x => x.id === bId);
      if (!a || !b) return;
      a.direction = 'two-way'; a.whenBack = b.when;
      conns = conns.filter(x => x !== b);
      sel = { type: 'edge', id: a.id };
      commit(`merge into ${nodes[a.from][N().label]} ⇄ ${nodes[a.to][N().label]}`);
      renderGraph(); renderAlt(); side(); footer(); pop(lblEls.get(a.id));
    }
    function flip(id) {
      const e = conns.find(x => x.id === id); if (!e) return;
      [e.from, e.to] = [e.to, e.from];
      if (e.direction === 'two-way') [e.when, e.whenBack] = [e.whenBack || e.when, e.when];
      commit(`flip ${nodes[e.to][N().label]} → ${nodes[e.from][N().label]}`);
      renderGraph(); renderAlt(); side();
      const p = edgeEls.get(id); if (p) drawIn(p);
    }
    function removeNode(id) {
      const gone = conns.filter(e => e.from === id || e.to === id), unlocks = conns.filter(e => e.requires.includes(id) && !gone.includes(e));
      const name = nodes[id][N().label];
      delete nodes[id]; progress.delete(id);
      conns = conns.filter(e => !gone.includes(e));
      unlocks.forEach(e => { e.requires = e.requires.filter(r => r !== id); });
      sel = null;
      commit(`delete ${name}`);
      renderGraph(); renderAlt(); side(); footer();
      toast(`Removed <b>${esc(name)}</b> with ${gone.length} connection${gone.length === 1 ? '' : 's'} and ${unlocks.length} requirement${unlocks.length === 1 ? '' : 's'} that pointed at it`);
    }
    function makeNode(name, tier, group) {
      const base = (name || 'New').trim() || 'New', slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'node';
      let id = slug, k = 2;
      while (nodes[id]) id = slug + k++;
      const rec = {};
      if (S.bind.key) rec[S.bind.key] = id;   // nodes stored as a list keep their key inside the record
      rec[N().label] = base;
      if (N().tier) rec[N().tier] = tier;
      if (N().group && group) rec[N().group] = Array.isArray(Object.values(nodes)[0]?.[N().group]) ? [group] : group;
      nodes[id] = rec;
      return id;
    }
    const freshLabel = () => {
      const taken = new Set(Object.values(nodes).map(r => r[N().label])), base = `New ${noun()}`;
      let l = base, k = 2;
      while (taken.has(l)) l = `${base} ${k++}`;
      return l;
    };
    function added(id, label) { sel = { type: 'node', id }; commit(label); renderGraph(); renderAlt(); side(); footer(); }
    function addNode(name, tier, group) { const id = makeNode(name, tier, group); added(id, `add ${nodes[id][N().label]}`); }
    // Insert tool on a node: a new node one tier further on, connected from it (the graph's "insert after").
    function addAfter(a) {
      const id = makeNode(freshLabel(), (TIER[a] || 1) + 1, groupsOf(a)[0]);
      computeTiers();
      newConn(a, id);
      added(id, `add ${nodes[id][N().label]} after ${nodes[a][N().label]}`);
    }
    // Insert tool on empty space: a new node in the tier band that was clicked, coloured like its nearest neighbour.
    function addNodeAt(ev) {
      const r = canvas.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
      const ti = Math.max(0, Math.min(L.tierVals.length, Math.round((y - TOP - NH / 2) / TIER_H)));
      const tier = ti < L.tierVals.length ? L.tierVals[ti] : Math.max(...L.tierVals) + 1;
      const near = (L.tiers[ti] || []).slice().sort((a, b) => Math.abs(cur[a].x + NW / 2 - x) - Math.abs(cur[b].x + NW / 2 - x))[0];
      addNode(freshLabel(), tier, near ? groupsOf(near)[0] : undefined);
    }
    // Moving a node to another tier stores the tier in that node's record. A graph whose tiers were all
    // derived gains a tier field first (named `tier`, or the first free `tierN`); the other nodes stay derived.
    function setTier(id, t) {
      if (!nodes[id] || !Number.isFinite(t) || TIER[id] === t) return;
      const from = tierName(TIER[id]), to = tierName(t);
      let made = null;
      if (!N().tier) {
        let f = 'tier', k = 2;
        while (Object.values(nodes).some(r => f in r)) f = 'tier' + k++;
        S.node.tier = made = f;
      }
      nodes[id] = Object.assign({}, nodes[id], { [N().tier]: t });
      sel = { type: 'node', id };
      commit(`move ${nodes[id][N().label]} to ${to}`);
      renderGraph(); renderAlt(); side(); footer();
      pop(nodeEls.get(id));
      toast(`Moved <b>${nm(id)}</b> from ${esc(from)} to <b>${esc(to)}</b>${made ? `. Its tier is now stored in a new <code>${esc(made)}</code> field; the other ${esc(nouns())} keep derived tiers` : ''}`);
    }
    function setQuality(id, key, value) {
      const e = conns.find(x => x.id === id); if (!e) return;
      let before;
      if (key.startsWith('when.') || key.startsWith('whenBack.')) {
        const [w, f] = key.split('.');
        e[w] = Object.assign({}, e[w] || {});
        if (value === '' || value === null || value === 'any') delete e[w][f]; else e[w][f] = value;
      } else if (key === 'direction') { before = e.direction; e.direction = value; if (value === 'two-way' && !e.whenBack) e.whenBack = Object.assign({}, e.when); }
      else if (key === 'requires') e.requires = value;
      else e.q[key] = value;
      commit(`${nodes[e.from][N().label]} → ${nodes[e.to][N().label]}: ${key.split('.').pop()} = ${typeof value === 'object' ? JSON.stringify(value) : value}`);
      refreshAll(); pop(lblEls.get(id));
      if (key === 'direction' && before !== value) { const p = edgeEls.get(id); if (p) drawIn(p); }
    }
    // One kind of declaration. perWay: each direction gets its own value (stored in when / whenBack,
    // shown on the label, unset means "any"); otherwise one value per connection, drawn by `encode`.
    function addQuality(label, type, options, encode, perWay = false) {
      const name = label.trim(), key = unusedKeys().includes(name) ? name : name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') || 'quality';
      if (!name) return toast('Give it a name first.', 'err');
      if (RESERVED.includes(key) || [S.bind.from, S.bind.to].includes(key) || S.qualities.some(q => q.key === key)) return toast(`<b>${esc(name)}</b> is already taken`, 'err');
      if (type === 'choice' && !options.length) return toast('A choice needs something to choose from.', 'err');
      const q = { key, label: cap(name.replace(/_/g, ' ')), type };
      if (type === 'choice') q.options = options;
      if (perWay) q.perWay = true;
      else {
        q.default = defaultOf(type, options);
        q.encode = encode === 'opacity' && type !== 'percent' ? 'badge' : encode || 'badge';
        // A field the records have already: this says how to show it.
        conns.forEach(e => { e.q[key] = key in e.rest ? e.rest[key] : q.default; delete e.rest[key]; });
      }
      S.qualities = S.qualities.concat(q);
      draft = null; openQ = key;
      commit(`Add Quality ${q.label}`);
      refreshAll();
      toast(perWay ? `Every connection can now have its own <b>${esc(q.label)}</b> for each way.` : `Every connection now has <b>${esc(q.label)}</b>.`);
    }
    const unusedKeys = () => [...new Set(conns.flatMap(e => [...Object.keys(e.rest), ...Object.keys(e.when), ...Object.keys(e.whenBack || {})]))].filter(k => !S.qualities.some(q => q.key === k));
    // What it says about the connections stays in the data, where a quality of that name finds it again.
    function removeQuality(key) {
      const q = S.qualities.find(x => x.key === key); if (!q) return;
      const kept = !q.perWay && conns.some(e => e.had.includes(key)) || q.perWay && conns.some(e => key in e.when || key in (e.whenBack || {}));
      if (!q.perWay) conns.forEach(e => { if (e.had.includes(key)) e.rest[key] = e.q[key]; delete e.q[key]; });
      S.qualities = S.qualities.filter(x => x !== q);
      if (openQ === key) openQ = null;
      commit(`Remove Quality ${q.label}`);
      refreshAll();
      if (kept) toast(`<b>${esc(q.label)}</b> is no longer shown. Its values stay in the data: add a quality called <b>${esc(key)}</b> to see them again.`);
    }
    function moveQuality(key, by) {
      const i = S.qualities.findIndex(q => q.key === key), q = S.qualities[i];
      // Past the next one of its sort: those of each way and those of both are listed apart.
      let j = i + by;
      while (S.qualities[j] && !S.qualities[j].perWay !== !q.perWay) j += by;
      if (!q || !S.qualities[j]) return;
      const list = S.qualities.slice();
      list.splice(i, 1); list.splice(j, 0, q);
      S.qualities = list;
      commit(`Move Quality ${q.label}`);
      refreshAll();
    }

    // ---------- How it looks: the rest of the schema ----------
    // `path` is a place in the schema; nothing there means the automatic one. Undo, and the file beside the data, have it.
    function setLook(path, value) {
      const next = withLook(S, path, value);
      if (JSON.stringify(next) === JSON.stringify(S)) return;
      const [a, b, c] = path;
      const label = b === 'colors' ? `Colour of ${a === 'relations' ? relWord(c) : c}` : b === 'group' ? `Colour by ${value || 'Nothing'}` : b === 'tierNames' ? `Name of ${N().tierLabel || 'Tier'} ${c}` : a === 'qualities' ? `Change ${S.qualities[b].label}` : 'Change Words';
      if (a === 'qualities') follow(S.qualities[b], next.qualities[b]);
      S = next; picking = false;
      commit(label);
      header(); renderGraph(); renderAlt(); side(); footer();
    }
    // Connections keep saying what they said when an option gets another name, or the usual value changes.
    function follow(was, now) {
      const opt = was.options && now.options && renamedOption(was.options, now.options);
      if (now.options && !now.perWay && was.options.includes(was.default) && !now.options.includes(now.default)) now.default = opt && was.default === opt[0] ? opt[1] : now.options[0];
      const to = v => opt && v === opt[0] ? opt[1] : v;
      conns.forEach(e => {
        if (now.perWay) return ['when', 'whenBack'].forEach(w => { if (opt && e[w] && e[w][now.key] === opt[0]) e[w] = Object.assign({}, e[w], { [now.key]: opt[1] }); });
        e.q[now.key] = !e.had.includes(now.key) && e.q[now.key] === was.default ? now.default : to(e.q[now.key]);
      });
    }
    function drawColors(pick = false) {
      syncNodes(); drawRelColors();
      if (picking !== pick) { picking = pick; highlight(); }
    }
    function previewColor(path, c) { S = withLook(S, path, c); drawColors(path[0] === 'relations'); }
    const groupColor = g => ['node', 'colors', g], lineColor = d => ['relations', 'colors', d];
    const groupMany = id => Array.isArray(nodes[id]?.[N().group]) || (nodes[id]?.[N().group] == null && Object.values(nodes).some(r => Array.isArray(r[N().group])));
    function setGroups(id, list) {
      const f = N().group, name = nodes[id][N().label];
      const v = groupMany(id) ? list : list[0] ?? '';
      if (JSON.stringify(v) === JSON.stringify(nodes[id][f])) return;
      nodes[id] = Object.assign({}, nodes[id], { [f]: v });
      commit(`${name}: ${f} = ${list.join(', ') || 'none'}`);
      refreshAll();
    }
    // The colour picker of the browser, where the menu was.
    function pickColor(path, now, at) {
      const el = document.createElement('input'), base = canvas.getBoundingClientRect(), was = S;
      let done = false;
      el.type = 'color'; el.className = 'eg-pick'; el.value = hexOf(now);
      el.style.left = at.x - base.left + 'px'; el.style.top = at.y - base.top + 'px';
      el.addEventListener('input', () => previewColor(path, el.value));
      el.addEventListener('change', () => { const c = el.value; done = true; S = was; setLook(path, c); });
      el.addEventListener('blur', () => { el.remove(); if (!done) { S = was; drawColors(); } });
      canvas.appendChild(el);
      el.focus(); el.showPicker ? el.showPicker() : el.click();
    }
    // ---------- Step-through ----------
    // Traversals are entries in the shared Step-through engine (shared/steps.js). Inside the Data Visualizer
    // the host's player is used (one Step bar, one run at a time) and the host's Step through panel lists
    // what stepSource() offers; standalone, the view makes its own player.
    const stepper = opts.stepper || Steps.player({ bar: () => wrap, pause: () => reduced() ? 450 : 768, speed: { get: () => o.speed, set: v => { o.speed = v; } } });
    function graphTarget(start) {
      const byId = new Map(conns.map(e => [e.id, e]));
      return {
        kind: 'graph', start,
        moves: n => moves(n).filter(m => shown(m.e)).map(m => ({ e: m.e.id, to: m.to })),
        open: id => !inProgressView() || gateOpen(byId.get(id)),
        name: id => nodes[id] ? nodes[id][N().label] : id, nouns: [noun(), nouns()],
        lit: (id, l) => l === 'js' ? JSON.stringify(id) : NT.lit(id),
      };
    }
    function addMarks(marks, fast) {
      marks.forEach(m => m.ids.forEach(id => {
        if (m.what === 'node') { trace.nodes.add(id); if (!fast) pop(nodeEls.get(id)); }
        else if (m.tone === 'blocked') { trace.blocked.add(id); if (!fast) shake(lblEls.get(id)); }
        else { trace.edges.add(id); if (!fast) { const p = edgeEls.get(id); if (p) drawIn(p); } }
      }));
    }
    // The first `upto` steps at once, with no animation (for pages that show a frozen trace).
    function showTrace(start, upto = Infinity, alg = 'bfs') {
      const it = Steps.get(alg).run(graphTarget(start));
      trace = { nodes: new Set([start]), edges: new Set(), blocked: new Set() };
      for (let i = 0, r; i < upto && !(r = it.next()).done; i++) addMarks(r.value.marks, true);
      highlight();
    }
    // What can be stepped through for the Selection: traversals from the selected node, in the graph drawing.
    function stepSource() {
      if (o.rep !== 'graph' || !sel || sel.type !== 'node' || !nodes[sel.id]) return null;
      const id = sel.id;
      return { target: graphTarget(id), from: nm(id), run: alg => runTrace(id, alg) };
    }
    function runTrace(start, alg = 'bfs') {
      if (busy || stepper.running) return false;
      busy = true; sel = { type: 'node', id: start };
      trace = { nodes: new Set([start]), edges: new Set(), blocked: new Set() };
      highlight(); side();
      return stepper.run(Steps.get(alg), graphTarget(start), null, {
        show(step, { fast }) { addMarks(step.marks, fast); highlight(); },
        end(sum) {
          busy = false;
          if (!sum) { trace = null; highlight(); side(); return; }
          highlight();
          if (opts.onInfo) opts.onInfo(sum.code);
          toast(sum.text);
          side();
        },
      });
    }

    // ---------- Pointer ----------
    // Tools (the host's Toolbar): Select clicks select; Insert adds a node (on empty space) or a node after the
    // clicked one; Delete removes what is clicked. With Select or Insert, dragging a node moves it to another
    // tier, and dragging from its output (bottom) or input (top) connector onto another node connects them.
    let dragged = false;
    function setTool(t) { o.tool = t; wrap.dataset.tool = t; }
    // Drags go through the shared tracker (drag.js): 6px to start, Esc cancels, and the click that follows
    // a drag (or a cancelled one) is not a click.
    const track = (e, h) => trackDrag(e, Object.assign({ after() { dragged = true; setTimeout(() => { dragged = false; }); } }, h));
    const nodeAt = ev => canvas.ownerDocument.elementFromPoint(ev.clientX, ev.clientY)?.closest('.eg-node');
    // Which tier band holds the middle of a node whose top is at y; one past the last band is a new tier.
    const bandAt = y => Math.max(0, Math.min(L.tierVals.length, Math.floor((y + NH / 2 + 30 - TOP) / TIER_H)));
    const tierAt = i => i < L.tierVals.length ? L.tierVals[i] : Math.max(...L.tierVals) + 1;
    function connectDrag(e, n, a, port) {
      const base = canvas.getBoundingClientRect(), outward = port === 'out';
      const clear = () => { canvas.classList.remove('connecting'); rubber.setAttribute('d', ''); nodesEl.querySelectorAll('.target').forEach(t => t.classList.remove('target')); };
      track(e, {
        start() { canvas.classList.add('connecting'); },
        move(ev) {
          const p = cur[a], x = p.x + NW / 2, y = outward ? p.y + NH : p.y;
          rubber.setAttribute('d', `M${x} ${y} L${ev.clientX - base.left} ${ev.clientY - base.top}`);
          const over = nodeAt(ev);
          nodesEl.querySelectorAll('.target').forEach(t => t.classList.remove('target'));
          if (over && over !== n) over.classList.add('target');
        },
        drop(ev) { clear(); const over = nodeAt(ev); if (over) outward ? addConnection(a, over.dataset.id) : addConnection(over.dataset.id, a); },
        cancel: clear,
      });
    }
    function moveDrag(e, n, a) {
      const base = canvas.getBoundingClientRect(), dx = e.clientX - base.left - cur[a].x, dy = e.clientY - base.top - cur[a].y;
      let at = -1;
      const clear = () => { canvas.classList.remove('moving'); n.classList.remove('moving'); bands.querySelector('.eg-band-new')?.remove(); bands.querySelectorAll('.drop').forEach(b => b.classList.remove('drop')); canvas.style.height = L.height + 'px'; };
      track(e, {
        start() {
          cancelAnimationFrame(raf); clearTimeout(settle);   // finish any layout animation where it is
          canvas.classList.add('moving'); n.classList.add('moving');
          // While moving, one more band below the last offers a new tier.
          bands.insertAdjacentHTML('beforeend', band(L.tierVals.length, `${esc(tierName(tierAt(L.tierVals.length)))} <i>new</i>`));
          bands.lastElementChild.classList.add('eg-band-new');
          canvas.style.height = L.height + TIER_H + 'px';
        },
        move(ev) {
          cur[a] = { x: ev.clientX - base.left - dx, y: ev.clientY - base.top - dy };
          paint();
          const i = bandAt(cur[a].y);
          if (i !== at) { at = i; [...bands.children].forEach((b, k) => b.classList.toggle('drop', k === i && tierAt(i) !== TIER[a])); }
        },
        drop() { clear(); const t = tierAt(at); if (t !== TIER[a]) setTier(a, t); else moveTo(L.pos); },
        cancel() { clear(); moveTo(L.pos); },
      });
    }
    canvas.addEventListener('pointerdown', e => {
      const n = e.target.closest('.eg-node');
      if (!n || busy || o.tool === 'delete' || e.button !== 0) return;
      e.preventDefault();   // no text selection while dragging
      const port = e.target.closest('.eg-port');
      port ? connectDrag(e, n, n.dataset.id, port.dataset.port) : moveDrag(e, n, n.dataset.id);
    });
    canvas.addEventListener('click', e => {
      if (dragged) { dragged = false; return; }
      if (busy) return;
      const n = e.target.closest('.eg-node'), lb = e.target.closest('.eg-lbl'), p = e.target.closest('.eg-edge');
      const edge = lb ? lb.dataset.id : p ? p.dataset.id : null;
      if (o.tool === 'delete') { if (n) removeNode(n.dataset.id); else if (edge) removeEdge(edge); return; }
      if (o.tool === 'insert') { if (n) addAfter(n.dataset.id); else if (!edge) addNodeAt(e); return; }
      if (n) select({ type: 'node', id: n.dataset.id });
      else if (edge) select({ type: 'edge', id: edge });
      else select(null);
    });
    canvas.addEventListener('dblclick', e => { const n = e.target.closest('.eg-node'); if (n && (o.tool || 'select') === 'select') toggleProgress(n.dataset.id); });
    // A right-click selects what is under it, and offers what the tools do.
    if (o.menu) canvas.addEventListener('contextmenu', e => {
      if (busy) return;
      const n = e.target.closest('.eg-node'), edge = e.target.closest('.eg-lbl, .eg-edge')?.dataset.id;
      e.preventDefault();
      if (n) select({ type: 'node', id: n.dataset.id }); else if (edge) select({ type: 'edge', id: edge });
      o.menu({ x: e.clientX, y: e.clientY }, n ? [
        ...(o.editMenu ? [...o.editMenu(), 'separator'] : []),
        { label: 'Add a Connected Node', run: () => addAfter(n.dataset.id) },
        ...groupsOf(n.dataset.id).map(g => ({ label: `Colour of “${g}”…`, run: () => pickColor(groupColor(g), colorOf(g), { x: e.clientX, y: e.clientY }) })),
        { label: 'Delete Node', detail: 'Delete', run: () => removeNode(n.dataset.id) },
      ] : edge ? [(d => ({ label: `Colour of “${relWord(d)}”…`, run: () => pickColor(lineColor(d), relColor(d), { x: e.clientX, y: e.clientY }) }))(rel(conns.find(x => x.id === edge)).dir),
        { label: 'Delete Connection', detail: 'Delete', run: () => removeEdge(edge) }] : [{ label: 'Add a Node', run: () => addNodeAt(e) }]);
    });
    // In the Matrix a cell is a possible connection: Insert connects its row to its column, Delete removes it.
    alt.addEventListener('click', e => {
      if (busy) return;
      const t = e.target.closest('[data-edge]'), td = e.target.closest('td[data-row]');
      if (o.tool === 'delete') { if (t) removeEdge(t.dataset.edge); return; }
      if (o.tool === 'insert') { if (td && !t) addConnection(td.dataset.row, td.dataset.col); return; }
      if (t) select({ type: 'edge', id: t.dataset.edge });
    });
    alt.addEventListener('mouseover', e => {
      const td = e.target.closest('td, th'); if (!td || !alt.querySelector('.eg-mx')) return;
      alt.querySelectorAll('.hx').forEach(x => x.classList.remove('hx'));
      if (td.dataset.row) alt.querySelectorAll(`[data-row="${td.dataset.row}"]`).forEach(x => x.classList.add('hx'));
      if (td.dataset.col) alt.querySelectorAll(`[data-col="${td.dataset.col}"]`).forEach(x => x.classList.add('hx'));
    });
    document.addEventListener('keydown', e => {
      // Only while this Representation is the one on screen.
      if (!R.main.isConnected || !R.main.offsetParent || e.target.isContentEditable || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.ctrlKey || e.metaKey) return;
      if (o.focused && !o.focused()) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { sel.type === 'edge' ? removeEdge(sel.id) : removeNode(sel.id); }
      if (e.key === 'Escape') select(null);
    });

    // ---------- Sidebar ----------
    const kv = rows => `<dl class="dv-kv">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`;
    const moveRow = (m, otherId) => `<div class="eg-row" data-pick-edge="${m.e.id}"><span class="eg-k rel-${rel(m.e).dir}">${m.e.direction === 'two-way' ? '⇄' : glyph(m.e, m.back)}</span><b>${nm(otherId)}</b><span class="eg-cond">${esc(whenText(m.back ? (m.e.whenBack || m.e.when) : m.e.when))}</span>${progressOn() && m.e.requires.length ? `<span class="eg-gate ${gateOpen(m.e) ? 'open' : 'locked'}">${gateOpen(m.e) ? ICON.unlock : ICON.lock} ${m.e.requires.map(nm).join(', ')}</span>` : ''}<span class="eg-mini">${encodeOf(m.e).badges.join('')}</span></div>`;
    function field(q, val, attr) {
      if (q.type === 'choice') return `<div class="dv-seg eg-seg" ${attr}>${q.options.map(v => `<button data-val="${esc(v)}" class="${v === val ? 'on' : ''}">${esc(v)}</button>`).join('')}</div>`;
      if (q.type === 'bool') return `<label class="eg-check"><input type="checkbox" ${attr}${val ? ' checked' : ''}><span>${val ? 'yes' : 'no'}</span></label>`;
      if (q.type === 'percent') return `<div class="eg-range"><input type="range" min="0" max="100" step="5" value="${Math.round(val * 100)}" ${attr}><span>${Math.round(val * 100)}%</span></div>`;
      return `<input class="field dv-in" ${q.type === 'number' ? 'type="number"' : ''} value="${esc(val ?? '')}" ${attr} placeholder="—">`;
    }
    const wayFields = (w, pre) => perWayQ().map(c => `<div class="row"><label>${esc(c.label)}</label>${c.type === 'choice' || c.type === 'bool'
      ? `<div class="dv-seg eg-seg" data-q="${pre}.${c.key}">${['any', ...(c.options || ['yes', 'no'])].map(v => `<button data-val="${esc(v)}" class="${(w && w[c.key] !== undefined ? w[c.key] : 'any') === v ? 'on' : ''}">${esc(v)}</button>`).join('')}</div>`
      : `<input class="field dv-in" ${c.type === 'number' ? 'type="number"' : ''} value="${esc(w && w[c.key] !== undefined ? w[c.key] : '')}" data-q="${pre}.${c.key}" placeholder="any">`}<span class="eg-enc" title="Each direction has its own value, shown on the label">each way</span></div>`).join('');
    // ---- What Properties can change about the look ----
    // Every field names its place in the schema, so one listener does them all.
    const look = path => `data-look="${esc(JSON.stringify(path))}"`;
    const text = (path, value, auto = '', label = '') => `<input class="field dv-in" ${look(path)} value="${esc(value ?? '')}" placeholder="${esc(auto)}"${label ? ` aria-label="${esc(label)}"` : ''}>`;
    const choose = (path, list, value) => `<select class="field dv-in" ${look(path)}>${list.map(([v, l]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    const row = (label, inner, title = '') => `<div class="row"${title ? ` title="${esc(title)}"` : ''}><label>${label}</label>${inner}</div>`;
    const colorField = (path, name, now) => `<input type="color" class="eg-sw" data-color="${esc(JSON.stringify(path))}" value="${hexOf(now)}" title="Colour of ${esc(name)}" aria-label="Colour of ${esc(name)}">`;
    const swatch = g => colorField(groupColor(g), g, colorOf(g)), lineSwatch = d => colorField(lineColor(d), relWord(d), relColor(d));
    const colorRow = (field, name, title, n, path, own) => `<div class="row eg-color"${title ? ` title="${esc(title)}"` : ''}>${field}<span class="eg-cname">${esc(name)}</span><span class="dv-dim">${n}</span>${own ? `<button class="eg-btn" data-autocolor="${esc(JSON.stringify(path))}" title="Back to the colour it gets by itself">Reset</button>` : ''}</div>`;
    const nodeFields = () => [...new Set(Object.values(nodes).flatMap(r => Object.keys(r)))];
    function colorsPanel() {
      const gs = allGroups(), by = N().group || '', most = 40;
      const n = g => Object.keys(nodes).filter(id => groupsOf(id).includes(g)).length;
      return panel('Colours', `<div class="eg-qform">${row('Colour by', choose(['node', 'group'], [['', '— nothing'], ...nodeFields().filter(f => f === by || !Object.values(nodes).some(r => r[f] && typeof r[f] === 'object' && !Array.isArray(r[f]))).map(f => [f, f])], by), `The field that says what colour a ${noun()} has`)}
        ${gs.slice(0, most).map(g => colorRow(swatch(g), g, '', n(g), groupColor(g), ownColor(g))).join('')}
        ${gs.length > most ? `<div class="dv-hint">And ${gs.length - most} more. Right-click a ${esc(noun())} for the colour of its own.</div>` : ''}
        <div class="eg-sub">Connections</div>${[['forward', 'down'], ['backward', 'up'], ['lateral', 'across']].map(([d, way]) => colorRow(lineSwatch(d), relWord(d), `A connection that goes ${way}`, conns.filter(e => rel(e).dir === d).length, lineColor(d), ownRelColor(d))).join('')}</div>`);
    }
    function wordsPanel() {
      const tiers = [...new Set(Object.values(TIER))].sort((a, b) => a - b), word = N().tierLabel || 'Tier';
      const r = (d, label) => row(label, text(['relations', d], S.relations[d] === d ? '' : S.relations[d], d));
      return panel('Words', `<div class="eg-qform">${row('Each node is a', text(['node', 'noun'], N().noun, 'node'))}
        ${row('Small text', `${text(['node', 'subtitle'], N().subtitle, 'none')}<select class="field eg-addfield" aria-label="Add a field to the small text"><option value="" selected>+ Field</option>${nodeFields().map(f => `<option>${esc(f)}</option>`).join('')}</select>`, `Under the name of each ${noun()}. A field in braces, such as {${nodeFields()[0] ?? 'name'}}, is replaced by its value.`)}
        ${row('A row is a', text(['node', 'tierLabel'], N().tierLabel, 'Tier'))}
        ${tiers.map(t => row(`Row ${esc(t)}`, text(['node', 'tierNames', String(t)], N().tierNames && N().tierNames[t], `${word} ${t}`))).join('')}
        <div class="eg-sub">A connection that goes</div>${r('forward', 'Down')}${r('backward', 'Up')}${r('lateral', 'Across')}
        ${progressOn() ? `<div class="eg-sub">Progress</div>${row('Done is called', text(['progress', 'label'], S.progress.label, 'Done'))}${row('Its view', text(['progress', 'view'], S.progress.view, 'Progress view'))}` : ''}</div>`);
    }
    // One quality is open at a time. `draft` is the new one being filled in.
    let openQ = null, draft = null;
    const newDraft = () => ({ label: '', type: 'choice', options: 'low, normal, high', encode: 'badge', perWay: false });
    const encodings = type => Object.entries(ENCODINGS).filter(([k]) => k !== 'opacity' || type === 'percent');
    function qualitiesPanel() {
      const one = q => {
        const i = S.qualities.indexOf(q), at = k => ['qualities', i, k], same = S.qualities.filter(x => !x.perWay === !q.perWay), k = same.indexOf(q);
        const head = `<button class="eg-qhead" data-openq="${esc(q.key)}" aria-expanded="${openQ === q.key}">${ICON.chev}<b>${esc(q.label)}</b><span class="dv-dim">${q.perWay ? 'each way' : esc(ENCODINGS[q.encode] || 'nothing')}</span></button>`;
        if (openQ !== q.key) return `<div class="eg-q">${head}</div>`;
        return `<div class="eg-q open">${head}
          ${row('Name', text(at('label'), q.label, q.key))}
          ${q.type === 'choice' ? row('Choices', text(at('options'), (q.options || []).join(', '))) : row('It is', `<span class="dv-dim">${esc(QTYPES[q.type] || q.type)}</span>`)}
          ${q.perWay ? `${row('Before it', text(at('prefix'), q.prefix, 'nothing'), 'Written in front of the value on the label')}${row('After it', text(at('suffix'), q.suffix, 'nothing'), 'Written after the value on the label')}`
            : `${row('Usually', field(q, q.default, look(at('default'))), 'What a connection has that says nothing else. It is not drawn.')}
          ${row('Drawn as', choose(at('encode'), encodings(q.type), q.encode || 'none'))}
          ${q.encode === 'badge' || (q.encode === 'dash' && q.type === 'bool') ? row('Label text', text(at('badge'), q.badge, q.type === 'bool' ? q.label : '{v}'), '{v} is the value') : ''}
          ${progressOn() ? row('Secret', `<label class="eg-check"><input type="checkbox" ${look(at('hideInProgressView'))}${q.hideInProgressView ? ' checked' : ''}><span>hidden in ${esc(S.progress.view || 'the progress view')}</span></label>`, 'A connection that has it is left out of that view') : ''}`}
          <div class="dv-ops"><button class="dv-op" data-moveq="-1"${k ? '' : ' disabled'}>Move Up</button><button class="dv-op" data-moveq="1"${k < same.length - 1 ? '' : ' disabled'}>Move Down</button><button class="dv-op" data-act="removeq">Remove</button></div></div>`;
      };
      const d = draft;
      return panel('Qualities of a connection', `<div class="eg-qform">${[...perWayQ(), ...plainQ()].map(one).join('') || '<div class="dv-hint">None yet. A quality is something each connection has, such as how long it takes.</div>'}
        ${d ? `<div class="eg-q open"><div class="eg-sub">New quality</div>
          ${row('Name', `<input class="field dv-in" data-draft="label" value="${esc(d.label)}" list="eg-unused" placeholder="Priority"><datalist id="eg-unused">${unusedKeys().map(k => `<option value="${esc(k)}"></option>`).join('')}</datalist>`)}
          ${row('It is', `<select class="field dv-in" data-draft="type">${Object.entries(QTYPES).map(([k, l]) => `<option value="${k}"${k === d.type ? ' selected' : ''}>${l}</option>`).join('')}</select>`)}
          ${d.type === 'choice' ? row('Choices', `<input class="field dv-in" data-draft="options" value="${esc(d.options)}">`) : ''}
          ${row('Each way', `<label class="eg-check"><input type="checkbox" data-draft="perWay"${d.perWay ? ' checked' : ''}><span>has its own</span></label>`, 'Each direction of a two-way connection has its own value, shown on the label')}
          ${d.perWay ? '' : row('Drawn as', `<select class="field dv-in" data-draft="encode">${encodings(d.type).map(([k, l]) => `<option value="${k}"${k === d.encode ? ' selected' : ''}>${l}</option>`).join('')}</select>`)}
          <div class="dv-ops"><button class="dv-op" data-act="addq">Add</button><button class="dv-op" data-act="cancelq">Cancel</button></div></div>`
          : '<div class="dv-ops"><button class="dv-op" data-act="newq">Add a Quality…</button></div>'}</div>`);
    }
    // One sidebar contract (DATA-VISUALIZER.md §6): the host draws the shared panels (Item with its path, value,
    // type and stored literal; the Collection; Code; Step through). This view supplies only its own part:
    // a title and rows for the Item panel, its own panels, and its action buttons.
    function sideParts() {
      const out = { title: null, rows: [], panels: [], actions: '' };
      if (sel && sel.type === 'node' && nodes[sel.id]) {
        const id = sel.id, f = reach(id, 'out'), allR = reach(id, 'out', false);
        const unl = conns.filter(e => e.requires.includes(id));
        out.title = `${nm(id)} <span class="dv-dim">· ${esc(noun())}</span>`;
        if (N().group) {
          const gs = groupsOf(id), many = groupMany(id), known = allGroups().map(String);
          const list = `<datalist id="eg-groups">${known.filter(g => !many || !gs.some(x => String(x) === g)).map(g => `<option value="${esc(g)}"></option>`).join('')}</datalist>`;
          out.rows.push([esc(cap(N().group)), `<div class="eg-groups">${many
            ? `${gs.map((g, i) => `<span class="eg-gchip">${swatch(g)}<span>${esc(g)}</span><button class="dv-x" data-ungroup="${i}" title="Take ${esc(g)} away">×</button></span>`).join('')}<input class="field dv-in eg-addgroup" list="eg-groups" placeholder="Add…" aria-label="Add ${esc(N().group)}" value="">`
            : `${gs.length ? swatch(gs[0]) : ''}<input class="field dv-in eg-setgroup" list="eg-groups" placeholder="none" aria-label="${esc(cap(N().group))}" value="${esc(gs[0] ?? '')}">`}${list}</div>`]);
        }
        // The keyboard way to move a node between tiers (dragging it is the other).
        const tv = [...new Set(Object.values(TIER))].sort((a, b) => a - b), nt = Math.max(...tv) + 1;
        out.rows.push([esc(N().tierLabel || 'Tier'), `<select class="field dv-in eg-tiersel" title="Move this ${esc(noun())} to another ${esc((N().tierLabel || 'tier').toLowerCase())}">${tv.concat(nt).map(t => `<option value="${t}"${t === TIER[id] ? ' selected' : ''}>${esc(tierName(t))}${t === nt ? ' (new)' : ''}</option>`).join('')}</select>${DERIVED.has(id) ? ' <span class="dv-dim">derived</span>' : ''}`]);
        if (progressOn()) out.rows.push([esc(S.progress.label), `<button class="eg-btn${progress.has(id) ? ' on' : ''}" data-act="own">${progress.has(id) ? esc(S.progress.label) + ' ✓' : 'Not ' + esc(progName())}</button>`]);
        out.rows.push(['Can reach', `<b>${f.nodes.size - 1}</b> ${f.nodes.size === 2 ? noun() : nouns()}${allR.nodes.size > f.nodes.size ? ` <span class="dv-dim">(${allR.nodes.size - f.nodes.size} more once unlocked)</span>` : ''}`]);
        out.panels.push(panel('Connects to', moves(id).filter(m => shown(m.e)).map(m => moveRow(m, m.to)).join('') || '<div class="dv-hint">Nothing further.</div>'));
        out.panels.push(panel('Comes from', movesIn(id).filter(m => shown(m.e)).map(m => moveRow(m, m.from)).join('') || `<div class="dv-hint">A starting ${esc(noun())}.</div>`));
        if (progressOn() && unl.length) out.panels.push(panel(`Once ${nm(id)} is ${esc(progName())}, these unlock`, unl.map(e => `<div class="eg-row" data-pick-edge="${e.id}"><span class="eg-gate ${gateOpen(e) ? 'open' : 'locked'}">${gateOpen(e) ? ICON.unlock : ICON.lock}</span><b>${nm(e.from)} → ${nm(e.to)}</b></div>`).join('')));
        out.actions = `<div class="dv-ops"><button class="dv-op" data-act="tree">Show as tree</button><button class="dv-op" data-act="delnode">Delete ${esc(noun())}</button></div>`;
      } else if (sel && sel.type === 'edge' && conns.find(x => x.id === sel.id)) {
        const e = conns.find(x => x.id === sel.id), twoWay = e.direction === 'two-way';
        out.title = `${nm(e.from)} ${twoWay ? '⇄' : '→'} ${nm(e.to)}`;
        out.rows.push(['Relation', `${lineSwatch(rel(e).dir)} <span class="eg-kind rel-${rel(e).dir}">${esc(relText(e))}</span> <span class="dv-dim">derived</span>`]);
        if (progressOn()) out.rows.push(['Gate', e.requires.length ? (gateOpen(e) ? '<span class="eg-open">open</span>' : '<span class="eg-locked">locked</span>') : '<span class="dv-dim">no requirement</span>']);
        out.panels.push(panel('Connection', `<div class="eg-qform">
          <div class="row"><label>Direction</label>${field({ type: 'choice', options: ['one-way', 'two-way'] }, e.direction, 'data-q="direction"')}<button class="eg-btn" data-act="flip" title="Swap the ends">⇆ flip</button></div>
          ${S.qualities.length ? `<div class="eg-sub">Qualities</div>` : ''}
          ${perWayQ().length ? (twoWay ? `<div class="eg-way">${nm(e.from)} → ${nm(e.to)}</div>${wayFields(e.when, 'when')}<div class="eg-way">${nm(e.to)} → ${nm(e.from)}</div>${wayFields(e.whenBack || e.when, 'whenBack')}${plainQ().length ? '<div class="eg-way">Both ways</div>' : ''}` : wayFields(e.when, 'when')) : ''}
          ${plainQ().map(q => `<div class="row"><label>${esc(q.label)}</label>${field(q, e.q[q.key], `data-q="${q.key}"`)}${q.encode && q.encode !== 'none' ? `<span class="eg-enc" title="How it is drawn">${esc(ENCODINGS[q.encode] || q.encode)}</span>` : ''}</div>`).join('')}</div>`));
        if (progressOn()) {
          const opts2 = Object.keys(nodes).filter(id => id !== e.from && id !== e.to).map(id => `<option value="${id}">${nm(id)}${e.requires.includes(id) ? ' ✓' : ''}</option>`).join('');
          out.panels.push(panel('Requirement', `<div class="dv-hint">${e.requires.length ? `Needs ${e.requires.map(rq => `<span class="eg-req-chip${progress.has(rq) ? ' met' : ''}">${nm(rq)}</span>`).join(' ')} ${esc(progName())}` : 'None.'}</div><div class="row"><label>Toggle</label><select class="field dv-in eg-reqsel">${opts2}</select></div><div class="dv-ops"><button class="dv-op" data-act="req">Add / remove</button></div>`));
        }
        out.panels.push(qualitiesPanel());
        out.actions = `<div class="dv-ops"><button class="dv-op" data-act="deledge">Delete connection</button></div>`;
      } else {
        const cnt = d => conns.filter(e => rel(e).dir === d).length;
        // What can be changed comes first, the colours before all: they are what people look for.
        out.panels.push(colorsPanel());
        out.panels.push(panel(`${esc(S.bind.nodes)} + ${esc(S.bind.connections)}`, kv([[cap(nouns()), Object.keys(nodes).length], [esc(cap(relWord('forward'))), cnt('forward')], [esc(cap(relWord('backward'))), cnt('backward')], [esc(cap(relWord('lateral'))), cnt('lateral')], ['Two-way', conns.filter(e => e.direction === 'two-way').length], ['Skipping tiers', conns.filter(e => rel(e).span > 1).length], ...(progressOn() ? [['Requirements', conns.filter(e => e.requires.length).length]] : [])]) +
          `<div class="dv-hint">Click a ${esc(noun())} or a connection. Drag a ${esc(noun())} to move it to another ${esc((N().tierLabel || 'tier').toLowerCase())}; drag from its output (bottom) or input (top) connector onto another ${esc(noun())} to connect them.${progressOn() ? ` Double-click toggles <i>${esc(progName())}</i>.` : ''}</div>`));
        out.panels.push(wordsPanel(), qualitiesPanel());
        const iss = checks();
        out.panels.push(panel(`Checks <span class="dv-dim">· ${iss.length ? iss.length + ' found' : 'all good'}</span>`, iss.map((i, k) => `<div class="eg-issue ${i.kind}">${i.text}${i.fix ? ` <button class="eg-btn" data-fix="${k}">Merge</button>` : ''}</div>`).join('') || '<div class="dv-hint">Everything is reachable and every requirement can be met.</div>'));
        out.panels.push(panel(`Add ${esc(noun())}`, `<div class="row"><label>${esc(cap(N().label))}</label><input class="field dv-in eg-newname" value="New ${esc(noun())}"></div>
          ${N().tier ? `<div class="row"><label>${esc(N().tierLabel || 'Tier')}</label><select class="field dv-in eg-newtier">${[...new Set(Object.values(TIER))].sort((a, b) => a - b).concat(Math.max(...Object.values(TIER)) + 1).map(t => `<option>${t}</option>`).join('')}</select></div>` : ''}
          ${N().group ? `<div class="row"><label>${esc(cap(N().group))}</label><select class="field dv-in eg-newgroup">${allGroups().map(g => `<option>${esc(g)}</option>`).join('')}</select></div>` : ''}
          <div class="dv-ops"><button class="dv-op" data-act="addnode">Add</button></div>`));
      }
      return out;
    }
    // Hosted, the host draws the sidebar around sideParts(); standalone, the parts are drawn on their own.
    function side() {
      if (opts.onSide) return opts.onSide();
      if (!R.sidebar) return;
      const p = sideParts();
      morph(R.sidebar, `<div class="dv-side">${p.title ? panel(p.title, kv(p.rows)) : ''}${p.panels.join('')}${p.actions}</div>`);
    }
    if (R.sidebar) {
      if (!opts.onSide) keepFolds(R.sidebar);
      R.sidebar.addEventListener('click', e => {
        const pick = e.target.closest('[data-pick-edge]'); if (pick) return select({ type: 'edge', id: pick.dataset.pickEdge });
        const fix = e.target.closest('[data-fix]'); if (fix) { const i = checks()[Number(fix.dataset.fix)]; if (i && i.fix) mergePair(i.fix.a, i.fix.b); return; }
        const seg = e.target.closest('[data-q] [data-val]');
        if (seg && sel && sel.type === 'edge') return setQuality(sel.id, seg.closest('[data-q]').dataset.q, seg.dataset.val);
        const oq = e.target.closest('[data-openq]'); if (oq) { openQ = openQ === oq.dataset.openq ? null : oq.dataset.openq; return side(); }
        const mq = e.target.closest('[data-moveq]'); if (mq) return moveQuality(openQ, Number(mq.dataset.moveq));
        const ac = e.target.closest('[data-autocolor]'); if (ac) return setLook(JSON.parse(ac.dataset.autocolor));
        const ug = e.target.closest('[data-ungroup]'); if (ug && sel && sel.type === 'node') return setGroups(sel.id, groupsOf(sel.id).filter((_, i) => i !== Number(ug.dataset.ungroup)));
        const lseg = e.target.closest('[data-look] [data-val]'); if (lseg) return setLook(JSON.parse(lseg.closest('[data-look]').dataset.look), lseg.dataset.val);
        const b = e.target.closest('[data-act]'); if (!b) return;
        const v = s => R.sidebar.querySelector(s)?.value;
        ({
          own: () => toggleProgress(sel.id), tree: () => opts.onRep ? opts.onRep('tree') : setRep('tree'), delnode: () => removeNode(sel.id),
          deledge: () => removeEdge(sel.id), flip: () => flip(sel.id),
          req: () => { const ed = conns.find(x => x.id === sel.id), cid = v('.eg-reqsel'); setQuality(sel.id, 'requires', ed.requires.includes(cid) ? ed.requires.filter(r => r !== cid) : ed.requires.concat(cid)); },
          newq: () => { draft = newDraft(); openQ = null; side(); R.sidebar.querySelector('[data-draft="label"]')?.focus(); },
          cancelq: () => { draft = null; side(); },
          addq: () => addQuality(draft.label, draft.type, optionsOf(draft.options), draft.encode, draft.perWay),
          removeq: () => removeQuality(openQ),
          addnode: () => addNode(v('.eg-newname'), Number(v('.eg-newtier')) || 1, v('.eg-newgroup')),
        })[b.dataset.act]?.();
      });
      R.sidebar.addEventListener('change', e => {
        const t = e.target, k = t.dataset.q;
        const val = () => t.type === 'checkbox' ? t.checked : t.type === 'range' ? Number(t.value) / 100 : t.type === 'number' ? (t.value === '' ? '' : Number(t.value)) : t.value;
        if (t.dataset.draft) { if (!draft) return; draft[t.dataset.draft] = val(); if (t.dataset.draft === 'type' && draft.encode === 'opacity') draft.encode = 'badge'; return side(); }
        if (t.dataset.color !== undefined) { const c = t.value; if (before) S = before; before = null; return setLook(JSON.parse(t.dataset.color), c); }
        if (t.dataset.look) return changed(t, JSON.parse(t.dataset.look), val());
        if (t.classList.contains('eg-addfield')) { const f = `{${t.value}}`; return setLook(['node', 'subtitle'], N().subtitle ? `${N().subtitle} ${f}` : f); }
        if ((t.classList.contains('eg-addgroup') || t.classList.contains('eg-setgroup')) && sel && sel.type === 'node') {
          const add = t.classList.contains('eg-addgroup'), g = groupValue(t.value, allGroups());
          t.value = add ? '' : t.value;
          return setGroups(sel.id, add ? [...new Set(groupsOf(sel.id).concat(g === '' ? [] : g))] : g === '' ? [] : [g]);
        }
        if (t.classList.contains('eg-tiersel') && sel && sel.type === 'node') return setTier(sel.id, Number(t.value));
        if (!k || !sel || sel.type !== 'edge') return;
        setQuality(sel.id, k, val());
      });
      // What a field of the look was given: some cannot be empty, and go back to what they were.
      function changed(t, path, value) {
        const [a, b, c] = path;
        if (typeof value === 'string') value = value.trim();
        if (a === 'relations' && value === '') value = b;
        if (a === 'node' && b === 'noun' && value === '') value = 'node';
        if (a === 'progress' && value === '') value = b === 'label' ? 'Done' : undefined;
        if (a === 'qualities') {
          if (c === 'label' && value === '') value = S.qualities[b].key;
          if (c === 'options') { value = optionsOf(value); if (!value.length) { t.value = t.getAttribute('value'); return toast('A choice needs something to choose from.', 'err'); } }
          if (c === 'hideInProgressView' && !value) value = undefined;
          if (c === 'default' && value === '' && t.type === 'number') value = 0;
        }
        setLook(path, value);
        side();
      }
      // The colour shows while it is being picked, and is one change when it is.
      let before = null;
      R.sidebar.addEventListener('input', e => {
        const t = e.target;
        if (t.type === 'range') t.nextElementSibling.textContent = t.value + '%';
        else if (t.dataset.draft === 'label' || t.dataset.draft === 'options') draft[t.dataset.draft] = t.value;
        else if (t.dataset.color !== undefined) { before = before || S; previewColor(JSON.parse(t.dataset.color), t.value); }
      });
      R.sidebar.addEventListener('focusout', () => { if (before) { S = before; before = null; drawColors(); } });
      // Enter is done with a field, Esc leaves it as it was, as in the rest of Properties. So Undo is the app's again.
      R.sidebar.addEventListener('keydown', e => {
        const t = e.target;
        if (t.tagName !== 'INPUT' || t.dataset.draft || !t.matches('[data-look], [data-q], .eg-setgroup, .eg-addgroup')) return;
        if (e.key === 'Escape') { t.value = t.getAttribute('value') ?? ''; e.stopPropagation(); }
        if (e.key === 'Enter' || e.key === 'Escape') t.blur();
      });
      R.sidebar.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.draft && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') { e.preventDefault(); addQuality(draft.label, draft.type, optionsOf(draft.options), draft.encode, draft.perWay); } });
    }
    // The host's header picks the Representation; this slot only holds the graph's own view switch.
    function header() {
      if (!R.header) return;
      R.header.innerHTML = progressOn() ? `<div class="dv-seg" title="Designer view shows everything; the progress view hides hidden connections and enforces requirements">${[['all', 'Designer view'], ['progress', S.progress.view || 'Progress view']].map(([k, l]) => `<button data-view="${k}" class="${o.view === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>` : '';
    }
    if (R.header) R.header.addEventListener('click', e => { const v = e.target.closest('[data-view]'); if (v) setView(v.dataset.view); });
    function footer() {
      if (!legendEl) return;
      const sw = (cls, d, two) => `<svg width="34" height="12"><path d="M3 6H29" class="eg-edge ${cls}" marker-end="url(#${uid}-${d})"${two ? ` marker-start="url(#${uid}-${d})"` : ''}/></svg>`;
      const enc = S.qualities.filter(q => q.encode === 'dash' || q.encode === 'dots' || q.encode === 'opacity').map(q => `<span>${sw(`rel-forward${q.encode === 'dash' ? ' temp' : q.encode === 'dots' ? ' secret' : ''}`, 'forward')}${q.encode === 'opacity' ? 'fainter = lower ' : ''}${esc(q.label.toLowerCase())}</span>`).join('');
      legendEl.innerHTML = `<div class="eg-legend">
        ${RELATIONS.map(d => `<span>${sw(`rel-${d}`, d)}${esc(relWord(d))}</span>`).join('')}
        <span>${sw('rel-forward', 'forward', true)}two-way</span>${enc}
        ${progressOn() ? '<span><svg width="26" height="12"><path d="M3 6H23" class="eg-reqlink rel"/></svg>requirement</span>' : ''}
        <span class="eg-sp"></span><span class="dv-dim">${progressOn() ? `${progress.size} ${esc(progName())} · ${conns.filter(e => e.requires.length && gateOpen(e)).length} of ${conns.filter(e => e.requires.length).length} requirements met` : `${Object.keys(nodes).length} ${esc(nouns())} · ${conns.length} connections`}</span></div>`;
    }
    // The host's data changed (undo, redo, an edit in another Representation): redraw in place, animated.
    function setData(ds) {
      const schemaChanged = JSON.stringify(ds.schema) !== JSON.stringify(S);
      load(ds);
      if (sel && !(sel.type === 'node' ? nodes[sel.id] : conns.some(e => e.id === sel.id))) sel = null;
      trace = null;
      if (schemaChanged) header();
      renderGraph(); renderAlt(); side(); footer();
    }

    setTool(o.tool || 'select');
    renderGraph(); renderAlt(); header(); side(); footer();
    if (window.ResizeObserver) new ResizeObserver(() => paint()).observe(canvas);

    return {
      select(id, type = 'node') { select(id == null ? null : { type, id }); },
      selectQuiet(s) { select(s, true); },
      edgeId(rid) { const e = conns.find(x => String(x.rid) === String(rid)); return e && e.id; },
      setData, setRep, setView, setTool, toggleProgress, addConnection, removeNode, removeEdge, addNode, addAfter, flip, runTrace, showTrace, stepSource, sideParts, checks, setQuality, addQuality, removeQuality, setLook, mergePair, serialize, snapshot,
      freeze(t) { R.main.getAnimations({ subtree: true }).forEach(a => { const end = a.effect.getComputedTiming().endTime; a.pause(); a.currentTime = Math.min(end, t * end); }); },
      get rep() { return o.rep; }, get selection() { return sel; },
      get conns() { return conns; }, get nodes() { return nodes; }, get schema() { return S; }, get tiers() { return TIER; },
    };
  }

  export const GraphView = { create, PALETTE };
