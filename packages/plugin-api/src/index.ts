/**
 * The public, versioned contract between the host and editors (docs/PLAN.md §6.2). Types only: an editor
 * imports nothing else from the framework, so it can be written with any UI library, or none.
 */

export const API_VERSION = '0.10.28';

/**
 * The parts of an Area. There is no Sidebar or footer: an Area shows one thing, its Main region. Details about
 * what an Editor shows go to the Properties editor, as the Document kind's Fields and the Editor's own Editor panels.
 */
/**
 * `toolbar`: put plain `<button>`s in it, with `aria-pressed` for the Tool in use, and an `<hr>` between groups. The host
 * draws them, so every Toolbar looks the same. Since 0.10.26.
 */
export type RegionId = 'header' | 'toolbar' | 'main';

/**
 * How an Area is shaped, so an editor can switch to another layout of the same content, as Blender's Timeline is a
 * strip. `wide`: at least 3 times as wide as high and under 240 px high, such as a strip along the bottom. `tall`: the
 * same turned on its side. `regular`: anything else. Since 0.10.2.
 */
export type AreaShape = 'wide' | 'tall' | 'regular';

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
  /**
   * The main region's size and shape, once when it is first laid out and then at most once per animation frame as
   * it changes. `shape` (since 0.10.2) is the same for every editor, so the app's editors switch layouts at the same
   * moment; the host also puts it on each region element as `data-shape`, for CSS.
   */
  resize?(size: { w: number; h: number; shape: AreaShape }): void;
  /** The Area gained or lost focus. */
  activate?(): void;
  deactivate?(): void;
  /** Serializable state, saved with the Area. */
  getState(): S;
  dispose(): void;
  /** For an editor of text: Find and Replace (Ctrl+F, Ctrl+H) work in it. Read once, after `mount`. Since 0.10.8. */
  find?: FindTarget;
  /**
   * For an editor in which something can be selected that is no Item of its Document, such as one value in a file that
   * another Plugin's kind describes only as a whole. While it is there, the keys, the Edit menu and `editMenu` go here
   * and not to the kind's `clipboard`. It may come and go (a getter). Since 0.10.28.
   */
  clipboard?: EditorClipboard;
}

/** Cut, Copy, Paste, Duplicate and Delete for what is selected in an editor. Each change is one Undo step. */
export interface EditorClipboard {
  /** Nothing is selected: only a Paste may be for this. */
  empty?: boolean;
  /** The text of what is selected; undefined for nothing. */
  copy(): string | undefined;
  /** False: that is for the kind's own `clipboard`. */
  paste(text: string): boolean | void;
  duplicate(): void;
  /** `cut`: it was copied first. */
  remove(cut?: boolean): void;
  /** Select everything there is. */
  all?(): void;
}

/** Where a match is: from where to where in one of the editor's texts (`FindTarget.texts`), in UTF-16 units. */
export interface FindMatch {
  text: number;
  from: number;
  to: number;
}

/**
 * What an editor does for Find and Replace. The host draws the bar, decides what matches, counts and goes round. It
 * calls `data.flush` first, so the text on screen is the Document's, and looks again when the Document changes.
 * Since 0.10.8.
 */
