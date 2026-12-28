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
| `plugins/data-visualizer` vs `prototypes/` | The prototypes stay frozen: mockups 12–21 are rendered from them. The plugin is the live code. Fixes go to the plugin only. |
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
| Mockups 01 and 12–20 | They draw Sidebars. They are design records from before this rule and are not redrawn; the docs and the code are the reference. (2026-12-16: 01 and 12 are now redrawn without one; 14, 15, 17, 19 and 20 are marked in DESIGN.md as drawn in the prototype's layout.) |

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

---

# Thirteenth review: installed and linked Plugins (2026-12-15)

## 60. Off, remove, replace and reload are one swap — Merge (applied)
**Found:** turning a Plugin off, uninstalling it, installing a newer version and hot-reloading a linked one each needed to close its editors, take it out of the app and maybe put something back.

**Applied:** one step does all four: close the editors of its types with their state kept, `PluginRegistry.remove` (deactivate it and remove everything it added, including what it registered in `activate`), add the new Plugin if there is one, and open the editors again. Hot reload is this step run when a linked folder's files change.

## 61. One list of Plugins, wherever they come from — Merge (applied)
**Found:** the host app's own Plugins, installed ones and linked ones could have been three lists with three sets of controls.

**Applied:** one Plugins Panel in Preferences, one row per Plugin with the same switch; where it comes from is a note on the row, and only the actions differ (Remove for installed, Reload and Unlink for linked, none for the app's own).

## 62. A permission is the manifest's list, checked where a service is handed out — Generalize (applied)
**Found:** `permissions` was in the manifest but read by nothing. A separate permission system (prompts per call, a grants store) would have been a second way to say the same thing.

**Applied:** the manifest's list is the whole system. The user sees it before installing or linking; the host checks it when it builds a Plugin's or an editor's context, so a Plugin without `files` gets a files service that refuses. One name exists now; an unknown one makes the manifest invalid, so a typo cannot silently grant nothing.

## 63. The Plugins list is drawn by the Properties renderer — Merge (applied)
**Found:** Blender has an Add-ons screen of its own. Here Preferences are already Panels of Fields drawn by the one renderer.

**Applied:** the Plugins Panel is another Panel there. The host's Fields gained a dim `note` and `actions` (buttons), host-only for now: a Plugin's own Panels say what an Editor has to add through Editor panels, which already take any DOM.

## 64. One Placeholder for a missing or turned-off Plugin — Merge (applied)
**Found:** an Area whose Plugin is turned off needed a message, and the Placeholder for a Plugin that is not installed already keeps the Area's state.

**Applied:** the same Placeholder, which says which of the two it is and, when off, where to turn it on.

## Open (thirteenth review)
- **One file per Plugin:** a Plugin cannot ship images, fonts, WebAssembly or code-split chunks as files yet. Serving its folder (a custom protocol in the desktop app, a service worker in the browser) would allow them; it waits for a Plugin that needs one.
- **Host-only Field actions:** if a Plugin's Document kind wants a button among its Fields, `actions` moves into the Plugin API's `Field`.

## Checked and kept (thirteenth review)

| Pair | Why they stay |
|---|---|
| Install vs Link | Install copies a finished Plugin into the app's own folder, where it stays as it is; Link runs a folder that is being written, and follows its changes. Different moments in a Plugin's life, and the user chooses which. |
| `plugins.json` vs Preferences | Preferences are values of the settings Plugins declare. Which Plugins are on decides which settings exist, so it is read before any is declared, and it holds a list, which settings have no type for. |
| The Plugins folder (`PluginStore`) vs the app's files (`ShellStorage`) | The app's files are a few named JSON files; the Plugins folder is folders of files the user can drop in by hand. Both have a browser and a desktop version. |
| Linked folders vs the Project folder | Both are folders read through the files service, but a linked folder holds code that runs, and is never written; the Project holds Documents. |

# Fourteenth review: making and deleting Documents, and seeing them (2026-12-15)

## 65. One Document selector for every editor — Merge (applied)
**Found:** the Data Visualizer had no way to make or delete its Documents, Shapes picked the first Scene it found, and the Text Editor kept its text as editor state. Each would have grown its own picker and its own New and Delete.

**Applied:** one host control, `ctx.data.selector`, as Blender's data-block selector is one template for every editor: menu, name, New, Duplicate, Delete. It also does what every editor needed when its Document is deleted (show the next one of the kind, or an empty state) and when one comes back. The DV header's "Source: Scratch" placeholder is gone.

## 66. New, Duplicate and Delete are Commands, wherever they are run from — Merge (applied)
**Found:** the selector, the Outliner's menu and keys, and a Plugin's own code all make and delete Documents.

**Applied:** three Commands (`data.new`, `data.duplicate`, `data.delete`, beside `data.rename`), each one Undo step with its call in the Undo History. `DataStore.create` and `delete` are the undoable forms of `add` and `remove`, which stay for what the user did not do.

## 67. A kind lists its Items the way it describes them — Generalize (applied)
**Found:** the Outliner needed each Document's Items. Properties already reads Items through the kind (`describe`, `itemName`) with a fallback derived from the JSON.

**Applied:** `DocumentKind.items(data)` with the same fallback: a kind without code to name Items gets its data's fields by JSON Pointer, the ids Properties derives Fields for, so a click in the Outliner and Properties agree. A kind that names Items but does not list them shows none rather than wrong ones.

## 68. The Text Editor edits Documents — Generalize (applied)
**Found:** its text lived in editor state, so it was not in the Outliner, not saved with the Project, and not undoable.

**Applied:** a Text Document kind (`.text.json`); the editor keeps only Wrap. Typing is one Undo step per pause. Old sessions' text becomes a Document the first time.

## 69. Deleting a Document's file is part of Save — Merge (applied)
**Found:** deleting a Document left its file in the Project, so the next Open brought it back. A separate "delete file now" would bypass Undo.

**Applied:** Save removes the files of Documents deleted since the last Save; until then Undo brings back both. The session keeps that list, and the unsaved dot shows while it is not empty.

## Open (fourteenth review)
- **Typing in the Text Editor has no Command call:** its steps say "the data was changed directly". A `text.type` Command would only wrap `change`; it waits until running typing again from the Undo History is wanted.
- **Unlink:** Blender's × leaves the data-block and shows none; here × deletes, which Undo reverts. An editor that shows no Document on purpose waits for a use.
- **Files mode editing:** making, renaming and deleting files and folders in the Outliner's Files mode.

## Checked and kept (fourteenth review)

| Pair | Why they stay |
|---|---|
| Documents mode vs Files mode | Documents shows the data that is open, Items included; Files shows what is on disk, including files that are not Documents. A Document not saved yet is in both. |
| Document selector vs Outliner | Both make and delete Documents, through the same Commands; the selector is about the one Document an editor shows, the Outliner about all of them. |
| `data.add` vs `data.new` | `add` is for Documents the user did not make (an editor's first, a Project opening) and is not an Undo step; `new` is the user's, with a unique name and its kind's `create()` data. |

# Fifteenth review: example data as templates (2026-12-15)

## 70. Examples are Documents, not editor code — Generalize (applied)
**Found:** the Data Visualizer carried its examples in its code with a dropdown that replaced the current Document; Shapes added a sample Scene when it started; the Text Editor started with a paragraph of notes. A release shipped all of it, and each editor had its own way.

**Applied:** **templates**: Documents to start from, which any Plugin contributes for any kind (manifest `templates`, data from code). The examples are one such Plugin, `plugins/example-documents`, whose templates are Document files in `project/` (the same files the Project opens and saves, so they are edited in the app). The host app adds it only to development builds and the Pages demo. The dropdown and `dataviz.load` are gone: picking an example makes a new Document, so it never overwrites one.

## 71. What opens at a fresh start is a template flag — Merge (applied)
**Found:** each editor made its own first Document when it found none (the DV's example, the sample Scene, Notes), so a fresh start's Documents were decided in three places, all in code a release ships.

**Applied:** `open: true` on a template: the host makes those Documents when there is no saved session, as Blender's startup file opens a scene. Without the Example Documents Plugin (a release), the app starts with none, and each editor shows the selector's empty state.

## 72. One empty state for every editor that shows a Document — Merge (applied)
**Found:** with no Document of its kind, the Data Visualizer drew its own "New Data" screen; Shapes and Text would have needed the same, plus the templates.

**Applied:** the Document selector draws it into the editor's main element (`empty`): the message, New, and "Or start from" with the kind's templates.

## Open (fifteenth review)
- **Templates of the user's own:** a user could save a Document as a template (Blender's "Save as Startup File", or an Asset Library). It waits until someone asks; the mechanism takes one more source.

## Checked and kept (fifteenth review)

| Pair | Why they stay |
|---|---|
| A template vs a Document kind's `create()` | `create()` is the kind's empty Document, which every kind has; a template is a named starting point that any Plugin may add, and a release may leave out. |
| `open` templates vs the factory Workspaces | Both are what a fresh start shows, but Workspaces are Layouts the host app passes in, and Documents are data that Plugins own. |
| `plugins/example-documents` vs `examples/` | `examples/` holds example Plugins written outside the workspaces, to install; `example-documents` is a built-in Plugin holding example data. |


# Sixteenth review: layouts that follow an Area's shape (2026-12-16)

## 73. The shape is decided once, by the shell — Generalize (applied)
**Found:** the request was for the Undo History to become a row when its Area is a low strip. Done inside that editor, each editor would pick its own threshold, so two editors in the same strip would switch at different moments, and each would need its own ResizeObserver in the right window (§9).

**Applied:** the **Area shape** (`wide`, `tall` or `regular`), worked out by the shell with one rule (3:1, under 240 px) and handed to every editor through the `resize` it already had (API 0.10.2), and as `data-shape` on each region element for CSS. The Undo History is the first user: in a wide Area the steps are a row, the call is in each step's tooltip, the Calls button hides, and the arrow keys and the mouse wheel go along the row.

## 74. No new service: the shape rides on `resize` — Merge (applied)
**Found:** a separate `ctx.area.onShape` would be a second size notification next to `resize`, with its own timing.

**Applied:** `resize` gets `shape`; an editor that only cares about the shape compares it with the last one.

## 75. A narrow Area's header folds, for every editor — Generalize (applied)
**Found:** in a narrow Area the header's buttons were cut off with no way to reach them: the Outliner's + and filter, Properties' pin, the end of Shapes' header. Blender folds its header menus into one and lets the wheel scroll the header.

**Applied:** the shell watches each header (its size and its contents) and, when the editor's buttons overflow, shows **»**. It opens the header over the Area's top with the editor's buttons on their own full-width rows; Esc or a click elsewhere folds it. The mouse wheel scrolls a folded header sideways. It works for every editor with no API: the buttons are the editor's own elements, laid out again, never moved or copied, so their listeners and state stay. The fold follows the header's own overflow rather than the Area shape, since how much fits depends on the editor's buttons, not on the Area's proportions.

**Not done:** Blender's folding of named menus into one ☰ menu. Editors here put buttons, not menu lists, in the header; that would need a way to declare header menus, which waits for an editor with several.

## Checked and kept (sixteenth review)

| Pair | Why they stay |
|---|---|
| Area shape vs the manifest's `minSize` | `minSize` stops an Area getting too small to use; the shape picks among layouts that all work. |
| Area shape vs CSS container queries | Container queries would let each editor choose its own thresholds, the inconsistency item 73 avoids. An editor can still use them for finer details inside one shape. |
| Fixed thresholds vs a Preference | One rule keeps editors in step; nobody has asked to change it. It can become a Preference without changing the API. |
| Header folding vs Area shape | Both change a layout as space runs out, but the shape is the Area's proportions, for the editor's main region; folding is the header running out of room, which depends on each editor's buttons. A tall Area's header may fit; a regular one's may not. |

# Seventeenth review: tooltips (2026-12-16)

## 76. One tooltip for the whole app, plain titles included — Merge (applied)
**Found:** every control's tooltip was the browser's own `title` popup: not in the theme, no pictures, a fixed delay, and different on each platform. A rich tooltip only for Plugins that ask for one would leave two kinds side by side.

**Applied:** the shell draws all of them (§7.8). A `title` becomes a themed tooltip with no change to any editor; `ctx.tooltips.set` adds the rich parts to the same box. One delay, one placement and one set of Preferences for both.

## 77. Media is three kinds, not one per format — Generalize (applied)
**Found:** the request named images, diagrams and GIFs. A field for each format (png, gif, video, chart …) would grow without end.

**Applied:** `image` takes any URL the browser shows (a GIF is an image that moves); `svg` is inline markup, which is what lets a diagram use the theme's tokens; `draw` covers everything else (a live canvas, a small chart), so no format waits on the API. Reduced Motion is handled once, for all three.

## Not done (seventeenth review)
- **Video** (`<video>` loops, smaller than GIFs): `draw` can add one; a `video` kind waits for someone to need it often.
- **Tooltips in menus:** the shell's own menus show labels and shortcuts only. Menu items with a Command could show its tooltip; it waits until Commands carry a description.

## Checked and kept (seventeenth review)

| Pair | Why they stay |
|---|---|
| Tooltip vs Notification | A tooltip says what a control does before it is used; a Notification reports what just happened. |
| Tooltip vs Status bar hint | The hint is the Area's interaction keys while the pointer is over it; a tooltip is about one control. |
| `command` in a tooltip vs `shortcut` | `command` looks the shortcut up in the keymap, so it stays right when the user rebinds it; `shortcut` is for keys that are not a Command (a gesture). |

# Eighteenth review: milestone 6, Customization II (2026-12-17)

## 78. Command search is every menu, not a list of its own — Merge (applied)
**Found:** a Command search over every registered Command would offer Commands that need arguments it cannot give (`data.set`, `shapes.move`), and a flag on each Command saying "searchable" would be a second way to say what menus already say.

**Applied:** Command search lists the items of every menu. Menu items already carry a label and the arguments to run with, and they run as they are. A Command that belongs in no top bar menu goes in the `search` menu, which has no button (`menus.add({ menu: 'search', … })`, manifest `contributes.menus`); the shell puts Theme: Dark and Theme: Light there, as one Command with two sets of arguments.

## 79. The Keymap editor lists what Command search lists — Merge (applied)
**Found:** a key editor needs to know what can be given a key. A list of its own would drift from Command search.

**Applied:** Preferences › Keymap shows every binding there is, plus every Command search item with no key, under the same names (`Edit › Undo`). Anything the user can find can get a key, and a key always runs something that works without more input.

## 80. A theme, the user's colours and a theme file are one shape — Generalize (applied)
**Found:** built-in themes, the user's edits and imported files could each have their own format, and every editor had hard-coded greys.

**Applied:** all three are `{ base, tokens }` over one token list (§7.4); a file is the same with every token filled in. The shell and every built-in editor draw with the tokens (the Data Visualizer's 90 greys, the Outliner, Properties, the Undo History, Shapes and the Canvas Demo). Colours that carry meaning (the Data Visualizer's kinds) keep their hues, and `light-dark()` gives each a darker shade on light themes, so there is no second palette per theme.

## 81. Resolution Scale is page zoom — Keep specialized (applied)
**Found:** scaling with CSS `zoom` on the page draws everything larger but leaves pointer positions in other units, so menus opened in the wrong place and every editor's own pointer maths would need to know the scale.

**Applied:** the host zooms its windows (`ShellOptions.zoom`; the desktop app's webviews), exactly as a browser's own zoom does, so no editor and no API changes. In a browser the Preference is not shown, since its own zoom does the job.

## Not done (eighteenth review)
- **Themes from Plugins** (`contributes.themes`): a theme file covers sharing for now; a Plugin could carry themes when someone wants to install several at once.
- **Keymap files** (export and import of key changes) and editing a binding's `when`.
- **Fonts and sizes** in themes: only colours are tokens a theme sets.
- A **Field type for a key** that Plugins can use: the key field is the host's own until a Plugin needs one.

## Checked and kept (eighteenth review)

| Pair | Why they stay |
|---|---|
| `theme.json` and `keymap.json` vs `userprefs.json` | A Preference is one flat value a Field can show; a theme and key changes are sets. Separate files keep `Settings` simple, and Load Factory Settings resets all three as one step. |
| Command search vs Top bar menus | The same items: menus are for browsing, search for finding by name. |
| Command search's `search` menu vs Editor header buttons | Header buttons are an editor's own controls for its Area; the `search` menu makes the same Commands findable from anywhere. |
| Theme vs Reduced Motion | Both change how everything is drawn, but Reduced Motion is one choice every editor reads; a theme is values the CSS reads, with no code in editors. |

# Nineteenth review: milestone 7, Platforms and windows (2026-12-17)

## 82. The desktop app's folders are the same files service — Generalize (applied)
**Found:** macOS and Linux webviews have no File System Access API, so the desktop app needed folders of its own. A desktop-only API for Plugins would split every Plugin that opens files in two.

**Applied:** `ShellOptions.files` lets the host app give its own `HostFiles`. The desktop app's (`apps/desktop/src/native.ts`) asks Rust, which opens the system's folder dialog and reads and writes inside the folders picked; the browser keeps the File System Access API. Plugins, the Project and the Outliner see the same `ctx.files` either way. Saving and opening one text file (Workspace and theme files) works the same way, through `ShellOptions.textFiles`.

## 83. Duplicate Area into New Window is New Window with an Area — Merge (applied)
**Found:** Blender has both New Window and Duplicate Area into New Window (with Shift+drag from a corner). Two ways of opening a child window would be two Commands that drift apart.

**Applied:** `window.new` takes an optional `area`; without one it copies the biggest Area as before. View › Duplicate Area into New Window (`screen.area.window`) and Shift+drag from a corner both run it with the Area, and the window opens over where the Area is.

## 84. One function shows a chord — Generalize (applied)
**Found:** menus, Command search, tooltips, the Keymap's notes and the key Field each drew chords themselves, so a Mac would have seen `Shift+Meta+Z` in all of them.

**Applied:** `chordLabel(chord, mac)` in core turns a stored chord into what people read on their system (`⇧⌘Z` on a Mac, unchanged elsewhere). Chords are still stored and matched one way.

## 85. Closing a window from Rust is a host hook — Keep specialized (applied)
**Found:** in WebView2, a pop-up closed from the page only goes out of sight and stays in the taskbar.

**Applied:** `ShellOptions.windows` (`list`, `destroy`) lets a host app close its own windows; the shell finds which window a new pop-up became by what `list` adds. Only the desktop app gives it; a browser closes pop-ups itself. It is not in the Plugin API, since Plugins never open windows.

## Not done (nineteenth review)
- **Dropping a folder** on the desktop app's window (`adopt`): the browser can, the desktop app says to use Open Folder….
- **The Mac's own menu bar**, trackpad gestures, signed builds and updates.
- A **way for a Plugin to open a window** of its own: Plugins ask for Commands, and the shell opens windows.

## Checked and kept (nineteenth review)

| Pair | Why they stay |
|---|---|
| `HostFiles` vs `ShellStorage` vs `PluginStore` | Three ways to reach disk, for three owners: the user's folders, by id and with their permission; the app's own files, by name; installed Plugins' folders. Each host app gives all three. |
| New Window vs New Main Window | A child window shows one Area's copy and closes with its main window; a main window has a Top bar and a Workspace (as in Blender). |
| `textFiles` vs `files` | One file the user names for each save, against folders that stay open; a theme file needs no lasting access. |

# Twentieth review: New › Graph in the Data Visualizer (2026-12-17)

## 86. A graph is not a new Collection kind — Generalize (applied)
**Found:** the request was a way to create "graph type collections". A `graph` Collection kind would be a second way to store what a node Collection plus a connection Collection already store, and the Graph, Matrix, Tree, Table and Cards would each need to read it.

**Applied:** New collection › Graph makes the ordinary pair the Graph's fit test already finds (`nodes` + `edges`), so every Representation, Operation and Command keeps working on it. `dataviz.new` takes `vars` (several Collections as one Undo step), which any other starter made of several Bindings can use.

## 87. New › Graph and Show as Graph are one path — Merge (applied)
**Found:** making a graph and showing found data as one both end with a saved schema and the Graph on screen.

**Applied:** New › Graph runs the same steps as the suggestion banner (detect, `guessSchema`, `saveSchema`, `setRep`); it only skips the setup panel, since a starter has nothing to correct. Its schema is two Undo steps like any other: "new nodes, edges", then "show edges as a graph".

## 88. A schema goes with its Binding — Generalize (applied)
**Found:** deleting a Binding left its Graph schema in the data, which only shows up in Code. Making graphs from a menu makes deleting them common.

**Applied:** `del` deletes any schema that binds that Binding, in the same step. The noun guess ignores a number at the end of the name, so `nodes2` has nodes, not "nodes2s".

## Checked and kept (twentieth review)

| Pair | Why they stay |
|---|---|
| New › Graph vs Data templates (`data.new { template }`) | A template is a whole Document, offered only in development builds; New › Graph adds a starter pair to the Document already open, in every build. |

# Twenty-first review: previewing Area changes from menus (2026-12-17)

## 89. A menu item can preview what it does — Generalize (applied)
**Found:** the request was for Join Areas in the edge menu to mark the Area kept (blue) and the Area removed (red). Doing that for one menu item would leave Swap Areas, and any later item that changes Areas, without it.

**Applied:** the shell's menu items take `preview`, a function that shows something while the item is pointed at or reached with the arrow keys and returns how to take it away (the menu also takes it away when it closes). Join Areas (both sides) and Swap Areas use it. It is not yet in the Plugin API's `MenuItemSpec`: no Plugin menu changes Areas, and a Plugin's own preview would have to draw into its Area, which it can already do.

## 90. The menu and the drag share one overlay — Merge (applied)
**Found:** the corner-drag join already drew an overlay over the Area to be removed (dark, with an arrow). A second drawing for the menu would let them drift apart.

**Applied:** both set the same `join` overlay, which now marks the kept Area in the Accent colour and the removed one in the Error colour, so the two say the same thing. The colours come from the theme (blue and red in Dark and Light); the words say "kept" and "removed", not colour names, so a theme with another accent still reads right. Swap's overlay marks both Areas in the Accent colour.

## Checked and kept (twenty-first review)

| Pair | Why they stay |
|---|---|
| Menu `preview` vs tooltips | A tooltip explains a control in words next to it; a preview shows an item's effect where it will happen, on the Areas. |

# Twenty-second review: moving graph nodes between Tiers, and connectors (2026-12-17)

## 91. A Tier is data, stored or derived for each node — Generalize (applied)
**Found:** moving a node to another Tier has to be remembered somewhere. With a Tier field that is the field, but a graph whose Tiers are derived from its connections had nowhere to put it. Keeping moves as layout pins in the schema would store the same fact in a second place, which Cards and Code would not show.

**Applied:** the Tier field is now read node by node: a node that stores a number sits in that Tier, and every other node is derived around it. The first move in a derived graph adds a `tier` field to the schema (or the first free `tierN`) and writes it on the moved node only. A band is marked *derived* only when all its nodes are.

## 92. One drag for the whole Data Visualizer — Merge (applied)
**Found:** reordering Cards and the Graph's drags each tracked the pointer themselves: the same threshold, follow and drop, but only the new Graph drags could be cancelled with Esc, and both listened on the main window, so they would not work in a child window.

**Applied:** `drag.js` tracks one drag for both (start after a few pixels, Esc or a lost pointer cancels, the click after a drag is ignored), listening on the window the pointer is in. Reordering Cards gains Esc, which puts the Item back.

## 93. One way to change a Tier and one way to connect — Merge (applied)
**Found:** the request adds a second way to connect (the input connector) next to the output connector, the Matrix's Insert and the reverse of a one-way connection, and a way to move a node.

**Applied:** both connectors, the Matrix and the Insert tool all call `addConnection`, so they share its checks (not to itself, not twice, the reverse becomes two-way). Dragging a node and the Item panel's Tier select both call `setTier`, so moving has a keyboard path and one Undo step either way.

## Checked and kept (twenty-second review)

| Pair | Why they stay |
|---|---|
| Insert on a node vs dragging from its output | Insert makes a new node one Tier on; the connector links two nodes that already exist. |
| Input vs output connector | Both start from the node you hold: the output connects it to another node, the input connects another node to it. One connector would need a key to choose the direction. |

# Twenty-third review: CI and the licence check (2026-12-17)

## 94. One licence rule for npm and Rust — Generalize (applied)
**Found:** SUITE.md asks for a licence check on dependencies. The app ships two kinds: npm packages in the web code and Rust crates in the desktop app. A tool for each (an npm licence checker and `cargo deny`) would mean two lists of allowed licences to keep in step, and two new dependencies.

**Applied:** `scripts/check-licences.mjs` reads both from what the project already has (`package-lock.json` and `cargo metadata`, which lists the crates for every system, not only the one it runs on) and checks them against one list. It reads SPDX expressions (`OR`, `AND`, brackets, `WITH` and the old Rust `MIT/Apache-2.0`), so a package with a choice of licences passes when one choice is allowed. Development tools are not checked, since they do not go into the app; there are no per-package exceptions, only the list.

## Checked and kept (twenty-third review)

| Pair | Why they stay |
|---|---|
| CI vs the Desktop workflow | CI checks every push in a few minutes and makes nothing; Desktop makes unsigned installers, which takes much longer, so it runs only by hand or for a `v*` tag. Both run the tests, so an installer is never built from failing code. |
| CI vs the Pages workflow's tests | Pages runs the tests before it publishes, so a failing push never replaces the public demo; a workflow cannot wait for another without a `workflow_run` chain, which is harder to follow than running the tests twice. |

# Twenty-fourth review: crash-safe saving (2026-12-18)

## 95. One way to write a file in the desktop app — Merge (applied)
**Found:** the app's own files (`store_write`) and the Project's files (`write_whole`) each had their own copy of "write beside it, then rename". Only one of them cleaned up after a failure.

**Applied:** both use `whole_file::write`. It is a crate of its own so that its kill test builds in seconds without the app. Saving a Workspace, theme or keymap file through the Save dialog uses it too.

## 96. One list of files to remove — Merge (applied)
**Found:** a save removed a renamed Document's old file from its plan, a deleted one's from the open Documents, and one deleted in an earlier session from a third list. If removing failed, or the app died in between, the first two were forgotten and the file came back as a Document the next time the folder was opened.

**Applied:** every such file goes on one list, which the session keeps, and leaves it only when it is gone.

## 97. Recording a move, instead of recognising its result — Generalize (applied)
**Found:** after a crash the app met files it had written itself but did not know of, and numbered around them (`Hall.001`). Recognising them by name and contents needed a rule for every case (new, renamed, numbered, traded names), and the random tests kept finding another.

**Applied:** the session says where each Document is about to go before anything is written. One rule then covers every case: take that file if it holds what was being written.

## Checked and kept (twenty-fourth review)

| Pair | Why they stay |
|---|---|
| The Project's rounds vs one atomic save | Swapping the whole folder would make a save one step, but would replace the user's own files and folders too. |
| `crash.test.ts` vs `kill.rs` | One tests the order of many files on a made-up disk, thousands of times; the other tests that one file is whole, on the real disk. Neither can show what the other does. |
| Plugin folders (`plugin_write`) vs `whole-file` | It replaces a folder of files, not one file. A crash in the instant between removing the old folder and renaming the new one loses that Plugin, which can be installed again; no Document is at risk. |

# Twenty-fifth review: the Flow editor spike (2026-12-18)

The spike only chose a library ([ADR-0005](adr/0005-flowing-text-first.md)); none of its code is in the app. These are for the Flow editor when it is built.

## 98. One way to store a change, for every kind of Document — Generalize (applied in the twenty-sixth review, more simply)
**Found:** an Undo step keeps the whole Document before and after. For 26,000 words that is another 187 KB for every pause in typing. ProseMirror has small changes with inverses, but using them only for text would give the app a second kind of Undo, and big grids and pixel layers need the same thing.

**Proposed:** `DataStore` takes a change and its inverse beside today's whole-Document edit, and does not know what is in them. The one Undo history stays. Text, grids and pixels each bring their own kind of change.

## 99. One Undo step per pause in typing — Merge (applied in the twenty-seventh review)
**Found:** the Text editor waits 700 ms and commits on blur; the spike had to copy that. Every editor with text will need it.

**Proposed:** one helper in plugin-api, used by both, added together with the second real user.

## Checked and kept (twenty-fifth review)

| Pair | Why they stay |
|---|---|
| Our grid vs the library's tables | A table in a flow is a grid holding values ([SUITE.md](SUITE.md)), so it is the same component everywhere. The library's tables would be a second kind with its own selection and keys. |
| The library's history vs the app's | Only the app's is used. Two histories would disagree about what Ctrl+Z undoes. |
| ProseMirror's commands and keymap vs ours | Moving the caret and splitting a paragraph stay inside the library; formatting and inserting become Commands, so they can be searched and rebound. |
| Text editor vs Flow editor | One edits plain text as it is, the other a structured Document. |

# Twenty-sixth review: Undo steps that hold only what changed (2026-12-18)

## 98 (again). The store works out the change; editors do not describe it — Generalize (applied)
**Found:** the proposal was that each kind of Document brings its own change and inverse. That is a format, two functions and a new API call per kind, and every editor there is now would have had to be rewritten to gain from it.

**Applied:** `DataStore` compares the data before and after itself (`patch.ts`). One format covers text, lists and objects, every editor gained without a change, and `set`, `change` and `reload` all use it. An editor that knows its own change could hand it over and save the comparison; nothing needs that yet, so there is no call for it.

## 100. One rule for data that is shared — Generalize (applied)
**Found:** "treat it as read-only" was a comment. Patches make it matter more, since values share their parts, and some callers' objects were kept in the Document as they were passed in.

**Applied:** everything that enters the store becomes plain JSON of its own and is frozen. Editors no longer need a defensive copy to read it.

## 101. The Data Visualizer's own timeline — Merge (applied)
**Found:** for Replay, each Data Visualizer keeps a whole copy of its Document at every step, beside the one Undo history, so a big Document is still held many times there.

**Applied:** in the fifty-seventh review. Replay keeps the Document's own states instead of copies. They are frozen and share what did not change, so the list costs little. The Undo history itself has only the changes, and could not give a state without going there.

## Checked and kept (twenty-sixth review)

| Pair | Why they stay |
|---|---|
| Patches vs JSON Patch (RFC 6902) | Its operations do not say what they removed, so they cannot be undone by themselves, cannot edit inside a text, and lose the order of keys. |
| `change` vs `set` | `change` takes any edit and has to compare everything; `set` knows where the value is. Both make the same kind of step. |
| Data steps vs layout steps | A Layout is small and already shares its parts between versions, so the two values are the cheapest thing to keep. |

# Twenty-seventh review: the Flow editor's text (2026-12-18)

## 99 (again). An edit that is still going on — Merge (applied)
**Found:** the proposal was a helper in plugin-api that keeps a timer. But a timer in each editor has a hole: Ctrl+S or an Undo within the pause used the Document without the last words.

**Applied:** the host keeps it (`data.defer`, `data.flush`), and the store finishes every edit in progress before any change, Undo, save or switch of Project. The Text Editor lost its own timer, and the hole is closed there too. It says nothing about text: a drag or a pressure stroke can use it.

## 102. Which undo a key press means — Generalize (applied)
**Found:** the Undo keys were off in every text field, so in the Flow editor Ctrl+Z would have been the browser's.

**Applied:** they go by whether the field undoes its own typing (`ownUndo`). An editor says its text is a Document's with `data-undo="app"`; no Plugin binds Ctrl+Z again.

## 103. Keys go to the Area being written in — Generalize (applied)
**Found:** Shortcuts go to the Area under the mouse, as in Blender. While writing, with the mouse resting elsewhere, Ctrl+B would have done nothing, and Ctrl+Space would have maximized another Area.

**Applied:** the Area with the focused text field comes first, for every Editor type and Shortcut.

## Checked and kept (twenty-seventh review)

| Pair | Why they stay |
|---|---|
| `flow.mark`, `flow.style`, `flow.wrap` | One Command each for what letters look like, what a paragraph is and what it is in, with the name as an argument, instead of one Command per button. Merged into one they would need an argument that decides what the others mean. |
| `flow.blocks` vs `data.set` | Typing replaces a few blocks of a list; `data.set` sets one value at a path and cannot insert or remove. |
| A Flow's headings vs Data Collections in the Outliner | Both are Items through the kind's `items`; the Outliner knows neither. |
| The link box vs Fields in Properties | It is about the selected letters, which are not an Item, and it opens where they are. |
| Text Editor vs Flow editor | One edits plain text as it is, the other a structured Document (as in the twenty-fifth review). |

# Twenty-eighth review: images in the Flow editor (2026-12-18)

## 104. Files of a Document, not images of a Flow — Generalize (applied)
**Found:** the Canvas, pixel layers and fonts will need the same thing: a file beside the Document that is saved, copied and brought back with it. Built inside the Flow editor, the next editor would have repeated it, and the save's crash rules would not have covered it.

**Applied:** **Attachments** belong to the host (`ctx.attachments`). A reference is a plain string in the data that the host finds in any kind, so a Plugin declares nothing and the Project knows nothing about images.

## 105. One way to put an image in — Merge (applied)
**Found:** the header button, pasting and dropping each bring files.

**Applied:** all three end in one Command, `flow.image`, with the references as arguments. It can run again from the Undo History, and several files are one step.

## 106. Changing an image — Merge (applied)
**Found:** the corner handle and the Width field both set the width.

**Applied:** both are `data.set` on the image, an Item like a heading, so the description and width needed no Command or box of their own.

## 107. Files dropped anywhere — Generalize (applied)
**Found:** a file dropped beside the text would have replaced the whole app with that file. In the desktop app, Tauri's handler for dropped files kept every drop, also in windows the app opens.

**Applied:** the shell guards every window, whatever the editor. Tauri's handler is off everywhere, so editors get drops the same way in a browser and in the desktop app.

## 108. Attachments that nothing uses any more (open)
**Found:** the app never deletes them, because Undo or a Document that is not open may need them. A Project with many replaced pictures keeps them all.

**Proposed:** a Command that lists the attachments no Document in the Project refers to, and removes those the user picks. It needs to read the Documents on disk, not only the open ones.

## Checked and kept (twenty-eighth review)

| Pair | Why they stay |
|---|---|
| `attachments` vs `files` | `files` reads and writes any folder the user picked, by path. `attachments` belongs to a Document, works before there is a folder, and never overwrites. |
| Attachments in the database vs data in the session | The session is one text file that is written every few seconds; pictures in it would be rewritten each time. |
| A Document's images vs a tooltip's `media` | Tooltip media ships inside a Plugin; attachments are the user's. |
| `image` vs a future grid in the text | Both are nodes in the text, but a grid is edited in place and holds data. They share only the place. |

# Twenty-ninth review: Find and Replace (2026-12-18)

## 109. One Find for every editor of text — Generalize (applied)
**Found:** asked for in the Flow editor, but the Text Editor needs the same, and so will cells, slides and code. A bar in each would differ in keys, in what counts as a word and in what Enter does.

**Applied:** the host has the bar, the matching, the count, the order and the keys. An editor says what its text is, marks and selects a match, and replaces (`EditorInstance.find`). The Text Editor was made to use it at the same time, which showed that nothing in it is about a Flow.

## 110. What matches is one rule, apart from the bar — Generalize (applied)
**Found:** looking through every Document of a Project would need the same rule with no editor open.

**Applied:** `findMatches` is in core and takes plain strings.

## 111. Find and Find and Replace — Merge (applied)
**Found:** many apps have two windows for them.

**Applied:** one bar whose second row opens and closes, and one Command (`find.open`) with `replace` as an argument.

## 112. Find in Documents that are not shown (open)
**Found:** the Data Visualizer, Outliner and Properties have no Find, and there is no way to look through the whole Project.

**Proposed:** let a Document kind give its texts with the Item each is in. One results list could then look through every Document, and picking a result selects the Item, which every editor already follows.

## Checked and kept (twenty-ninth review)

| Pair | Why they stay |
|---|---|
| Find vs Command search | One finds text in a Document, the other a thing to do. Both are boxes to type in, but they share no results and no keys. |
| `flow.replace` vs `flow.blocks` | Both change text. `flow.blocks` takes whole blocks, which for 900 matches would be most of the Document; `flow.replace` takes the places. |
| `find.select` vs the Document's Selection | A Selection holds Items. A match is a few letters inside one. |
| Find in the Data Visualizer's Step-through (linear search) | That one shows how an algorithm looks for a value. |

# Thirtieth review: import and export (2026-12-19)

## 113. Formats are something a Plugin declares — Generalize (applied)
**Found:** asked for in the Flow editor, but cells need CSV and drawings need SVG the same way. Buttons in each editor would each bring their own dialogs, names, errors and Undo.

**Applied:** `formats` in the manifest and `DocumentFormat` in the code, as templates are. The host has `data.import`, `data.export`, the menus and the messages. The Text Editor got plain text at the same time, which showed what happens when two kinds read the same file: the host asks.

## 114. One file dialog — Merge (applied)
**Found:** Workspaces and themes had a dialog that could only save and open JSON text.

**Applied:** it takes any kinds of file and any bytes (`FileDialogs`), in the browser and in Rust, and all of them use it. `text_save` and `text_open` became `file_save` and `file_open`, which share their reading of messages with `folder_write_bytes`.

## 115. One reader for Markdown and HTML — Merge (applied)
**Found:** a Markdown file may hold HTML, so a Markdown reader needs an HTML reader anyway, with the same care for links, pictures and tables.

**Applied:** Markdown is turned into HTML first. Only the writers differ.

## 116. Show an imported Document — Generalize (applied)
**Found:** after File › Import, the Flow editor still showed the Document from before, so it looked as if nothing had happened.

**Applied:** the host can show a Document in any editor with a Document selector of its kind (`Win.show`). It knows no Editor type by name.

## 117. A file dropped on the app, and several at once (applied in the thirty-second review)
**Found:** Import takes one file from a dialog. Dropping a Markdown file on a window, picking ten, or a folder of notes with their pictures would all mean the same thing.

**Proposed:** let `data.import` take a list of files, from the dialog or a drop, with the pictures among them given to the format as files beside the one it reads.

## Checked and kept (thirtieth review)

| Pair | Why they stay |
|---|---|
| Export vs Save As… | Save keeps everything and is where the app works from. An export is a copy that may lose things. |
| `data.import` vs `workspace.import` and `theme.import` | Those are the app's own files and do not make a Document. They share the dialogs. |
| A format's `read` vs pasting HTML into a Flow | Both use the schema's own rules. A paste goes into a Document and takes pictures from the clipboard; merge them if tables or pictures in pasted HTML need the same care. |
| A format vs a template | A template has its data already; a format makes it from a file. |

# Thirty-first review: printing and PDF (2026-12-19)

## 118. PDF is not a format of the Flow — Generalize (applied)
**Found:** asked for in the Flow editor, as Markdown and HTML were. But drawings, slides and cells will all want it, and none of them should make a PDF itself.

**Applied:** a format that writes a page says so (`print: true`). The host makes the PDF, and offers it for every such kind. The Text Editor got it with one word in its manifest.

## 119. Print and Export as PDF — Merge (applied)
**Found:** both lay the same page out on paper. Two ways to do it would differ in margins and page breaks.

**Applied:** one page (`printable`), one `Printer`. Where only a print dialog can save a PDF, Export as PDF opens it and says what to choose.

## 120. Paper size and page numbers — Generalize (applied)
**Found:** they could have been settings of the Flow.

**Applied:** they are the app's Preferences, and go before the page's own rules, so a kind with fixed pages can say otherwise.

## 121. Page setup for each Document (open)
**Found:** a paper size in Preferences is the same for every Document. A letter and a poster differ.

**Proposed:** wait for Pages (SUITE.md Phase 3), whose Documents have a size of their own, and give a Flow the same fields then.

## Checked and kept (thirty-first review)

| Pair | Why they stay |
|---|---|
| The page window (`page://`) vs the frame a browser prints | A frame cannot become a PDF without a dialog, and WKWebView cannot print one. Both get the same page. |
| The HTML export vs the page to print | One file: its print rules are in it, so an exported page also prints well from a browser. |
| `printer` vs `fileDialogs` in `ShellOptions` | Both are the system's dialogs, but a print dialog takes a page and gives nothing back. |

# Thirty-second review: dropping files (2026-12-19)

## 122. Dropping, and picking several — Merge (applied; settles item 117)
**Found:** asked for as dropping files on the Flow editor. The dialog could also have taken several, and a dropped folder is many files too.

**Applied:** one `importFiles` for all three, for every format of every Plugin, on any Area and in any window. Only where the files come from differs.

## 123. Pictures beside a Markdown file — Generalize (applied)
**Found:** a special case for Markdown and images would have been the short way.

**Applied:** a format can ask for any file by the address in the one it reads (`FormatHost.beside`). HTML got it with the same line, and a style sheet or a data file can be found in the same way later.

## 124. Workspace and theme files — Merge (applied)
**Found:** they have Import items of their own, and would have been refused when dropped.

**Applied:** what Export writes can be dropped. They still have their own menu items, since one replaces a setting and the other adds a tab.

## 125. Hundreds of Documents (applied; the last part in the thirty-third review)
**Found:** 400 dropped notes took three minutes. Every Document added made the Outliner redraw and the Project compare every Document with its file. The same held for opening a large Project.

**Applied:** listeners hear once about many Documents (`DataStore.together`), and what is worked out from a Document's data is kept as long as the data is. The same drop takes 17 s here, and one of ordinary notes a few.

**Open:** the Outliner still draws every row at each change, which takes about 0.3 s with 400 Documents in it. It should draw only the rows in sight.

## Checked and kept (thirty-second review)

| Pair | Why they stay |
|---|---|
| A picture dropped in the text vs an imported file | One adds to a Document, the other makes one. The type of the files says which, and the mark shows it before the drop. |
| `data.add` vs `data.new` | New makes one Document, from a template or a kind's own start. Add takes many that are ready. New uses the same code in the store. |
| `host.beside` vs `host.attachment` | One finds a file of the user's that is being read, the other a file the app already keeps. |
| Dropping a Project folder vs Open Folder | Opening replaces what is open, which a drop should not do by surprise. |

# Thirty-third review: a fast Outliner (2026-12-19)

## 126. Documents and Files — Merge (applied; settles item 125)
**Found:** each Display mode drew its own rows, with the same guides, levels and scrolling written twice. Both drew every row at each change.

**Applied:** one list (`rowlist.ts`) and one row frame for both. Only the rows in sight are made, and a row is made again only if it looks different. With 400 Documents a change takes about 18 ms here instead of several hundred. A name being typed, and where the list is scrolled to, now survive a change elsewhere.

## 127. Reading many files — Merge (applied)
**Found:** importing read eight files at a time and opening a Project one at a time. 400 Documents took 13 to 23 s to open in the desktop app (a debug build).

**Applied:** one helper for both (`eachOf` in `packages/core`). The desktop app's file reads also moved off its main thread, so they really run side by side. The same folder now opens in about 3 s.

## 128. Other long lists (open)
**Found:** the Undo History, a menu of hundreds of Documents and Command search also make every row. They are drawn when opened or at a step, not at each key press.

**Proposed:** move `rowlist.ts` to the plugin API when a second editor needs it. The grid (SUITE.md Phase 2) will need more: columns, and rows of different heights.

## Checked and kept (thirty-third review)

| Pair | Why they stay |
|---|---|
| `rowlist.ts` vs the shell's Solid lists | Plugins do not have to use Solid, and the shell's own lists are short. |
| The look of a row vs comparing elements | Comparing needs the new element made first, which is most of the work. |


# Thirty-fourth review: questions in the desktop app (2026-12-19)

## 129. One way to ask — Merge (applied)
**Found:** the Project and the Plugin manager each called the page's `confirm`. The desktop app replaces that with one that returns a promise and was not allowed to show anything, so every question was skipped and taken as a yes: opening another folder with unsaved changes, and installing, linking or removing a Plugin.

**Applied:** both ask through one `ask` in the shell, which the host app provides and which waits for the answer. A question that cannot be shown counts as a no.

## Checked and kept (thirty-fourth review)

| Pair | Why they stay |
|---|---|
| `ask` vs `fileDialogs` | One answers yes or no, the other gives files. A host can provide either alone. |
| The system's dialog vs one drawn by the shell | The shell has no dialog of its own yet. `ask` is where one would go. |


# Thirty-fifth review: starting the desktop window (2026-12-19)

## 130. One way to start — Merge (applied)
**Found:** `run-desktop.bat` had a second way to start, with its own Tauri settings, for when a dev server was already running. Changing between the two compiled the app again (over a minute), and failed while the app was open. `npm run tauri:dev` had no such way. Anything on port 5173 was taken for this app.

**Applied:** `scripts/dev-server.mjs` finds or starts the server for both, and refuses another program's page. The launcher keeps only what a double-click needs: finding Rust and Node, installing packages when the list has changed, and showing the window that is already open.


# Thirty-sixth review: the user guide (2026-12-19)

## 131. One guide, beside the design docs (applied)
**Found:** the README's list of features was the only help there was, and Help › Documentation opened it. It is written for people building the app.

**Applied:** `docs/guide/`, eight pages for people using it, opened by Help › User Guide. What every editor shares (the Document selector, Undo, Find, import and export) is explained once, not for each editor. The README keeps its short list and points to the guide. Writing it showed that a Step-through's bar could be below the part of the Area in sight; the engine now keeps it in view for every editor that uses it.

## 132. The Outliner does not show the Document it picks (applied in the thirty-seventh review)
**Found:** clicking a Document in the Outliner, or making one there, makes it active but shows it in no editor. The guide has to tell users to pick it again in an editor's Document selector. Importing already shows the new Document in an editor of its kind.

**Proposed:** one rule for all three: use what importing does when a Document is double-clicked or made in the Outliner. Double-click renames now, so that needs a decision.

## Checked and kept (thirty-sixth review)

| Pair | Why they stay |
|---|---|
| The guide vs GLOSSARY.md | The glossary defines terms exactly, for design. The guide says only what a user needs to act. |
| The guide vs the site's "In the demo" list | The list is a taste for visitors, on one page. The guide is complete. |

# Thirty-seventh review: showing a Document (2026-12-20)

## 133. One way to put a Document in an editor (applied)
**Found:** Import had its own code for this, which nothing else could call, so a Document picked or made in the Outliner stayed out of sight (item 132).

**Applied:** the Command `data.show`, for any Document, any kind and any Plugin. The Outliner (Enter, Show in Editor, a double-click on a file), its New and Duplicate (`show: true`) and Import all use the same code. It picks the editor worked in last, looks in other windows, and remembers the Document if no editor can show it yet. Editors needed no change for that: it works through the `pick` of their Document selector.

**Also fixed:** the Data Visualizer cleared the Selection whenever it opened a Document, and the Flow editor now goes to the Item selected in the Document it is given.

## Checked and kept (thirty-seventh review)

| Pair | Why they stay |
|---|---|
| `data.show` vs `ctx.data.show` | The Command asks the app to show a Document somewhere. The call is an editor saying what it shows. |
| `data.show` vs `ctx.data.setActive` | A click in a list makes a Document active for Properties, without changing what is on screen. Browsing a list would otherwise replace the user's work with every key press. |
| `show: true` vs always showing | A Plugin or a replayed call may make Documents in the background. The caller says which it is. |


# Thirty-eighth review: one editor for writing, and a second review (2026-12-20)

## 134. The Flow and Text editors (applied)
**Found:** the twenty-fifth and twenty-seventh reviews kept them apart: "one edits plain text as it is, the other a structured Document". That is true of the Documents, but not of the editors. Seeing a Flow as Markdown needs the same field, Find, wrapping and Undo that the Text Editor had, so there would have been three.

**Applied:** one editor with one text field (`source.ts`), used for a Flow's Markdown and for a Text. The kinds **Flow** and **Text** stay: a Text must keep every character, and reading a log file or code as Markdown would change it. The Text kind moved to the Flow Plugin, so it no longer goes with the Demo Editors.

## 135. An editor for several kinds, and an editor that took another's place (applied)
**Found:** the Document selector, `data.show`, Import and a dropped file all took an editor to have one kind.

**Applied:** `kind` may be a list, and they ask the editor which kinds it shows. Nothing in it is about text: a Page editor could show Pages and Scenes. A manifest's `was` says which Editor types one replaced, so saved Workspaces open in it. It is general because the suite will merge editors again.

## 136. The interaction review (applied)
**Found:** asked for as part of this review, or as one of its own.

**Applied:** its own, [INTERACTION-REVIEW.md](INTERACTION-REVIEW.md), because it is done differently: in the running app, not by reading. Its "one way in" is this review's rule 2 seen from the outside, and findings go to the one that can judge them.

**Also fixed:** two lists with only an empty line between them became one when written as Markdown. A test with random Documents found it.

## Checked and kept (thirty-eighth review)

| Pair | Why they stay |
|---|---|
| Rich Text and Markdown vs the Data Visualizer's views | Both switch how one Document is drawn. The Data Visualizer's depend on the data and come from a list; a switch for every editor can come with the third one that needs it. |
| A right-click menu in each editor vs one from the host | The host opens it (`ctx.menu`) and handles what nobody answers. What can be done to an Item, only its editor knows. Finding I9 (one clipboard) may move Copy, Paste and Delete into the host. |
| Flow vs Text | See 134. |


# Thirty-ninth review: Text as the base, and three standards (2026-12-20)

The earlier reviews say **Flow**, as it was called then. It is **Rich Text** now.

## 137. Rich Text built on Text (applied)
**Found:** the Text Editor had two kinds side by side, the special one first. A third, such as code or tables, would have stood beside them too.

**Applied:** Text is the base: the default for New, and the one kind that reads `.txt`. Rich Text was another reader of the same files, with rules of its own; that reader is gone, since making a Text rich does it. The step between the two is one host call, `ctx.data.convert`, which keeps the Document, its name and its place. It is not about text: any kind can be made another.

## 138. What an editor opens with (applied)
**Found:** three editors each had the same lines to find the Document to show, and to find the next one when it was deleted.

**Applied:** the second is gone, and the first is `ctx.data.initial`, which also knows what was deleted. The Document selector does the rest, so a Plugin's editor follows the standard without code of its own.

## 139. Renaming what files and sessions are called by (applied)
**Found:** a manifest's `was` worked for Editor types only.

**Applied:** for Document kinds too, with their file extensions. Not for Commands, keys and Plugins: the app has no release yet, so nobody has settings with the old ones. It can be added the same way.

## 140. The standards (applied)
**Found:** asked for by the author: names, deleting and defaults are rules for every module, not for this editor.

**Applied:** in [INTERACTION-REVIEW.md](INTERACTION-REVIEW.md#standards), as part of its checklist, with a table of where the app deviates and why. All editors were checked against them.

## Checked and kept (thirty-ninth review)

| Pair | Why they stay |
|---|---|
| Text vs Rich Text as one kind | A Text must keep every character. Rich Text that happens to have no formatting still has paragraphs, and is another file. |
| Make Plain Text vs Export as Plain Text | One changes the Document, the other writes a copy. Both use the same code. |
| Make Rich Text vs importing Markdown | Both read Markdown. The first keeps every line break, and everything that is not formatting, since the text was not written as Markdown. |


# Fortieth review: one tree, and a folder that waits for Save (2026-12-20)

## 141. Documents and Files as one tree (applied)
**Found:** asked for by the author. The Outliner had two Display modes, each with its own rows, keys, ranges, selection, menu and empty page.

**Applied:** one kind of row and one function that makes them (`rows.ts`). A Document is a row with a place; without a Project every place is the top. The word Display mode is gone. Should the Layout ever be listed, it can be a branch of the tree.

## 142. Folder changes are the Project's, not the Outliner's (applied)
**Found:** making, moving and deleting files could have been the Outliner talking to the disk.

**Applied:** they are Commands of the app (`project.newFolder`, `.rename`, `.move`, `.delete`), so they have Undo, Run Again and the crash rules, and any Plugin can use them. Files, folders and Documents take the same four, alone or together.

## 143. One list for what waits (applied)
**Found:** Save already remembered renamed and deleted Documents in its own way. Folder changes needed the same for any file.

**Applied:** a list of three changes (make, move, delete), which is also what the session holds and what Save carries out. It is kept short as it grows: a file moved twice is moved once, and one made and deleted is nothing. Renaming a Document stays as it was, since its file is named when it is written.

## 144. A Command's answer (applied)
**Found:** the host and the tests could use what a Command returns, and an editor could not. New Folder says what the folder was named, so that its name can be typed at once.

**Applied:** `ctx.commands.call`, beside `run`.

## 145. Undo steps of the Project (applied)
**Found:** Undo History called a step with no Document a Layout change.

**Applied:** a step says that it changed the Project. Several steps made at once can be one (`UndoStack.together`), which deleting files together with Documents needs.

## 146. A menu that leads to a menu (applied)
**Found:** Move to Folder… opened nothing. The rule that a second press on a button closes its menu also caught a menu opened twice at one point.

**Applied:** the rule is for buttons only, so any Plugin can do this.

## Checked and kept (fortieth review)

| Pair | Why they stay |
|---|---|
| The Outliner vs the Document selector | The selector says what this Area shows, with the Documents it can show. The Outliner is about all of them. |
| The Folder Document vs the Project | It is how Properties can describe a file with the rules it has for any Item. It holds no truth of its own: it is read again from `ctx.project.list`. |
| `ctx.files` vs `ctx.project` | One is any folder the user picked, as it is. The other is the open one, as it will be. |
| `project.delete` vs `data.delete` | Deleting one Document is the same Command from every editor, with or without a Project. |
| Cut and Paste for files | Part of I9, one clipboard for everything. Dragging and Move to Folder… do it until then. |

# Forty-first review: text files (2026-12-20)

## 147. One flag, not a Text Editor that reads files (applied)
**Found:** opening a `.csv` could have been the Text Editor reading and writing the disk by itself, with its own idea of unsaved, Undo, crashes and Save As.

**Applied:** a file opened as text is a Document like any other, so all of that holds for it with no code of its own. A kind only says that its files are plain (`plain` in the manifest). The old `.text.json` files are read through `was`, which was there already.

## 148. One way to open a file of the folder (applied)
**Found:** a Document file that came into the folder later, or could not be read before and was repaired, also could not be opened without opening the folder again.

**Applied:** `project.openFile` opens both. Which kind it is comes from the same table of endings.

## 149. Names with an ending (applied)
**Found:** New, Duplicate, adding several and moving each number a name that is taken.

**Applied:** `uniqueName` takes the ending that has to stay last. Everything that asks what a name's ending is uses one function, `endingOf`.

## 150. Changed by another program (applied)
**Found:** asking before a save writes over it was needed for text files, but the same could happen to every Document.

**Applied:** for every kind, with one hash for each file.

## 151. Reading again only plain files (applied)
**Found:** when the window gets the focus, only plain files are looked at again. A Data Document changed by Git is not, though Save does ask before it writes over it.

**Why it waits:** all Documents of a Project are open, so this would read all their files each time. The service that gives a file's date would have to be asked first, and the desktop app could watch the folder instead. Data as code (PLAN.md §8.3) will need it.

**Applied:** in the fifty-seventh review: the size and date are asked first, so only files that changed are read.

## Checked and kept (forty-first review)

| Pair | Why they stay |
|---|---|
| Opening a text file vs importing it | One edits that file. The other makes a Document from any file, also from outside the Project and in other character sets. |
| `readText` vs `decodeText` | The first refuses what could not be written back the same. The second is for copies, and makes the best of any file. |
| `plain` vs a Document format (`text.plain`) | A format writes a copy somewhere else. This is where the Document itself lives. |
| A flag vs code that reads and writes a kind's files | Only text needs it now, and it works before the Plugin's code is loaded. Data as code may need more, and should then take this over. |


# Forty-second review: data as code (2026-12-20)

## 152. The Code Representation was a worse Text Editor (applied)
**Found:** the Data Visualizer printed its data as code, which could not be edited, searched or copied back.

**Applied:** it is gone. The Document's file is the code, and the Text Editor shows it. The Notation switch became the file's language, so there is one answer to "Python or JavaScript" for each Document, not for each Area. This replaces item 33 (settled).

## 153. Two forms of one thing, for any kind (applied)
**Found:** the Text Editor would have had to know how data is written, or the Data Visualizer to watch for text.

**Applied:** a kind may have `settle`, which the host runs on every change, Undo, rename and reload. Neither editor knows of the other. A Markdown file edited formatted (I30) can use the same.

## 154. The file beside a file (applied)
**Found:** only a graph's settings need a place outside the code.

**Applied:** as `beside` in any plain Document's data, saved, moved, renamed, deleted and recovered by the Project. The host does not know what is in it.

## 155. Which kind a file is (applied)
**Found:** "any text file is a Text" was a rule in the Project's code.

**Applied:** `opens` in the manifest, with `*` for the Text Editor. A Plugin for another kind of text file needs only its endings.

## 156. Going on with the same Document (applied)
**Found:** a button "Show as text" in the Data Visualizer would have done what changing the Area's editor should do.

**Applied:** the change itself keeps the Document, between any two editors that can show it.

## Checked and kept (forty-second review)

| Pair | Why they stay |
|---|---|
| A reader for each language vs one library | Each is small, keeps the place of every value and comment, and reads only values. A full parser would be bigger and would still leave the rewriting to do. The parts they share (brackets, commas, comments) are one piece of code. |
| `settle` vs a Document format | A format makes a copy in another form. This keeps two forms of one Document equal. |
| The header's language vs renaming the file | The first means "write it in another language", the second "call it something else". They give the same result when there is nothing in the file but values. |
| Record vs dict in JavaScript | An object and a `Map` are different things there, with different rules, as in Python. |
| Data that is opened as text when nothing in it can be shown | Which editor opens it follows what is in the file. The kind stays, so that it can become data as it is typed. |


# Forty-third review: a control for everything (2026-12-20)

## 157. One way to change the look of a graph (applied)
**Found:** colours, words and Qualities are all places in the Graph schema. An editor for colours alone, as first asked for, would have been followed by one for each of the others.

**Applied:** one operation, `setLook(path, value)`, where nothing means the automatic one. Each field in Properties names its place, so a new setting needs only its field. Undo keeps the places that changed (`change.look`), which also replaces sending the whole schema when a Quality is added.

## 158. Two Quality panels (applied)
**Found:** "Add a quality to the schema" showed only while a connection was selected, and nothing could change or remove one.

**Applied:** one panel, the same with nothing selected and with a connection selected.

## 159. The read-only Schema panel (applied)
**Found:** it listed what the setup panel sets, with the names of the fields as code.

**Applied:** it is gone. The setup panel says which fields the graph is made from; Properties says how it looks. "A node is a" moved from the first to the second. **Colour by** is in both: one asks for it at the start, the other has it above the colours it decides.

## 160. Another name, for anything in data (applied)
**Found:** a collection and a key could be renamed only in the text.

**Applied:** by identity, in the code that rewrites the file, so the cards, Properties and the text need nothing of their own. The name changes where it stands, and Graph settings follow from all three. A node with another key keeps its connections, requirements and progress.

## 161. Panels that are drawn again (applied)
**Found:** both parts of the Data Visualizer replaced their panels after each change, which lost the focus and, at times, the click that caused it.

**Applied:** one small `panel.ts` draws, folds and updates them in place.

## Checked and kept (forty-third review)

| Pair | Why they stay |
|---|---|
| The editor's panels vs Fields that the host draws | Field describes one value in the Document's data. These need a list of groups that comes from the values, parts that open, and a colour that shows while it is picked. Worth another look when a second editor needs the same. |
| A node's group in the Graph's panel vs in the Item's fields | The first offers the groups there are, with their colours, and works for lists. As with the Tier. |
| Bring Forward vs dragging in the Outliner | The Outliner does not reorder what is in a Document (I15). If it does, it should use the same Command. |


# Forty-fourth review: the colours of the lines (2026-12-22)

## 162. A colour is a place in the look (applied)
**Found:** the swatch, the picker and Reset knew only the colours of groups.

**Applied:** each takes the place it changes, so the lines use the same ones. There is nothing for lines alone but the list of the three.

## 163. The colours of a relation, written out in nine places (applied)
**Found:** the line, its arrowhead, label, Matrix cell, Tree link and the marks in Properties each had their own shades, for each relation.

**Applied:** one colour for a relation, in the stylesheet, and every shade is made from it. Arrowheads now belong to their own graph, since two on one page shared them.

## Checked and kept (forty-fourth review)

| Pair | Why they stay |
|---|---|
| Line colours in the graph vs in the Theme | The colours of nodes are the graph's, and those of its lines go with them. The automatic grey does follow the Theme. |
| One colour for each relation vs for each connection | What makes one connection different is a Quality, which has its own ways to be drawn. A colour for a choice would be another of those. |


# Forty-fifth review: the order of the cards (2026-12-23)

## 164. One order (applied)
**Found:** an order of the cards kept beside the file would be the smaller change. Then the cards, the Outliner and the text would each show another one.

**Applied:** there is one order, that of the file. Moving a card moves its code, and the Outliner follows without anything of its own. It is worked out from the names in their new
order, so it also serves a change from a script or another editor.

## 165. Moving what is selected (applied)
**Found:** an Item in a list could be dragged and nothing else; cards would have had their own keys.

**Applied:** Alt with an arrow key, Move Earlier and Move Later mean the same for both. To tell what code uses a name, renaming and moving now ask the same function, which
no longer takes a word in a text for a name, nor misses `...name` in JavaScript.

## Checked and kept (forty-fifth review)

| Pair | Why they stay |
|---|---|
| Dragging a card vs dragging a list item | Both use the shared drag. An Item lands in a row that wraps, a card in one or two columns that scroll. |
| Move Earlier and Later vs Bring Forward and Send Backward (Drawing) | One is a place in a row, the other which shape covers which. |
| Keys of a dict cannot be moved | Their order seldom means anything, and the text can do it. |



# Forty-sixth review: the first number of a list (2026-12-23)

## 166. A list is an Item like a heading or a picture (applied)
**Found:** a box or a menu for the number alone would be a second way to edit what is at the caret.

**Applied:** the caret selects the list, and the shared Properties fields do the rest: no new Command, and Undo, the pin and other editors work as for a heading. Pictures and
lists are found by the same function.

## 167. An Item without a row in the Outliner (applied)
**Found:** a row for every list would bury the headings, and with none the Outliner would highlight nothing while the caret is in a list.

**Applied:** a row can say which Items it `holds`, and is highlighted for them too. Any kind can use it.

## 168. Whole numbers (applied)
**Found:** a heading could be given level 1.5, and a list would have started at 6.6.

**Applied:** a field can say it is `whole`, and rounds what is typed. Both use it.

## Checked and kept (forty-sixth review)

| Pair | Why they stay |
|---|---|
| First number in Properties vs typing `5.` in an empty paragraph | One changes a list, the other makes one. |
| Bulleted lists and quotes are no Items | They have nothing to set. The section they are in is shown instead. |



# Forty-seventh review: what a file leaves out (2026-12-23)

## 169. Filling in what is missing (applied)
**Found:** a Field needs a place in the data, and a Rich Text written by hand may lack it. A default on each Field, or a setter that makes what is missing, would each have been
one more rule for every kind.

**Applied:** the `settle` of a kind, which Data already had, does it for Rich Text, from the defaults in its schema. So a new attribute with a default needs nothing more.
The Project keeps such a file as saved, also when the kind's code arrives after the file was read.

## Checked and kept (forty-seventh review)

| Pair | Why they stay |
|---|---|
| Drawing has no `settle` | Its Fields are all directly in a shape or in the Document, so there is always a place for them. |



# Forty-eighth review: editing every property (2026-12-23)

## 170. One set of input types (applied)
**Found:** Properties, Plugins and Preferences share the Field, but it had only text, number, checkbox, choice and colour. A percentage would have been made by each Plugin.

**Applied:** factor, percent, date, several lines and a list of texts are Field types, drawn in one module, so Preferences and every Plugin have them too. Dragging works on
every number.

## 171. One list control (applied)
**Found:** shapes, collections, the items of a collection and the user's own properties all need add, remove, reorder and rename.

**Applied:** one Property list for all four, over any list in the data, with three Commands that belong to no kind.

## 172. Custom properties for any kind (applied)
**Found:** they could have been made for Drawing alone, or as a Plugin.

**Applied:** a kind only says where they go. Each is a Field that describes itself, so there is no second editor for them. They need no rule of their own in the file format:
`beside` was there for plain files.

## 173. Values set by a Command (applied)
**Found:** line endings, the language of a file, a value's type and a file's name are not one value at one place in the data, so they were read-only.

**Applied:** a Field may name a Command that takes the new value.

## Checked and kept (forty-eighth review)

| Pair | Why they stay |
|---|---|
| Property list vs the rows for a graph's colours and words | Those are keys with a colour or a name, edited on the graph itself, and are not a list in the data. |
| Custom property vs a dict in a Data Document | One is about the Document. The other is its content, which a program reads. |
| Percentage vs Factor | Both are bars with the same control. They differ in what is stored, 65 or 0.65, which matters to who reads the file. |



# Forty-ninth review: replacing a picture (2026-12-23)

## 174. A file as an input type (applied)
**Found:** Replace could have been a Command of the Text Editor with its own file picker. It would need an open Text Editor, and a browser refuses a picker in another window
than the one clicked.

**Applied:** `file` is a Field type like the others, for any attachment in any Document. There is no Replace button in the Text Editor either: its Image button does it when a
picture is selected.

## Checked and kept (forty-ninth review)

| Pair | Why they stay |
|---|---|
| Custom properties have no File type | Nobody has asked for one, and a plain file would need its attachments written beside it. |




# Fiftieth review: timelines and pictures in the Undo history (2026-12-23)

## 175. One history that splits (applied)
**Found:** what is undone could have been kept in a list of its own, beside the Undo stack, or as copies of the Documents.

**Applied:** the stack itself is a tree. The steps did not change, so every editor, the layout, the Workspaces and the Project's folder have timelines without code of their own, and plain Undo and Redo are walks along one of them.

## 176. Tooltips on menu items, and beside lists (applied)
**Found:** the pictures were wanted in the Undo History, in its menu of timelines and in Edit › Undo History. The menu could have had its own preview.

**Applied:** any menu item can have a tooltip, Plugins' too, and the rule about where a tooltip with a picture goes holds for every list.

## 177. Pictures of a window (applied)
**Found:** nothing in it is about Undo, so it is a part of the shell that takes a window and gives an image. Workspace tabs could use it for a preview. It is not in the Plugin API until something else needs it.

## Checked and kept (fiftieth review)

| Pair | Why they stay |
|---|---|
| Timeline vs a duplicate of a Document | A duplicate is saved and can be worked on beside the first. A timeline is gone when the app closes. |
| Folding a timeline vs folding in the Outliner | One arrow in a flat list. A shared tree would be more code than both. |



# Fifty-first review: one clipboard (2026-12-23)

## 178. One clipboard, not one for each editor (applied)
**Found:** the Drawing Editor, the Data Visualizer and its graphs would each have needed Cut, Copy, Paste and Duplicate, with keys, menus and Undo steps of their own, and the Outliner all of them again.

**Applied:** the host does everything that is the same. Three functions on the Document kind say what is not: `copy`, `paste` and `remove`. A new kind gets all of it, in every editor, by writing those.

## 179. `shapes.delete` was a special form of Delete (applied)
**Applied:** it is gone. `items.delete` deletes the Items of any Document whose kind can, and the Edit menu, the Outliner, the button and the key all use it.

## 180. Duplicate is a copy and a paste (applied)
**Applied:** a kind has no `duplicate` of its own: the host copies and pastes after the original, without touching the clipboard.

## 181. The focus after a menu (applied)
**Found:** the clipboard needed to know which text a menu is about.

**Applied:** a window remembers what had the focus before any menu took it, and every menu gives it back, Plugins' too.

## Checked and kept (fifty-first review)

| Pair | Why they stay |
|---|---|
| The Data Visualizer's own Delete vs `items.delete` | Its Delete shows the line of code and plays the motion for that kind of collection. Both leave the same data; merge them if the host's changes can be shown that way. |
| Delete Node in a graph vs `items.delete` | The same: it says how many connections went along. Both take them. |
| Insert Another Here vs Duplicate | One makes a new sample value, the other the same one again. |
| `items.duplicate` vs `data.duplicate` | Items in a Document, and a Document. They have different names and places. |
| Paste vs Import | A file becomes a Document; a paste goes into one. |
| Ctrl+C in the Undo History | It copies the Command of a step. Steps are not Items of a Document. |



# Fifty-second review: New Project and Open Recent (2026-12-23)

## 182. Closing a Project was part of opening one (applied)
**Applied:** `mayClose` and `close` are used by both, so a new Project asks the same question and leaves nothing behind that opening a folder would not.

## 183. One list of recent folders (applied)
**Found:** the Outliner worked it out from every folder the app remembers. The File menu would have done it again.

**Applied:** the Project keeps it (`ctx.project.recent()`), and both show it.

## Checked and kept (fifty-second review)

| Pair | Why they stay |
|---|---|
| New Project vs Close Folder | One Command, New Project. It does the same with and without a folder. |
| New Project vs Load Factory Settings | The Documents, and the Workspaces with the Preferences. |
| Recent folders in the Outliner vs Open Recent… | The Outliner shows them where nothing is open yet, the menu always. |



# Fifty-third review: links (2026-12-23)

## 184. Help had its own way to open pages (applied)
**Found:** the shell's `openUrl` was only for the Help menu, which had three Commands for three addresses.

**Applied:** `app.openLink` opens any link, and the Help menu's items are that Command with an address each. `openUrl` is gone from the shell's API.

## 185. A link to a file is not a new way to open files (applied)
**Applied:** it runs `project.openFile`, as a double-click in the Outliner does, with the same messages.

## 186. Links only in text (open)
A text value in Data and a text field in Properties can hold an address too. They can use the same Command once there is a gesture for it there.

## Checked and kept (fifty-third review)

| Pair | Why they stay |
|---|---|
| `text.openLink` vs `app.openLink` | The first finds the link at the caret, then runs the second with its address (PLAN §7.1). |
| Schemes in `safeHref`, `linkTarget` and `open_url` | The same four. Each guards another door: what a Document keeps, what the shell opens, what the system is given. |
| Alt+Enter vs Ctrl+click | The keyboard and the mouse. |




# Fifty-fourth review: the 3D Viewer (2026-12-23)

## 187. Clips, motions and blends are one list (applied)
**Found:** the request named three things: animation, procedural animation and blends. Three panels would have had three ways to say how strong something is.

**Applied:** one stack of layers. A clip and a motion have the same weight, mix, speed and start, and a blend is what the stack does.

## 188. Sliders for a blend are Custom Properties (applied)
**Found:** a viewer like this usually has parameters of its own, such as a speed that turns a walk into a run.

**Applied:** formulas use the user's own properties by name, so there is no second list of values.

## 189. Long menus scroll, everywhere (applied)
**Applied:** in the shell's one menu, not in the viewer's.

## 190. Two bars with Play and Speed (open)
The Data Visualizer's Step bar and the viewer's playback bar both have Play, Pause and Speed, with Space as the key. One counts steps, the other seconds. If a third editor needs one, it should be a part of the Plugin API.

## Checked and kept (fifty-fourth review)

| Pair | Why they stay |
|---|---|
| 3D Scene vs Drawing | Both are objects in a list with Properties, and share that code already: lists, fields, clipboard, custom properties. What is drawn has nothing in common. |
| Shapes in the viewer vs only model files | A shape is the simplest object: a motion can be tried without having a file. |
| `scene3d.add` vs `scene3d.addModel` | The second asks for a file, then runs the first. |
| Layer Weights in the view vs the bars in Properties | One shows how much there is at this moment, the other sets it. |



# Fifty-fifth review: dragging in the 3D view (2026-12-23)

## 191. One way to show a drag (applied)
**Found:** Properties showed a dragged number everywhere with the core's `preview`, which editors could not reach. The Drawing Editor moved its own pictures instead, and the 3D Viewer would have been a third way.

**Applied:** `ctx.data.preview` and `endPreview` are in the Plugin API, and both editors use them.

## 192. Every Toolbar draws its own buttons (applied)
The Data Visualizer, the Canvas Demo and the 3D Viewer each have their own code and style for a Tool's button. They look the same by care only. The shell could draw them from a list of Tools, as it does menus.

**Applied:** in the fifty-seventh review, more simply: an editor puts plain buttons in its Toolbar, and the shell's style draws them. The three styles are gone.

## Checked and kept (fifty-fifth review)

| Pair | Why they stay |
|---|---|
| `scene3d.place` vs `data.set` | A drag can change the place and rotation of several objects, as one step with its own name. |
| Move, Rotate, Scale vs one set of handles for all | Three at once hide a small object, and are easy to miss. |
| `shapes.move` vs `scene3d.place` | One adds a distance to flat shapes, the other says where objects are. Their Documents differ. |




# Fifty-sixth review: opening model files (2026-12-23)

## 193. Files to look at (applied)
**Found:** the shell opened files as text or as Documents, and nothing else. Naming model files there would have been special to one Plugin.

**Applied:** a format in a Plugin's manifest can say `opens`. The shell reads such a file with the same code as an import, so a Plugin for pictures or sound needs no more than that word.

## Checked and kept (fifty-sixth review)

| Pair | Why they stay |
|---|---|
| Opening a file to look at vs importing it | The same code reads both. An import is a change the user made: it is an Undo step and is saved. Looking is neither. |
| `opens` of a kind vs `opens` of a format | Both say which files a double-click opens. A kind's file is the Document itself and is saved in place; a format's file is only read. |
| Its own copy of the model once saved vs the file where it is | A scene keeps working when the file is changed or moved, as with an import. |


# Fifty-seventh review: what was open (2026-12-23)

Items 101, 151 and 192 were still open, and are applied. The new parts:

## 194. Show in an editor of one type (applied)
**Found:** the button that goes from a mistake in Data to its line needs a Text Editor, and opens one if there is none. That could have been the Data Visualizer's own code.

**Applied:** the Command `data.show` takes the type of editor, for any Document and any editor.

## 195. The caret selects, in every plain kind (applied)
**Found:** only Data has values in its text now.

**Applied:** it is `itemAt` of a Document kind, the other way round of `place`, so the Text Editor knows nothing of Data.

## 196. Settings beside a dropped file (applied)
**Found:** the settings file of dropped Data could have been read by its format.

**Applied:** the shell reads it for every plain kind, with the code that opens a Project.

## Checked and kept (fifty-seventh review)

| Pair | Why they stay |
|---|---|
| Close vs Delete | One leaves the file and the other does not. |
| Don't Delete vs Undo | Undo also takes back everything done since. |
| Close Document vs New Project | One Document, or all of them and the folder. |
| Dropping a data file vs opening it from the folder | One makes a copy, the other edits the file itself, as with `.txt`. |
| 121, 128, 108 and 112 | New features, or waiting for one. 186 and 190 wait for another editor to need them. |


# Fifty-eighth review: the Plot (2026-12-24)

The Data Visualizer has one more Representation: Records as dots, by two of their numbers.

## 197. Several fields in one Operation (applied)
**Found:** dragging a dot changes two numbers. That could have been an Operation of the Plot's own, or two Undo steps.

**Applied:** the Operation `update` sets any fields of any Record or Mapping, in each language. It knows nothing of plots, so any editor, Plugin or script can use it.

## 198. The Plot is the Table, drawn differently (applied)
**Found:** a Plot could have had a fit test, a collection picker, tools and a right-click menu of its own.

**Applied:** it takes the Table's candidates with two number fields or more, and uses the Table's picker, Insert, Delete, menu and Selection. Only its drawing is new. Nothing in it is about one kind of data: any Records with numbers fit.

## Checked and kept (fifty-eighth review)

| Pair | Why they stay |
|---|---|
| Plot vs Table | Both show the same Records. One is for reading and typing values, the other for comparing them. |
| Plot vs a charting editor | A dot is a Record, which can be changed there. A chart of totals shows numbers that nobody can drag. [DATA-VISUALIZER.md](DATA-VISUALIZER.md) had put every chart outside; it now puts only those outside. |
| Colour by vs the Graph's colours | Both take the same palette and the colours chosen for a group. The Graph's grouping is stored beside the file, as it is part of a graph's set-up; the Plot's belongs to the Area, as it is a way of looking. |
| `update` vs `set` | `set` changes one value anywhere, also in a list. `update` changes named fields. |


# Fifty-ninth review: 3D for other Plugins (2026-12-24)

A Plugin can show its own data in 3D (`ctx.view3d`), drawn by the code of the 3D Viewer.

## 199. The app draws, the Plugin says what is where (applied)
**Found:** a Plugin for watching simulations needed hundreds of moving models. It could have carried a 3D engine of its own, or the 3D Viewer could have learned to play simulations.

**Applied:** the API has a picture with crowds and lines in it, and knows nothing of simulations, units or time. A map, a graph in space or a plot of three numbers can use the same. The 3D Viewer stays a viewer.

## 200. A model is described once (applied)
**Found:** what a crowd looks like could have had its own way to name a file, its clips and how they blend.

**Applied:** it takes an object of a 3D Scene as the Document holds it. So a model is set up in the 3D Viewer and Properties, with the same layers and formulas, and a Plugin only gives the values.

## 201. Materials and light in one place (applied)
**Found:** the new picture needed the viewer's code for reading materials, for sharing them and for the light of the room.

**Applied:** it moved out of the viewer's stage into `models.ts`, which both use. A Plugin says which material takes the colour of each one, by name, so any model file will do.

## Checked and kept (fifty-ninth review)

| Pair | Why they stay |
|---|---|
| `view.ts` vs the viewer's `stage.ts` | One draws many things that look alike, for a Plugin. The other has a few objects of a Document, with handles, names and shape keys. They share the rig, the materials and the light. |
| `shape` vs `mesh` vs `object` | A quick shape, a shape that is made by code, and a model that someone set up. |
| `lines` vs thin boxes in a crowd | Lines are as thin from near as from far. |


# Sixtieth review: opening without an editor, and reading (2026-12-28)

A Document opens also when no editor for it is on screen, and the Text Editor has a view for reading only.

## 202. An editor says what it can show (applied)
**Found:** the app only learned what an editor takes once it had been on screen. Opening one for a file could have been a list in the app: this ending, that editor.

**Applied:** `shows` in the manifest, for any editor of any Plugin, with `*` for one that shows every plain Document as its text. The app, the Outliner's menu (**Open in …**) and `data.kinds()` read the same. A kind that a Plugin adds opens like the app's own.

## 203. The editor made for a kind comes first (applied)
**Found:** with a Text Editor on screen, a data file opened there as text, since that one could show it. So what a double-click did depended on what was open.

**Applied:** one rule for the order, used everywhere: made for the kind, then of the same Plugin, then those that show its text. The others are in the right-click menu.

## 204. Where something opens is one choice (applied)
**Found:** the largest Area, a split, a Workspace and a window could each have been a Command or a setting of the Outliner.

**Applied:** one preference, **Open Documents In**, for everything that shows a Document: the Outliner, links in text, Import, dropped files and Plugins. The largest Area is the default, as it needs nothing set up. A split uses the minimum sizes that editors already give.

## 205. Reading is a view, not another editor (applied)
**Found:** Preview could have been a viewer of its own, or a lock on the Document.

**Applied:** it is the third view of the Text Editor, drawn by the same code as Formatted, so nothing looks different and Find, links and pictures are the same. It belongs to the Area: another Area can edit the same text beside it. A plain `.md` file has it too.

## Checked and kept (sixtieth review)

| Pair | Why they stay |
|---|---|
| **Open in …** vs **Open as …** | The first picks the editor and the Document stays what it is. The second reads the file as another kind, such as a model as text. |
| Preview vs Print | One is on screen, with links. The other has pages. |
| Open Documents In vs View › a Workspace | One is where a Document goes by itself, the other where someone goes. |

# Sixty-first review: Markdown files, and which editor opens what (2026-12-28)

A Rich Text is saved as Markdown, and Preferences says which editor opens files with which ending.

## 206. Two forms of one thing (applied)
**Found:** Rich Text was a file of the app's own beside Markdown, which says the same and which every other program reads. The Text Editor had two ways to show Markdown: one for Rich Text, and one for a Text whose name ended in `.md`.

**Applied:** one kind, whose file is Markdown. The old kind stays readable. "This kind is no longer made" is one word in any manifest (`retired`), not an exception for this one.

## 207. The text is the data (applied)
**Found:** the reading of the file could have been stored beside it, and the two kept the same.

**Applied:** only the text is stored, as for a Text and for Data. Undo, Save, other programs' changes and the crash copy work as for any Plain file, without code of their own. Properties, the Outliner and the Commands read the text and give text back.

## 208. The defaults come from the Plugins (applied)
**Found:** the list of endings could have been written into the app, or kept as one list that the user edits.

**Applied:** a manifest says what a Plugin opens, as before. The app stores only what the user changed, so a Plugin that is added later still brings its own. There is one rule for the order: the user's choice, then the longest ending, then `*`.

## 209. Tables in text and tables of data (kept apart)
**Found:** the Data Visualizer has a Table too, and the Grid editor is to come.

**Kept:** a table in a text holds words and is read with them. Data has types and names. A Grid inside a text, if it comes, is another kind of block.

## Checked and kept (sixty-first review)

| Pair | Why they stay |
|---|---|
| File Types vs **Open in …** | One is for every file with that ending, from now on. The other is for this file, now. |
| File Types vs **Open Documents In** | One says which editor, the other where on the screen. |
| Text vs Rich Text | A `.txt` or a script is not Markdown: a `#` in it is only a sign. |
| **Make It a Markdown File** vs Export as Markdown | The first changes the Document's own file. The second writes a copy with the pictures inside. |

# Sixty-second review: the Data Visualizer on the files of other Plugins (2026-12-28)

It was asked for by a Plugin that makes strategy games, whose rules are JSON files with comments.

## 210. No editor for one Plugin's files (applied)
**Found:** a Plugin with a file of data had to bring an editor for it, or be content with text.

**Applied:** an editor can say that it reads an ending, of any Plugin's kind. Nothing in the Data Visualizer knows which Plugin it is, and the Plugin does nothing for it. The two that say where Items stand in the text (`place`, `itemAt`) were there for the Text Editor.

## 211. Between "made for it" and "shows any text" (applied)
**Found:** which editor goes first had two levels, and an exception where only text is to be seen.

**Applied:** three: made for the kind, reads such files, shows the text. The same order counts for a double-click, the right-click menu, File Types and the editor that takes an Area over.

## 212. Comments are not a feature of a language (applied)
**Found:** comments were kept in Python and JavaScript and were a mistake in JSON.

**Applied:** one rule for the three.

## 213. A clipboard for what the kind does not know (applied)
**Found:** Ctrl+X on one number would have cut the whole unit it is in, because the clipboard asks the kind.

**Applied:** the editor worked in may have a `clipboard` of its own, as it may have a `find`. The keys, menus and Undo steps stay the host's.

## 214. Open and show (applied)
**Found:** `project.openFile` always showed the file, also when a Plugin only wanted to read or change it. `data.new` had a way not to.

**Applied:** `show: false` for both.

## Checked and kept (sixty-second review)

| Pair | Why they stay |
|---|---|
| A Plugin's kind vs Data | The kind has the checks and the fields with names and units. Data has only values. |
| The Data Visualizer's fields vs the Plugin's in Properties | For such a file only the Plugin's show: they know more. |
| Table in the Data Visualizer vs the Grid editor to come | One is for records in a file of data, the other for sheets. |

# Sixty-third review: the Image Editor (2026-12-28)

What a small editor for pictures added, and whether each part is for one thing or for all.

## 215. A map editor and a picture editor (applied)
**Found:** a game's Plugin had its own brush, fill and symmetry, for a grid of letters. Pictures need the same, for a grid of colours.

**Applied:** one editor for both. A kind hands over a **Picture**: layers of cells, which are colours or named values. The tools know only cells.

## 216. The Image kind is not special (applied)
**Found:** the Image Editor could have read its own Documents directly.

**Applied:** it asks `ctx.data.picture` for them as well, so what works for a PNG works for any kind.

## 217. Who decides what may be painted (applied)
**Found:** a map does not allow water under a building. The editor cannot know that.

**Applied:** `paint` of the kind puts the cells back by its own rules, leaves out what does not go, or refuses with a reason. The editor shows what came of it.

## 218. Binary files (applied)
**Found:** a plain file had to be text, and a model in 3D is an attachment.

**Applied:** a plain kind with a `file` turns bytes into text and back. Opening, saving, undoing, moving and "changed by another program" are the same as for other plain files.

## 219. "Which editor can show this" had grown a third way (applied)
**Found:** an editor shows a kind, an ending, or any text. Now also anything with pictures.

**Applied:** `:pictures` in the same list, in the same order of preference, after what is made for the kind or its ending.

## 220. Values from another file (applied)
**Found:** the kinds of ground a map can have are defined in other files, so a picture can be out of date while its Document is not.

**Applied:** `version` of the kind says what else it goes by. The host asks again when that is another.

## 221. A piece across layers and Documents (applied)
**Found:** copying from a map to a PNG, or from a photo to a map, are the same question: which value is most like this one.

**Applied:** a value goes by its name if the layer has it, and else by its nearest colour. That is also how a grey picture becomes hills.

## 222. Mirror for strokes only (applied)
**Found:** what was pasted, moved or deleted did not reach the other side.

**Applied:** it does, turned round.

## Checked and kept (sixty-third review)

| Pair | Why they stay |
|---|---|
| Image vs Drawing | One is dots, the other shapes that stay shapes. The Canvas editor to come has both. |
| Image vs a picture in a Rich Text | That one is an attachment, shown and never painted. |
| Mirror here vs Symmetry in a game's own map editor | That one also places bases and units, which are no cells. |
| Eraser vs the empty colour | The same result; the Eraser needs no choice of colour first. |
