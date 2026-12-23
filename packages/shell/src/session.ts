/**
 * What the app saves between sessions (docs/PLAN.md §8), as plain data with no DOM, so it can be tested alone.
 *
 * - `session.json`: the Workspaces, the open windows and which Workspace each shows, the Documents (except
 *   transient ones, which are read again from where they came from) and their Selections. The last session is
 *   restored at start.
 * - `startup.json`: the user's Default workspaces, saved with File › Save as Default Workspaces.
 * - A Workspace file (`*.workspace.json`): one Workspace, to share a layout.
 *
 * Every file has a version and a migration chain. A Layout that does not validate is dropped with a message,
 * and the rest is kept. An Area whose Editor type no installed Plugin has keeps its state untouched; the file
 * remembers which Plugin each Editor type came from, so its Placeholder can name it.
 */
import { deserialize, isError, type Layout } from '@chimerikal/layout-core';
import type { Json, Selection } from '@chimerikal/plugin-api';
import { readChanges } from './changes';
import type { SavedProject } from './project';

export const SESSION_VERSION = 1;

export interface Workspace {
  id: string;
  name: string;
  layout: Layout;
}

export interface SavedWindow {
  /** A main window shows a Workspace; a child window has a Layout of its own. */
  main: boolean;
  workspace?: string;
  layout?: Layout;
  /** For a child window: the index of the main window it belongs to. */
  parent?: number;
  statusBar?: boolean;
  /** Screen position and outer size in pixels. */
  bounds?: { x: number; y: number; w: number; h: number };
}

export interface SavedDocument {
  id: string;
  kind: string;
  name: string;
  data: Json;
  selection?: Selection;
}

export interface Session {
  version: number;
  workspaces: Workspace[];
  /** The first window first. */
  windows: SavedWindow[];
  documents: SavedDocument[];
  activeDocument?: string;
  /** Which Plugin each saved Editor type came from, so a Placeholder can name a missing one. */
  editorPlugins: Record<string, { id: string; name: string }>;
  /** The open Project's folder, and where each Document is saved in it. */
  project?: SavedProject;
}

export interface Defaults {
  version: number;
  workspaces: Workspace[];
}

export const WORKSPACE_FORMAT = 'chimerikal.workspace';
export interface WorkspaceFile {
  format: typeof WORKSPACE_FORMAT;
  version: number;
  workspace: { name: string; layout: Layout };
}

/** Migrations by the version they read: `MIGRATIONS[n]` turns version n into n + 1. None yet. */
const MIGRATIONS: Record<number, (old: any) => any> = {};

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A Layout read from a file, checked and migrated; an error message if it cannot be used. */
export function readLayout(v: unknown): Layout | string {
  if (!isObj(v)) return 'it has no layout';
  const l = deserialize(JSON.stringify(v));
  return isError(l) ? l.message : l;
}

function upgrade(raw: unknown, what: string): { data?: Record<string, any>; problem?: string } {
  if (raw === undefined || raw === null) return {};
  if (!isObj(raw) || typeof raw.version !== 'number') return { problem: `The saved ${what} could not be read, so it was not used.` };
  if (raw.version > SESSION_VERSION) return { problem: `The saved ${what} is from a newer version of the app, so it was not used.` };
  let d = raw;
  while (d.version < SESSION_VERSION) {
    const m = MIGRATIONS[d.version];
    if (!m) return { problem: `The saved ${what} is from version ${d.version}, which this app cannot read.` };
    d = { ...m(d), version: d.version + 1 };
  }
  return { data: d };
}

/** Workspaces from a file: each with a valid Layout, a unique id and a name. */
function readWorkspaces(list: unknown, problems: string[]): Workspace[] {
  const out: Workspace[] = [];
  for (const [i, w] of (Array.isArray(list) ? list : []).entries()) {
    const name = isObj(w) && typeof w.name === 'string' && w.name.trim() ? w.name.trim() : `Workspace ${i + 1}`;
    const layout = readLayout(isObj(w) ? w.layout : undefined);
    if (typeof layout === 'string') {
      problems.push(`The Workspace “${name}” could not be restored: ${layout}`);
      continue;
    }
    const given = isObj(w) && typeof w.id === 'string' && w.id ? w.id : undefined;
    let id = given && !out.some(x => x.id === given) ? given : `ws${i + 1}`;
    for (let n = 1; out.some(x => x.id === id); n++) id = `ws${i + 1}.${n}`;
    out.push({ id, name: uniqueName(name, out.map(x => x.name)), layout });
  }
  return out;
}

