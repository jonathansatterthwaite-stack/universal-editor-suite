# Files on disk, v0

What the app writes in a Project folder, for anyone reading or making these files with another tool. "v0" is this
description; the files themselves say `"version": 1`. The decision behind it is
[ADR-0006](adr/0006-project-folder.md), and the code is `packages/shell/src/project.ts`.

## 1. The Project folder

- A Project is an ordinary folder. There is no index or settings file in it: what it holds is what its files say.
- Each Document is one file, named `<Document name><extension>`. The extension says its **kind**. Kinds come from
  Plugins (`documentKinds` in `plugin.json`), and the longest extension that fits wins:

  | Extension | Kind | Plugin |
  |---|---|---|
  | `.py`, `.json`, `.js` | `dataviz.data` | Data Visualizer (see "Data as code", §3) |
  | `.scene.json` | `scene` | Demo editors |
  | `.3d.json` | `scene3d` | 3D Viewer |
  | `.png` | `image` | Image Editor (see "Files that are not text" below) |
  | `.md`, `.markdown` | `markdown` | Text Editor (Rich Text) |
  | `.richtext.json` | `richtext` | Text Editor (Rich Text until 2026-12-28; still read and written, but New does not make it) |
  | `.txt`, or any other | `text` | Text Editor (see "Plain files" below) |

  A kind whose files had another extension still reads them (`was` in `plugin.json`), and gives them the new one at the
  next save: until 2026-12-20, `richtext` was `flow`, with `.flow.json`, a `text` was JSON, with `.text.json`,
  and a `dataviz.data` was JSON in the form of §2, with `.data.json`.

- **Plain files.** A Text's file is its text and nothing else (`plain` in `plugin.json`), and so are a Rich Text's (Markdown) and a Data Document's. Files like that, such as `.txt`,
  `.md`, `.csv` and source code, are not opened with the folder, but one at a time when the user asks. They have to be UTF-8
  and at most 2 MB. Every character is kept: line endings, also where they are mixed, and a byte order mark. A new line gets
  the ending most others have. The Document goes by the file's whole name (`data.csv`); a name without an ending gets `.txt`
  when it is first saved, a Rich Text `.md`, and Data `.py`. A kind can take other endings too (`opens`), and `*` is any that no kind names.

- **Files that are not text.** An Image's file is a PNG, as any program writes it (`binary` in `plugin.json`). The app holds it as text (§3), and the kind's
  `file` turns one into the other. It is opened one at a time too. The colours come back exactly; an app's own chunks in the file, such as its resolution, are kept.
  A PNG with 16 bits a colour or with animation is refused, since saving would lose that.

- **Beside a plain file.** What the text of a plain file has no place for is in a second file, named after it with
  `.view.json` at the end: `party.py.view.json`. It is `{ "format": "chimerikal.view", "version": 1, "data": {...} }`, and is there only if there is
  something to keep. The app moves, renames and deletes it with its file, and does not list it. If it cannot be read, the app
  says so and opens the file without it. If one that belongs to nothing here is in the way, a move or a rename is refused.

- Folders inside are the user's own, up to 8 deep. Names that start with a dot and `node_modules` are skipped.
- Every other file is left alone, and so is one with a Document's extension that cannot be read: the app says why, and
  never writes over it.
- In a file name, `\ / : * ? " < > |` and control characters become `_`, and dots and spaces at the end are dropped.
  A name already in its folder gets a number: `Hall.001.scene.json`. Names that differ only in case count as the same,
  on every system, so a Project can be moved between them.

## 2. A Document file

Every kind but the plain ones (§1) is saved like this:

UTF-8 JSON without a byte order mark, indented by two spaces, with a newline at the end:

```json
{
  "format": "chimerikal.document",
  "version": 1,
  "kind": "scene",
  "data": { "width": 800, "height": 600, "background": "#ffffff", "shapes": [] }
}
```

