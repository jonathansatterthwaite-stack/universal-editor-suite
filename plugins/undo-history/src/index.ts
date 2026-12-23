/**
 * The Undo History editor (docs/PLAN.md §7.2): every Undo step in the app, oldest first, from every Document and
 * the layout. Click a step, or use the arrow keys, to go to it; the steps after it stay in the list, dimmed. A new
 * change made there splits the history: the steps that were undone are another **timeline**, indented under the step
 * it leaves from, and a click goes back to any of them. A step's tooltip has a small picture of the Workspace then.
 *
 * Under each step is the Command call that made it, as in Blender's Info editor: which module, which function and
 * with what. A call can be selected, copied and run again.
 *
 * In a wide, low Area (shape `wide`, such as a strip along the bottom) the steps run left to right as one row,
 * like Blender's Timeline, and each call is in its step's tooltip instead of under it. Other timelines are in a menu
 * at the step they leave from.
 */
import type { AreaShape, CommandCall, EditorType, HistoryStep } from '@chimerikal/plugin-api';

const bare = /^[A-Za-z_$][\w$]*$/;
/** Plain data as a JavaScript literal, on one line. */
export function literal(v: unknown): string {
  if (typeof v === 'string') return `'${JSON.stringify(v).slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;
  if (Array.isArray(v)) return `[${v.map(literal).join(', ')}]`;
  if (v && typeof v === 'object') {
    const parts = Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${bare.test(k) ? k : literal(k)}: ${literal(x)}`);
    return parts.length ? `{ ${parts.join(', ')} }` : '{}';
  }
  return String(v);
}
/** The call as it is shown: the Command's id like a function. */
export const callText = (c: CommandCall) => `${c.command}(${c.args === undefined ? '' : literal(c.args)})`;
/** The call as code: what a Plugin writes with `ctx` to run it. */
export const callCode = (c: CommandCall) => `ctx.commands.run(${literal(c.command)}${c.args === undefined ? '' : `, ${literal(c.args)}`});`;

/** A step as the list shows it. */
export interface Row {
  step: HistoryStep;
  /** How many timelines away it is from the one the app is on: 0 is on it. */
  depth: number;
  /** It is the first step of another timeline: how many steps that has, with those that leave from it again. */
  first?: number;
}
/**
 * The steps of every timeline in the order they are listed: the one the app is on (`line`), and after each step the
 * other timelines that leave from it, oldest first. `folded` ones show their first step only.
 */
export function rowsOf(all: HistoryStep[], line: HistoryStep[], folded: ReadonlySet<number> = new Set()): Row[] {
  const next = new Map<number, HistoryStep[]>();
  for (const s of all) next.set(s.after, [...(next.get(s.after) ?? []), s]);
  const count = (s: HistoryStep) => {
    let n = 0;
    for (const todo = [s]; todo.length; n++) todo.push(...(next.get(todo.pop()!.id) ?? []));
    return n;
  };
  const out: Row[] = [];
  /** `main` picks the step a timeline goes on with; the others after the same step are timelines of their own. */
  const follow = (from: number, main: (steps: HistoryStep[], i: number) => HistoryStep | undefined, depth: number) => {
    for (let at = from, i = 0; ; i++) {
      const steps = next.get(at) ?? [], on = main(steps, i);
      for (const s of steps) {
        if (s === on) continue;
        out.push({ step: s, depth: depth + 1, first: count(s) });
        if (!folded.has(s.id)) follow(s.id, x => x.at(-1), depth + 1);
      }
      if (!on) return;
      out.push({ step: on, depth });
      at = on.id;
    }
  };
  follow(0, (steps, i) => steps.find(s => s.id === line[i]?.id), 0);
  return out;
}
/** The last step of each timeline, oldest first. */
export function endsOf(all: HistoryStep[]): HistoryStep[] {
  const goesOn = new Set(all.map(s => s.after));
  return all.filter(s => !goesOn.has(s.id));
}

