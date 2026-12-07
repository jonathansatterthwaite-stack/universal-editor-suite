# Design mockups

These are labelled mockups of the GUI described in [PLAN.md](PLAN.md). Each numbered callout maps to the legend beside the image, and terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md).

Mockups 01–11 are drawn in HTML. Mockups 12–20 are rendered by the working prototypes (Data Visualizer and Graph Representation). None of them is a screenshot of the finished app. Their job is to fix the vocabulary, the gestures and the layout behaviour; the final colours, icons and spacing will come from the theme tokens (PLAN.md §7.4).

| # | Mockup | Shows | Plan phase |
|---|---|---|---|
| 01 | [Window anatomy](#01--window-anatomy) | Every named part of the Window | 2 |
| 02 | [Switching the Editor type](#02--switching-the-editor-type) | Editor-type menu, Remembered state | 3 |
| 03 | [Split an Area](#03--split-an-area) | Corner-drag Split with live preview | 2 |
| 04 | [Join two Areas](#04--join-two-areas) | Corner-drag Join, shared-Edge rule | 2 |
| 05 | [Resize along a Divider](#05--resize-along-a-divider) | Collinear Edges moving together | 1–2 |
| 06 | [Area options on an Edge](#06--area-options-on-an-edge) | Right-click menu of layout Commands | 2–3 |
| 07 | [Managing Workspaces](#07--managing-workspaces) | Tabs, rename, templates, import | 4 |
| 08 | [Defaults and sharing layouts](#08--defaults-and-sharing-layouts) | Default workspaces, Factory settings | 4 |
| 09 | [Maximize an Area](#09--maximize-an-area) | Maximize / restore | 2 |
| 10 | [When an editor fails or is missing](#10--when-an-editor-fails-or-is-missing) | Failed editor, Placeholder | 3–4 |
| 11 | [Managing Plugins](#11--managing-plugins) | Preferences › Plugins | 5 |
| 12 | [Data Visualizer](#12--data-visualizer) | The animated data-structure editor | DV1–DV2 |
| 13 | [How each Operation moves](#13--how-each-operation-moves) | Animation storyboard | DV1 |
| 14 | [Nested data](#14--nested-data) | Records and Collections inside each other; drill-in | DV4 |
| 15 | [Graph Representation](#15--graph-representation) | Connections between any Tiers, typed Qualities (creature example) | DV4 |
| 16 | [Same data, other Representations](#16--same-data-other-representations) | Matrix and Tree; the generic Table and Code | DV4 |
| 17 | [Editing connection Qualities](#17--editing-connection-qualities) | An editor generated from the Graph schema (skill-tree example) | DV4 |
| 18 | [One engine, any domain](#18--one-engine-any-domain) | Creatures, skill tree, course plan, state machine | DV4 |
| 19 | [A Representation, suggested](#19--a-representation-suggested) | Suggestion banner and the proposed Graph schema | DV4 |
| 20 | [The same data, as a Graph](#20--the-same-data-as-a-graph) | One Representation menu; graph edits are Operations | DV4 |

---

## 01 · Window anatomy
![Window anatomy: top bar, workspace tabs, five areas, regions, edges, corners and status bar, each numbered](images/01-window-anatomy.png)

The default Workspace. A Canvas, an Outliner and Properties all show the same Document, so selecting the Blur node highlights it in all three. That is the "editors are views; data lives outside them" rule from PLAN.md §3 made visible.

## 02 · Switching the Editor type
![Editor-type menu open on the Canvas area, listing editor types grouped by category with their plugin ids](images/02-editor-type-menu.png)

The list is built from Manifests, so no Plugin code runs until an editor is picked. Each Area remembers the state of every Editor type it has shown, so switching away and back loses nothing.

## 03 · Split an Area
![Dragging from the Canvas area's top-right corner shows a dashed vertical split preview at 58%](images/03-split-area.png)

## 04 · Join two Areas
![Dragging from the Text Editor's corner into the Console dims the Console with an arrow, marking it for removal](images/04-join-areas.png)

A Join is offered only when the two Areas share one full Edge. This rule is why the layout engine stores shared Vertices instead of a split tree (PLAN.md §4.1).

## 05 · Resize along a Divider
![Dragging the horizontal divider above the Text Editor and Console moves both edges together; a shared vertex is marked](images/05-resize-divider.png)

## 06 · Area options on an Edge
![Right-clicking the edge between Text Editor and Console opens Area options: split, join with a choice of which area stays, swap, maximize](images/06-edge-menu.png)

This menu does the same things as the gestures. It helps trackpad users and anyone who wants precision, and it removes the guesswork about which Area a Join keeps.

## 07 · Managing Workspaces
![The add-workspace menu open, offering Blank, Duplicate, templates and Import; one tab is being renamed](images/07-workspaces.png)

## 08 · Defaults and sharing layouts
![File menu open with the Defaults submenu showing Save Workspaces as Default and Load Factory Settings](images/08-file-menu-defaults.png)

## 09 · Maximize an Area
![The Canvas area fills the whole workspace, with a Restore layout button and a notice that four areas are hidden](images/09-maximized-area.png)

## 10 · When an editor fails or is missing
![The Text Editor area shows an error with Reload editor; the Console area shows a placeholder for an uninstalled Node Graph plugin](images/10-failed-and-placeholder.png)

## 11 · Managing Plugins
![Preferences editor on the Plugins page, listing plugins with ids, versions, built-in badges, permissions, contributions and an incompatible API warning](images/11-plugin-manager.png)

Preferences is itself an Editor type. It follows the same Layout rules as everything else, which keeps the plugin system honest.

## 12 · Data Visualizer
![The Data Visualizer editor showing a list, dict, set, tuple and linked list as cards, caught mid-insert, with item details, facts, code echo and an operation timeline](images/12-data-visualizer.png)

Spec: [DATA-VISUALIZER.md](DATA-VISUALIZER.md). This frame is rendered by the working prototype, paused mid-animation.

## 13 · How each Operation moves
![Storyboard of seven operations, each shown at start, mid-animation and end](images/13-data-animations.png)

## 14 · Nested data
![Records holding lists and dicts inside a list, a set inside a dict, a tuple inside a tuple, and a nested list mid drill-in](images/14-nested-data.png)

Spec: [DATA-VISUALIZER.md §3.1](DATA-VISUALIZER.md#31-nesting). In the prototype, choose **Nested data** from the example menu in the header.

## 15 · Graph Representation
![A graph of nodes in four tiers joined by forward, backward, sideways and two-way connections, including tier-skipping, temporary, rare and secret ones](images/15-graph-representation.png)

The Graph is one Representation of the Data Visualizer, picked from the same Representation menu as Cards and Table, and its edits are ordinary Operations on the timeline. The engine is universal: this dataset is one example. Schema, storage and reasoning: [GRAPH-REPRESENTATION.md](GRAPH-REPRESENTATION.md). Prototype: [`prototypes/data-visualizer/index.html?example=creatures&rep=graph`](../prototypes/data-visualizer/index.html?example=creatures&rep=graph).

## 16 · Same data, other Representations
![The same evolution data as an adjacency matrix, the generic Table of the evolutions records, a tree outline with repeats marked, and the Code Representation](images/16-graph-representations.png)

Matrix and Tree are graph Representations. Table and Code are generic: they work on any data, so the graph doesn't need its own versions.

## 17 · Editing connection Qualities
![A skill-tree connection selected, with an editor whose Qualities, per-way ones included, come from the Graph schema, including a newly added Cooldown Quality](images/17-connection-qualities.png)

The editor is generated from the Graph schema: a different domain gets different fields with no code changes.

## 18 · One engine, any domain
![The same graph engine drawing creature evolutions, an RPG skill tree, course prerequisites and an order-status state machine with derived steps](images/18-graph-domains.png)

Each dataset carries a Graph schema (field names, Tiers, Relation words, Qualities, the Progress Set). Course prerequisites has no saved schema, so its schema is inferred. The state machine keeps its states in a list keyed by `id` and has no tier field, so its steps are derived.

## 19 · A Representation, suggested
![Plain course and prerequisite data in the Data Visualizer with a suggestion banner and a setup panel proposing from/to fields, label, tier, colour, the Progress Set and inferred qualities](images/19-graph-detection.png)

How fit tests and suggestions work: [DATA-VISUALIZER.md §5](DATA-VISUALIZER.md#representations); graph detection and inference: [GRAPH-REPRESENTATION.md §5](GRAPH-REPRESENTATION.md#5-using-it-with-real-data-suggestion-and-editing). In the prototype, choose **Graph: course prerequisites** from the header menu.

## 20 · The same data, as a Graph
![The course data shown as a graph inside the Data Visualizer, with the Representation menu, Schema button, year tiers, the stored record in the data's own field names, and graph edits on the Operation timeline](images/20-graph-mode.png)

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

Mockups 12–20 load the real prototypes (`prototypes/shared/motion.js`, `steps.js` and their CSS first, then `prototypes/data-visualizer/dataviz.js`, plus `prototypes/graph-view/graph.js` for the graph), run Operations, and pause animations with `viz.freeze(t)`. Graph mockups open an example with `DataViz.create(regions, { preset, rep: 'graph' })` and reach the graph through `viz.graph`; frames that show only a graph use `GraphView.create({ main }, { dataset: DataViz.graphDataset(example) })`. A page can set its own render size with `<meta name="render-size" content="WxH">`.

A callout is `{ sel, at, dx, dy, label, desc }`: a CSS selector, an anchor point on the selected element (`tl`, `t`, `tr`, `l`, `c`, `r`, `bl`, `b` or `br`) and a pixel offset. It can also be `{ lx, ly }`, a fraction of the layout area, for pointing at Edges and Vertices.
