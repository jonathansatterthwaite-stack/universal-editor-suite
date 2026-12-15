/**
 * The Outliner: a tree of what is in the app, like Blender's Outliner. Its Display mode says what the tree is
 * of. The first mode is **Files**: the Project's folder on disk (ctx.project), drawn like the explorer in VS Code.
 * Files that hold the app's Documents are marked, with a dot while they have unsaved changes, and clicking one
 * makes its Document the active one; Documents not saved yet are listed above the files. The listing is a Document
 * (kind `files.folder`) whose Items are the files, so the Selection is shared and Properties describes the
 * selected file. The Outliner keeps only its view: which mode, and which folders are expanded.
 */
import type { DocumentKind, EditorType, FolderInfo, PluginContext } from '@chimerikal/plugin-api';
import { asFolder, baseName, describe, emptyFolder, extOf, keyMove, loadedFolders, rangeBetween, rows, withListing, type FolderData, type Row } from './tree';

export const FOLDER_KIND = 'files.folder';

export interface OutlinerState {
  mode?: 'files';
  /** No longer used: the Outliner shows the Project's folder. Kept so old saved state still reads. */
  folder?: string;
  expanded?: string[];
}

/** Display modes. Only Files so far; Documents, Workspaces and others can join without a new Editor type. */
const MODES = [{ id: 'files' as const, label: 'Files', detail: 'The Project’s folder on disk' }];

const svg = (d: string, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  chev: '<path d="M4 6l4 4 4-4"/>',
  chevr: '<path d="M6 4l4 4-4 4"/>',
  folder: '<path d="M1.5 4.2V12.5h13V5.7H7.6L6 4.2z"/>',
  folderOpen: '<path d="M1.5 12.5V4.2H6l1.6 1.5h5.4v1.6"/><path d="M1.5 12.5l1.8-5h11.2l-1.8 5z"/>',
  file: '<path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 1.8V5.2h3.4"/>',
  open: '<path d="M1.5 12.5V4.2H6l1.6 1.5h6.9v6.8z"/><path d="M8 7.6v3.6M6.2 9.4h3.6"/>',
  doc: '<path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 1.8V5.2h3.4"/><path d="M6.2 8.5h4M6.2 11h4"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.6"/><path d="M13 2.5v2.6h-2.6"/>',
  collapse: '<path d="M3.5 3h9M3.5 13h9"/><path d="M5.5 6.5L8 8.7l2.5-2.2"/>',
};
/** A colour for each kind of file, so the eye can find them, as in VS Code's default icon theme. */
const TINT: Record<string, string> = {
  ts: '#4a9eff', tsx: '#4a9eff', js: '#e8c547', mjs: '#e8c547', jsx: '#e8c547', json: '#e6a23c', md: '#7fb4e6', html: '#e9785a',
  css: '#b48ef0', rs: '#e07b4f', toml: '#9aa0a8', py: '#5ca8e0', png: '#5ccf8a', jpg: '#5ccf8a', jpeg: '#5ccf8a', gif: '#5ccf8a',
  svg: '#f0b43c', webp: '#5ccf8a', ico: '#5ccf8a', icns: '#5ccf8a', sh: '#8bc26a', yml: '#c78cd6', yaml: '#c78cd6', lock: '#8b919b',
};