| Key | What it is |
|---|---|
| `format` | Always `chimerikal.document`. |
| `version` | The version of this envelope, a whole number. A file with a higher one than the app knows is not opened. |
| `kind` | The Document kind. It must agree with the extension. |
| `data` | The Document itself, any JSON value. Its shape belongs to the kind. |

The Document's name is not in the file: it is the file's name. Selections, undo steps and window layouts are not
either; they belong to the session. Other keys beside these four are ignored, and are gone after the next save.

A change to the envelope raises `version`, with code that reads every earlier version. Nothing versions `data` yet: a
kind has to go on reading what it wrote before (an open point, §6).

## 3. What each kind holds

A Document may also have the user's own `properties`, in the order they are shown:
`[{ "name", "type", "value", ... }]`. In `scene`, `scene3d` and `richtext` they are a key of the data, and each shape or object of a scene can have its own. For
`text`, `markdown` and `dataviz.data` they are in the file beside it (`.view.json`).

| `type` | `value` | More, all optional |
|---|---|---|
| `number`, `factor`, `percent` | a number; 65% is `65` | `min`, `max`, `step`, `unit`, `whole` |
| `text` | a string | `multiline` |
| `choice` | one of `choices` | `choices`, a list of strings |
| `boolean` | `true` or `false` | |
| `color` | `"#rrggbb"` | |
| `date` | `"2027-01-15"`, or `""` for none | |

An entry of another shape is kept, and shown only by its name.

- **`text`**: `{ "text": string }` in the app and in the session; its file is that string.
- **`markdown`**: the same, and the text is Markdown (CommonMark, with tables and `~~strike~~`). What it means is read from it each time and never
  stored: the headings and pictures among its Items are places in that reading. An edit goes back into the text and changes only the words
  that differ. A picture that was added is an attachment (§5), by its path in the text: `![Two moons](images/moons-3f2a9c1b0d4e.png)`, or
  `<img src="…" width="…">` when it has a width.
- **`richtext`**: `{ "content": [block, ...] }`, in the form ProseMirror writes. A block is
  `{ "type", "attrs"?, "content"? }`:
  - `paragraph`, `heading` (`attrs.level`, 1 to 6) and `codeblock` (`attrs.language`) hold text; `rule` holds nothing.
  - `table` holds `row`s, the first with the names of the columns; a `row` holds `cell`s, as many in each (`attrs.align`: `left`, `center`,
    `right` or `null`); a `cell` holds what a paragraph does.
  - `quote` holds blocks. `bullets` and `numbers` (`attrs.start`) hold `item`s, and an `item` holds a paragraph, then
    any blocks.
  - Text is `{ "type": "text", "text", "marks"? }`, and `{ "type": "break" }` is a line break. A mark is
    `{ "type" }`: `bold`, `italic`, `underline`, `strike`, `code`, or `link` with `attrs.href`. Only `http`, `https`,
    `mailto` and `tel` addresses, and ones without a scheme, are shown as links.
  - `{ "type": "image", "attrs": { "src", "alt", "width" } }` is a picture among the text. `src` is an attachment (§5),
    `alt` says what it shows, and `width` is in pixels, or `null` for the picture's own.

  Left out, `level` and `start` are 1, `alt` and `language` are empty, and `width` and `align` are `null`. The app fills them in as it reads the file,
  and writes them when the Document is next changed and saved.

  A file with a block or mark that is not listed here is kept as it is, and the editor says so instead of showing it.
- **`scene`**: `{ "width", "height", "background", "shapes": [...] }`. A shape is
  `{ "id", "name", "shape": "circle" | "square" | "triangle", "x", "y", "size", "color", "visible", "opacity"? }`. `opacity` is in percent, 100 if left out. Places and sizes
  are in the scene's own pixels, and colours are CSS colours.