const CSS = `
.uh-list { position: absolute; inset: 0; overflow: auto; padding: 4px; outline: 0; }
.uh-step { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 8px; align-items: baseline; padding: 3px 8px; border-radius: 4px; cursor: default; white-space: nowrap; }
.uh-step:hover { background: var(--hover-bg); }
.uh-step.future { color: var(--text-faint); }
.uh-step.current { background: var(--accent-soft); }
.uh-list:focus-visible .uh-step.current { outline: 1px solid var(--accent); outline-offset: -1px; }
.uh-step.other { margin-left: calc(var(--depth) * 14px); border-left: 2px solid var(--border); border-radius: 0 4px 4px 0; }
.uh-fold { width: 16px; margin-left: -5px; padding: 0; color: var(--text-dim); font-size: 13px; line-height: 1; text-align: left; }
.uh-fold:hover { color: var(--text); }
.uh-more { color: var(--text-faint); font-size: 11px; }
.uh-split { flex: none; display: flex; align-items: center; gap: 4px; height: 20px; padding: 0 7px; border-radius: 10px; color: var(--text-dim); font-size: 11px; }
.uh-split:hover { background: var(--button-bg); color: var(--text); }
.uh-label { overflow: hidden; text-overflow: ellipsis; }
.uh-from { max-width: 160px; overflow: hidden; text-overflow: ellipsis; color: var(--text-faint); font-size: 11px; }
.uh-call { overflow: hidden; text-overflow: ellipsis; color: var(--text-dim); font: 11px/1.45 var(--mono); user-select: text; cursor: text; }
.uh-call b { color: var(--accent); font-weight: 400; }
.uh-call.none { font-family: var(--font); font-style: italic; color: var(--text-faint); }
.uh-step.future .uh-call, .uh-step.future .uh-call b { color: var(--text-faint); }
.uh-step.current .uh-call { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 9em; overflow: auto; }
.uh-list.wide { display: flex; align-items: center; gap: 4px; overflow: auto hidden; padding: 0 6px; scrollbar-width: thin; }
.uh-list.wide .uh-step { display: flex; flex: none; padding: 3px 10px; border: 1px solid var(--border); border-radius: 11px; }
.uh-list.wide .uh-step.current { border-color: var(--accent); }
.uh-list.wide .uh-from, .uh-list.wide .uh-call { display: none; }
.uh-btn { height: 20px; padding: 0 8px; border-radius: 4px; color: var(--text-dim); white-space: nowrap; }
.uh-btn:not(:disabled):hover { background: var(--button-bg); color: var(--text); }
.uh-btn:disabled { opacity: .4; }
.uh-btn[aria-pressed=true] { background: var(--accent-soft); color: var(--text); }
`;
let styled = false;

