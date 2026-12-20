# ADR-0006: A Project is a folder of Document files

Status: accepted (2026-12-15), built. Replaces the native-file part of [ADR-0004](0004-sqlite-file-format.md).

## Context

The user wants the app to manage a project on their disk, and saving to keep it as a folder structure they can
see and arrange: the Outliner already shows a folder like VS Code's explorer. ADR-0004 planned one SQLite file per
document instead, which hides the structure inside a database.

## Decision

- The **Project** is the folder the app has open (File › Open Folder…). Its Documents are files in it, one per
  Document, named after the Document with its kind's extension (`Hall.scene.json`). Folders inside are the user's
  own and are kept as they are.
- A Document kind declares its `extension` in its Plugin's manifest; files with that ending are opened as its
  Documents. A kind with no extension cannot be saved in a Project.
- A file holds `{ "format": "chimerikal.document", "version": 1, "kind": "...", "data": ... }`, as readable
  JSON, so it can be read, diffed and kept in version control.
- Plain text is the exception (since 2026-12-20): a Text's file is the text itself, so any text file in the folder can be
  opened, edited and saved as it is, and other programs can read what was written here. Such a file opens when the user
  asks for it, not with the folder: a folder may hold thousands that have nothing to do with the app.
- Data is plain text too (since 2026-12-20): a Python, JSON or JavaScript file, which the app reads and never runs. What code has no
  place for goes in a small file beside it, `.view.json`, which moves with it. The alternatives were worse: comments that hold
  settings break when someone edits them, and an envelope makes a file no other program can use.
- **Save** (Ctrl+S) writes only the Documents changed since they were opened or saved. A new Document goes in the
  Project's top folder; a renamed one moves to its new name in the same folder. The app never writes over a file
  it did not open. Opening another Project closes the open Documents (asking first if any are unsaved) and clears
  Undo, as Blender does on loading a file.
- What the user does to the folder in the app (since 2026-12-20: making folders, and moving, renaming and deleting files and
  folders) waits for Save as well. Everything on the disk then changes at one moment, which the user chooses, and all of it
  can be undone until then. Save asks before it deletes files that are not Documents.
- Files are read and written through the files service (the File System Access API in Chrome and Edge; Rust in
  the desktop app): each writes a copy and swaps it in when it is complete.
- Unsaved changes survive a crash or restart in the session file (PLAN.md §8), which is the crash recovery
  SUITE.md planned.

## Alternatives

- SQLite, one file per document (ADR-0004): atomic and fast for big data, but the structure is hidden and it needs a
  native module on every OS.
- Changing the folder at once, as VS Code does: expected from a file manager, but then moving a Document with unsaved changes
  saves half of what was done, and Undo has to change the disk.
- One JSON file for the whole Project: simple, but a single change rewrites everything and nothing can be arranged
  in folders.

## Consequences

- The structure on disk is what the Outliner shows, and other tools (Git, a file manager) can work with it.
- Large binary data needs files of its own next to the JSON, referenced by path. Images have them since 2026-12-18
  ([format.md §5](../format.md)).
- A save of several files is not atomic as a whole: each file is complete, but a failure part-way leaves some
  Documents saved and others not, and the app says which. The session is written first and knows what the save was
  doing, so a crash part-way loses nothing and the next save finishes it ([format.md §4](../format.md)).
- Files changed outside the app while it runs: an open plain file is read again when the user comes back to the window,
  unless it was changed here too. The other Documents are not read again until the folder is opened again. Save never writes
  over a file that another program changed without asking, whatever kind it is.
