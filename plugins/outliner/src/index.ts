/**
 * The Outliner: a tree of what is in the app, like Blender's Outliner. Its Display mode says what the tree is
 * of. **Documents** (the default) lists every open Document and, under each, its Items as its kind lists them
 * (`ctx.data.items`): click one to select it everywhere, press Enter to show its Document in an editor, double-click a
 * Document to rename it, right-click for New, Duplicate and Delete. **Files** shows the Project's folder on disk (ctx.project), drawn like the explorer in VS Code.
 * Files that hold the app's Documents are marked, with a dot while they have unsaved changes, and clicking one
 * makes its Document the active one (a double-click or Enter also shows it in an editor); Documents not saved yet are listed above the files. The listing is a Document
 * (kind `files.folder`) whose Items are the files, so the Selection is shared and Properties describes the
 * selected file. The Outliner keeps only its view: which mode, and which folders are expanded.
 */
import type { DocumentKind, EditorType, FolderInfo, MenuItemSpec, PluginContext } from '@chimerikal/plugin-api';
import { asFolder, baseName, describe, emptyFolder, extOf, keyMove, loadedFolders, rangeBetween, rows, withListing, type FolderData, type Row } from './tree';
import { ROW, createRowList, places, type RowLook } from './rowlist';
import { docKey, docKeyMove, docRows, itemRange, type DocRow } from './docs';

export const FOLDER_KIND = 'files.folder';

type Mode = 'documents' | 'files';
export interface OutlinerState {
  /** The Display mode the user picked. (`mode` was written before there was a choice, so it is not read.) */
  display?: Mode;
  /** No longer used: the Outliner shows the Project's folder. Kept so old saved state still reads. */
  folder?: string;
  /** Files mode: the open folders. */
  expanded?: string[];
  /** Documents mode: the open Items, and the Documents closed by hand. */
  open?: string[];
  closed?: string[];
}

/** Display modes: one Editor type, several trees, as in Blender. Workspaces and others can join the same way. */
const MODES: { id: Mode; label: string; detail: string }[] = [
  { id: 'documents', label: 'Documents', detail: 'Every open Document and its Items' },
  { id: 'files', label: 'Files', detail: 'The Project’s folder on disk' },
];

