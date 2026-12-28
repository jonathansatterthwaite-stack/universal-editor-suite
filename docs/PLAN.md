# Chimerikal — Architecture Plan

**Chimerikal** is the application framework of the **Universal Editor Suite**: a window tiled into Areas, the way Blender's is, where any Area can show any Editor. What the
suite is for and its phases are in [SUITE.md](SUITE.md); decision records are in
[adr/](adr/).

Status: draft v0.1 (2026-12-05). Implementation: milestones 1 and 2 built, and the Tauri 2 window added (2026-12-06); see §11.

## 1. Goals

- A **desktop app framework** whose window is tiled into **areas**, the way Blender's is.
  Any area can host any **editor**, and the user reshapes the layout freely.
- **Editors and tools are plugins.** Built-in editors use the same plugin API as third-party ones.
- **Both a library and a host app**: a reusable core that other apps can embed, plus a reference host app built on it.
- **Cross-platform**: Windows first, then macOS and Linux.
- **The user controls the layout.** The v1 priorities:
  1. Split, join and resize areas, and switch the editor shown in any area.
  2. Saved **workspaces**: named layouts shown as tabs, restored on launch.
- Later: themes, rebindable keymaps, UI scale, multiple windows (all built since: §7.4, §7.1, §9).

### Non-goals for v1
- A theme editor and a keymap editor. Design tokens and the command system went in from day one, so both were added in milestone 6 (§7.1, §7.4) without rewrites.
- Sandboxing untrusted plugins. The API is shaped so a sandbox can be added later (see §6.4).
- Floating or overlapping panels. Areas always tile the window, as in Blender.

### 1.1 Generality review (applies to every feature)

Prefer one general feature to several special ones. Whenever a feature is designed, built or changed, and before it is called done, check it against this list:

1. **Too specialized?** Is it tied to one domain, one data shape or one editor (creatures, courses, a single collection kind)? If a word, a field name or a rule could become a setting or part of a schema, make it one. Keep the original case as a **preset** or example.
2. **Overlapping?** Do two or more features do the same job under different names, UI or code paths (two kinds of badge, two detection rules, two view switchers)? Merge them into one concept with options.
3. **Is the merge real?** Merge only if the result is simpler to explain than the separate features. If it needs a pile of modes or flags, or users think of the two as different things, keep them apart and write down why.
4. **Record it.** In the feature's design doc, note what was generalized or merged, or why it stays separate. Keep [GLOSSARY.md](../GLOSSARY.md) to one term per concept, and flag aliases.
5. **Report it.** When presenting the work, say what was checked and what changed, or that nothing was found.

Precedent: the creature-evolution graph became the universal **Graph schema** ([GRAPH-REPRESENTATION.md](GRAPH-REPRESENTATION.md)). Creatures, skills, courses and orders are now presets of it.

Reviews so far: [GENERALITY-REVIEW.md](GENERALITY-REVIEW.md) (2026-12-06: a first review of every existing feature, and a second after its merges were applied; items 14–17, 19 and 20 of the second are applied, 18 and 21 wait for larger nested data. A third covers the framework code of milestones 1–2; items 22–24 are applied. A fourth covers the Properties editor and shared data; items 25–27 are applied, 28 waits for a third target. A fifth covers the Data Visualizer port; items 29–32 are applied, 33 waits for Preferences. A sixth (2026-12-07) removes the Sidebar Region: item 34 is applied, 35 is kept, 36 is applied: the footer Region is gone and the **Undo History** is an Editor type. A seventh (2026-12-12) puts the Command call in every Undo step: items 37–39 are applied, 40 is kept. An eighth (2026-12-15) adds the Outliner: items 41–43 are applied. A ninth (2026-12-15) adds the Top bar menus and more windows: items 44–46 are applied. A tenth (2026-12-15) adds manifests, the Plugin registry and Preferences: items 47–50 are applied, and items 28 and 33 are settled. An eleventh (2026-12-15) adds Workspaces and the saved session: items 51–55 are applied, and editors announcing their state changes is left open. A twelfth (2026-12-15) adds the Project folder: items 56–59 are applied. A thirteenth (2026-12-15) adds installed and linked Plugins: items 60–64 are applied. A fourteenth (2026-12-15) adds New, Duplicate and Delete for Documents, the Document selector and the Outliner's Documents mode: items 65–69 are applied. A fifteenth (2026-12-15) moves example data out of the editors into templates: items 70–72 are applied. A sixteenth (2026-12-16) adds the Area shape and folding headers: items 73–75 are applied. A seventeenth (2026-12-16) adds tooltips: items 76–77 are applied. An eighteenth (2026-12-17) covers milestone 6: items 78–81 are applied. A nineteenth (2026-12-17) covers milestone 7: items 82–85 are applied. A twentieth (2026-12-17) adds New › Graph to the Data Visualizer: items 86–88 are applied. A twenty-first (2026-12-17) previews Area changes from menus: items 89–90 are applied. A twenty-second (2026-12-17) adds moving graph nodes between Tiers and connectors: items 91–93 are applied. A twenty-third (2026-12-17) adds CI and the licence check: item 94 is applied. A twenty-fourth (2026-12-18) makes saving crash-safe: items 95–97 are applied. A twenty-fifth (2026-12-18) covers the Flow editor spike: item 99 is open until the Flow editor is built. A twenty-sixth (2026-12-18) makes Undo steps hold only what changed: items 98 and 100 are applied. A twenty-seventh (2026-12-18) builds the Flow editor's text: items 99, 102 and 103 are applied. A twenty-eighth (2026-12-18) adds images to the Flow editor: items 104–107 are applied, 108 is open. A twenty-ninth (2026-12-18) adds Find and Replace: items 109–111 are applied, 112 is open. A thirtieth (2026-12-19) adds import and export: items 113–116 are applied, 117 is open. A thirty-first (2026-12-19) adds printing and PDF: items 118–120 are applied, 121 is open. A thirty-second (2026-12-19) adds dropping files, and several at once: items 117 and 122–124 are applied. A thirty-third (2026-12-19) makes the Outliner fast with hundreds of Documents: items 125–127 are applied, 128 is open. A thirty-fourth (2026-12-19) makes the desktop app's questions wait for their answer: item 129 is applied. A thirty-fifth (2026-12-19) gives the desktop window one way to start: item 130 is applied. A thirty-sixth (2026-12-19) covers the user guide: item 131 is applied. A thirty-seventh (2026-12-20) covers showing a Document from the Outliner: items 132 and 133 are applied. A thirty-eighth (2026-12-20) merges the Flow and Text editors and adds the interaction review: items 134–136 are applied. A thirty-ninth (2026-12-20) makes Text the base of the Text Editor, with Rich Text built on it, and sets three standards: items 137–140 are applied. A fortieth (2026-12-20) makes the Outliner one tree and lets folder changes wait for Save: items 141–146 are applied. A forty-first (2026-12-20) makes a Text a plain file and opens any text file: items 147–150 are applied. A forty-second (2026-12-20) makes Data a code file: items 152–156 are applied. A forty-third (2026-12-20) gives a control to everything that is stored or drawn: items 157–161 are applied. A forty-fourth (2026-12-22) lets a graph pick its line colours: items 162 and 163 are applied. A forty-fifth (2026-12-23) lets cards be rearranged: items 164 and 165 are applied. A forty-sixth (2026-12-23) gives a numbered list its first number: items 166–168 are applied. A forty-seventh (2026-12-23) fills in what a file leaves out: item 169 is applied. A forty-eighth (2026-12-23) lets every property be edited, listed and added to: items 170–173 are applied. A forty-ninth (2026-12-23) lets a picture's file be replaced: item 174 is applied). A fiftieth (2026-12-23) splits the Undo history into timelines, with pictures: items 175–177 are applied. A fifty-first (2026-12-23) makes one clipboard for every editor: items 178–181 are applied. A fifty-second (2026-12-23) adds New Project and Open Recent: items 182 and 183 are applied. A fifty-third (2026-12-23) opens links: items 184 and 185 are applied, 186 is open. A fifty-fourth (2026-12-23) adds the 3D Viewer: items 187–189 are applied, 190 is open. A fifty-fifth (2026-12-23) lets objects be dragged in the 3D view: item 191 is applied. A fifty-sixth (2026-12-23) opens model files from the folder: item 193 is applied. A fifty-seventh (2026-12-23) goes through what was open: items 101, 151, 192 and 194–196 are applied. A fifty-eighth (2026-12-24) adds the Plot to the Data Visualizer: items 197 and 198 are applied.

### 1.2 Interaction review (applies to everything people see or use)

Before a feature that people see or use is called done, try it in the running app against the checklist in [INTERACTION-REVIEW.md](INTERACTION-REVIEW.md): does it do what is expected, is a control missing where one would look for it, is the same thing done in two ways? Fix what is small, propose the rest, and report the result beside the generality review's.

