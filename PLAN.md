# Universal Editor Suite — Plan

A single, local, offline-first desktop application for creating and editing
documents of every kind: rich text, spreadsheets, slides, vector graphics, and
pixel images. Any of these can live in one file and appear inside one another.

> Status: planning. The decisions here were settled in a design review; each
> architectural one has a record in [`docs/adr/`](docs/adr/).

---

## 1. Principles

1. **Few concepts, reused everywhere.** Before adding an editor, a subsystem, or
   a node type, ask whether it is really an existing one with extra controls.
   Slides are pages you can present. A chart is vector shapes generated from a
   grid. A document table is a grid. Masters, letterheads and headers/footers
   are a template layer. If it can be a mode or a view, it is not a new thing.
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
presenter view, video/audio/3D, CMYK print output, mobile apps.

---

## 2. The model: three building blocks

Every file is a tree of objects built from three content types, plus one mode.

| Block | What it is | Where it shows up |
|---|---|---|
| **Flow** | Rich text: headings, lists, bold/italic, links, quotes, code, inline images, inline grids. Scrolls freely; later it can thread through linked text frames on pages. | The word processor; text boxes on pages |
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
  as content-addressed blobs (hash → bytes) inside the file; objects hold the hash.
- **One theme per file.** Colours, fonts, text styles, cell styles and shape
  styles are shared by every block, so a heading, a chart and a slide agree.
- **Cells are values, not documents.** A grid cell has one value and one style.
  No lists, multiple paragraphs, or mixed formatting inside a cell. This keeps
  one grid component working identically in documents, on pages, and in sheets.

---

## 3. Architecture

```
┌──────────────────────────── Electron app (TypeScript) ─────────────────────────────┐
│  Shell: windows/tabs · panels · menus · command palette · inspector · preferences  │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐            │
│  │ Flow editor  │  │ Grid editor  │  │ Canvas editor│  │ Present mode │            │
│  │ (editor lib) │  │              │  │ vector/pixel │  │              │            │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘            │
├─────────┴─────────────────┴─────────────────┴─────────────────┴────────────────────┤
│  Core: document model · commands · undo/redo (operation log) · selection · theme   │
│        clipboard · search · blob store                                             │
├────────────────────────────────────────────────────────────────────────────────────┤
│  File: .ues (SQLite) · crash recovery · import/export (Markdown, HTML, text, PDF)  │
└────────────────────────────────────────────────────────────────────────────────────┘
          later: IronCalc (WASM) for formulas · Rust/WASM for pixel hot paths
```

### 3.1 Stack

| Layer | Choice | Notes |
|---|---|---|
| App shell | **Electron** | Same Chromium on every OS: identical rendering and editing behaviour. ([ADR-0002](docs/adr/0002-electron-and-typescript.md)) |
| Language | **TypeScript only** for now | One toolchain for a solo developer and contributors. Rust/WASM arrives only where profiling demands it (pixel processing). |
| Flow editing | An existing MIT-licensed rich-text library (ProseMirror, Tiptap or Lexical; chosen in Phase 0) | Flowing text, not paginated. ([ADR-0005](docs/adr/0005-flowing-text-first.md)) |
| Document model | Our own typed object tree; edits are commands recorded in an **operation log** | Gives undo/redo. No CRDT: one writer per file. ([ADR-0003](docs/adr/0003-single-writer-operation-log.md)) |
| Formulas (Phase 2) | **IronCalc** prebuilt WASM package | Excel-compatible formulas without writing Rust. |
| Native file | **SQLite**, one file per document | Atomic saves, blobs, scales to big sheets and images. ([ADR-0004](docs/adr/0004-sqlite-file-format.md)) |
| PDF export | Chromium's print-to-PDF | Basic page layout until Phase 5 print layout. |
| Spellcheck | Electron's built-in spellchecker | |
| Build | pnpm workspaces; electron-builder for Windows, macOS and Linux | |

Not chosen: Tauri (different webview per OS), a Rust core from day one (two
toolchains before the speed is needed), a custom canvas text engine for the
first release (a year or more of solo work before typing feels right).

### 3.2 Core services

- **Commands.** Every action is a named command with arguments. Menus,
  shortcuts, the command palette, and tests all call the same commands.
- **Undo/redo.** Commands append to an operation log; undo applies the inverse.
  Typing and brush strokes coalesce into single steps.
- **Selection.** A set of (object, range/region) pairs, so the inspector,
  clipboard and "apply style" work in every block.
- **Clipboard.** Writes our own format plus HTML, plain text, and PNG/SVG
  where relevant; reads them back.
