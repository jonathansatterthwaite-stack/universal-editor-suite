/**
 * The public, versioned contract between the host and editors (docs/PLAN.md §6.2). Types only: an editor
 * imports nothing else from the framework, so it can be written with any UI library, or none.
 */

export const API_VERSION = '0.2.0';

export type RegionId = 'header' | 'toolbar' | 'main' | 'sidebar' | 'footer';

export interface RegionSpec {
  id: RegionId;
  /** Width (toolbar, sidebar) or height (footer) in pixels. */
  size?: number;
  hidden?: boolean;
}

export interface EditorType<S = unknown> {
  id: string;
  title: string;
  /** Regions besides `main`, which every editor has. */
  regions?: RegionSpec[];
  /** Smallest useful size in pixels, header included. */
  minSize?: { w: number; h: number };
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
  title: string;
  when?: string;
  run(args: A): unknown;
}

export interface CommandService {
  /** Returns a function that removes the command. */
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
  /** The data changed: by `change`/`set` (with its label), or by Undo or Redo of such a step. */
  | { type: 'data'; doc: string; cause: 'change' | 'undo' | 'redo'; label: string }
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
  selection(doc: string): Selection;
  /** Replace the Selection. `active` defaults to the last item. Not an Undo step. */
  select(doc: string, items: string[], active?: string): void;
  /** The Document the user is working on: the one shown by the most recently focused Area that shows one. */
  active(): string | undefined;
  /** Say which Document this editor shows (undefined for none). Focusing its Area makes that Document active. */
  show(doc: string | undefined): void;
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
  id: string;
  title: string;
  /** Panels for one Item, or for the Document itself when `item` is undefined. */
  describe?(data: Json, item?: string): PropertyPanel[];
  /** A short name for an Item, such as "Blur". */
  itemName?(data: Json, item: string): string | undefined;
}

/**
 * What a property view shows: the active Item of the active Document's Selection, the active Document itself,
 * a fixed Document or Item (a pinned view), or the active Item of one Document's Selection (an editor's Sidebar).
 */
export type PropertyTarget = 'selection' | 'document' | { doc: string; item?: string } | { doc: string; selection: true };

export interface PropertiesService {
  /**
   * Draw the Panels for `target` into `el` and keep them up to date. Edits become Undo steps.
   * Any editor can use it, in the Properties editor's Main region or in its own Sidebar.
   * Returns a function that stops and clears it.
   */
  mount(el: HTMLElement, target: PropertyTarget): () => void;
  /** What `target` points at right now, if anything. */
  resolve(target: PropertyTarget): { doc: string; item?: string } | undefined;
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

export interface EditorContext {
  commands: CommandService;
  notify: NotifyService;
  data: DataService;
  properties: PropertiesService;
  menu: MenuService;
  area: {
    readonly id: string;
    /** Text shown next to the editor-type button. */
    setTitle(title: string): void;
  };
  // Still to come with Editor API v0 (phase 3): settings, motion, host. See docs/PLAN.md §6.2.
}
