# Universal Editor Suite — Plan

A single, local, offline-first desktop application for creating and editing
documents of every kind: rich text, spreadsheets, slides, vector graphics, and
raster images. Any of these can live in one file and be embedded in one another.

> Status: planning. Nothing here is built yet. Decisions marked **(proposed)**
> are recommendations awaiting confirmation; see [Open questions](#11-open-questions).

---

## 1. Vision and guiding principles

1. **One engine, many editors.** We are not building five apps in a trench coat.
   We build one document model, one text engine, one renderer, one undo system,
   one style system, and one file format. Each "editor" (writer, sheet, slides,
   vector, raster) is a thin set of tools and views over that shared core.
2. **Everything embeds in everything.** A report can contain a live table and a
   diagram; a slide can show a chart bound to a spreadsheet range; a vector
   illustration can contain a raster layer. Embeds are references, not copies,
   so an edit in one place updates every view of it.
3. **Local first.** No account, no server, no network required. Files are
   ordinary files the user owns. Collaboration and sync, if ever added, layer on
   top without changing the format.
4. **Never lose work.** Continuous autosave, crash recovery, and full version
   history are part of the core, not features bolted on later.
5. **Open and interoperable.** A documented native format; import and export
   for the common formats people already have (DOCX, XLSX, PPTX, ODF, SVG, PNG,
   PDF, CSV, Markdown).
6. **Fast on big things.** A 300-page manuscript, a 1M-cell sheet, and a
   10k×10k image with 50 layers must all stay responsive. Performance budgets
   are tested in CI from the first milestone.

### Non-goals for 1.0

- Real-time cloud collaboration (the model allows it later; we don't ship it).
- Pixel-perfect Microsoft Office fidelity. Good round-tripping, not a clone.
- VBA / macro compatibility.
- Video, audio, 3D, or desktop publishing at print-shop level (spot colours,
  imposition). CMYK export is a stretch goal.
- Mobile apps.

---

## 2. Who it's for and the core scenarios

The suite succeeds if a single user can do all of the following without leaving
the app:

| Scenario | Exercises |
|---|---|
| Write a 50-page report with headings, footnotes, a table of contents, figures, and export a PDF | Text engine, pagination, styles, PDF export |
| Track a budget with formulas, sorting, filtering, conditional formatting, and a chart | Sheet engine, formula evaluator, charts |
| Embed that live chart and a summary range in the report | Cross-document embeds, linked views |
| Build a 20-slide deck from a theme, with speaker notes and presenter view | Slides = pages of vector canvas + text frames |
| Draw a logo with paths, boolean ops, gradients, and export SVG | Vector editor |
| Retouch a photo with layers, masks, brushes, and adjustment layers, export PNG/JPEG | Raster editor |
| Open a colleague's DOCX/XLSX/PPTX, edit it, send it back | Import/export |

---

## 3. Architecture overview

```
┌──────────────────────────────── UI shell (TypeScript) ─────────────────────────────────┐
│  Window/tabs · Panels · Toolbars · Command palette · Inspector · Asset library         │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐                           │
│  │ Writer  │ │ Sheet   │ │ Slides  │ │ Vector  │ │ Raster  │  ← editor modules:        │
│  │ tools   │ │ tools   │ │ tools   │ │ tools   │ │ tools   │    tools, views, panels   │
│  └────┬────┘ └────┬────┘ └────┬────┘ └────┬────┘ └────┬────┘                           │
├───────┴───────────┴───────────┴───────────┴───────────┴────────────────────────────────┤
│  Core services: commands & undo · selection · styles/themes · clipboard · search       │
├────────────────────────────────────────────────────────────────────────────────────────┤
│  Renderer / compositor (Canvas2D now, WebGPU for raster + large scenes)                │
├──────────────────────────── Rust core (WASM in UI, native in main) ────────────────────┤
│  Document model (CRDT) · Text layout · Formula engine · Raster ops · Geometry          │
│  File format (SQLite) · Import/export · Blob store · History                           │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

### 3.1 Technology stack **(proposed)**

| Layer | Choice | Why |
|---|---|---|
| App shell | **Electron** | Bundles one known Chromium on every OS: identical text rendering, Canvas, and WebGPU everywhere. A layout engine that paginates differently per OS is a bug factory. |
| UI | **TypeScript + a light reactive framework (SolidJS or React)** | Huge ecosystem for panels, menus, accessibility. |
| Core | **Rust**, compiled to WASM for the UI thread / workers and to a native Node addon for the main process | Speed and memory control for layout, formulas, raster ops, file I/O; one implementation shared by UI and headless CLI. |
| Document model | **Loro** CRDT (Rust, WASM bindings), behind our own interface | Gives undo/redo, history, branching, and future sync for free. Has rich text, lists, maps, movable trees. Yjs is the fallback if Loro disappoints in the spike. |
| Text shaping & layout | **Parley / Swash / cosmic-text** (Rust) | Unicode-correct shaping, bidi, line breaking, font fallback, deterministic results. |
| Spreadsheet engine | Evaluate **IronCalc** (Rust, MIT/Apache) vs. our own | Formula parsing, ~300 Excel functions, and dependency graph are a multi-year job; adopt if it fits. |
| Vector geometry | **kurbo** (paths, booleans via **linesweeper** or similar) | Mature 2D geometry primitives. |
| Raster | Rust tile engine + WebGPU compositing | Tiled, mip-mapped, GPU-composited layers. |
| Native file format | **SQLite** single file | Atomic incremental saves, crash safety, blobs, queryable. Recommended by SQLite itself as an application file format. |
| PDF export | Our own renderer → PDF via **krilla** or **printpdf** | Same layout engine as on screen, so what you see is what prints. |
| Build | pnpm workspaces + Cargo workspace, one repo | |

*Considered and rejected:* **Tauri** (smaller binaries, but each OS uses a
different webview, so text metrics and WebGPU support differ); a **fully native
Rust UI** (egui/Iced/Xilem — not yet mature enough for menus, IME, and
accessibility at office-suite depth); **contenteditable/ProseMirror** for the
writer (fine for web pages, but cannot paginate or share layout with slides and
vector text).

### 3.2 The document model

Everything in a file is a tree of **nodes** stored in the CRDT. A node has a
type, properties, and children. A few node types do almost all the work:

| Node | Contains | Used by |
|---|---|---|
| `Flow` | Rich-text blocks (paragraphs, lists, tables, inline embeds) that flow across pages or frames | Writer, text in slides/vector |
| `Sheet` | Sparse cell grid, column/row metadata, named ranges, formulas | Sheet |
| `Page` / `Slide` | A fixed-size canvas of positioned `Frame`s, plus master/layout reference | Writer page layout, Slides |
| `Canvas` | A vector scene graph: groups, paths, shapes, text frames, image refs | Vector, Slides |
| `Raster` | A layer stack: pixel layers (tiles in the blob store), adjustment layers, masks | Raster |
| `Frame` | A positioned box that *displays* another node or a slice of one (a sheet range, a chart, a flow, an image) | Everywhere — this is the embedding mechanism |
| `Chart` | A chart spec bound to a data source (sheet range) | Sheet, Writer, Slides |

Key rules:

- **Embeds are references.** A `Frame` points to a node ID (and optionally a
  range/region). Copying a chart into a slide creates a frame, not a copy;
  "paste as copy" is an explicit option.
- **Large binary data stays out of the CRDT.** Pixel tiles, images, fonts, and
  media live in a content-addressed blob store (hash → bytes) inside the file;
  the CRDT stores only hashes. This keeps history cheap and merges sane.
- **Styles are shared.** One theme (colour palette, font set, paragraph and
  character styles, cell styles, shape styles) applies across every editor in
  the file, so a slide, a chart, and a heading all agree.
- **A top-level file can be anything.** "A spreadsheet" is just a file whose
  root node is a `Sheet`. The user never has to think about this, but nothing
  stops them adding a `Flow` sheet of notes beside it.

### 3.3 Shared core services

- **Commands.** Every user action is a named command with arguments. Menus,
  shortcuts, the command palette, macros/scripts, and tests all invoke the same
  commands. Commands produce CRDT transactions.
- **Undo/redo.** Built on CRDT transaction grouping; per-document, with
  selection restore. Raster strokes coalesce into one undo step.
- **Selection model.** Unified: a selection is a set of (node, range/region)
  pairs, so the Inspector, clipboard, and "apply style" work across editors.
- **Clipboard.** Writes our native format plus HTML, plain text, PNG, and SVG,
  so pasting into other apps works; reads the same in reverse.
- **History.** Every save is a version. Users can browse, diff (for text and
  sheets), restore, or branch a version.
- **Search & replace** across all text in a file, including inside sheets and slides.
- **Asset library.** Images, fonts, colour swatches, symbols reused across documents.
- **Scripting (post-1.0).** A sandboxed JavaScript/TypeScript API over the
  command layer for automation and plugins.

### 3.4 Rendering

- A single compositor draws every node type into tiles, with the same code used
  on screen, for thumbnails, and for export.
- Text and vector render through Canvas2D first (fast to build, good quality),
  moving hot paths to WebGPU when profiling demands.
- Raster is WebGPU from the start: layers are GPU textures, tiled, with mip levels
  for zoom; filters and blend modes are shaders.
- **Accessibility:** because text is drawn on a canvas, we maintain a hidden,
  semantically structured DOM mirror (headings, paragraphs, table cells) for
  screen readers, and a hidden input element for keyboard and IME composition.
  This is the same approach Google Docs uses and is a top project risk (see §8).

### 3.5 File format

- Extension: **`.ues`** (working name). A SQLite database containing:
  - `meta` — format version, app version, title, thumbnails.
  - `snapshot` — latest compacted CRDT state.
  - `updates` — CRDT update log since the snapshot (enables cheap autosave and history).
  - `blobs` — content-addressed binary data (pixel tiles, images, fonts).
  - `versions` — named and automatic history checkpoints.
- Autosave writes small update rows every few seconds; compaction runs in the
  background. A crash loses at most the last few seconds.
- The format is versioned and documented in `docs/format.md` from day one, with
  a migration path for every bump.
- **Interop** happens through importers/exporters that convert to and from the
  node model; they never touch the native format directly.

---

## 4. The editors

Each editor is scoped to a 1.0 feature set. Anything not listed is post-1.0.

### 4.1 Writer (word processor)

- Rich text: fonts, sizes, bold/italic/underline/strike, colour, highlight,
  sub/superscript, links.
- Paragraph and character styles; headings; lists (nested, numbered, bulleted);
  alignment, indents, spacing, tabs.
- Tables with merged cells, borders, shading; tables can be live sheet ranges.
- Images and any embedded node (chart, diagram) inline or floating with text wrap.
- Page setup: size, margins, orientation, columns, headers/footers, page numbers,
  section breaks.
- Footnotes/endnotes, table of contents, cross-references, bookmarks.
- Comments and track changes (built on CRDT history attribution).
- Spellcheck (Hunspell dictionaries), word count, find/replace.
- Outline view, draft (non-paginated) view, page view.
- Export: PDF, DOCX, ODT, Markdown, HTML, plain text. Import: DOCX, ODT, Markdown, HTML, TXT.

### 4.2 Sheet (spreadsheet)

- Multiple sheets per workbook; sparse storage for large grids.
- Formulas with Excel-compatible syntax and the commonly used function set
  (target: the ~400 functions that cover >99% of real workbooks), array formulas,
  named ranges, cross-sheet references, cycle detection.
- Incremental recalculation on a dependency graph, off the UI thread.
- Number formats, cell styles, conditional formatting, data validation.
- Sort, filter, freeze panes, hide/group rows and columns, fill handle, find/replace.
- Charts: bar, line, area, pie, scatter, combo; editable as vector objects.
- Pivot tables (stretch for 1.0).
- Import/export: XLSX, ODS, CSV/TSV.

### 4.3 Slides (presentations)

Slides are `Page` nodes containing frames on a vector canvas, so this editor
is mostly the vector editor plus:

- Masters and layouts with placeholders; themes.
- Slide sorter, speaker notes, presenter view (second screen, timer, next slide).
- Transitions and simple build animations (appear, fade, move).
- Export: PDF, PPTX, ODP, PNG per slide. Import: PPTX, ODP.

### 4.4 Vector (illustration and diagrams)

- Shapes, pen and pencil tools, path editing with handles, boolean operations.
- Fills (solid, linear/radial gradient, image), strokes (width, dash, caps, joins,
  arrowheads), opacity, blend modes.
- Groups, layers, alignment and distribution, snapping, smart guides, rulers, grids.
- Text on canvas and text on path, using the shared text engine.
- Connectors that stay attached to shapes (for diagrams and flowcharts).
- Symbols/components reused across the file.
- Artboards; export SVG, PDF, PNG at any scale. Import SVG.

### 4.5 Raster (pixel image editor)

- Layers with blend modes, opacity, groups, and masks.
- Non-destructive adjustment layers: levels, curves, hue/saturation, brightness/contrast.
- Selections: rectangle, ellipse, lasso, magic wand, select by colour; feather, grow, invert.
- Brushes (size, hardness, opacity, flow; pressure from tablets), eraser, fill,
  gradient, clone stamp, healing (stretch).
- Transform, crop, resize, rotate; canvas resize.
- Filters: blur, sharpen, noise, a handful of stylistic filters, all GPU shaders.
- 8-bit and 16-bit per channel RGBA; sRGB colour management (Display P3 stretch).
- Import: PNG, JPEG, WebP, GIF, TIFF, BMP, PSD (layers, read-only fidelity).
  Export: PNG, JPEG, WebP, TIFF.

---

## 5. Repository layout **(proposed)**

```
universal-editor-suite/
├── apps/
│   └── desktop/            Electron main process, packaging, auto-update
├── packages/
│   ├── ui-shell/           Window, panels, menus, command palette, inspector
│   ├── editor-writer/
│   ├── editor-sheet/
│   ├── editor-slides/
│   ├── editor-vector/
│   ├── editor-raster/
│   ├── renderer/           Compositor, Canvas2D and WebGPU backends
│   └── core-bindings/      TypeScript wrappers over the Rust core
├── crates/
│   ├── ues-model/          Node types and CRDT access (wraps Loro)
│   ├── ues-text/           Text shaping, layout, pagination
│   ├── ues-sheet/          Formula engine integration, recalculation
│   ├── ues-geom/           Vector geometry
│   ├── ues-raster/         Tiles, brushes, filters (CPU side)
│   ├── ues-format/         .ues read/write, migrations, blob store
│   ├── ues-interop/        DOCX/XLSX/PPTX/ODF/SVG/PSD/PDF import and export
│   └── ues-cli/            Headless convert/render/inspect tool, used in tests
├── docs/
│   ├── format.md           The native file format specification
│   └── adr/                Architecture decision records
└── tests/
    ├── corpus/             Real-world DOCX/XLSX/PPTX/SVG/PSD files for interop tests
    └── golden/             Reference renders for layout regression tests
```

The headless `ues-cli` (`ues convert report.docx report.pdf`,
`ues render deck.ues --slide 3 out.png`) is built early: it makes layout,
interop, and rendering testable without a GUI.

---

## 6. Roadmap

Each phase ends with something a person can actually use. Rough durations
assume a small team (2–4 engineers); for a solo developer, multiply by ~3.

### Phase 0 — Spikes and foundations (6–8 weeks)

Answer the risky questions with throwaway prototypes before committing:

1. **Text engine spike:** canvas-rendered, paginated rich text with cursor,
   selection, IME (Chinese/Japanese input), bidi (Arabic/Hebrew), and a
   screen-reader DOM mirror. *Exit:* typing in a 100-page document stays under
   16 ms per keystroke; VoiceOver/NVDA can read it.
2. **CRDT spike:** a 1M-cell sheet and a 300-page document in Loro. *Exit:* load
   < 2 s, edit < 16 ms, file size reasonable; undo works with grouping.
3. **Raster spike:** 10k×10k canvas, 20 layers, WebGPU compositing, brush
   strokes at 120 Hz with a tablet.
4. **File format spike:** SQLite container with autosave, crash test (kill -9
   mid-write) loses nothing committed.
5. **Formula engine evaluation:** IronCalc against a test workbook corpus.

Deliverables: ADRs for each decision, CI pipeline, repo skeleton, `docs/format.md` v0.

### Phase 1 — Core shell + Writer MVP (3–4 months)

- App shell: tabs, panels, command palette, preferences, recent files.
- Document model, commands, undo/redo, autosave, crash recovery, version history.
- Writer: styles, lists, images, page setup, headers/footers, simple tables.
- PDF export; Markdown and plain-text import/export; DOCX import (basic).
- Installers for Windows, macOS, Linux.
- *Exit:* write and export a 50-page report with images; survive a crash.

### Phase 2 — Sheet + first embeds (3–4 months)

- Sheet editor with formulas, formats, sort/filter, charts.
- `Frame` embeds: a live sheet range or chart inside a Writer document.
- CSV and XLSX import/export.
- *Exit:* the budget scenario and the "live chart in a report" scenario.

### Phase 3 — Vector + Slides (3–4 months)

- Vector editor: shapes, pen, booleans, gradients, text, connectors, SVG I/O.
- Slides on top: masters, layouts, notes, presenter view, PPTX import/export.
- Embeds everywhere: any node in any frame.
- *Exit:* logo and deck scenarios; a slide showing a live chart from a sheet.

### Phase 4 — Raster (3–4 months)

- Layers, masks, selections, brushes, adjustments, filters, PSD import.
- Raster layers usable inside vector canvases and slides.
- *Exit:* photo retouching scenario.

### Phase 5 — Interop depth, polish, 1.0 (3 months)

- DOCX/XLSX/PPTX export fidelity against the test corpus; ODF formats.
- Comments and track changes; spellcheck; templates gallery.
- Accessibility audit, performance pass, localisation framework.
- *Exit:* 1.0 release.

### Post-1.0 candidates

Scripting and plugin API; peer-to-peer or self-hosted sync using the existing
CRDT; pivot tables; CMYK/print export; databases/forms editor; whiteboard mode;
diagram templates; AI-assisted features (summarise, draft, formula help) as an
optional, local-model-friendly plugin.

---

## 7. Quality strategy

- **Golden render tests:** every layout or rendering change re-renders a corpus
  of documents via `ues-cli` and diffs against reference PNGs.
- **Interop round-trip tests:** import → export → import over a corpus of real
  Office and SVG/PSD files; assert on structure, not bytes.
- **Property and fuzz tests:** random command sequences against the model
  (undo then redo is identity; concurrent edits converge); fuzz all importers,
  since they parse untrusted files.
- **Formula conformance:** a spreadsheet of expected values per function,
  cross-checked against LibreOffice and Excel output.
- **Performance budgets in CI:** keystroke latency, recalculation time, file
  open time, and brush latency on fixed benchmark documents; regressions fail
  the build.
- **Crash-safety tests:** kill the process mid-save in a loop; the file must
  always open.

---

## 8. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Canvas text editing: IME, bidi, accessibility are hard to get right | Writer is unusable for many languages or for screen-reader users | Phase 0 spike with explicit exit criteria; hidden-input + DOM-mirror approach; test with native speakers and assistive tech early |
| Scope: this is five products | Never ships | Shared core first; strict per-editor 1.0 lists (§4); each phase ships something usable; raster last because it is the most independent |
| Office format fidelity is endless | Users bounce when their files look wrong | Corpus-driven testing; prioritise the most common features; clearly show import warnings rather than silently dropping content |
| CRDT overhead on huge sheets or images | Slow loads, big files | Keep pixels and large blobs out of the CRDT; compact history; Phase 0 benchmark decides go/no-go on Loro |
| Formula engine depth | Wrong numbers destroy trust | Adopt a proven engine if it passes evaluation; conformance suite from day one |
| Electron memory and size | ~150 MB install, higher RAM | Acceptable for an office suite; keep heavy work in Rust/WASM and workers |
| Dependency licences | GPL code would bind the whole app | Licence check in CI; prefer MIT/Apache/BSD/MPL; vet every dependency before adding |

---

## 9. Security and privacy

- No telemetry by default; any crash reporting is opt-in.
- Importers run in a worker/sandbox and are fuzzed; malformed files cannot
  crash the app or execute code.
- Embedded content (links, remote images) never loads automatically without consent.
- Future scripting runs in a capability-limited sandbox with no file or network
  access unless the user grants it.
- Signed builds and signed auto-updates.

---

## 10. Immediate next steps

1. Confirm or revise the open questions below.
2. Set up the monorepo skeleton (pnpm + Cargo workspaces, CI, licence checks, ADR template).
3. Write ADR-001 (app shell: Electron), ADR-002 (document model: Loro behind an
   interface), ADR-003 (file format: SQLite).
4. Start the Phase 0 spikes, text engine first since it carries the most risk.

---

## 11. Open questions

1. **Platforms:** Windows, macOS, and Linux all at 1.0, or one first?
2. **Licence and distribution:** open source (which licence?), commercial, or personal tool?
3. **Team size and timeline:** solo hobby project or a funded team? This sets
   whether the roadmap above is ~18 months or several years.
4. **Collaboration:** is multi-user sync a must-have someday (keep the CRDT), or
   strictly single-user (a simpler operation log would do)?
5. **Office interop priority:** is opening and saving DOCX/XLSX/PPTX central to
   adoption, or is the native format enough at first?
6. **Editor priority:** is Writer → Sheet → Vector/Slides → Raster the right
   order for you, or is one editor the real reason this exists?
