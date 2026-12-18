// PROTOTYPE, throwaway: the same checks for both Flow editors. Needs `npm run dev`.
// Run: node prototypes/flow-editor/drive.mjs [pm|lex|all] [test]
import { writeFileSync } from 'node:fs';
import { Page, close, connect, errors, inPage, send, sleep } from './cdp.mjs';

const PAUSE = 850;
const out = [];

async function main() {
  await connect();
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const p = await Page.attach(targetId);
  await p.send('Page.enable');
  await p.send('Accessibility.enable');
  const [, , want, only] = process.argv;
  const load = async (kind, big) => {
    await p.send('Page.navigate', { url: 'http://127.0.0.1:5173/?fresh&layout=flow' });
    await sleep(500);
    for (let i = 0; i < 100; i++) {
      if (await p.eval(() => globalThis.__flow?.live.size === 4).catch(() => false)) break;
      await sleep(150);
    }
    await p.eval(inPage);
    const ms = await p.eval((kind, big) => {
      const d = __flow.add(kind, big), t = performance.now();
      H.ed(kind, 0).show(d);
      H.el(kind, 0).getBoundingClientRect();
      const ms = performance.now() - t;
      H.ed(kind, 1).show(d);
      return ms;
    }, kind, !!big);
    await sleep(300);
    return ms;
  };
  for (const [name, kind] of [['pm', 'flow.pm'], ['lex', 'flow.lex']]) {
    if (want && want !== 'all' && want !== name) continue;
    for (const [test, run] of Object.entries(TESTS)) {
      if (only && only !== test) continue;
      errors.length = 0;
      const row = { lib: name, test, checks: [] };
      const check = (what, got, want) => {
        const ok = JSON.stringify(got) === JSON.stringify(want);
        row.checks.push([ok, what, ok ? undefined : { got, want }]);
      };
      const note = (what, v) => row.checks.push([null, what, v]);
      try {
        await run({ p, kind, load, check, note });
      } catch (e) {
        row.checks.push([false, 'threw', String(e.message).slice(0, 400)]);
      }
      if (errors.length) row.checks.push([false, 'page errors', [...new Set(errors)].slice(0, 4)]);
      out.push(row);
      console.log(`\n== ${name} · ${test}`);
      for (const [ok, what, v] of row.checks) console.log(`  ${ok === null ? '·' : ok ? '✓' : '✗'} ${what}${v !== undefined ? ': ' + JSON.stringify(v) : ''}`);
    }
  }
}

