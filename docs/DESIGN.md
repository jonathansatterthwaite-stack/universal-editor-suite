# Design mockups

These are labelled mockups of the GUI described in [PLAN.md](PLAN.md). Each numbered callout maps to the legend beside the image, and terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md).

Mockups 01–12 and 21 are drawn in HTML. Mockups 13–20 are rendered by the working prototypes (Data Visualizer and Graph Representation). None of them is a screenshot of the finished app. Their job is to fix the vocabulary, the gestures and the layout behaviour; the final colours, icons and spacing will come from the theme tokens (PLAN.md §7.4).

The **Built** column says how much of each mockup the app has today. Where a mockup shows something planned, it is the target design, not a contradiction. Where the app and a mockup disagree on something built, the app wins and the mockup is redrawn. Every mockup shows the Command search in the Top bar; it comes in Phase 6. The node **Canvas** is an example editor, not a built one (the built demo is Shapes).

| # | Mockup | Shows | Plan phase | Built |
|---|---|---|---|---|
| 01 | [Window anatomy](#01--window-anatomy) | Every named part of the Window | 2 | Yes, except Command search |
| 02 | [Switching the Editor type](#02--switching-the-editor-type) | Editor-type menu, Remembered state | 3 | Menu and Remembered state; search, categories and "Get more editors" are planned |
| 03 | [Split an Area](#03--split-an-area) | Corner-drag Split with live preview | 2 | Yes |
| 04 | [Join two Areas](#04--join-two-areas) | Corner-drag Join, shared-Edge rule | 2 | Yes |
| 05 | [Resize along a Divider](#05--resize-along-a-divider) | Collinear Edges moving together | 1–2 | Yes |
| 06 | [Area options on an Edge](#06--area-options-on-an-edge) | Right-click menu of layout Commands | 2–3 | Yes |
| 07 | [Managing Workspaces](#07--managing-workspaces) | Tabs, rename, templates, import | 4 | Yes, except Blank in the + menu |
| 08 | [Defaults and sharing layouts](#08--defaults-and-sharing-layouts) | Default workspaces, Factory settings | 4 | Yes; Load Factory Settings is one Undo step rather than asking first |
| 09 | [Maximize an Area](#09--maximize-an-area) | Maximize / restore | 2 | Maximize and restore; the hidden-areas notice and the tab marker are planned |
| 10 | [When an editor fails or is missing](#10--when-an-editor-fails-or-is-missing) | Failed editor, Placeholder | 3–4 | Failed editor with Reload, and the Placeholder's message; its buttons and the Status bar count are planned |
| 11 | [Managing Plugins](#11--managing-plugins) | Preferences › Plugins | 5 | Yes |
| 12 | [Data Visualizer](#12--data-visualizer) | The animated data-structure editor | DV1–DV2 | Yes |
| 13 | [How each Operation moves](#13--how-each-operation-moves) | Animation storyboard | DV1 | Yes |
| 14 | [Nested data](#14--nested-data) | Records and Collections inside each other; drill-in | DV4 | Yes; drawn in the prototype's layout |
| 15 | [Graph Representation](#15--graph-representation) | Connections between any Tiers, typed Qualities (creature example) | DV4 | Yes; drawn in the prototype's layout |
| 16 | [Same data, other Representations](#16--same-data-other-representations) | Matrix and Tree; the generic Table and Code | DV4 | Yes |
| 17 | [Editing connection Qualities](#17--editing-connection-qualities) | An editor generated from the Graph schema (skill-tree example) | DV4 | Yes; drawn in the prototype's layout |
| 18 | [One engine, any domain](#18--one-engine-any-domain) | Creatures, skill tree, course plan, state machine | DV4 | Yes |
| 19 | [A Representation, suggested](#19--a-representation-suggested) | Suggestion banner and the proposed Graph schema | DV4 | Yes; drawn in the prototype's layout |
| 20 | [The same data, as a Graph](#20--the-same-data-as-a-graph) | One Representation menu; graph edits are Operations | DV4 | Yes; drawn in the prototype's layout |
| 21 | [Making, finding and deleting Documents](#21--making-finding-and-deleting-documents) | Document selector, templates, Outliner, empty state | 3–4 | Yes |

"Drawn in the prototype's layout": the prototype kept its panels and Operation timeline inside the Area. In the app, an Area shows one thing (PLAN.md §3): those panels are in Properties and the steps are in the Undo History editor, as mockup 12 shows.

---

> The mockups show a Text Editor for plain text. Since 2026-12-20 it shows Rich Text too (called Flow until then), and Shapes is called Drawing Editor.

## 01 · Window anatomy
![Window anatomy: top bar with the project name, workspace tabs, a Canvas with its Document selector and toolbar, the Outliner, Properties, a Text Editor and the Undo History, each numbered](images/01-window-anatomy.png)

A Canvas, an Outliner and Properties all show the same Document, so selecting the Blur node highlights it in all three. That is the "editors are views; data lives outside them" rule from PLAN.md §3 made visible. The Canvas has no sidebar: what it shows about the Selection is in Properties, below its Fields, as the Canvas's **Editor panels**.

## 02 · Switching the Editor type
![Editor-type menu open on the Canvas area, listing editor types grouped by category with their plugin ids](images/02-editor-type-menu.png)

The list is built from Manifests, so no Plugin code runs until an editor is picked. Each Area remembers the state of every Editor type it has shown, so switching away and back loses nothing.

## 03 · Split an Area
![Dragging from the Canvas area's top-right corner shows a dashed vertical split preview at 58%](images/03-split-area.png)

## 04 · Join two Areas
![Dragging from the Text Editor's corner into the Undo History dims it with an arrow, marking it for removal](images/04-join-areas.png)

A Join is offered only when the two Areas share one full Edge. This rule is why the layout engine stores shared Vertices instead of a split tree (PLAN.md §4.1).

## 05 · Resize along a Divider
![Dragging the horizontal divider above the Text Editor and Undo History moves both edges together; a shared vertex is marked](images/05-resize-divider.png)

## 06 · Area options on an Edge
![Right-clicking the edge between Text Editor and Undo History opens Area options: split, join with a choice of which area stays, swap, maximize](images/06-edge-menu.png)

This menu does the same things as the gestures. It helps trackpad users and anyone who wants precision, and it removes the guesswork about which Area a Join keeps.

## 07 · Managing Workspaces
![The add-workspace menu open, offering Blank, Duplicate, templates and Import; one tab is being renamed](images/07-workspaces.png)

## 08 · Defaults and sharing layouts
![File menu open with the Defaults submenu showing Save Workspaces as Default and Load Factory Settings](images/08-file-menu-defaults.png)

## 09 · Maximize an Area
![The Canvas area fills the whole workspace, with a Restore layout button and a notice that four areas are hidden](images/09-maximized-area.png)

## 10 · When an editor fails or is missing
![The Text Editor area shows an error with Reload editor; the area beside it shows a placeholder for an uninstalled Node Graph plugin](images/10-failed-and-placeholder.png)

## 11 · Managing Plugins
![Properties showing Preferences: the App panel, the Plugins panel with a switch, version, source and state for each plugin, an installed, a linked and an incompatible plugin, Install and Link buttons, and a plugin's own settings](images/11-plugin-manager.png)

Preferences are a target of the Properties editor, so they follow the same Layout rules as everything else, which keeps the plugin system honest. Edit › Preferences… opens one in a window of its own.

## 12 · Data Visualizer
![The Data Visualizer showing a list, dict, set and tuple as cards, caught mid-insert, with the Document selector in its header; the Outliner lists the Document's Bindings, Properties shows the item and the editor's Code and Cost panels, and the Undo History lists each Operation with its Command call](images/12-data-visualizer.png)

Spec: [DATA-VISUALIZER.md](DATA-VISUALIZER.md). The Cards are drawn by the working prototype, paused mid-animation; the Areas around them are drawn as the app has them.

## 13 · How each Operation moves
![Storyboard of seven operations, each shown at start, mid-animation and end](images/13-data-animations.png)

## 14 · Nested data
![Records holding lists and dicts inside a list, a set inside a dict, a tuple inside a tuple, and a nested list mid drill-in](images/14-nested-data.png)

Spec: [DATA-VISUALIZER.md §3.1](DATA-VISUALIZER.md#31-nesting). In the prototype, choose **Nested data** from the example menu in the header. In the app (development builds), make it with New › template **Nested data** in the Document selector.

## 15 · Graph Representation
![A graph of nodes in four tiers joined by forward, backward, sideways and two-way connections, including tier-skipping, temporary, rare and secret ones](images/15-graph-representation.png)

The Graph is one Representation of the Data Visualizer, picked from the same Representation menu as Cards and Table, and its edits are ordinary Operations on the timeline. The engine is universal: this dataset is one example. Schema, storage and reasoning: [GRAPH-REPRESENTATION.md](GRAPH-REPRESENTATION.md). Prototype: [`prototypes/data-visualizer/index.html?example=creatures&rep=graph`](../prototypes/data-visualizer/index.html?example=creatures&rep=graph).

## 16 · Same data, other Representations
![The same evolution data as an adjacency matrix, the generic Table of the evolutions records, a tree outline with repeats marked, and the Code Representation](images/16-graph-representations.png)

Matrix and Tree are graph Representations. Table is generic: it works on any data, so the graph doesn't need its own version. The picture also shows a Code Representation, which was not kept: the data is a code file now, shown by the Text Editor ([DATA-VISUALIZER.md §4.1](DATA-VISUALIZER.md#41-data-as-code)).

## 17 · Editing connection Qualities
![A skill-tree connection selected, with an editor whose Qualities, per-way ones included, come from the Graph schema, including a newly added Cooldown Quality](images/17-connection-qualities.png)

The editor is generated from the Graph schema: a different domain gets different fields with no code changes.

## 18 · One engine, any domain
![The same graph engine drawing creature evolutions, an RPG skill tree, course prerequisites and an order-status state machine with derived steps](images/18-graph-domains.png)

Each dataset carries a Graph schema (field names, Tiers, Relation words, Qualities, the Progress Set). Course prerequisites has no saved schema, so its schema is inferred. The state machine keeps its states in a list keyed by `id` and has no tier field, so its steps are derived.

## 19 · A Representation, suggested
![Plain course and prerequisite data in the Data Visualizer with a suggestion banner and a setup panel proposing from/to fields, label, tier, colour, the Progress Set and inferred qualities](images/19-graph-detection.png)

How fit tests and suggestions work: [DATA-VISUALIZER.md §5](DATA-VISUALIZER.md#representations); graph detection and inference: [GRAPH-REPRESENTATION.md §5](GRAPH-REPRESENTATION.md#5-using-it-with-real-data-suggestion-and-editing). In the prototype, choose **Graph: course prerequisites** from the header menu; in the app, the **Course prerequisites** template.

## 20 · The same data, as a Graph
![The course data shown as a graph inside the Data Visualizer, with the Representation menu, Schema button, year tiers, the stored record in the data's own field names, and graph edits on the Operation timeline](images/20-graph-mode.png)

## 21 · Making, finding and deleting Documents
![The Data Visualizer's Document selector menu open with the Data Documents, New, Duplicate, Delete and the templates; Shapes showing its empty state after its Scene was deleted; the Outliner with one Document being renamed and the right-click menu on another; the Undo History listing data.new, data.duplicate and data.delete calls](images/21-documents.png)

Any Plugin can add templates for any Document kind; the example ones come from `plugins/example-documents`, which only development builds include (PLAN.md §6.2). How deleting interacts with saving: PLAN.md §8.1.

### Try the animations
The prototype is interactive. Open [`prototypes/data-visualizer/index.html`](../prototypes/data-visualizer/index.html) in a browser, or serve the project root with `python -m http.server` and visit `/prototypes/data-visualizer/`.

If your OS has reduced motion turned on, the prototype starts with animations off. Click **Motion off** in the header to turn them on; the button sets the **Reduced motion** Preference, so every Area follows.

---

## Editing the mockups

The sources are in [`mockups/`](../mockups/):

- `mockup.css`: design tokens and component styles. The token names match the ones the shell will use.
- `mockup.js`: builds the window from a small layout description, then places the numbered callouts and the legend.
- `NN-*.html`: one file per mockup. Each holds its Area layout, the overlays for its gesture, and its callouts.

Open any `.html` file in a browser to view it. To regenerate the PNGs in `docs/images/` with headless Chrome or Edge, run:

```sh
bash mockups/render.sh          # all mockups
bash mockups/render.sh "05-*"   # just one
```

Mockups 12–21 load the real prototypes (`prototypes/shared/motion.js`, `steps.js` and their CSS first, then `prototypes/data-visualizer/dataviz.js`, plus `prototypes/graph-view/graph.js` for the graph), run Operations, and pause animations with `viz.freeze(t)`. The prototype frames use the `dvproto` editor type, which still has the prototype's sidebar and footer Regions; mockups 12 and 21 use `dataviz`, which has neither. Graph mockups open an example with `DataViz.create(regions, { preset, rep: 'graph' })` and reach the graph through `viz.graph`; frames that show only a graph use `GraphView.create({ main }, { dataset: DataViz.graphDataset(example) })`. A page can set its own render size with `<meta name="render-size" content="WxH">`.

A callout is `{ sel, at, dx, dy, label, desc }`: a CSS selector, an anchor point on the selected element (`tl`, `t`, `tr`, `l`, `c`, `r`, `bl`, `b` or `br`) and a pixel offset. It can also be `{ lx, ly }`, a fraction of the layout area, for pointing at Edges and Vertices.