const CSS = `
.ol-root { position: absolute; inset: 0; display: flex; flex-direction: column; }
.ol-tree { flex: 1; min-height: 0; overflow: auto; padding: 2px 0 8px; outline: 0; position: relative; }
.ol-row { position: relative; height: 22px; display: flex; align-items: center; gap: 4px; padding-right: 8px; white-space: nowrap; cursor: default; }
.ol-row:hover { background: #2c3038; }
.ol-row.sel { background: #2f4a77; }
.ol-tree:focus-visible .ol-row.active { outline: 1px solid var(--accent); outline-offset: -1px; }
.ol-tw { width: 16px; flex: none; display: grid; place-items: center; color: var(--text-dim); }
.ol-ic { flex: none; display: grid; place-items: center; color: var(--text-dim); }
.ol-ic.dir { color: #c9a26b; }
.ol-name { overflow: hidden; text-overflow: ellipsis; }
.ol-guide { position: absolute; top: 0; bottom: 0; width: 1px; background: #353a42; }
.ol-tree:hover .ol-guide { background: #434953; }
.ol-empty { padding: 16px 14px; color: var(--text-dim); display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
.ol-empty p { margin: 0; line-height: 1.45; }
.ol-recent { display: flex; flex-direction: column; gap: 2px; align-self: stretch; }
.ol-recent-h { color: var(--text-faint); font-size: 11px; text-transform: uppercase; letter-spacing: .04em; margin-top: 6px; }
.ol-link { text-align: left; padding: 3px 6px; border-radius: 4px; color: var(--accent) !important; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ol-link:hover { background: #2c3038 !important; }
.ol-btn { height: 24px; padding: 0 12px; border-radius: 4px; background: var(--accent) !important; color: #fff !important; font-weight: 600; }
.ol-btn:hover { filter: brightness(1.1); }
.ol-mode { display: flex; align-items: center; gap: 5px; height: 22px; padding: 0 6px 0 8px; border-radius: 4px; white-space: nowrap; background: #3b4049 !important; color: var(--text) !important; }
.ol-mode:hover { background: #454b55 !important; }
.ol-mode .chev { color: var(--text-dim); font-size: 10px; }
.ol-hbtn { width: 22px; height: 22px; flex: none; display: grid; place-items: center; border-radius: 4px; color: var(--text-dim) !important; }
.ol-hbtn:not(:disabled):hover { background: #3b4049 !important; color: var(--text) !important; }
.ol-hbtn:disabled { opacity: .35; }
.ol-gap { flex: 1; }
.ol-ic.doc { color: var(--accent); }
.ol-row.doc .ol-name { color: var(--text); }
.ol-row.new .ol-name { font-style: italic; }
.ol-row.current { background: #283548; }
.ol-row.current.sel { background: #2f4a77; }
.ol-dot { color: var(--warn); font-size: 9px; margin-left: 4px; flex: none; }
.ol-note { color: var(--text-faint); margin-left: 6px; flex: none; }
.ol-sep { height: 1px; background: #353a42; margin: 3px 8px; }
`;
let styled = false;

/** The open Outliners, focused last first: Commands without arguments act on the first. */
const live: { run(cmd: 'refresh' | 'collapse'): unknown }[] = [];

export const folderKind: DocumentKind = {
  id: FOLDER_KIND,
  describe: (data, item) => describe(data, item),
  itemName: (_data, item) => baseName(item),
};

