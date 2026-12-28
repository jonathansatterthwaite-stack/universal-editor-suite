/**
 * The Outliner: one tree of what is in the app. It is the Project's folder (ctx.project), drawn like the explorer in VS
 * Code, with each open Document in its place and, under it, its Items as its kind lists them (`ctx.data.items`), like
 * Blender's Outliner. With no folder open it is just the Documents. It follows the Document being worked in: that one
 * is opened and scrolled to, and nothing else moves.
 *
 * Folders and files are made, renamed, moved and deleted here with the app's own Commands (`project.*`), which the disk
 * follows at the next Save. Until then a row says what will happen to it.
 *
 * The listing is a Document (kind `files.folder`) whose Items are the files, so Properties describes the one selected.
 * The Outliner keeps only its view: what is open, and which rows are picked.
 */
import type { DocumentKind, EditorType, FolderInfo, MenuItemSpec, PluginContext } from '@chimerikal/plugin-api';
import { asFolder, baseName, describe, emptyFolder, extOf, join, loadedFolders, parentOf, withListing, type FolderData } from './tree';
import { ROW, createRowList, places, type RowLook } from './rowlist';
import { busyFolders, canDrop, canRename, docKey, dropDir, hasPlace, pathKey, rowRange, treeKeyMove, treeRows, valueAt, type Row } from './rows';

export const FOLDER_KIND = 'files.folder';