/** Read `session.json`. Undefined when there is none or it has no usable Workspace. */
export function readSession(raw: unknown, problems: string[] = []): Session | undefined {
  const { data, problem } = upgrade(raw, 'session');
  if (problem) problems.push(problem);
  if (!data) return undefined;
  const workspaces = readWorkspaces(data.workspaces, problems);
  if (!workspaces.length) return undefined;
  const ids = new Set(workspaces.map(w => w.id));
  const windows: SavedWindow[] = [];
  for (const w of Array.isArray(data.windows) ? data.windows : []) {
    if (!isObj(w)) continue;
    const bounds = isObj(w.bounds) && ['x', 'y', 'w', 'h'].every(k => typeof w.bounds[k] === 'number') ? (w.bounds as SavedWindow['bounds']) : undefined;
    const base = { ...(typeof w.statusBar === 'boolean' ? { statusBar: w.statusBar } : {}), ...(bounds ? { bounds } : {}) };
    if (w.main !== false) windows.push({ main: true, ...(typeof w.workspace === 'string' && ids.has(w.workspace) ? { workspace: w.workspace } : {}), ...base });
    else {
      const layout = readLayout(w.layout);
      if (typeof layout === 'string') problems.push(`A window could not be restored: ${layout}`);
      else windows.push({ main: false, layout, ...(typeof w.parent === 'number' ? { parent: w.parent } : {}), ...base });
    }
  }
  // The first window is a main window.
  if (!windows[0]?.main) windows.unshift({ main: true });
  const documents: SavedDocument[] = [];
  for (const d of Array.isArray(data.documents) ? data.documents : []) {
    if (!isObj(d) || typeof d.id !== 'string' || typeof d.kind !== 'string' || !('data' in d) || documents.some(x => x.id === d.id)) continue;
    const sel = isObj(d.selection) && Array.isArray(d.selection.items) ? { items: d.selection.items.filter((x: unknown) => typeof x === 'string'), ...(typeof d.selection.active === 'string' ? { active: d.selection.active } : {}) } : undefined;
    documents.push({ id: d.id, kind: d.kind, name: typeof d.name === 'string' ? d.name : d.id, data: d.data as Json, ...(sel ? { selection: sel } : {}) });
  }
  const editorPlugins: Session['editorPlugins'] = {};
  if (isObj(data.editorPlugins))
    for (const [t, p] of Object.entries(data.editorPlugins)) if (isObj(p) && typeof p.id === 'string' && typeof p.name === 'string') editorPlugins[t] = { id: p.id, name: p.name };
  let project: SavedProject | undefined;
  if (isObj(data.project)) {
    const docs: SavedProject['docs'] = {};
    if (isObj(data.project.docs))
      for (const [id, x] of Object.entries(data.project.docs))
        if (isObj(x)) docs[id] = { ...(typeof x.path === 'string' && x.path ? { path: x.path } : {}), ...(x.unsaved === true ? { unsaved: true } : {}), ...Object.fromEntries((['to', 'dir', 'from', 'fromDir'] as const).flatMap(k => (typeof x[k] === 'string' && x[k] ? [[k, x[k]]] : []))), ...Object.fromEntries((['seen', 'view'] as const).flatMap(k => (Array.isArray(x[k]) ? [[k, x[k].filter(s => typeof s === 'string')]] : []))), ...(isObj(x.look) && typeof x.look.stamp === 'string' ? { look: { ...(typeof x.look.path === 'string' && x.look.path ? { path: x.look.path } : {}), stamp: x.look.stamp } } : {}) };
    project = {
      ...(typeof data.project.folder === 'string' ? { folder: data.project.folder } : {}),
      ...(Array.isArray(data.project.recent) ? { recent: data.project.recent.filter((f): f is string => typeof f === 'string') } : {}),
      docs,
      ...(readChanges(data.project.changes).length ? { changes: readChanges(data.project.changes) } : {}),
      ...(Array.isArray(data.project.removed) ? { removed: data.project.removed.filter((p): p is string => typeof p === 'string') } : {}),
    };
  }
  return {
    version: SESSION_VERSION,
    workspaces,
    windows,
    documents,
    ...(project ? { project } : {}),
    ...(typeof data.activeDocument === 'string' ? { activeDocument: data.activeDocument } : {}),
    editorPlugins,
  };
}