export const outlinerEditor: EditorType<OutlinerState> = {
  id: 'outliner',
  create(ctx, initial) {
    let folder: string | undefined;
    let doc: string | undefined;
    const expanded = new Set(initial?.expanded ?? []);
    let list: Row[] = [];
    let anchor: string | undefined;
    let busy = false;

    const el = (tag: string, cls: string, html = '') => {
      const e = document.createElement(tag);
      e.className = cls;
      if (html) e.innerHTML = html;
      return e;
    };
    const root = el('div', 'ol-root');
    const tree = el('div', 'ol-tree');
    tree.tabIndex = 0;
    tree.setAttribute('role', 'tree');
    tree.setAttribute('aria-multiselectable', 'true');
    const button = (cls: string, html: string, title: string, run: () => unknown) => {
      const b = el('button', cls, html) as HTMLButtonElement;
      b.type = 'button';
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', () => void run());
      return b;
    };
    const modeBtn = button('ol-mode', `<span>${MODES[0]!.label}</span><span class="chev">▾</span>`, 'Display mode: what the Outliner shows', () =>
      ctx.menu.open(modeBtn, [{ header: 'Display mode' }, ...MODES.map(m => ({ label: m.label, detail: m.detail, checked: true, run: () => {} }))]),
    );
    const openBtn = button('ol-hbtn', svg(ICON.open), 'Open Folder… (Ctrl+O): the folder the Documents are saved in', () => openFolder());
    const refreshBtn = button('ol-hbtn', svg(ICON.refresh), 'Refresh', () => refresh());
    const collapseBtn = button('ol-hbtn', svg(ICON.collapse), 'Collapse Folders', () => collapseAll());

    const info = (): FolderInfo | undefined => ctx.files.folders().find(f => f.id === folder);
    const data = (): FolderData | undefined => (doc ? asFolder(ctx.data.get(doc)) : undefined);
    const report = (e: unknown) => ctx.notify(e instanceof Error ? e.message : String(e), { kind: 'error', area: true });

    /** The Folder Document for `folder`: the one another Outliner made, or a new one. */
    function attach() {
      const f = info();
      if (!f) return;
      doc = ctx.data.documents().find(d => d.kind === FOLDER_KIND && asFolder(ctx.data.get(d.id))?.folder === f.id)?.id;
      doc ??= ctx.data.add({ kind: FOLDER_KIND, name: f.name }, emptyFolder(f.id, f.name) as never);
      ctx.data.show(doc);
      ctx.area.setTitle(f.name);
    }

    async function read(path: string) {
      const f = info(), d = data();
      if (!f?.ready || !doc || !d) return;
      const entries = await ctx.files.list(f.id, path);
      const now = data();
      if (now) ctx.data.reload(doc, withListing(now, path, entries, hiddenNames(ctx.settings.get<string>('outliner.exclude'))) as never);
    }
    /** Read every folder that has been read before again, top down, dropping those that are gone. */
    async function refresh() {
      if (busy || !info()?.ready || !data()) return;
      busy = true;
      try {
        for (const p of loadedFolders(data()!)) if (data()?.items[p]) await read(p).catch(() => undefined);
        for (const p of expanded) if (!data()?.items[p]) expanded.delete(p);
      } finally {
        busy = false;
        draw();
      }
    }
    async function toggle(path: string) {
      if (expanded.has(path)) expanded.delete(path);
      else {
        expanded.add(path);
        if (!data()?.items[path]?.children) await read(path).catch(report);
      }
      draw();
    }
    function collapseAll() {
      expanded.clear();
      draw();
    }
    /** Opening a folder opens it as the Project; the Project's change brings the Outliner to it. */
    const openFolder = () => ctx.project.open().catch(report);
    const reopen = (id: string) => ctx.project.open(id).catch(report);
    /** Where the Project's Documents are: when that changes (a save, a rename), the folder is read again. */
    let placed = '';
    function followProject() {
      const f = ctx.project.folder();
      if (f?.id !== folder || (f && f.ready && !doc)) {
        if (f?.ready) show(f.id);
        else {
          folder = f?.id;
          doc = undefined;
          draw();
        }
        return;
      }
      const now = ctx.data.documents().map(x => `${x.id}=${ctx.project.pathOf(x.id) ?? ''}`).join('|');
      if (now !== placed) {
        placed = now;
        void refresh();
      } else draw();
    }
    function show(id: string) {
      if (id !== folder) expanded.clear();
      folder = id;
      attach();
      draw();
      void read('').then(refresh, report);
    }

    // ---- Selection: shared through the Folder Document ----
    const selection = () => (doc ? ctx.data.selection(doc) : { items: [] as string[] });
    function pick(path: string, e?: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }) {
      if (!doc) return;
      // A Document's file: its Document becomes the active one, for Properties and the other editors.
      const owner = ctx.project.docAt(path);
      if (owner && !e?.shiftKey && !e?.ctrlKey && !e?.metaKey) ctx.data.setActive(owner);
      const sel = selection();
      if (e?.shiftKey) ctx.data.select(doc, rangeBetween(list, anchor ?? sel.active, path), path);
      else if (e?.ctrlKey || e?.metaKey) {
        anchor = path;
        ctx.data.select(doc, sel.items.includes(path) ? sel.items.filter(p => p !== path) : [...sel.items, path], path);
      } else {
        anchor = path;
        ctx.data.select(doc, [path]);
      }
    }
    /** Size and date are read when a file becomes the active Item, not for every file listed. */
    async function statActive() {
      const f = info(), d = data(), act = selection().active;
      if (!f?.ready || !doc || !d || !act || d.items[act]?.kind !== 'file' || d.items[act]?.size !== undefined) return;
      try {
        const st = await ctx.files.stat(f.id, act);
        const now = data();
        if (now?.items[act]) ctx.data.reload(doc, { ...now, items: { ...now.items, [act]: { ...now.items[act]!, size: st.size, modified: st.modified, ...(st.type ? { type: st.type } : {}) } } } as never);
      } catch {
        // Gone since it was listed: the next refresh drops it.
      }
    }

    // ---- Drawing ----
    function empty(...parts: (string | HTMLElement)[]) {
      const box = el('div', 'ol-empty');
      for (const p of parts) box.append(typeof p === 'string' ? Object.assign(document.createElement('p'), { textContent: p }) : p);
      tree.replaceChildren(box);
    }
    /** The Documents that are saved nowhere yet. */
    const newRows = () => ctx.data.documents().filter(x => x.kind !== FOLDER_KIND && !ctx.project.pathOf(x.id) && ctx.project.unsaved(x.id));
    function draw() {
      const f = info();
      refreshBtn.disabled = collapseBtn.disabled = !f?.ready;
      openBtn.disabled = !ctx.files.available;
      if (!f) {
        ctx.area.setTitle('');
        const fresh = newRows();
        const recent = ctx.files.folders();
        const box = el('div', 'ol-recent');
        if (recent.length) {
          box.append(el('div', 'ol-recent-h', 'Recent'));
          for (const r of recent.slice(0, 6)) {
            const b = button('ol-link', '', r.ready ? `Open ${r.name}` : `Open ${r.name} (asks for access again)`, () => (r.ready ? show(r.id) : reopen(r.id)));
            b.textContent = r.name;
            box.append(b);
          }
        }
        const unsavedNote = fresh.length ? [`${fresh.length === 1 ? '1 Document is' : `${fresh.length} Documents are`} not saved yet: Save (Ctrl+S) asks for a folder to keep them in.`] : [];
        return ctx.files.available
          ? empty('No folder is open. A folder is the Project: its Documents are saved in it as files.', ...unsavedNote, button('ol-btn', 'Open Folder…', 'Open Folder…', () => openFolder()), ...(recent.length ? [box] : []))
          : empty('Opening folders needs Chrome or Edge, or the desktop app on Windows.', ...(recent.length ? [box] : []));
      }
      if (!f.ready) return empty(`“${f.name}” was open last time. The browser asks before it can be read again.`, button('ol-btn', `Open ${f.name}`, `Allow access to ${f.name}`, () => reopen(f.id)));
      const d = data();
      if (!d) return empty('Reading…');
      list = rows(d, expanded);
      if (!d.items['']?.children) return empty('Reading…');
      const fresh = newRows();
      if (!list.length && !fresh.length) return empty('This folder is empty.');
      const sel = new Set(selection().items), act = selection().active;
      const current = ctx.data.active();
      const frag = document.createDocumentFragment();
      // Documents with no file yet: Save puts them in the top folder.
      for (const n of fresh) {
        const row = el('div', `ol-row new doc${n.id === current ? ' current' : ''}`);
        row.dataset.doc = n.id;
        row.setAttribute('role', 'treeitem');
        row.style.paddingLeft = '4px';
        const name = el('span', 'ol-name');
        name.textContent = n.name;
        row.append(el('span', 'ol-tw'), el('span', 'ol-ic doc', svg(ICON.doc, 15)), name, el('span', 'ol-note', 'not saved yet'));
        row.title = `${n.name}: a new Document. Save (Ctrl+S) writes it to this folder.`;
        frag.append(row);
      }
      if (fresh.length && list.length) frag.append(el('div', 'ol-sep'));
      for (const r of list) {
        const row = el('div', `ol-row${sel.has(r.path) ? ' sel' : ''}${r.path === act ? ' active' : ''}`);
        row.dataset.path = r.path;
        row.setAttribute('role', 'treeitem');
        row.setAttribute('aria-level', String(r.depth + 1));
        row.setAttribute('aria-selected', String(sel.has(r.path)));
        if (r.kind === 'folder') row.setAttribute('aria-expanded', String(r.expanded));
        row.style.paddingLeft = `${4 + r.depth * 12}px`;
        for (let g = 0; g < r.depth; g++) {
          const guide = el('span', 'ol-guide');
          guide.style.left = `${12 + g * 12}px`;
          row.append(guide);
        }
        const owner = r.kind === 'file' ? ctx.project.docAt(r.path) : undefined;
        if (owner) row.classList.add('doc');
        if (owner && owner === current) row.classList.add('current');
        const tw = el('span', 'ol-tw', r.kind === 'folder' ? svg(r.expanded ? ICON.chev : ICON.chevr, 12) : '');
        const ic = el('span', `ol-ic${r.kind === 'folder' ? ' dir' : owner ? ' doc' : ''}`, svg(r.kind === 'folder' ? (r.expanded ? ICON.folderOpen : ICON.folder) : owner ? ICON.doc : ICON.file, 15));
        const tint = r.kind === 'file' && !owner && TINT[extOf(r.name)];
        if (tint) ic.style.color = tint;
        const name = el('span', 'ol-name');
        name.textContent = r.name;
        row.append(tw, ic, name);
        if (owner) {
          row.title = `${r.path}: the Document “${ctx.data.info(owner)?.name}”${ctx.project.unsaved(owner) ? ', with unsaved changes' : ''}`;
          if (ctx.project.unsaved(owner)) row.append(el('span', 'ol-dot', '●'));
        }
        frag.append(row);
      }
      tree.replaceChildren(frag);
      tree.querySelector('.ol-row.active')?.scrollIntoView({ block: 'nearest' });
    }

    tree.addEventListener('click', e => {
      const row = (e.target as Element).closest<HTMLElement>('.ol-row');
      if (!row) return;
      if (row.dataset.doc) return ctx.data.setActive(row.dataset.doc);
      const path = row.dataset.path!;
      pick(path, e);
      // A plain click on a folder also opens or closes it, as in VS Code.
      if (!e.shiftKey && !e.ctrlKey && !e.metaKey && list.find(r => r.path === path)?.kind === 'folder') void toggle(path);
    });
    tree.addEventListener('keydown', e => {
      if (e.altKey) return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
        e.preventDefault();
        if (doc) ctx.data.select(doc, list.map(r => r.path), selection().active);
        return;
      }
      const m = keyMove(list, selection().active, e.key);
      if (!m) return;
      e.preventDefault();
      if (m.select) pick(m.select, { shiftKey: e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'Home' || e.key === 'End') });
      if (m.toggle) void toggle(m.toggle);
    });

    // Coming back to the window may mean files changed: read the open folders again.
    const onFocus = () => void refresh();
    const self = { run: (c: 'refresh' | 'collapse') => (c === 'refresh' ? refresh() : collapseAll()) };

    let stop = () => {};
    return {
      mount(r) {
        if (!styled) {
          styled = true;
          document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
        }
        root.append(tree);
        r.main.append(root);
        r.header?.append(modeBtn, el('span', 'ol-gap'), openBtn, refreshBtn, collapseBtn);
        live.push(self);
        const offs = [
          ctx.project.onChange(followProject),
          ctx.data.onChange(e => e.type === 'active' && draw()),
          ctx.data.onChange(e => {
            if ((e.type === 'data' || e.type === 'selection') && e.doc === doc) {
              draw();
              if (e.type === 'selection') void statActive();
            }
          }),
          // The Hidden Files Preference changed: list the folders again without them.
          ctx.settings.onChange(k => k === 'outliner.exclude' && void refresh()),
        ];
        window.addEventListener('focus', onFocus);
        stop = () => {
          offs.forEach(f => f());
          window.removeEventListener('focus', onFocus);
          live.splice(live.indexOf(self), 1);
        };
        folder = ctx.project.folder()?.id;
        placed = ctx.data.documents().map(x => `${x.id}=${ctx.project.pathOf(x.id) ?? ''}`).join('|');
        if (folder && info()?.ready) show(folder);
        else draw();
      },
      activate() {
        live.unshift(...live.splice(live.indexOf(self), 1));
      },
      getState: () => ({ mode: 'files', expanded: [...expanded] }),
      dispose: () => stop(),
    };
  },
};

/** The Hidden Files Preference as a list of names. */
export const hiddenNames = (text: string) => text.split(',').map(n => n.trim()).filter(Boolean);

// ---- The Plugin (plugin.json declares the rest) ----

export const editors = [outlinerEditor];
export const documentKinds = [folderKind];

/**
 * Commands for the Outliner focused last (`when: open.outliner`). They change no data, so they make no Undo steps.
 * Opening a folder is the app's File › Open Folder… (`project.open`).
 */
export function activate(ctx: PluginContext) {
  for (const [id, c] of [['outliner.refresh', 'refresh'], ['outliner.collapseAll', 'collapse']] as const) ctx.commands.register({ id, run: () => live[0]?.run(c) });
}
