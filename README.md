# Universal Editor Suite

A single, local, offline-first application for creating and editing documents of
every kind: rich text, spreadsheets, slides, vector graphics, and pixel images,
built from three shared blocks (text flows, grids, and pages) so anything can
appear inside anything else.

It is built on **Chimerikal**, its application framework. The window works like
Blender's: it is tiled into Areas, any Area can show any Editor, and you split,
join and resize them freely. Editors are Plugins, all written against the same
Plugin API.

**Try it:** [the browser demo and the design mockups](https://jonathansatterthwaite-stack.github.io/universal-editor-suite/),
published from `main` by GitHub Pages.

**Learn to use it:** the [user guide](docs/guide/README.md).

## Status

Built:

- The layout engine and shell: Areas, splitting, joining, resizing, Maximize,
  the Editor-type menu, the Keymap and Notifications.
- **Customization**: Command search (F3), Dark and Light themes with every colour
  editable in Preferences and theme files, a Keymap editor, and Resolution Scale
  in the desktop app.
- Documents with a shared Selection, and one Undo history for every Document and
  the layout.
- **Projects**: File › Open Folder… opens a folder on disk as the project, and
  Save (Ctrl+S) writes each Document as a JSON file in it, keeping your folders.
  The **Outliner** shows the folder like VS Code's explorer, with each Document
  in its place and what is in it. Make, move, rename and delete files and folders
  there: the disk follows when you save (in Chrome, Edge, or the desktop app on
  any system).
- The **Properties** editor and the **Undo History** editor.
- File, Edit, View, Window and Help menus, and Blender's **New Window**,
  **New Main Window** and **Duplicate Area into New Window** (or Shift+drag an Area's corner): every window shows the same data and shares one Undo history. The Undo History
  shows the Command call behind each step, like Blender's Info editor.
- Plugins with a `plugin.json` manifest: each one's code is loaded only when it
  is first needed. **Edit › Preferences…** shows every Plugin's settings.
- **Plugins** from outside the app: a folder with `plugin.json` and one JavaScript
  module. Edit › Preferences › Plugins installs one, links one you are writing (it
  reloads when you save), turns any plugin on or off, and shows what each asks to
  access. Try `examples/sticky-note`.
- **Documents** made, duplicated, renamed and deleted from each editor's header
  (like Blender's data-block selector) or the **Outliner**. Development builds (`npm run dev`) start with
  example Documents and offer more under New; a release build (`npm run build`)
  has none.
- **Workspaces** as tabs in the top bar, like Blender's: add, rename, reorder,
  delete, import and export them. The app reopens exactly as you left it, and
  you can save your own Default Workspaces or Load Factory Settings.
- The **Text Editor**, for plain text and for writing: headings, lists, tables, quotes, code, formatting,
  links and images, with every change in the one Undo history. Its headings and
  images are in the Outliner. Switch to **Markdown** to edit the same text as it is
  written. It is saved as Markdown (`.md`), and only the words you edit change in the file. Any other text file in your folder opens
  in it too, such as `.csv` or code, and is saved back exactly. **File Types** in Preferences says which editor opens what.
- **Find and Replace** (Ctrl+F, Ctrl+H) in every editor of text.
- **Import and export**: Markdown, HTML and plain text, with the pictures inside the file. Drop files or a whole folder on the app to import them, with the pictures beside them. Plugins can add formats.
- **Print and PDF** (Ctrl+P): Text and Rich Text, on the paper of your choice. The Windows app saves a PDF directly; elsewhere the print dialog does.
- The **Data Visualizer**, which shows and edits data structures as Cards,
  Table, Plot, Graph, Matrix or Tree, with Step-through algorithms. The data is an ordinary
  Python, JSON or JavaScript file, read but never run. A change rewrites only the value it
  changed, and the Text Editor can show the same file beside it.
- The **Image Editor**: icons and textures, dot by dot, with a mirror. PNG files are saved with exactly the
  same colours. Plugins can hand it what they keep as squares, such as the ground of a game's map.
- The **3D Viewer**: models (glTF, FBX, OBJ, STL, PLY) and simple shapes, with a stack of
  animation layers for each. Play and blend the clips in a file, and add procedural
  motion from formulas, driven by your own sliders.
- A Tauri 2 desktop window.

Not built yet: the Grid and Page editors. See [docs/SUITE.md](docs/SUITE.md) for the phases.

## Run it

Needs Node.js. For the desktop window, also Rust (via rustup).

```
npm install
npm run dev          # http://127.0.0.1:5173 in a browser
npm test
npm run typecheck
npm run tauri:dev    # the native window (uses `npm run dev`'s server if it is running)
npm run site         # the public site (demo, mockups, prototypes) into _site/
npm run licences     # every dependency the app ships has an allowed licence
```

On Windows, double-click `run-desktop.bat` to open the native window. It installs
packages when they are missing or out of date, and shows the window that is already
open instead of opening a second one.

## Docs

- [docs/guide/](docs/guide/README.md): how to use the app. The rest is for people building it.
- [docs/PLAN.md](docs/PLAN.md): Chimerikal, the framework: its architecture and milestones.
- [docs/SUITE.md](docs/SUITE.md): the product plan: the three blocks, the phases and the file format.
- [docs/format.md](docs/format.md): the files in a Project folder, and how a save writes them.
- [docs/adr/](docs/adr/): architecture decisions.
- [GLOSSARY.md](GLOSSARY.md): one term per concept.
- [docs/DATA-VISUALIZER.md](docs/DATA-VISUALIZER.md), [docs/GRAPH-REPRESENTATION.md](docs/GRAPH-REPRESENTATION.md), [docs/DESIGN.md](docs/DESIGN.md), [docs/GENERALITY-REVIEW.md](docs/GENERALITY-REVIEW.md).

## Layout

`packages/` (layout-core, core, plugin-api, shell), `plugins/` (Editors),
`apps/desktop` (the host app and its Tauri side), `mockups/` and `prototypes/`
(design records).