Its three [standards](INTERACTION-REVIEW.md#standards) hold for every module: names in the user's words, deleting what is shown leaves the empty page, and the most basic form is the default. Deviate only for a good reason, and write the reason down there.

---

## 2. Tech stack

| Layer | Choice | Why |
|---|---|---|
| Desktop shell | **Tauri 2** (Rust host + system webview) | Cross-platform, small binaries and low memory. A Rust side is available for native or heavy work. Plugins can use TypeScript. |
| UI language | **TypeScript** | The plugin author's language. |
| Shell UI | **SolidJS** (fine-grained reactivity) | Dragging to resize re-renders every frame, and Solid updates only the affected nodes. Plugins do *not* have to use Solid (see §6.2). |
| Build | **Vite** + **npm workspaces** monorepo | Fast hot reload. Each package builds on its own. (The plan said pnpm; npm workspaces are used because pnpm is not installed here. Switching later is mechanical.) |
| Tests | **Vitest** (with fast-check for property tests), **Playwright** for end-to-end tests | The layout engine is pure logic and should be tested heavily. |
| Rendering inside editors | DOM, Canvas 2D, WebGL/WebGPU | The editor chooses. |

**Alternative considered: Electron.** It bundles Chromium, so rendering is the same on every OS. The cost is about 100 MB more per install and higher memory use.
Tauri uses WebView2 on Windows, WKWebView on macOS and WebKitGTK on Linux, so some rendering differences will need testing (§9).
The core packages contain nothing specific to Tauri. Switching shells later would mean replacing only `apps/desktop` and a small platform adapter.

---

## 3. Core concepts (vocabulary)

The terms are defined in [GLOSSARY.md](../GLOSSARY.md), and labelled mockups are in [DESIGN.md](DESIGN.md).

```
App
└── Window (one OS window; v1 has one) ── shows the active Workspace
    ├── Workspace "Layout"   ─┐
    ├── Workspace "Editing"   ├─ each owns one Layout
    └── Workspace "Debug"    ─┘
          Layout
          ├── Area ── Editor (+ remembered state for other editor types)
          │            └── Regions: header | toolbar | main
          ├── Area ...
          └── shared Vertices / Edges (runs of collinear edges = Dividers)
```

The most important architectural rule follows Blender's split between data-blocks and spaces:
**editors are views, and data lives outside them.** Closing an area must never lose user data.
Two areas showing the same data stay in sync through the shared model, not by talking to each other.

A second rule follows from it: **an Area shows one thing.** Its Main region is the Editor's one view, with a header
and, if the Editor has Tools, a Toolbar. There is no Sidebar or footer inside an Area. Details about what an Editor shows
belong in the Properties editor, which the user places, resizes and pins like any other Area: the Document kind's
Fields, and the Editor's own **Editor panels** (§6.2).

---

## 4. Layout engine (`packages/layout-core`)

This package is pure TypeScript with no DOM. It is the heart of the "Blender feel", so it gets the most tests.

### 4.1 Data model: shared vertices, not a binary tree

Most docking libraries store a binary split tree. Blender instead stores **vertices, edges and areas**, and each area references four shared vertices.
This plan uses Blender's model because:

- **Join** works between *any* two areas that share a full edge, even when they would not be siblings in a split tree.
- **Dragging an edge** moves every connected, collinear edge segment together, the way Blender does. A long divider spanning several areas moves as one.
- **No gaps by construction.** Neighbouring areas share vertex objects, so they always round to the same pixel.

```ts
type VertId = string; type AreaId = string;

interface Vert { id: VertId; x: number; y: number }      // normalized 0..1 of window size; y grows downwards
interface Area {
  id: AreaId;
  v1: VertId; v2: VertId; v3: VertId; v4: VertId;          // bottom-left, top-left, top-right, bottom-right
  editor: { type: string; state: unknown; key: string };   // active editor + its serialized state; key = the live instance
  editorHistory: Record<string, unknown>;                  // remembered state per editor type (Blender's spacedata list)
  regions: RegionLayoutState;                              // which regions are shown, and their sizes
}
interface Layout {
  version: number; verts: Record<VertId, Vert>; areas: Record<AreaId, Area>;
  maximized?: { area: AreaId; saved: Layout };            // while one Area is maximized: the layout to go back to
}
// Edges are derived from the areas, not stored.
// editor.key follows the editor, not the Area: Swap and Maximize move the key, so the shell moves the editor's
// elements instead of re-creating them (§5.2). Switching the editor type makes a new key.
```

### 4.2 Operations (all pure: `(layout, args) → layout | Error`)

| Operation | Behaviour |
|---|---|
| `splitArea(area, axis, factor)` | Adds two vertices and a new area. The new area starts with a copy of the editor. |
| `joinAreas(keep, remove)` | Allowed only when the two areas share one *full* edge. `keep` grows to cover `remove`. Leftover vertices are cleaned up. |
| `moveEdge(edge, delta)` | Selects every connected, collinear edge, moves them together, and clamps so no area goes below its minimum size. |
| `swapAreas(a, b)` | Swaps the editors and their state. The geometry stays the same. |
| `maximizeArea(a)` / `restore` | Toggles a temporary one-area layout. The original layout is kept and restored afterwards. |
| `resolveWindowResize(layout, px, min)` | Positions are normalized, so they scale by themselves. Enforces each Area's own minimum pixel size by pushing lines forwards, then backwards. If a chain of minimums is longer than the window, every minimum on that axis is scaled down by the same factor. |
| `validate(layout)` | Checks the invariants: the areas exactly tile the window, every edge is shared or on the window border, and no area is degenerate. |

**Invariant tests:** fast-check generates random sequences of split, join, move and resize operations.
After every step, `validate()` must pass and serializing then deserializing the layout must reproduce it exactly.

Implementation notes (packages/layout-core):
- Operations return `Layout | LayoutError` and never mutate their input (the property test checks this too).
- A split snaps to a vertex already on the edge it crosses, and `moveEdge` merges vertices that land on the same place (Blender's "remove doubles"). Both keep lines connected, so a divider that lines up with another becomes one Divider.
- Split, join, move and swap are refused while an Area is maximized; restore first.
- Minimum sizes come in through one rule (`MinSize`, a value or a function of the Area), used by split, `moveEdge` and `resolveWindowResize` alike.

### 4.3 Coordinates
- Vertex positions are stored **normalized (0..1)** so a layout survives any window size.
- They are converted to pixels at render time with one rounding function. Shared vertices therefore produce identical pixel edges.
- Minimum sizes come from the editor in pixels, such as the header height. The resolver enforces them when the window resizes.

---

## 5. Shell UI (`packages/shell`)

The shell draws the layout and turns mouse gestures into layout-core operations.

### 5.1 Interactions (v1)
| Gesture | Result |
|---|---|
| Drag an edge between areas | Resize. The cursor changes, and dragging snaps to sensible values with an optional modifier key. |
| Drag from an area **corner** inward | Split. A live preview line shows the split, and the drag direction chooses vertical or horizontal. |
| Drag from an area corner **into a neighbour** | Join. The area that stays is marked in the theme's Accent colour (blue), the one that will be removed in its Error colour (red), with an arrow for which way the kept one grows. Esc or right-click cancels. |
| Right-click an edge | Context menu: Vertical Split, Horizontal Split, Join Areas, Swap Areas. Pointing at (or arrowing to) Join or Swap marks the Areas it changes, the same way as the drag: a menu item can carry a `preview`. |
| Editor-type dropdown in the area header | Switches the editor. The previous editor's state goes into `editorHistory`. |
| `Ctrl+Space` | Maximize or restore the area. |
| Top bar menus (File, Edit, View, Window, Help) | Each item runs a Command; Plugins add items in their manifest (`contributes.menus`) and the host app with `menus.add`. Edit › Preferences… opens Preferences in a window of its own. Click or press to open; while one is open, hovering or Left/Right moves to the next. |
| Window › New Window / New Main Window | A child window with the biggest Area's editor, or a main window copying this one's layout (§9). View › Duplicate Area into New Window copies one Area. |
| Workspace tabs in the top bar | Switch, add, duplicate, rename, reorder and delete workspaces. |

All of these go through the **command system** (§7.1), so shortcuts and menus are added as data, not as hard-coded handlers.

### 5.2 Rendering
- Each area is an absolutely positioned container. Edges and corner zones are thin hit-target overlays.
- During a drag, only the affected areas' CSS rects change. Editors receive a `resize` notification **once per animation frame**, debounced.
- **Area shape** (built, API 0.10.2): `resize` also gives the Area's shape, `wide` (at least 3 times as wide as high and under 240 px high), `tall` (the same on its side) or `regular`, and the shell puts it on each region element as `data-shape`. One rule for every editor, so they all switch layouts at the same moment, as Blender's Timeline is a strip of the same data. The Undo History is the first to use it: in a wide Area its steps run left to right, and each call moves into the step's tooltip.
- **Folding headers** (built): when an editor's header buttons do not fit, the shell shows » at the header's end. It opens the header over the Area's top with the buttons on their own rows (Esc or a click elsewhere folds it), and the mouse wheel scrolls a folded header sideways. The buttons are the editor's own elements, only laid out again, so no editor needs code for it.
- Each editor mounts into its own container element. Moving or swapping an area moves that element; it is not re-created.

---

## 6. Plugin & editor system (`packages/plugin-api`)

### 6.1 Plugin manifest
```jsonc
// an illustrative manifest; the real ones are plugins/*/plugin.json. An editor can also say `was: [ids]`: the Editor
// types it took the place of, so that what was saved with one opens the new one (Plugins the app starts with)
{
  "id": "core.text-editor",
  "name": "Text Editor",
  "version": "1.0.0",
  "apiVersion": "^0.10.1",              // the Plugin API versions it works with (caret, tilde, >=, <, *)
  "main": "main.js",                    // its code: one ES module with no imports for an installed Plugin (§6.3)
  "permissions": ["files"],             // shown before installing, checked by the host's services (§6.4)
  "contributes": {
    "editors":       [{ "id": "text", "title": "Text Editor", "regions": [{ "id": "header" }], "minSize": { "w": 120, "h": 60 } }],
    "documentKinds": [{ "id": "text.file", "title": "Text File", "extension": ".txt", "plain": true }],   // extension: its files in a Project (§8.1); "plain": its files are text, not JSON, and "opens": [".md"] names other endings it takes; "binary": true: its files are not text, and its code has a `file` that reads and writes them; "pictures": true: it has pictures for an editor to paint; "retired": true: its files open, but New does not offer it; "transient": true = not saved with the session
    "templates":     [{ "id": "text.letter", "kind": "text.file", "title": "Letter" }],              // Documents to start from, under New (§6.2); "open": true = made at a fresh start
    "formats":       [{ "id": "text.md", "kind": "text.file", "title": "Markdown", "extensions": [".md"], "import": true, "export": true }], // files of other apps (§7.10)
    "commands":      [{ "id": "text.save", "title": "Save", "when": "open.text" }],
    "keymap":        [{ "command": "text.save", "key": "Ctrl+S", "when": "editor == text" }],
    "menus":         [{ "menu": "file", "command": "text.save", "order": 20, "group": "save" }],
    "settings":      { "text.fontSize": { "type": "number", "default": 13, "title": "Font Size", "min": 6, "max": 72 } }
  }
}
```
Plugins declare their contributions statically in the manifest. The host can then show menus and editor lists **without running plugin code**, and loads each plugin's code only when it is first needed.

**Built** (API 0.10.0, `PluginRegistry` in packages/core): every Plugin in `plugins/` has a `plugin.json`, and the host app lists each one as `{ manifest, load: () => import('…') }` (apps/desktop/src/main.ts), so the bundler gives each Plugin's code a file of its own. The manifest is the one place for an Editor type's title, Regions and minimum size and a Document kind's title; the code (`editors`, `documentKinds` and `activate` exported from the main module) adds only behaviour. A Command declared in the manifest exists from the start, with its title and `when`, so menus and keys show it. A `backend` (a Rust plugin or a sidecar) comes later.

### 6.2 Editor contract (framework-agnostic)
```ts
export interface EditorType<S = unknown> {
  id: string;                                   // title, regions (header, toolbar) and minSize are in the manifest
  create(ctx: EditorContext, initialState?: S): EditorInstance<S>;
}

export interface EditorInstance<S = unknown> {
  mount(regions: Record<RegionId, HTMLElement>): void;  // render with React, Solid, Svelte, vanilla, canvas…
  resize?(size: { w: number; h: number; shape: AreaShape }): void;   // AreaShape: 'wide' | 'tall' | 'regular' (§5.2)
  activate?(): void; deactivate?(): void;               // area focus changes
  getState(): S;                                         // serializable; saved with the workspace
  dispose(): void;
  find?: FindTarget;                                     // an editor of text: Find and Replace work in it (§7.9)
}

export interface EditorContext {
  commands: CommandService; settings: SettingsService;
  data: DataService;        // shared documents/model (§3)
  notify: NotifyService;    // transient messages in the standard place (§7.5)
  motion: MotionKit;        // shared effects; reduced motion handled for you (§7.6)
  area: { id: string; setTitle(t: string): void };
  files: FilesService;      // folders on disk: list, read, write (built); dialogs come as their own service
  project: ProjectService;  // the open Project: where each Document is saved, what is unsaved, open and save (§8.1)
}
```
Built so far (packages/plugin-api, API 0.10.28): `commands`, `notify`, `tooltips` (§7.8), `area`, `data`, `attachments` (§8.1), `view3d` (§7.14), `project`, `properties`, `history`, `menu`, `menus`, `files` and `settings`. `data.add` creates a Document; a `data` event says whether it came from a change, Undo or Redo, with the step's label, or from `reload`. `motion` comes when a second editor needs the Motion kit, which is the Data Visualizer's own module until then (§7.6).

- `data` (a `DataStore` in packages/core) holds Documents and one **Selection** per Document. `change`/`set` replace the data and push one Undo step; `select` is not an Undo step. `set` runs the Command `data.set`, as a Field in Properties does; call `change` from inside a Command, so its step has a call (§7.1). An editor calls `data.show(doc)`; focusing its Area makes that Document the **active Document**.
- An edit that is **still going on**, such as typing, uses `data.defer(doc, commit)` at every key press. The host calls `commit` once, when the edit pauses (700 ms), or as soon as anything needs the Document as it is: another change, Undo, a save, a switch of Project. So a pause is one Undo step, and no editor keeps a timer. `data.flush(doc?)` finishes it now, as an editor does when its text loses the focus.
- The Commands `data.new { kind, name? }`, `data.duplicate { doc }`, `data.delete { doc }` and `data.rename { doc, name }` make, copy, delete and rename Documents, each one Undo step; Undo of a Delete brings the Document back with its id, data and Selection. A new Document gets its kind's title (a name already used gets `.001`), its kind's `create()` data (else `{}`), and becomes the active Document. `data.add` stays for Documents that are not the user's doing (an editor's first one, a Project being opened), so it is not an Undo step.
- The Command `data.show { doc, area? }` puts a Document in an editor, and is not an Undo step. If an editor in the window shows it already, nothing moves; else the editor worked in last takes it, one made for its kind before one that only shows its text, then one in another window. With none on screen the preference **Open Documents In** says where one opens: the largest Area (the default, an Undo step), a part of it, a Workspace that has one, or a new window. The Outliner and other tools that a Document is opened from keep their Area. Which editors can show a kind is in their manifests (`shows`), so it is known before a Plugin is loaded; `editor` asks for one by name. Code: `packages/shell/src/opening.ts`. If no editor is known, the user is told, and the next one opened that can show it does. `data.new` and `data.duplicate` do the same with `show: true`, as the Outliner asks, and so does Import. An editor takes part by having a Document selector (`pick`).
- `data.selector(el, { kind, pick })` (`kind` may be a list, as in the Text Editor, which shows Text and Rich Text) draws the **Document selector** in an editor's header, like Blender's data-block selector: a menu of the Documents of `kind`, the shown one's name (type to rename), New, Duplicate and Delete. When the Document an editor shows is deleted, `pick` gets undefined, never a neighbour ([standard 2](INTERACTION-REVIEW.md#standards)). The selector then says in the editor's main element (`empty`) that none is open, with New, the other Documents and the kind's templates, and gives the Document back if Undo brings it back. Undoing New goes back to what was shown before. `data.initial(kind, saved)` is the same rule for an editor that opens: what it showed, none if that was deleted, else the first of its kind. The Data Visualizer, the Drawing Editor and the Text Editor use both, so their Area title stays empty.
- **Templates** are Documents to start from, contributed by any Plugin for any kind (manifest `templates`, data from the code's `templates`). New offers them beside an empty one: the selector's menu and empty state, and the Outliner's New menus; `data.new { template }` makes one, and the Undo History shows only the template's id. A template with `open: true` is made when the app starts with no saved session (a first run, or `?fresh`), as Blender's startup file opens a scene. Example data is such a Plugin, `plugins/example-documents`, whose templates are Document files in its `project/` folder; `apps/desktop/src/main.ts` adds it only to development builds (`import.meta.env.DEV`) or with `VITE_EXAMPLES=1` (the Pages demo), so a release has no example data in it.
- `data.kinds()` lists the Document kinds with their templates; `data.items(doc)` gives a Document's Items as a tree, from its kind's `items(data)`, or for a kind with no code to describe Items, the fields of its data by JSON Pointer (the same ids Properties derives Fields for).
- A Plugin contributes **Document kinds** next to its Editor types. A kind may `describe` an Item (or the Document) as Panels of Fields, each addressed by a JSON Pointer; otherwise the host derives Fields from the data. It may also say what a new one holds (`create`) and list its Items (`items`).
- `properties.mount(el, target)` draws those Panels; the Properties editor uses it. The target is `'selection'` (the active Item), `'document'`, or a fixed `{ doc, item }` (a pinned view). A Field without a `path` shows a computed `value`, read-only, unless it has a `command` to run with the new value.
- **Field types** (0.10.19) are the same for Properties, for every Plugin and for Preferences (`packages/shell/src/fields.ts`): `text` (also `multiline`), `number`, `factor` and `percent` (bars), `boolean`, `choice`, `color`, `date`, `lines` (a list of texts), and since 0.10.20 `file` (an attachment, with `accept`: the host draws the button and keeps the file, so it works in any window). `min`, `max`, `step`, `unit`, `whole`, `optional` (empty is null) and `required` say what fits. A number is dragged or typed; while it is dragged, `store.preview` shows it in the Document, and letting go is one `data.set`.
- A Panel may have a **Property list** (`list`): a list in the data with its rows, what can be added, and whether rows can be removed and moved. The host runs `data.insert`, `data.remove` and `data.move`. A picked row shows its `fields`; after Remove none is picked ([standard 2](INTERACTION-REVIEW.md#standards)).
- **Custom properties** (`packages/shell/src/customprops.ts`) are a Property list the host adds, wherever a kind's `custom(data, item?)` gives a place for `CustomProperty[]`. A plain kind keeps them in `beside`, so in the file's `.view.json`.
- `properties.contribute({ doc, mount })` adds **Editor panels**: what an Editor has to say about its own view of a Document that is not a Field of the data (the Data Visualizer's Code, Cost, Operations and Step through; the Graph's Connects to). Properties shows them below the Fields while it follows the Selection, from the Editor focused last among those showing that Document, under that Editor's name.
- `history` is the app's one Undo history (§7.2): `steps()` (label, the Document it changed, or none for a layout change, and the Command call that made it), `position()`, `goTo(n)` and `onChange`, all about the timeline the app is on; and `all()`, `goToStep(id)` and `picture(id)` for the steps of every timeline (0.10.21). The **Undo History** editor is only a view of it.
- `files` opens folders on disk, for a Plugin with the `files` permission (§6.4): `pick()` (from a click), `folders()` (opened ones, remembered between sessions), `reopen(id)` (asks for access again after a restart), `list(folder, path)`, `stat(folder, path)`, and `allowWrite`, `read`, `write`, `remove`, `makeFolder` and `move` (used by the Project, §8.1, which is how an editor should change the folder). The browser uses the File System Access API (Chromium: Chrome and Edge). The desktop app uses the system's folder dialog and Rust commands instead (`ShellOptions.files`, `src-tauri/src/folders.rs`), the same on all three systems: the page gets an id for each folder the user picked, never a path, and every path is checked to stay inside its folder. Picked folders are remembered in `folders.json` in the app-data folder, so they open again after a restart without asking. A Document that mirrors such a source is updated with `data.reload(doc, data)`, which is not an Undo step.
- `settings` reads and changes the Preferences (§7.3): `get(key)`, `set(key, value)`, `reset(key)` and `onChange`. A setting is declared in the manifest, so it reads as its default before the user changes it, and Preferences list it before the Plugin's code is loaded.
- A Plugin's `activate(ctx)` gets the same app-wide services without the Area ones (`area`, `menu`, `data.show`). It registers the manifest's Commands, which then exist once, not once per Area. A Command about an open editor of the Plugin's says `when: "open.<editor type>"`, which is true while any window shows one.
- `menus.add({ menu, command, args?, label?, order?, group?, checked? })` puts a Command in a Top bar menu (`file`, `edit`, `view`, `window`, `help`), or in `search` (since 0.10.4), which has no button and only adds it to Command search (§7.1): for a Command that runs as it is but belongs in no top bar menu. The item shows the Command's title and key, is disabled when the Command cannot run, and appears once however many editors add it. It returns a function that removes it.
- `menu.open(anchor, items)` opens the host's standard popup menu. `area.id` follows the editor when its Area is swapped. The host reads `getState()` before every layout change, so editors never push their state.
Because the contract is only "here is a DOM element", plugin authors are free to use any UI library.

### 6.3 Lifecycle
discover (read manifests) → validate (schema and `apiVersion`) → register contributions → **lazy activate** on first use → `create`/`mount` per area → `dispose` → deactivate on unload.

**Built:** discovery reads the host app's own list (`ShellOptions.plugins`), the **Plugins folder** and the **linked** folders (below). A Plugin can also be taken out while the app runs (`PluginRegistry.remove`): it is deactivated and its Commands, keys, menu items and settings go with it, including those it added in `activate`. A manifest with a problem, or one that takes an id another Plugin has, is refused with a message, and the rest of the app starts. A Plugin is activated the first time one of these happens: an Area shows one of its Editor types (the Area says "Loading…" meanwhile), one of its Commands runs (a stand-in loads the Plugin, then runs the real Command with the same arguments, so the Undo step has the right call), or a Document of one of its kinds is open. If its code fails to load or `activate` throws, the Plugin is marked failed, the user is told, and its Areas become failed editors whose **Reload editor** tries again. Code that does not match the manifest (an undeclared Editor type, a declared Command never registered) is reported.

**Installed and linked Plugins** (milestone 5, [ADR-0007](adr/0007-installed-plugins.md), `packages/shell/src/plugins.ts`):
- A Plugin from outside the app is a folder with `plugin.json` and its code, **one ES module with no imports** (bundle a larger one into a file). Its text is imported from a `blob:` URL. See `examples/sticky-note`.
- **Edit › Preferences › Plugins** lists every Plugin with a switch, its version, where it comes from and whether it is loaded. **Install Plugin…** copies a picked folder into the **Plugins folder** (`plugins` in the app-data folder in the desktop app, where a folder can also be dropped by hand; the site's private storage in the browser). **Link Plugin Folder…** runs one from where it is and loads it again whenever its files change, keeping each editor's state; the browser asks for access to a linked folder again after a restart (**Allow Access**). Installed Plugins can be removed and linked ones unlinked; the host app's own can only be turned off, and the one that shows Preferences (Properties) not even that.
- Turning a Plugin off closes its editors with their state kept, and their Areas show the Placeholder ("…which is turned off"); its Documents stay open, and Save leaves them out until it is back. Which Plugins are off and the linked folders are kept in `plugins.json`. Commands: `plugins.install`, `plugins.link`, `plugins.enable` (`id`, `on`), `plugins.remove`, `plugins.reload`, `plugins.reconnect`. None is an Undo step.
- The host app gives the Plugins folder as `ShellOptions.pluginStore` (`PluginStore`: `list`, `read`, `write`, `remove`); `null` means none.

**Error isolation:** each editor mounts inside an error boundary. If an editor throws, it becomes a *failed editor*: its area shows the error with "Reload editor" and "Show details", and the app keeps running.

### 6.4 Trust & sandboxing
- **v1:** plugins run in the main webview, with no separate sandbox, so they must be trusted (the same model as Blender add-ons or Obsidian plugins).
  Native access is still limited to the host API, which uses Tauri capabilities and checks each plugin's declared `permissions`. **Built:** `files` is the one permission; without it `ctx.files` says it is unavailable and refuses every call, and an unknown permission makes the manifest invalid. Installing or linking a Plugin shows what it asks for and says it runs with the app's access. The desktop CSP allows `blob:` scripts for installed Plugins' code and nothing more.
- **Later:** the host API is **async and message-shaped from day one**, with serializable arguments.
  Untrusted plugins can then move into iframes or Web Workers without changing the API.

### 6.5 Dogfooding
Every built-in editor ships as a plugin in `plugins/`. If a built-in editor needs a private hook, the public API is missing something.

---

## 7. Core services (`packages/core`)

### 7.1 Command system
- A registry of `{ id, title, module, run(ctx, args), when?: ContextExpr }`. The host fills in `module`: the Editor type that registered the Command, "Shell" or "App". Several Commands can share an id (two Areas with the same Editor); the newest one runs, and removing it brings the earlier one back.
- **A Command that changes something takes everything in its arguments** (which Document, which Items), as plain data. One that works on the Selection or the focused Area looks that up, then runs itself or another Command with full arguments. The step keeps the inner call, so it says everything and can run again.
- Menus, buttons, keymaps and **Command search** all invoke commands by id.
- **Command search** (built): F3 or Edit › Command Search… opens a box at the top of the window, like Blender's F3 Menu Search. Its items are every menu's items, so it never offers a Command that needs arguments it cannot give: the Top bar menus (shown as `Edit › Undo`) and the `search` menu, where Plugins put Commands that find their own Document or Selection (Data: Sort, Add Shape, Outliner: Refresh) and the shell puts Theme: Dark and Theme: Light. Every word typed must appear in the name, the menu or the Command's id; names that start with it come first, then the ones run recently. What cannot run now is dim and last. Up, Down and Enter, or a click, run one; Esc closes.
- **Keymap** (built): bindings come from the app, the host app's options and Plugin manifests (`contributes.keymap`) or code. The user's changes are a layer on top (`Keymap.setUser`, saved in `keymap.json`): one names a binding by its Command, arguments and the chord it came with, and moves it to another chord or turns it off; one without a chord it came with adds a binding of the user's own. So a change outlives the Plugin being turned off and on, and each can be reset alone. Preferences › Keymap lists every binding and every Command search item without a key; click one and press the new chord (Backspace takes it off, Esc keeps it). A row says what it was and what else uses the same chord. Commands `keymap.set`, `keymap.reset` and `keymap.resetAll`; not Undo steps. Menus, Command search and tooltips show the chord in effect.
- `when` clauses such as `editor == text && area.focused` drive context-aware enabling and keymaps.
- The Area a key press is for is the one **being written in**, if any; otherwise the one under the mouse, as in Blender. `inputFocused` is true in any text field. `ownUndo` is true in one that undoes its own typing; the Undo keys leave those alone. An editor whose text is a Document marks it `data-undo="app"`, and then Ctrl+Z there is the app's.

### 7.2 Undo
- A global undo stack of **Undo steps** (`{ label, doc?, call?, undo, redo }`). Layout changes and data changes both push steps. The last 200 are kept (the **Undo Steps** Preference).
- **Timelines** (built, API 0.10.21): the steps are a tree (`UndoStack` in packages/core). A change made after an Undo is a new child of the step the app is at, and what was undone stays beside it. `goToStep(id)` undoes to where the two ways part and redoes from there, so a step only ever runs between its own two states and needs to know nothing of timelines. Redo follows the child the app was on last. Up to 200 steps of other timelines are kept as well, the oldest ends going first; when Start moves on, what left from before it goes too.
- **Pictures** (built, `packages/shell/src/picture.ts`): each state gets a small picture (at most 320 px, about 8 KB) once the app has rested in it for a quarter of a second, or as Undo leaves it. A page cannot take a screenshot of itself, so what is on screen is copied with the styles into an SVG image and drawn small. That takes 10 to 40 ms in short pieces, also with a text of 23,000 words, as what is off screen is left out. Pictures are in memory only and go with their steps; **Undo Pictures** turns them off. Not tried yet in the macOS and Linux webviews: where one cannot draw such an image, the tooltip has no picture.
- The **Undo History** editor (`plugins/undo-history`) lists every step with where it came from; in a wide Area (§5.2) the steps run in one row, with each call in its tooltip. Picking one goes there (`goTo`), undoing or redoing everything in between, in every Document and the layout.
- Like Blender's Info editor, it shows under each step the **Command call** that made it: `dataviz.op({ doc: 'doc1', target: 'scores', op: 'append', args: { value: 42 } })`, and the module it is from. A call can be selected, copied as Plugin code (`ctx.commands.run('…', { … });`) and run again. The header's **Calls** button hides them. Unlike Blender's, it lists only changes, not reports and messages. A change made with `ctx.data.change` outside a Command has no call, and the list says so.
- The registry knows the running call and the Undo stack asks for it when a step is pushed, so no editor does anything extra.
- Layout undo is cheap because layouts are immutable snapshots. Editors push their own data transactions through `DataService`.
- **A data step holds what changed, not the Document** (built, `packages/core/src/patch.ts`). `DataStore` compares the data before and after and keeps a **Patch**: a list of edits by path, each saying what was taken out and what was put in, so it goes both ways. It works for every kind of Document and editors do nothing for it. Undo brings back the same JSON text, the order of keys included, so a Document undone to what was saved is no longer unsaved.
  - Measured with 200 steps: 0.3 MB instead of 63 MB for a 26,000-word text, 0.2 MB instead of 153 MB for a table of 5,000 rows. `change` still copies and compares the whole Document (about 2 and 8 ms for those two, 0.3 and 1.6 ms more than before); `set` looks only at the container the value is in, so it takes under 0.1 ms.
  - Values share the parts that did not change, so the data is frozen: an editor that changes it in place fails there and then, instead of spoiling the history.
  - A Patch fits only the value it was made from. When a Document changes without a step (`reload`, closing), the value it had is kept for as long as a step can come back to it.
  - A step that replaces most of a Document, such as sorting a big list, still holds about as much as the two values.

### 7.3 Settings & persistence
- A layered settings store with two layers: defaults from manifests, then the user's **Preferences**. Preferences are the same in every Workspace.
- There is **no per-workspace settings layer**. Anything that varies by Workspace or by Area is **Editor state** (saved with each Area) or Workspace data (its name and Layout). If a real per-workspace preference turns up later, it becomes an explicit, named Workspace property, not a general override layer. This keeps one rule per kind of setting ([GENERALITY-REVIEW.md](GENERALITY-REVIEW.md) item 9).
- **Built:** `Settings` in packages/core, `ctx.settings`, and **Edit › Preferences…**, which opens the Properties editor in a window of its own with its target set to Preferences: one Panel per Plugin, a Field per setting, drawn by the same renderer as every other Field. The app's own settings are **Reduced Motion** (Same as system, On, Off), **Undo Steps**, **Tooltips**, **Tooltip Delay**, **Command Tooltips** and, in the desktop app, **Resolution Scale** (§7.4); the Outliner adds **Hidden Files**. The host adds its own Panels after the App one: **Theme**, **Theme Colours** and **Keymap** (folded at first), then **Plugins**. Changing a Preference is not an Undo step. Only values that differ from the default are saved, and values for settings no installed Plugin declares are kept.
- Storage is JSON files behind a two-method adapter, `ShellStorage { read(name), write(name, text) }` (`ShellOptions.storage`), so the shell knows nothing of Tauri. **Built:** the browser keeps each file under a `chimerikal/<name>` key in local storage; the desktop app keeps them in its app-data folder (`%APPDATA%\dev.chimerikal.desktop` on Windows) through two Rust commands, `store_read` and `store_write` (`apps/desktop/src-tauri/src/lib.rs`). They accept only the app's own file names and write to a temporary file that is then renamed over the old one, so a crash never leaves half a file (`whole-file`, a small crate that every file the desktop app saves goes through).
- Files: `userprefs.json` (Preferences), `theme.json` (the theme and the user's colours, §7.4), `keymap.json` (the user's key changes, §7.1), `session.json` (the last session, §8), `startup.json` (the Default workspaces, §8), `plugins.json` (Plugins turned off and linked folders, §6.3). Theme and keys are files of their own because their values are sets, not the flat values a setting holds. Load Factory Settings resets all three, as one Undo step. The user's Documents are not here: they are files in the Project folder (§8.1).
- Every persisted file has a **schema version** and a **migration** chain from day one (Preferences: `{ version: 1, values }`, read by `migratePrefs`).

### 7.4 Theming (built, milestone 6)
- Everything the shell and the built-in editors draw takes its colours from **Theme tokens**, CSS custom properties: surfaces (`--app-bg`, `--area-bg`, `--header-bg`, `--region-bg`, `--panel-bg`, `--menu-bg`, `--tip-bg`), controls (`--field-bg`, `--field-border`, `--button-bg`, `--button-hover`, `--hover-bg`, `--chip-bg`), lines (`--border`, `--line`, `--tip-border`), text (`--text`, `--text-dim`, `--text-faint`, `--on-accent`), `--accent`, `--danger`, `--warn`, `--ok` and `--shadow`. `--accent-soft` is made from `--accent`. The list is `TOKENS` in `packages/shell/src/theme.ts`; Plugins use the same names.
- **A theme is token values**: the app has **Dark** (the values in shell.css, so the app looks right before it starts) and **Light**, and each says whether native controls are dark or light (`color-scheme`). Preferences › Theme picks one; Theme Colours shows a field for every token, and a changed colour is kept on top of the theme, with Reset beside it. Picking a theme puts back all its colours. The state is `{ base, tokens }`, saved in `theme.json`.
- **Theme files** (`.theme.json`, `{ format: "chimerikal.theme", version, name, base, tokens }`): Export writes every colour, so a file looks the same wherever it goes; Import keeps only the colours that differ from its base. Only known tokens with colour values are read, so a file cannot reach anything else. Commands `theme.set`, `theme.color`, `theme.reset`, `theme.import`, `theme.export`; not Undo steps. The theme goes on every window's document, including ones opened later.
- **Colours that mean something** (the Data Visualizer's colour for each kind of collection, the Outliner's file types) are the editor's own, not tokens. Their text uses CSS `light-dark()`, so a light theme gets a darker shade of the same hue with no second palette. The Shapes canvas shows the Scene Document's own background colour, which is data, not theme.
- **Resolution Scale** (the UI scale): a Preference in the desktop app, 0.5× to 2×, which zooms every window's webview (`set_zoom` in `lib.rs`, given to the shell as `ShellOptions.zoom`), as the browser's own zoom does. Scaling with CSS instead would leave pointer positions and element sizes in different units, and every editor that measures the pointer (dividers, menus, drags in Shapes and the Data Visualizer) would be wrong. In a browser, its own zoom (Ctrl + plus or minus) does the same, so the Preference is not shown there.

### 7.5 Notify
- `notify(message, { kind: 'info' | 'error', areaId? })` shows a **Notification**: a short message that fades out after about 3 s. Editors never draw their own.
- **Standard place:** the bottom centre of the Area's Main region when `areaId` is given (feedback about something the user just did there), otherwise the Status bar. At most three are stacked; older ones are dropped.
- Error Notifications use `role="alert"`, others `role="status"`, so screen readers announce them. Messages are plain text plus `<b>` for emphasis; no buttons (anything that needs a decision is a dialog or a panel, not a Notification).
- An editor hosted inside another (the Graph Representation inside the Data Visualizer) uses its host's `notify`, so the message lands in the same place whichever Representation is showing.

### 7.6 Motion kit
- An optional module of shared effects, exported to plugins: `enter`, `exit`, `move` (FLIP), `pop`, `pulse`, `flash`, `ring`, `shake`, `drawIn` (line draw), plus the two standard easing curves (*settle* and *overshoot*).
- A kit is bound to the editor's duration function, so the Area's **Speed** scales every effect. Speed is Editor state, one value per Area (¼× to 4×): the editor's speed control, the Step bar and any hosted Representation share it. It is a working choice, so it is not a Preference.
- **Reduced motion is handled once, in the kit, for every editor.** It follows the **Reduced motion** Preference, which defaults to the OS setting. An editor may show a shortcut button for it; the button sets the Preference, so every Area follows, and editors redraw when it changes. When on: nothing moves, scales or draws in; feedback that relies on movement (shake) becomes a colour ring; flashes keep their colour only.
- Editors may still write bespoke animations (the Data Visualizer's drill-in flight), using the kit's easing curves and duration.
- Prototype: [`prototypes/shared/motion.js`](../prototypes/shared/motion.js), used by both the Data Visualizer and the Graph Representation.

### 7.7 Step-through engine
- **An optional module, like the Motion kit, not a field of `EditorContext`.** Only editors that animate algorithms need it. It is promoted to a core service if a second, unrelated editor (a node-graph evaluator, a shader debugger) needs it ([GENERALITY-REVIEW.md](GENERALITY-REVIEW.md) item 15).
- **Algorithms are entries in one list.** Each is `{ id, label, group, fits(target), needs?(target), *run(target, input) }`, where `group` is `sort`, `search`, `traverse` or `timeline`. `run` is a generator: it yields steps and returns a summary. It never sleeps, draws or touches the DOM, so it can also be run to the end instantly or stopped at step *n* (a frozen frame).
- **A step** is `{ caption, marks: [{ ids, tone }], act?, weight? }`. `act` is the change the step makes (a swap). Tones are shared words (`cmp`, `ok`, `cur`, `out`, `found`, `reach`, `blocked`); each editor decides how a tone looks.
- **A target** is a small adapter the editor builds over its own data: a *sequence* (length, value, compare, swap), a *graph* (start, moves from a node, whether a connection is open) or a *timeline* (length, label, go to entry).
- **Replay is a Step-through of a Document's earlier Operations.** Any editor that keeps them can offer it by building a timeline target, and it gets the same Step bar controls for free. Any editor that can build one gets every algorithm that fits, with no algorithm code of its own.
- **The player** (one per editor, made from the module) owns pacing, the caption, the speed button (which edits the Area's one Speed), pause, single steps, Finish and Stop, all in one **Step bar** at the bottom centre of the Area's Main region. Keys: Space pauses, → steps once, Esc stops. Stop undoes the run's changes; a finished sort is one Operation, so one Undo step. Notifications move up while the Step bar is showing.
- `fits` decides whether an algorithm is listed for a target at all; `needs` is a precondition the user can fix (binary search needs a sorted list), reported as an error Notification instead of running.
- An editor hosted inside another uses its host's player, so only one Step-through runs per Area.
- Prototype: [`prototypes/shared/steps.js`](../prototypes/shared/steps.js) (insertion, selection and bubble sort; linear and binary search; breadth-first and depth-first traversal; Replay), used by the Data Visualizer's one **Step through** panel, which lists what the Representation on screen offers for the Selection (sorts and searches in Cards, traversals in the Graph).

### 7.8 Tooltips (built, API 0.10.3)
- The shell draws **every** tooltip, in the theme's tokens (`--tip-bg`, `--tip-border`, `--text`, `--field-bg` …), in the window the pointer is in. A plain `title` attribute is one too: it is taken off its element while hovered, so the browser's own tooltip never shows, and put back after, so the element keeps its accessible name. Editors need no code for plain tooltips.
- **Rich tooltips:** `ctx.tooltips.set(el, tip)`, where `tip` is text, a `Tooltip`, or a function called each time it is about to show. A `Tooltip` has a bold `title`, `text`, a `shortcut` (or a `command`, whose shortcut comes from the keymap), `code`, and `media`: an `image` URL (PNG, WebP, SVG, or an animated GIF), inline `svg` markup (a diagram that uses the tokens, so it follows the theme; scripts and event attributes are removed) or `draw(el, { still })` for anything an editor draws itself.
- **Behaviour, as in Blender:** it shows after the Tooltip Delay (Preferences, 500 ms); moving on to the next control within 0.4 s shows its tooltip at once. Pressing a key or button, or the wheel, closes it until the pointer leaves. It sits centred under its element, above it when there is no room, and near the pointer for large elements (a list, a canvas). Beside a menu, and beside a list if it has a picture, so it does not hide the items after this one.
- **Preferences:** Tooltips (on/off), Tooltip Delay, and Command Tooltips, which adds the Command's id (Blender's Python Tooltips).
- **Reduced Motion:** an animated image or SVG shows its first frame, so its first frame should be the one that explains; `draw` gets `still: true`.
- An element that takes the keyboard focus shows its tooltip too, and `ctx.tooltips.show(el)` (API 0.10.26) does it for a row of a list that the arrow keys come to.
- Uses so far: the Area corner (an animated diagram of a split), Shapes' Add (a GIF) and Delete, and the Undo History's steps (where each came from, the Workspace then, and the call in a wide Area). An item of a menu can have one too (`tooltip`, 0.10.21).

### 7.9 Find and Replace (built, API 0.10.8)

- **Ctrl+F** opens a bar at the top of the Area being written in, and **Ctrl+H** (Cmd+Alt+F on a Mac) opens it with Replace. **Ctrl+G** and **Ctrl+Shift+G** go to the next and previous match, as do Enter and Shift+Enter in the bar; Esc closes it, with the match selected in the text. F3 stays Command search. All are in the Edit menu and can be changed in the Keymap. If the Area has no text to search, they use one in the window that has.
- **The host does the finding.** An editor gives its instance a `find` (`FindTarget`): `texts()`, `at()`, `show(matches, active)`, `select(match)`, `replace?(matches, by)` and `focus()`. The bar, what matches, the order, the count and going round the end are the same everywhere. Without `replace` the bar only finds. The Text Editor has one, for both its kinds.
- **What matches** (`packages/core/src/find.ts`): any case unless Match Case is on; Whole Words in any script; a space also finds one that does not break. A match never goes from one text (a paragraph, a cell) into the next.
- **Selected text** becomes what to look for. The last search is kept for the next bar, in any Area or window, until the app closes.
- **Replace** is one Undo step, however many matches it changes, made by a Command of the editor with the places as arguments (`text.replace`). Replaced text keeps its formats. Ctrl+Z in the bar undoes a replacement until something is typed in the bar again.
- Code: `packages/shell/src/findbar.ts`. Not yet: patterns (regular expressions), and looking through every Document of the Project.

### 7.10 Import and export (built, API 0.10.9; dropping files, 0.10.11)

- **File › Import Document…** makes a Document from a file of another app, and **File › Export as …** writes the active Document as one. Both are also in the Document selector's menu and the Outliner's, and in Command search. The Project's own files are opened and saved as before (§8.1): a format is for exchange, so exporting changes nothing in the app.
- **A Plugin declares its formats** in the manifest (`formats`: kind, title, file endings, `import`, `export`), and its code reads and writes them (`DocumentFormat`). Menus and dialogs need no code of it, so the Plugin is loaded only when one is used. Any Plugin can add a format for any kind.
- **The host does the rest:** the file dialogs, the character set (`decodeText`), the name, one Undo step (`data.new` with the data, or `data.add` for several), showing the new Document in an editor of its kind (as `data.show` does, §6.2), and telling the user what did not come along (`host.warn`). Where two kinds read the same files, such as `.txt`, it asks which to make.
- **Files and folders dropped on a window** are imported in the same way, as are several picked in the dialog (`importFiles` in `shell.tsx`, `packages/shell/src/dropped.ts`):
  - While they are over the window, the Area that will show them is marked in the accent colour, or the whole window if no Area there can. The Area also decides what a file is that two kinds read. No two built-in kinds read the same file: a `.txt` becomes a Text, which can be made Rich Text.
  - An editor that wants files of its own handles the drag itself (`preventDefault` on `dragover` and `drop`), and the app stays out of it. The Text Editor does so for pictures, which go in a Rich Text.
  - **Pictures beside a file come along**: a format asks for a file by the address in the one it reads (`host.beside`). It is looked for at that place in the dropped folder, then by name alone, for files dropped without their folders. Only what the user dropped or picked can be found, never anything else on the disk.
  - Of a folder, everything in it that can be imported is, up to 500 files, except in folders that start with a dot. One that holds Documents of this app is a Project: the user is told to open it instead.
  - Workspace and theme files can be dropped too.
- **Files from anywhere are not trusted.** HTML, and Markdown by way of HTML, is read in a document that is never shown: nothing in it runs, and nothing it points to is loaded. Links keep only safe addresses. `plugins/text/test/formats.test.ts` reads thousands of random files.
- **Formats now:** plain text for a Text; Markdown and HTML for a Rich Text (`plugins/text/src/formats.ts`), which can also be written as plain text. A Rich Text is itself a Markdown file (§8.3), so a Markdown file without pictures is copied as it is.
  - Pictures go inside the exported file. In Markdown they are at its end, out of the way of reading. A picture that is not inside an imported file, or beside it, becomes a link to it.
  - What a Rich Text has no block for is kept as it is written: HTML in a Markdown file, and the settings (YAML) at its start. HTML that is a table for looks is read as what is in it.
  - Markdown has no place for empty paragraphs or the direction of a paragraph, so they are lost there. A picture's width is written as `<img>`.
- Both dialogs (the browser's and the system's, through Rust) are one `FileDialogs`, which Workspaces and themes use too.
- Code: `packages/shell/src/filedialogs.ts`; `data.import` and `data.export` in `shell.tsx`. A plain file (§8.3) is read as its text, brings the settings beside it along, and keeps an ending in its name that is not the usual one of its kind. Not yet: keeping the folders of what was dropped, links from one imported file to another, and dropping a Project folder to open it.

### 7.11 Printing and PDF (built, API 0.10.10)

- **File › Print…** (Ctrl+P) prints the active Document, and **Export as PDF…** makes a PDF of it, for every kind that has a format with `print: true`: one that writes a whole HTML page, or text. The Plugin writes no other code for it. A Rich Text prints its HTML, and a Text its text.
- **The app decides the paper** (`printable` in `packages/shell/src/print.ts`): Preferences › Paper Size (what is usual for the region, unless changed) and Page Numbers, with 20 mm margins. A page's own `@page` and `@media print` rules win, so slides can have pages of their own size.
- **Who makes the PDF** (`Printer`, given by the host app):

| | Export as PDF | Print |
|---|---|---|
| Windows app | a file, through the Save dialog | WebView2's dialog |
| macOS app | the system's print dialog, which saves PDFs | the same (not tried on a Mac yet) |
| Linux app, browsers | the print dialog, which saves PDFs | the same (not tried on Linux yet) |

- On Windows the PDF has its headings as bookmarks, tags for screen readers, and real text with its fonts. 110 pages took under 4 s, the Save dialog included.
- **A page to print cannot do anything.** In a browser it is in a sandboxed frame without scripts. In the Windows and macOS apps it is in a window of its own, from `page://`, with a policy that lets nothing run or load (`apps/desktop/src-tauri/src/pages.rs`).
- Not yet: headers and footers of the user's own, a page setup for each Document, and the pages on screen as they will print (print layout, SUITE.md Phase 5).

---

### 7.12 Clipboard (built, API 0.10.22)

- **One for every editor.** Cut, Copy, Paste, Duplicate, Delete and Select All (`edit.*`, `packages/shell/src/clipboard.ts`) are about the Selection of the active Document. The host has the keys, the Edit menu, Command search, `ctx.data.editMenu()` for right-click menus, the system's clipboard and the Undo steps.
- **The Document kind knows its Items.** `DocumentKind.clipboard` has `copy(data, items)` (the Items as data and as text), `paste(data, from, at)` (from that data, or from text of any origin) and `remove(data, items)`. An Error it throws is what the user reads, and nothing changes. So copying works in any editor that shows the Document, the Outliner too. Drawings and Data have it.
- **Commands that can be repeated:** each finds out what is meant, then runs `items.paste`, `items.duplicate` or `items.delete` with everything in the arguments (§7.1). The clipboard's content is in the call.
- **What is no Item of the kind:** an editor can have something selected that the kind knows nothing of, such as one number in another Plugin's file. Its `clipboard` (`EditorInstance`, API 0.10.28) is asked first, for the same keys and menus. Without a selection it only takes back what was copied from it.
- **Text keeps the browser's own**: with a text field or the Text Editor focused, or text marked on the page, nothing here answers. From the Edit menu, the text that had the focus is used.
- **The browser's own events do the keys.** Only in a `copy`, `cut` or `paste` event may a page use the clipboard without asking, so the Keymap leaves Ctrl+X, C and V alone. On other keys, and from menus, the Commands ask for the clipboard. If that is refused, a paste of Items uses what was last copied here, and one into text says to use the key.
- The system's clipboard gets plain text. The Items themselves are remembered in the app, and are used when the text pasted is the text that was copied; so not between two copies of the app.
- **Delete is not in the Keymap**: an editor runs `edit.delete` while its own list or picture has the focus, so the key never deletes what is selected somewhere else.
- **Undo selects again** what was selected before a paste, a cut or a delete.
- A menu gives the focus back to what had it, so the keys go on working there.

### 7.13 Links (built 2026-12-23)

- **One Command opens every link:** `app.openLink { url, doc? }`, used by the text of Documents and by the Help menu. `http`, `https`, `mailto` and `tel` addresses go out to the browser (`ShellOptions.openUrl`; a new tab by default). An address without a scheme is a file of the Project, from the folder of `doc`, and opens as `project.openFile` does. Code: `packages/shell/src/links.ts`.
- **Documents from anywhere are not trusted.** Any other scheme (`file`, `javascript`, a Windows path) opens nothing, and a path cannot leave the Project. A tooltip shows the address first.
- **In the desktop app** the address goes to the system's own browser (`apps/desktop/src-tauri/src/links.rs`), which checks the scheme again. The app's own windows show no other site.
- The **Text Editor** opens the link under Ctrl+click or at the caret (`text.openLink`, Alt+Enter), and goes to a heading for `#its-name`. In plain text and Markdown it looks for an address at that place.
- Not yet: links in the values of Data and in Properties, and the heading in a link to another file (`plan.txt#later` opens the file).

### 7.14 The 3D Viewer (built 2026-12-23)

- **For viewing, not for making.** It shows models and how they move, blended or by formulas. It is not to become a modelling or scene-building tool: joining objects,
  editing meshes or materials and the like are out of scope (decided 2026-12-23). A viewer starts with the Select tool, so nothing is drawn over a model.
- **A Plugin like any other** (`plugins/viewer3d`, on the Plugin API only). Drawing is by three.js, which is loaded when a viewer first opens.
  A **3D Scene** is a Document of objects, each a simple shape or a model file kept as an attachment ([format.md §3](format.md)).
- **One stack of animation layers for each object.** A clip from the file and a procedural motion are the same kind of thing: both have a weight, a speed and
  a start, and go over the layers above or are added to them. That is what makes a blend: there is no separate blend tree or state machine.
- **Procedural means formulas** of the time, and of the user's own properties by name, for one part or a chain of parts. A small parser reads
  them (`formula.ts`). A Document may come from anywhere, so nothing in it is run as code.
- **A pose depends on the time only**, not on the frames before it (`rig.ts`), so any moment can be gone to, and shows the same each time. Physics, such as springs, would break
  this and is not there.
- **The scene is data; how one looks at it is not.** Camera, clock, speed and what is shown are the Area's own Editor state, and not Undo steps.
- **Model files load nothing from outside.** An address in a file is not followed. A `.gltf` with files beside it is packed into one `.glb` as it is imported.
- **A model file in the Project's folder opens to be looked at** (API 0.10.25). Its format says `opens`, as any Plugin's format can. The file is read as an import is, but into a
  Document with nothing to save until the user changes it, and opening the file again shows the same one ([format.md §4](format.md)).
- Pictures in a model are loaded through `<img>`, as the desktop app's content policy allows no `fetch` of a `blob:` address.
- **Handles** move, rotate and scale the selected objects (three.js's `TransformControls`). They stand where the active object is in that moment, animation
  included, and what is done to them is done to the objects' own place (`drag.ts`), so a drag never changes a layer. The Tools are in a Toolbar.
- A model that is looked at has one row in the Outliner, that of its file, and can be closed there or opened as text (API 0.10.26).
- **A drag is a preview:** `ctx.data.preview` (API 0.10.24) shows a value in every editor without an Undo step, so Properties and other viewers follow. Letting go ends it and
  runs one Command. The Drawing Editor drags in the same way.
- **Other Plugins can draw with it** (`ctx.view3d`, API 0.10.27). `open(canvas)` gives a picture with the viewer's light, shadows, grid and camera, for an editor of the
  Plugin's own. It holds **crowds**, many things that look alike, and lines. The Plugin says what is where and when to draw; three.js itself is not part of the API,
  so it can be updated or replaced. A Plugin that carried three.js along would add about half a megabyte and a second set of rules for models.
  - A crowd looks like a simple shape, a mesh of triangles, or **an object of a 3D Scene**, with its layers. Each one in it has its own time and its own values of the
    scene's properties, so a crowd can walk, shoot and fall at once.
  - A crowd is drawn in one go (instancing). The poses of a model are worked out by the same code as in the viewer (`rig.ts`), written into a texture, and
    applied on the graphics card (`crowd.ts`). With 500 moving models a picture takes about 13 ms on a card of 2017, against 57 ms for as many objects of their own.
  - Poses get 6 ms of a picture. What is left over keeps its last pose and goes first in the next one, so a large crowd moves less smoothly instead of the app
    slowing down. What is outside the picture is not posed.
  - The viewer itself does not use crowds: it has few objects, each with handles and shape keys, which a crowd does not have.
- Not yet: export of a picture, and compressed glTF.

## 8. Workspaces (v1 feature)

- A **workspace** is `{ id, name, layout }`. Per-Area values live in each Area's Editor state inside `layout`; there are no per-workspace setting overrides (§7.3). (The active Area is not saved: it follows the pointer.)
- Workspaces belong to the app, not to a window. Each **main window** shows one, and a Workspace is shown in **one window at a time**: clicking a tab that another window shows brings that window forward. New Main Window opens the next Workspace no window shows, or a copy (named `Data.001`, as Blender names copies) if every one is shown. Child windows have a Layout of their own and no tabs. Switching closes the window's editors, with their state kept in the Workspace's Layout, and opens the other Workspace's.
- The top bar shows tabs. Workspaces can be added (from a template or by duplicating the current one), renamed, reordered and deleted.
- **Startup state:** the last session is restored automatically. The user can also save the current set of workspaces as their **default**, the way Blender saves a startup file. "Load Factory Settings" resets everything.
- **Import/export** a single workspace as JSON, so users can share layouts.
- **Missing plugins:** if a saved area references an editor type that is not installed, the area shows a placeholder naming the missing plugin. Its saved state is kept untouched and is never discarded.

### 8.1 The Project (built, [ADR-0006](adr/0006-project-folder.md))

- The **Project** is the folder the app has open: **File › Open Folder…** (Ctrl+O). Every file in it whose name ends with a Document kind's `extension` (declared in the manifest, §6.1) opens as a Document named after the file; hidden folders and `node_modules` are skipped. Other text files open one at a time (below). Opening another folder closes the open Documents, asking first if any are unsaved, and clears Undo.
- **File › Save** (Ctrl+S) writes each Document changed since it was opened or saved, as `{ format: "chimerikal.document", version, kind, data }` JSON. A new Document goes in the top folder; a renamed one moves to its new name in the same folder; a name already taken gets `.001`. The app never writes over a file it did not open. A crash part-way through a save loses nothing: the files and the order a save writes them in are in [format.md](format.md). With no Project open, Save asks for a folder (**Save As…**, Ctrl+Shift+S, which writes every Document there).
- **Plain files:** a kind marked `"plain": true` (Text) has data `{ text }`, and its file is that text. `project.openFile { path }`, which the Outliner runs on a double-click or Enter, opens any text file as one, or a Document file that was not read when the folder was opened. It is no Undo step and marks nothing unsaved. The text is the file's, character for character; the Text Editor shows it with plain newlines and puts the file's own back (`typed` in `plugins/text/src/text.ts`). The Document goes by the file's whole name, and the name decides the ending (`fileOf`). What is not UTF-8, not text or over 2 MB is refused with the reason.
- **Data as code** (built 2026-12-20; [DATA-VISUALIZER.md §4.1](DATA-VISUALIZER.md#41-data-as-code)): Data is a plain file too, `.py` by default, or `.json` or `.js`. The app reads the values in it and never runs it, a change rewrites only its value, and the Text Editor shows the same file. What this added for any Plugin's kind: `opens` in the manifest (other endings, or `*`); `settle`, which keeps two forms of the same data in agreement after every change, Undo and reload; `place`, where an Item stands in the text; and `beside` in the data, saved in a second file that goes wherever the first one goes ([format.md §1](format.md)).
- **Another editor in the same Area** goes on with the Document the last one showed, if it can show it. An editor that can show any plain file says so (`ctx.data.initial(kind, saved, { plain })`).
- **Editors that read an ending** (built 2026-12-28, API 0.10.28): `"shows": ["*.json"]` in the manifest, and `plain: ['.json']` for the selector, mean every plain kind whose files end so, whichever Plugin it is of. One made for the kind goes before it, and one that shows the text of anything after it. The Document keeps its kind. The Data Visualizer does this ([DATA-VISUALIZER.md §4.2](DATA-VISUALIZER.md#42-the-files-of-other-plugins)). `project.openFile { show: false }` opens a file and leaves what is on screen.
- **Pictures in Documents** (built 2026-12-28, API 0.10.28): a kind with `"pictures": true` in the manifest and `pictures` in its code (`list`, `get`, `paint`, `version`) hands over grids of cells: colours, or values with a name and a colour, in layers. Any editor that `shows` `:pictures` paints them through `ctx.data.picture` and `ctx.data.paint`, and the kind puts them back in its own form or refuses with a reason. A layer that is `fixed` is only to see by. The Image Editor (`plugins/image`) is the first, and its own PNG files use the same way.
- **Files that are not text** (built 2026-12-28): a plain kind marked `"binary": true` has `file.read` and `file.write`, between the file's bytes and its text. The rest of the app sees a plain file ([format.md §1](format.md)).
- **Changed by another program:** the app keeps a hash of what each Document's file held when it last read or wrote it, in the session too. Save asks before it writes over anything else. Plain files with no changes here are read again when a window gets the focus.
- Undoing back to the saved state counts as saved. The Top bar shows the Project's name with a dot while anything is unsaved, and so does the window title.
- The **Outliner** is one tree: the Project's folder, like VS Code's explorer, with each open Document in its place and its Items under it. With no Project open it lists the Documents. It follows the Active document: that one is opened (unless the user closed it there), highlighted and scrolled to, and nothing else moves. Clicking a Document or an Item selects it everywhere; a double-click or Enter shows its Document in an editor (`data.show`). Code: `plugins/outliner/src/rows.ts` (what the rows are and where the keys move), `index.ts`.
- **Folder changes wait for Save.** The Commands `project.newFolder { path }`, `project.rename { path, name }`, `project.move { paths?, docs?, to }` and `project.delete { paths?, docs? }`, and `data.new { dir }`, change only the app's own picture of the folder. The Outliner offers them (menus, F2, Delete, dragging) and marks what Save will do. The Project keeps the changes as a list that is undone step by step and saved in the session (`packages/shell/src/changes.ts`), and Save carries it out ([format.md §4](format.md)). Save asks once, naming them, before it deletes files that are not Documents, since Undo cannot bring those back. Undo after a Save makes the opposite change, which the next Save carries out. Save As takes the Documents and the folders made, and leaves the old folder as it was last saved. Only what was listed can be changed, so a wrong path is refused at once and not at Save.
- **Questions** (losing unsaved changes, trusting or removing a Plugin) go through the host: `ask` in the shell's options, the browser's `confirm` by default and the system's dialog in the desktop app. Only a plain yes counts. Code must not call the page's own `confirm`: in the desktop app it returns a promise, which reads as a yes.
- **Long lists:** the Outliner makes only the rows in sight (`plugins/outliner/src/rowlist.ts`). Each row is made from its *look*, plain data that says all it shows, so a row that looks as before is left alone. Screen readers are told each row's place and how many there are. Changes are drawn once, after they are all made. The app's own part: `ctx.data.items` and whether a Document is saved are worked out again only for the Document that changed, and listeners hear once about many new Documents.
- Deleting a Document whose file is in the Project removes that file at the next Save (until then Undo brings both back). The session remembers files still to remove. It is not asked about: the app has the Document, and nothing else is lost.
- The session keeps which folder is open, where each Document is saved and which are unsaved, so a restart brings back unsaved changes (the crash recovery of SUITE.md §3.3).
- **Attachments** are the files of a Document that are not JSON, such as pictures. `ctx.attachments.add(file)` keeps one and returns a reference to put in the Document's data, and `get(doc, ref)` gives the file back, from the Project or from the browser's database until it is saved. The host finds references in the data of any kind, so saving, Save As and the crash rules cover them with no code in the Plugin. The format is in [format.md §5](format.md); code: `packages/shell/src/attachments.ts`.
- `ctx.project` (`ProjectService`) gives Plugins the same: `folder`, `pathOf`, `docAt`, `dirOf`, `unsaved`, `open`, `save`, `onChange`, and, with the `files` permission, `list` and `stat`: the folder as it will be after the next Save, each entry with what will happen to it. `revision` is another number when it is worth listing again. Code: `packages/shell/src/project.ts`.
- **New Project and Open Recent** (built 2026-12-23): `project.new` closes the Project as opening another one does, and goes on with none. The folders opened as Projects are kept in the session, the last one first (`ctx.project.recent()`, API 0.10.23): `files.folders()` also has those linked for Plugins, in the order they were picked.
- **Closing one Document** (built 2026-12-23, API 0.10.26): `project.close` takes Documents away that have a file, and leaves the file. It is an Undo step: the Document keeps its id while it is closed, so the steps before it still fit, and opening the file again gives the same Document. Save does not take a closed Document for a deleted one. `project.keep` takes one deletion back, as a step of its own.
- **Files changed by another program** are read again when the window gets the focus, for every kind of Document, unless it was changed here. The size and date come first, so only what changed is read.
- **A file that more than one editor can open:** `opensAs(path)` lists the kinds, the usual one first, and `project.openFile` takes one of them (`as`).
- Not yet: removing attachments nothing uses.

### 8.2 Workspaces as built

**Built** (`packages/shell/src/session.ts`, `shell.tsx`):
- **Tabs** in a main window's Top bar: click to switch, double-click to rename in place, drag to reorder, right-click for Rename, Duplicate, Delete, Move Left/Right and Export…, and **+** for Duplicate Current, the templates and Import…. Commands: `workspace.activate`, `workspace.add` (`from`, `template`, or an imported `layout`), `workspace.rename`, `workspace.delete` (never the last one), `workspace.move`, `workspace.export`, `workspace.import`.
- **Undo:** adding, renaming, deleting and moving a Workspace are Undo steps; switching is not (as in Blender). A layout change belongs to its Workspace: undoing it changes that Workspace even while another one is shown.
- **The session** (`session.json`, version 1) holds the Workspaces, the windows (which Workspace each main window shows, each child window's Layout, its status bar and screen position), the Documents with their Selections and the active one, and which Plugin each saved Editor type came from, so a Placeholder can name a missing Plugin. It is saved shortly after each change, every 3 seconds when editor state has changed, when the page is hidden, and before the desktop window closes. Undo history is not saved. A Document kind marked `"transient": true` in its manifest (the Outliner's Folder) mirrors something outside the app and is read again from there, so it is not saved.
- **Restoring:** each file is checked and migrated as it is read. A Workspace whose Layout does not validate is left out with a message, and the rest is restored. The other windows reopen at their old place; a browser blocks pop-ups nobody clicked for, so there the Workspaces stay in the tabs and a message says so.
- **File menu:** Import Workspace…, Export Workspace… (`*.workspace.json`, `{ format: "chimerikal.workspace", version, workspace: { name, layout } }`, through the system's file dialogs: the browser's, or in the desktop app its own through Rust, `ShellOptions.textFiles`), Save as Default Workspaces (`startup.json`), Load Default Workspaces, and Load Factory Settings, which brings back the host app's Workspaces and the default Preferences. Both loads are one Undo step and close the other windows.
- **The host app** gives its factory Workspaces (`ShellOptions.workspaces`, also the + button's templates) and may name one to start on (`start`; the reference app's `?layout=drawing`). A first session starts from the user's Default workspaces, else the factory ones. `?fresh` starts from them without reading the last session.

---

### 8.3 Files other programs can use

Agreed with the author on 2026-12-20, in three steps, all built: the Outliner as one tree, plain files, and data as code (§8.1). In the same line, agreed and built on 2026-12-28 ([I30](INTERACTION-REVIEW.md)):

- **A Rich Text is a Markdown file.** Kind `markdown`, plain, `.md` and `.markdown` (`plugins/text/src/markdown.ts`). Its data is its text; the ProseMirror document is read from it (`page.ts`: `pageOf`) and never stored. The old kind `richtext` (JSON) still opens and saves, is `"retired": true` in the manifest so that New does not offer it, and becomes Markdown when the user asks (`text.markdown`).
- **Writing back** (`rewrite`): the blocks of the new version are compared with those read from the file. Blocks that are the same keep their characters. In one that changed, only the words that differ are replaced, if reading the result gives what was meant; otherwise the block is written anew. Lists that would run into one another get another sign. `page.test.ts` edits this app's own guide at random and checks that nothing else changes.
- **HTML** that a Rich Text has no word for is a code block, or a small tag in the line, both in the language `<>`. Preview shows what it means, without scripts, and loads nothing from the web.
- **Pictures** are attachments by their path in the text. The app finds them by the fingerprint in the name (`attachmentsIn`), so pictures the user put there themself are shown and never touched.
- **File Types** (`packages/shell/src/filetypes.ts`): the defaults come from the manifests (`extension`, `opens`, formats with `opens`, and `shows`). The user's changes are one hidden setting, `app.fileTypes`, so that an ending a Plugin adds later still gets its default. `project.fileType { ending, editor }` changes one; `project.opensIn(path)` says what a file opens in.

Not yet: footnotes, boxes to tick in a list of tasks, and more than one paragraph in a cell.

## 9. Cross-platform notes

- **Windows first:** WebView2, with an NSIS installer built by `tauri build`. Check behaviour at high DPI and with display scaling above 100%.
- **macOS:** WKWebView. The keymap maps `Mod` to Cmd, and menus, tooltips and the Keymap show chords the Mac's way (`⇧⌘Z`, `chordLabel`). Not yet looked at: the Mac's own menu bar and trackpad gestures.
- **Linux:** WebKitGTK is the slowest and most inconsistent of the three. Test canvas and WebGL performance early.
- **Nothing depends on Chromium in the desktop app:** folders and file dialogs go through Rust (§7.3 `files`), Resolution Scale through the host's zoom, and child windows are closed from Rust (`window_destroy`), since a pop-up closed from the page only goes out of sight in WebView2.
- **Security policy:** only a built desktop app has one (`csp` in `tauri.conf.json`), so `npm run dev` and the browser demo never show what it blocks. Scripts come from the app alone, pictures from the app, `data:` and `blob:`, and nothing from the web. Tauri must not add its nonce to `style-src` (`dangerousDisableAssetCspModification`), or every style sheet an editor adds is refused. `apps/desktop/test/config.test.ts` guards these.
- **Builds:** `.github/workflows/desktop.yml` builds Windows (NSIS), macOS (app and dmg) and Linux (deb and AppImage) on GitHub Actions, run by hand or by pushing a `v*` tag, and keeps each as a download. The builds are not signed. `.github/workflows/ci.yml` checks Windows on every push to `main` and every pull request, without making installers. It checks all three systems for a `v*` tag and when it is run by hand (`gh workflow run ci.yml`), which is done when a milestone (§11) is finished or the author asks (since 2026-12-23).
- **Multiple windows** (built): the first window holds the app. Every other window is a pop-up it opens and draws into, so all windows share one JS context: one DataStore, Undo history, Command registry, Properties and menu list, with no syncing. Each window has its own Layout, editors, keys and menus. A layout Command names its window (`window: 'w2'`) once more than one is open. Styles are copied into each new window, including those Plugins add later. In the desktop app, `open_main` (`src-tauri/src/lib.rs`) lets the first window open `about:blank` windows and the project's GitHub pages, and nothing else; the first window opens all of them. Tauri's own handler for dropped files is off in every window, because it takes drag and drop away from the page. **Duplicate Area into New Window** (View menu, or Shift+drag from an Area's corner, as in Blender) opens a child window with a copy of that Area, over where the Area is. Limits: closing the first window closes the rest; a browser may block a pop-up asked for from a pop-up unless pop-ups are allowed for the site; an editor must take frames, resize observers and `devicePixelRatio` from the window its element is in (`el.ownerDocument.defaultView`), not the global `window`: a covered or minimized window gets no frames, so the global ones stall in every other window (the shell and the Canvas Demo do this).

---

## 10. Repository layout

```
universal-editor-suite/
├── packages/
│   ├── layout-core/     # pure layout geometry + ops + validation (no DOM)
│   ├── core/            # commands, settings, undo, persistence, data, notify, motion kit
│   ├── plugin-api/      # public, versioned TS types (published to npm for plugin authors)
│   ├── shell/           # SolidJS rendering of areas, gestures, top bar, menus
│   └── platform-tauri/  # planned: PlatformAdapter implementation for Tauri
├── apps/
│   └── desktop/         # reference host app (Vite + Tauri; src-tauri/ Rust)
├── plugins/             # built-in editors, written against plugin-api only
│   ├── data-visualizer/ # built (DV2): animated collections editor (docs/DATA-VISUALIZER.md)
│   ├── properties/      # built: the Properties editor (target menu, pin)
│   ├── undo-history/    # built: every Undo step in the app and the call that made it; pick one to go there
│   ├── outliner/        # built: one tree of the Project's folder, the Documents in it and their Items
│   ├── viewer3d/        # built: the 3D Viewer, with animation layers (§7.14)
│   ├── text/            # built: the Text Editor, plain and Rich Text (docs/SUITE.md, ADR-0005)
│   ├── demo-editors/    # built now: Shapes, Text, Canvas Demo, Info and Crash Test, for exercising the shell
│   └── example-documents/ # example Documents as templates (project/ holds them as Document files); development builds only
├── examples/            # Plugins written outside the workspaces: sticky-note (one JS file, no build step)
├── prototypes/          # throwaway prototypes that answer design questions (shared/ = motion kit, Notify, Step-through engine)
└── docs/
```
Embedding apps depend on `layout-core`, `core`, `shell` and `plugin-api`, and supply their own `PlatformAdapter`.

---

## 11. Milestones

| Phase | Deliverable | Done when |
|---|---|---|
| **0. Scaffold** | npm-workspaces monorepo, Vite, Tauri 2 window on Windows, lint, typecheck, Vitest, CI | An empty window opens from `npm run dev`, and CI is green. |
| **1. Layout core** | Data model, split, join, moveEdge, swap, maximize, resize resolver, validate, serialize | Property tests pass over thousands of random operation sequences. |
| **2. Shell** | Areas drawn on screen, edge drag, corner split and join gestures with previews, edge context menu, editor-type dropdown with placeholder editors | Every layout operation can be done with the mouse, and the result matches Blender's feel. |
| **3. Editor API v0** | Plugin manifest, registry, editor lifecycle, per-area state and `editorHistory`, command registry, error boundaries, 2–3 built-in editors as plugins | Built-in editors use only `plugin-api`. One crashing editor does not take down the app. |
| **4. Workspaces** ✓ | Workspace tabs, persistence with migrations, startup and default files, import/export, missing-plugin placeholders | Closing and reopening the app restores everything exactly. |
| **5. External plugins** ✓ | Plugin folder discovery, enable/disable UI, permissions, dev-mode hot reload, `plugin-api` published | A plugin written outside the repo installs and runs. |
| **6. Customization II** ✓ | Theme tokens and theme files, keymap editor, UI scale, command search | Users can restyle the app and rebind keys without editing code. |
| **7. Platforms & windows** | macOS and Linux builds, drag an area into a new window | The app runs on all three operating systems, and multiple windows share state. |

**Progress (2026-12-15):**
- **0. Scaffold:** npm workspaces, Vite dev server (`npm run dev`, the `desktop` entry in `.claude/launch.json`), strict TypeScript (`npm run typecheck`), Vitest (`npm test`), and the Tauri 2 window: `npm run tauri:dev` opens it on Windows, `npm run tauri:build` makes an NSIS installer. The Tauri app lives in `apps/desktop/src-tauri` (generated by `tauri init`, identifier `dev.chimerikal.desktop`, a strict CSP, only `core:default` permissions). CI (`.github/workflows/ci.yml`) runs the typecheck, the tests, the web build and `cargo check` on Windows for every push to `main` and every pull request (on macOS and Linux at milestones and on request, §9), and the licence check (`npm run licences`, `scripts/check-licences.mjs`): every npm package the app ships and every Rust crate must have a licence on its list (MIT, Apache-2.0, BSD, ISC, Zlib, MPL-2.0 and the like). Not yet: lint.
- **1. Layout core:** done. 40 tests, including property tests over 2,000 random sequences of up to 80 operations each.
- **2. Shell:** done in the browser. Edge drag with live preview (Ctrl snaps to 5%), corner split and join with overlays, the edge context menu (interactive Vertical/Horizontal Split, Join keeping either side, Swap), the Editor-type menu with Remembered state, Maximize (button and Ctrl+Space), layout Undo/Redo, Notifications in the Area or Status bar, failed editors with Reload, Placeholders for missing editor types. Everything runs through Commands and the Keymap in `packages/core`.
- **3. Editor API v0:** done. Documents with a shared Selection (`ctx.data`), Document kinds, the property renderer (`ctx.properties`), editor menus (`ctx.menu`), and the **Properties** editor (`plugins/properties`). The demo **Shapes** editor shows a Scene Document whose shapes can be selected, dragged, added and deleted. The **Data Visualizer** is a plugin (DV2): its data is a Document, its Operations are Undo steps, and its selected Item shows in Properties. The **Undo History** editor (`plugins/undo-history`, over `ctx.history`) lists every Undo step with its Command call. The **Outliner** (`plugins/outliner`) shows an opened Folder, in its Files Display mode, over Properties as in Blender. The **Top bar menus** and **New Window / New Main Window** are built (§5.1, §9). **Plugin manifests**, the **Plugin registry** with activation on first use, and **Preferences** are built (§6.1, §6.3, §7.3): every built-in editor is a Plugin with a `plugin.json`, and the Shapes layout loads only the two Plugins it shows. Moved on: the Motion kit as a shared service waits for a second animating editor (§7.6).
- **Projects** (§8.1, ADR-0006): File › Open Folder… opens a folder as the Project, Save writes each changed Document as a JSON file in it, and the Outliner shows and marks them. Checked in the browser and the desktop app.
- **5. External plugins:** done ([ADR-0007](adr/0007-installed-plugins.md), §6.3, §6.4). The Sticky Note example (`examples/sticky-note`) installs and runs in the browser and in the desktop app, from Install Plugin… or dropped into the desktop app's Plugins folder by hand; linked, it reloads within a second of saving its code, keeping the note's text. Plugins can be turned off and on while the app runs, and `files` is a real permission. `@chimerikal/plugin-api` 0.10.3 builds a types package (`npm pack -w @chimerikal/plugin-api`); it stays `private` until a licence is chosen (§12, question 4), so it is not on npm yet.
- **6. Customization II:** done (§7.1, §7.4). Command search (F3), Dark and Light themes with every colour editable in Preferences, theme files, the Keymap editor, and Resolution Scale in the desktop app. Checked in the browser, and Resolution Scale in the desktop app (milestone 7).
- **7. Platforms & windows:** built, not yet run on macOS or Linux. Duplicate Area into New Window (View menu and Shift+drag from a corner); folders, file dialogs and closing windows through Rust, so the desktop app no longer needs Chromium's File System Access API; Mac-style chords; and the Desktop workflow that builds all three. Checked in the desktop app on Windows: the system folder dialog opened a Project, the new window opened over its Area and closed for good, and Resolution Scale zoomed every window with menus in place. The workflow's first run (2026-12-17) built all three: an NSIS installer, an Apple Silicon app and dmg, and a deb and AppImage. Still to do: try the builds on a Mac and on Linux, and an Intel Mac build (window opening, `light-dark()` and `color-mix()` need WebKitGTK 2.44 or later).
- **4. Workspaces:** done (§8). Closing and reopening restores the Workspaces, each Area's editor and state, the Documents and Selections, the windows and the status bar; checked in the browser and in the desktop app, where the session lives in the app-data folder. Not restored: Undo history, opened Folders (the browser gives no lasting access to them without asking again), and in the browser, other windows.

The **Data Visualizer** editor runs as a separate track (DV1–DV6) alongside phases 3–5. See [DATA-VISUALIZER.md](DATA-VISUALIZER.md).

Phases 1 and 2 carry the most risk, so a throwaway prototype of the corner split/join gesture is worth building early to confirm it feels right.

---

## 12. Open questions

1. **What will the first real editors be?** For example code or text, node graphs, 3D viewports (built, §7.14) or data tables.
   The answer decides how heavy `DataService` needs to be, from a simple key-value store to a full document model with change events.
2. **Plugin backends:** will plugins need native code, such as file processing or hardware access?
   If yes, choose between Rust plugins loaded as dynamic libraries, which are fast but fragile across ABI versions, and **sidecar processes** that talk over IPC, which are safer and can be written in any language.
3. **Distribution of third-party plugins:** a manual folder drop for v1, or a plugin registry later?
   v1 (built): Install Plugin… from a folder, or a folder dropped into the Plugins folder (ADR-0007). A registry later.
4. **Licensing** of the core library if others will embed it, for example MIT or Apache-2.0.