/** Read `startup.json`, the user's Default workspaces. */
export function readDefaults(raw: unknown, problems: string[] = []): Workspace[] | undefined {
  const { data, problem } = upgrade(raw, 'Default workspaces');
  if (problem) problems.push(problem);
  const ws = data ? readWorkspaces(data.workspaces, problems) : [];
  return ws.length ? ws : undefined;
}

/** Read a Workspace file. Returns its Workspace, or why it cannot be used. */
export function readWorkspaceFile(text: string): { name: string; layout: Layout } | string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return 'it is not a JSON file.';
  }
  if (!isObj(raw) || raw.format !== WORKSPACE_FORMAT) return 'it is not a Workspace file.';
  if (typeof raw.version !== 'number' || raw.version > SESSION_VERSION) return 'it is from a newer version of the app.';
  const w = raw.workspace;
  const layout = readLayout(isObj(w) ? w.layout : undefined);
  if (typeof layout === 'string') return layout;
  return { name: isObj(w) && typeof w.name === 'string' && w.name.trim() ? w.name.trim() : 'Imported', layout };
}

export const workspaceFile = (w: { name: string; layout: Layout }): WorkspaceFile => ({ format: WORKSPACE_FORMAT, version: SESSION_VERSION, workspace: { name: w.name, layout: w.layout } });

/** `base`, or `base.001`, `base.002`… if that is taken, as Blender names copies. `ending`: what stays last in it, such as `.csv`. */
export function uniqueName(base: string, taken: string[], ending = ''): string {
  const root = base.slice(0, base.length - ending.length).replace(/\.\d{3}$/, '');
  if (!taken.includes(base)) return base;
  for (let n = 1; ; n++) {
    const name = `${root}.${String(n).padStart(3, '0')}${ending}`;
    if (!taken.includes(name)) return name;
  }
}

/** The same Layouts, wherever they are in `v`, with Editor types under their new ids. */
export function renameEditors<T>(v: T, to: ReadonlyMap<string, string>): T {
  const layout = (l: Layout): Layout => ({
    ...l,
    areas: Object.fromEntries(Object.entries(l.areas).map(([id, a]) => {
      const editorHistory: Record<string, unknown> = {};
      for (const [t, s] of Object.entries(a.editorHistory ?? {})) {
        const now = to.get(t) ?? t;
        // Where the Area had both, the state of the one that is still there counts.
        if (now !== a.editor.type && (now === t || !(now in a.editorHistory))) editorHistory[now] = s;
      }
      return [id, { ...a, editor: { ...a.editor, type: to.get(a.editor.type) ?? a.editor.type }, editorHistory }];
    })),
    ...(l.maximized ? { maximized: { ...l.maximized, saved: layout(l.maximized.saved) } } : {}),
  });
  const walk = (x: any): any => {
    if (Array.isArray(x)) return x.map(walk);
    if (!isObj(x)) return x;
    if (isObj(x.areas)) return layout(x as Layout);
    const o: Record<string, any> = { ...x };
    for (const k of ['workspaces', 'windows', 'layout']) if (k in o) o[k] = walk(o[k]);
    return o;
  };
  return walk(v);
}

/** Every Editor type a Layout uses, including maximized and remembered ones. */
export function editorTypes(l: Layout): string[] {
  const out = new Set<string>();
  const walk = (x: Layout) => {
    for (const a of Object.values(x.areas)) {
      out.add(a.editor.type);
      for (const t of Object.keys(a.editorHistory ?? {})) out.add(t);
    }
    if (x.maximized) walk(x.maximized.saved);
  };
  walk(l);
  return [...out];
}
