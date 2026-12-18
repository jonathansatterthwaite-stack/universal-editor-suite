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
  | `.data.json` | `dataviz.data` | Data Visualizer |
  | `.scene.json` | `scene` | Demo editors |
  | `.text.json` | `text` | Demo editors |

- Folders inside are the user's own, up to 8 deep. Names that start with a dot and `node_modules` are skipped.
- Every other file is left alone, and so is one with a Document's extension that cannot be read: the app says why, and
  never writes over it.
- In a file name, `\ / : * ? " < > |` and control characters become `_`, and dots and spaces at the end are dropped.
  A name already in its folder gets a number: `Hall.001.scene.json`. Names that differ only in case count as the same,
  on every system, so a Project can be moved between them.

## 2. A Document file

UTF-8 JSON without a byte order mark, indented by two spaces, with a newline at the end:

```json
{
  "format": "chimerikal.document",
  "version": 1,
  "kind": "text",
  "data": { "text": "Notes" }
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
kind has to go on reading what it wrote before (an open point, §5).

## 3. What each kind holds

- **`text`**: `{ "text": string }`.
- **`flow`**: `{ "content": [block, ...] }`, in the form ProseMirror writes. A block is
  `{ "type", "attrs"?, "content"? }`:
  - `paragraph`, `heading` (`attrs.level`, 1 to 6) and `codeblock` hold text; `rule` holds nothing.
  - `quote` holds blocks. `bullets` and `numbers` (`attrs.start`) hold `item`s, and an `item` holds a paragraph, then
    any blocks.
  - Text is `{ "type": "text", "text", "marks"? }`, and `{ "type": "break" }` is a line break. A mark is
    `{ "type" }`: `bold`, `italic`, `underline`, `strike`, `code`, or `link` with `attrs.href`. Only `http`, `https`,
    `mailto` and `tel` addresses, and ones without a scheme, are shown as links.

  A file with a block or mark that is not listed here is kept as it is, and the editor says so instead of showing it.
- **`scene`**: `{ "width", "height", "background", "shapes": [...] }`. A shape is
  `{ "id", "name", "shape": "circle" | "square" | "triangle", "x", "y", "size", "color", "visible" }`. Places and sizes
  are in the scene's own pixels, and colours are CSS colours.
- **`dataviz.data`**: `{ "vars": [...], "pins": [...], "schemas": {...} }`.
  - A variable is a Collection with a `name`: `{ "id", "kind", "items": [...] }`, where `kind` is `list`, `tuple`,
    `set`, `dict`, `record` (with a `type`) or `linked`.
  - An item is `{ "id", "v" }`, with its key in `k` where the Collection has keys. `v` is a plain value or another
    Collection.
  - `schemas` says how to draw two variables as a graph ([GRAPH-REPRESENTATION.md](GRAPH-REPRESENTATION.md)).

Every `id` is unique in its Document.

## 4. Saving

A crash, or a killed process, must never lose work. Two things make sure of it.

**Each file is whole.** The desktop app writes `.<file name>.tmp` beside the file, puts it on the disk, then renames it
over the old one (`apps/desktop/src-tauri/whole-file`). Chrome and Edge do the same with a copy of their own. A file
therefore holds all of the old version or all of the new one. A `.tmp` file left by a crash can be deleted; the next
save of that file replaces it. In a browser, a crash while a *new* file is written can leave it empty.

**The files and the session agree.** A save goes in this order:

1. Decide where each changed Document goes. A new name is always one that no file has, not even a file that another
   Document is leaving in this save.
2. Write the session, with every open Document in it, and for each one the new file it is about to get (`to`).
3. Write the new and changed files.
4. Remove the old files of renamed and deleted Documents. One that cannot be removed is tried again at the next save.
5. If that set free a name a Document should have had (two that traded names, say), go round again.

So whenever the app dies, the session holds every Document as it was when Save was pressed, or newer. After a restart
the Documents come from the session. The next save takes over a new file the session had announced, if it holds exactly
what was being written, and finishes the rest.

A save of several files is not one step: after a crash, some files on disk may be new and others old until the next
save. Where names that differ only in case are one file (Windows and macOS, usually), a Document renamed from `hall` to
`Hall` keeps its one file, under the new name. (In a browser on macOS the file may keep the old case.)

**How it is tested.** `packages/shell/test/crash.test.ts` kills the app at each step of random saves, up to three times
in a row, on both kinds of disk, and checks that every Document is there and the user's own files are untouched.
`whole-file/tests/kill.rs` kills a real process in the middle of writing, 60 times. CI runs both on Windows, macOS and
Linux.

## 5. Open points

- A version for `data`, per kind, with migrations declared by its Plugin.
- Images and other large binary data as files of their own, referenced by path.
- Files changed outside the app are read again only when the folder is opened again. Until then a save writes over such
  a change if the Document was changed in the app too.
