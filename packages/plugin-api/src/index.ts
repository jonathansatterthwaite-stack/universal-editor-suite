/**
 * The public, versioned contract between the host and editors (docs/PLAN.md §6.2). Types only: an editor
 * imports nothing else from the framework, so it can be written with any UI library, or none.
 */

export const API_VERSION = '0.9.0';

/**
 * The parts of an Area. There is no Sidebar or footer: an Area shows one thing, its Main region. Details about
 * what an Editor shows go to the Properties editor, as the Document kind's Fields and the Editor's own Editor panels.
 */
export type RegionId = 'header' | 'toolbar' | 'main';

export interface RegionSpec {
  id: RegionId;
  /** Width of the toolbar in pixels. */
  size?: number;
  hidden?: boolean;
}

/**
 * The code of an Editor type. Its title, regions and minimum size are in the Plugin's manifest
 * (`contributes.editors`), so the host can list it and lay out its Area before loading the code.
 */
export interface EditorType<S = unknown> {
  /** The same id as in the manifest. */
  id: string;
  create(ctx: EditorContext, initialState?: S): EditorInstance<S>;
}

export interface EditorInstance<S = unknown> {
  /** Render into the given region elements, with any library. Only the regions the type asked for are present. */
  mount(regions: Partial<Record<RegionId, HTMLElement>> & { main: HTMLElement }): void;
  /** The main region's new size, at most once per animation frame. */
  resize?(size: { w: number; h: number }): void;
  /** The Area gained or lost focus. */
  activate?(): void;
  deactivate?(): void;
  /** Serializable state, saved with the Area. */
  getState(): S;
  dispose(): void;
}

export interface CommandSpec<A = any> {
  id: string;
  /** Defaults to the title the manifest gives the Command. */
  title?: string;
  when?: string;
  run(args: A): unknown;
}

/** One run of a Command: what the Undo History shows for a step, and enough to run it again. */
export interface CommandCall {
  /** The Command's id, such as `screen.area.split`. */
  command: string;
  /** What it was called with: plain data, copied when it ran. */
  args?: unknown;
  /** The Command's title. */
  title: string;
  /** Who registered it: an Editor type's title, "Shell" or "App". */
  module: string;
}

/**
 * Change data from inside a Command, with everything it needs in its arguments (ids, not "the selection"). The
 * Undo step then carries the call, so the user can see which function made a change, copy it and run it again.
 * A Command that works on the Selection should look it up and run itself, or another Command, with full arguments:
 * when one Command runs another, the step gets the inner call.
 */
export interface CommandService {
  /** Returns a function that removes the command. A later command with the same id hides this one until removed. */
  register<A>(cmd: CommandSpec<A>): () => void;
  run(id: string, args?: unknown): boolean;
}

/**
 * A Notification (§7.5): a short message that fades out. Plain text, plus <b> for emphasis.
 * With `area`, it shows at the bottom of that Area's main region; otherwise in the Status bar.
 */
export type NotifyService = (message: string, opts?: { kind?: 'info' | 'error'; area?: boolean }) => void;

// ---- Data (§3: editors are views; data lives outside them) ----

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface DocumentInfo {
  id: string;
  /** The Document kind's id, which decides how its Items are described. */
  kind: string;
  name: string;
}

/**
 * The Items of one Document that the user has picked. Item ids mean whatever the Document kind says
 * (a stable id field, or a JSON Pointer such as `/shapes/2`). `active` is the one shown when only one can be.
 */
export interface Selection {
  items: string[];
  active?: string;
}

export type DataEvent =
  /**
   * The data changed: by `change`/`set` (with its label), by Undo or Redo of such a step, or by `reload` from
   * where it came from (a folder on disk), which is not an Undo step.
   */
  | { type: 'data'; doc: string; cause: 'change' | 'undo' | 'redo' | 'reload'; label: string }
  | { type: 'selection'; doc: string }
  | { type: 'active'; doc: string | undefined }
  | { type: 'documents' };

