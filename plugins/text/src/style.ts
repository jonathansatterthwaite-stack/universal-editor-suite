/** The text follows the theme: its own sizes and spacing, the app's colours. */
const CSS = `
.fl { position: absolute; inset: 0; overflow: auto; container-type: inline-size; background: var(--area-bg); }
.fl[hidden], .fl-hbtn[hidden], .fl-words[hidden], .fl-views[hidden], .fl-src[hidden] { display: none; }
.fl-src { position: absolute; inset: 0; width: 100%; height: 100%; box-sizing: border-box; resize: none; border: 0; outline: 0; padding: 12px 16px;
  background: transparent; color: var(--text); font: 12.5px/19px var(--mono); tab-size: 4; user-select: text; -webkit-user-select: text; }
/* A text field cannot mark parts of its text: the same text lies behind it, unseen but for the marks. */
.fl-src-found { color: transparent; overflow: hidden; pointer-events: none; user-select: none; overflow-wrap: break-word; }
.fl-src-found mark { color: transparent; background: color-mix(in srgb, var(--warn) 32%, transparent); border-radius: 2px; }
.fl-src-found mark.now { background: color-mix(in srgb, var(--warn) 70%, transparent); }
.fl-views { flex: none; display: inline-flex; gap: 1px; padding: 1px; border-radius: 5px; background: var(--field-bg); }
.fl-doc { box-sizing: border-box; max-width: 760px; min-height: 100%; margin: 0 auto; padding: 28px clamp(12px, 6cqw, 48px) 40vh;
  outline: none; color: var(--text); font: 15px/1.6 var(--font); white-space: break-spaces; overflow-wrap: break-word;
  user-select: text; -webkit-user-select: text; font-variant-ligatures: none; caret-color: var(--text); }
.fl-doc > :first-child { margin-top: 0; }
.fl-doc p { margin: 0 0 .75em; }
.fl-doc :is(h1, h2, h3, h4, h5, h6) { margin: 1.3em 0 .45em; line-height: 1.25; font-weight: 650; }
.fl-doc h1 { font-size: 1.75em; } .fl-doc h2 { font-size: 1.4em; } .fl-doc h3 { font-size: 1.15em; } .fl-doc :is(h4, h5, h6) { font-size: 1em; }
.fl-doc :is(ul, ol) { margin: 0 0 .75em; padding-inline-start: 1.7em; }
.fl-doc li { position: relative; } .fl-doc li > p { margin-bottom: .2em; } .fl-doc li > :is(ul, ol) { margin-bottom: .2em; }
.fl-doc blockquote { margin: 0 0 .75em; padding-inline-start: 1em; border-inline-start: 3px solid var(--border); color: var(--text-dim); }
.fl-doc code { font: .9em/1.5 var(--mono); padding: .1em .3em; border-radius: 3px; background: var(--field-bg); }
.fl-doc pre { margin: 0 0 .75em; padding: 10px 12px; border-radius: var(--radius); background: var(--field-bg); overflow-x: auto; white-space: pre-wrap; tab-size: 4; }
.fl-doc pre code { padding: 0; background: none; }
.fl-doc a { color: var(--accent); text-decoration: underline; cursor: text; }
.fl-follow .fl-doc a, .fl-doc.fl-locked a { cursor: pointer; }
.fl-doc.fl-locked { caret-color: transparent; }
.fl-doc.fl-locked .fl-img-size { display: none; }
.fl-doc pre[data-language] { position: relative; }
.fl-doc pre[data-language]::after { content: attr(data-language); position: absolute; top: 4px; inset-inline-end: 8px; color: var(--text-dim); font: 11px/1.4 var(--font); pointer-events: none; }
.fl-doc pre[data-language='<>']::after { content: 'HTML'; } .fl-doc pre[data-language='---']::after { content: 'Settings of this file'; }
.fl-doc table { border-collapse: collapse; margin: 0 0 .9em; max-width: 100%; }
.fl-doc td { position: relative; min-width: 3em; padding: .3em .7em; border: 1px solid var(--border); vertical-align: top; }
.fl-doc tr:first-child > td { background: var(--field-bg); font-weight: 600; }
.fl-html { padding: 0 .2em; border-radius: 3px; background: var(--field-bg); color: var(--text-dim); font: .85em var(--mono); }
.fl-doc hr { margin: 1.2em 0; border: 0; border-top: 1px solid var(--border); }
.fl-img { position: relative; display: inline-block; max-width: 100%; vertical-align: baseline; line-height: 0; cursor: default; }
.fl-img img { max-width: 100%; height: auto; border-radius: 2px; -webkit-user-drag: none; }
.fl-img.ProseMirror-selectednode { outline: 2px solid var(--accent); outline-offset: 2px; }
.fl-img-size { position: absolute; inset-inline-end: -5px; bottom: -5px; width: 10px; height: 10px; border-radius: 3px; background: var(--accent); border: 1px solid var(--area-bg); cursor: nwse-resize; touch-action: none; display: none; }
.fl-img:dir(rtl) .fl-img-size { cursor: nesw-resize; }
.fl-img.ProseMirror-selectednode .fl-img-size { display: block; }
.fl-img-none { display: none; min-width: 120px; padding: 14px 12px; border: 1px dashed var(--border); border-radius: var(--radius); color: var(--text-dim); font-size: 12px; line-height: 1.4; text-align: center; white-space: pre-line; }
.fl-img.missing img, .fl-img.missing .fl-img-size { display: none; } .fl-img.missing .fl-img-none { display: block; }
.fl-found { background: color-mix(in srgb, var(--warn) 32%, transparent); border-radius: 2px; }
.fl-found-now { background: var(--warn); color: var(--area-bg); }
.fl-drop { pointer-events: none; }
.fl-nodrop .fl-drop { display: none; }
.fl-doc .ProseMirror-selectednode { outline: 2px solid var(--accent); outline-offset: 2px; }
.fl-doc img.ProseMirror-separator { display: inline !important; border: 0 !important; margin: 0 !important; }
.fl-doc.fl-empty > p:first-child::before { content: 'Write here. # and a space starts a heading, - a list.'; }
.fl-doc.fl-locked.fl-empty > p:first-child::before { content: 'Nothing is written here yet.'; }
.fl-hbtn { min-width: 22px; height: 20px; padding: 0 6px; border-radius: 4px; color: var(--text-dim) !important; white-space: nowrap; }
.fl-hbtn:hover { background: var(--button-bg) !important; color: var(--text) !important; }
.fl-hbtn[aria-pressed=true] { background: var(--accent-soft) !important; color: var(--text) !important; }
.fl-style { min-width: 92px; text-align: start; }
.fl-words { flex: none; padding: 2px 7px; border-radius: 4px; background: var(--field-bg); color: var(--text-dim); font-variant-numeric: tabular-nums; white-space: nowrap; }
.fl-link { position: absolute; z-index: 2; display: flex; gap: 4px; padding: 5px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--menu-bg); box-shadow: 0 6px 20px var(--shadow); }
.fl-link input { width: 230px; height: 24px; padding: 0 7px; border: 1px solid var(--field-border); border-radius: 4px; background: var(--field-bg); color: var(--text); font: 12px var(--font); }
.fl-link input:focus { outline: 1px solid var(--accent); }
.fl-link button { height: 24px; padding: 0 9px; border-radius: 4px; background: var(--button-bg) !important; color: var(--text) !important; }
.fl-link button:hover { background: var(--button-hover) !important; }
.fl-problem { position: absolute; inset: 0; display: grid; place-content: center; gap: 6px; padding: 16px; text-align: center; color: var(--text-dim); }
.fl-problem b { color: var(--text); }
`;

let styled = false;
export function style() {
  if (styled) return;
  styled = true;
  document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
}
