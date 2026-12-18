// PROTOTYPE, throwaway: a real Edge (the engine of WebView2) driven with real input events over the DevTools protocol.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
const dir = mkdtempSync(join(tmpdir(), 'flow-'));
const exe = process.env.BROWSER_EXE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const proc = spawn(exe, ['--headless=new', '--remote-debugging-port=9377', `--user-data-dir=${dir}`, '--no-first-run', '--disable-popup-blocking', '--window-size=1500,1100', 'about:blank'], { stdio: 'ignore' });
let ws, id = 0;
const waiting = new Map();
export const errors = [];

export const send = (method, params = {}, sessionId) =>
  new Promise((r, j) => {
    const n = ++id;
    waiting.set(n, { r, j });
    ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
  });

export async function connect() {
  for (let i = 0; i < 60 && !ws; i++) {
    try {
      const v = await (await fetch('http://127.0.0.1:9377/json/version')).json();
      const s = new WebSocket(v.webSocketDebuggerUrl);
      await new Promise((r, j) => ((s.onopen = r), (s.onerror = j)));
      ws = s;
    } catch {
      await sleep(250);
    }
  }
  ws.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) {
      const w = waiting.get(d.id);
      waiting.delete(d.id);
      d.error ? w.j(new Error(JSON.stringify(d.error))) : w.r(d.result);
    }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 300) ?? d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push('console: ' + d.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 300));
  };
}

export async function close() {
  try { await send('Browser.close'); } catch {}
  await sleep(700);
  proc.kill();
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
}

const VK = { Enter: 13, Backspace: 8, Delete: 46, Tab: 9, Escape: 27, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35 };

export class Page {
  static async attach(targetId) {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const p = new Page();
    p.s = sessionId;
    await p.send('Runtime.enable');
    return p;
  }
  send(m, p) { return send(m, p, this.s); }
  async eval(f, ...a) {
    const r = await this.send('Runtime.evaluate', { expression: `(${f})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  async key(key, o = {}) {
    const base = { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: VK[key] ?? key.toUpperCase().charCodeAt(0), modifiers: (o.ctrl ? 2 : 0) | (o.shift ? 8 : 0) };
    const text = key === 'Enter' ? '\r' : undefined;
    const commands = o.ctrl && key === 'a' ? ['selectAll'] : undefined;
    await this.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, text, commands });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  }
  async type(t) {
    for (const ch of t) {
      await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch });
      await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
    }
  }
  ime(text) { return this.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }); }
  commitIme(text) { return this.send('Input.insertText', { text }); }
  async click(x, y) {
    for (const type of ['mousePressed', 'mouseReleased']) await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  }
}

/** Helpers that run inside the page, as `H`. Each Area is found by its Document kind and its number, 0 or 1. */
export function inPage() {
  const M = globalThis.__flow;
  const BLOCKS = 'p,h1,h2,li';
  const H = (globalThis.H = {
    eds: kind => [...M.live].filter(e => e.kind === kind),
    ed: (kind, n) => H.eds(kind)[n],
    el: (kind, n) => H.ed(kind, n).host().querySelector('[contenteditable=true]'),
    /** Put the caret `at` characters into the last block whose text holds `has` (-1: its end). */
    place(kind, n, has, at) {
      const el = H.el(kind, n), d = el.ownerDocument;
      el.focus();
      const b = [...el.querySelectorAll(BLOCKS)].filter(x => x.textContent.includes(has)).at(-1);
      const w = d.createTreeWalker(b, 4);
      let left = at < 0 ? Infinity : at, t, last;
      while ((t = w.nextNode())) { last = t; if (left <= t.length) break; left -= t.length; }
      d.getSelection().collapse(last, Math.min(left, last.length));
      b.scrollIntoView({ block: 'center' });
    },
    text: (kind, n) => [...H.el(kind, n).querySelectorAll(BLOCKS)].filter(x => !x.querySelector('p')).map(x => x.textContent),
    grid(kind, n) {
      const g = H.el(kind, n).querySelector('.fl-grid');
      return g && { made: g.dataset.made, v: [...g.querySelectorAll('input')].map(i => i.value) };
    },
    /** What the Document holds, as plain text for each block. */
    doc(kind) {
      const data = M.data.get(H.ed(kind, 0).doc());
      const t = n => (n.type === 'text' ? n.text : n.type === 'image' ? '[img]' : n.type === 'grid' ? JSON.stringify(n.rows ?? n.attrs.rows) : (n.content ?? n.children ?? []).map(t).join(['list', 'bullet_list'].includes(n.type) ? '|' : ''));
      return (data.content ?? data.root.children).map(t);
    },
    steps: () => M.history.position(),
    caret(kind, n) {
      const d = H.el(kind, n).ownerDocument, s = d.getSelection(), x = s.focusNode;
      const b = (x?.nodeType === 3 ? x.parentElement : x)?.closest(`${BLOCKS},[contenteditable=true]`);
      if (!b) return null;
      const r = d.createRange();
      r.setStart(b, 0);
      r.setEnd(x, s.focusOffset);
      return { block: b.textContent.slice(0, 14), at: r.toString().length, tag: b.tagName, active: d.activeElement?.tagName };
    },
  });
}