const svg = (d: string, size = 16) => `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  chev: '<path d="M4 6l4 4 4-4"/>',
  chevr: '<path d="M6 4l4 4-4 4"/>',
  folder: '<path d="M1.5 4.2V12.5h13V5.7H7.6L6 4.2z"/>',
  folderOpen: '<path d="M1.5 12.5V4.2H6l1.6 1.5h5.4v1.6"/><path d="M1.5 12.5l1.8-5h11.2l-1.8 5z"/>',
  file: '<path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 1.8V5.2h3.4"/>',
  open: '<path d="M1.5 12.5V4.2H6l1.6 1.5h6.9v6.8z"/><path d="M8 7.6v3.6M6.2 9.4h3.6"/>',
  doc: '<path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 1.8V5.2h3.4"/><path d="M6.2 8.5h4M6.2 11h4"/>',
  item: '<path d="M8 3.5l4.5 4.5L8 12.5 3.5 8z"/>',
  group: '<rect x="3" y="3" width="10" height="10" rx="2"/><path d="M6 6.5h4M6 9.5h4"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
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
.ol-tree { flex: 1; min-height: 0; overflow: auto; overflow-anchor: none; contain: strict; outline: 0; position: relative; }
.ol-rows { box-sizing: border-box; }
.ol-row { position: relative; box-sizing: border-box; height: ${ROW}px; display: flex; align-items: center; gap: 4px; padding-right: 8px; white-space: nowrap; cursor: default; }
.ol-row:hover { background: var(--hover-bg); }
.ol-row.sel { background: color-mix(in srgb, var(--accent) 38%, var(--area-bg)); }
.ol-tree:focus-visible .ol-row.active { outline: 1px solid var(--accent); outline-offset: -1px; }
.ol-tw { width: 16px; flex: none; display: grid; place-items: center; color: var(--text-dim); }
.ol-ic { flex: none; display: grid; place-items: center; color: var(--text-dim); }
.ol-ic.dir { color: #c9a26b; }
.ol-name { overflow: hidden; text-overflow: ellipsis; }
.ol-guide { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--border); }
.ol-tree:hover .ol-guide { background: var(--text-faint); }
.ol-empty { padding: 16px 14px; color: var(--text-dim); display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
.ol-empty p { margin: 0; line-height: 1.45; }
.ol-recent { display: flex; flex-direction: column; gap: 2px; align-self: stretch; }
.ol-recent-h { color: var(--text-faint); font-size: 11px; text-transform: uppercase; letter-spacing: .04em; margin-top: 6px; }
.ol-link { text-align: left; padding: 3px 6px; border-radius: 4px; color: var(--accent) !important; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ol-link:hover { background: var(--hover-bg) !important; }
.ol-btn { height: 24px; padding: 0 12px; border-radius: 4px; background: var(--accent) !important; color: var(--on-accent) !important; font-weight: 600; }
.ol-btn:hover { filter: brightness(1.1); }
.ol-mode { display: flex; align-items: center; gap: 5px; height: 22px; padding: 0 6px 0 8px; border-radius: 4px; white-space: nowrap; background: var(--button-bg) !important; color: var(--text) !important; }
.ol-mode:hover { background: var(--button-hover) !important; }
.ol-mode .chev { color: var(--text-dim); font-size: 10px; }
.ol-hbtn { width: 22px; height: 22px; flex: none; display: grid; place-items: center; border-radius: 4px; color: var(--text-dim) !important; }
.ol-hbtn:not(:disabled):hover { background: var(--button-bg) !important; color: var(--text) !important; }
.ol-hbtn:disabled { opacity: .35; }
.ol-gap { flex: 1; }
.ol-ic.doc { color: var(--accent); }
.ol-row.doc .ol-name { color: var(--text); }
.ol-row.new .ol-name { font-style: italic; }
.ol-row.current { background: color-mix(in srgb, var(--accent) 16%, var(--area-bg)); }
.ol-row.current.sel { background: color-mix(in srgb, var(--accent) 38%, var(--area-bg)); }
.ol-dot { color: var(--warn); font-size: 9px; margin-left: 4px; flex: none; }
.ol-note { color: var(--text-faint); margin-left: 6px; flex: none; }
.ol-row.after-new::before { content: ''; position: absolute; top: 0; left: 8px; right: 8px; height: 1px; background: var(--border); }
.ol-row.dr .ol-name { font-weight: 600; color: var(--text); }
.ol-ic.it { color: var(--text-dim); }
.ol-ic.grp { color: #c9a26b; }
.ol-rename { flex: 1; min-width: 40px; height: 18px; padding: 0 4px; border: 1px solid var(--accent); border-radius: 3px; background: var(--field-bg); color: var(--text); font: inherit; outline: none; }
.ol-hbtn[hidden] { display: none; }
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
    let mode: Mode = initial?.display === 'files' ? 'files' : 'documents';
    let folder: string | undefined;
    let doc: string | undefined;
    const expanded = new Set(initial?.expanded ?? []);
    // ---- Documents mode ----
    const opened = new Set(initial?.open ?? []);
    const closed = new Set(initial?.closed ?? []);
    let docList: DocRow[] = [];
    /** The row the keys move from. */
    let cursor: string | undefined;
    let itemAnchor: string | undefined;
    let renaming: string | undefined;
    /** The row the keys move from when the rows were last drawn: only a new one is scrolled to. */
    let revealed: string | undefined;
    let list: Row[] = [];
    let anchor: string | undefined;
    let busy = false;

    /** `html` is our own: icons and fixed words. A name goes in as text. */
    const icons = new Map<string, HTMLTemplateElement>();
    const el = (tag: string, cls: string, html = '') => {
      const e = document.createElement(tag);
      e.className = cls;
      if (html) {
        // Every row has the same few icons: reading them as text each time is most of the work of a row.
        let made = icons.get(html);
        if (!made) {
          made = document.createElement('template');
          made.innerHTML = html;
          icons.set(html, made);
        }
        e.append(made.content.cloneNode(true));
      }
      return e;
    };
    const root = el('div', 'ol-root');
    const tree = el('div', 'ol-tree');
    tree.tabIndex = 0;
    tree.setAttribute('role', 'tree');
    tree.setAttribute('aria-multiselectable', 'true');
    const rowList = createRowList(tree);
    const button = (cls: string, html: string, title: string, run: () => unknown) => {
      const b = el('button', cls, html) as HTMLButtonElement;
      b.type = 'button';
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', () => void run());
      return b;
    };
    const modeBtn = button('ol-mode', '', 'Display mode: what the Outliner shows', () =>
      ctx.menu.open(modeBtn, [{ header: 'Display mode' }, ...MODES.map(m => ({ label: m.label, detail: m.detail, checked: m.id === mode, run: () => setMode(m.id) }))]),
    );
    const newBtn = button('ol-hbtn', svg(ICON.plus), 'New Document', () => newMenu(newBtn));
    const openBtn = button('ol-hbtn', svg(ICON.open), 'Open Folder… (Ctrl+O): the folder the Documents are saved in', () => openFolder());
    const refreshBtn = button('ol-hbtn', svg(ICON.refresh), 'Refresh', () => refresh());
    const collapseBtn = button('ol-hbtn', svg(ICON.collapse), 'Collapse Folders', () => collapseAll());

    const info = (): FolderInfo | undefined => ctx.files.folders().find(f => f.id === folder);
    const data = (): FolderData | undefined => (doc ? asFolder(ctx.data.get(doc)) : undefined);
    const report = (e: unknown) => ctx.notify(e instanceof Error ? e.message : String(e), { kind: 'error', area: true });
    /** Draw once after a burst of changes. */
    let queued = false;
    const later = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        draw();
      });
    };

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
      if (mode === 'documents') {
        opened.clear();
        for (const d of docs()) closed.add(docKey(d.id));
      } else expanded.clear();
      draw();
    }
    /** Opening a folder opens it as the Project; the Project's change brings the Outliner to it. */
    const openFolder = () => ctx.project.open().catch(report);
    const reopen = (id: string) => ctx.project.open(id).catch(report);
    /** Where the Project's Documents are: when that changes (a save, a rename), the folder is read again. */
    let placed = '';
    function followProject() {
      if (mode !== 'files') return later();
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
      } else later();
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
    /** Show rows, and the one the keys move from if it is another than before. */
    function showRows(depths: number[], active: number, key: string | undefined, at: (i: number, among: { at: number; of: number }) => RowLook<any>) {
      const among = places(depths);
      rowList.draw(depths.length, i => at(i, among[i]!));
      if (key === revealed) return;
      revealed = key;
      rowList.reveal(active);
    }
    /** What both modes' rows have: how deep it is, and its place among the others there. */
    function treeRow(cls: string, o: { depth: number; among: { at: number; of: number }; sel?: boolean; open?: boolean }) {
      const row = el('div', `ol-row${cls}`);
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-level', String(o.depth + 1));
      row.setAttribute('aria-posinset', String(o.among.at));
      row.setAttribute('aria-setsize', String(o.among.of));
      if (o.sel !== undefined) row.setAttribute('aria-selected', String(o.sel));
      if (o.open !== undefined) row.setAttribute('aria-expanded', String(o.open));
      row.style.paddingLeft = `${4 + o.depth * 12}px`;
      for (let g = 0; g < o.depth; g++) {
        const guide = el('span', 'ol-guide');
        guide.style.left = `${12 + g * 12}px`;
        row.append(guide);
      }
      return row;
    }
    /** A part of a row that says something: always as text, since it may come from a file. */
    const words = (cls: string, text: string) => Object.assign(el('span', cls), { textContent: text });
    function draw() {
      modeBtn.innerHTML = `<span>${MODES.find(m => m.id === mode)!.label}</span><span class="chev">▾</span>`;
      newBtn.hidden = mode !== 'documents';
      openBtn.hidden = refreshBtn.hidden = mode !== 'files';
      if (mode === 'documents') return drawDocs();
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
      // A row is made from its look alone, so one whose look is the same need not be made again.
      type Among = { at: number; of: number };
      // Documents with no file yet: Save puts them in the top folder.
      const newRow = (n: (typeof fresh)[number], among: Among) => ({
        key: `new:${n.id}`,
        look: { doc: n.id, name: n.name, current: n.id === current, among },
        make: (o: { doc: string; name: string; current: boolean; among: Among }) => {
          const row = treeRow(` new doc${o.current ? ' current' : ''}`, { depth: 0, among: o.among });
          row.dataset.doc = o.doc;
          row.append(el('span', 'ol-tw'), el('span', 'ol-ic doc', svg(ICON.doc, 15)), words('ol-name', o.name), words('ol-note', 'not saved yet'));
          row.title = `${o.name}: a new Document. Save (Ctrl+S) writes it to this folder.`;
          return row;
        },
      });
      const fileLook = (r: Row, among: Among) => {
        const owner = r.kind === 'file' ? ctx.project.docAt(r.path) : undefined;
        return {
          ...r, among, sel: sel.has(r.path), active: r.path === act, afterNew: fresh.length > 0 && r === list[0],
          ...(owner ? { owner: { name: ctx.data.info(owner)?.name, unsaved: ctx.project.unsaved(owner), current: owner === current } } : {}),
        };
      };
      const fileRow = (r: Row, among: Among) => ({
        key: `file:${r.path}`,
        look: fileLook(r, among),
        make: (o: ReturnType<typeof fileLook>) => {
          const dir = o.kind === 'folder', owner = o.owner;
          const row = treeRow(`${o.afterNew ? ' after-new' : ''}${o.sel ? ' sel' : ''}${o.active ? ' active' : ''}${owner ? ' doc' : ''}${owner?.current ? ' current' : ''}`, { depth: o.depth, among: o.among, sel: o.sel, ...(dir ? { open: o.expanded } : {}) });
          row.dataset.path = o.path;
          const ic = el('span', `ol-ic${dir ? ' dir' : owner ? ' doc' : ''}`, svg(dir ? (o.expanded ? ICON.folderOpen : ICON.folder) : owner ? ICON.doc : ICON.file, 15));
          const tint = !dir && !owner && TINT[extOf(o.name)];
          if (tint) ic.style.color = tint;
          row.append(el('span', 'ol-tw', dir ? svg(o.expanded ? ICON.chev : ICON.chevr, 12) : ''), ic, words('ol-name', o.name));
          if (owner) {
            row.title = `${o.path}: the Document “${owner.name}”${owner.unsaved ? ', with unsaved changes' : ''}`;
            if (owner.unsaved) row.append(words('ol-dot', '●'));
          }
          return row;
        },
      });
      const here = list.findIndex(r => r.path === act);
      showRows([...fresh.map(() => 0), ...list.map(r => r.depth)], here < 0 ? here : here + fresh.length, act, (i, among) => (i < fresh.length ? newRow(fresh[i]!, among) : fileRow(list[i - fresh.length]!, among)));
    }

    // ---- Documents mode ----
    const docs = () => ctx.data.documents().filter(d => d.kind !== FOLDER_KIND);
    function setMode(m: Mode) {
      if (m === mode) return;
      mode = m;
      if (mode === 'files') {
        folder = ctx.project.folder()?.id;
        if (folder && info()?.ready) return show(folder);
      } else {
        ctx.area.setTitle('');
        ctx.data.show(ctx.data.active());
      }
      draw();
    }
    /** New Document: an empty one of each kind, then the templates, with their kind beside them. */
    const newItems = (): MenuItemSpec[] => {
      const kinds = ctx.data.kinds().filter(k => !k.transient);
      const templates = kinds.flatMap(k => k.templates.map(t => ({ label: t.title, detail: k.title, run: () => void ctx.commands.run('data.new', { template: t.id, show: true }) })));
      return [
        { header: 'New Document' },
        ...kinds.map(k => ({ label: k.title, detail: k.extension ?? '', run: () => void ctx.commands.run('data.new', { kind: k.id, show: true }) })),
        ...(templates.length ? ['separator' as const, { header: 'New from template' }, ...templates] : []),
        ...(kinds.some(k => k.formats.some(f => f.import)) ? ['separator' as const, { label: 'Import…', run: () => void ctx.commands.run('data.import') }] : []),
      ];
    };
    const newMenu = (anchor: HTMLElement | { x: number; y: number }) => ctx.menu.open(anchor, newItems());
    function toggleRow(key: string) {
      const r = docList.find(x => x.key === key);
      if (!r?.hasChildren) return;
      // A Document is open unless closed by hand; an Item is closed unless opened.
      const set = r.item === undefined ? closed : opened;
      const add = r.item === undefined ? r.expanded : !r.expanded;
      if (add) set.add(key);
      else set.delete(key);
      draw();
    }
    /** Click a Document or an Item: its Document becomes the active one, and the Item is selected everywhere. */
    function pickRow(key: string, e?: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }) {
      const r = docList.find(x => x.key === key);
      if (!r) return;
      cursor = key;
      ctx.data.show(r.doc);
      ctx.data.setActive(r.doc);
      if (r.item === undefined) return later();
      const sel = ctx.data.selection(r.doc);
      if (e?.shiftKey) ctx.data.select(r.doc, itemRange(docList, r.doc, itemAnchor ?? sel.active, r.item), r.item);
      else if (e?.ctrlKey || e?.metaKey) {
        itemAnchor = r.item;
        ctx.data.select(r.doc, sel.items.includes(r.item) ? sel.items.filter(x => x !== r.item) : [...sel.items, r.item], r.item);
      } else {
        itemAnchor = r.item;
        ctx.data.select(r.doc, [r.item]);
      }
    }
    /** Put a Document in an editor of its kind: the host picks which, and says so if there is none. */
    const showIn = (d: string) => void ctx.commands.run('data.show', { doc: d });
    function docMenu(at: { x: number; y: number }, d?: string) {
      const info = d ? ctx.data.info(d) : undefined;
      const name = info?.name;
      const formats = ctx.data.kinds().find(k => k.id === info?.kind)?.formats.filter(f => f.export) ?? [];
      ctx.menu.open(at, [
        ...(d
          ? [
              { header: name ?? 'Document' },
              { label: 'Show in Editor', detail: 'Enter', run: () => showIn(d) },
              { label: 'Rename', detail: 'F2', run: () => startRename(d) },
              { label: 'Duplicate', run: () => void ctx.commands.run('data.duplicate', { doc: d, show: true }) },
              ...formats.map(f => ({ label: `Export as ${f.title}…`, run: () => void ctx.commands.run('data.export', { doc: d, format: f.id }) })),
              { label: 'Delete', detail: 'Delete', run: () => void ctx.commands.run('data.delete', { doc: d }) },
              'separator' as const,
            ]
          : []),
        ...newItems(),
      ]);
    }
    function startRename(d: string) {
      renaming = d;
      draw();
      rowList.reveal(docList.findIndex(r => r.key === docKey(d)));
      const input = tree.querySelector<HTMLInputElement>('.ol-rename');
      input?.focus({ preventScroll: true });
      input?.select();
    }
    function drawDocs() {
      ctx.area.setTitle('');
      refreshBtn.disabled = true;
      collapseBtn.disabled = !docs().length;
      const list = docs();
      if (!list.length) {
        return empty('No Documents are open.', button('ol-btn', 'New Document…', 'New Document', () => newMenu(tree.querySelector('.ol-btn') as HTMLElement)));
      }
      const titles = new Map(ctx.data.kinds().map(k => [k.id, k.title]));
      docList = docRows(list, d => ctx.data.items(d), opened, closed, k => titles.get(k) ?? k);
      const current = ctx.data.active();
      const look = (r: DocRow, among: { at: number; of: number }) => {
        const isDoc = r.item === undefined;
        const { key, doc, name, note, depth, hasChildren, expanded } = r;
        const base = { key, doc, note, depth, hasChildren, expanded, isDoc, among, active: key === cursor };
        if (!isDoc) return { ...base, name, sel: ctx.data.selection(doc).items.includes(r.item!) };
        // The field for a new name stays as it is, whatever changes meanwhile.
        if (renaming === doc) return { ...base, name: '', renaming: true };
        return { ...base, name, current: doc === current, saved: ctx.project.pathOf(doc), unsaved: ctx.project.unsaved(doc) };
      };
      type Look = { sel?: boolean; current?: boolean; renaming?: boolean; saved?: string; unsaved?: boolean } & ReturnType<typeof look>;
      showRows(docList.map(r => r.depth), docList.findIndex(r => r.key === cursor), cursor, (i, among) => ({ key: docList[i]!.key, look: look(docList[i]!, among), make: (o: Look) => docRow(o) }));

      function docRow(o: Look) {
        const row = treeRow(`${o.isDoc ? ' dr doc' : ''}${o.sel ? ' sel' : ''}${o.active ? ' active' : ''}${o.current ? ' current' : ''}`, { depth: o.depth, among: o.among, ...(o.isDoc ? {} : { sel: !!o.sel }), ...(o.hasChildren ? { open: o.expanded } : {}) });
        row.dataset.key = o.key;
        const tw = el('span', 'ol-tw', o.hasChildren ? svg(o.expanded ? ICON.chev : ICON.chevr, 12) : '');
        tw.dataset.twisty = '1';
        row.append(tw, o.isDoc ? el('span', 'ol-ic doc', svg(ICON.doc, 15)) : el('span', `ol-ic ${o.hasChildren ? 'grp' : 'it'}`, svg(o.hasChildren ? ICON.group : ICON.item, o.hasChildren ? 14 : 12)));
        if (o.renaming) {
          row.append(nameField(o.doc));
          return row;
        }
        row.append(words('ol-name', o.name));
        if (o.note) row.append(words('ol-note', o.note));
        if (o.isDoc) {
          row.title = `${o.name}: a ${o.note} Document${o.saved ? `, saved as ${o.saved}` : ', not saved in a folder yet'}. Enter shows it in an editor, double-click renames it, right-click for more.`;
          if (o.unsaved) row.append(words('ol-dot', '●'));
        }
        return row;
      }
    }
    /** The field a Document's new name is typed in. */
    function nameField(d: string) {
      const input = el('input', 'ol-rename') as HTMLInputElement;
      const was = ctx.data.info(d)?.name ?? '';
      input.value = was;
      input.setAttribute('aria-label', 'Name');
      const done = (ok: boolean, stay = true) => {
        if (renaming !== d) return;
        renaming = undefined;
        const name = input.value.trim();
        if (ok && name && name !== was && ctx.data.info(d)) ctx.commands.run('data.rename', { doc: d, name });
        draw();
        if (stay) tree.focus({ preventScroll: true });
      };
      input.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter') done(true);
        if (e.key === 'Escape') done(false);
      });
      // Not at once: the rows may be changing, with this one scrolled out of sight.
      input.addEventListener('blur', () => queueMicrotask(() => input !== input.ownerDocument.activeElement && done(true, false)));
      return input;
    }

    tree.addEventListener('contextmenu', e => {
      if (mode !== 'documents') return;
      e.preventDefault();
      const key = (e.target as Element).closest<HTMLElement>('.ol-row')?.dataset.key;
      const r = docList.find(x => x.key === key);
      if (r) pickRow(r.key);
      docMenu({ x: e.clientX, y: e.clientY }, r?.doc);
    });

    tree.addEventListener('click', e => {
      if (mode === 'documents') {
        const row = (e.target as Element).closest<HTMLElement>('.ol-row');
        if (!row?.dataset.key || renaming) return;
        if ((e.target as Element).closest('[data-twisty]')) return toggleRow(row.dataset.key);
        // A double-click on a Document renames it (the first click redrew the row, so no dblclick comes).
        const r = docList.find(x => x.key === row.dataset.key);
        if (e.detail === 2 && r && r.item === undefined) return startRename(r.doc);
        return pickRow(row.dataset.key, e);
      }
      const row = (e.target as Element).closest<HTMLElement>('.ol-row');
      if (!row) return;
      const path = row.dataset.path!;
      // A double-click on a Document shows it: the first click redrew the row, so no dblclick comes.
      const owner = row.dataset.doc ?? ctx.project.docAt(path);
      if (e.detail === 2 && owner) return showIn(owner);
      if (row.dataset.doc) return ctx.data.setActive(row.dataset.doc);
      pick(path, e);
      // A plain click on a folder also opens or closes it, as in VS Code.
      if (!e.shiftKey && !e.ctrlKey && !e.metaKey && list.find(r => r.path === path)?.kind === 'folder') void toggle(path);
    });
    tree.addEventListener('keydown', e => {
      if (e.altKey) return;
      if (mode === 'documents') {
        const r = docList.find(x => x.key === cursor);
        if ((e.key === 'Delete' || e.key === 'Backspace') && r?.item === undefined && r) {
          e.preventDefault();
          return void ctx.commands.run('data.delete', { doc: r.doc });
        }
        if (e.key === 'F2' && r?.item === undefined && r) {
          e.preventDefault();
          return startRename(r.doc);
        }
        const m = docKeyMove(docList, cursor, e.key);
        if (!m) return;
        e.preventDefault();
        if (m.select) pickRow(m.select, { shiftKey: e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') });
        if (m.toggle) toggleRow(m.toggle);
        if (m.show) showIn(m.show);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
        e.preventDefault();
        if (doc) ctx.data.select(doc, list.map(r => r.path), selection().active);
        return;
      }
      const owner = e.key === 'Enter' && ctx.project.docAt(selection().active ?? '');
      if (owner) {
        e.preventDefault();
        return showIn(owner);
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
        r.header?.append(modeBtn, el('span', 'ol-gap'), newBtn, openBtn, refreshBtn, collapseBtn);
        live.push(self);
        const offs = [
          ctx.project.onChange(followProject),
          ctx.data.onChange(e => (e.type === 'active' || (mode === 'documents' && (e.type === 'documents' || e.type === 'data' || e.type === 'selection'))) && later()),
          ctx.data.onChange(e => {
            if (mode === 'files' && (e.type === 'data' || e.type === 'selection') && e.doc === doc) {
              later();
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
        if (mode === 'files' && folder && info()?.ready) show(folder);
        else draw();
      },
      resize: ({ h }) => rowList.resize(h),
      activate() {
        live.unshift(...live.splice(live.indexOf(self), 1));
      },
      getState: () => ({ display: mode, expanded: [...expanded], open: [...opened], closed: [...closed] }),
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
