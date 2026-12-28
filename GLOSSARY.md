# Chimerikal

**Chimerikal** is a desktop framework whose window is tiled into Areas, the way Blender's is. It is the framework of the Universal Editor Suite ([docs/SUITE.md](docs/SUITE.md)). Each Area shows an Editor that a Plugin provides, and users reshape the tiling and save it as Workspaces.

Labelled mockups of most of these terms are in [docs/DESIGN.md](docs/DESIGN.md).

## Language

### Window and layout

**Window**:
An OS-level window of the app. It shows exactly one Workspace at a time. Every Window shows the same Documents and shares one Undo history; each has its own Layout. There are two kinds, as in Blender:
- A **Main window** has the Top bar. **Window › New Main Window** opens one with a copy of the current window's Layout. Closing it does not close the others, except that the first window holds the app, so closing it quits.
- A **Child window** has no Top bar. **Window › New Window** opens one showing the biggest Area's Editor; **View › Duplicate Area into New Window**, or Shift+drag from an Area's corner, opens one with a copy of that Area. It closes with the Main window it came from.
_Avoid_: Screen, frame, popup, tab

**Workspace**:
A named, saved Layout that the user switches to through its tab in the Top bar. Workspaces belong to the app; each main Window shows one, and a Workspace is shown in one Window at a time.
_Avoid_: Perspective, screen, layout tab, page

**Layout**:
The arrangement of Areas that exactly tiles a Workspace, with no gaps and no overlaps.
_Avoid_: Arrangement, grid, dock

**Area**:
One rectangular tile of a Layout. It shows exactly one Editor at a time.
_Avoid_: Panel, pane, tile, view, dock, frame

**Edge**:
The boundary between two neighbouring Areas, or between an Area and the window border.
_Avoid_: Splitter, sash, border

**Divider**:
A run of connected, collinear Edges that move together when the user drags any one of them.
_Avoid_: Splitter, gutter

**Vertex**:
A point where Edges meet. Neighbouring Areas share it.
_Avoid_: Node, joint, corner point

**Area corner**:
The grab zone at each corner of an Area. The user drags from it to Split or Join.
_Avoid_: Action zone, handle, grip

**Top bar**:
The strip across the top of a Main window. It holds the **Top bar menus** (File, Edit, View, Window and Help), Undo and Redo, and the Workspace tabs; Edit › Command Search… opens Command search. Each menu item runs a Command, and Plugins add items to the menus (`ctx.menus`), as Blender add-ons do.
_Avoid_: Title bar, menubar, toolbar, ribbon

**Status bar**:
The strip across the bottom of a Window. It shows input hints for the current gesture and the app's status.
_Avoid_: Footer

