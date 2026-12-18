/**
 * Live editor instances, keyed by `EditorRef.key` (not by Area), so moving, swapping or maximizing an Area moves
 * its editor's elements instead of re-creating them (docs/PLAN.md §5.2). Each editor runs inside an error boundary:
 * if it throws, its Area shows a failed editor and the app keeps running (§6.3).
 *
 * An editor whose Plugin is not loaded yet shows "Loading…" while the Plugin loads, then starts from its saved state.
 */
import type { AreaShape, EditorContext, EditorInstance, RegionId } from '@chimerikal/plugin-api';
import type { EditorInfo } from '@chimerikal/core';
import type { EditorRef } from '@chimerikal/layout-core';
import type { FindBar } from './findbar';

/** An Area's shape (plugin-api `AreaShape`): one rule for every editor, so they switch layouts together. */
export function areaShape(w: number, h: number): AreaShape {
  if (!w || !h) return 'regular';
  if (w >= 3 * h && h < 240) return 'wide';
  if (h >= 3 * w && w < 240) return 'tall';
  return 'regular';
}

export type InstStatus = 'ok' | 'loading' | 'failed' | 'missing';

/** Where editors come from: the Plugin registry. */
export interface EditorSource {
  info(type: string): EditorInfo | undefined;
  /** Load the Editor type's Plugin. Resolves when it is active or has failed. */
  load(type: string): Promise<void>;
  /** Why its Plugin could not start, if it could not. */
  failure(type: string): string | undefined;
  /** Let a Plugin that failed try again. */
  retry(type: string): void;
  /** The Plugin a saved Editor type came from, when it is not installed now. */
  missingPlugin?(type: string): { id: string; name: string; off?: boolean } | undefined;
}

export interface Inst {
  key: string;
  type: string;
  status: InstStatus;
  impl?: EditorInstance;
  /** For an editor that can be searched. */
  find?: FindBar;
  error?: unknown;
  regions: Partial<Record<RegionId, HTMLElement>> & { main: HTMLElement };
  /** The last state read from the editor, or the saved state it started from. */
  state: unknown;
  stop: () => void;
}

const REGION_ORDER: RegionId[] = ['header', 'toolbar', 'main'];

export class Instances {
  private map = new Map<string, Inst>();

  constructor(
    private source: EditorSource,
    private makeContext: (key: string, type: string) => EditorContext,
    private onChange: (key: string) => void,
    /** The window the editors are drawn in: its frames and resize events drive them. */
    private view: Window = window,
    private makeFind?: (inst: Inst, guard: (f: () => void) => void) => FindBar,
  ) {}

  get(key: string | undefined) {
    return key ? this.map.get(key) : undefined;
  }

  keys() {
    return [...this.map.keys()];
  }

  /** Create instances for new keys and dispose the ones no longer used. */
  sync(refs: EditorRef[]) {
    const live = new Set(refs.map(r => r.key));
    for (const [key, inst] of this.map) if (!live.has(key)) this.dispose(inst);
    for (const r of refs) if (!this.map.has(r.key)) this.create(r);
  }

  /** The editor's current state; the last known one if it cannot say. */
  stateOf(key: string): unknown {
    const inst = this.map.get(key);
    if (!inst) return undefined;
    if (inst.status === 'ok' && inst.impl) {
      try {
        inst.state = structuredClone(inst.impl.getState());
      } catch (e) {
        this.fail(inst, e);
      }
    }
    return inst.state;
  }

  /** Dispose and create again from the last known state ("Reload editor"). */
  reload(key: string) {
    const inst = this.map.get(key);
    if (!inst) return;
    if (inst.status === 'failed') this.source.retry(inst.type);
    const state = inst.state;
    const els = inst.regions;
    this.dispose(inst, false);
    const fresh = this.create({ key, type: inst.type, state }, els);
    this.onChange(fresh.key);
  }

  call(key: string | undefined, fn: 'activate' | 'deactivate') {
    const inst = this.get(key);
    if (inst?.status !== 'ok') return;
    try {
      inst.impl?.[fn]?.();
    } catch (e) {
      this.fail(inst, e);
    }
  }

  /** Dispose the editors of these types; their last state stays in the caller's Layout (`stateOf` first). */
  drop(types: Set<string>) {
    for (const inst of [...this.map.values()]) if (types.has(inst.type)) this.dispose(inst);
  }

  disposeAll() {
    for (const inst of this.map.values()) this.dispose(inst);
  }