export const undoHistoryEditor: EditorType<{ calls?: boolean }> = {
  id: 'undo-history',
  create(ctx, initial) {
    let calls = initial?.calls ?? true;
    let shape: AreaShape = 'regular';
    const list = document.createElement('div');
    list.className = 'uh-list';
    list.tabIndex = 0;
    list.setAttribute('role', 'tree');
    list.setAttribute('aria-label', 'Undo History');
    let shown = '';
    /** Other timelines that show their first step only, by its id. */
    const folded = new Set<number>();

    const button = (text: string, title: string, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'uh-btn';
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', onClick);
      return b;
    };
    const callsBtn = button('Calls', 'Show the Command call that made each step', () => {
      calls = !calls;
      render();
    });
    const copyBtn = button('Copy', 'Copy the current step’s call as code (Ctrl+C in the list)', () => void copy([current()]));
    const againBtn = button('Run Again', 'Run the current step’s call again, as a new step', () => runAgain(current()));

    /** The call of the step the app is at now. */
    const current = () => ctx.history.steps()[ctx.history.position() - 1]?.call;
    async function copy(list: (CommandCall | undefined)[]) {
      const code = list.flatMap(c => (c ? [callCode(c)] : []));
      if (!code.length) return;
      try {
        await navigator.clipboard.writeText(code.join('\n'));
        ctx.notify(code.length > 1 ? `Copied ${code.length} calls` : 'Copied the call', { area: true });
      } catch {
        ctx.notify('The clipboard is not available. Select the text and copy it instead.', { kind: 'error', area: true });
      }
    }
    function runAgain(c: CommandCall | undefined) {
      if (!c) return;
      try {
        // A copy: the Command may keep or change what it is given.
        if (!ctx.commands.run(c.command, structuredClone(c.args))) ctx.notify(`${c.command} cannot run now. The editor that has it may be closed.`, { kind: 'error', area: true });
      } catch (e) {
        ctx.notify(e instanceof Error ? e.message : String(e), { kind: 'error', area: true });
      }
    }

    const from = (s: HistoryStep) => (s.doc ? ctx.data.info(s.doc)?.name ?? 'Closed Document' : s.project ? 'Project' : 'Layout');
    const steps = (n: number) => `${n} ${n === 1 ? 'step' : 'steps'}`;
    /** A step's tooltip: where it is from, and the Workspace as it was then. */
    const tip = (s: HistoryStep | undefined) => () => {
      const image = ctx.history.picture(s?.id ?? 0), call = s?.call;
      return {
        title: s?.label ?? 'Start',
        text: !s ? 'The oldest state kept' : call ? `In ${from(s)}, by ${call.module}` : `In ${from(s)}`,
        ...(image ? { media: { image, alt: 'The Workspace after this step', width: 320 } } : {}),
        // The call is in the tooltip too: in a wide Area it is the only place it shows.
        ...(call ? { command: call.command, ...(shape === 'wide' ? { code: callText(call) } : {}) } : {}),
      };
    };

    function row(s: HistoryStep | undefined, state: 'past' | 'current' | 'future', depth = 0, first?: number) {
      const el = document.createElement('div'), id = s?.id ?? 0;
      el.className = `uh-step${state === 'past' ? '' : ` ${state}`}${depth ? ' other' : ''}`;
      el.dataset.step = String(id);
      el.style.setProperty('--depth', String(depth));
      el.setAttribute('role', 'treeitem');
      el.setAttribute('aria-level', String(depth + 1));
      el.setAttribute('aria-selected', String(state === 'current'));
      ctx.tooltips.set(el, tip(s));
      const l = document.createElement('span');
      l.className = 'uh-label';
      if (first && first > 1) {
        const open = !folded.has(id), b = document.createElement('button');
        b.type = 'button';
        b.className = 'uh-fold';
        b.tabIndex = -1;
        b.textContent = open ? '▾' : '▸';
        b.title = open ? 'Show only the first step of this timeline' : `Show all ${steps(first)} of this timeline`;
        el.setAttribute('aria-expanded', String(open));
        b.addEventListener('click', e => {
          e.stopPropagation();
          if (!folded.delete(id)) folded.add(id);
          render();
        });
        l.append(b);
      }
      l.append(s?.label ?? 'Start');
      if (first && first > 1 && folded.has(id)) {
        const m = document.createElement('span');
        m.className = 'uh-more';
        m.textContent = ` and ${first - 1} more`;
        l.append(m);
      }
      const f = document.createElement('span');
      f.className = 'uh-from';
      f.textContent = s ? from(s) : '';
      el.append(l, f);
      if (s && calls && shape !== 'wide') {
        const { call } = s, c = document.createElement('span'), m = document.createElement('span');
        c.className = `uh-call${call ? '' : ' none'}`;
        m.className = 'uh-from';
        if (call) {
          const name = document.createElement('b');
          name.textContent = call.command;
          c.append(name, callText(call).slice(call.command.length));
          m.textContent = call.module;
          m.title = `${call.title}, from ${call.module}`;
        } else c.textContent = 'No Command: the data was changed directly';
        el.append(c, m);
      }
      return el;
    }
    /** In a row there is no room under a step: the other timelines that leave from it are in a menu. */
    function split(all: HistoryStep[], others: HistoryStep[]) {
      const byId = new Map(all.map(s => [s.id, s])), start = new Set(others.map(s => s.id));
      const ends = endsOf(all).flatMap(end => {
        let n = 1;
        for (let s: HistoryStep | undefined = end; s; s = byId.get(s.after), n++) if (start.has(s.id)) return [{ end, n }];
        return [];
      });
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'uh-split';
      b.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M1 3H11M2 3C6 3 5 9 9 9H11"/></svg>';
      b.append(String(ends.length));
      b.title = ends.length === 1 ? 'Another timeline leaves from here' : `${ends.length} other timelines leave from here`;
      b.setAttribute('aria-label', b.title);
      b.addEventListener('click', () => ctx.menu.open(b, [
        { header: 'Other Timelines' },
        ...ends.map(({ end, n }) => ({ label: end.label, detail: steps(n), tooltip: tip(end), run: () => ctx.history.goToStep(end.id) })),
      ]));
      return b;
    }

    function render() {
      const at = ctx.history.position(), line = ctx.history.steps(), all = ctx.history.all();
      const now = line[at - 1]?.call;
      copyBtn.disabled = againBtn.disabled = !now;
      callsBtn.setAttribute('aria-pressed', String(calls));
      callsBtn.hidden = shape === 'wide';
      list.classList.toggle('wide', shape === 'wide');
      list.setAttribute('aria-orientation', shape === 'wide' ? 'horizontal' : 'vertical');
      const sig = JSON.stringify([at, line.map(s => s.id), all.map(s => [s.id, s.label, from(s)]), calls, shape, [...folded]]);
      if (sig === shown) return;
      shown = sig;
      const place = new Map(line.map((s, i) => [s.id, i + 1]));
      const state = (i: number) => (i === at ? 'current' : i > at ? 'future' : 'past');
      const rows = rowsOf(all, line, folded);
      if (shape !== 'wide') list.replaceChildren(row(undefined, state(0)), ...rows.map(r => row(r.step, r.depth ? 'future' : state(place.get(r.step.id)!), r.depth, r.first)));
      else {
        const after = (id: number) => all.filter(s => s.after === id && !place.has(s.id));
        list.replaceChildren(...[undefined, ...line].flatMap((s, i) => {
          const others = after(s?.id ?? 0);
          return [row(s, state(i)), ...(others.length ? [split(all, others)] : [])];
        }));
      }
      reveal();
    }
    /** The step the keys came to shows its picture, as it does under the pointer. */
    const look = () => (el => el && ctx.tooltips.show(el))(list.querySelector('.current'));
    const reveal = () => list.querySelector('.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

    list.addEventListener('click', e => {
      const el = (e.target as Element).closest<HTMLElement>('[data-step]');
      // Dragging over a call selects its text; only a plain click goes to the step.
      if (el && getSelection()?.isCollapsed !== false) ctx.history.goToStep(Number(el.dataset.step));
    });
    list.addEventListener('contextmenu', e => {
      const el = (e.target as Element).closest<HTMLElement>('[data-step]');
      if (!el) return;
      e.preventDefault();
      const steps = ctx.history.steps(), call = ctx.history.all().find(s => s.id === Number(el.dataset.step))?.call;
      ctx.menu.open({ x: e.clientX, y: e.clientY }, [
        { label: 'Copy Call', disabled: !call, run: () => void copy([call]) },
        { label: 'Copy All Calls', disabled: !steps.some(s => s.call), run: () => void copy(steps.map(s => s.call)) },
        'separator',
        { label: 'Run Again', disabled: !call, run: () => runAgain(call) },
      ]);
    });
    list.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'c' && getSelection()?.isCollapsed !== false) {
        e.preventDefault();
        return void copy([current()]);
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        // The end of the timeline before or after this one, in the order they were made.
        const ends = endsOf(ctx.history.all()), end = ctx.history.steps().at(-1);
        const to = ends[ends.findIndex(s => s.id === end?.id) + (e.key === 'PageUp' ? -1 : 1)];
        e.preventDefault();
        if (to) ctx.history.goToStep(to.id), look();
        return;
      }
      const at = ctx.history.position();
      const to = { ArrowUp: at - 1, ArrowLeft: at - 1, ArrowDown: at + 1, ArrowRight: at + 1, Home: 0, End: ctx.history.steps().length }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      ctx.history.goTo(to);
      look();
    });

    // In a row, the mouse wheel scrolls along it.
    list.addEventListener('wheel', e => {
      if (shape !== 'wide' || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      list.scrollLeft += e.deltaY;
    }, { passive: false });

    let stop = () => {};
    return {
      mount(r) {
        if (!styled) {
          styled = true;
          const s = document.createElement('style');
          s.textContent = CSS;
          document.head.append(s);
        }
        r.main.append(list);
        r.header?.append(callsBtn, copyBtn, againBtn);
        const offHistory = ctx.history.onChange(render);
        // A renamed Document changes where its steps say they are from.
        const offData = ctx.data.onChange(e => e.type === 'documents' && render());
        stop = () => {
          offHistory();
          offData();
        };
        render();
      },
      resize(size) {
        if (size.shape !== shape) {
          shape = size.shape;
          render();
        }
        reveal();
      },
      getState: () => ({ calls }),
      dispose: () => stop(),
    };
  },
};

/** The Plugin's code (plugin.json declares the rest). */
export const editors = [undoHistoryEditor];