export interface DataService {
  documents(): DocumentInfo[];
  info(doc: string): DocumentInfo | undefined;
  /** The Document's data. Treat it as read-only: change it with `change` or `set`. */
  get(doc: string): Json | undefined;
  /** Add a Document (for example a new scratch Document) and return its id. */
  add(doc: { kind: string; name: string }, data: Json): string;
  /**
   * One Undo step: `edit` changes a copy of the data, which then replaces it. If `edit` returns a value,
   * that value replaces the data instead.
   */
  change(doc: string, label: string, edit: (draft: any) => unknown): void;
  /** Set one value by JSON Pointer (RFC 6901), as one Undo step. */
  set(doc: string, pointer: string, value: Json, label?: string): void;
  /**
   * Replace the data with what its source holds now, such as a folder's listing read again from disk. Not an
   * Undo step: the user did not change anything. Use it only for Documents that mirror something outside the app.
   */
  reload(doc: string, data: Json): void;
  selection(doc: string): Selection;
  /** Replace the Selection. `active` defaults to the last item. Not an Undo step. */
  select(doc: string, items: string[], active?: string): void;
  /** The Document the user is working on: the one shown by the most recently focused Area that shows one. */
  active(): string | undefined;
  /** Say which Document this editor shows (undefined for none). Focusing its Area makes that Document active. */
  show(doc: string | undefined): void;
  /** Make a Document the active one now, as when the user picks it in the Outliner. */
  setActive(doc: string): void;
  onChange(listener: (e: DataEvent) => void): () => void;
}

// ---- Properties: Panels of Fields, described by a Document kind and drawn by the host ----

export type FieldType = 'text' | 'number' | 'boolean' | 'choice' | 'color';

export interface Field {
  /** JSON Pointer to the value inside the Document's data. Editing the Field sets it there. */
  path?: string;
  /** A computed value to show instead of reading `path`. A Field without a `path` is read-only. */
  value?: Json;
  label: string;
  /** Defaults to the type of the current value. */
  type?: FieldType;
  readonly?: boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: { value: string; label?: string }[];
}

export interface PropertyPanel {
  title: string;
  fields: Field[];
}

/**
 * What a kind of Document is. A Plugin contributes it next to its Editor types. Without `describe`, the host
 * describes Items itself: the item id is read as a JSON Pointer and every plain field of the value gets a Field.
 */
export interface DocumentKind {
  /** The same id as in the manifest, which gives its title. */
  id: string;
  /** Panels for one Item, or for the Document itself when `item` is undefined. */
  describe?(data: Json, item?: string): PropertyPanel[];
  /** A short name for an Item, such as "Blur". */
  itemName?(data: Json, item: string): string | undefined;
}

/**
 * What a property view shows: the active Item of the active Document's Selection, the active Document itself, a
 * fixed Document or Item (a pinned view), or the app's Preferences.
 */
export type PropertyTarget = 'selection' | 'document' | 'preferences' | { doc: string; item?: string };

/**
 * Panels an Editor adds to Properties about its own view of a Document: what is not a Field of the data, such as
 * the code of the last Operation, Step through, or actions on the Selection. Editors have no Sidebar; this is
 * where such panels go. Properties shows them below the Fields while it follows the Selection, taken from the
 * Editor that was focused last among those showing that Document.
 */
export interface EditorPanels {
  /** The Document they are about. */
  doc: string;
  /** Draw them into `el`. Return a function that takes them out again. Properties may move them between views. */
  mount(el: HTMLElement): () => void;
}

export interface PropertiesService {
  /**
   * Draw the Panels for `target` into `el` and keep them up to date. Edits become Undo steps.
   * The Properties editor uses it; any other view of properties should too, so a Field looks the same everywhere.
   * Returns a function that stops and clears it.
   */
  mount(el: HTMLElement, target: PropertyTarget): () => void;
  /** What `target` points at right now, if anything. */
  resolve(target: PropertyTarget): { doc: string; item?: string } | undefined;
  /** Add this Editor's panels to Properties. Returns a function that removes them. */
  contribute(panels: EditorPanels): () => void;
}

// ---- Folders on disk ----

/** A folder the user opened. Its full path on disk may be hidden (a browser does not say where it is). */
export interface FolderInfo {
  id: string;
  name: string;
  /** False for a folder opened in an earlier session until the user allows access again (`reopen`). */
  ready: boolean;
}

export interface FolderEntry {
  name: string;
  kind: 'file' | 'folder';
}

export interface FileStat {
  size: number;
  /** Milliseconds since 1970. */
  modified: number;
  /** The MIME type, if known. */
  type?: string;
}

/**
 * Folders and files on the user's disk. Paths inside a folder use forward slashes and no leading slash: '' is the
 * folder itself, 'src/index.ts' a file in it. The host remembers opened folders between sessions; a remembered one
 * needs the user's permission again before it can be read, and writing needs a permission of its own.
 */
