/**
 * Live editor instances, keyed by `EditorRef.key` (not by Area), so moving, swapping or maximizing an Area moves
 * its editor's elements instead of re-creating them (docs/PLAN.md §5.2). Each editor runs inside an error boundary:
 * if it throws, its Area shows a failed editor and the app keeps running (§6.3).
 */
import type { EditorContext, EditorInstance, EditorType, RegionId } from '@blgui/plugin-api';
import type { EditorRef } from '@blgui/layout-core';

export type InstStatus = 'ok' | 'failed' | 'missing';

export interface Inst {
  key: string;
  type: string;
  status: InstStatus;
  impl?: EditorInstance;
  error?: unknown;
  regions: Partial<Record<RegionId, HTMLElement>> & { main: HTMLElement };
  /** The last state read from the editor, or the saved state it started from. */
  state: unknown;
  stop: () => void;
}

const REGION_ORDER: RegionId[] = ['header', 'toolbar', 'main', 'sidebar', 'footer'];

export class Instances {
  private map = new Map<string, Inst>();

  constructor(
    private types: () => Map<string, EditorType>,
    private makeContext: (key: string) => EditorContext,
    private onChange: (key: string) => void,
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

  disposeAll() {
    for (const inst of this.map.values()) this.dispose(inst);
  }

  private create(ref: EditorRef, reuse?: Inst['regions']): Inst {
    const type = this.types().get(ref.type);
    const regions = reuse ?? makeRegions(type);
    if (reuse) for (const el of Object.values(reuse)) el.replaceChildren();
    const inst: Inst = { key: ref.key, type: ref.type, status: 'ok', regions, state: ref.state, stop: () => {} };
    this.map.set(ref.key, inst);
    if (!type) {
      inst.status = 'missing';
      showProblem(inst, `No editor called “${ref.type}” is installed.`, 'Its saved state is kept, so it comes back when the plugin is installed.');
      return inst;
    }
    try {
      inst.impl = type.create(this.makeContext(ref.key), (ref.state ?? undefined) as never);
      inst.impl.mount(regions);
    } catch (e) {
      this.fail(inst, e);
      return inst;
    }
    // Resize: once per animation frame at most.
    let frame = 0;
    const ro = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const { clientWidth: w, clientHeight: h } = regions.main;
        if (inst.status !== 'ok') return;
        try {
          inst.impl?.resize?.({ w, h });
        } catch (e) {
          this.fail(inst, e);
        }
      });
    });
    ro.observe(regions.main);
    inst.stop = () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
    return inst;
  }

  private dispose(inst: Inst, forget = true) {
    inst.stop();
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
    inst.status = 'failed';
    inst.error = e;
    for (const [id, el] of Object.entries(inst.regions)) if (id !== 'main') el.replaceChildren();
    const msg = e instanceof Error ? e.message : String(e);
    const title = this.types().get(inst.type)?.title ?? inst.type;
    const box = showProblem(inst, `The “${title}” editor stopped working.`, msg);
    const actions = document.createElement('div');
    actions.className = 'blg-problem-actions';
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

function makeRegions(type: EditorType | undefined): Inst['regions'] {
  const want = new Map((type?.regions ?? []).filter(r => !r.hidden).map(r => [r.id, r]));
  const out: Partial<Record<RegionId, HTMLElement>> = {};
  for (const id of REGION_ORDER) {
    if (id !== 'main' && !want.has(id)) continue;
    const el = document.createElement('div');
    el.className = `region-${id}`;
    const size = want.get(id)?.size;
    if (size && (id === 'toolbar' || id === 'sidebar')) el.style.width = size + 'px';
    if (size && id === 'footer') el.style.height = size + 'px';
    out[id] = el;
  }
  return out as Inst['regions'];
}

function showProblem(inst: Inst, title: string, detail: string): HTMLElement {
  const box = document.createElement('div');
  box.className = 'blg-problem';
  const h = document.createElement('b');
  h.textContent = title;
  const p = document.createElement('p');
  p.textContent = detail;
  box.append(h, p);
  inst.regions.main.replaceChildren(box);
  return box;
}

function button(label: string, onClick: () => void) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'blg-btn';
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}
