/**
 * The Undo History editor (docs/PLAN.md §7.2): every Undo step in the app, oldest first, from every Document and
 * the layout. Click a step, or use the arrow keys, to go to it; the steps after it stay in the list, dimmed, until
 * a new change replaces them. Under each step is the Command call that made it, as in Blender's Info editor: which
 * module, which function and with what. A call can be selected, copied and run again.
 *
 * In a wide, low Area (shape `wide`, such as a strip along the bottom) the steps run left to right as one row,
 * like Blender's Timeline, and each call is in its step's tooltip instead of under it.
 */
import type { AreaShape, CommandCall, EditorType } from '@chimerikal/plugin-api';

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

const CSS = `
.uh-list { position: absolute; inset: 0; overflow: auto; padding: 4px; outline: 0; }
.uh-step { display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 8px; align-items: baseline; padding: 3px 8px; border-radius: 4px; cursor: default; white-space: nowrap; }
.uh-step:hover { background: var(--hover-bg); }
.uh-step.future { color: var(--text-faint); }
.uh-step.current { background: var(--accent-soft); }
.uh-list:focus-visible .uh-step.current { outline: 1px solid var(--accent); outline-offset: -1px; }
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
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', 'Undo History');
    let shown = '';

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

    function row(i: number, label: string, from: string, title: string, at: number, call?: CommandCall | null) {
      const el = document.createElement('div');
      el.className = `uh-step${i === at ? ' current' : ''}${i > at ? ' future' : ''}`;
      el.dataset.position = String(i);
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', String(i === at));
      // The call is in the tooltip too: in a wide Area it is the only place it shows.
      ctx.tooltips.set(el, {
        title: label,
        text: title,
        // In a list the call is under the step already.
        ...(call ? { command: call.command, ...(shape === 'wide' ? { code: callText(call) } : {}) } : {}),
      });
      const l = document.createElement('span');
      l.className = 'uh-label';
      l.textContent = label;
      const f = document.createElement('span');
      f.className = 'uh-from';
      f.textContent = from;
      el.append(l, f);
      if (call !== undefined) {
        const c = document.createElement('span'), m = document.createElement('span');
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

    function render() {
      const at = ctx.history.position();
      const steps = ctx.history.steps().map(s => ({ label: s.label, from: s.doc ? ctx.data.info(s.doc)?.name ?? 'Closed Document' : s.project ? 'Project' : 'Layout', call: s.call ?? null }));
      const now = steps[at - 1]?.call;
      copyBtn.disabled = againBtn.disabled = !now;
      callsBtn.setAttribute('aria-pressed', String(calls));
      callsBtn.hidden = shape === 'wide';
      list.classList.toggle('wide', shape === 'wide');
      list.setAttribute('aria-orientation', shape === 'wide' ? 'horizontal' : 'vertical');
      const sig = JSON.stringify([at, steps, calls, shape]);
      if (sig === shown) return;
      shown = sig;
      list.replaceChildren(
        row(0, 'Start', '', 'The oldest state kept', at),
        ...steps.map((s, i) => row(i + 1, s.label, s.from, s.call ? `In ${s.from}, by ${s.call.module}` : `In ${s.from}`, at, calls || shape === 'wide' ? s.call : undefined)),
      );
      reveal();
    }
    const reveal = () => list.querySelector('.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });

    list.addEventListener('click', e => {
      const el = (e.target as Element).closest<HTMLElement>('[data-position]');
      // Dragging over a call selects its text; only a plain click goes to the step.
      if (el && getSelection()?.isCollapsed !== false) ctx.history.goTo(Number(el.dataset.position));
    });
    list.addEventListener('contextmenu', e => {
      const el = (e.target as Element).closest<HTMLElement>('[data-position]');
      if (!el) return;
      e.preventDefault();
      const steps = ctx.history.steps(), call = steps[Number(el.dataset.position) - 1]?.call;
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
      const at = ctx.history.position();
      const to = { ArrowUp: at - 1, ArrowLeft: at - 1, ArrowDown: at + 1, ArrowRight: at + 1, Home: 0, End: ctx.history.steps().length }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      ctx.history.goTo(to);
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
