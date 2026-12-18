// PROTOTYPE: a close look at Lexical in a child window, before workaround 2.
import { Page, close, connect, errors, inPage, send, sleep } from './cdp.mjs';
await connect();
try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const p = await Page.attach(targetId); await p.send('Page.enable');
  const kind = 'flow.lex';
  await p.send('Page.navigate', { url: 'http://127.0.0.1:5173/?fresh&layout=flow' }); await sleep(3500);
  await p.eval(inPage);
  await p.eval(k => { const d = __flow.add(k, false); H.ed(k, 0).show(d); H.ed(k, 1).show(d); }, kind); await sleep(300);
  const before = new Set((await send('Target.getTargets')).targetInfos.map(t => t.targetId));
  await p.click(...await p.eval(k => { const b = H.ed(k, 0).host().getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }, kind));
  await p.send('Runtime.evaluate', { expression: `shell.commands.run('screen.area.window')`, userGesture: true }); await sleep(2500);
  const t = (await send('Target.getTargets')).targetInfos.find(t => !before.has(t.targetId) && t.type === 'page');
  const w = await Page.attach(t.targetId);
  const n = await p.eval(k => H.eds(k).findIndex(e => e.host().ownerDocument !== document), kind);
  const st = async l => console.log(l, JSON.stringify(await p.eval((k, n) => { const ed = H.ed(k, n).engine().raw, s = ed.getEditorState()._selection, d = H.el(k, n).ownerDocument, g = d.getSelection(); return { sel: s && { type: s.constructor.name, key: s.anchor?.key, off: s.anchor?.offset, fmt: s.format }, dom: g.focusNode?.nodeName + ':' + g.focusOffset, active: d.activeElement.tagName, hasFocus: d.hasFocus(), vis: d.visibilityState, main: document.visibilityState, composing: ed._compositionKey, sameWin: ed._window === d.defaultView, keyed: window.__k }; }, kind, n)));
  await p.eval((k, n) => { const el = H.el(k, n); window.__k = []; el.addEventListener('keydown', e => window.__k.push(e.key + (e.ctrlKey ? '+c' : '') + (e.defaultPrevented ? '!' : '') + (e.isComposing ? '~' : ''))); el.addEventListener('beforeinput', e => window.__k.push('bi:' + e.inputType)); }, kind, n);
  await p.eval((k, n) => H.place(k, n, 'After the grid', -1), kind, n); await sleep(100); await st('placed');
  await w.type('ab'); await sleep(200); await st('typed');
  await w.key('Enter'); await sleep(200); await st('enter');
  console.log(JSON.stringify(await p.eval((k, n) => H.text(k, n), kind, n)));
  await w.key('b', { ctrl: true }); await sleep(100); await w.type('x'); await sleep(200); await st('ctrl+b');
  console.log(await p.eval((k, n) => H.el(k, n).lastElementChild.outerHTML, kind, n), errors);
} catch (e) { console.error(e); }
await close(); process.exit();
