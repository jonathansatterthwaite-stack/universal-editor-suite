/**
 * The Properties editor (docs/PLAN.md §10): shows and edits the Fields of one target. The target menu in its
 * header picks what that is: the selected Item of the active Document, or the Document itself. The pin keeps
 * showing what is there now, whatever is selected later. The Panels themselves are drawn by the host
 * (`ctx.properties`), the same renderer any editor can use in its Sidebar, so this editor is only the frame.
 */
import type { EditorType, PropertyTarget } from '@chimerikal/plugin-api';

type Live = 'selection' | 'document';
export interface PropertiesState {
  target: Live;
  /** Set while pinned: the Document (and Item) to keep showing. */
  pinned?: { doc: string; item?: string };
}

const TARGETS: { id: Live; label: string; detail: string }[] = [
  { id: 'selection', label: 'Selected item', detail: 'the active Item of the Selection' },
  { id: 'document', label: 'Document', detail: 'the active Document' },
];

const CSS = `
.pr-target { display: flex; align-items: center; gap: 5px; height: 22px; padding: 0 6px 0 8px; border-radius: 4px; white-space: nowrap; color: var(--text) !important; background: #3b4049 !important; }
.pr-target:hover { background: #454b55 !important; }
.pr-target .chev { color: var(--text-dim); font-size: 10px; }
.pr-pin { width: 22px; height: 22px; display: grid; place-items: center; border-radius: 4px; color: var(--text-dim) !important; flex: none; margin-left: 2px; }
.pr-pin:hover { background: #3b4049 !important; color: var(--text) !important; }
.pr-pin.on { background: var(--accent) !important; color: #fff !important; }
.pr-scroll { position: absolute; inset: 0; overflow: auto; }
`;
let styled = false;

export const propertiesEditor: EditorType<PropertiesState> = {
  id: 'properties',
  title: 'Properties',
  regions: [{ id: 'header' }],
  minSize: { w: 180, h: 80 },
  create(ctx, initial) {
    let state: PropertiesState = { target: initial?.target === 'document' ? 'document' : 'selection', pinned: initial?.pinned };
    const scroll = document.createElement('div');
    scroll.className = 'pr-scroll';
    const targetBtn = document.createElement('button');
    targetBtn.type = 'button';
    targetBtn.className = 'pr-target';
    targetBtn.title = 'What to show';
    const label = document.createElement('span');
    const chev = document.createElement('span');
    chev.className = 'chev';
    chev.textContent = '▾';
    targetBtn.append(label, chev);
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'pr-pin';
    pin.textContent = '📌';

    let stop = () => {};
    const apply = () => {
      stop();
      const t: PropertyTarget = state.pinned ?? state.target;
      stop = ctx.properties.mount(scroll, t);
      label.textContent = TARGETS.find(x => x.id === state.target)!.label;
      pin.classList.toggle('on', !!state.pinned);
      pin.title = state.pinned ? 'Unpin: follow the target again' : 'Pin: keep showing this, whatever is selected next';
      pin.setAttribute('aria-pressed', String(!!state.pinned));
    };

    targetBtn.addEventListener('click', () =>
      ctx.menu.open(targetBtn, [
        { header: 'Show' },
        ...TARGETS.map(t => ({
          label: t.label,
          detail: t.detail,
          checked: state.target === t.id,
          run: () => {
            state = { target: t.id };
            apply();
          },
        })),
      ]),
    );
    pin.addEventListener('click', () => {
      if (state.pinned) state = { target: state.target };
      else {
        const at = ctx.properties.resolve(state.target);
        if (!at) return ctx.notify('Nothing to pin: <b>select something first</b>.', { area: true });
        state = { ...state, pinned: at };
      }
      apply();
    });

    return {
      mount(r) {
        if (!styled) {
          styled = true;
          const s = document.createElement('style');
          s.textContent = CSS;
          document.head.append(s);
        }
        r.main.append(scroll);
        r.header?.append(targetBtn, pin);
        apply();
      },
      getState: () => structuredClone(state),
      dispose: () => stop(),
    };
  },
};

export default propertiesEditor;
