# Universal Editor Suite — Product plan

What the app is for: a single, local, offline-first desktop application for creating and editing
documents of every kind: rich text, spreadsheets, slides, vector graphics, and
pixel images. Any of these can live in one file and appear inside one another.

> Status: the application framework is built (**Chimerikal**: a window of Areas like Blender's,
> Editors as Plugins, Commands, one Undo history, the Properties and Undo History
> editors, and the Data Visualizer); see [PLAN.md](PLAN.md). The Text Editor's Rich Text is
> built, with images but without grids; the Grid and Page editors below are not built yet. Architectural decisions have records in
> [`adr/`](adr/). Where this plan and the framework disagree, the framework and
> [PLAN.md](PLAN.md) are right.

---

## 1. Principles

1. **Few concepts, reused everywhere.** Before adding an editor, a subsystem, or
   a node type, ask whether it is really an existing one with extra controls.
   Slides are pages you can present. A chart is vector shapes generated from a
   grid. A document table is a grid. Masters, letterheads and headers/footers
   are a template layer. If it can be a mode or a view, it is not a new thing.
   This is the **generality review** every feature goes through
   ([PLAN.md §1.1](PLAN.md#11-generality-review-applies-to-every-feature)).
2. **Everything appears inside everything.** A report can hold a table and a
   drawing; a slide can show a chart bound to a spreadsheet range. Embeds are
   references, so an edit in one place updates every view of it.
3. **Local first.** No account, no server, no network required. Files are
   ordinary files the user owns.
4. **Never lose work.** Crash recovery is part of the core from the first release.
5. **Open.** MIT/Apache-2.0 code; a documented native format; import and export
   for the formats people already have.
6. **Ship small, ship often.** Each phase ends with something a person can use.
   Started by one developer, so scope is cut hard and deferred freely.

### Not in 1.0

Real-time or multi-device collaboration (one writer per file), version history,
Word/PowerPoint compatibility, macros, transitions/animations, speaker notes,
presenter view, video/audio, CMYK print output, mobile apps.

3D was on this list until 2026-12-23. There is now a viewer for it, a Plugin like any
other ([PLAN.md §7.14](PLAN.md)). It is for viewing. Modelling is out of scope, and 3D inside
texts and slides is still not in 1.0.

---

## 2. The model: three building blocks

Every file is a tree of objects built from three content types, plus one mode.
Each content type is a Document kind with its own Editor type (a Plugin), shown
in any Area like every other Editor.

> Naming: in [GLOSSARY.md](../GLOSSARY.md) **Grid** already means a Sequence of
> equal-length Sequences in the Data Visualizer. The Grid block below is a table of
> cells. Whether they become one term or the block gets another name is an open
> question (§9).

| Block | What it is | Where it shows up |
|---|---|---|
| **Text** | Plain text, and **Rich Text** built on it (called Flow until 2026-12-20): headings, lists, bold/italic, links, quotes, code, inline images, inline grids. Scrolls freely; later it can thread through linked text frames on pages. | The word processor; text boxes on pages |
| **Grid** | Cells holding a value (text or number, later a formula), with whole-cell styling. Merged cells, borders, shading. | Tables in documents and on pages; a spreadsheet is a grid in a full window |
| **Page** | A fixed-size canvas with a stack of layers. Each layer is either **vector** (shapes, paths, text frames, placed objects) or **pixel** (a bitmap). | Slides, drawings, photo editing, printed pages, templates |
| *Present* (mode) | Show pages one at a time, full screen. Arrow keys or clicker to step, Esc to exit. | Any document that has pages |

What falls out of this, with no extra subsystems:

| Familiar feature | Is really |
|---|---|
| Slideshow | Pages + Present mode |
| Slide master, letterhead, header/footer | A **template layer**: a shared layer drawn behind every page that uses it |
| Vector editor and image editor | One **Canvas** editor over a page's layers; tools act on vector or pixel layers |
| Document table | A grid placed in a flow |
| Chart | A **generated vector group** on a page, linked to a grid range and regenerated when the range changes. Restyling a bar is ordinary vector editing. |
| Print layout (later) | Generated pages, each with a text frame; the flow threads through them in order |
| Spreadsheet | A grid shown full-window, with formulas |

### Rules

- **Embeds are references.** Placing a grid range or chart somewhere places a
  view of it; "paste as copy" is explicit.
- **Large binaries live beside the model.** Images and pixel layers are stored
  as files of their own next to the Document's JSON in the Project folder
  (*built*: attachments, [format.md §5](format.md)); objects hold the path.
- **One theme per file.** Colours, fonts, text styles, cell styles and shape
  styles are shared by every block, so a heading, a chart and a slide agree.
- **Cells are values, not documents.** A grid cell has one value and one style.
  No lists, multiple paragraphs, or mixed formatting inside a cell. This keeps
  one grid component working identically in documents, on pages, and in sheets.

---

## 3. Architecture

```
┌─────────────────────────── Tauri 2 app (TypeScript UI, Rust host) ─────────────────────────┐
│  Shell (packages/shell): Areas · Workspaces · Editor-type menus · Command search ·          │
│         Notifications                                                                       │
│  Editors are Plugins (plugins/), all on the same Plugin API (packages/plugin-api):          │
│  ┌────────────┐ ┌────────────┐ ┌──────────────┐ ┌────────────┐ ┌────────────┐ ┌───────────┐ │
│  │ Text       │ │ Grid       │ │ Canvas       │ │ Present    │ │ Properties │ │ Undo      │ │
│  │ (planned)  │ │ (planned)  │ │ (planned)    │ │ (planned)  │ │ (built)    │ │ History   │ │
│  └────────────┘ └────────────┘ └──────────────┘ └────────────┘ └────────────┘ └───────────┘ │
│                          … and the Data Visualizer (built)                                  │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│  Core (packages/core): Documents and Selection · Commands · one Undo history · Keymap       │
│        built: themes · Find · clipboard · planned: search in every Document                 │
│  Layout (packages/layout-core): the Area layout and its pure operations                     │
├─────────────────────────────────────────────────────────────────────────────────────────────┤
│  File: a Project folder of Document files · the session · import/export · print and PDF     │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
          later: IronCalc (WASM) for formulas · Rust (Tauri side) or WASM for pixel hot paths
```

### 3.1 Stack

| Layer | Choice | Notes |
|---|---|---|
| App shell | **Tauri 2** (Rust host + the system webview) | Small installers and low memory, with a Rust side for native or heavy work. Each OS has its own webview, so rendering and text input need testing on each. ([ADR-0002](adr/0002-tauri-and-typescript.md)) |
| Language | **TypeScript** for the app and Plugins; Rust only in the Tauri host | Rust/WASM for hot paths arrives only where profiling demands it (pixel processing). |
| Shell UI | **SolidJS** | Plugins can use any UI library: an Editor gets plain DOM elements ([PLAN.md §6.2](PLAN.md)). |
| Rich text editing | **ProseMirror** (MIT), used directly; chosen by a spike | Flowing text, not paginated. ([ADR-0005](adr/0005-flowing-text-first.md)) |
| Document model | Documents in a `DataStore` with one Selection each; every change is a Command with arguments and one Undo step | No CRDT: one writer per file. ([ADR-0003](adr/0003-single-writer-operation-log.md)) |
| Formulas (Phase 2) | **IronCalc** prebuilt WASM package | Excel-compatible formulas without writing Rust. |
| Native file | A **Project folder**: one JSON file per Document, in the user's own folders | Readable, diffable, arranged in the Outliner. ([ADR-0006](adr/0006-project-folder.md), which replaces ADR-0004's SQLite file) |
| PDF export | The webview's print-to-PDF (*built*, PLAN.md §7.11) | WebView2 makes a PDF without a dialog. macOS, Linux and browsers use the print dialog, which saves PDFs; the macOS and Linux apps still need checking by hand. |
| Spellcheck | The system webview's spellchecker | Differs per OS. |
| Build | **Vite** + **npm workspaces**; the Tauri bundler for Windows, macOS and Linux installers | |
| Tests | **Vitest** with fast-check property tests; Playwright for end-to-end tests | |

Not chosen: Electron (the same Chromium everywhere, but about 100 MB more per
install and more memory; the core has nothing specific to Tauri, so switching
would replace only `apps/desktop`), a Rust core from day one (two toolchains
before the speed is needed), a custom canvas text engine for the first release
(a year or more of solo work before typing feels right).

### 3.2 Core services

- **Commands** (built). Every action is a named Command with arguments. Menus,
  Shortcuts, Command search, buttons and tests all run the same Commands. A
  Command that changes something takes everything in its arguments.
- **Undo/redo** (built). One linear history for every Document and the layout;
  each step keeps the Command call that made it, shown in the **Undo History**
  editor, where a call can be copied or run again. Typing and brush strokes must
  coalesce into single steps (not built yet).
- **Selection** (built for Items). One Selection per Document, shared by every
  Editor showing it, with an active Item. Text ranges and pixel regions are still
  to come, so that the Properties editor, the clipboard and "apply style" work in
  every block.
- **Properties** (built). The Properties editor shows the selected Item's Fields,
  described by its Document kind, and the focused Editor's own panels.
- **Clipboard** (built for Items, [PLAN.md §7.12](PLAN.md)). Cut, Copy, Paste, Duplicate and
  Delete are the same in every Editor; a Document kind says what its Items are as
  data and as text. Still to come: writing HTML and PNG/SVG where relevant, and
  files and whole Documents.
- **Search & replace** (planned) across all text in a file, including grid cells.

### 3.3 Saving and the file format

Built ([ADR-0006](adr/0006-project-folder.md), [PLAN.md §8.1](PLAN.md)):
- **The Project is a folder.** File › Open Folder… opens it; each Document is a file in it, named after the
  Document with its kind's extension (`Hall.scene.json`), and the user's folders inside it are kept.
- **Save button.** Files on disk change only on Save (Ctrl/Cmd+S), which writes the Documents changed since the
  last save. Save As… writes them all to another folder.
- **Crash recovery.** Unsaved changes are kept in the session file, saved every few seconds, so they come back
  after a crash or restart.
- **Document files** are JSON, `{ format: "chimerikal.document", version, kind, data }`, with a migration for
  every version bump, specified in [format.md](format.md).
- Import/export (built, PLAN.md §7.10) converts to and from the object model; it never touches the file format directly.
- Images are files of their own next to the JSON ([format.md §5](format.md)). Pixel layers will be too.

---

## 4. Scope by phase

Rough durations are for one developer working part-time-to-full-time; treat
them as ordering, not promises.

### Phase 0: Foundations

- Done: the npm-workspaces monorepo, the Chimerikal shell, the Plugin API,
  Commands, Undo, Documents with Selections, the Properties and Undo History
  editors, the Tauri 2 window, and the Data Visualizer as a first real Editor
  ([PLAN.md §11](PLAN.md)).
- Built: a workflow that tests and builds the desktop app on Windows, macOS and
  Linux (PLAN.md §9), and CI that checks Windows on every push and pull
  request, and all three at milestones and on request, with a licence check on every dependency the app ships (PLAN.md §11,
  milestone 0). To do: try those builds on a Mac and on Linux.
- Done: the flow-editing library is ProseMirror, picked with a spike: inline images, an embedded grid
  as a custom node, undo integration with our operation log, Chinese/Japanese
  input, right-to-left text and the accessibility tree ([ADR-0005](adr/0005-flowing-text-first.md)).
  To do: the same on macOS and Linux, with a real input method and a real screen reader.
- Built: tests that kill the process in the middle of a save, on all three OSes, and the description of the files on
  disk, [format.md](format.md) v0.

### Phase 1: Word processor (first release)

- **Text:** headings, paragraphs, lists, bold/italic/underline/strike, links,
  quotes, code blocks, text styles from the theme. *Built* (`plugins/text`, 2026-12-18), with a word count and
  the browser's own spellcheck.
- **Images:** inline, stored as image files next to the Document. *Built* (2026-12-18): from a file, pasted or
  dropped, with a width and a description.
- **Tables** (*built*, 2026-12-28, as Markdown has them: rows, columns and what side the text is on): grids inside the flow, holding values only (no formulas), with
  whole-cell styling, merged cells, borders and shading.
- **Files:** new/open/save/save as, recent files, crash recovery.
- **Import/export:** Markdown, HTML, plain text, from the menu or dropped on the app with their pictures (*built*, 2026-12-19: PLAN.md §7.10). PDF via print (*built*, 2026-12-19: PLAN.md §7.11).
- Find/replace (*built*, 2026-12-18, for every editor of text: PLAN.md §7.9), spellcheck, word count.
- Unsigned installers (Tauri bundler) for Windows, macOS and Linux on GitHub Releases, with an
  in-app "new version available" notice.
- *Exit:* write a 50-page report with images and tables, export it to PDF, and
  get it back after a crash.

### Phase 2: Spreadsheet

- Full-window grid view: multiple sheets per file, large sparse grids, freeze
  panes, sort/filter, fill handle, number formats, conditional formatting.
- Formulas via IronCalc, everywhere grids appear, including document tables.
- Grid-range embeds: a live range from a sheet placed in a document.
- CSV/TSV and XLSX import/export.
- *Exit:* track a budget with formulas and show a live summary range in a report.

### Phase 3: Pages, vector, and presenting

- Page objects with size presets (16:9 slide, A4/Letter, custom), a page
  sorter, and page thumbnails.
- Canvas editor with vector layers: shapes, pen, path editing, booleans, fills,
  gradients, strokes, groups, align/distribute, snapping, text frames.
- Template layers (masters, letterheads, headers/footers).
- Present mode.
- Charts as generated vector groups linked to grid ranges.
- SVG import/export; PNG export per page; PDF export of pages.
- *Exit:* build and present a 20-slide deck with a live chart; draw a logo and
  export it as SVG.

### Phase 4: Pixel layers

- Pixel layers on the same canvas: brushes (with pen pressure), eraser, fill,
  gradient, selections, masks, transform, crop, resize.
- Adjustments (levels, curves, hue/saturation) and filters; blend modes.
- Tiled, GPU-composited layers; Rust/WASM only for hot paths that need it.
- PNG, JPEG, WebP, TIFF import/export; PSD import (layers, best effort).
- *Brought forward* (2026-12-28): a small Image Editor for icons and textures: brush, eraser, line, rectangle, fill, pick,
  select, mirror and crop, on PNG files and on what Plugins hand over as grids ([PLAN.md §8.1](PLAN.md)). One layer, no blending,
  1024 × 1024 at most. It is no page yet: the Canvas editor takes its tools over.
- *Exit:* retouch a photo with layers and masks and export it.

### Phase 5: Print layout and 1.0

- The word processor gains real pages: a flow threads through linked text
  frames on generated pages, with template layers for headers and footers.
  Paginated documents can then be presented too.
- Accessibility audit, performance pass, localisation framework.
- *Exit:* 1.0 release.

### After 1.0 (candidates, not commitments)

Version history, DOCX/ODT/PPTX interop, speaker notes and presenter view,
formula-aware rich text in cells, scripting/plugins, code signing and
auto-update, multi-device sync.

---

## 5. Repository layout

Built parts are as in [PLAN.md §10](PLAN.md); the planned ones are marked.

```
universal-editor-suite/
├── apps/
│   └── desktop/          The host app: Vite front end and src-tauri (Rust host, packaging)
├── packages/
│   ├── layout-core/      The Area layout and its pure operations
│   ├── core/             Commands, Keymap, Undo, Documents and Selection
│   ├── plugin-api/       The only package Plugins import
│   ├── shell/            Areas, menus, Command search, Notifications, Properties renderer
│   └── cli/              planned: headless convert/inspect tool used by tests
├── plugins/              Editors, written against plugin-api only
│   ├── flow/        the word processor's text (ProseMirror)
│   ├── properties/  undo-history/  outliner/  data-visualizer/  demo-editors/
│   ├── example-documents/   example Documents as templates; development builds only
│   └── grid/  canvas/  present/      planned
├── docs/                 PLAN.md (framework), SUITE.md (this), adr/, design docs, format.md (files on disk)
├── mockups/  prototypes/ Design records
└── tests/                planned: corpus/ (files for import/export tests), golden/ (reference renders)
```

---

## 6. Quality

- **Command-sequence property tests:** random edits followed by undo all return
  to the start; save then open gives the same tree. (The layout engine already
  has these; recorded Command calls make the same possible for Documents.)
- **Crash-safety tests** (built, [format.md §4](format.md)): kill the process during save in a loop; the file and
  the recovery file must always open.
- **Import fuzzing** (built for Markdown, HTML and text): every importer parses untrusted files and is fuzzed.
- **Golden renders:** a corpus of documents is rendered headlessly and compared
  against reference images.
- **Performance budgets in CI:** typing latency in a 50-page document, file
  open time, and (Phase 2) recalculation time on a large sheet.
- **CI on all three OSes** from Phase 0 (built: `.github/workflows/ci.yml`).

---

## 7. Risks

| Risk | Mitigation |
|---|---|
| Scope: still five products' worth of features for one person | The three-block model removes whole editors; each phase ships alone; anything not needed for a phase's exit is deferred |
| Embedding a grid inside a third-party rich-text editor is awkward | Tested in the Phase 0 spike: our own grid works inside a ProseMirror node ([ADR-0005](adr/0005-flowing-text-first.md)) |
| Flowing-text editor can't grow into print layout | Print layout is designed as frames on pages (Phase 5), not as a feature of the editor library |
| Each OS has a different webview (Tauri), so text input, rendering and printing differ | Test every Editor on all three in CI and by hand; the core has nothing Tauri-specific, so the shell could change |
| Unsigned builds put users off | Clear install instructions per OS; revisit signing when there are users to justify the cost |
| Office files are what people actually have | Markdown/HTML first; XLSX in Phase 2; DOCX after 1.0 |
| Dependency licences (GPL would bind the app) | Licence check in CI; MIT/Apache/BSD/MPL only |

---

## 8. Security and privacy

- No telemetry. Any future crash reporting is opt-in.
- Importers are fuzzed; a malformed file cannot crash the app or run code. They run in the page, since reading
  HTML needs the browser's own parser, which workers do not have; a 50,000-word file takes about 0.1 s.
- Remote content (links, remote images) never loads without consent.

---

## 9. Next steps

1. ~~CI on three OSes and a licence check.~~ Done (2026-12-17).
2. ~~Editor-library spike (grid embed, IME, right-to-left text, screen reader),
   as an Editor type in this framework.~~ Done (2026-12-18): ProseMirror ([ADR-0005](adr/0005-flowing-text-first.md)).
3. ~~Crash-safety test of Project saves; `docs/format.md` v0 for Document files.~~ Done (2026-12-18).
4. ~~Undo steps that store a change instead of whole Documents ([ADR-0003](adr/0003-single-writer-operation-log.md)), before the Flow
   editor is built on them.~~ Done (2026-12-18, [PLAN.md §7.2](PLAN.md)).
5. ~~The Text Editor's Rich Text: styles, formats, lists, links~~, and ~~images beside the Document.~~ Done (2026-12-18).
   Next for it: grids in the text (after step 6). ~~PDF. Import and export.~~ Done (2026-12-19). ~~Find/replace.~~ Done (2026-12-18).
6. Decide the name of the Grid block, since **Grid** is already a Data Visualizer
   term ([GLOSSARY.md](../GLOSSARY.md)).
