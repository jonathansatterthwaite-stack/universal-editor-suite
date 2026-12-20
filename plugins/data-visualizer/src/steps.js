/* Step-through engine: an optional module, like the motion kit, for editors that animate algorithms.
 * Not a core service; the framework version is specified in docs/PLAN.md §7.7.
 *
 * An algorithm is an entry in one list. It is a generator that yields steps and returns a summary;
 * it never sleeps, draws or touches the DOM. The Player does the pacing, the caption, speed,
 * pause, single-stepping and cancelling, the same way in every editor.
 *
 *   Steps.define({ id, label, group, fits(t), needs(t), *run(t, input) })   add an algorithm
 *        group: 'sort' | 'search' | 'traverse' | 'timeline'   label: string or (t) => string
 *        fits: can it run on this kind of target at all (decides whether it is listed)
 *        needs: a precondition the user can fix; returns a message (HTML) when unmet, else null
 *        t: a target adapter the host builds (see "Targets" below)
 *   Steps.list(t, group?)  algorithms that fit this target      Steps.get(id)
 *   Steps.labelOf(a, t)   Steps.GROUPS (group → heading)
 *   Steps.player({ bar: () => element, pause: () => ms at 1×, speed?: { get, set }, scroller?: () => element })  one per host;
 *     one run at a time. `scroller` is what scrolls `bar`, if anything: the Step bar stays at the bottom of what is in sight.
 *        speed is the Area's one speed: the Step bar's speed button edits it, so it matches the editor's own control
 *     .run(algorithm, t, input, { prepare(step), show(step, info), end(summary | null, info), refuse(msg) })  → Promise
 *        prepare runs before a step's act (its result is info.before); end gets null when stopped;
 *        refuse(message) is called instead of running when the algorithm's needs() is unmet
 *     .pause() .resume() .next() .finish() .stop()   .running
 *
 * A step:    { caption, marks: [{ ids, tone }], act(), weight, setup }
 *   caption  plain text shown in the Step bar
 *   marks    what to highlight; the host decides what each tone looks like
 *            tones: 'cmp' compared · 'ok' in order · 'cur' current · 'out' ruled out ·
 *                   'found' · 'reach' reached · 'blocked' gated
 *   act      the change this step makes (a swap); run before show()
 *   weight   pause multiplier (default 1)
 *   setup    true for a step that only gets things ready (not counted in the Step bar)
 * A summary: { text (HTML), kind: '' | 'err', label (for the timeline), code: { py, js }, found }
 * info:      { n (step number), fast (true while finishing: skip animation), before, cancelled }
 *
 * Targets
 *   sequence  { kind: 'sequence', linked, length, id(i), val(i), fmt(i), cmp(i, j), swap(i, j), name: { py, js }, lit(v, notation) }
 *   graph     { kind: 'graph', start, moves(n) → [{ e, to }], open(e) → bool, name(n), nouns: [one, many], lit(n, notation) }
 *             graph marks also say what they mark: { ids, tone, what: 'node' | 'edge' }
 *   timeline  { kind: 'timeline', length, label(i), goto(i) }   an Operation timeline (any editor with undo)
 */
