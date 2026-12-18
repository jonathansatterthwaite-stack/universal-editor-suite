// PROTOTYPE, throwaway: a Flow Editor type on each candidate library (docs/SUITE.md §9 step 2).
import type { EditorType, Json, PluginContext } from '@chimerikal/plugin-api';
import type { Engine, MakeEngine } from './engine';
import { makePM } from './pm';
import { makeLex } from './lex';
import { BIG, SAMPLE, forLex, forPM } from './sample';

const CSS = `.fl{height:100%;overflow:auto;background:#fff;color:#1b1d21;font:15px/1.55 Georgia,serif}.fl>div{max-width:720px;margin:0 auto;padding:24px 32px 120px;outline:none;min-height:100%;box-sizing:border-box;white-space:pre-wrap}
.fl p{margin:0 0 10px}.fl h1,.fl h2{font-family:system-ui;line-height:1.25;margin:14px 0 8px}.fl img{vertical-align:middle}.fl img.ProseMirror-selectednode,.fl .ProseMirror-selectednode{outline:2px solid #4a8cff}
.fl-grid{margin:8px 0 14px}.fl-grid table{border-collapse:collapse}.fl-grid td{border:1px solid #b9bec7;padding:0}.fl-grid input{all:unset;padding:4px 8px;width:110px;font:13px system-ui}.fl-grid input:focus{box-shadow:inset 0 0 0 2px #4a8cff}`;

function flow(id: string, kind: string, make: MakeEngine): EditorType<{ doc?: string }> {
  return {
    id,
    create(ctx, initial) {
      const docs = () => ctx.data.documents().filter(d => d.kind === kind);
      let doc = docs().find(d => d.id === initial?.doc)?.id ?? docs()[0]?.id;
      let engine: Engine | undefined, host: HTMLElement | undefined, timer: ReturnType<typeof setTimeout> | undefined, mine = false;
      const offs: (() => void)[] = [];
      // Typing is one Undo step for each pause, as in the Text Editor.
      const commit = () => {
        clearTimeout(timer);
        timer = undefined;
        if (!doc || !engine || !ctx.data.info(doc)) return;
        const next = engine.getDoc();
        mine = true;
        try { ctx.data.change(doc, 'Type Text', () => next); } finally { mine = false; }
      };
      const changed = () => { clearTimeout(timer); timer = setTimeout(commit, 700); };
      const show = (d: string | undefined) => {
        if (timer) commit();
        engine?.destroy();
        engine = undefined;
        host!.replaceChildren();
        doc = d;
        ctx.data.show(d);
        if (d) engine = make(host!, ctx.data.get(d)!, { changed });
      };
      const self = { kind, commit, engine: () => engine, doc: () => doc, host: () => host!, show };
      return {
        mount(r) {
          const d = r.main.ownerDocument;
          const st = document.getElementById('fl-css') ?? Object.assign(document.createElement('style'), { id: 'fl-css', textContent: CSS });
          document.head.append(st);
          host = d.createElement('div');
          host.className = 'fl';
          r.main.append(host);
          host.addEventListener('keydown', e => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
            const k = e.key.toLowerCase();
            if (k !== 'z' && k !== 'y') return;
            e.preventDefault(); e.stopPropagation();
            if (timer) commit();
            ctx.commands.run(k === 'y' || e.shiftKey ? 'screen.redo' : 'screen.undo');
          }, true);
          const picker = d.createElement('span');
          r.header?.append(picker);
          for (const c of ['bold', 'italic', 'h1', 'p', 'list', 'image', 'grid'] as const) {
            const b = d.createElement('button');
            b.className = 'ph-hbtn'; b.textContent = c; b.dataset.run = c;
            b.addEventListener('mousedown', e => e.preventDefault());
            b.addEventListener('click', () => engine?.run(c));
            r.header?.append(b);
          }
          if (r.header) offs.push(ctx.data.selector(picker, { kind, pick: show, empty: r.main }));
          offs.push(ctx.data.onChange(e => {
            if (e.type === 'data' && e.doc === doc && !mine) { clearTimeout(timer); timer = undefined; engine?.setDoc(ctx.data.get(doc!)!, e.cause); }
            if (e.type === 'documents' && doc && !ctx.data.info(doc)) show(docs()[0]?.id);
          }));
          show(doc);
          live.add(self);
        },
        getState: () => ({ doc }),
        dispose() { if (timer) commit(); live.delete(self); offs.forEach(f => f()); engine?.destroy(); },
      };
    },
  };
}
const live = new Set<object>();

export const editors = [flow('flow-pm', 'flow.pm', makePM), flow('flow-lex', 'flow.lex', makeLex)];
export const documentKinds = [
  { id: 'flow.pm', create: () => forPM([{ p: ['Text'] }]), items: () => [], describe: () => [] },
  { id: 'flow.lex', create: () => forLex([{ p: ['Text'] }]), items: () => [], describe: () => [] },
];
export function activate(ctx: PluginContext) {
  // For the test driver (prototypes/flow-editor/drive.mjs).
  (globalThis as any).__flow = { live, data: ctx.data, history: ctx.history, commands: ctx.commands,
    add: (kind: string, big: boolean) => ctx.data.add({ kind, name: big ? 'Big' : 'Sample' }, (kind === 'flow.pm' ? forPM : forLex)(big ? BIG : SAMPLE) as Json) };
}