- **`scene3d`**: `{ "background", "light", "length", "objects": [...] }`. `light` is in percent, and `length` is after how many
  seconds everything starts again, or `null`.
  - An object is `{ "id", "name", "visible", "color", "position", "rotation", "scale", "keys"?, "layers": [...] }` with either a
    `shape` (`box`, `sphere`, `cylinder`, `cone`, `torus`, `plane`) or a `model`. The three places are `{ "x", "y", "z" }`, Y is up, and
    `rotation` is in degrees. `keys` has the shape keys that are not 0, by name.
  - A `model` is `{ "file", "clips", "parts", "keys", "size", "plain"? }`. `file` is an attachment (§5). The rest says what is in the
    file, so that it need not be opened to list it; it is written when the file is chosen.
  - A layer is `{ "id", "name", "type", "on", "weight", "weightBy"?, "mix": "over" | "add", "speed", "start" }`. They apply in order.
    A `clip` has also `clip`, `repeat` (`loop`, `bounce`, `once`) and `follow`. A `motion` has `moves` (`rotation`, `position`, `scale`,
    `key`), `part`, `chain`, `key`, and the formulas `x`, `y` and `z`.
  - A formula is arithmetic on `t` (seconds), `i`, `pi` and the names of the user's own number properties. The app reads
    it and **never runs it as code**.
- **`dataviz.data`**, data as code: the file is Python, JSON or JavaScript, and its ending says which. The app reads it and **never runs it**.
  - Read are the collections given to a name at the top level: `scores = [12, 7, 31]`, `const scores = [12, 7, 31]`, or the
    keys of a JSON object. A JSON file that is a list, or an object with plain values among its keys, is one collection, `data`. Functions, imports and names
    given anything else are left alone.
  - In Python: `[]`, `()`, `{}`, `{k: v}`, `set()`, `LinkedList(...)`, and a record, `Creature(name='Sprig')`: a call of a name with a capital,
    with only named fields. In JavaScript: `[]`, `new Map([...])`, `new Set([...])`, `Object.freeze([...])` for a tuple, `new LinkedList(...)`, and
    `{}` for a record.
  - Any other value, such as `os.getcwd()`, is kept as the code it is.
  - A change writes again only what it changed. Comments, spacing, line endings and the rest of the program stay. The app
    reads the new text before it uses it, and refuses the change if it does not say what was asked for.
  - New files are written so that they run: the classes they use are defined at the top.
  - What cannot be read, such as a bracket without its end, is said with its line, and what can be read is shown. Until it is put right, that part
    (in JSON, the whole file) can be changed only in the text. At most 256 KB is read for showing; a longer file is text only.
  - Beside it (`.view.json`): the user's own `properties` (below), and `{ "schemas": {...} }`, how to draw two variables as a graph ([GRAPH-REPRESENTATION.md](GRAPH-REPRESENTATION.md)).

  In the app and the session it is `{ "text", "lang", "vars", "pins", "beside"? }`, with what the text holds in `vars`:
  - A variable is a Collection with a `name`: `{ "id", "kind", "items": [...] }`, where `kind` is `list`, `tuple`,
    `set`, `dict`, `record` (with a `type`) or `linked`.
  - An item is `{ "id", "v" }`, with its key in `k` where the Collection has keys. `v` is a plain value or another
    Collection.

- **`image`**: `{ "text": string }` in the app and in the session; its file is a PNG. The text is `image <width> <height>`, then a line for each
  chunk of the file that is kept (`keep <type> <base64>`), then one for each row: base64 of its pixels, red, green, blue and see-through, with `=` before it, or
  with `*` before it if runs of the same pixel are written as a count and the pixel. So a change is a change to a few rows. At most 1024 × 1024 pixels, in any shape.

Every `id` is unique in its Document.

## 4. Saving

A crash, or a killed process, must never lose work. Two things make sure of it.

**Each file is whole.** The desktop app writes `.<file name>.tmp` beside the file, puts it on the disk, then renames it
over the old one (`apps/desktop/src-tauri/whole-file`). Chrome and Edge do the same with a copy of their own. A file
therefore holds all of the old version or all of the new one. A `.tmp` file left by a crash can be deleted; the next
save of that file replaces it. In a browser, a crash while a *new* file is written can leave it empty.