- **Search & replace** across all text in a file, including grid cells.

### 3.3 Saving and the file format

- **Save button.** The file on disk changes only on Save (Ctrl/Cmd+S).
- **Crash recovery.** Unsaved changes are written to a separate recovery file
  every few seconds; after a crash the app offers to restore them.
- **`.ues` file** (working name): a SQLite database with
  - `meta`: format version, app version, title, thumbnail;
  - `objects`: the document tree as typed JSON rows;
  - `blobs`: content-addressed images and pixel-layer data.
- The format is versioned and specified in `docs/format.md`, with a migration
  for every version bump.
- Import/export converts to and from the object model; it never touches the
  file format directly.

---

## 4. Scope by phase

Rough durations are for one developer working part-time-to-full-time; treat
them as ordering, not promises.

### Phase 0: Foundations (3–4 weeks)

- Monorepo skeleton, CI building and testing on Windows, macOS and Linux,
  licence check on dependencies.
- Pick the flow-editing library with a spike: inline images, an embedded grid
  as a custom node, undo integration with our operation log, Chinese/Japanese
  input, right-to-left text, screen-reader check.
- SQLite in Electron on all three OSes; kill-the-process-mid-save test.
- `docs/format.md` v0.

### Phase 1: Word processor (first release)

- **Flow:** headings, paragraphs, lists, bold/italic/underline/strike, links,
  quotes, code blocks, text styles from the theme.
- **Images:** inline, stored as blobs.
- **Tables:** grids inside the flow, holding values only (no formulas), with
  whole-cell styling, merged cells, borders and shading.
- **Files:** new/open/save/save as, recent files, crash recovery.
- **Import/export:** Markdown, HTML, plain text. PDF via print.
- Find/replace, spellcheck, word count.
- Unsigned installers for Windows, macOS and Linux on GitHub Releases, with an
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

```
universal-editor-suite/
├── apps/
│   └── desktop/          Electron main process, menus, packaging
├── packages/
│   ├── shell/            Windows, panels, command palette, inspector
│   ├── model/            Object tree, commands, operation log, undo
│   ├── file/             .ues read/write, migrations, blobs, crash recovery
│   ├── flow/             Flow editor (wraps the chosen editor library)
│   ├── grid/             Grid component and editor
│   ├── canvas/           Page, layers, vector and pixel tools (Phase 3+)
│   ├── present/          Present mode (Phase 3+)
│   ├── interop/          Markdown/HTML/text/PDF, later CSV/XLSX/SVG/PSD
│   └── cli/              Headless convert/inspect tool used by tests
├── docs/
│   ├── format.md         Native file format specification
│   └── adr/              Architecture decision records
└── tests/
    ├── corpus/           Real-world files for import/export tests
    └── golden/           Reference renders for regression tests
```

---

## 6. Quality

- **Command-sequence property tests:** random edits followed by undo all return
  to the start; save then open gives the same tree.
- **Crash-safety tests:** kill the process during save in a loop; the file and
  the recovery file must always open.
- **Import fuzzing:** every importer parses untrusted files and is fuzzed.
- **Golden renders:** a corpus of documents is rendered headlessly and compared
  against reference images.
- **Performance budgets in CI:** typing latency in a 50-page document, file
  open time, and (Phase 2) recalculation time on a large sheet.
- **CI on all three OSes** from Phase 0.

---

## 7. Risks

| Risk | Mitigation |
|---|---|
| Scope: still five products' worth of features for one person | The three-block model removes whole editors; each phase ships alone; anything not needed for a phase's exit is deferred |
| Embedding a grid inside a third-party rich-text editor is awkward | Phase 0 spike decides the editor library on exactly this |
| Flowing-text editor can't grow into print layout | Print layout is designed as frames on pages (Phase 5), not as a feature of the editor library |
| Unsigned builds put users off | Clear install instructions per OS; revisit signing when there are users to justify the cost |
| Office files are what people actually have | Markdown/HTML first; XLSX in Phase 2; DOCX after 1.0 |
| Dependency licences (GPL would bind the app) | Licence check in CI; MIT/Apache/BSD/MPL only |

---

## 8. Security and privacy

- No telemetry. Any future crash reporting is opt-in.
- Importers run in a worker and are fuzzed; a malformed file cannot crash the
  app or run code.
- Remote content (links, remote images) never loads without consent.

---

## 9. Next steps

1. Phase 0: repo skeleton, CI on three OSes, licence check.
2. Editor-library spike (grid embed, IME, right-to-left text, screen reader).
3. SQLite and crash-safety spike; `docs/format.md` v0.