**Tooltip**:
What shows when the pointer rests on a control. The shell draws every one in the theme, from a plain `title` or from a rich tooltip a Plugin sets (`ctx.tooltips.set`): a title, text, a shortcut, code, and media (images, GIFs, or SVG diagrams drawn in the theme's colours).
_Avoid_: Hint, popover, help bubble

**Notification**:
A short message the Host app shows in a standard place and then fades out, such as why an Operation was rejected. Feedback about an Area appears at the bottom of its Main region; anything else appears in the Status bar. Editors ask the host for one; they never draw their own.
_Avoid_: Toast (an implementation word), popup, alert, snackbar

### Inside an Area

**Region**:
A named part of an Area: header, toolbar or main. The Editor type decides which Regions exist, and the user can show, hide and resize them. There is no sidebar or footer Region: an Area shows one thing, and details go to Properties as **Editor panels**.
_Avoid_: Panel, section, pane

**Area shape**:
How an Area is shaped: wide (a low strip), tall (a thin column) or regular. The shell works it out with one rule for every editor and tells each one, so an editor can show the same content in another layout, as the Undo History becomes a row of steps in a wide Area.
_Avoid_: Breakpoint, size class, responsive mode

**Area header**:
The Region along the top of every Area. It holds the Editor-type menu, the Editor's own menus and the Maximize button. When the Editor's buttons do not fit, the header **folds**: a » button opens it over the Area's top, with the buttons on as many rows as they need, and the mouse wheel scrolls it sideways.
_Avoid_: Title bar, toolbar

**Editor-type menu**:
The menu at the left of an Area header that switches which Editor type the Area shows.
_Avoid_: Editor switcher, view picker

**Main region**:
The Region where an Editor shows its content. Every Editor has one.
_Avoid_: Viewport, canvas, body

**Toolbar**:
The Region that holds an Editor's Tools.
_Avoid_: Tool shelf, palette

**Editor panels**:
Panels an Editor adds to Properties about its own view of a Document: what is not a Field of the data, such as the code of the last Operation, Step through, or actions on the Selection. Properties shows them below the Fields, from the Editor focused last among those showing that Document.
_Avoid_: Sidebar, N-panel, drawer, inspector (there is no Region inside an Area for them)

**Panel**:
A collapsible, titled group of controls inside a Region.
_Avoid_: Section, group box; never use "panel" to mean an Area or a Region

### Editors and tools

**Editor type**:
A kind of view that a Plugin contributes, such as Text Editor or Outliner.
_Avoid_: View type, panel type, tool window

**Editor**:
One live instance of an Editor type, shown in one Area.
_Avoid_: View, panel, widget

**Editor state**:
What an Editor needs to look the same after a restart, such as scroll position, zoom or the open Document. It is saved with the Workspace.
_Avoid_: View state, UI state

**Remembered state**:
The Editor state an Area keeps for each Editor type it has shown before. It is restored when the user switches the Area back to that Editor type.
_Avoid_: History, cache

**Tool**:
An interaction mode that the user picks from an Editor's Toolbar, such as Select, Insert or Delete, or Move, Rotate and Scale in the 3D Viewer. Tools belong to the Editor, not to one Representation: each Representation says what a Tool means in it (Insert adds an Item in Cards, a row in a Table, a node in a Graph).
_Avoid_: Using "tool" to mean a Plugin or an Editor

**Properties**:
The Editor type that shows the Fields of one target, picked from the target menu in its Area header: the **Selected item** (the active Item of the Active document's Selection) or the **Document** itself. **Pin** keeps showing what is there now, whatever is selected later. Its Panels are drawn by the host: the Document kind's Fields first, then the Editor panels of the Editor focused last on that Document.
_Avoid_: Inspector, property editor, details pane

**Outliner**:
The Editor type that shows what is in the app as one tree: the Project's folder, drawn like the explorer in VS Code (folders first, then Documents and files by name), with each open Document in its place and its Items under it, as its Document kind lists them. With no Project open it lists the Documents. It opens and highlights the Active document. Documents, files and folders are made, renamed, moved and deleted there as **Folder changes**. Selecting a file or folder selects an Item of the Folder Document, so Properties describes it.
_Avoid_: Explorer, file tree, project panel, Display mode (it had two until 2026-12-20)

**Folder change**:
A folder made, or a folder or file moved, renamed or deleted, in the app. It waits for Save, which does the same on the disk; until then the Outliner shows the folder as it will be, with a mark, and Undo takes the change back.
_Avoid_: staged change, pending operation

**Undo History**:
The Editor type that lists every Undo step in the app, oldest first, from every Document and the Layout. The current step is highlighted; picking a step undoes or redoes until the app is there. Undone steps stay in the list, dimmed, and other **Timelines** are indented under the step they leave from. A step's tooltip has a small picture of the Workspace as it was after it. Under each step is the **Command call** that made it, which can be copied and run again.
_Avoid_: Operation timeline, log, history panel

**Timeline**:
One way through the Undo steps, from the oldest state kept to a last step. A change made after an Undo starts a new one where the app is, and what was undone stays on the other. Undo, Redo and the app's state always follow one Timeline; picking a step of another moves the app to that one.
_Avoid_: branch, redo branch, version

**Failed editor**:
An Editor that has stopped working. Its Area shows the error and offers a reload while the rest of the app keeps running.
_Avoid_: Crashed area, error panel

**Placeholder**:
What an Area shows when its Editor type belongs to a Plugin that is not installed or not enabled. The Area keeps its Editor state until the Plugin returns.
_Avoid_: Missing editor, broken area

### Layout operations

**Split**:
Dividing one Area into two. Both start with the same Editor type.
_Avoid_: Subdivide, cut

**Join**:
Merging two Areas that share one full Edge. One Area grows to cover both, and the other is removed.
_Avoid_: Merge, combine, close

**Resize**:
Moving a Divider to change the size of the Areas on both sides of it.
_Avoid_: Drag edge, scale

**Swap**:
Exchanging the Editors of two Areas without changing the Layout.
_Avoid_: Switch, exchange

**Maximize**:
Temporarily showing one Area across the whole Workspace. Restoring brings back the Layout unchanged.
_Avoid_: Fullscreen, zoom

**Minimum size**:
The smallest width and height an Area can shrink to. Its Editor type sets it, above a floor the Host app sets. Splitting, Resizing and resizing the Window all follow the same Minimum size; if the Window is too small for every Minimum size along a row of Areas, they all shrink in proportion.
_Avoid_: Min bounds, clamp

### Commands and input

**Command**:
A named action that the user can run, such as Split Area or Save. Menus, Shortcuts and Command search all run Commands.
_Avoid_: Action, operator, function

**Command call**:
One run of a Command: its name, the module it belongs to and the values it was given, such as `shapes.move({ items: ['sun'], dx: 10, dy: 5 })`. The same call on the same data gives the same result, apart from new ids.
_Avoid_: Operator call, log line, macro

**Shortcut**:
A key or mouse combination bound to a Command.
_Avoid_: Hotkey, keybinding, accelerator

**Keymap**:
The full set of Shortcuts, together with the Context in which each one applies. The app and Plugins set Shortcuts; the user changes, turns off or adds them in Preferences › Keymap, and those changes are kept on top, so each can be reset on its own.
_Avoid_: Bindings, key config

**Clipboard**:
The host's one Cut, Copy, Paste, Duplicate and Delete, for the Items of the active Document's Selection. The Document kind says what a copy holds and where a paste goes. An Editor can have a clipboard of its own for what is no Item, such as one value in another Plugin’s file. Text keeps the browser's own.

**Find**:
The bar at the top of an Area that looks for text in what its Editor shows, marks every match and can replace them. Opened with Ctrl+F, or Ctrl+H with Replace.
_Avoid_: Search (that is Command search), filter

**Command search**:
A box that finds and runs anything the menus offer, by its name, its menu or its Command's id, as Blender's F3 Menu Search does. It lists every item of every Top bar menu, and the items Plugins put in the `search` menu, which has no button; what cannot run now is shown dim. Opened with F3 or Edit › Command Search….
_Avoid_: Command palette, operator search, quick open

**Context**:
The current situation (the focused Area, its Editor type and the Selection) that decides which Commands and Shortcuts apply.
_Avoid_: Scope, mode

**Undo step**:
One user-visible change that Undo reverses as a unit. It can be a change to a Layout or to a Document. It keeps the Command call that made it.
_Avoid_: Transaction, history entry

### Data

**Document**:
A unit of the user's data, such as a file, a canvas or a dataset, that Editors show and change. Documents live apart from Editors, so closing an Area never loses data.
_Avoid_: Data-block, model, asset

**Text**:
A Document of plain characters, every one kept as it is. It is the base of the **Text Editor**, which shows it as it is written, and what New makes there. Its file is a **Plain file**.
_Avoid_: Note

**File Types**:
Which editor opens files with which ending: a panel in Preferences, with a box for each editor. What a Plugin's manifest says is the default, the user's choice goes before it, and the longest ending wins.
_Avoid_: File association, default app

**Plain file**:
A file in the Project that holds text and nothing else, such as `.txt`, `.md`, `.csv` or source code. It opens when the user asks, as the kind its ending says (else a Text), not with the folder, goes by its whole name, and is saved back exactly.
_Avoid_: Text file Document, raw file

**Rich Text**:
Text with more to it: headings, formats, lists, tables, quotes, links and pictures, without pages. Its file is Markdown, a **Plain file** (`.md`); until 2026-12-28 it was JSON (`.richtext.json`), which still opens. A Document kind of its own, in the same Text Editor, which shows it **Formatted**, as **Markdown** or as a **Preview**, which is only for reading: three views of one Document. A Text can be made a Rich Text and the other way round; it stays the same Document.
_Avoid_: Flow (its name until 2026-12-20), word document, article

**Drawing**:
A Document of shapes on a canvas, shown by the Drawing Editor. Its id in the code and its file extension are still `scene`.
_Avoid_: Scene, Shapes

**Image**:
A Document that is one grid of coloured dots, painted in the Image Editor. Its file is a PNG.
_Avoid_: Bitmap, raster, Canvas (the editor to come, of Pages)

**Picture**:
In the code and for Plugins: a grid of **cells** in one or more **layers** that a Document has in it, for an editor to paint. A cell is a colour, or one of the values the layer names. An Image is one Picture; a game's map can be another. In the interface the word means what it always does, such as a photo in a Rich Text.
_Avoid_: Tilemap, texture

**3D Scene**:
A Document of 3D **objects**, shown by the 3D Viewer. An object is a simple shape or a model file. Its id in the code is `scene3d`.
_Avoid_: World, viewport (that is what a viewer shows), stage (a class in the code)

**Crowd**:
Many things that look alike in a 3D picture that a Plugin draws, such as all the trees of one kind. Each has its own place, size, colour and pose. The word is for Plugin authors: it is not in the interface.
_Avoid_: Instances, particles

**Animation layer**:
One thing that moves an object of a 3D Scene: a **Clip** or a **Motion**. An object's layers are a list, applied from the top down. Each has a **weight** from 0 to 1, and goes over the layers above it or is added to them. In the interface, inside the Animation list, "layer" is enough.
_Avoid_: Track, channel, action, strip, modifier

**Handles**:
The arrows, rings and boxes on the selected object in the 3D Viewer, dragged to move, rotate or scale it. The Tool says which there are.
_Avoid_: Gizmo, manipulator, widget

**Clip**:
An animation from a model's file, as an Animation layer.
_Avoid_: Action (Blender's word), take

**Motion**:
A procedural Animation layer: **formulas** for how far something turns, moves or grows at each moment.
_Avoid_: Procedural animation (in the interface), driver, expression

**Formula**:
Text that works out a number from the time and from the user's own properties, such as `sin(t * 2) * 15`. It is read by the app's own parser and never run as code.
_Avoid_: Expression, script

**Document selector**:
The control in an editor's header that says which Document it shows, as Blender's data-block selector does: a menu of the Documents of its kind (or kinds), the name (type to rename), **+** (New) and a bin (Delete). New, Duplicate and Delete are Commands and Undo steps, wherever they are run from.
_Avoid_: Data-block browser, file picker

**Template**:
A Document to start from, offered under New beside an empty one, such as the Data Visualizer's "Creature evolutions" example. Any Plugin can contribute templates for any Document kind. Some open by themselves when the app starts fresh. The example templates are only in development builds.
_Avoid_: Preset, example (for the mechanism), starter

**Selection**:
The items of a Document that the user has picked. All Editors showing that Document share it. One of them is the **active** Item, the one shown where only one can be. Changing the Selection is not an Undo step.
_Avoid_: Active items, focus

**Format**:
A kind of file of other apps that Documents of one kind can be imported from, exported to, or both, such as Markdown for a Rich Text. A Plugin contributes it. The Documents' own files are not a Format: they are opened and saved.
_Avoid_: Converter, filter, file type

**Attachment**:
A file that belongs to a Document but is not JSON, such as a picture. It is saved beside the Document, whose data holds a reference to it.
_Avoid_: Asset, resource, media, blob

**Folder**:
A folder on the user's disk that the user opened. Its listing is a Document (kind Folder) whose Items are the files and folders inside it, by path. Reading it again from disk is not an Undo step. The app remembers opened Folders, but after a restart it must ask the user again before reading one.
_Avoid_: Directory, workspace folder (a Workspace is a saved Layout)

**Project**:
The Folder the app has open (File › Open Folder…). Each of its Documents is a file in it, named after the Document with its Document kind's extension, and Save writes the changed ones there. Plain files open as Documents one at a time. The user's own folders inside it are kept.
_Avoid_: Workspace (a saved Layout), solution, package

**Active document**:
The Document shown by the most recently focused Area that shows one. Properties follows it.
_Avoid_: Current file, focused document

**Document kind**:
What a kind of Document is, contributed by a Plugin: its title, the extension of its files in a Project (`.scene.json`), and, optionally, what a new one holds, its Items as a tree for the Outliner, and how its Items are described as Panels of Fields.
_Avoid_: Document type, schema (a Graph schema is something else)

**Field**:
One labelled control in a Panel that shows and edits one value of a Document, such as Width or Color. Editing it is an Undo step.
_Avoid_: Property, widget, input; not a Record's field, though a derived Field often shows one

**Property list**:
A list in a Panel, with the buttons Add, Remove, Move up and Move down, whose picked row shows its own Fields below. It edits a list in the Document, such as the shapes of a Drawing.
_Avoid_: Collection (that is data), table, stack

**Custom property**:
A named value that the user adds to a Document or an Item, with a type that says how it is edited: Number, Factor, Percentage, Text, Dropdown, Checkbox, Colour or Date. It is kept with the Document, and beside a plain file.
_Avoid_: Metadata, tag, attribute; not a Quality, which a Graph's connections have

### Plugins

**Plugin**:
An installable package that adds Editor types, Commands, Shortcuts, menus or settings to the app. Built-in features are Plugins too. The user can turn any Plugin off in Preferences, except the one that shows Preferences.
_Avoid_: Add-on, extension, module, mod

**Installed plugin**:
A Plugin copied into the Plugins folder: a folder with its Manifest and its code, one ES module with no imports. It can be removed again.
_Avoid_: External plugin, third-party plugin (where it comes from is not the point)

**Plugins folder**:
Where the Host app keeps Installed plugins, one folder each: `plugins` in the app-data folder in the desktop app, where a Plugin's folder can also be dropped by hand, and the site's private storage in a browser.
_Avoid_: Add-ons directory, extensions folder

**Built-in plugin**:
A Plugin that ships with the Host app.
_Avoid_: Core plugin, bundled extension

**Manifest**:
A Plugin's description of itself: its identity, its version, what it contributes and what it needs. It is the Plugin's `plugin.json`, and it is read without running any of the Plugin's code.
_Avoid_: Package file, config

**Contribution**:
One thing that a Plugin adds to the app, such as an Editor type, Command or Shortcut. Each one is declared in the Manifest.
_Avoid_: Extension point (that is the slot, not the thing that fills it)

**Permission**:
Access to something outside the app, such as the user's files or the network. A Plugin must declare it before the Host app allows it. The user sees the list before installing; `files` is the only one so far.
_Avoid_: Capability, scope, grant

**Plugin API**:
The versioned set of services that the Host app offers to Plugins. Each Plugin states which Plugin API versions it works with.
_Avoid_: SDK, host API, extension API

**Activation**:
The moment a Plugin's code first runs. It happens only when one of the Plugin's Contributions is first used: an Area shows one of its Editor types, one of its Commands runs, or a Document of one of its kinds is open. Until then its Commands exist as stand-ins that activate it.
_Avoid_: Loading, startup

**Linked plugin**:
A Plugin the Host app runs from a folder the user picked, instead of a copy in the Plugins folder, and loads again whenever its files change, keeping each Editor's state. It is how Plugins are written.
_Avoid_: Developer mode, dev plugin, hot reload (that is what it does, not what it is)

### Product and customization

**Framework**:
The reusable core that apps embed to get Areas, Workspaces and Plugins.
_Avoid_: Engine, SDK, library

**Host app**:
An app built on the Framework that loads Plugins. The project ships a reference Host app.
_Avoid_: Runtime, client, editor app

**Preferences**:
The user's own settings for the Host app and its Plugins. They are the same in every Workspace and window; there are no per-Workspace overrides. **Edit › Preferences…** shows them in a Properties editor whose target is Preferences, in a window of its own. Changing one is not an Undo step.
_Avoid_: Options, config, workspace overrides. In code, one Preference as a Manifest declares it (title, type, default) is a **setting** (`contributes.settings`, `ctx.settings`); that is the only use of the word.

**Reduced motion**:
A Preference, defaulting to the OS setting, under which nothing moves, scales or draws in. Feedback stays visible as colour instead. It is applied once, by the shared motion kit, so every Editor follows it. An Editor may offer a shortcut button for it; the button sets the Preference, so every Area changes together.
_Avoid_: Animations off, low motion

**Speed**:
How fast an Area animates and steps through, from ¼× to 4×. It is Editor state: one value per Area, shared by the Editor's speed control, the **Step bar** and any Representation the Editor hosts. It is a working choice, so unlike **Reduced motion** it is not a Preference.
_Avoid_: Animation speed setting (as if each control had its own)

**Workspace template**:
A ready-made Workspace that the user can add as a starting point.
_Avoid_: Preset, default

**Default workspaces**:
The set of Workspaces that a new session opens with. The user can replace them with their own.
_Avoid_: Startup file, template

**Factory settings**:
The Default workspaces and Preferences that the Host app shipped with.
_Avoid_: Reset state, original config

**Session**:
The Workspaces, Windows and Documents as the user left them, saved as they change and restored at the next start. Undo history and Transient Documents are not part of it.
_Avoid_: Autosave, project, scene file

**Transient**:
Said of a Document kind whose Documents mirror something outside the app, such as a folder on disk. They are read again from there rather than saved with the Session.
_Avoid_: Temporary, unsaved

**Theme**:
The colours of everything the app draws: a value for each **Theme token**. The app comes with Dark and Light; in Preferences the user picks one and can change any colour, which is kept on top of it. A **theme file** (`.theme.json`) holds every colour, to share or import.
_Avoid_: Skin, style, color scheme (the browser's word for light or dark only)

**Theme token**:
One named colour of the Theme, a CSS custom property such as `--accent` or `--panel-bg`. The shell and every editor draw with the tokens, so a Theme reaches all of them.
_Avoid_: Design variable, CSS variable (in user-facing text)

**Resolution Scale**:
The Preference that makes everything in every window larger or smaller, as page zoom (Blender's name for it). In the desktop app; in a browser its own zoom does the same.
_Avoid_: UI scale, zoom level, DPI

### Data Visualizer

**Data Visualizer**:
The Editor type that draws data structures as Cards and animates every Operation on them.
_Avoid_: Debugger view, inspector, data viewer

**Value**:
Any piece of data the Data Visualizer can show, such as a number, a string or a Collection.
_Avoid_: Object, datum

**Binding**:
A name that refers to a Value, such as `scores`. Each Card is headed by its Binding.
_Avoid_: Variable, label, field

**Alias**:
A second Binding for the same Value. A change made through one shows through the other.
_Avoid_: Copy (a copy is a separate Value)

**Collection**:
A Value that contains other Values. Its kind is Sequence, Tuple, Set, Mapping, Record or Linked list.
_Avoid_: Container, data structure, data object

**Item**:
One Value inside a Collection. In a Mapping, an Item is a key together with its value.
_Avoid_: Element, entry, member

**Sequence**:
An ordered, indexed Collection that can change, such as a Python `list` or a JavaScript `Array`.
_Avoid_: Array, list (those are Notation names, not the model's)

**Tuple**:
An ordered Collection of fixed length that cannot change after it is made.
_Avoid_: Frozen list, record

**Set**:
An unordered Collection in which each Value appears at most once.
_Avoid_: Bag, unique list

**Mapping**:
A Collection of unique keys, each paired with a value, such as a Python `dict` or a JavaScript `Map`.
_Avoid_: Dictionary, map, hash, object

**Record**:
A Collection with a fixed set of named fields, such as a JavaScript object or a Python dataclass.
_Avoid_: Struct, object, class

**Linked list**:
A Collection of nodes in which each node holds a Value and a Reference to the next node.
_Avoid_: List (on its own, "list" means a Python Sequence)

**Reference**:
An arrow from one Value to another, such as a node's link to the next node or two Bindings sharing one Collection.
_Avoid_: Pointer, link, edge (Edge is a layout term)

**Card**:
The box in the Data Visualizer that shows one Binding and its Value.
_Avoid_: Panel, widget, node

**Representation**:
How data is drawn: cells, chips, key rows, nodes, a summary, or a Graph, Matrix, Table, Plot, Tree or Code. Each Collection kind has a default inside Cards; the Area as a whole switches Representation from one Representation menu. Each Representation has a fit test, settings and a renderer, and edits only through Operations.
_Avoid_: View, layout, style

**Representation menu**:
The one switcher in the Data Visualizer header: Cards, Table, Plot, Graph, Matrix, Tree, Code. It lists only the Representations that fit the current data.
_Avoid_: Mode switch, view tabs

**Suggestion**:
A banner offering the Representation that best fits some Bindings, from its fit test's score. It can be dismissed.
_Avoid_: Detection (that is how a suggestion is found, not what the user sees), hint, prompt

**Table**:
A Representation of a Sequence or Mapping of similar Records: one row per Record, one column per field. It works on any data of that shape, not only graphs.
_Avoid_: Grid (a Grid is a Sequence of equal-length Sequences), spreadsheet

**Data as code**:
A Data Document's file is ordinary Python, JSON or JavaScript. The app reads the values in it and never runs it, and a change rewrites only the value it changed. The Data Visualizer and the Text Editor show the same file. Not to be confused with the Code echo, which shows one Operation.
_Avoid_: Code view, source (clashes with Data source), script

**View file**:
The small file beside a plain one, `party.py.view.json`, for what its text has no place for, such as how a graph is drawn. It goes wherever its file goes.
_Avoid_: Sidecar (that is a process here), metadata, settings file

**Notation**:
The language whose type names and syntax the Data Visualizer uses: that of the Document's file, so Python, JSON or JavaScript.
_Avoid_: Language mode, syntax

**Operation**:
One change to a Collection, such as insert, remove, set or sort. Every Operation is animated and is one Undo step.
_Avoid_: Mutation, action, edit

**Rejected operation**:
An Operation that the Collection's rules forbid, such as changing a Tuple. It is animated and explained but changes nothing.
_Avoid_: Error, failed edit

**Code echo**:
The code that performs the last Operation, written in the current Notation.
_Avoid_: Snippet, code preview

**Replay**:
Playing a Document's Operations again in the Data Visualizer, with animation, without changing the Document. It covers the steps the current Representation can draw, so a Graph starts where its graph was loaded. It is a Step-through, so it uses the same **Step bar**: it can be paused, stepped, sped up or finished, and Stop returns to where you were.
_Avoid_: Playback, rerun

**Step-through**:
An animated, one-step-at-a-time run of an algorithm (a sort, a search, a graph traversal, or a **Replay** of earlier Operations) that shows each comparison or move. Every Step-through uses the same engine and the same **Step bar**; the algorithms are entries in one list.
_Avoid_: Trace, walk, debug mode

**Step bar**:
The control strip a Step-through shows at the bottom of the Area's Main region: the algorithm, the step number, the caption, and pause, next step, **Speed** (the Area's one value), Finish and Stop. Stop undoes the run.
_Avoid_: Player, transport

**Data source**:
Where the Data Visualizer's Bindings come from: a Document of its own kind (`dataviz.data`, saved as a Python, JSON or JavaScript file in the Project), later a YAML or CSV file read as one, or a Live session.
_Avoid_: Backend, provider, feed, Scratch (the prototype's name for its in-memory data, before it became a Document)

**Live session**:
A Data source connected through a Plugin to a running program, whose Values it reads and can change.
_Avoid_: Debugger, runtime, attach

**Nested value**:
A Collection held as the value of an Item inside another Collection.
_Avoid_: Child object, sub-collection, inner list

**Path**:
The way to reach a Value from its Binding, written in the current Notation, such as `party[0].moves[1]`.
_Avoid_: Address, key path, selector

**Summary chip**:
The collapsed form of a Nested value, showing only its type and size.
_Avoid_: Preview, badge, pill

**Drill-in**:
Opening a Nested value as a Card of its own, headed by its Path. The Value is the same, not a copy.
_Avoid_: Pop out, detach, zoom

**Graph**:
A Representation that draws Records as boxes and the References between them as arrows. It is used when Records point at each other rather than nest.
_Avoid_: Diagram, network, node map

**Graph schema**:
The data that tells the Graph how to read a dataset: where its nodes and connections are, which fields set the label, Tier and colour, the names of its Relations, its Qualities, and which Binding holds Progress. It is the Graph's settings, saved with the data.
_Avoid_: Config, mapping, settings

**Tier**:
A horizontal band in a Graph. Its value comes from a tier field (such as stage or year) or, when there is none, is derived from the connections. Arrows between Tiers are vertical; arrows within a Tier are horizontal.
_Avoid_: Layer, rank, level, row

**Progress**:
The set of Records the user has reached, such as owned, learned or completed ones. It is ordinary data: a Set Binding of node keys, named by the Graph schema (or left out). Marking a Record is a Set Operation. Requirements are checked against it.
_Avoid_: Owned, unlocked, completed set (those are one domain's names for it)

**Relation**:
How a Reference moves between Tiers: forward, backward or sideways. It is derived from the Tiers at each end and never stored.
_Avoid_: Edge type, link type, kind

**Span**:
The number of Tiers a Reference crosses. A span above 1 skips Tiers.
_Avoid_: Distance, jump

**Quality**:
A named, typed property stored on a Reference, such as chance, cost, actor, level or item. Each is declared in the Graph schema. A **per-way** Quality can have a different value for each direction of a Two-way Reference and is shown on the label; any other Quality has one value, a default and a visual encoding.
_Avoid_: Attribute, tag, property, flag, Condition (merged into Quality: a former Condition is a per-way Quality)

**Two-way**:
A Reference that can be followed in both directions. It is stored once; its per-way Qualities can differ for each way.
_Avoid_: Bidirectional, mutual, pair

**Requirement**:
A Record that must already be in Progress before a Reference can be followed. In a Graph it is drawn as a lock on the arrow it guards.
_Avoid_: Prerequisite, unlock, dependency

**Reachable set**:
Every Record that can be reached from a starting Record by following References whose Requirements are met.
_Avoid_: Descendants, closure, subtree

## Relationships

- A **Window** shows one **Workspace** at a time, and each **Workspace** owns exactly one **Layout**.
- A **Layout** is made of **Areas**, **Edges** and **Vertices**. Neighbouring **Areas** share their **Edges** and **Vertices**.
- A **Divider** is one or more **Edges**. A **Resize** always moves a whole **Divider**.
- An **Area** shows exactly one **Editor** and keeps **Remembered state** for the other **Editor types** it has shown.
- An **Editor** is an instance of one **Editor type**. One **Editor type** can have many **Editors** at the same time.
- Each **Editor type** comes from exactly one **Plugin**, and a **Plugin** can contribute many.
- An **Editor type** decides which **Regions** its **Areas** have. Every **Area** has an **Area header** and a **Main region**.
- **Editors** show **Documents** but never own them. Many **Editors** can show the same **Document** and its **Selection**.
- Every **Shortcut**, menu item and **Command search** entry runs exactly one **Command**.
- The **Data Visualizer** shows the **Bindings** from one **Data source**, one **Card** per **Binding**. A **Binding** names exactly one **Value**.
- A **Collection** contains **Items**, and an **Item**'s value can itself be a **Collection**.
- Every **Operation** becomes one **Undo step**, so one entry in the **Undo History**. A **Rejected operation** becomes neither.
- A **Document** can be a **Data source**; the **Data Visualizer** is then one more **Editor** showing that **Document**.
- A **Nested value** is drawn inside its parent, as a **Summary chip**, or as its own **Card** after a **Drill-in**. In every case it is one **Value**, reached by one **Path**.
- A **Graph** works in any domain: its **Graph schema** supplies the vocabulary, and the engine supplies the drawing.
- A **Graph** draws one Mapping (or keyed Sequence) of **Records** plus their **References**. Each **Reference** may join any two **Tiers**. Its **Relation** and **Span** are derived; its **Qualities** and **Requirements** are stored.
- The same data can have several **Representations** (Cards, Table, Plot, Graph, Matrix, Tree, Code), all picked from one **Representation menu**. Switching between them never changes the data, and every edit in any of them is an **Operation**.

## Flagged ambiguities

- "Tool" was used early on to mean any plugin-provided feature ("modular tools and editors"). Confirmed: it now means only an interaction mode in a **Toolbar**. Use **Plugin** or **Editor type** for the larger meaning.
- "Screen" (a Blender term) was used in the first plan for the layer between **Window** and **Workspace**. It is dropped, and a **Window** shows a **Workspace** directly.
- "List" is ambiguous: it was used for both a Python `list` and a chain of nodes. The model calls the first a **Sequence** and the second a **Linked list**; `list` appears only as a **Notation** name.
- "Edge" stays a layout term. Arrows between data Values are **References**.
- "Mapping" was also the label of the Graph's setup button ("Mapping…"). The button is now **Set Up…**: Graph schema is a word for the design, not for the interface; **Mapping** means only the dict-like Collection.
- "Settings" is not used on its own. Use **Preferences** for the user's app-wide choices and **Editor state** for per-Area values.