export interface OutlinerState {
  /** The folders that are open, by path. */
  expanded?: string[];
  /** The Documents and Items that are open, and the Documents closed by hand: those stay closed when worked in. */
  open?: string[];
  closed?: string[];
}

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
.ol-hbtn { width: 22px; height: 22px; flex: none; display: grid; place-items: center; border-radius: 4px; color: var(--text-dim) !important; }
.ol-hbtn:not(:disabled):hover { background: var(--button-bg) !important; color: var(--text) !important; }
.ol-hbtn:disabled { opacity: .35; }
.ol-gap { flex: 1; }
.ol-ic.doc { color: var(--accent); }
.ol-row.doc .ol-name { color: var(--text); }
.ol-row.current { background: color-mix(in srgb, var(--accent) 16%, var(--area-bg)); }
.ol-row.current.sel { background: color-mix(in srgb, var(--accent) 38%, var(--area-bg)); }
.ol-dot { color: var(--warn); font-size: 9px; margin-left: 4px; flex: none; }
.ol-note { color: var(--text-faint); margin-left: 6px; flex: none; }
.ol-row.gone .ol-name { text-decoration: line-through; color: var(--text-faint); }
.ol-row.gone .ol-ic { opacity: .5; }
.ol-row.in .ol-dot { opacity: .5; }
.ol-row.drop { box-shadow: inset 0 0 0 1px var(--accent); background: color-mix(in srgb, var(--accent) 22%, var(--area-bg)); }
.ol-tree.drop { box-shadow: inset 0 0 0 1px var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--area-bg)); }
.ol-root.dragging, .ol-root.dragging * { cursor: grabbing !important; }
.ol-ghost { position: absolute; z-index: 5; pointer-events: none; max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 8px; border-radius: 4px; background: var(--accent); color: var(--on-accent); }
.ol-ghost.no { background: var(--button-bg); color: var(--text-dim); }
.ol-bar { flex: none; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-bottom: 1px solid var(--border); color: var(--text-dim); line-height: 1.35; }
.ol-bar .ol-btn { flex: none; }
.ol-row.dr .ol-name { font-weight: 600; color: var(--text); }
.ol-ic.it { color: var(--text-dim); }
.ol-ic.grp { color: #c9a26b; }
.ol-rename { flex: 1; min-width: 40px; height: 18px; padding: 0 4px; border: 1px solid var(--accent); border-radius: 3px; background: var(--field-bg); color: var(--text); font: inherit; outline: none; }
.ol-hbtn[hidden] { display: none; }
`;
let styled = false;

/** The open Outliners, focused last first: Commands without arguments act on the first. */
const live: { run(cmd: 'refresh' | 'collapse'): unknown; rename(path: string, name: string): void }[] = [];

export const folderKind: DocumentKind = {
  id: FOLDER_KIND,
  describe: (data, item) => describe(data, item),
  itemName: (_data, item) => baseName(item),
};

export const outlinerEditor: EditorType<OutlinerState> = {
  id: 'outliner',
  create(ctx, initial) {
    /** The Project's folder, and the Folder Document of its listing, once it can be read. */
    let folder: string | undefined;
    let doc: string | undefined;
    const open = new Set([...(initial?.expanded ?? []).map(pathKey), ...(initial?.open ?? [])]);
    const closed = new Set(initial?.closed ?? []);
    let list: Row[] = [];
    /** The row the keys move from, and where it was when last drawn. */
    let cursor: string | undefined;
    let cursorAt = -1;
    /** The Document whose Selection changed since the rows were drawn, not by a pick here. */
    let seek: string | undefined;
    let picking = false;
    /** Documents, folders and files picked to be moved or deleted. An Item that is picked is the Selection of its Document. */
    const picked = new Set<string>();
    /** Where Shift+click counts from. */
    let anchor: string | undefined;
    let renaming: string | undefined;
    /** The row the keys moved from when the rows were last drawn: only a new one is scrolled to. */
    let revealed: string | undefined;
    /** Rows being dragged, and the folder they would go in: undefined where they cannot. */
    let drag: { rows: Row[]; to?: string } | undefined;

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
    const bar = el('div', 'ol-bar');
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
    const newBtn = button('ol-hbtn', svg(ICON.plus), 'New Document or folder', () => ctx.menu.open(newBtn, newItems(here())));
    const openBtn = button('ol-hbtn', svg(ICON.open), 'Open Folder… (Ctrl+O): the folder the Documents are saved in', () => openFolder());
    const refreshBtn = button('ol-hbtn', svg(ICON.refresh), 'Refresh', () => refresh());
    const collapseBtn = button('ol-hbtn', svg(ICON.collapse), 'Collapse All', () => collapseAll());

    const info = (): FolderInfo | undefined => ctx.files.folders().find(f => f.id === folder);
    const ready = () => !!info()?.ready;
    const data = (): FolderData | undefined => (doc && ready() ? asFolder(ctx.data.get(doc)) : undefined);
    const docs = () => ctx.data.documents().filter(d => d.kind !== FOLDER_KIND);
    const report = (e: unknown) => ctx.notify(e instanceof Error ? e.message : String(e), { kind: 'error', area: true });
    const rowOf = (key: string | undefined) => list.find(r => r.key === key);
    const run = (id: string, args: object) => ctx.commands.call(id, args);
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

    // ---- The folder ----

    /** The Folder Document for `folder`: the one another Outliner made, or a new one. */
    function attach() {
      const f = info();
      if (!f) return;
      doc = ctx.data.documents().find(d => d.kind === FOLDER_KIND && asFolder(ctx.data.get(d.id))?.folder === f.id)?.id;
      doc ??= ctx.data.add({ kind: FOLDER_KIND, name: f.name }, emptyFolder(f.id, f.name) as never);
    }
    let reading: Promise<void> | undefined, again = false;
    /** Read every open folder again, and those that were read before. One reading at a time: another one waits for it. */
    function refresh(): Promise<void> {
      if (reading) {
        again = true;
        return reading;
      }
      return (reading = (async () => {
        do {
          again = false;
          await readAll().catch(report);
        } while (again);
        reading = undefined;
        draw();
      })());
    }
    async function readAll() {
      const start = data();
      if (!start || !doc) return;
      const exclude = hiddenNames(ctx.settings.get<string>('outliner.exclude'));
      const want = new Set(['', ...loadedFolders(start), ...[...open].flatMap(k => (k.startsWith('f:') ? [k.slice(2)] : []))]);
      // All at once, and put in from the top down: a folder that is gone takes what was in it along.
      const order = [...want].sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length);
      const read = await Promise.all(order.map(async path => [path, await ctx.project.list(path).catch(e => (path ? undefined : Promise.reject(e)))] as const));
      const now = data();
      if (!now || !doc || now.folder !== start.folder) return;
      let next = now;
      for (const [path, entries] of read) if (entries && next.items[path]?.kind === 'folder') next = withListing(next, path, entries, exclude);
      ctx.data.reload(doc, next as never);
      // Undo of a new or renamed one, for example: nothing is at that path any more.
      const { items, active } = ctx.data.selection(doc), there = items.filter(i => next.items[i]);
      if (there.length < items.length) ctx.data.select(doc, there, there.includes(active!) ? active : undefined);
    }
    const openFolder = () => ctx.project.open().catch(report);

    /** What `list` last said: another number means that the folder is to be read again. */
    let revision = -1;
    function followProject() {
      const f = ctx.project.folder();
      if (f?.id !== folder || (f?.ready && !doc)) {
        // The folders open in another Project mean nothing in this one.
        if (f?.id !== folder && folder) for (const k of [...open]) if (k.startsWith('f:')) open.delete(k);
        folder = f?.id;
        doc = undefined;
        if (f?.ready) attach();
        revision = ctx.project.revision();
        ctx.area.setTitle(f?.name ?? '');
        return void refresh();
      }
      const now = ctx.project.revision();
      if (now === revision) return later();
      revision = now;
      // Drawn once the folder was read: until then a deleted Document's file would look like any other.
      void refresh();
    }

    // ---- What is open ----

    function toggle(key: string) {
      const r = rowOf(key);
      if (!r?.hasChildren) return;
      if (r.expanded) {
        open.delete(key);
        if (r.kind === 'doc') closed.add(key);
      } else {
        open.add(key);
        closed.delete(key);
        if (r.kind === 'folder' && !data()?.items[r.path!]?.children) return void refresh();
      }
      draw();
    }
    function collapseAll() {
      open.clear();
      for (const d of docs()) closed.add(docKey(d.id));
      draw();
    }
    /** Another Document is worked in now: show it and what it holds, unless the user closed it here. */
    function follow(d: string | undefined) {
      const at = d && ctx.data.info(d);
      if (!at || at.kind === FOLDER_KIND || rowOf(cursor)?.doc === d) return;
      const key = docKey(d);
      if (!closed.has(key)) open.add(key);
      cursor = key;
      picked.clear();
      showDir(ctx.project.dirOf(d));
    }
    /** Open a folder and those it is in. */
    function showDir(dir: string) {
      let unread = false;
      for (let p = dir; p; p = parentOf(p)) {
        open.add(pathKey(p));
        unread ||= !data()?.items[p]?.children;
      }
      if (unread && ready()) void refresh();
      else later();
    }

    // ---- Picking ----

    type Keys = { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean };
    /** Click a row: an Item is selected everywhere, a Document becomes the active one, and Properties shows a file or folder. */
    function pick(key: string, e: Keys = {}) {
      const r = rowOf(key);
      if (!r) return;
      const add = !!(e.ctrlKey || e.metaKey);
      const from = e.shiftKey ? (anchor ?? cursor) : undefined;
      cursor = key;
      if (!e.shiftKey) anchor = key;
      if (r.doc) {
        ctx.data.show(r.doc);
        ctx.data.setActive(r.doc);
        // The Document itself, not what was selected in it: Properties shows what was clicked.
        if (r.item === undefined && !add && !e.shiftKey && ctx.data.selection(r.doc).items.length) ctx.data.select(r.doc, []);
      }
      if (r.item !== undefined) {
        picked.clear();
        const sel = ctx.data.selection(r.doc!).items;
        picking = true;
        ctx.data.select(r.doc!, e.shiftKey ? rowRange(list, from, key).map(x => x.item!) : add ? (sel.includes(r.item) ? sel.filter(x => x !== r.item) : [...sel, r.item]) : [r.item], r.item);
        picking = false;
        return later();
      }
      if (e.shiftKey) {
        picked.clear();
        for (const x of rowRange(list, from, key)) picked.add(x.key);
      } else if (add) {
        if (!picked.delete(key)) picked.add(key);
      } else {
        picked.clear();
        picked.add(key);
      }
      if (doc && !r.doc && r.path !== undefined) {
        ctx.data.show(doc);
        ctx.data.setActive(doc);
        ctx.data.select(doc, [...picked].flatMap(k => (k.startsWith('f:') ? [k.slice(2)] : [])), r.path);
        void statActive();
      }
      later();
    }
    /** Size and date are read when a file becomes the active Item, not for every file listed. */
    async function statActive() {
      const act = doc && ctx.data.selection(doc).active;
      const node = act ? data()?.items[act] : undefined;
      if (!act || node?.kind !== 'file' || node.size !== undefined || node.change === 'deleted') return;
      try {
        const st = await ctx.project.stat(act);
        const now = data();
        if (doc && now?.items[act]) ctx.data.reload(doc, { ...now, items: { ...now.items, [act]: { ...now.items[act]!, size: st.size, modified: st.modified, ...(st.type ? { type: st.type } : {}) } } } as never);
      } catch {
        // Gone since it was listed: the next refresh drops it.
      }
    }
    /** What a Command is for: every row picked, if this one is among them, else just this one. */
    const chosen = (r: Row | undefined) => (r && picked.has(r.key) ? list.filter(x => picked.has(x.key)) : r ? [r] : []).filter(hasPlace);
    /** The folder new things go in: the one the keys are at. */
    const here = () => (ready() ? dropDir(rowOf(cursor)) : '');

    // ---- Doing things ----

    /** Put a Document in an editor of its kind: the host picks which, and says so if there is none. */
    function openRow(r: Row) {
      if (r.doc) run('data.show', { doc: r.doc });
      else if (r.kind === 'file') r.change === 'deleted' ? ctx.notify(`“${r.name}” is deleted at the next Save. Undo brings it back.`, { area: true }) : run('project.openFile', { path: r.path });
    }
    const args = (rows: Row[]) => {
      const paths = rows.flatMap(r => (r.path ? [r.path] : [])), ids = rows.flatMap(r => (r.doc && !r.path ? [r.doc] : []));
      return { ...(paths.length ? { paths } : {}), ...(ids.length ? { docs: ids } : {}) };
    };
    function remove(rows: Row[]) {
      const [one] = rows;
      if (!one) return;
      picked.clear();
      // Its row says that it is deleted from now on: the keys stay there.
      const file = one.doc && (one.path ?? ctx.project.pathOf(one.doc));
      if (file && ready()) cursor = pathKey(file);
      if (rows.length === 1 && one.doc && !one.path) run('data.delete', { doc: one.doc });
      else run('project.delete', args(rows));
    }
    /** Close Documents. Their files stay in the tree, and the keys at the first of them. */
    function close(ids: string[]) {
      const file = ctx.project.looksAt(ids[0]!) ?? ctx.project.pathOf(ids[0]!);
      const at = () => {
        if (ctx.data.info(ids[0]!) || !file) return;
        cursor = pathKey(file);
        picked.clear();
        later();
      };
      const done = run('project.close', { docs: ids });
      // It asks first if changes would be lost.
      done instanceof Promise ? void done.then(at) : at();
    }
    function move(rows: Row[], to: string) {
      if (!canDrop(rows, to) || !run('project.move', { ...args(rows), to })) return;
      // What was open stays open where it is now. It is still open under its old name too, for Undo.
      for (const r of rows) if (r.path) moveOpen(r.path, join(to, r.name));
      showDir(to);
      keep(rows.map(r => (r.path && !r.doc ? pathKey(join(to, r.name)) : r.key)));
    }
    /** Pick things again where they are now, once the folder was read again. */
    function keep(keys: string[]) {
      cursor = anchor = keys[0];
      picked.clear();
      void refresh().then(() => {
        if (cursor !== keys[0]) return;
        if (rowOf(cursor)) pick(cursor!);
        for (const k of keys) if (rowOf(k)) picked.add(k);
        later();
      });
    }
    /** Rename a file or folder, and stay with it. */
    function renamePath(path: string, name: string) {
      if (!run('project.rename', { path, name })) return;
      const to = join(parentOf(path), name.trim()), shown = list.find(r => r.path === path && r.doc);
      moveOpen(path, to);
      keep([shown?.key ?? pathKey(to)]);
    }
    function moveOpen(from: string, to: string) {
      for (const k of [...open]) if (k === pathKey(from) || k.startsWith(`${pathKey(from)}/`)) open.add(pathKey(to + k.slice(pathKey(from).length)));
    }
    async function newFolder(dir: string) {
      const path = run('project.newFolder', { path: join(dir, 'New Folder') });
      if (typeof path !== 'string') return;
      cursor = pathKey(path);
      picked.clear();
      showDir(dir);
      await refresh();
      startRename(cursor);
    }
    /** New Document: an empty one of each kind, then the templates, with their kind beside them. */
    const newItems = (dir: string): MenuItemSpec[] => {
      const kinds = ctx.data.kinds().filter(k => !k.transient && !k.retired);
      const make = (a: object) => () => void run('data.new', { ...a, show: true, ...(dir ? { dir } : {}) });
      const templates = kinds.flatMap(k => k.templates.map(t => ({ label: t.title, detail: k.title, run: make({ template: t.id }) })));
      return [
        { header: dir ? `New in “${baseName(dir)}”` : 'New' },
        ...kinds.map(k => ({ label: k.title, detail: k.extension ?? '', run: make({ kind: k.id }) })),
        ...(ready() ? [{ label: 'Folder', run: () => void newFolder(dir) }] : []),
        ...(templates.length ? ['separator' as const, { header: 'New from template' }, ...templates] : []),
        ...(kinds.some(k => k.formats.some(f => f.import)) ? ['separator' as const, { label: 'Import…', run: () => void ctx.commands.run('data.import') }] : []),
      ];
    };
    const recent = () => ctx.project.recent().slice(0, 6);
    const folderItems = (): MenuItemSpec[] =>
      ctx.files.available
        ? ['separator', { label: 'Open Folder…', detail: 'Ctrl+O', run: () => void openFolder() }, ...(recent().length ? [{ header: 'Recent folders' }, ...recent().map(f => ({ label: f.name, run: () => void ctx.project.open(f.id).catch(report) }))] : [])]
        : [];
    /** The folders that rows can go to, of those the tree has read. */
    function moveMenu(at: { x: number; y: number }, rows: Row[]) {
      const all = Object.entries(data()?.items ?? {}).flatMap(([p, n]) => (p && n.kind === 'folder' && n.change !== 'deleted' ? [p] : []));
      const folders = ['', ...all.sort()].filter(p => canDrop(rows, p));
      ctx.menu.open(at, [{ header: 'Move to' }, ...folders.slice(0, 40).map(p => ({ label: p || 'The top folder', run: () => move(rows, p) })), ...(folders.length ? [] : [{ label: 'There is no other folder', disabled: true }])]);
    }
    /** The other kinds of Document a file can be opened as, such as a model as text. */
    const openAs = (path: string, now = ctx.project.opensAs(path)[0]): MenuItemSpec[] =>
      ctx.project.opensAs(path).flatMap(k => (k === now ? [] : [{ label: `Open as ${ctx.data.kinds().find(x => x.id === k)?.title ?? k}`, run: () => run('project.openFile', { path, as: k }) }]));
    /** Which editor files with this ending open in, from now on. */
    const typeMenu = (at: { x: number; y: number }, path: string, then?: () => unknown): MenuItemSpec[] => {
      const t = ctx.project.opensIn(path);
      if (!t || t.editors.length < 2) return [];
      return [{
        label: `Open ${t.ending} Files In…`,
        run: () => ctx.menu.open(at, [{ header: `Files that end in ${t.ending} open in` }, ...t.editors.map(e => ({ label: e.title, checked: e.id === t.editor, run: () => (e.id === t.editor || run('project.fileType', { ending: t.ending, editor: e.id }), void then?.()) }))]),
      }];
    };
    /** One for each editor that can show a kind of Document. The first is the one a double-click opens. */
    const showIn = (word: 'Open' | 'Show', kind: string | undefined, usual: () => unknown, go: (editor: string) => unknown): MenuItemSpec[] => {
      const all = ctx.data.kinds().find(k => k.id === kind)?.editors ?? [];
      if (!all.length) return [{ label: word === 'Open' ? 'Open' : 'Show in Editor', detail: 'Enter', run: () => void usual() }];
      return all.map((e, i) => ({ label: `${word} in ${e.title}`, ...(i ? {} : { detail: 'Enter' }), run: () => void (all.length > 1 ? go(e.id) : usual()) }));
    };
    function rowMenu(at: { x: number; y: number }, r: Row | undefined) {
      const rows = chosen(r);
      const placed: MenuItemSpec[] = [
        ...(ready() && rows.length ? [{ label: 'Move to Folder…', run: () => moveMenu(at, rows) }] : []),
        ...(rows.length ? [{ label: 'Delete', detail: 'Delete', run: () => remove(rows) }] : []),
      ];
      const closing = rows.flatMap(x => (x.doc && ctx.project.canClose(x.doc) ? [x.doc] : []));
      if (rows.length > 1) return ctx.menu.open(at, [{ header: `${rows.length} picked` }, ...(closing.length ? [{ label: 'Close', run: () => close(closing) }] : []), ...placed]);
      const make = ['separator' as const, ...newItems(r && ready() ? dropDir(r) : '')];
      if (!r) return ctx.menu.open(at, [...make.slice(1), ...folderItems()]);
      if (r.change === 'deleted') return ctx.menu.open(at, [{ header: r.name }, { label: 'Don’t Delete', detail: 'Or it goes at the next Save', run: () => run('project.keep', { path: r.path }) }, ...make]);
      if (!r.doc) return ctx.menu.open(at, [{ header: r.name }, ...(r.kind === 'file' ? [...showIn('Open', ctx.project.opensAs(r.path!)[0], () => openRow(r), editor => run('project.openFile', { path: r.path, editor })), ...openAs(r.path!), ...typeMenu(at, r.path!, () => openRow(r))] : []), { label: 'Rename', detail: 'F2', run: () => startRename(r.key) }, ...placed, ...make]);
      const file = r.path ?? (ready() ? ctx.project.pathOf(r.doc) : undefined);
      const d = r.doc, about = ctx.data.info(d), own = rowOf(docKey(d)), isDoc = r.item === undefined, edits = ctx.data.editMenu();
      const formats = ctx.data.kinds().find(k => k.id === about?.kind)?.formats.filter(f => f.export) ?? [];
      ctx.menu.open(at, [
        { header: about?.name ?? 'Document' },
        ...showIn('Show', about?.kind, () => run('data.show', { doc: d }), editor => run('data.show', { doc: d, editor })),
        ...(file && isDoc ? [...openAs(file, about?.kind), ...typeMenu(at, file)] : []),
        ...(ctx.project.canClose(d) ? [{ label: isDoc ? 'Close' : 'Close Document', run: () => close([d]) }] : []),
        ...(isDoc || !edits.length ? [] : ['separator' as const, ...edits, 'separator' as const]),
        ...(isDoc || !canRename(r) ? [] : [{ label: 'Rename', detail: 'F2', run: () => startRename(r.key) }]),
        // These are about the whole Document, and say so.
        { label: isDoc ? 'Rename' : 'Rename Document', detail: isDoc ? 'F2' : '', run: () => startRename(docKey(d)) },
        { label: isDoc ? 'Duplicate' : 'Duplicate Document', run: () => run('data.duplicate', { doc: d, show: true }) },
        ...formats.map(f => ({ label: `Export as ${f.title}…`, run: () => run('data.export', { doc: d, format: f.id }) })),
        ...(isDoc ? placed : own ? [{ label: 'Delete Document', run: () => remove([own]) }] : []),
        ...make,
      ]);
    }

    function startRename(key: string) {
      const at = list.findIndex(r => r.key === key);
      if (!canRename(list[at])) return;
      renaming = key;
      cursor = key;
      draw();
      rowList.reveal(at);
      const input = tree.querySelector<HTMLInputElement>('.ol-rename');
      input?.focus({ preventScroll: true });
      // The name and not its ending, which says what kind of file it is.
      const { kind, name } = list[at]!;
      const dot = kind === 'file' || (kind === 'doc' && /[^.\s]\.[a-z][a-z0-9]*$/i.test(name)) ? name.lastIndexOf('.') : 0;
      if (dot > 0) input?.setSelectionRange(0, dot);
      else input?.select();
    }
    /** The field a new name is typed in. */
    function nameField(r: { key: string; name: string; doc?: string; path?: string }) {
      const input = el('input', 'ol-rename') as HTMLInputElement;
      // The row of an Item may show more than its name, such as the value of a key.
      const at = rowOf(r.key)?.rename, own = at === undefined ? r.name : String(valueAt(ctx.data.get(r.doc!), at) ?? '');
      input.value = own;
      input.setAttribute('aria-label', 'Name');
      const done = (ok: boolean, stay = true) => {
        if (renaming !== r.key) return;
        renaming = undefined;
        const name = input.value.trim();
        if (ok && name && name !== own) {
          if (at !== undefined) ctx.data.set(r.doc!, at, name, `Rename “${own}”`);
          else if (r.path) renamePath(r.path, name);
          else if (r.doc) run('data.rename', { doc: r.doc, name });
        }
        later();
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

    // ---- Drawing ----

    function empty(...parts: (string | HTMLElement)[]) {
      const box = el('div', 'ol-empty');
      for (const p of parts) box.append(typeof p === 'string' ? Object.assign(document.createElement('p'), { textContent: p }) : p);
      tree.replaceChildren(box);
    }
    /** A part of a row that says something: always as text, since it may come from a file. */
    const words = (cls: string, text: string) => Object.assign(el('span', cls), { textContent: text });
    function nothing() {
      const make = button('ol-btn', 'New Document…', 'New Document', () => ctx.menu.open(make, newItems('')));
      if (ready()) return data()?.items['']?.children ? empty('This folder is empty.', make) : empty('Reading…');
      const box = el('div', 'ol-recent');
      if (recent().length) box.append(words('ol-recent-h', 'Recent folders'));
      for (const r of recent()) {
        const b = button('ol-link', '', `Open ${r.name}`, () => ctx.project.open(r.id).catch(report));
        b.textContent = r.name;
        box.append(b);
      }
      empty(
        'No Documents are open.',
        make,
        ...(ctx.files.available && !folder ? ['Or open a folder: Documents are saved in one, beside your other files.', button('ol-btn', 'Open Folder…', 'Open Folder…', () => openFolder())] : []),
        ...(recent().length ? [box] : []),
      );
    }

    type Among = { at: number; of: number };
    /** All that a row shows, as plain data: one that looks the same need not be made again. */
    interface Look {
      key: string;
      kind: Row['kind'];
      name: string;
      note?: string;
      depth: number;
      hasChildren: boolean;
      expanded: boolean;
      among: Among;
      active: boolean;
      sel: boolean;
      drop: boolean;
      renaming?: boolean;
      doc?: string;
      path?: string;
      current?: boolean;
      /** A Document's file. */
      saved?: string;
      change?: Row['change'];
      was?: string;
      /** Save has something to do for it, or for something in it. */
      dot?: boolean;
      holds?: boolean;
    }
    function look(r: Row, among: Among, about: { current?: string; busy: ReadonlySet<string>; titles: ReadonlyMap<string, string> }): Look {
      const { key, kind, name, note, depth, hasChildren, expanded, change, was, path, doc: d } = r;
      const base = { key, kind, name, depth, hasChildren, expanded, among, active: key === cursor, sel: picked.has(key), drop: !!drag?.to && path === drag.to, path, doc: d };
      // The field for a new name stays as it is, whatever changes meanwhile.
      if (renaming === key) return { ...base, renaming: true };
      if (kind === 'item') return { ...base, note, sel: ctx.data.selection(d!).items.some(i => i === r.item || !!r.holds?.includes(i)) };
      if (kind === 'doc') {
        const saved = ready() ? ctx.project.pathOf(d!) : undefined;
        const file = saved ?? path, at = file === undefined ? undefined : data()?.items[file];
        return { ...base, note: about.titles.get(note!) ?? note, current: d === about.current, saved, was: at?.was, dot: ctx.project.unsaved(d!) || at?.change === 'moved' };
      }
      return { ...base, change, was, dot: change === 'new' || change === 'moved', holds: kind === 'folder' && !expanded && about.busy.has(path!) };
    }
    const hint = (o: Look) => {
      if (o.kind === 'item') return '';
      if (o.kind === 'doc') {
        const state = o.saved === undefined ? (ctx.project.unsaved(o.doc!) ? 'not saved yet' : `${o.path ? 'shown from its file' : 'made from a file'}, and saved as a new one only if you change it`) : `${o.was ? `moved from ${o.was}` : `saved as ${o.saved}`}${o.dot ? ', with changes that are not saved yet' : ''}`;
        return `${o.name}: a ${o.note} Document, ${o.path && o.was ? `moved from ${o.was}, ` : ''}${state}. A double-click shows it in an editor, right-click for more.`;
      }
      const will = o.change === 'deleted' ? 'is deleted' : o.change === 'new' ? 'is made' : o.change === 'moved' ? `is moved here from ${o.was}` : '';
      return will ? `${o.path}: ${will} at the next Save` : o.holds ? `${o.path}: holds changes that are not saved yet` : o.kind === 'file' ? `${o.path}. A double-click opens it, if it is text.` : o.path!;
    };
    function makeRow(o: Look) {
      const cls = { 'dr doc': o.kind === 'doc', sel: o.sel, active: o.active, current: o.current, gone: o.change === 'deleted', drop: o.drop, in: o.holds && !o.dot };
      const row = el('div', ['ol-row', ...Object.entries(cls).flatMap(([c, on]) => (on ? [c] : []))].join(' '));
      row.setAttribute('role', 'treeitem');
      row.setAttribute('aria-level', String(o.depth + 1));
      row.setAttribute('aria-posinset', String(o.among.at));
      row.setAttribute('aria-setsize', String(o.among.of));
      row.setAttribute('aria-selected', String(o.sel));
      if (o.hasChildren) row.setAttribute('aria-expanded', String(o.expanded));
      row.style.paddingLeft = `${4 + o.depth * 12}px`;
      row.dataset.key = o.key;
      row.title = hint(o);
      for (let g = 0; g < o.depth; g++) {
        const guide = el('span', 'ol-guide');
        guide.style.left = `${12 + g * 12}px`;
        row.append(guide);
      }
      const tw = el('span', 'ol-tw', o.hasChildren ? svg(o.expanded ? ICON.chev : ICON.chevr, 12) : '');
      tw.dataset.twisty = '1';
      const [ic, icon, size] =
        o.kind === 'folder' ? ['dir', o.expanded ? ICON.folderOpen : ICON.folder, 15]
        : o.kind === 'doc' ? ['doc', ICON.doc, 15]
        : o.kind === 'file' ? ['', ICON.file, 15]
        : o.hasChildren ? ['grp', ICON.group, 14] : ['it', ICON.item, 12];
      const mark = el('span', `ol-ic ${ic}`, svg(icon as string, size as number));
      const tint = o.kind === 'file' && TINT[extOf(o.name)];
      if (tint) mark.style.color = tint;
      row.append(tw, mark);
      if (o.renaming) row.append(nameField(o));
      else {
        row.append(words('ol-name', o.name));
        if (o.note) row.append(words('ol-note', o.note));
        if (o.dot || o.holds) row.append(words('ol-dot', '●'));
      }
      return row;
    }
    /** A folder of the last session that the browser has to be asked for again. */
    function drawBar() {
      const f = info(), ask = !!f && !f.ready;
      if (ask === !!bar.parentElement) return;
      if (!ask) return bar.remove();
      bar.replaceChildren(words('', `“${f.name}” was open last time. The browser asks before it can be read again.`), button('ol-btn', 'Allow', `Allow access to ${f.name}`, () => ctx.files.reopen(f.id).then(followProject, report)));
      root.prepend(bar);
    }
    function draw() {
      openBtn.disabled = !ctx.files.available;
      refreshBtn.hidden = !ready();
      drawBar();
      const at = data(), all = docs();
      const placed = (d: string) => {
        const path = ctx.project.pathOf(d), looksAt = ctx.project.looksAt(d);
        return { dir: ctx.project.dirOf(d), ...(path === undefined ? {} : { path }), ...(looksAt === undefined ? {} : { looksAt }) };
      };
      list = treeRows(at, all.map(d => ({ id: d.id, name: d.name, note: d.kind, ...(at ? placed(d.id) : { dir: '' }) })), d => ctx.data.items(d), open);
      collapseBtn.disabled = !list.some(r => r.expanded);
      const there = new Set(list.map(r => r.key));
      for (const k of picked) if (!there.has(k)) picked.delete(k);
      if (!list.length) return nothing();
      // An Item that was selected elsewhere, such as a copy just made: the keys go on from it.
      const to = seek && rowOf(cursor)?.doc === seek ? ctx.data.selection(seek).active : undefined;
      if (to !== undefined) cursor = list.find(r => r.doc === seek && r.item === to)?.key ?? cursor;
      seek = undefined;
      const current = ctx.data.active();
      const about = {
        ...(current ? { current } : {}),
        titles: new Map(ctx.data.kinds().map(k => [k.id, k.title])),
        busy: busyFolders(at, all.flatMap(d => (ctx.project.unsaved(d.id) ? [ctx.project.dirOf(d.id)] : []))),
      };
      const among = places(list.map(r => r.depth));
      rowList.draw(list.length, (i): RowLook<Look> => ({ key: list[i]!.key, look: look(list[i]!, among[i]!, about), make: makeRow }));
      const now = list.findIndex(r => r.key === cursor);
      if (now >= 0) cursorAt = now;
      // Not there yet if its folder is still being read: then it is scrolled to later.
      if (cursor === revealed || now < 0) return;
      revealed = cursor;
      rowList.reveal(now);
    }

    // ---- Dragging rows to a folder ----

    const ghost = el('div', 'ol-ghost');
    /** A drag ends with a click on the row it ends at, which is not meant. */
    let dragged = false;
    let stopDrag = () => {};
    function startDrag(rows: Row[], view: Window, id: number, start: { x: number; y: number }) {
      drag = { rows };
      ghost.textContent = rows.length === 1 ? rows[0]!.name : `${rows.length} things`;
      root.append(ghost);
      root.classList.add('dragging');
      tree.setPointerCapture(id);
      let { x, y } = start;
      let over: string | undefined, since = 0;
      const track = () => {
        const box = tree.getBoundingClientRect();
        const within = x >= box.left && x < box.right && y >= box.top && y < box.bottom;
        const key = within ? view.document.elementFromPoint(x, y)?.closest<HTMLElement>('.ol-row')?.dataset.key : undefined;
        const r = rowOf(key);
        const to = within ? dropDir(r) : undefined;
        const ok = to !== undefined && canDrop(rows, to);
        const was = drag?.to;
        drag = ok ? { rows, to } : { rows };
        const at = root.getBoundingClientRect();
        ghost.style.left = `${Math.max(0, Math.min(x - at.left + 12, at.width - 60))}px`;
        ghost.style.top = `${y - at.top + 10}px`;
        ghost.classList.toggle('no', !ok);
        tree.classList.toggle('drop', ok && to === '');
        // Staying over a closed folder opens it.
        if (key !== over) [over, since] = [key, Date.now()];
        else if (r?.kind === 'folder' && !r.expanded && Date.now() - since > 700) toggle(r.key);
        if (within && y < box.top + ROW) tree.scrollTop -= ROW / 2;
        else if (within && y > box.bottom - ROW) tree.scrollTop += ROW / 2;
        if (was !== drag.to) draw();
      };
      const timer = view.setInterval(track, 50);
      const at = (e: PointerEvent) => {
        x = e.clientX;
        y = e.clientY;
      };
      const up = (e: PointerEvent) => {
        at(e);
        track();
        const to = drag?.to;
        dragged = true;
        setTimeout(() => (dragged = false));
        stopDrag();
        if (to !== undefined) move(rows, to);
      };
      const key = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        stopDrag();
      };
      const cancel = () => stopDrag();
      tree.addEventListener('pointermove', at);
      tree.addEventListener('pointerup', up);
      tree.addEventListener('pointercancel', cancel);
      view.addEventListener('keydown', key, true);
      stopDrag = () => {
        stopDrag = () => {};
        view.clearInterval(timer);
        tree.removeEventListener('pointermove', at);
        tree.removeEventListener('pointerup', up);
        tree.removeEventListener('pointercancel', cancel);
        view.removeEventListener('keydown', key, true);
        if (tree.hasPointerCapture(id)) tree.releasePointerCapture(id);
        drag = undefined;
        ghost.remove();
        root.classList.remove('dragging');
        tree.classList.remove('drop');
        draw();
      };
      track();
    }
    tree.addEventListener('pointerdown', e => {
      // A finger scrolls; Move to Folder… is in the menu.
      if (e.button !== 0 || e.pointerType === 'touch' || renaming || !ready()) return;
      const r = rowOf((e.target as Element).closest<HTMLElement>('.ol-row')?.dataset.key);
      if (!hasPlace(r)) return;
      const view = tree.ownerDocument.defaultView!;
      const off = () => {
        view.removeEventListener('pointermove', far);
        view.removeEventListener('pointerup', off);
      };
      const far = (m: PointerEvent) => {
        if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 5) return;
        off();
        startDrag(chosen(r), view, e.pointerId, { x: m.clientX, y: m.clientY });
      };
      view.addEventListener('pointermove', far);
      view.addEventListener('pointerup', off);
    });

    // ---- Mouse and keys ----

    const rowAt = (e: Event) => rowOf((e.target as Element).closest<HTMLElement>('.ol-row')?.dataset.key);
    tree.addEventListener('contextmenu', e => {
      e.preventDefault();
      const r = rowAt(e);
      if (r && !picked.has(r.key)) pick(r.key);
      rowMenu({ x: e.clientX, y: e.clientY }, r);
    });
    tree.addEventListener('click', e => {
      if (renaming || dragged) return;
      const r = rowAt(e);
      if (!r) {
        picked.clear();
        return later();
      }
      if (r.hasChildren && (e.target as Element).closest('[data-twisty]')) return toggle(r.key);
      // The first click redrew the row, so no dblclick comes.
      if (e.detail === 2 && r.kind !== 'folder') return openRow(r);
      pick(r.key, e);
      // A plain click on a folder also opens or closes it, as in VS Code.
      if (r.kind === 'folder' && !e.shiftKey && !e.ctrlKey && !e.metaKey) toggle(r.key);
    });
    tree.addEventListener('keydown', e => {
      if (e.altKey) return;
      const r = rowOf(cursor);
      if ((e.ctrlKey || e.metaKey) && e.key === 'a') {
        e.preventDefault();
        // All the Items of this Document, or everything that has a place.
        if (r?.item !== undefined) ctx.data.select(r.doc!, list.filter(x => x.doc === r.doc && x.item !== undefined).map(x => x.item!), r.item);
        else for (const x of list) if (hasPlace(x)) picked.add(x.key);
        return later();
      }
      if (e.ctrlKey || e.metaKey) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && hasPlace(r)) {
        e.preventDefault();
        return remove(chosen(r));
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && r?.item !== undefined) {
        e.preventDefault();
        return void ctx.commands.run('edit.delete');
      }
      if (e.key === 'F2' && canRename(r)) {
        e.preventDefault();
        return startRename(r.key);
      }
      if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
        e.preventDefault();
        const at = ([...tree.querySelectorAll<HTMLElement>('.ol-row')].find(x => x.dataset.key === cursor) ?? tree).getBoundingClientRect();
        return rowMenu({ x: at.left + 24, y: at.top + ROW }, r);
      }
      const m = treeKeyMove(list, cursor, e.key, cursorAt);
      if (!m) return;
      e.preventDefault();
      if (m.select) pick(m.select, { shiftKey: e.shiftKey && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) });
      if (m.toggle) toggle(m.toggle);
      if (m.open) openRow(rowOf(m.open)!);
    });

    // Coming back to the window may mean files changed: read the open folders again.
    const onFocus = () => void refresh();
    const self = { run: (c: 'refresh' | 'collapse') => (c === 'refresh' ? refresh() : collapseAll()), rename: renamePath };

    let stop = () => {};
    return {
      mount(r) {
        if (!styled) {
          styled = true;
          document.head.append(Object.assign(document.createElement('style'), { textContent: CSS }));
        }
        root.append(tree);
        r.main.append(root);
        r.header?.append(el('span', 'ol-gap'), newBtn, openBtn, refreshBtn, collapseBtn);
        live.push(self);
        const offs = [
          // It hears of every change to a Document too, since that may be unsaved now.
          ctx.project.onChange(followProject),
          ctx.files.onChange(followProject),
          ctx.data.onChange(e => {
            if (e.type === 'active') follow(e.doc);
            if (e.type === 'selection' && !picking) seek = e.doc;
            if (e.type === 'active' || e.type === 'selection' || (e.type === 'data' && e.doc === doc)) later();
          }),
          // The Hidden Files Preference changed: list the folders again without them.
          ctx.settings.onChange(k => k === 'outliner.exclude' && void refresh()),
        ];
        window.addEventListener('focus', onFocus);
        stop = () => {
          stopDrag();
          offs.forEach(f => f());
          window.removeEventListener('focus', onFocus);
          live.splice(live.indexOf(self), 1);
        };
        // First where the folder is, then the Document in it.
        followProject();
        follow(ctx.data.active());
        draw();
      },
      resize: ({ h }) => rowList.resize(h),
      activate() {
        live.unshift(...live.splice(live.indexOf(self), 1));
      },
      getState: () => ({ expanded: [...open].flatMap(k => (k.startsWith('f:') ? [k.slice(2)] : [])), open: [...open].filter(k => !k.startsWith('f:')), closed: [...closed] }),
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
  // For Properties, which would else stay with the old name.
  ctx.commands.register<{ path: string; name: string }>({ id: 'outliner.rename', run: a => (live[0] ? live[0].rename(a.path, a.name) : void ctx.commands.run('project.rename', a)) });
}