export interface FindTarget {
  /**
   * The text to look in, in reading order. A match never goes from one into the next, so give each paragraph or cell
   * its own. Anything that is not text, such as a picture, counts as one `\ufffc`.
   */
  texts(): string[];
  /** What is selected, or where the caret is (`from` equals `to`). Undefined for nowhere. */
  at(): FindMatch | undefined;
  /** Mark these and no others; `active` is the index of the current one, or -1. An empty list when Find closes. */
  show(matches: readonly FindMatch[], active: number): void;
  /** Select a match and bring it into view, without taking the focus. */
  select(match: FindMatch): void;
  /** Replace these (in order) by the same text, as one Undo step. Left out: the text can only be searched. May come and go (a getter), as the text is locked. */
  replace?(matches: readonly FindMatch[], by: string): void;
  /** Give the text the focus back, with its selection as it is. */
  focus(): void;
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
  /** Whether it ran: there is such a Command, and its `when` is true. */
  run(id: string, args?: unknown): boolean;
  /** Run one for what it returns; undefined if it did not run. Since 0.10.15. */
  call(id: string, args?: unknown): unknown;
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
  /**
   * Documents were added, removed, renamed or made another kind, or a kind's code loaded (so `items` and Properties
   * may say more). `cause: 'undo'`: one is gone because making it was undone, not because it was deleted. Since 0.10.14.
   */
  | { type: 'documents'; cause?: 'undo' };

export interface DataService {
  documents(): DocumentInfo[];
  info(doc: string): DocumentInfo | undefined;
  /**
   * The Document's data: plain JSON, read-only. Change it with `change` or `set`. Since 0.10.5 it is frozen, so
   * changing it in place throws, and after a change the parts that stayed the same are the same objects.
   */
  get(doc: string): Json | undefined;
  /** Add a Document (for example a new scratch Document) and return its id. */
  add(doc: { kind: string; name: string }, data: Json): string;
  /**
   * One Undo step: `edit` changes a copy of the data, which then replaces it. If `edit` returns a value,
   * that value replaces the data instead. The step holds only what differs.
   */
  change(doc: string, label: string, edit: (draft: any) => unknown): void;
  /**
   * Make a Document one of another kind, as one Undo step: the same Document, with its id and name, and `data` as that
   * kind has it. Its file in the Project gets that kind's extension at the next save. Since 0.10.14. `name`: another name
   * for it, as for a plain file that gets another ending. Since 0.10.17.
   */
  convert(doc: string, kind: string, data: Json, label: string, name?: string): void;
  /** Set one value by JSON Pointer (RFC 6901), as one Undo step. Quick however big the Document is. */
  set(doc: string, pointer: string, value: Json, label?: string): void;
  /**
   * Show what a value would be while the user drags something, in every editor. It is no Undo step, and the next one takes its place. When
   * they let go, call `endPreview`, then make the change. Anything else that changes the Document ends it too. Since 0.10.24.
   */
  preview(doc: string, pointer: string, value: Json): void;
  /** Back to how the Document really is. Since 0.10.24. */
  endPreview(doc: string): void;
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
  /**
   * The Document this editor starts with (editors only): `saved`, the one in its state, if it is still there; none if
   * that was deleted or it showed none (`null`); else the first one of `kind`. Since 0.10.14. `plain` as in `selector`.
   */
  initial(kind: string | readonly string[], saved: string | null | undefined, o?: { plain?: boolean | readonly string[]; pictures?: boolean }): string | undefined;
  /** Say which Document this editor shows (undefined for none). Focusing its Area makes that Document active. */
  show(doc: string | undefined): void;
  /**
   * Make a Document the active one now, as when the user picks it in the Outliner. It stays out of sight if no editor
   * shows it: to put it in one, run the Command `data.show` with `doc`, or `data.new` or `data.duplicate` with
   * `show: true`. If no editor on screen can, the next one opened for its kind does. Since 0.10.12.
   */
  setActive(doc: string): void;
  onChange(listener: (e: DataEvent) => void): () => void;
  /**
   * An edit is going on that is not in the Document yet, such as typing. `commit` puts it there with `change` or a
   * Command, as one Undo step. Call this at every key press with the same function: the host runs it once, after a
   * pause, or as soon as something needs the Document as it really is (Undo, Save, a change from elsewhere, closing
   * the app). Since 0.10.6.
   */
  defer(doc: string, commit: () => void): void;
  /** Commit what is still going on in a Document now, as when an editor loses the focus or closes. Since 0.10.6. */
  flush(doc: string): void;
  /**
   * Every Document kind: id, title from its manifest, the templates a new one can start from (`data.new` with
   * `template`), and since 0.10.9 the formats it can be read from (`data.import` with `format`) and written to
   * (`data.export` with `doc` and `format`). Since 0.10.28 also the editors that can show one, the one made for it
   * first (`data.show` with `editor`). Since 0.10.1.
   */
  kinds(): {
    editors: { id: string; title: string }[];
    id: string; title: string; extension?: string; transient?: boolean;
    /** Its file is its text (the manifest's `plain`). Since 0.10.17. */
    plain?: boolean;
    /** Its Documents have pictures to paint (the manifest's `pictures`). Since 0.10.28. */
    pictures?: boolean;
    /** New does not offer it (the manifest's `retired`). Since 0.10.28. */
    retired?: boolean;
    templates: { id: string; title: string }[];
    formats: { id: string; title: string; import?: boolean; export?: boolean }[];
  }[];
  /**
   * A Document's Items as a tree, for an outline (the Outliner): from its kind's `items`, or for a kind without
   * code, the fields of its data by JSON Pointer. Empty for a kind that describes Items but cannot list them.
   * Since 0.10.1.
   */
  items(doc: string): OutlineItem[];
  /** The pictures in a Document that can be painted, from its kind's `pictures`. Since 0.10.28. */
  pictures(doc: string): PictureInfo[];
  /** One of them as it is now. The same data gives the same one: never change its cells in place. Since 0.10.28. */
  picture(doc: string, item: string): Picture | undefined;
  /** Give a layer of a picture other cells, as many as it had, as one Undo step. The error says why, if the kind refuses. Since 0.10.28. */
  paint(doc: string, item: string, layer: string, cells: Uint32Array, label: string): void;
  /**
   * Cut, Copy, Paste, Duplicate and Delete for a right-click menu, for what is selected in the Document the user is
   * working on; empty if its kind has no `clipboard`. `delete: false`: the editor has a Delete of its own. The keys
   * need nothing from an editor, but Delete does: run `edit.delete` for it. Since 0.10.22.
   */
  editMenu(o?: { delete?: boolean }): MenuItemSpec[];
  /** Where an Item stands in the text of a plain Document, if its kind says so (`place`). Since 0.10.17. */
  place(doc: string, item: string): { from: number; to: number } | undefined;
  /** The innermost Item at a place in the text of a plain Document, if its kind says so (`itemAt`). Since 0.10.26. */
  itemAt(doc: string, at: number): string | undefined;
  /**
   * Draw the Document selector into `el` (editors only): the Document this editor shows (`show`), a menu of the
   * other Documents of `kind`, its name to rename it, and New, Duplicate and Delete, as Blender's data-block
   * selector. Picking another Document calls `pick`; the editor then shows it. When the Document shown is deleted,
   * `pick` gets undefined, never another Document: the user chooses what comes next. If Undo brings it back, `pick` gets
   * it again. While the editor shows none, the selector says so in `empty` (the editor's main element), with New, the
   * Documents there are and the kind's templates. Keep in the editor's state that it shows none (`doc: null`), so it
   * opens that way too (`initial`). Returns a function that takes it out. Since 0.10.1.
   *
   * `kind` may be a list, for an editor that shows several kinds; the first is the one to offer first. Since 0.10.13.
   * `plain`: it also shows every other Document whose file is its text, as `data.text`. Since 0.10.17. A list of
   * endings, such as `['.json']`: only those of a kind whose files have one of them. Since 0.10.28.
   * `pictures`: it also shows every Document with pictures to paint, as `data.pictures`. Since 0.10.28.
   */
  selector(el: HTMLElement, o: { kind: string | readonly string[]; plain?: boolean | readonly string[]; pictures?: boolean; pick(doc: string | undefined): void; empty?: HTMLElement }): () => void;
}

/** What a template's Document holds. `data` is called for each Document made from it. */
export interface DocumentTemplate {
  id: string;
  data(): Json;
  /** The files its data refers to, by reference (see `AttachmentsService`). Since 0.10.7. */
  attachments?(): Record<string, Blob>;
}

/**
 * Reads a Document of one kind from a file of another app's format, and writes one as such a file. The host shows the
 * dialogs, makes the Document (one Undo step, `data.new`) and writes the file. Since 0.10.9.
 */
export interface DocumentFormat {
  id: string;
  /**
   * The file as a Document's data. The file is from anywhere: take nothing in it for granted, and never load what it
   * points to. Throw an Error that says what is wrong if it cannot be read at all.
   */
  read?(file: Blob, host: FormatHost): Promise<Json>;
  /** The Document as a file. */
  write?(doc: { name: string; data: Json }, host: FormatHost): Promise<Blob | string>;
}

/** What the host gives a format while it reads or writes one file. */
export interface FormatHost {
  /** The text in a file, whichever character set it is in. */
  text(file: Blob): Promise<string>;
  /** Keep a file that was inside the one being read, such as a picture: the reference to put in the data. */
  keep(file: Blob, name?: string): Promise<string>;
  /**
   * A file that came with the one being read, by an address in it, such as `images/moon.png`: from the same dropped
   * folder, or dropped or picked together. Undefined if there is none, and for an address on the web. Since 0.10.11.
   */
  beside(address: string): Promise<File | undefined>;
  /** A file the Document being written refers to, or undefined if it cannot be found. */
  attachment(ref: string): Promise<Blob | undefined>;
  /** Tell the user, in a short sentence, about something that did not come along. */
  warn(message: string): void;
}

/** One Item in an outline of a Document. Its id is the Item id the Selection and Properties use. */
export interface OutlineItem {
  id: string;
  name: string;
  /** A short word for what it is, such as "list" or "circle". */
  type?: string;
  children?: OutlineItem[];
  /** JSON Pointer to its name in the data, if it can be changed there, as in a `PropertyRow`. Since 0.10.26. */
  rename?: string;
  /** Items in it that have no row of their own: it is highlighted while one of them is selected. Since 0.10.18. */
  holds?: string[];
}

// ---- Properties: Panels of Fields, described by a Document kind and drawn by the host ----

/**
 * How a value is edited. Numbers can be dragged as well as typed. Since 0.10.19:
 * `factor` and `percent` are numbers drawn as a bar that fills, from 0 to 1 and from 0 to 100 unless `min` and `max` say
 * otherwise; `date` is text such as `2026-12-31`; `lines` is a list of texts, one on each line. Since 0.10.20: `file` is the
 * reference of an attachment (AttachmentsService), and choosing another file keeps that and sets its reference.
 */
export type FieldType = 'text' | 'number' | 'factor' | 'percent' | 'boolean' | 'choice' | 'color' | 'date' | 'lines' | 'file';

export interface Field {
  /** JSON Pointer to the value inside the Document's data. Editing the Field sets it there. */
  path?: string;
  /** A computed value to show instead of reading `path`. A Field without a `path` is read-only. */
  value?: Json;
  label: string;
  /** Defaults to the type of the current value. */
  type?: FieldType;
  /** What it is for, in a tooltip. Since 0.10.19. */
  description?: string;
  readonly?: boolean;
  /** Text on several lines. Since 0.10.19. */
  multiline?: boolean;
  /** An empty text is refused. Since 0.10.19. */
  required?: boolean;
  /** A number or date that may be left empty, which is `null`. Since 0.10.19. */
  optional?: boolean;
  /**
   * For a value that is not simply a place in the data: the Command that changes it. It gets the Document as `doc`, the
   * Item as `item`, `args`, and the new value under the name `arg`. Since 0.10.19.
   */
  command?: { id: string; arg: string; args?: Record<string, Json> };
  min?: number;
  max?: number;
  step?: number;
  /** Only whole numbers: another one is rounded. Since 0.10.18. */
  whole?: boolean;
  unit?: string;
  options?: { value: string; label?: string }[];
  /** The files a `file` can be, as media types with commas between them, such as `image/png,image/jpeg`. Since 0.10.20. */
  accept?: string;
}

export interface PropertyPanel {
  title: string;
  fields: Field[];
  /** Since 0.10.19. */
  list?: PropertyList;
}

/**
 * A list in the data, such as the shapes of a Drawing: a row for each, and buttons to add, remove and move them. The host
 * does all of that, each one Undo step, so the kind only says what is there. Since 0.10.19.
 */
export interface PropertyList {
  /** JSON Pointer to the list in the data. One that is not there yet is made by the first thing added. */
  path: string;
  /** What one of them is called, such as "shape". */
  noun: string;
  /** One for each value in the list, in its order. There may be fewer: the host says how many more there are. */
  rows: PropertyRow[];
  /** What can be added, at the end. With more than one, the button opens a menu. Without any, there is no button. */
  add?: { label: string; value: Json }[];
  /** False when none can be taken out, or moved. */
  remove?: boolean;
  move?: boolean;
  /** Said while the list is empty, or why nothing can be added. */
  note?: string;
}

export interface PropertyRow {
  name: string;
  /** JSON Pointer to the name, if it can be changed. */
  rename?: string;
  /** A short word beside the name, such as "circle". */
  detail?: string;
  /** Its most important value, edited in the row itself. */
  field?: Field;
  /** What is shown below the list while this row is picked. */
  fields?: Field[];
  /** The Item it is, if it is one: it is selected with the row, where that does not change what Properties shows. */
  item?: string;
}

/** A property that the user gave a Document or an Item: a Field with its value. Since 0.10.19. */
export interface CustomProperty {
  name: string;
  type: Exclude<FieldType, 'lines' | 'file'>;
  value: Json;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  whole?: boolean;
  unit?: string;
  multiline?: boolean;
  /** What a `choice` can be. */
  choices?: string[];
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
  /**
   * Where the user's own properties of an Item, or of the Document, are kept: a JSON Pointer to a list of
   * `CustomProperty`, which may not be there yet. Properties shows them, and adds and removes them. Undefined, or no
   * `custom` at all: it has no place for them. Keep what is there through every change. Since 0.10.19.
   */
  custom?(data: Json, item?: string): string | undefined;
  /** A short name for an Item, such as "Blur". */
  itemName?(data: Json, item: string): string | undefined;
  /** The data of a new, empty Document of this kind (`data.new`). Without it, a new one starts as `{}`. Since 0.10.1. */
  create?(): Json;
  /** Its Items as a tree, for the Outliner. Since 0.10.1. */
  items?(data: Json): OutlineItem[];
  /**
   * For data that says one thing in two ways, such as a file's text and the values read from it, or that a file may
   * leave parts out of, to fill them in. The host calls it as the Document is read, and with
   * the data after every change, before anyone sees it, and takes what it returns: part of the same Undo step. Return
   * `data` itself if nothing has to follow. `was`: the data before the change, if there was any. `name`: the Document's,
   * for a kind whose file's ending says something. Throw to refuse the change; the message is shown. Since 0.10.17.
   */
  settle?(data: Json, o: { was?: Json; name: string }): Json;
  /** For a plain kind: where an Item stands in the text, so the Text Editor can go there. Since 0.10.17. */
  place?(data: Json, item: string): { from: number; to: number } | undefined;
  /** For a plain kind: the innermost Item that is at a place in the text, so the caret can select it. Since 0.10.26. */
  itemAt?(data: Json, at: number): string | undefined;
  /** Its Items can be cut, copied, pasted, duplicated and deleted, in every editor that shows them. Since 0.10.22. */
  clipboard?: ItemClipboard;
  /** What in it can be painted, for the Image Editor. Say so in the manifest too (`pictures`). Since 0.10.28. */
  pictures?: KindPictures;
  /**
   * For a kind that is `binary` in the manifest: its file is not text, but says the same as one. `read` gives the text
   * for the bytes, or throws what is wrong with them, and `write` the bytes for the text. `read` of what `write` gave is
   * the same text again: by that the host knows whether another program changed the file. Since 0.10.28.
   */
  file?: { read(bytes: Uint8Array): Promise<string>; write(text: string): Promise<Uint8Array> };
}

// ---- Pictures: what can be painted, cell by cell ----

/**
 * Something in a Document that is a grid of cells, each holding one thing: the pixels of an image, or the ground and the
 * heights of a map. The kind says what is in the cells and puts painted ones back in its data; the editor that paints
 * them needs to know nothing else about it. Since 0.10.28.
 */
export interface Picture {
  width: number;
  height: number;
  /** All of the same size, the lowest one first. */
  layers: PictureLayer[];
}
export interface PictureLayer {
  id: string;
  name: string;
  /**
   * What a cell can be: it then holds the place of its value in this list. Without it a cell holds a colour, as the
   * pixels of a canvas do: red in the lowest byte, then green, blue and opacity.
   */
  values?: PictureValue[];
  /** Row by row, from the top left. */
  cells: Uint32Array;
  /** What a cell is where something was cut out of it: 0 if left out, which for a colour is nothing at all. */
  blank?: number;
  /** How much of it covers the layers below it while they are all shown, from 0 to 1 (the default). */
  opacity?: number;
  /** Only to see by, such as where things stand on a map: it is not painted. */
  fixed?: boolean;
}
export interface PictureValue {
  /** What it is in a Command's arguments. It stays the same when values are added. */
  id: string;
  name: string;
  /** `#rrggbb`. A picture put in this layer gives each cell the value whose colour is most like its own. */
  color: string;
  /** Nothing is there: the layers below show through. */
  empty?: boolean;
}
export interface PictureInfo {
  /** The Item it is, or `''` if it is the whole Document. It is shown when that Item, or one in it, is selected. */
  item: string;
  name: string;
}
export interface KindPictures {
  list(data: Json): PictureInfo[];
  get(data: Json, item: string): Picture | undefined;
  /**
   * For pictures that also go by something outside the Document, such as values that another file defines: whatever stands
   * for it now. The host keeps a picture until its Document or this is another.
   */
  version?(): unknown;
  /**
   * The data with other cells in one layer, as many as there were. Return the data; you may change the one given. Throw
   * an Error to refuse; its message ends the sentence “That was not painted: …”.
   */
  paint(data: Json, item: string, layer: string, cells: Uint32Array): Json;
}

/**
 * What a Document kind does for Cut, Copy, Paste, Duplicate and Delete. The host has the keys, the Edit menu, the
 * clipboard and the Undo steps, and selects what comes in. Throw an Error to refuse; its message ends the sentence
 * “That was not done: …”. Since 0.10.22.
 */
export interface ItemClipboard {
  /** The Items as plain data, for `paste` in any Document of this kind, and as text, for other apps and other kinds. */
  copy(data: Json, items: string[]): { data: Json; text: string } | undefined;
  /**
   * Put Items in, after or into the selected Item `at`, and say which they are now: they need ids and names of their
   * own. `from.data` is what `copy` gave; `from.text` is text from anywhere, so take nothing in it for granted.
   * Return the data; you may change the one given.
   */
  paste(data: Json, from: { data: Json } | { text: string }, at?: string): { data: Json; items: string[] };
  /** The data without these Items. */
  remove(data: Json, items: string[]): Json;
  /** Its editors show it when several Items are selected, so Select All makes sense. */
  many?: boolean;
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
  /** When it was last opened, in milliseconds since 1970. Since 0.10.26. */
  opened?: number;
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
  /** A file's bytes, with its type where the name says it. Since 0.10.7. */
  readBlob(folder: string, path: string): Promise<Blob>;
  /** Write a whole file, making the folders on its path. Needs `allowWrite`. A Blob since 0.10.7. */
  write(folder: string, path: string, data: string | Blob): Promise<void>;
  /** Delete a file, or a folder with everything in it; one that is already gone is no error. Needs `allowWrite`. A folder since 0.10.15. */
  remove(folder: string, path: string, kind?: FolderEntry['kind']): Promise<void>;
  /** Make a folder, and those on its path; one that is there already is no error. Needs `allowWrite`. Since 0.10.15. */
  makeFolder(folder: string, path: string): Promise<void>;
  /**
   * Move a file or a folder, or give it another name. The folder it goes to has to be there, and nothing at `to`: look
   * first. Needs `allowWrite`. Since 0.10.15.
   */
  move(folder: string, from: string, to: string, kind: FolderEntry['kind']): Promise<void>;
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

/** Something in the Project's folder, as it will be once everything is saved. Since 0.10.15. */
export interface ProjectEntry extends FolderEntry {
  /** What the next Save does to it. A deleted one is listed until then. */
  change?: 'new' | 'moved' | 'deleted';
  /** For one that was moved or renamed: where it is on the disk. */
  was?: string;
}

/**
 * The Project is the folder on disk the app has open (File › Open Folder…). Each of its Documents is a file in it,
 * named after the Document, with its kind's extension; folders inside it are kept as the user made them. Only Save
 * changes the folder: it writes every Document changed since it was opened or saved, and makes, moves and deletes what
 * the user did. Until then every path here is where a thing will be, not where it is on the disk.
 *
 * Commands change it, each as one Undo step: `project.newFolder { path }`, `project.rename { path, name }`,
 * `project.move { paths?, docs?, to }` and `project.delete { paths?, docs? }`.
 */
export interface ProjectService {
  /** The open Project's folder, if any. */
  folder(): FolderInfo | undefined;
  /** The folders that were open before this one, the last one first. Open one with `open(id)`. Since 0.10.23. */
  recent(): FolderInfo[];
  /** Where a Document is saved in the Project. Undefined if it has not been saved yet. */
  pathOf(doc: string): string | undefined;
  /**
   * The file in the Project that a Document only shows, such as a 3D model that was opened to look at. Undefined once the
   * Document was changed: then it is one of its own. Since 0.10.26.
   */
  looksAt(doc: string): string | undefined;
  /** The kinds of Document the file at `path` can be opened as (`project.openFile`, `as`), the usual one first. Since 0.10.26. */
  opensAs(path: string): string[];
  /**
   * Which editor a double-click on the file at `path` opens, by its `ending`, and those that could: what Preferences ›
   * File Types says. `project.fileType { ending, editor }` changes it. Undefined for the file of one of the app's own
   * Documents, and for one without an ending. Since 0.10.28.
   */
  opensIn(path: string): { ending: string; editor?: string; editors: { id: string; title: string }[] } | undefined;
  /** Whether `project.close` can close a Document: it can be opened again from its file. Since 0.10.26. */
  canClose(doc: string): boolean;
  /** The Document saved at `path`, if it is open. */
  docAt(path: string): string | undefined;
  /** The folder in the Project a Document is in, or will be saved in: '' for the top one. Since 0.10.15. */
  dirOf(doc: string): string;
  /** What is directly inside a folder of the Project ('' is the top one), in no particular order. Needs the `files` permission. Since 0.10.15. */
  list(path: string): Promise<ProjectEntry[]>;
  /** Another number than before once `list` may say something else: list again then. Since 0.10.15. */
  revision(): number;
  /** Size and date of a file in the Project. Needs the `files` permission. Since 0.10.15. */
  stat(path: string): Promise<FileStat>;
  /** Changed since it was opened or last saved (a new Document is always unsaved). */
  unsaved(doc: string): boolean;
  /** Open a folder as the Project: a remembered one by id, or one the user picks. Call it from a click. */
  open(folder?: string): Promise<boolean>;
  /** Write the changed Documents. Asks for a folder if no Project is open. Call it from a click or a key press. */
  save(): Promise<boolean>;
  /** The Project, a path or what is unsaved changed. Returns a function that stops listening. */
  onChange(f: () => void): () => void;
}

// ---- Attachments ----

/**
 * Files that belong to a Document but are not JSON, such as pictures. The data holds a reference to one, a string
 * such as `attachment:images/moon-3f2a9c1b0d4e.png`: a path from the folder the Document is saved in. Any string in the
 * data that starts with `attachment:` is one. A plain Document, whose file is its text, has the path itself in that text
 * (`images/moon-3f2a9c1b0d4e.png`, as an address in it is written): the host knows its own files by the end of their name.
 * The host writes the files with the Document at Save, and keeps them with
 * the session until then. Since 0.10.7.
 */
export interface AttachmentsService {
  /** Keep a file and get the reference to put in a Document's data. The same file again gets the same one. */
  add(file: Blob, name?: string): Promise<string>;
  /** The file, or undefined if it cannot be found or read now. */
  get(doc: string, ref: string): Promise<Blob | undefined>;
  /** A file that was missing may be there now. Returns a function that stops listening. */
  onChange(f: () => void): () => void;
}

// ---- 3D pictures ----

/**
 * A 3D picture in an editor of the Plugin's own, drawn by the app with the code of the 3D Viewer: light, shadows, a grid,
 * a camera the user turns, and **crowds**, which are many things that look alike. It is for showing what a Plugin has in
 * its data (a simulation, a map, a graph), and draws nothing by itself: the Plugin says what is where, then `draw`s.
 * Y is up, and a thing that is not turned looks along Z, as in a 3D Scene. Since 0.10.27.
 */
export interface View3DService {
  /** Rejected, with the reason, if the app or the computer cannot show 3D. The canvas must not have been drawn on. */
  open(canvas: HTMLCanvasElement, options?: View3DOptions): Promise<View3D>;
}
export interface View3DLook {
  /** `#rrggbb` */
  background?: string;
  /** In percent. */
  light?: number;
  /** Lines on the ground, as far apart as suits what can be seen. */
  grid?: boolean;
  shadows?: boolean;
}
export interface View3DOptions extends View3DLook {
  camera?: Camera3D;
  /** Something changed that the Plugin did not do, so `draw` soon: the user turned the view, or a model was read. */
  need(): void;
  /** The file behind a reference in a crowd's `object`. Without it no model can be shown. */
  file?(ref: string): Promise<Blob | undefined>;
}
export interface Camera3D { at: [number, number, number]; to: [number, number, number] }
export interface Box3D { min: [number, number, number]; max: [number, number, number] }

/** What everything in a crowd looks like: one of `shape`, `mesh` and `object`. */
export interface CrowdLook {
  /** One unit in size. */
  shape?: 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane';
  /** Triangles: three numbers a corner. Without `indices` every three corners are one, and without `normals` it has flat sides. */
  mesh?: { positions: Float32Array; indices?: Uint32Array; normals?: Float32Array; uvs?: Float32Array };
  /**
   * An object of a 3D Scene, as its Document holds it: a shape or a model file, with its animation Layers. Its own place
   * does not count. Every one in the crowd has its own time and its own values of the scene's Custom Properties (`pose`),
   * so each can do something else. Shape keys stay at rest.
   */
  object?: Json;
  /** On a `mesh` with `uvs`. Call `Crowd.repaint` after drawing on it. */
  picture?: HTMLCanvasElement;
  /** The material of a model that takes the colour of each one, by name. Without it a model keeps its own colours. */
  tint?: string;
  /** Not lit: for signs, beams and flashes. */
  glow?: boolean;
  /** From 0 to 1 (the default, not see-through). */
  opacity?: number;
}
/** Where each one is, in lists by index. Lists may be longer than `count` needs, and are copied. */
export interface CrowdItems {
  count: number;
  /** x, y, z of each. */
  at: Float32Array;
  /** x, y, z, w of a quaternion for each. */
  turn?: Float32Array;
  /** x, y, z of each: how many times its own size. */
  size?: Float32Array;
  /** r, g, b of each, from 0 to 1, as in `#rrggbb`. */
  color?: Float32Array;
  /** For an `object` with Layers: the time of each, in seconds, and values for its formulas by name. */
  pose?: { time: Float32Array; values: Record<string, Float32Array> };
}
export interface Crowd {
  set(items: CrowdItems): void;
  repaint(): void;
  /** Its size at rest, once it is there. */
  box(): Box3D | undefined;
  /** Why it cannot be shown. */
  problem(): string | undefined;
  remove(): void;
}
export interface Lines3D {
  /** Six numbers a line, from and to, and for the colours r, g, b of both ends. */
  set(count: number, at: Float32Array, colors: Float32Array): void;
  remove(): void;
}
export interface View3D {
  look(look: View3DLook): void;
  crowd(look: CrowdLook): Crowd;
  /** `glow`: their light is added to what is behind them, so black ones cannot be seen. */
  lines(o?: { opacity?: number; glow?: boolean }): Lines3D;
  draw(): void;
  resize(width: number, height: number, ratio: number): void;
  camera(): Camera3D;
  /** Look at all of a box, from `from` (a direction, from the middle outwards) or from where the view is now. */
  frame(box: Box3D, from?: [number, number, number]): void;
  /** How many pixels something of one unit takes at a place. 0 behind the camera. */
  pixels(x: number, y: number, z: number): number;
  /** The first one of these crowds under a place in the canvas, in pixels from its top left corner. */
  pick(x: number, y: number, crowds: readonly Crowd[]): { crowd: Crowd; index: number } | undefined;
  dispose(): void;
}

// ---- Undo history ----

export interface HistoryStep {
  /** Its own number: a later step has a higher one. Since 0.10.21. */
  id: number;
  /** The `id` of the step before it, or 0 for Start. Two steps after the same one are on different timelines. Since 0.10.21. */
  after: number;
  label: string;
  /** The Document it changed; none for a change to the layout or to the Project's folder. */
  doc?: string;
  /** It changed the Project's folder: files and folders made, moved or deleted. Since 0.10.15. */
  project?: boolean;
  /** The Command call that made it; none if the data was changed outside a Command. */
  call?: CommandCall;
}

/**
 * The app's one Undo history: every Document's changes and the layout's, in the order they happened. A change made after
 * an Undo splits it: what was undone stays, on another **timeline**. `steps`, `position` and `goTo` are about the
 * timeline the app is on.
 */
export interface HistoryService {
  /** Oldest first. The first `position()` steps are applied; the rest can be redone. */
  steps(): HistoryStep[];
  position(): number;
  /** Undo or redo until `position` steps are applied. 0 is the oldest state kept. */
  goTo(position: number): void;
  /** The steps of every timeline, in the order they were made. Since 0.10.21. */
  all(): HistoryStep[];
  /** Go to just after a step on any timeline, by its `id`; 0 is Start. Since 0.10.21. */
  goToStep(id: number): void;
  /** A small picture of the Workspace as it was after a step, as an image address, if there is one. Since 0.10.21. */
  picture(id: number): string | undefined;
  /** Returns a function that stops listening. */
  onChange(f: () => void): () => void;
}

// ---- Menus ----

export type MenuItemSpec =
  | 'separator'
  | { header: string }
  /** `tooltip` shows beside the menu; as a function, it is asked each time it is about to show. Since 0.10.21. */
  | { label: string; detail?: string; checked?: boolean; disabled?: boolean; run?: () => void; tooltip?: string | Tooltip | (() => string | Tooltip | undefined) };

export interface MenuService {
  /** Open the standard popup menu below `anchor` (or at a viewport point). */
  open(anchor: HTMLElement | { x: number; y: number }, items: MenuItemSpec[]): void;
}

/** The menus in the top bar of a main window. More menus (such as Area header menus) can use the same service later. */
export type TopBarMenu = 'file' | 'edit' | 'view' | 'window' | 'help';
/**
 * Where a menu item goes: a top bar menu, or `search`, which has no button and only adds the item to Command search
 * (F3). Command search offers every item of every menu, so put a Command there when it runs as it is (it finds its
 * Document or Selection itself) but belongs in no top bar menu. Since 0.10.4.
 */
export type MenuId = TopBarMenu | 'search';

/**
 * One item in a named menu, such as File > Open Folder…. An item runs a Command, so the menu shows the Command's
 * title, key and whether it can run now, and choosing it is the same as any other way of running it.
 */
export interface MenuEntry {
  menu: MenuId;
  command: string;
  args?: unknown;
  /** Defaults to the Command's title. */
  label?: string;
  /** A key that does the same though it is not in the Keymap, to show beside it. Since 0.10.22. */
  keys?: string;
  /** Items are sorted by order (default 50); a separator goes between different groups. */
  order?: number;
  group?: string;
  /** Shows a check mark when true. */
  checked?: () => boolean;
}

// ---- Tooltips ----

/**
 * One picture in a tooltip. `image` is a URL: PNG, JPEG, WebP, SVG or an animated GIF (shown still with Reduced
 * Motion). `svg` is inline markup, a diagram that can use the theme's tokens (`var(--accent)`, `currentColor`), so
 * it follows the theme; scripts and event attributes are taken out. `draw` is anything else: it gets an empty
 * element of the given size, and may return a function to stop (an animation frame, a timer). With Reduced Motion an
 * animated image or SVG shows its first frame only, so make the first frame the one that explains. Since 0.10.3.
 */
export type TooltipMedia =
  | { image: string; alt: string; width?: number; height?: number; /** Default: a `.gif` URL is animated. */ animated?: boolean }
  | { svg: string; alt: string; width?: number; height?: number }
  | { /** `still`: Reduced Motion is on, so draw one frame. */ draw(el: HTMLElement, opts: { still: boolean }): void | (() => void); alt: string; width: number; height: number };

/** A rich tooltip. Every part is optional; plain text works as a `title` does. Since 0.10.3. */
export interface Tooltip {
  /** The first line, in bold. */
  title?: string;
  /** What it does, in plain text; line breaks are kept. */
  text?: string;
  /** A shortcut to show, such as `Ctrl+Z`. */
  shortcut?: string;
  /** The Command it runs: its shortcut is shown, and its id when the user turns Command Tooltips on. */
  command?: string;
  /** The arguments it runs that Command with, if its shortcut depends on them. Since 0.10.6. */
  args?: unknown;
  media?: TooltipMedia | TooltipMedia[];
  /** Code, in the monospace font, at the end. */
  code?: string;
  /** Its widest, in pixels (default 360). */
  width?: number;
}

/**
 * The app's tooltips (docs/PLAN.md §7.8). The shell draws them all in the theme, including plain `title`
 * attributes, after the delay set in Preferences. Since 0.10.3.
 */
export interface TooltipService {
  /**
   * Give an element a tooltip. A function is called each time it is about to show, so it can say what is true then;
   * returning `undefined` shows none. Replaces the element's `title` while set. Returns a function that takes it off.
   */
  set(el: Element, tip: string | Tooltip | (() => string | Tooltip | undefined)): () => void;
  /**
   * Show an element's tooltip after the usual delay, though the pointer is elsewhere: for the row of a list that the
   * arrow keys came to. An element that takes the keyboard focus itself does this without being asked. Since 0.10.26.
   */
  show(el: Element): void;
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
  /** Since 0.10.7. */
  attachments: AttachmentsService;
  settings: SettingsService;
  /** Since 0.10.3. */
  tooltips: TooltipService;
  /** Since 0.10.27. */
  view3d: View3DService;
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
  /** As for a Field in Properties, but `lines`. */
  type: Exclude<FieldType, 'lines' | 'file'>;
  default: Json;
  title: string;
  description?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** For `choice`. */
  options?: { value: string; label?: string }[];
  /** Not shown in Preferences: it is changed in another way. Since 0.10.28. */
  hidden?: boolean;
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
  /**
   * `was`: ids this Editor type has taken the place of. An Area saved with one opens this, with the state it had then.
   * For Plugins the app starts with. Since 0.10.13.
   *
   * `shows`: the kinds of Document it can show, as it tells `data.selector`. `*` is every plain one, as text, and
   * `*.json` every plain one whose files end so, for an editor that reads what is in them. The app then opens this
   * editor for such a Document when none on screen can show it. `:pictures` is every one with pictures to paint. Since 0.10.28.
   */
  editors?: { id: string; title: string; regions?: RegionSpec[]; minSize?: { w: number; h: number }; was?: string[]; shows?: string[] }[];
  /**
   * `transient`: its Documents mirror something outside the app (a folder on disk) and are read again from there,
   * so they are not saved with the session. `extension` (such as `.scene.json`): its Documents are saved in the
   * Project as files with this ending, and files with it are opened as its Documents. `plain`: its data has a `text`,
   * and its file is that text and nothing else, every character of it, line endings included. `extension` is then the
   * ending a new one gets. Such files are opened when the user asks, keep their own ending, and go by their whole name
   * (`data.csv`). Since 0.10.16. `opens`: the other endings that open as this kind; `*` is any text file that no kind
   * names. Since 0.10.17.
   *
   * What the text of a plain Document has no place for goes in its data as `beside`, an object. It is saved in a file
   * of its own beside the other one (`Skills.py.view.json`), which comes along wherever that goes. Since 0.10.17.
   */
  documentKinds?: {
    id: string; title: string; transient?: boolean; extension?: string; plain?: boolean; opens?: string[];
    /** With `plain`: its file is no text, and the kind's `file` turns it into one and back, as for `.png`. Since 0.10.28. */
    binary?: boolean;
    /** Its Documents can have pictures to paint (`DocumentKind.pictures`). Since 0.10.28. */
    pictures?: boolean;
    /** Another kind has taken its place: its files still open, but New does not offer it. Since 0.10.28. */
    retired?: boolean;
    /** Ids and extensions this kind had before: what was saved with one is read as this kind. Since 0.10.14. */
    was?: { id: string; extension?: string }[];
  }[];
  /**
   * Documents to start from, of its own kinds or another Plugin's: New offers them beside an empty one, under their
   * `title`, which also names the Document made. `open`: one is made when the app starts with no saved session (a
   * first run, or `?fresh`), as Blender's startup file opens a scene. Their data comes from the code (`templates`).
   * Since 0.10.1.
   */
  templates?: { id: string; kind: string; title: string; open?: boolean }[];
  /**
   * Formats of other apps that Documents of a kind are imported from and exported to, each with the endings of its
   * files, such as `.md` (the first is the one it writes). The code (`formats`) has `read` for `import` and `write` for
   * `export`. They are in the File menu, the Document selector and the Outliner. Since 0.10.9.
   *
   * `print`: what `write` gives is a whole HTML page that needs no other file, or plain text (by its ending), and the
   * host prints it and makes PDFs of it. The page's own print rules (`@page`, `@media print`) win over the host's paper
   * and margins. Since 0.10.10.
   *
   * `opens`, with `import`: such a file in the Project's folder is one to look at. Opening it there reads it into a
   * Document that is saved, as a new file, only once the user changes it. The file itself is never written. Since 0.10.25.
   */
  formats?: { id: string; kind: string; title: string; extensions: string[]; import?: boolean; export?: boolean; print?: boolean; opens?: boolean }[];
  /** Running one loads the Plugin first. The Plugin registers the code in `activate`. */
  commands?: { id: string; title: string; when?: string }[];
  keymap?: { key: string; command: string; args?: Json; when?: string }[];
  menus?: { menu: MenuId; command: string; args?: Json; label?: string; order?: number; group?: string }[];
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
  /**
   * The module with the Plugin's code, relative to the manifest. A Plugin installed from a folder needs it, and it
   * must be one ES module with no imports (bundle everything into it); the Plugins built into a host app are
   * loaded the way the host app says.
   */
  main?: string;
  /**
   * What the Plugin asks to use. The user sees it before installing, and the host's services check it. Only
   * `files` exists now: without it, `ctx.files` refuses every call.
   */
  permissions?: string[];
  contributes?: PluginContributions;
}

/** What the host gives a Plugin when it activates: the app's services, not tied to any Area. */
export interface PluginContext {
  plugin: { readonly id: string; readonly name: string };
  commands: CommandService;
  /** In the Status bar of the window the user is working in. */
  notify: NotifyService;
  data: Omit<DataService, 'show' | 'selector' | 'initial'>;
  settings: SettingsService;
  menus: MenusService;
  files: FilesService;
  /** Since 0.10.7. */
  attachments: AttachmentsService;
  project: ProjectService;
  history: HistoryService;
}

/** A Plugin's code: its main module's exports. */
export interface PluginModule {
  /** One for each Editor type in the manifest. */
  editors?: EditorType<any>[];
  /** One for each Document kind in the manifest that describes its Items itself. */
  documentKinds?: DocumentKind[];
  /** One for each template in the manifest. Since 0.10.1. */
  templates?: DocumentTemplate[];
  /** One for each format in the manifest. Since 0.10.9. */
  formats?: DocumentFormat[];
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