export interface FilesService {
  /** Whether this host can open folders at all. */
  readonly available: boolean;
  /**
   * Ask the user to pick a folder. Call it from a click or a key press. Undefined if they cancel. `write` asks
   * for permission to change files in it too.
   */
  pick(o?: { write?: boolean }): Promise<FolderInfo | undefined>;
  /** Ask for permission to change files in the folder, if it is not given yet. Call it from a click or a key press. */
  allowWrite(folder: string): Promise<boolean>;
  /** A file's text. */
  read(folder: string, path: string): Promise<string>;
  /** Write a whole file, making the folders on its path. Needs `allowWrite`. */
  write(folder: string, path: string, text: string): Promise<void>;
  /** Delete a file. Needs `allowWrite`. */
  remove(folder: string, path: string): Promise<void>;
  /** Folders opened in this session or earlier ones, newest first. */
  folders(): FolderInfo[];
  /** Ask the user again for access to a remembered folder. Call it from a click. */
  reopen(folder: string): Promise<boolean>;
  /** Forget a remembered folder. */
  forget(folder: string): void;
  /** The entries directly inside `path`, in no particular order. */
  list(folder: string, path: string): Promise<FolderEntry[]>;
  /** Size and date of a file. */
  stat(folder: string, path: string): Promise<FileStat>;
  /** The list of folders or their access changed. Returns a function that stops listening. */
  onChange(f: () => void): () => void;
}

// ---- The Project ----

/**
 * The Project is the folder on disk the app has open (File › Open Folder…). Each of its Documents is a file in it,
 * named after the Document, with its kind's extension; folders inside it are kept as the user made them. Save
 * writes every Document changed since it was opened or saved; a new Document goes in the Project's top folder.
 */
export interface ProjectService {
  /** The open Project's folder, if any. */
  folder(): FolderInfo | undefined;
  /** Where a Document is saved in the Project. Undefined if it has not been saved yet. */
  pathOf(doc: string): string | undefined;
  /** The Document saved at `path`, if it is open. */
  docAt(path: string): string | undefined;
  /** Changed since it was opened or last saved (a new Document is always unsaved). */
  unsaved(doc: string): boolean;
  /** Open a folder as the Project: a remembered one by id, or one the user picks. Call it from a click. */
  open(folder?: string): Promise<boolean>;
  /** Write the changed Documents. Asks for a folder if no Project is open. Call it from a click or a key press. */
  save(): Promise<boolean>;
  /** The Project, a path or what is unsaved changed. Returns a function that stops listening. */
  onChange(f: () => void): () => void;
}

// ---- Undo history ----

export interface HistoryStep {
  label: string;
  /** The Document it changed; none for a layout change. */
  doc?: string;
  /** The Command call that made it; none if the data was changed outside a Command. */
  call?: CommandCall;
}

/** The app's one Undo history: every Document's changes and the layout's, in the order they happened. */
export interface HistoryService {
  /** Oldest first. The first `position()` steps are applied; the rest can be redone. */
  steps(): HistoryStep[];
  position(): number;
  /** Undo or redo until `position` steps are applied. 0 is the oldest state kept. */
  goTo(position: number): void;
  /** Returns a function that stops listening. */
  onChange(f: () => void): () => void;
}

// ---- Menus ----

export type MenuItemSpec =
  | 'separator'
  | { header: string }
  | { label: string; detail?: string; checked?: boolean; disabled?: boolean; run?: () => void };

export interface MenuService {
  /** Open the standard popup menu below `anchor` (or at a viewport point). */
  open(anchor: HTMLElement | { x: number; y: number }, items: MenuItemSpec[]): void;
}

/** The menus in the top bar of a main window. More menus (such as Area header menus) can use the same service later. */
export type TopBarMenu = 'file' | 'edit' | 'view' | 'window' | 'help';

/**
 * One item in a named menu, such as File > Open Folder…. An item runs a Command, so the menu shows the Command's
 * title, key and whether it can run now, and choosing it is the same as any other way of running it.
 */
export interface MenuEntry {
  menu: TopBarMenu;
  command: string;
  args?: unknown;
  /** Defaults to the Command's title. */
  label?: string;
  /** Items are sorted by order (default 50); a separator goes between different groups. */
  order?: number;
  group?: string;
  /** Shows a check mark when true. */
  checked?: () => boolean;
}