**The files and the session agree.** A save goes in this order:

1. Make, move and delete what the user arranged in the Outliner, one at a time and in the order that was done (see below).
2. Decide where each changed Document goes. If the file it has no longer holds what the app last read or wrote there, another
   program changed it: the user is asked first, and a no leaves that file as it is.
   The session keeps a short number for what each file held (`seen`), so this works after a restart too. A new name is always one that no file has, not even a file that another
   Document is leaving in this save.
3. Write the session, with every open Document in it, and for each one the new file it is about to get (`to`).
4. Write the new and changed files. The attachments of a Document (§5) go before the Document itself.
5. Remove the old files of renamed and deleted Documents. One that cannot be removed is tried again at the next save.
6. If that set free a name a Document should have had (two that traded names, say), go round again.

So whenever the app dies, the session holds every Document as it was when Save was pressed, or newer. After a restart
the Documents come from the session. The next save takes over a new file the session had announced, if it holds exactly
what was being written, and finishes the rest.

**Folder changes.** Folders made, and files and folders moved, renamed or deleted, wait for a save in the session's
`project.changes`, a list of `{ op: "make" | "move" | "delete", … }` with paths as they were at that point in the list. Before
each one the session is written, with that change marked `started`, so a save that died in the middle of one can tell whether
it was done, and go on from there. When a Document goes to another folder without its whole folder, its pictures go there
first, as copies. If what should move or go is not there any more, there is nothing to do. Before a folder is deleted, the pictures of the
Documents in it are kept in the app, so that Undo can bring those Documents back whole. The browser has no way to move a
folder, so there it is copied and the old one is removed once the copy is complete.

**Files that are only looked at.** A model file (or any file whose format says `opens`) that is opened from the folder becomes a Document with no
file, and there is nothing to save until it is changed; the session marks it with `look`: the file's path, size and date. If another
program changes the file, it is read again. Once changed, it is saved as any new Document is, in the same folder and with its own copy of the file (§5). The app never writes to the file it came from.

A save of several files is not one step: after a crash, some files on disk may be new and others old until the next
save. Where names that differ only in case are one file (Windows and macOS, usually), a Document renamed from `hall` to
`Hall` keeps its one file, under the new name. (In a browser on macOS the file may keep the old case.)

**How it is tested.** `packages/shell/test/crash.test.ts` kills the app at each step of random saves, up to three times
in a row, on both kinds of disk, and checks that every Document is there with its pictures, and the user's own files are untouched.
`whole-file/tests/kill.rs` kills a real process in the middle of writing, 60 times. CI runs both on Windows, macOS and
Linux.

## 5. Attachments: pictures and other files of a Document

A file that is not JSON stays a file of its own, and the Document's `data` holds a string that says where it is:

```
attachment:images/moon-3f2a9c1b0d4e.png
```

- After `attachment:` comes a path from the folder the Document is in, with `/` between names. `..` is allowed, but
  not out of the Project.
- This is the same for every kind. Any string in `data` that starts with `attachment:` is a reference, so the app can
  save and copy the files without knowing the kind.
- Files added in the app go in `images/`, or `files/` for anything that is not a picture. Their names end in 12
  hexadecimal digits made from what they hold. One name therefore always means one content: a picture used twice is
  stored once, and a save never writes over a file. Files you put in the folder yourself can have any name.
- Until the first save, added files are kept in the browser's own database, beside the session, so a restart does not
  lose them.
- Save As… copies them to the new folder. A file that cannot be found is named in a message, and the reference stays.
- **The app never deletes these files from the Project** by itself. A picture taken out of a Document stays on the disk, since
  Undo, or a Document that is not open, may still need it.
- Addresses on the web are not references, and nothing is loaded from them.

## 6. Open points

- A version for `data`, per kind, with migrations declared by its Plugin.
- A way to list and remove attachments that no Document in the Project refers to.
- Files changed outside the app are read again only when the folder is opened again. Until then a save writes over such
  a change if the Document was changed in the app too.