  private create(ref: EditorRef, reuse?: Inst['regions']): Inst {
    const info = this.source.info(ref.type);
    const type = info?.type;
    const regions = reuse ?? makeRegions(info);
    if (reuse) for (const el of Object.values(reuse)) el.replaceChildren();
    const inst: Inst = { key: ref.key, type: ref.type, status: 'ok', regions, state: ref.state, stop: () => {} };
    this.map.set(ref.key, inst);
    if (!info) {
      inst.status = 'missing';
      // A Placeholder: name the Plugin if the session knows it, and keep the saved state untouched.
      const p = this.source.missingPlugin?.(ref.type);
      showProblem(
        inst,
        p ? `This Area needs the plugin “${p.name}”, which is ${p.off ? 'turned off' : 'not installed'}.` : `No editor called “${ref.type}” is installed.`,
        `${p ? `Plugin ${p.id}, editor type ${ref.type}. ` : ''}${p?.off ? 'Turn it on in Edit › Preferences › Plugins. ' : ''}The Area keeps its saved state, so it comes back when the plugin is ${p?.off ? 'on' : 'installed'}.`,
      );
      return inst;
    }
    if (!type) {
      inst.status = 'loading';
      const box = showProblem(inst, `Loading ${info.title}…`, '');
      box.classList.add('ck-loading');
      void this.source.load(ref.type).then(() => {
        if (this.map.get(ref.key) !== inst || inst.status !== 'loading') return;
        if (this.source.info(ref.type)?.type) return this.reload(ref.key);
        this.fail(inst, new Error(this.source.failure(ref.type) ?? `Its plugin has no editor called “${ref.type}”.`));
      });
      return inst;
    }
    try {
      inst.impl = type.create(this.makeContext(ref.key, ref.type), (ref.state ?? undefined) as never);
      inst.impl.mount(regions);
      if (inst.impl.find) inst.find = this.makeFind?.(inst, f => {
        try {
          f();
        } catch (e) {
          this.fail(inst, e);
        }
      });
    } catch (e) {
      this.fail(inst, e);
      return inst;
    }
    // Resize: once per animation frame at most.
    let frame = 0;
    const view = this.view as Window & typeof globalThis;
    const ro = new view.ResizeObserver(() => {
      if (frame) return;
      frame = view.requestAnimationFrame(() => {
        frame = 0;
        const { clientWidth: w, clientHeight: h } = regions.main;
        if (inst.status !== 'ok') return;
        const shape = areaShape(w, h);
        for (const el of Object.values(regions)) if (el && el.dataset.shape !== shape) el.dataset.shape = shape;
        try {
          inst.impl?.resize?.({ w, h, shape });
        } catch (e) {
          this.fail(inst, e);
        }
      });
    });
    ro.observe(regions.main);
    inst.stop = () => {
      ro.disconnect();
      view.cancelAnimationFrame(frame);
    };
    return inst;
  }

  private dispose(inst: Inst, forget = true) {
    inst.stop();
    inst.find?.dispose();
    if (inst.status === 'ok') {
      try {
        inst.impl?.dispose();
      } catch (e) {
        console.error(`Editor ${inst.type} failed to dispose`, e);
      }
    }
    if (forget) {
      for (const el of Object.values(inst.regions)) el.remove();
      this.map.delete(inst.key);
    }
  }

  /** Turn an instance into a failed editor. */
  fail(inst: Inst, e: unknown) {
    console.error(`Editor ${inst.type} failed`, e);
    if (inst.status === 'ok') {
      try {
        inst.impl?.dispose();
      } catch {}
    }
    inst.stop();
    inst.find?.dispose();
    inst.find = undefined;
    inst.status = 'failed';
    inst.error = e;
    for (const [id, el] of Object.entries(inst.regions)) if (id !== 'main') el.replaceChildren();
    const msg = e instanceof Error ? e.message : String(e);
    const title = this.source.info(inst.type)?.title ?? inst.type;
    const box = showProblem(inst, `The “${title}” editor stopped working.`, msg);
    const actions = document.createElement('div');
    actions.className = 'ck-problem-actions';
    const reload = button('Reload editor', () => this.reload(inst.key));
    const details = button('Show details', () => {
      pre.hidden = !pre.hidden;
      details.textContent = pre.hidden ? 'Show details' : 'Hide details';
    });
    const pre = document.createElement('pre');
    pre.hidden = true;
    pre.textContent = e instanceof Error ? e.stack ?? e.message : String(e);
    actions.append(reload, details);
    box.append(actions, pre);
    this.onChange(inst.key);
  }
}

function makeRegions(type: EditorInfo | undefined): Inst['regions'] {
  const want = new Map((type?.regions ?? []).filter(r => !r.hidden).map(r => [r.id, r]));
  const out: Partial<Record<RegionId, HTMLElement>> = {};
  for (const id of REGION_ORDER) {
    if (id !== 'main' && !want.has(id)) continue;
    const el = document.createElement('div');
    el.className = `region-${id}`;
    const size = want.get(id)?.size;
    if (size && id === 'toolbar') el.style.width = size + 'px';
    out[id] = el;
  }
  return out as Inst['regions'];
}

function showProblem(inst: Inst, title: string, detail: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'ck-problem';
  const h = document.createElement('b');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = detail;
  box.append(h);
  if (detail) box.append(p);
  inst.regions.main.replaceChildren(box);
  return box;
}

function button(label: string, onClick: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ck-btn';
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}