export interface MenusService {
  /** Add an item to a menu. Returns a function that removes it. The same Command and arguments show once. */
  add(entry: MenuEntry): () => void;
}

export interface EditorContext {
  commands: CommandService;
  notify: NotifyService;
  data: DataService;
  project: ProjectService;
  properties: PropertiesService;
  history: HistoryService;
  menu: MenuService;
  menus: MenusService;
  files: FilesService;
  settings: SettingsService;
  area: {
    readonly id: string;
    /** Text shown next to the editor-type button. */
    setTitle(title: string): void;
  };
  // Still to come: motion (the Motion kit, §7.6). See docs/PLAN.md §6.2.
}

// ---- Settings (Preferences) ----

/** One setting a Plugin declares in its manifest. The user changes it in Edit > Preferences. */
export interface SettingSpec {
  type: 'boolean' | 'number' | 'text' | 'choice';
  default: Json;
  title: string;
  description?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** For `choice`. */
  options?: { value: string; label?: string }[];
}

/**
 * The user's Preferences: one value per setting, the same in every Workspace and window. A setting a Plugin
 * declared reads as its default until the user changes it. Changing one is not an Undo step.
 */
export interface SettingsService {
  get<T extends Json = Json>(key: string): T;
  /** Refused (with an error) for an unknown key or a value that does not fit the setting. */
  set(key: string, value: Json): void;
  /** Back to the default. */
  reset(key: string): void;
  /** Called with the key after any setting changes. Returns a function that stops listening. */
  onChange(f: (key: string) => void): () => void;
}

// ---- Plugins ----

/**
 * What a Plugin adds, said as data, so the host can list editors, show menus and bind keys before loading any of
 * the Plugin's code. The code is loaded when one of them is first needed (docs/PLAN.md §6.3).
 */
export interface PluginContributions {
  editors?: { id: string; title: string; regions?: RegionSpec[]; minSize?: { w: number; h: number } }[];
  /**
   * `transient`: its Documents mirror something outside the app (a folder on disk) and are read again from there,
   * so they are not saved with the session. `extension` (such as `.scene.json`): its Documents are saved in the
   * Project as files with this ending, and files with it are opened as its Documents.
   */
  documentKinds?: { id: string; title: string; transient?: boolean; extension?: string }[];
  /** Running one loads the Plugin first. The Plugin registers the code in `activate`. */
  commands?: { id: string; title: string; when?: string }[];
  keymap?: { key: string; command: string; args?: Json; when?: string }[];
  menus?: { menu: TopBarMenu; command: string; args?: Json; label?: string; order?: number; group?: string }[];
  /** Keys start with the Plugin's own prefix, such as `outliner.`. */
  settings?: Record<string, SettingSpec>;
}

/** A Plugin's `plugin.json`. */
export interface PluginManifest {
  /** Lower case, such as `core.outliner`. */
  id: string;
  name: string;
  /** The Plugin's own version, `major.minor.patch`. */
  version: string;
  /** The Plugin API versions it works with, such as `^0.8.0`. */
  apiVersion: string;
  description?: string;
  /** The module with the Plugin's code, relative to the manifest. The host app says how it is loaded. */
  main?: string;
  /** Native access the Plugin asks for. Checked by the host's services as they arrive (§6.4). */
  permissions?: string[];
  contributes?: PluginContributions;
}

/** What the host gives a Plugin when it activates: the app's services, not tied to any Area. */
export interface PluginContext {
  plugin: { readonly id: string; readonly name: string };
  commands: CommandService;
  /** In the Status bar of the window the user is working in. */
  notify: NotifyService;
  data: Omit<DataService, 'show'>;
  settings: SettingsService;
  menus: MenusService;
  files: FilesService;
  project: ProjectService;
  history: HistoryService;
}

/** A Plugin's code: its main module's exports. */
export interface PluginModule {
  /** One for each Editor type in the manifest. */
  editors?: EditorType<any>[];
  /** One for each Document kind in the manifest that describes its Items itself. */
  documentKinds?: DocumentKind[];
  /**
   * Runs once, when the Plugin is first needed: register the manifest's Commands here. May return a function
   * that undoes it.
   */
  activate?(ctx: PluginContext): void | (() => void);
}

/** How a host is given a Plugin: its manifest, and a way to load its code when it is needed. */
export interface Plugin {
  manifest: PluginManifest;
  load(): PluginModule | Promise<PluginModule>;
}