const TESTS = {
  async undo({ p, kind, load, check, note }) {
    await load(kind);
    const s0 = await p.eval(() => H.steps());
    await p.eval(k => H.place(k, 0, 'After the grid', -1), kind);
    await p.type(' Hello'); await sleep(PAUSE);
    check('typing reaches the Document', await p.eval(k => H.doc(k).at(-1), kind), 'After the grid. Hello');
    check('as one step', (await p.eval(() => H.steps())) - s0, 1);
    check('the other Area follows', await p.eval(k => H.text(k, 1).at(-1), kind), 'After the grid. Hello');
    await p.eval(k => H.place(k, 0, 'Plain text', 5), kind);
    await p.type('XY'); await sleep(PAUSE);
    check('typing mid-paragraph', await p.eval(k => H.doc(k)[1].slice(0, 12), kind), 'PlainXY text');
    await p.key('End');
    await p.key('z', { ctrl: true }); await sleep(100);
    check('Ctrl+Z undoes it', await p.eval(k => H.text(k, 0)[1].slice(0, 12), kind), 'Plain text w');
    note('caret after undo (the change was at 5)', await p.eval(k => H.caret(k, 0), kind));
    await p.type('Q'); await sleep(PAUSE);
    note('then typing Q goes', await p.eval(k => H.doc(k)[1], kind));
    await p.key('z', { ctrl: true }); await p.key('z', { ctrl: true }); await sleep(100);
    check('undo twice more: back to the start', await p.eval(k => H.doc(k).at(-1), kind), 'After the grid.');
    await p.key('y', { ctrl: true }); await sleep(100);
    check('redo', await p.eval(k => H.text(k, 0).at(-1), kind), 'After the grid. Hello');
  },

  async areas({ p, kind, load, check }) {
    await load(kind);
    await p.eval(k => H.place(k, 1, 'After the grid', 5), kind); await sleep(50);
    await p.eval(k => H.place(k, 0, 'Plain text', 0), kind);
    await p.type('New '); await p.key('Enter'); await sleep(PAUSE);
    check('a block added above, in the other Area', await p.eval(k => H.text(k, 1)[2].slice(0, 5), kind), 'Plain');
    await p.eval(k => H.ed(k, 1).engine().focus(), kind); await sleep(80);
    await p.type('!'); await sleep(PAUSE);
    check('its caret stayed in its word', await p.eval(k => H.doc(k).at(-1), kind), 'After! the grid.');
    await p.eval(k => H.place(k, 1, 'Plain text', 10), kind); await sleep(50);
    await p.eval(k => H.place(k, 0, 'Plain text', 0), kind);
    await p.type('ab'); await sleep(PAUSE);
    await p.eval(k => H.ed(k, 1).engine().focus(), kind); await sleep(80);
    await p.type('!'); await sleep(PAUSE);
    check('its caret moves with the text in the same paragraph', await p.eval(k => H.doc(k)[2].slice(0, 14), kind), 'abPlain text! ');
  },

  async grid({ p, kind, load, check, note }) {
    await load(kind);
    const made = await p.eval(k => H.grid(k, 0).made, kind);
    const s0 = await p.eval(() => H.steps());
    const focus = () => p.eval(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.tagName);
    const at = await p.eval(k => {
      const i = H.el(k, 0).querySelectorAll('.fl-grid input')[3];
      i.scrollIntoView({ block: 'center' });
      const b = i.getBoundingClientRect();
      return [b.right - 6, b.y + b.height / 2];
    }, kind);
    await p.click(...at);
    check('a click goes into the cell', await focus(), 'Row 2, column 2');
    await p.type('5'); await sleep(PAUSE);
    check('typing reaches the Document', await p.eval(k => H.doc(k)[6], kind), '[["Item","Cost"],["Paper","125"],["Ink","30"]]');
    check('one step', (await p.eval(() => H.steps())) - s0, 1);
    check('the grid was not built again', await p.eval(k => H.grid(k, 0).made, kind), made);
    check('focus stayed', await focus(), 'Row 2, column 2');
    check('the other Area follows', await p.eval(k => H.grid(k, 1).v[3], kind), '125');
    await p.key('Tab');
    check('Tab goes to the next cell', await focus(), 'Row 3, column 1');
    await p.key('ArrowLeft'); await p.key('Backspace'); await sleep(50);
    check('Backspace at the start of a cell leaves the grid', await p.eval(k => !!H.grid(k, 0), kind), true);
    await p.key('a', { ctrl: true }); await p.type('Glue'); await sleep(PAUSE);
    check('Ctrl+A then typing replaces only the cell', await p.eval(k => [H.doc(k)[6], H.doc(k).length], kind), ['[["Item","Cost"],["Paper","125"],["Glue","30"]]', 8]);
    await p.key('z', { ctrl: true }); await sleep(80);
    check('Ctrl+Z in a cell undoes the cell', await p.eval(k => H.grid(k, 0).v[4], kind), 'Ink');
    check('and keeps the focus there', await focus(), 'Row 3, column 1');
    await p.key('ArrowDown'); await sleep(50);
    note('ArrowDown out of the last row', await p.eval(k => H.caret(k, 0), kind));
    await p.type('>'); await sleep(PAUSE);
    check('typing goes after the grid', await p.eval(k => H.doc(k).at(-1), kind), '>After the grid.');
    check('typing in the text did not build the grid again', await p.eval(k => H.grid(k, 0).made, kind), made);
    await p.eval(k => H.place(k, 0, 'Second point', -1), kind);
    await p.key('ArrowDown'); await sleep(50); await p.key('Enter'); await sleep(50);
    check('ArrowDown then Enter goes in from above', await focus(), 'Row 1, column 1');
    await p.eval(k => {
      const el = H.el(k, 0), ps = [...el.querySelectorAll('p')], tn = x => document.createTreeWalker(x, 4).nextNode();
      el.focus();
      getSelection().setBaseAndExtent(tn(ps.find(x => x.textContent.startsWith('日本'))), 2, tn(ps.at(-1)), 3);
    }, kind);
    await sleep(60); await p.key('Backspace'); await sleep(PAUSE);
    note('after deleting a selection over list and grid', await p.eval(k => H.doc(k).slice(4), kind));
    check('it takes the grid with it', await p.eval(k => H.grid(k, 0), kind), null);
    await p.key('z', { ctrl: true }); await sleep(80);
    check('undo brings it back with its cells', await p.eval(k => H.grid(k, 0)?.v, kind), ['Item', 'Cost', 'Paper', '125', 'Ink', '30']);
  },

  async select({ p, kind, load, check }) {
    // A selection made with the keyboard and with the mouse, over the list and the grid.
    for (const how of ['keys', 'mouse']) {
      await load(kind);
      if (how === 'keys') {
        await p.eval(k => H.place(k, 0, '日本語の', 2), kind); await sleep(60);
        for (let i = 0; i < 5; i++) await p.key('ArrowDown', { shift: true });
        await sleep(60);
      } else {
        const at = await p.eval(k => {
          const el = H.el(k, 0), ps = [...el.querySelectorAll('p')], xy = (b, i) => { const t = document.createTreeWalker(b, 4).nextNode(), r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); const q = r.getBoundingClientRect(); return [q.left + 1, q.top + q.height / 2]; };
          ps.find(x => x.textContent.startsWith('日本')).scrollIntoView({ block: 'start' });
          return [xy(ps.find(x => x.textContent.startsWith('日本')), 2), xy(ps.at(-1), 3)];
        }, kind);
        const m = (type, [x, y], buttons) => p.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
        await m('mousePressed', at[0], 1);
        for (let i = 1; i <= 8; i++) { await m('mouseMoved', [at[0][0] + ((at[1][0] - at[0][0]) * i) / 8, at[0][1] + ((at[1][1] - at[0][1]) * i) / 8], 1); await sleep(15); }
        await m('mouseReleased', at[1], 0); await sleep(80);
      }
      await p.key('Backspace'); await sleep(PAUSE);
      const after = await p.eval(k => H.doc(k).slice(4), kind);
      check(`${how}: the list and the grid go, and the ends join`, [after.length, after[0].startsWith('日本'), after.some(x => x.startsWith('[['))], [1, true, false]);
      if (how === 'mouse') check('mouse: exactly what was selected', after, ['日本er the grid.']);
      await p.key('z', { ctrl: true }); await sleep(80);
      check(`${how}: undo brings them back`, await p.eval(k => H.doc(k).length, kind), 8);
    }
  },

  async ime({ p, kind, load, check, note }) {
    await load(kind);
    const compose = async (...parts) => { for (const x of parts) { await p.ime(x); await sleep(40); } };
    const line = () => p.eval(k => [H.doc(k)[4], H.text(k, 0)[4]], kind);
    const s0 = await p.eval(() => H.steps());
    await p.eval(k => H.place(k, 0, '日本語の', 4), kind);
    await compose('ｔ', 'て', 'てｓ', 'てす', 'てすと'); await p.commitIme('テスト'); await sleep(PAUSE);
    check('in the middle of a line', await line(), Array(2).fill('日本語のテスト入力を確かめる。'));
    check('one step', (await p.eval(() => H.steps())) - s0, 1);
    await compose('か', 'かん'); await p.ime(''); await sleep(PAUSE);
    check('cancelled: nothing is left', await line(), Array(2).fill('日本語のテスト入力を確かめる。'));
    await p.eval(k => H.place(k, 0, 'Plain text', 20), kind);
    await compose('に', 'にほん'); await p.commitIme('日本'); await sleep(PAUSE);
    check('at the end of bold', await p.eval(k => H.doc(k)[1].slice(0, 23), kind), 'Plain text with bold日本,');
    await p.eval(k => {
      const el = H.el(k, 0), im = el.querySelector('img'), par = im.closest('p');
      el.focus();
      getSelection().collapse(par, [...par.childNodes].findIndex(x => x.contains(im)) + 1);
    }, kind);
    await sleep(50); await compose('え', 'えん'); await p.commitIme('円'); await sleep(PAUSE);
    check('right after an inline image', await p.eval(k => H.doc(k)[1].slice(-19), kind), '[img]円 in the line.');
    await p.eval(k => H.place(k, 0, 'After the grid', -1), kind); await p.key('Enter'); await sleep(30);
    await compose('に', 'にほん'); await p.commitIme('日本'); await sleep(PAUSE);
    check('in an empty paragraph', await p.eval(k => H.doc(k).at(-1), kind), '日本');
    await p.eval(k => H.el(k, 0).querySelector('.fl-grid input').focus(), kind);
    await p.key('a', { ctrl: true }); await compose('し', 'しな'); await p.commitIme('品'); await sleep(PAUSE);
    check('in a grid cell', await p.eval(k => [H.grid(k, 0).v[0], H.doc(k)[6].slice(0, 6)], kind), ['品', '[["品",']);
    await p.eval(k => H.place(k, 0, '日本語の', 0), kind);
    await compose('あ', 'あい'); await sleep(PAUSE);
    note('the Document during a pause in composition', await p.eval(k => H.doc(k)[4].slice(0, 6), kind));
    await compose('あいう'); await p.commitIme('藍'); await sleep(PAUSE);
    check('composition survives the pause', (await line()).map(x => x.slice(0, 4)), ['藍日本語', '藍日本語']);
    await compose('か', 'かき');
    await p.eval(k => {
      __flow.data.change(H.ed(k, 0).doc(), 'Elsewhere', x => {
        const b = (x.content ?? x.root.children)[0];
        (b.content ?? b.children)[0].text = 'Changed';
      });
    }, kind);
    await sleep(60); await compose('かきく'); await p.commitIme('柿'); await sleep(PAUSE);
    check('composition survives a change elsewhere', await p.eval(k => [H.doc(k)[0], H.doc(k)[4].slice(0, 4)], kind), ['Changed', '藍柿日本']);
  },

  async rtl({ p, kind, load, check }) {
    await load(kind);
    check('each paragraph has its own direction', await p.eval(k => [...H.el(k, 0).querySelectorAll('p,h1')].slice(0, 5).map(x => getComputedStyle(x).direction), kind), ['ltr', 'ltr', 'rtl', 'rtl', 'ltr']);
    // Moving the caret, compared with what the browser does in a plain contenteditable.
    const walk = async (key, n) => {
      const got = [];
      for (let i = 0; i < n; i++) {
        await p.key(key);
        got.push(await p.eval(() => {
          const s = getSelection(), b = (s.focusNode.nodeType === 3 ? s.focusNode.parentElement : s.focusNode).closest('p') ?? s.focusNode, r = document.createRange();
          r.setStart(b, 0);
          r.setEnd(s.focusNode, s.focusOffset);
          return r.toString().length;
        }));
      }
      return got;
    };
    for (const key of ['ArrowLeft', 'ArrowRight']) {
      const start = key === 'ArrowLeft' ? 0 : -1;
      await p.eval((k, s) => H.place(k, 0, 'שלום', s), kind, start);
      const mine = await walk(key, 24);
      await p.eval(s => {
        const d = document.createElement('div');
        d.id = 'nat';
        d.contentEditable = 'true';
        d.style.cssText = 'position:fixed;left:0;top:0;width:650px;background:#fff;z-index:9999;font:15px Georgia,serif';
        d.innerHTML = '<p dir="auto">שלום עולם, this is עברית with English.</p>';
        document.body.append(d);
        d.focus();
        const t = d.firstChild.firstChild;
        getSelection().collapse(t, s < 0 ? t.length : 0);
      }, start);
      const native = await walk(key, 24);
      await p.eval(() => document.getElementById('nat').remove());
      check(`${key} through mixed text moves as the browser does`, mine, native);
    }
    await p.eval(k => H.place(k, 0, 'مرحبا', -1), kind);
    await p.type(' نعم'); await p.key('Enter'); await p.type('سطر'); await sleep(PAUSE);
    check('typing and a new line in Arabic', await p.eval(k => H.doc(k).slice(3, 5), kind), ['مرحبا بالعالم ١٢٣ نعم', 'سطر']);
    check('the new line is right to left', await p.eval(k => getComputedStyle([...H.el(k, 0).querySelectorAll('p')].find(x => x.textContent === 'سطر')).direction, kind), 'rtl');
    await p.eval(k => H.place(k, 0, 'שלום', 4), kind);
    await p.key('Backspace'); await p.key('Delete'); await sleep(PAUSE);
    check('Backspace and Delete in Hebrew', await p.eval(k => H.doc(k)[2].slice(0, 7), kind), 'שלועולם');
  },

  async reader({ p, kind, load, check, note }) {
    await load(kind);
    await p.eval(k => void (H.el(k, 0).id = 'axroot'), kind);
    const { nodes } = await p.send('Accessibility.getFullAXTree');
    const by = new Map(nodes.map(n => [n.nodeId, n]));
    const { root } = await p.send('DOM.getDocument');
    const { nodeId } = await p.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#axroot' });
    const { node } = await p.send('DOM.describeNode', { nodeId });
    const start = nodes.find(n => n.backendDOMNodeId === node.backendNodeId);
    const seen = [];
    const walk = n => {
      const r = n.role?.value, nm = n.name?.value;
      if (!n.ignored && !['StaticText', 'InlineTextBox', 'generic', 'none', 'ListMarker', 'LineBreak'].includes(r)) seen.push(`${r}${nm ? ` “${nm.slice(0, 22)}”` : ''}`);
      for (const c of n.childIds ?? []) if (by.get(c)) walk(by.get(c));
    };
    walk(start);
    note('what a screen reader is told', seen);
    const roles = new Set(seen.map(x => x.split(' ')[0]));
    check('text box, heading, list, image, grid and cells', ['textbox', 'heading', 'list', 'listitem', 'image', 'grid', 'row', 'gridcell'].filter(r => !roles.has(r)), []);
    note('the text box', start.properties?.filter(x => ['multiline', 'editable', 'focusable', 'readonly'].includes(x.name)).map(x => `${x.name}=${x.value.value}`));
  },

  async clipboard({ p, kind, load, check, note }) {
    await load(kind);
    // The events are made in the page, so the system clipboard is never touched.
    const r = await p.eval(async k => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), el = H.el(k, 0);
      el.focus(); document.execCommand('selectAll'); await wait(60);
      const dt = new DataTransfer();
      el.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true }));
      const got = Object.fromEntries([...dt.types].map(t => [t, dt.getData(t)]));
      getSelection().collapse(document.createTreeWalker([...el.querySelectorAll('p')].at(-1), 4).nextNode(), 15); await wait(60);
      const d2 = new DataTransfer();
      for (const t in got) d2.setData(t, got[t]);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d2, bubbles: true, cancelable: true }));
      await wait(900);
      return { types: Object.keys(got), doc: H.doc(k) };
    }, kind);
    note('formats', r.types);
    check('copy all and paste: both grids are there', r.doc.filter(x => x.startsWith('[[')).length, 2);
    note('blocks after', r.doc.length);
    note('pasted HTML from elsewhere', await p.eval(async k => {
      const wait = ms => new Promise(r => setTimeout(r, ms)), el = H.el(k, 0), last = [...el.querySelectorAll('p')].at(-1);
      el.focus(); getSelection().collapse(document.createTreeWalker(last, 4).nextNode() ?? last, 0); await wait(60);
      const d = new DataTransfer();
      d.setData('text/html', '<h2>From a page</h2><p>One <b>two</b> <a href="https://x.y">three</a></p><ul><li>a<li>b</ul><script>alert(1)</script>');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
      await wait(900);
      return H.doc(k).slice(-6);
    }, kind));
  },

  async window({ p, kind, load, check, note }) {
    await load(kind);
    const before = new Set((await send('Target.getTargets')).targetInfos.map(t => t.targetId));
    const at = await p.eval(k => { const b = H.ed(k, 0).host().getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, kind);
    await p.click(...at);
    await p.send('Runtime.evaluate', { expression: `shell.commands.run('screen.area.window')`, userGesture: true, awaitPromise: true });
    await sleep(2500);
    const t = (await send('Target.getTargets')).targetInfos.find(t => !before.has(t.targetId) && t.type === 'page');
    if (!t) throw new Error('no window opened');
    const w = await Page.attach(t.targetId);
    const n = await p.eval(k => H.eds(k).findIndex(e => e.host().ownerDocument !== document), kind);
    if (n < 0) throw new Error('the window shows another editor');
    await w.send('Page.bringToFront').catch(() => {});
    await p.eval((k, n) => H.place(k, n, 'After the grid', -1), kind, n); await sleep(80);
    await w.type(' Win'); await sleep(PAUSE + 300);
    check('typing in another window', await p.eval(k => H.doc(k).at(-1), kind), 'After the grid. Win');
    await w.ime('にほ'); await sleep(40); await w.commitIme('日本'); await sleep(PAUSE + 300);
    check('IME in another window', await p.eval(k => H.doc(k).at(-1), kind), 'After the grid. Win日本');
    await w.key('Enter'); await w.type('B'); await w.key('b', { ctrl: true }); await w.type('old'); await sleep(PAUSE + 300);
    check('Enter and Ctrl+B', await p.eval((k, n) => [H.doc(k).at(-1), [...H.el(k, n).querySelectorAll('strong')].at(-1)?.textContent], kind, n), ['Bold', 'old']);
    await p.eval((k, n) => H.el(k, n).querySelector('.fl-grid input').focus(), kind, n);
    await w.type('!'); await sleep(PAUSE + 300);
    check('a grid cell in another window', await p.eval(k => H.doc(k)[6].includes('!'), kind), true);
    await w.key('z', { ctrl: true }); await sleep(200);
    check('Ctrl+Z there', await p.eval(k => H.doc(k)[6], kind), '[["Item","Cost"],["Paper","12"],["Ink","30"]]');
    const r = await p.eval(async (k, n) => {
      const d = H.el(k, n).ownerDocument, v = d.defaultView, wait = ms => new Promise(r => setTimeout(r, ms));
      H.place(k, n, 'Bold', -1); await wait(60);
      const dt = new v.DataTransfer();
      dt.setData('text/html', '<p>pasted <b>here</b></p>');
      H.el(k, n).dispatchEvent(new v.ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      await wait(1100);
      return H.doc(k).slice(-2).join('/');
    }, kind, n);
    check('paste HTML there', /pasted here/.test(r), true);
    await send('Target.closeTarget', { targetId: t.targetId });
  },

  async speed({ p, kind, load, note }) {
    const open = [];
    for (let i = 0; i < 3; i++) open.push(Math.round(await load(kind, true)));
    note('open 560 blocks, 26,000 words, ms', open);
    await p.eval(k => H.place(k, 0, 'Section 10', -1), kind);
    await p.eval(() => {
      globalThis.lat = [];
      let t0;
      addEventListener('keydown', () => (t0 = performance.now()), true);
      addEventListener('input', () => { const s = t0; requestAnimationFrame(() => setTimeout(() => lat.push(performance.now() - s))); }, true);
    });
    await p.type('the quick brown fox jumps over it and runs '); await sleep(100);
    const q = a => { a.sort((x, y) => x - y); return { median: +a[a.length >> 1]?.toFixed(1), worst: +a.at(-1)?.toFixed(1), n: a.length }; };
    note('key to painted, ms', q(await p.eval(() => lat)));
    await sleep(PAUSE);
    note('a pause in typing, ms', await p.eval(k => {
      const e = H.ed(k, 0), d = e.doc();
      const T = f => { const a = []; for (let i = 0; i < 7; i++) { const t = performance.now(); f(i); a.push(performance.now() - t); } return +a.sort((x, y) => x - y)[3].toFixed(1); };
      const data = e.engine().getDoc(), alt = structuredClone(data), b = (alt.content ?? alt.root.children)[300];
      (b.content ?? b.children)[0].text += ' x';
      return { getDoc: T(() => e.engine().getDoc()), 'host change, with two Areas following': T(i => __flow.data.change(d, 'x', () => (i % 2 ? data : alt))), 'show an undo, one Area': T(i => e.engine().setDoc(i % 2 ? data : alt, 'undo')), KB: Math.round(JSON.stringify(data).length / 1024) };
    }, kind));
  },
};

main()
  .catch(e => { console.error(e); process.exitCode = 1; })
  .finally(async () => {
    writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(out, null, 1));
    await close();
    process.exit();
  });
