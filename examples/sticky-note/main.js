// @ts-check
/**
 * Sticky Note: an example Plugin written outside the app. It is one ES module with no imports, which is what an
 * installed Plugin's `main` must be. Larger Plugins are written in TypeScript with any UI library and bundled into
 * one file (see README.md). The types below come from @chimerikal/plugin-api and are only for the editor's checks.
 *
 * @typedef {import('@chimerikal/plugin-api').PluginModule} PluginModule
 * @typedef {import('@chimerikal/plugin-api').EditorType<{ text: string }>} NoteEditor
 */

const COLORS = { yellow: '#fff3a8', pink: '#ffd0e0', blue: '#cfe6ff', green: '#d4f5c9' };

/** Styles for every note, added once per window (an editor can be in another window than this module's). */
const CSS = `
.sn-note { box-sizing: border-box; width: 100%; height: 100%; margin: 0; padding: 12px 14px; border: 0; outline: none;
  resize: none; font: 14px/1.5 "Segoe Print", "Comic Sans MS", cursive; color: #3a3420; }
.sn-head { display: flex; align-items: center; gap: 8px; padding: 0 8px; height: 100%; font-size: 12px; color: var(--text-dim, #999); }
.sn-dot { width: 10px; height: 10px; border-radius: 50%; }`;
function addStyles(doc) {
  if (doc.getElementById('sticky-note-css')) return;
  const s = doc.createElement('style');
  s.id = 'sticky-note-css';
  s.textContent = CSS;
  doc.head.append(s);
}

/** The note the user worked in last, for the Insert Date Command. */
let current;

/** @type {NoteEditor} */
const stickyNote = {
  id: 'sticky-note',
  create(ctx, state) {
    let text = state?.text ?? '';
    const area = document.createElement('textarea');
    area.className = 'sn-note';
    area.placeholder = 'Write a note…';
    area.spellcheck = false;
    area.value = text;
    area.addEventListener('input', () => (text = area.value));
    const head = document.createElement('div');
    head.className = 'sn-head';
    const dot = document.createElement('span');
    dot.className = 'sn-dot';
    const count = document.createElement('span');
    head.append(dot, count);
    const paint = () => {
      const c = COLORS[ctx.settings.get('stickyNote.color')] ?? COLORS.yellow;
      area.style.background = c;
      dot.style.background = c;
    };
    const counted = () => (count.textContent = `${text.trim() ? text.trim().split(/\s+/).length : 0} words`);
    area.addEventListener('input', counted);
    const offSettings = ctx.settings.onChange(k => k === 'stickyNote.color' && paint());
    const self = {
      stamp() {
        const at = area.selectionStart ?? text.length;
        const stamp = new Date().toLocaleString();
        area.setRangeText(stamp, at, area.selectionEnd ?? at, 'end');
        text = area.value;
        counted();
        area.focus();
      },
    };
    return {
      mount(regions) {
        addStyles(regions.main.ownerDocument);
        regions.main.append(area);
        regions.header?.append(head);
        paint();
        counted();
        ctx.area.setTitle('Sticky Note');
      },
      activate: () => (current = self),
      getState: () => ({ text }),
      dispose() {
        offSettings();
        if (current === self) current = undefined;
      },
    };
  },
};

/** @type {PluginModule['activate']} */
export function activate(ctx) {
  ctx.commands.register({
    id: 'stickyNote.stamp',
    run: () => {
      if (!current) return ctx.notify('Click in a Sticky Note first.');
      current.stamp();
    },
  });
}

export const editors = [stickyNote];