import { Motion } from './motion.js';

  const REG = [];
  const define = a => (REG.push(a), a);
  const list = (t, group) => REG.filter(a => (!group || a.group === group) && (!a.fits || a.fits(t)));
  const get = id => REG.find(a => a.id === id);
  const labelOf = (a, t) => typeof a.label === 'function' ? a.label(t) : a.label;
  const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const GROUPS = { sort: 'Sort', search: 'Search', traverse: 'Traverse', timeline: 'Timeline' };

  // ---------- Sorts ----------
  const sortDone = (name, comps, swaps, code) => ({
    text: `Sorted with <b>${comps}</b> comparisons and <b>${swaps}</b> swaps`,
    label: `${name} (${comps} compares)`, code,
  });
  const sortable = t => t.kind === 'sequence' && !t.linked && t.length > 1;

  define({
    id: 'insertion', label: 'Insertion sort', group: 'sort', fits: sortable,
    *run(t) {
      let comps = 0, swaps = 0;
      for (let i = 1; i < t.length; i++) {
        for (let j = i; j > 0; j--) {
          const a = t.fmt(j - 1), b = t.fmt(j), ids = [t.id(j - 1), t.id(j)];
          comps++;
          yield { caption: `Compare ${a} and ${b}`, marks: [{ ids, tone: 'cmp' }] };
          if (t.cmp(j - 1, j) > 0) { swaps++; yield { caption: `${a} > ${b} → swap`, marks: [{ ids, tone: 'cmp' }], act: () => t.swap(j - 1, j) }; }
          else { yield { caption: `${a} ≤ ${b} → already in order`, marks: [{ ids, tone: 'ok' }], weight: .8 }; break; }
        }
      }
      const n = t.name;
      return sortDone('insertion sort', comps, swaps, {
        py: `for i in range(1, len(${n.py})):\n    j = i\n    while j > 0 and ${n.py}[j-1] > ${n.py}[j]:\n        ${n.py}[j-1], ${n.py}[j] = ${n.py}[j], ${n.py}[j-1]\n        j -= 1`,
        js: `for (let i = 1; i < ${n.js}.length; i++)\n  for (let j = i; j > 0 && ${n.js}[j-1] > ${n.js}[j]; j--)\n    [${n.js}[j-1], ${n.js}[j]] = [${n.js}[j], ${n.js}[j-1]];`,
      });
    },
  });

  define({
    id: 'selection', label: 'Selection sort', group: 'sort', fits: sortable,
    *run(t) {
      let comps = 0, swaps = 0;
      for (let i = 0; i < t.length - 1; i++) {
        let m = i;
        for (let j = i + 1; j < t.length; j++) {
          comps++;
          yield { caption: `Smallest so far ${t.fmt(m)}; compare ${t.fmt(j)}`, marks: [{ ids: [t.id(m)], tone: 'cur' }, { ids: [t.id(j)], tone: 'cmp' }], weight: .7 };
          if (t.cmp(j, m) < 0) m = j;
        }
        if (m !== i) { swaps++; yield { caption: `Move ${t.fmt(m)} to place ${i}`, marks: [{ ids: [t.id(m), t.id(i)], tone: 'cmp' }], act: () => t.swap(i, m) }; }
        else yield { caption: `${t.fmt(i)} is already in place ${i}`, marks: [{ ids: [t.id(i)], tone: 'ok' }], weight: .6 };
      }
      const n = t.name;
      return sortDone('selection sort', comps, swaps, {
        py: `for i in range(len(${n.py}) - 1):\n    m = min(range(i, len(${n.py})), key=${n.py}.__getitem__)\n    ${n.py}[i], ${n.py}[m] = ${n.py}[m], ${n.py}[i]`,
        js: `for (let i = 0; i < ${n.js}.length - 1; i++) {\n  let m = i;\n  for (let j = i + 1; j < ${n.js}.length; j++) if (${n.js}[j] < ${n.js}[m]) m = j;\n  [${n.js}[i], ${n.js}[m]] = [${n.js}[m], ${n.js}[i]];\n}`,
      });
    },
  });

  define({
    id: 'bubble', label: 'Bubble sort', group: 'sort', fits: sortable,
    *run(t) {
      let comps = 0, swaps = 0;
      for (let end = t.length - 1; end > 0; end--) {
        let swapped = false;
        for (let j = 0; j < end; j++) {
          const a = t.fmt(j), b = t.fmt(j + 1), ids = [t.id(j), t.id(j + 1)];
          comps++;
          if (t.cmp(j, j + 1) > 0) { swaps++; swapped = true; yield { caption: `${a} > ${b} → swap`, marks: [{ ids, tone: 'cmp' }], act: () => t.swap(j, j + 1) }; }
          else yield { caption: `${a} ≤ ${b} → keep`, marks: [{ ids, tone: 'ok' }], weight: .6 };
        }
        if (!swapped) { yield { caption: 'A pass with no swaps → sorted', marks: [], weight: .8 }; break; }
      }
      const n = t.name;
      return sortDone('bubble sort', comps, swaps, {
        py: `for end in range(len(${n.py}) - 1, 0, -1):\n    for j in range(end):\n        if ${n.py}[j] > ${n.py}[j+1]:\n            ${n.py}[j], ${n.py}[j+1] = ${n.py}[j+1], ${n.py}[j]`,
        js: `for (let end = ${n.js}.length - 1; end > 0; end--)\n  for (let j = 0; j < end; j++)\n    if (${n.js}[j] > ${n.js}[j+1]) [${n.js}[j], ${n.js}[j+1]] = [${n.js}[j+1], ${n.js}[j]];`,
      });
    },
  });

  // ---------- Searches ----------
  define({
    id: 'linear', label: t => t.linked ? 'Walk from head' : 'Linear search', group: 'search',
    fits: t => t.kind === 'sequence' && t.length > 0,
    *run(t, target) {
      let found = null, steps = 0;
      const want = t.lit(target);
      for (let i = 0; i < t.length; i++) {
        steps++;
        yield { caption: `Step ${steps}: is ${t.fmt(i)} the value ${want}?`, marks: [{ ids: [t.id(i)], tone: 'cur' }] };
        if (t.val(i) === target) { found = t.id(i); break; }
      }
      const n = t.name, py = t.lit(target, 'py'), js = t.lit(target, 'js');
      const code = t.linked
        ? { py: `node = ${n.py}.head\nwhile node and node.value != ${py}:\n    node = node.next`, js: `let node = ${n.js}.head;\nwhile (node && node.value !== ${js}) node = node.next;` }
        : { py: `next((i for i, x in enumerate(${n.py}) if x == ${py}), None)`, js: `${n.js}.indexOf(${js});` };
      const s = `${steps} step${steps === 1 ? '' : 's'}`;
      return found
        ? { found, code, text: `Found <b>${esc(want)}</b> after ${s}.${t.linked ? ' Linked lists are walked from the head.' : ''}` }
        : { code, kind: 'err', text: `${t.linked ? `Reached the end` : 'Checked every item'} after ${s}: <b>${esc(want)}</b> not found` };
    },
  });

  define({
    id: 'binary', label: 'Binary search', group: 'search',
    fits: t => t.kind === 'sequence' && !t.linked && t.length > 0,
    needs: t => Array.from({ length: t.length - 1 }, (_, i) => t.cmp(i, i + 1) <= 0).every(Boolean) ? null : 'Binary search needs a <b>sorted</b> list. Sort it first.',
    *run(t, target) {
      let lo = 0, hi = t.length - 1, steps = 0, found = null;
      const want = t.lit(target), all = Array.from({ length: t.length }, (_, i) => i);
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, v = t.val(mid), out = all.filter(i => i < lo || i > hi).map(t.id);
        steps++;
        if (v === target) { yield { caption: `Middle is ${t.fmt(mid)} → found`, marks: [{ ids: out, tone: 'out' }, { ids: [t.id(mid)], tone: 'cur' }] }; found = t.id(mid); break; }
        const less = v < target;
        yield { caption: `Middle is ${t.fmt(mid)}; ${want} is ${less ? 'bigger → right half' : 'smaller → left half'}`, marks: [{ ids: out, tone: 'out' }, { ids: [t.id(mid)], tone: 'cur' }] };
        if (less) lo = mid + 1; else hi = mid - 1;
      }
      const n = t.name, py = t.lit(target, 'py'), js = t.lit(target, 'js');
      const code = { py: `import bisect\ni = bisect.bisect_left(${n.py}, ${py})`, js: `let lo = 0, hi = ${n.js}.length - 1, mid;\nwhile (lo <= hi) {\n  mid = (lo + hi) >> 1;\n  if (${n.js}[mid] === ${js}) break;\n  if (${n.js}[mid] < ${js}) lo = mid + 1; else hi = mid - 1;\n}` };
      return found
        ? { found, code, text: `Found <b>${esc(want)}</b> in ${steps} step${steps === 1 ? '' : 's'}. Each step halves what is left, because the list is sorted.` }
        : { code, kind: 'err', text: `Not found after ${steps} steps: nothing left between the bounds` };
    },
  });

  // ---------- Graph traversals ----------
  // Both report the same summary; they differ only in the order things are reached.
  function graphDone(t, kind, reached, blocked) {
    const total = reached.size - 1, bl = blocked.size, s = t.lit(t.start, 'py'), j = t.lit(t.start, 'js');
    return {
      text: `From <b>${esc(t.name(t.start))}</b>: <b>${total}</b> ${total === 1 ? t.nouns[0] : t.nouns[1]} reachable${bl ? `; <b>${bl}</b> still locked` : ''}`,
      code: { py: `reachable = ${kind}(${s})  # → ${total} ${t.nouns[1]}`, js: `const reachable = ${kind}(${j});  // → ${total} ${t.nouns[1]}` },
      reached, blocked,
    };
  }

  define({
    id: 'bfs', label: 'Breadth-first', group: 'traverse', fits: t => t.kind === 'graph',
    *run(t) {
      const reached = new Set([t.start]), used = new Set(), blocked = new Set();
      let frontier = [t.start], depth = 0;
      while (frontier.length) {
        const edges = [], nodes = [], bl = [], next = [];
        frontier.forEach(n => t.moves(n).forEach(m => {
          if (used.has(m.e) || blocked.has(m.e)) return;
          if (!t.open(m.e)) { blocked.add(m.e); bl.push(m.e); return; }
          used.add(m.e); edges.push(m.e);
          if (!reached.has(m.to)) { reached.add(m.to); next.push(m.to); nodes.push(m.to); }
        }));
        depth++;
        if (edges.length || bl.length) {
          const names = nodes.map(t.name);
          yield {
            caption: `Distance ${depth}: ${names.length ? names.slice(0, 4).join(', ') + (names.length > 4 ? ` +${names.length - 4}` : '') : 'only ones already reached'}${bl.length ? ` · ${bl.length} locked` : ''}`,
            marks: [{ ids: edges, tone: 'reach', what: 'edge' }, { ids: nodes, tone: 'reach', what: 'node' }, { ids: bl, tone: 'blocked', what: 'edge' }],
          };
        }
        frontier = next;
      }
      return graphDone(t, 'bfs', reached, blocked);
    },
  });

  define({
    id: 'dfs', label: 'Depth-first', group: 'traverse', fits: t => t.kind === 'graph',
    *run(t) {
      const reached = new Set([t.start]), used = new Set(), blocked = new Set();
      function* visit(n, path) {
        for (const m of t.moves(n)) {
          if (used.has(m.e) || blocked.has(m.e)) continue;
          if (!t.open(m.e)) { blocked.add(m.e); yield { caption: `${t.name(n)} → ${t.name(m.to)} is locked`, marks: [{ ids: [m.e], tone: 'blocked', what: 'edge' }], weight: .7 }; continue; }
          used.add(m.e);
          if (reached.has(m.to)) { yield { caption: `${t.name(m.to)} already reached; try the next way`, marks: [{ ids: [m.e], tone: 'reach', what: 'edge' }], weight: .5 }; continue; }
          reached.add(m.to);
          yield { caption: `Go deeper: ${[...path, m.to].map(t.name).join(' → ')}`, marks: [{ ids: [m.e], tone: 'reach', what: 'edge' }, { ids: [m.to], tone: 'reach', what: 'node' }] };
          yield* visit(m.to, [...path, m.to]);
        }
      }
      yield* visit(t.start, [t.start]);
      return graphDone(t, 'dfs', reached, blocked);
    },
  });

  // ---------- Timeline ----------
  // Replay is a Step-through of the Operation timeline: each step moves to the next entry.
  define({
    id: 'replay', label: 'Replay', group: 'timeline', fits: t => t.kind === 'timeline' && t.length > 1,
    *run(t) {
      yield { caption: t.label(0), marks: [], act: () => t.goto(0), weight: .6, setup: true };
      for (let i = 1; i < t.length; i++) yield { caption: t.label(i), marks: [], act: () => t.goto(i), weight: 2 };
      return { text: `Replayed <b>${t.length - 1}</b> Operation${t.length === 2 ? '' : 's'}` };
    },
  });

  // ---------- Player ----------
  // One list of speeds for every control (shared/motion.js); the fallback keeps this module usable alone.
  const SPEEDS = Motion.SPEEDS || [0.25, 0.5, 1, 2, 4];
  const speedText = s => Motion.speedLabel(s);
  const BTN = {
    pause: '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M5 3.5v9M11 3.5v9"/></svg>',
    play: '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M5 3.5l7 4.5-7 4.5z"/></svg>',
    next: '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M4 3.5l6 4.5-6 4.5zM12 3.5v9"/></svg>',
    finish: '<svg viewBox="0 0 16 16" width="12" height="12"><path d="M3 3.5l5 4.5-5 4.5zM8 3.5l5 4.5-5 4.5z"/></svg>',
    stop: '<svg viewBox="0 0 16 16" width="12" height="12"><rect x="4" y="4" width="8" height="8" rx="1"/></svg>',
  };

  // speed: { get, set } – the Area's one speed (Editor state). The Step bar's speed button and the editor's
  // own speed control change the same value; pause() is the time per step at 1×, without speed applied.
  function player({ bar: where, pause: basePause, speed: areaSpeed, scroller }) {
    let running = false, paused = false, fast = false, cancelled = false, wake = null, timer = null, el = null, own = 1;
    const spd = areaSpeed || { get: () => own, set: v => { own = v; } };
    const p = {};
    const kick = () => { clearTimeout(timer); const w = wake; wake = null; if (w) w(); };
    function wait(ms) {
      if (fast || cancelled) return Promise.resolve();
      return new Promise(r => { wake = r; if (!paused) timer = setTimeout(kick, ms / spd.get()); });
    }
    function draw(title, caption, n) {
      if (!el) return;
      el.querySelector('.ui-step-title').textContent = title;
      el.querySelector('.ui-step-n').textContent = n ? `Step ${n}` : '';
      el.querySelector('.ui-step-cap').textContent = caption || '';
      const pb = el.querySelector('[data-step="toggle"]');
      pb.innerHTML = paused ? BTN.play : BTN.pause; pb.title = paused ? 'Resume (Space)' : 'Pause (Space)';
      el.querySelector('[data-step="speed"]').textContent = speedText(spd.get());
    }
    function mount() {
      const box = where();
      if (!box) return;
      el = document.createElement('div');
      el.className = 'ui-stepbar';
      el.setAttribute('role', 'status');
      el.innerHTML = `<span class="ui-step-title"></span><span class="ui-step-n"></span><span class="ui-step-cap"></span>
        <span class="ui-step-btns"><button data-step="toggle"></button><button data-step="next" title="Next step (→)">${BTN.next}</button>
        <button data-step="speed" title="Speed"></button><button data-step="finish" title="Finish now">${BTN.finish}</button>
        <button data-step="stop" title="Stop and undo (Esc)">${BTN.stop}</button></span>`;
      el.addEventListener('click', e => {
        const b = e.target.closest('[data-step]'); if (!b) return;
        ({ toggle: () => paused ? p.resume() : p.pause(), next: p.next, finish: p.finish, stop: p.stop,
          speed: () => { const i = SPEEDS.indexOf(spd.get()); spd.set(SPEEDS[(i + 1) % SPEEDS.length]); draw(...state); } })[b.dataset.step]();
      });
      box.classList.add('ui-stepping');
      box.appendChild(el);
      const view = scroller && scroller();
      if (!view) return;
      const place = () => {
        if (!el || !el.parentElement) return;
        const below = el.parentElement.getBoundingClientRect().bottom - view.getBoundingClientRect().top - view.clientTop - view.clientHeight;
        el.style.bottom = below > 0 ? `${below + 14}px` : '';
      };
      const sizes = new (view.ownerDocument.defaultView.ResizeObserver)(place);
      sizes.observe(view); sizes.observe(box);
      view.addEventListener('scroll', place);
      unplace = () => { sizes.disconnect(); view.removeEventListener('scroll', place); };
      place();
    }
    let unplace = () => {};
    function unmount() { unplace(); if (el) { el.parentElement && el.parentElement.classList.remove('ui-stepping'); el.remove(); el = null; } }
    function onKey(e) {
      if (!running || e.target.isContentEditable || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;   // text being written keeps its keys
      const k = { ' ': () => paused ? p.resume() : p.pause(), ArrowRight: p.next, Escape: p.stop }[e.key];
      if (k) { e.preventDefault(); e.stopImmediatePropagation(); k(); }
    }
    let state = ['', '', 0];

    p.run = async function (alg, target, input, { prepare, show, end, refuse } = {}) {
      if (running) return false;
      const unmet = alg.needs && alg.needs(target);
      if (unmet) { if (refuse) refuse(unmet); return false; }
      running = true; paused = false; fast = false; cancelled = false;
      const title = labelOf(alg, target), it = alg.run(target, input);
      state = [title, '', 0];
      mount(); draw(...state);
      window.addEventListener('keydown', onKey, true);
      let r, n = 0;
      try {
        while (!cancelled) {
          r = it.next();
          if (r.done) break;
          const step = r.value;
          if (!step.setup) n++;
          const before = prepare && !fast ? prepare(step) : null;   // e.g. positions, for a FLIP after the change
          if (step.act) step.act();
          if (show) show(step, { n, fast, before });
          state = [title, step.caption, n]; draw(...state);
          await wait((step.weight == null ? 1 : step.weight) * basePause());
        }
      } finally {
        window.removeEventListener('keydown', onKey, true);
        unmount();
        running = false;
      }
      if (end) end(cancelled ? null : r.value, { n, cancelled });
      return !cancelled;
    };
    p.pause = () => { if (!running || paused) return; paused = true; clearTimeout(timer); draw(...state); };
    p.resume = () => { if (!running || !paused) return; paused = false; draw(...state); kick(); };
    p.next = () => { if (!running) return; if (!paused) { paused = true; draw(...state); } kick(); };
    p.finish = () => { if (!running) return; fast = true; paused = false; kick(); };
    p.stop = () => { if (!running) return; cancelled = true; kick(); };
    Object.defineProperty(p, 'running', { get: () => running });
    return p;
  }

  export const Steps = { define, list, get, labelOf, GROUPS, player };
