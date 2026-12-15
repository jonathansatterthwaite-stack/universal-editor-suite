# Generality review — 2026-12-06

The first review under [PLAN.md §1.1](PLAN.md#11-generality-review-applies-to-every-feature). It covers every term in [GLOSSARY.md](../GLOSSARY.md), the design docs, and the two prototypes (`prototypes/data-visualizer`, `prototypes/graph-view`).

**Verdicts:** **Merge** (several features become one) · **Generalize** (a special case becomes a setting or a preset) · **Keep** (checked; stays separate, with the reason) · **Done** (already general).

## Summary

| # | Finding | Verdict | Status |
|---|---|---|---|
| 1 | The Graph view edits data along its own path, not through **Operations** | Merge | Applied |
| 2 | Two Representation switchers: **Cards / Graph**, and the Graph view's own **Graph / Matrix / Table / Tree / Stored data** | Merge | Applied |
| 3 | Detection proposes only the Graph view | Generalize | Applied |
| 4 | **Progress** is stored outside the data | Generalize | Applied |
| 5 | **Conditions** are **Qualities** that differ by direction | Merge | Applied |
| 6 | Two lists of example presets, with the same examples in both | Merge | Applied |
| 7 | Toasts and animation helpers are written twice; the framework has no notification service | Merge | Applied |
| 8 | Trace from here, sort Step-through and linked-list Find are three engines for one idea | Merge | Applied |
| 9 | Workspace overrides in the settings store conflict with **Preferences** | Keep apart, fix the docs | Applied |
| 10 | Requirement vs Quality | Keep | — |
| 11 | Workspace template vs Default workspaces | Keep | — |
| 12 | Graph schema vs Editor state | Keep, with one storage rule | — |
| 13 | Operation timeline vs Undo, the Graph schema itself, the meaning of Representation | Done | — |

---

## 1. Graph edits should be Operations — Merge

**Found:** inside the Data Visualizer, the Graph view keeps its own copy of the data and its own Selection. It writes the data back in one block, which becomes a single coarse timeline entry ("edited prerequisites as a graph") when the user returns to Cards. While the graph is open, edits have no undo of their own. The Graph view also writes its Code echo with its own Python-only formatter (`py()` in `graph.js`), so it ignores the **Notation** switch.

**Proposal:** each graph gesture becomes an ordinary Operation on the underlying Collections:

| Gesture | Operation |
|---|---|
| Add a connection | `append` a record to the connections Sequence |
| Change a Quality or a Condition | `set` a field on that record |
| Make it two-way, or flip it | `set` the `direction`, `from` and `to` fields |
| Delete a node or a connection | `remove` the record |

With that, undo, the Operation timeline, the Code echo in either Notation, Rejected operations (for example, a self-connection) and the shared Selection all work the same in every Representation. The Graph view keeps only the drawing and the gestures.

**Applied (2026-12-06):** after each gesture the Graph view hands the Data Visualizer a snapshot; the host diffs it against the Bindings (the same snapshot diffing the spec already planned for Documents) and records field `set`, `append`, `del` and Set Operations as one timeline step with one Code echo, in Python or JavaScript. The Graph view's own `py()` formatter and coarse write-back are gone. See [GRAPH-REPRESENTATION.md §5](GRAPH-REPRESENTATION.md#5-using-it-with-real-data-suggestion-and-editing).

## 2. One Representation menu — Merge

**Found:** the glossary already treats Graph, Matrix, Table and Tree as **Representations**. The UI, though, has two switchers: **Cards | Graph** in the Data Visualizer header, and a second row inside the Graph view. Also, "Stored data" (the literal as it would be saved) isn't graph-specific. Any Card could show its Value as source.

**Proposal:** one Representation menu per Card, or per detected pair of Cards. It lists only what fits the data: Cards, Graph, Matrix, Table, Tree, and **Code** (the literal in the current Notation) for every Collection. (First proposed as "Source", renamed because it clashed with **Data source**.) Each Representation registers itself with three things: a fit test, a settings panel and a renderer. Plugins can then add their own Representations, which answers [DATA-VISUALIZER.md](DATA-VISUALIZER.md) open question 2.

**Applied (2026-12-06):** one menu, Cards · Table · Graph · Matrix · Tree · Code, for the whole Area (not per Card yet: per-Card Representations stay a later step). The Table is now generic, working on any Sequence or Mapping of similar Records, and replaces the graph-only connection table. Code replaces "Stored data". See [DATA-VISUALIZER.md §5](DATA-VISUALIZER.md#representations).

## 3. Detection → Representation suggestions — Generalize

**Found:** detection, inference and the confirm panel exist only for the Graph view, but the pattern is general.

**Proposal:** each Representation's fit test returns a confidence score and inferred settings. The banner suggests the best fit. Examples:

| Data shape | Suggestion |
|---|---|
| A Sequence of Records with the same fields | Table |
| A Mapping of Records plus connection Records | Graph (today's rule) |
| Records with a `parent` field, or a Sequence of Records keyed by `id` | Tree, or Graph |
| A Sequence of Sequences of the same length | Grid (already automatic) |

This also fixes the known limit that a Sequence of node Records with `id` fields isn't detected. The setup panel becomes each Representation's settings panel, and the Graph schema is the Graph's settings.

**Applied (2026-12-06):** fit tests with scores for Graph and Table; the banner suggests the best fit and can be dismissed. Graph detection now accepts a list of node Records keyed by `id`, `key`, `slug`, `code` or `name` (`bind.key`); the orders example uses one. Tree as a *suggestion* (records with a `parent` field) is not built yet.

## 4. Progress as data — Generalize

**Found:** Progress (owned, learned, completed) is a list kept beside the dataset (`dataset.progress` in `graph.js`). Graph-mode write-back doesn't save it, and it isn't a Card, so a Live session can't read it.

**Proposal:** `progress.bind` names a Binding in the data. That Binding is either a Set of node keys, or a boolean field on each node. Progress is then a normal Card, its changes are Set Operations, and it is saved with the data. Detection can find it too: a Set or Sequence whose values are all node keys.

**Applied (2026-12-06):** `schema.progress = { bind, label, view }`; the old `verb` is gone. Marking a node is `owned.add(…)` / `owned.discard(…)`, and saving a schema creates an empty Set if the named Binding is missing. The boolean-field form is not built.

## 5. Conditions as direction-specific Qualities — Merge

**Found:** Qualities and Conditions are declared with the same shape (key, label, type, options), are edited with the same controls, and neither is evaluated. Only Requirements gate traversal. The one real difference is that Conditions can differ for each direction of a two-way connection (`when` / `whenBack`).

**Proposal:** one declaration list. A Quality gets `perWay: true` when each direction can have its own value, and it is still stored in `when` / `whenBack`, so existing data doesn't change. The term **Condition** is dropped, or kept only as a UI label for per-way Qualities.

**Against:** users may think of "when can I follow this" as different from "what is this link like". That is why this needed your decision.

**Decided and applied (2026-12-06): merge.** The schema has one `qualities` list; a Quality with `perWay: true` is stored in `when` / `whenBack`, so existing data doesn't change. The term **Condition** is dropped from the glossary and the UI: the connection editor shows per-way Qualities once for each direction (tagged *per way*), and **Add a quality** has a *Per way* option. Inference marks keys found inside `when` as per-way Qualities. Schemas that still have a `conditions` list are folded in on load.

## 6. One example list — Merge

**Found:** `graph.js` has the presets creatures, skills, courses, orders and blank. `dataviz.js` has basics, nested, creatures and courses. The creatures and courses data are written twice, in different shapes.

**Proposal:** after item 2, there is a single example list in the Data Visualizer, and the standalone `graph-view` page becomes the Data Visualizer opened on a graph example.

**Applied (2026-12-06):** one list (basics, nested, creatures, skills, courses, orders) in `dataviz.js`; the blank graph preset was dropped. Courses deliberately ships without a schema, to show inference. `prototypes/graph-view/index.html` redirects to the Data Visualizer.

## 7. Shared motion kit and host notifications — Merge

**Found:** each prototype has its own `toast`, shake, pop and FLIP code. Every future editor would need the same.

**Proposal:**
- A **Notify** host service in the Plugin API, with toasts shown in a standard place (Status bar or Area overlay). Reduced motion is respected once, for everyone.
- A small **motion** module (FLIP, enter/exit, shake, pulse, line draw) that is exported for plugins but optional.

Both go into [PLAN.md §7](PLAN.md#7-core-services-packagescore) when that phase is designed.

**Applied (2026-12-06):** [PLAN.md §7.5 Notify and §7.6 Motion kit](PLAN.md#75-notify), with `notify` and `motion` added to the `EditorContext`. Glossary terms **Notification** and **Reduced motion**. In the prototypes, [`prototypes/shared/motion.js`](../prototypes/shared/motion.js) (and `motion.css`) replaces both copies of the toast, shake, pop, pulse, flash, ring, line-draw, enter/exit and FLIP-move helpers. Reduced motion is decided in the kit (a shake becomes a red ring), and the Graph view sends its messages through the Data Visualizer's Notify, so they appear in the same place in every Representation. Bespoke choreography (drill-in flights, ghosts, Set conversion) stays in the Data Visualizer and uses the kit's easing.

## 8. One Step-through engine — Merge

**Found:** the glossary already has one term, **Step-through**, but there are three implementations: the insertion-sort comparisons, the linked-list walk, and the graph's breadth-first trace.

**Proposal:** one engine, in which an algorithm yields steps (highlight, compare, caption, Operation) and the engine handles pacing, captions, speed and cancelling. Sorts, searches and graph traversals become entries in a list. This is low priority until there are more algorithms.

**Applied (2026-12-06):** [PLAN.md §7.7 Step-through engine](PLAN.md#77-step-through-engine), with `steps` added to the `EditorContext`; glossary term **Step bar**. In the prototypes, [`prototypes/shared/steps.js`](../prototypes/shared/steps.js) (and `steps.css`) replaces the three loops. Algorithms are generators over a small target adapter (sequence or graph), and one player gives every editor the same Step bar: pause, single step, speed, Finish, and Stop, which undoes the run. The list now holds seven algorithms (three sorts, two searches, two traversals) at no cost to either editor. The Data Visualizer's "Sort step by step" and "Find (walk)" buttons became one **Step through** panel, and the Graph's "Trace from here" became the same panel with its traversals. The Graph uses the Data Visualizer's player when hosted, so one Step bar serves the Area.

**Also merged (2026-12-06):** the review of this change found that **Replay** had its own timed loop for the same idea. It is now the engine's `replay` entry over a *timeline* target, so it gained pause, single steps, speed and Finish, and Stop returns to where you were. The prototypes no longer have any timed loop of their own.

## 9. Workspace overrides vs Preferences — Keep apart, fix the docs

**Found:** [PLAN.md §7.3](PLAN.md#73-settings--persistence) layers "defaults, then user settings, then workspace overrides". The glossary says **Preferences** are the same in every Workspace, and per-Area values are **Editor state**.

**Proposal:** drop workspace overrides. Anything that varies per Workspace is Editor state, or Workspace data such as its name and Layout. This keeps one rule per kind of setting. If a real per-workspace preference turns up later, add it as an explicit Workspace property.

**Applied (2026-12-06):** [PLAN.md §7.3](PLAN.md#73-settings--persistence) now has two layers (manifest defaults, then Preferences), and §8 drops `settingsOverrides` from the workspace record. The glossary's **Preferences** entry says there are no per-Workspace overrides.

## Checked and kept

| Pair | Why they stay separate |
|---|---|
| **Requirement** vs Quality | A Requirement is *evaluated* against Progress, and it locks and unlocks things. Qualities, per way or not, only describe. |
| **Workspace template** vs **Default workspaces** | A template is one ready-made Workspace; Default workspaces is the user's startup set. They share a file format; the startup set can be built from templates. |
| **Graph schema** vs **Editor state** | The schema's words and Qualities belong to the data, so the schema travels with it. Layout positions, the current Representation and collapse state are Editor state. Rule: *if another person opening the data should see it, it's data; otherwise it's Editor state.* |
| Area operations (Split, Join, Swap, Maximize) | Each is a different change to the Layout. They already share one Command and Undo path. |

## Already general

- The **Operation timeline** is defined as the Data Visualizer's view of the global Undo stack, not a second history.
- The **Graph schema** replaced the creature-specific design. Domains are presets.
- **Representation** is already one glossary term, covering every way of drawing data (item 2 brought the UI in line with it).

---

# Second review — 2026-12-06

Run after items 1–9 were applied. It covers what those changes added (Notify, the motion kit, the Step-through engine, the Representation menu) and looks again at every Data Visualizer and Graph feature for what the first review missed. Numbering continues from the first review.

## Summary

| # | Finding | Verdict | Status |
|---|---|---|---|
| 14 | Three speed settings: the header's animation speed, the Step bar's speed, and the hosted Graph's own speed, which never receives the header's value | Merge | Applied |
| 15 | The Step-through engine is on the core `EditorContext`, but only the Data Visualizer family uses it | Generalize less: make it an optional module | Applied |
| 16 | Tools (Select, Insert, Delete) work only in Cards; Table and Graph each have their own add and delete controls | Generalize | Applied |
| 17 | Two item-detail panels and two Step through panels, one built by each editor | Merge | Applied |
| 18 | Matrix and Tree are offered only for graphs | Generalize | Proposed (later) |
| 19 | "Mapping" names both a Collection kind and the Graph setup button | Rename | Applied |
| 20 | The header's motion toggle is a per-editor switch; PLAN.md makes Reduced motion a Preference | Keep the control, fix its scope | Applied |
| 21 | Tuple is the only Collection that can be immutable | Generalize | Proposed (later) |
| 22 | Linked list vs Graph | Keep | — |
| 23 | Graph Checks vs Suggestions vs Rejected operations | Keep | — |
| 24 | The progress view's name; Step-through refusals | Done | — |

## 14. One speed — Merge

**Found:** the Data Visualizer header sets animation speed (¼× to 2×), and the Step bar added its own (½× to 4×) that multiplies the pause on top of it. The hosted Graph has a third, `o.speed`, which stays at 1× because the host passes Notify, the motion setting and the player down, but not speed. So a user who picks ½× in the header still sees full-speed Graph animations.

**Proposal:** one speed per Area, kept as Editor state. The Step bar's speed button and the header control edit the same value, and a hosted editor reads its host's value the same way it uses its host's Notify and player.

**Applied:** one list of speeds (¼× to 4×, `Motion.SPEEDS`). The player takes the Area's speed as `{ get, set }` and divides its pause by it, so the Step bar's button and the header select change one value. The host passes `motion: { reduced(), speed() }` to the Graph, which reads both live. The Graph's `setMotion` is gone.

## 15. The Step-through engine is a module, not a core service — Generalize less

**Found:** item 8 put `steps: StepPlayer` on the core `EditorContext` next to `notify`. Every editor needs Notify. Only editors that animate algorithms need Step-through, and today that is one plugin and the Graph it hosts. A core service is a promise to every plugin author and a cost in every API review.

**Proposal:** treat it like the Motion kit (PLAN.md §7.6): an optional module exported for plugins, not a field of `EditorContext`. The engine, the algorithm list and the Step bar are unchanged. If a second, unrelated editor (a node-graph evaluator, a shader debugger) wants it, promote it then.

**Applied:** `steps` removed from `EditorContext`; PLAN.md §7.7 now opens by calling it an optional module, with the condition for promoting it.

## 16. Tools in every Representation — Generalize

**Found:** the Toolbar's **Tools** (Select, Insert, Delete) are hidden outside Cards. Table adds rows with its own "+ Add row" button. Graph adds nodes from a sidebar form, connects by dragging, and deletes with the Delete key. These are three interfaces for the same three acts.

**Proposal:** Tools belong to the Data Visualizer, not to Cards. Each Representation says what a Tool means in it:

| Tool | Cards | Table | Graph |
|---|---|---|---|
| Select | select an Item | select a row or cell | select a node or connection |
| Insert | add an Item next to the clicked one | add a row after the clicked one | click empty space: add a node; drag between nodes: connect |
| Delete | remove the clicked Item | remove the clicked row | remove the clicked node or connection |

The existing buttons can stay as shortcuts. All of them are already Operations (item 1), so only the gesture mapping is new.

**Applied:** the Toolbar shows in every Representation. Each has a tooltip per Tool, and a Tool with no meaning there is greyed out (Tree and Code are read-only; New collection is enabled only where a new Binding is visible). Graph Insert on a node adds a node one Tier on, connected from it. Matrix Insert on an empty cell connects its row to its column, and Delete on a filled cell removes the connection. Table Insert adds a row after the clicked one. A click that ends a drag no longer counts as a click, which also fixes a new connection losing its selection.

## 17. One sidebar contract — Merge

**Found:** in Cards, the Data Visualizer sidebar shows Item (path, value, type), the Collection's facts and cost, Code and Operations. In Graph, the Graph replaces the whole sidebar with its own panels: a node panel with its fields and "Stored as", Connects to, Comes from, and Step through. As a result:

- Two panels describe the selected record, in different words.
- The Collection facts and cost panel disappears in Graph, though the nodes are still a Mapping or Sequence.
- Item 8 produced two "Step through" panels with nearly the same markup, one built in each file.

**Proposal:** the host owns the shared panels: Item (Path in the Notation, value, type), Code, and Step through, which lists `Steps.list(target)` for whatever target the current Representation gives for the selection. A Representation adds only its own panels (Connects to, Comes from, Checks, Schema). The Graph's "Stored as" becomes the host's Item panel.

**Applied:** the Graph no longer draws a sidebar when hosted. It returns `sideParts()`: a title and rows for the Item panel, its own panels, and its action buttons. The host draws, in the same order in every Representation: Item, the Representation's panels, **Stored as** (for any Item holding a Collection, in Cards too), Code, the Collection's facts and cost (now also in Graph), Operations where the Representation has no edit panels, and Step through. Step through is one panel built from `stepSource()`, which the Representation on screen supplies: the selected list in Cards, or traversals from the selected node in Graph. The Graph's own Step through panel, its "Stored as" and its `nodePath`/`connPath` notation helpers are gone. Code now comes before the Collection's facts, because it changes after every Operation.

## 18. Matrix and Tree for any data that fits — Generalize (later)

**Found:** the Representation menu offers Matrix and Tree only when a graph is detected. Both are general shapes:

- **Tree:** an outline with expand and collapse. It fits any nested Value (dicts of lists of dicts, a JSON document) as well as a graph's reachability, where repeats are marked.
- **Matrix:** a grid with row and column headers. It fits a list of equal-length lists or a Mapping of Mappings as well as a graph's adjacency.

**Proposal:** give each its own fit test over the data, with the graph as one case. This is the same move item 3 made for detection. Later, because Cards already shows nesting with drill-in; do it when large nested data (Live sessions, Documents) arrives.

## 19. "Mapping" means two things — Rename

**Found:** **Mapping** is the glossary term for a dict-like Collection. The Graph header's **Mapping…** button means "how the data's fields map to the Graph schema". The docs and mockup 20 use both meanings near each other: GRAPH-REPRESENTATION.md §5 says "a **Mapping** with at least two entries" a few lines before "**Mapping…** in Graph mode reopens it".

**Proposal:** rename the button **Schema…** (it opens the Graph schema setup), and add the old use to the glossary's flagged ambiguities.

**Applied:** button, mockup 20 callout, GRAPH-REPRESENTATION.md §5 and DESIGN.md renamed; flagged in GLOSSARY.md.

## 20. The motion toggle is the Preference — Keep the control, fix its scope

**Found:** PLAN.md §7.6 says Reduced motion follows the OS and the **Reduced motion** Preference. The prototype's header toggle changes only that editor (and the Graph it hosts). Another Data Visualizer Area keeps animating.

**Proposal:** keep the button as a shortcut, but make it set the Preference, so every Area follows. Speed (item 14) stays per Area because it is a working choice, not an accessibility need. Update DATA-VISUALIZER.md §5, which says only "can be toggled".

**Applied:** `Motion.reduced()`, `setReduced()` and `onReduced()` hold the Preference (defaulting to the OS setting, and following OS changes until the user sets it). Every Data Visualizer header redraws when it changes; checked with two editors on one page. A page can still pin one editor (`opts.reduced`, `viz.pinReduced()`) to render frozen mockup frames. GLOSSARY.md gains **Speed** and updates **Reduced motion**, **Tool** and **Step bar**.

## 21. Immutability as a property of any Collection — Generalize (later)

**Found:** Tuple is the only Collection that can refuse changes. It gets the lock, the hatched cells, the **Rejected operation** and the real error. Python also has `frozenset`, `types.MappingProxyType` and frozen dataclasses. JavaScript has `Object.freeze` on anything and `as const`. A Live session will show these.

**Proposal:** add an *immutable* flag to every Collection kind, with the same lock, hatching and Rejected operation. A Tuple is then an immutable Sequence, still named `tuple` in the Notation. Later: nothing in Scratch needs it yet.

## Checked and kept (second review)

| Pair | Why they stay separate |
|---|---|
| **Linked list** vs Graph | A Linked list is a Collection with its own costs (O(n) access, O(1) insert after a node). Teaching those is the point, so it keeps its own kind and Operations. Its arrows are already **References**, the same drawing the Graph uses. |
| Graph **Checks** vs **Suggestions** vs **Rejected operations** | A Rejected operation stops a change that the type forbids. A Check reports a problem in data that is allowed (an unreachable node, a requirement nobody can meet) and may offer a fix. A Suggestion proposes a better Representation, not a change to the data. Checks have one user today; if Table gains checks (missing fields, type mismatches), they become a shared panel. |

## Already general (second review)

- The progress view's name comes from the schema (`progress.view`, "Player view" in the game presets), not the code.
- A Step-through that can't run (binary search on an unsorted list) gives the same feedback as a Rejected operation: a shake or ring and an error Notification.
- Notify, the motion kit and the Step-through engine are each one module used by both prototypes, with no remaining copies.

# Third review — framework build (milestones 1–2), 2026-12-06

Checked the first framework code (`packages/`, `plugins/demo-editors`, `apps/desktop`) against §1.1 before calling it done.

## 22. One Minimum size rule — Merge (applied)
Split and Resize used the Editor type's `minSize`, but resizing the Window used one shell-wide floor, so an Area could be squeezed below its Editor's minimum by the window and then refuse every Resize. Now one `MinSize` (a value or a function of the Area) feeds split, `moveEdge` and `resolveWindowResize`. When a row of minimums cannot fit, all of them shrink in proportion instead of falling back to equal shares.

## 23. No `area.saveState()` — Remove (applied)
`EditorContext.area.saveState()` overlapped the host reading `getState()` before every layout change, and nothing used it. Removed; persistence (milestone 4) reads `getState()` at save time too.

## 24. Names follow the glossary (applied)
- The demo editors package was "placeholder-editors", but a **Placeholder** is what an Area shows for a missing Plugin. Renamed `@chimerikal/demo-editors`.
- Undo entries are **Undo steps** (`UndoStep`), not transactions. The divider command is **Resize** (`screen.divider.move`), not "Move Edge".

## Checked and kept (third review)

| Pair | Why they stay separate |
|---|---|
| Status bar **hint** vs **Notification** | A hint describes the gesture in progress and lasts as long as it; a Notification reports something that happened and fades. Same place, different lifetimes. |
| Corner-drag split vs menu split vs `screen.area.split` | Not separate: both gestures end in the one `screen.area.split` Command, and both draw the same split overlay. Only how the place is picked differs. |
| Command `when` vs Keymap `when` | Not separate: one `compileWhen` parser serves both. |

# Fourth review — Properties editor and shared data, 2026-12-06

Checked the Properties editor, `ctx.data`, `ctx.properties` and `ctx.menu` against §1.1 before calling them done.

## 25. One property renderer for Properties and every Sidebar — Merge (applied)
The mockups draw the same kind of Fields twice: the Properties editor (Document, Selection, Appearance) and an editor's Sidebar "Item" tab (Name, Transform, Blur). The Data Visualizer prototype has a third copy, its host-drawn Item panel (item 17). Now the host draws Panels in one place: `ctx.properties.mount(el, target)`. The Properties editor is only a frame around it (target menu, pin), and any editor's Sidebar can call the same function. A Field looks the same and every edit is one Undo step wherever it appears. In DV2, the Data Visualizer's Item panel becomes a description from its Document kind, so Properties shows it too.

## 26. Fields address data, not one editor's model — Generalize (applied)
A Field names its value by a JSON Pointer into the Document's data, so the host can read and write it without knowing the domain. A **Document kind** may describe its Items (labels, units, ranges, choices); without a description, the host derives Fields from the value itself (number, text, checkbox, colour; nested values read-only). The Scene kind in the demo editors is an example, not a special case: a "settings" Document with no kind code got working Fields.

## 27. Editors open the host's menu — Merge (applied)
The Properties target menu needed a popup. Drawing its own would have been a second menu with its own keyboard and closing rules, and the dogfooding rule (PLAN §6.5) says a built-in editor needing a private hook means the API is missing something. `ctx.menu.open(anchor, items)` opens the same Menu that the Editor-type menu and the edge menu use.

## 28. Targets are a short list — Keep, generalize later
The target menu offers **Selected item** and **Document**. A pinned view is not a third target: it is a fixed `{ doc, item }`, which is also what a Sidebar uses for its own Document. Targets stay a closed list until a real third one appears (the focused Editor's settings, Preferences). It then becomes a registry that Plugins add to, like Editor types.

## Checked and kept (fourth review)

| Pair | Why they stay separate |
|---|---|
| Selection change vs data change | A data change is an Undo step; a Selection change is not. The Selection is where the user is looking, not their work, so undoing a property edit must not also have to undo three clicks. Blender undoes selection; most document editors don't. Revisit if users ask. |
| Document **Name** vs the kind's Fields | The name belongs to the host (it is shown in Area titles and, later, in Workspace files), so the host's own Document panel edits it. Everything else comes from the kind. |
| One active Item vs multi-edit | With several Items selected, Properties shows the active one and says how many are selected. Editing all of them at once is a later option on the same Fields, not a separate view. |

# Fifth review — the Data Visualizer as a plugin (DV2), 2026-12-06

Checked the port of the DV1 prototype into `plugins/data-visualizer` against §1.1. The prototype had its own copy of four framework jobs; each now uses the framework's.

## 29. Its data is a Document — Merge (applied)
The prototype kept its Bindings in the editor. Now they are a Document of kind `dataviz.data` ("Scratch"), so two Areas can show the same data, closing an Area loses nothing, and Properties can describe it. Every Operation replaces the Document's data in one change.

## 30. One Undo history — Merge (applied)
The prototype had its own undo stack and its own Ctrl+Z. Now every Operation (and loading an example, which the prototype could not undo) is one Undo step in the app's history, and Ctrl+Z is the app's. The **Operation timeline** is this editor's view of that history: Undo and Redo move along it, and an edit made elsewhere (in Properties, or another Area) becomes a new step. Jumping to a step undoes or redoes the app's history until the Document is there, so a Layout change made in between is undone too. That is the honest result of one history, and it is written in the timeline's code.

## 31. The Item panel is a Document kind description — Merge (applied; completes item 25)
The sidebar's Item panel and Collection facts are gone from the editor. The `dataviz.data` kind describes a selected Item (Path, Key or Field, Value, Type, Depth, and a Record's own fields) or Collection (Path, Type, Size, Rules), and the host draws it: at the top of this editor's sidebar and in the Properties editor, the same Fields. Editing a value in either animates in the Cards or the Graph. Tuple Items and Set Items are shown read-only, with the reason in their Type. The sidebar keeps only what is about this editor: Stored as, Code, Cost, Operations and Step through.

## 32. Notifications and menus are the host's — Merge (applied)
Messages go through `ctx.notify` (the prototype's small HTML becomes plain text plus `<b>`), so they appear where every editor's do. The New collection popup is `ctx.menu`. The prototype's toast box stays only as the place the Step bar docks.

## 33. Notation in Properties — Generalize (later)
Properties writes Paths and types in Python, because a Document kind has no Area to ask; the Data Visualizer's own panels follow the Area's Notation switch. Notation reads more like a Preference (the language the user thinks in) than a per-Area choice. Decide when Preferences arrive; if it becomes one, Properties follows it for free.

## Checked and kept (fifth review)

| Pair | Why they stay separate |
|---|---|
| `plugins/data-visualizer` vs `prototypes/` | The prototypes stay frozen: mockups 12–20 are rendered from them. The plugin is the live code. Fixes go to the plugin only. |
| The plugin's motion kit and Step-through engine vs the framework's | They are still files inside the plugin because `ctx.motion` and the Step-through service (PLAN §7.6–7.7) don't exist yet. When they do, these files move there and the Shapes editor can use them too. |
| `dataviz.*` Commands vs the Toolbar and panel buttons | Not separate: the Commands run the same Operations on the Selection. They are registered while a Data Visualizer Area is focused, because two Areas can be open and the focused one is meant. (Changed by item 38: registered while one is open; they run in the one focused last.) |

# Sixth review — an Area shows one thing, 2026-12-07

Asked for: the Data Visualizer's sidebar goes away and its details go to the Properties editor, because an Area should hold one view. Checked every Region of every Editor type, the docs and the mockups for the same pattern.

## 34. No Sidebar Region — Merge (applied)
**Found:** two Editor types drew a Sidebar inside their Area. The Data Visualizer had the selected Item's Fields (already a copy of what Properties shows, item 31) plus its own panels. The Info demo had an Events log and a Notify button. Each Area with a Sidebar was two views side by side that the user could not place, size or pin apart. The Properties editor already does all of that for Fields.

**Applied:** the `sidebar` Region is gone from the API (0.3.0) and the shell. An Area's Regions were then header, toolbar, main and footer (item 36 removed the footer; PLAN §3 states the rule). Details go to Properties:
- The data's Fields come from the Document kind, as before.
- What an Editor has to say about its own view, which is not a Field of the data, it adds as **Editor panels** (`ctx.properties.contribute({ doc, mount })`). Properties shows them below the Fields under the Editor's name, from the Editor focused last among those showing that Document. The Data Visualizer's Stored as, Code, Cost, Operations, Step through and the Graph's Connects to and Comes from all moved there unchanged, and their buttons still run Operations and Undo steps.
- The `{ doc, selection: true }` target existed only for a Sidebar and is removed.
- The Info demo shows its Events and Notify button in its Main region.

This replaces the Sidebar parts of items 17, 25, 28 and 31. It differs from Blender on purpose: Blender keeps a per-Area N-panel; here the Properties Area is the one place for details.

**Limit:** an Editor's panels are one live element. If two Properties Areas follow the same Document, the one that drew last shows them and the other shows only the Fields. This is fine for now; if it starts to matter, Editor panels become a render function instead.

## 35. Editor panels vs the Document kind's Fields — Keep separate
Fields describe the data: any Editor can show them, a pin can hold them, and an edit is a change to the Document. Editor panels describe one Editor's view: the code of *its* last Operation, Step through that animates in *its* Main region, the Representation on screen. So they show only while Properties follows the Selection, not for a pinned Item or the Document target. Moving the Cost and Stored as panels into the kind's description would make them pinnable, but they follow the Area's Notation, which a kind can't see (item 33).

## 36. The footer and the Operation timeline — Generalize (applied 2026-12-12)
**Found:** the footer is the other strip inside an Area. Only two Editors use it: the Data Visualizer's Operation timeline, and Info's Area label. The timeline is a view of the app's Undo history (item 30). It would serve every Editor as its own **Undo History** Editor type, showing Shapes moves and Properties edits as well, placeable anywhere. Replay and the step animation would stay with the Data Visualizer.

**Applied:** the **Undo History** Editor type (`plugins/undo-history`) lists every Undo step with the Document it changed, or "Layout". It is a plain view of a new service, `ctx.history` (steps, position, go to, on change), so a Plugin could draw the same history another way. The Data Visualizer's timeline is gone. Nothing else used the footer except the Info demo's label, which repeated a field above it, so the `footer` Region is gone too (API 0.4.0). Regions are now header, toolbar and main.

**Checked for overlap:**
- *Undo and Redo buttons:* the timeline had its own pair. The Top bar's are enough, so the Undo History has none.
- *Replay:* it is a Step-through (PLAN §7.7), so it moved into the Step through panel beside "Run step by step" instead of getting its own place. It needs earlier states and their code, which Undo steps don't hold, so the Data Visualizer still keeps its own Document's states for it.
- *A filter by Document:* left out. Undo is one line through every Document, so going to a step always takes the steps in between with it; a filtered list would hide what a click is about to undo.

**Known effect:** layout changes are Undo steps, so going back past the step that opened an Undo History Area closes it. Redo brings it back. If that turns out to be annoying, the question is whether layout changes belong in the same history, not how this editor draws them.

## Checked and kept (sixth review)

| Pair | Why they stay |
|---|---|
| Area header | Area chrome (Editor-type menu, Maximize, the Editor's menus), not a second view. |
| Toolbar | Its Tools are modes of the Main region (Select, Insert, Delete), so it is part of the one view, not details about it. |
| Mockups 01 and 12–20 | They draw Sidebars. They are design records from before this rule and are not redrawn; the docs and the code are the reference. |

**Also fixed:** the shell's button reset (`.ck-app button`) outranked editors' own button classes, so the Data Visualizer's Operation buttons drew as plain text. It is now `:where(.ck-app) button`, which any editor class beats.

# Seventh review — the call behind each Undo step, 2026-12-12

Asked for: the Undo History works like Blender's Info editor, so it also shows which module or function an action used.

## 37. Info log and Undo History — Merge (applied)
**Found:** Blender has two editors for this, Info (what ran) and Undo History (where you can go back to). Both list the same events in the same order.

**Applied:** one editor. Each Undo step keeps its **Command call**, and the Undo History shows it under the label. What Blender's Info has and this does not: reports, warnings and operators that change nothing. Messages are Notifications here (PLAN §7.5).

## 38. Every change is a Command with full arguments — Generalize (applied)
**Found:** only layout changes ran as Commands with arguments. Data Operations, Graph gestures, Shapes edits and Properties edits changed the Document directly, so there was no function to name. DATA-VISUALIZER.md §1 already said every edit is a Command; the code did not do it.

**Applied:**
- The host records the running call for every Undo step. No Editor writes a log, so a new Plugin gets this by using Commands.
- The calls are complete: they name the Document and the Items instead of "the selection", and an Area is named even if it came from the pointer.
- Properties and `ctx.data.set` run `data.set` and `data.rename`, so any kind of Document gets calls for its Fields without its Plugin doing anything.
- The Data Visualizer's and Shapes' edits are Commands. Special cases became Operations of `dataviz.op`: changing a Set item, changing a linked-list node, opening and closing a card, deleting a Binding, and a Step-through sort (`sort` with an `algorithm`, instead of a step that only the Step-through could make).

## 39. Copy and run again belong to the call, not to one editor — Generalize (applied)
They work on any Command call, from any Plugin, because the call is plain data and runs through `ctx.commands.run`. Nothing in the Undo History knows about the Data Visualizer or Shapes. Saved macros (several calls as one new Command) can build on the same data later.

## 40. Command call vs Code echo — Keep separate
Both are "the code of what just happened", but of different programs. The Code echo is Python or JavaScript that does the Operation on the user's data (`scores.append(42)`), for learning those languages. The Command call is the app's own function (`dataviz.op({ … })`), for learning and automating the app.

## Checked and kept (seventh review)

| Pair | Why they stay |
|---|---|
| `dataviz.graph` vs `dataviz.op` | One gesture can change the nodes, the connections and the Progress Set together. As several `dataviz.op` calls it would be several Undo steps. |
| One general `data.patch` Command instead of `shapes.*` and `dataviz.*` | It would cover every change, but a call like `patch([…])` says nothing about the function used, which is the point of showing it. |
| Run Again vs Redo | Redo restores the recorded state. Run Again runs the function on the data as it is now and makes a new step. |

# Eighth review — the Outliner and Folders, 2026-12-15

Asked for: an Outliner-style Area that opens a folder and shows the project like VS Code's explorer, and can grow later with more outliners and settings.

## 41. One Outliner with Display modes, not a file explorer — Generalize (applied)
**Found:** a file explorer and Blender's Outliner are the same thing, a tree you select from, over different sources. A "Files" Editor type would be followed by a "Documents" one and a "Layout" one.

**Applied:** one Editor type, the **Outliner**, with a **Display mode** menu in its header, as in Blender. Files is the first mode. Each Outliner Area keeps its own mode, folder and open folders, so several can show different things side by side. The tree code that is not about files (rows, keys, ranges) is separate from the drawing, so other modes can reuse it.

## 42. A Folder is a Document — Merge (applied)
**Found:** VS Code shows file details in hovers and its own views. Here, details belong in Properties (item 34), and Properties shows Items of Documents.

**Applied:** an opened folder is a Document of kind Folder, and its files are Items by path. Selection is shared, so two Outliners on the same folder agree, and Properties shows each file's name, type, path, size and date with no Outliner code. Reading the folder again is a new general call, `data.reload`, which is not an Undo step. The same call will serve a file Document reloaded after it changed on disk.

## 43. `ctx.files` instead of one `host` object — Generalize less (applied)
PLAN §6.2 planned one `host` service for files, dialogs and the clipboard. Each of those has a different lifetime and permission, and the built services (notify, menu, history) are each separate, so files is its own service too. It is read-only for now: renaming, creating and deleting files will be Commands, so they show in the Undo History with their calls.

## Checked and kept (eighth review)

| Pair | Why they stay |
|---|---|
| The Outliner's Recent list vs a File › Open Recent menu | Both will read `files.folders()`; there is no File menu yet. |
| The hidden names (`.git` and others) vs Preferences | A fixed list, as in VS Code's default. It becomes a setting when Preferences exist. |
| Reading sizes for every file vs on selection | Only the selected file is read, so a big folder lists fast. |

**Also fixed:** Properties kept the Field objects from the first time it drew a target and refreshed values from them. A computed (read-only) value, such as a file's size arriving after it is read, never changed on screen. It now refreshes from the Fields described each time.

# Ninth review — Top bar menus and more windows, 2026-12-15

Asked for: File, Edit, View, Window and Help menus in the Top bar, and Window › New Window and New Main Window as in Blender.

## 44. Menu items are Commands, and Plugins add them — Merge (applied)
**Found:** the menus could have been a hard-coded list of handlers in the shell, next to the Undo and Redo buttons, the edge menu and the keymap.

**Applied:** every menu item names a Command. The menu shows the Command's title and its key from the keymap, and is disabled when the Command's `when` is false, so menus, keys and the Undo History all agree. The shell's own items, the host app's Help links and the Outliner's File › Open Folder… are added the same way (`menus.add`). Undo and Redo now have a `when`, so they are greyed out in the menu when there is nothing to do.

## 45. One app, many windows — Generalize (applied)
**Found:** PLAN §9 planned one JS context per window, with state synced by events. That would need a second DataStore, Undo history and Command registry kept in step.

**Applied:** the first window draws every other window, so there is one of each, and the Selection, Properties and Undo work across windows with no new code. The shell was split into what the app has once (Documents, Undo, Commands, Properties, menus, files) and what each window has (Layout, editors, gestures, keys, menus, toasts). New Window and New Main Window differ only in the layout they start with and whether the Top bar shows.

## 46. Layout Commands name their window — Generalize (applied)
A layout call such as `screen.area.split { area: 'a1' }` was complete with one window, but every window numbers its own Areas. Once more than one is open, the call also says `window: 'w2'`, so the Undo History and Run Again stay exact. With one window, calls look as before.

## Checked and kept (ninth review)

| Pair | Why they stay |
|---|---|
| Edit › Undo History… vs the Undo History editor | Both read `history`; the menu is a quick jump, the editor a full view with calls. |
| View › Status Bar vs a Preference | It is per window, like Blender's; Preferences do not exist yet. |
| The top bar's Undo and Redo buttons vs Edit › Undo and Redo | The buttons are one click and show the step's name; both run the same Commands. |

**Also fixed:** the popup menu, the editors' resize events and Properties read the global `window` and `document`, which are wrong in a second window. They now use the window they are drawn in, and the folder picker opens from the window that was clicked.

---

# Tenth review: manifests, the Plugin registry and Preferences (2026-12-15)

## 47. The manifest is the one place for static facts — Merge (applied)
**Found:** an Editor type's title, Regions and minimum size, a Document kind's title and a Command's title were written in the Plugin's code, and would have been written again in `plugin.json`.

**Applied:** they live only in the manifest. `EditorType` is now `{ id, create }`, `DocumentKind` has no title, and `commands.register` takes its title and `when` from the manifest when it gives none. The registry reports code that does not match its manifest.

## 48. Commands belong to the Plugin, not to each Area — Merge (applied)
**Found:** the Outliner, the Data Visualizer and Shapes registered their Commands again in every Area that showed them, so a Command existed only while an Area did, and the newest Area's copy ran.

**Applied:** each Plugin registers its Commands once, in `activate`. A Command that needs an open editor says `when: "open.<editor type>"`, a context key the host sets for every Editor type running in any window. The same key works for any Plugin, so no Plugin needs a condition of its own.

## 49. Preferences are a Properties target — Merge (applied; settles item 28)
**Found:** Preferences needed a screen of Fields. A Preferences editor would have drawn Fields a second way.

**Applied:** Preferences are a third target of the Properties editor, drawn by the same renderer: one Panel per Plugin, a Field per setting. Edit › Preferences… opens that in a window of its own, as Blender does. Item 28 said a third target would make targets a registry. It stays a short list: all three belong to the host, and a registry waits for a Plugin that needs its own target.

## 50. Reduced motion is one Preference — Merge (applied)
**Found:** the Motion kit kept its own Reduced motion value in memory, and the Data Visualizer's Motion button set it there.

**Applied:** it is the app's **Reduced Motion** Preference. The Data Visualizer's Plugin keeps the kit and the Preference in step both ways, so the button and Edit › Preferences… change the same thing, and it is remembered.

## 33 (settled). Notation stays per Area
Preferences exist now, so item 33 was decided: Notation stays Editor state. Two Areas showing Python and JavaScript side by side is a real use, and a Preference would take it away. Properties keeps writing Python.

## Checked and kept (tenth review)

| Pair | Why they stay |
|---|---|
| Three "focused last" lists (Outliner, Data Visualizer, Shapes) | Each holds the Plugin's own objects for its Areas, in three lines. The host cannot hold them for the Plugin without knowing what they are. |
| `ShellOptions.documents` vs a Plugin adding a Document in `activate` | The host app opens its own Documents; the Demo Editors Plugin adds a sample Scene only when it is used. |
| The shell names the Properties editor for Edit › Preferences… | One fixed editor id in the shell, reported if it is missing. A way for Plugins to open windows would remove it; nothing else needs that yet. |
| Undo Steps vs View › Status Bar | Undo Steps is the same everywhere, so it is a Preference; the Status bar is per window, like Blender's. |

---

# Eleventh review: Workspaces and the saved session (2026-12-15)

## 51. The host's Workspaces are one list with three uses — Merge (applied)
**Found:** the host app passed one starting `layout` (picked by `?layout=`), Workspace templates were planned as a second list, and Load Factory Settings needed a third.

**Applied:** the host gives one list, `ShellOptions.workspaces`. It is what a first session starts with, what the + button offers as templates, and what Load Factory Settings brings back. `layout` and `onLayoutChange` are gone; `start` names the Workspace to open on, which keeps `?layout=shapes` working.

## 52. One storage adapter for every saved file — Merge (applied)
**Found:** Preferences had their own `{ load, save }` option, and the session and Default workspaces would have needed two more.

**Applied:** `ShellStorage { read(name), write(name, text) }` stores all three files (`userprefs.json`, `session.json`, `startup.json`). The browser keeps them in local storage; the desktop app passes two Rust commands that write to its app-data folder. A new file needs no new option.

## 53. One layout Undo step for windows and Workspaces — Generalize (applied)
**Found:** a layout change in a main window has to be undone in its Workspace, even after the window has switched to another one; a child window's change belongs to the window.

**Applied:** the same `commit` records both. A step whose window shows a Workspace applies to that Workspace (and to its window if one shows it); otherwise it applies to the window. There is no second Undo path for Workspaces.

## 54. "Not saved with the session" is a manifest flag — Generalize (applied)
**Found:** the Outliner's Folder Documents mirror a folder on disk and must not be saved. A check for the Outliner's kind in the shell would have been a special case.

**Applied:** a Document kind can say `"transient": true` in its manifest. The shell saves every Document whose kind does not. Any later kind that mirrors something outside the app (a live connection, a watched file) uses the same flag.

## 55. The Placeholder names the Plugin — Merge (applied)
**Found:** §8 asks for a Placeholder that names the missing Plugin, and the shell already had one for an unknown Editor type.

**Applied:** the session remembers which Plugin each saved Editor type came from, and the existing Placeholder uses it: "This Area needs the plugin “Acme Maps”, which is not installed." The Area's state is kept as before. There is no second Placeholder.

## Open (eleventh review)
- **Editors do not announce state changes.** The session reads every editor's state every 3 seconds to catch scrolling, expanded folders and the like, and saves only when the text changed. A `ctx.stateChanged()` call would replace the polling. It waits until the polling is measured to cost something or a Plugin needs to know when it was saved.

## Checked and kept (eleventh review)

| Pair | Why they stay |
|---|---|
| The Workspace file vs the session file | A Workspace file is one Layout to share; the session is everything to restore. Both read Layouts through the same `readLayout`, so they validate and migrate the same way. |
| Load Default Workspaces vs Load Factory Settings | One function with two sources; only Factory Settings also resets Preferences. |
| Duplicate on the tab menu, Duplicate Current on +, and New Main Window's copy | All three are `workspace.add` with `from`. New Main Window makes a copy only when every Workspace is shown, and that copy is not an Undo step, because opening a window is not one. |
| Saved window positions vs a Preference | Positions belong to the session, like the open Documents; Preferences are choices, not state. |
| The Status bar in the session vs a Preference | It stays per window (ninth review), so it is saved with each window. |

---

# Twelfth review: the Project folder (2026-12-15)

## 56. Opening a folder is opening the Project — Merge (applied)
**Found:** the Outliner had its own Open Folder…, and each Outliner Area kept which folder it showed. A Project would have been a second kind of opened folder next to it.

**Applied:** there is one: File › Open Folder… (`project.open`) opens the Project, and every Outliner shows it. The Outliner's own Command and per-Area folder are gone (an old saved `folder` is ignored). Two Outliners showing two folders was possible before; nobody used it, and VS Code has the same one-folder rule.

## 57. A Document kind's file type is in its manifest — Generalize (applied)
**Found:** saving needed to know which Documents can be files and what their files are called. Code for the Scene and the Data Visualizer's data would have been a special case per kind.

**Applied:** a kind declares `extension` in its manifest (`.scene.json`, `.data.json`). Saving, opening and the Outliner's marks work from that alone, for any Plugin's kind, before its code is loaded.

## 58. Saving goes through the files service — Merge (applied)
**Found:** the desktop app already had Rust commands that write its own files (`store_write`), and the Project needed to write the user's files.

**Applied:** the files service, which already lists and reads the user's folders, gained `allowWrite`, `read`, `write` and `remove`. The same code saves in Chrome, Edge and the desktop app's WebView2. The Rust commands stay for the app's own three files, which live where the user does not pick.

## 59. Crash recovery is the session — Merge (applied)
**Found:** SUITE.md planned a separate recovery file written every few seconds.

**Applied:** the session already saves every Document every few seconds. It now also keeps where each one is saved and which are unsaved, so unsaved changes come back after a crash or restart, and Save still writes them to the Project.

## Open (twelfth review)
- **Files changed outside the app** are not read again while it runs, and a restart restores Documents from the session rather than from the files. Reading a saved, unchanged Document again from its file on start would fix both; it waits until someone edits Project files in another tool.

## Checked and kept (twelfth review)

| Pair | Why they stay |
|---|---|
| `transient` vs `extension` on a Document kind | Different questions: whether the session keeps it, and whether the Project saves it. The Folder listing is transient with no extension; a Scene has an extension and is kept by the session until saved. |
| Save As… vs Export Workspace… | One writes the Documents to a folder, the other one Layout to a file. Different data, different readers. |
| The Project name in the Top bar vs the Outliner's title | The Top bar's is in every main window and saves on click; the Outliner's names the tree it shows. |

