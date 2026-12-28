# Data Visualizer — Design Spec

Status: draft v0.2 (2026-12-06). Terms in **bold** are defined in [GLOSSARY.md](../GLOSSARY.md#data-visualizer).

The Data Visualizer is an **Editor type**, shipped as the built-in plugin `core.data-visualizer`. It draws data structures as **Cards** and animates every change, so users can manage, edit and *understand* sequences, tuples, sets, mappings, records and linked lists.

- Prototype you can click through: [`prototypes/data-visualizer/index.html`](../prototypes/data-visualizer/index.html)
- Labelled mockups: [DESIGN.md §12–21](DESIGN.md#12--data-visualizer)

## 1. Goals

1. **See the shape of data.** Each Collection kind gets a Representation that shows its rules. A Sequence is a row of indexed cells. A Set is an unordered cluster of chips. A Mapping is a list of key → value rows. A Tuple has hatched cells and a lock. A Linked list is nodes joined by arrows.
2. **See every change.** Every **Operation** animates from the old state to the new one. Items keep their identity, so the eye can follow them as they move, appear and disappear.
3. **Learn the rules by doing.** Operations that teach something are made visible:
   - Adding a duplicate to a Set pulses the existing chip and changes nothing.
   - Changing a Tuple is a **Rejected operation**: the Tuple shakes and the error is explained.
   - Converting a Sequence to a Set shows the duplicates merging.
   - **Step-through** sorting and searching show each comparison, with one **Step bar** for pausing, stepping and stopping.
4. **Edit directly.** Users can double-click to edit, drag to reorder and press Delete to remove. Every edit is a **Command** and an **Undo step**.
5. **Be honest about cost.** Properties gives each Collection's rules (ordered, unique, mutable, how Items are accessed) and the big-O cost of its common Operations.
6. **Speak the user's language.** The data is a file in the user's own language (Python, JSON or JavaScript), and that **Notation** gives the type names, literals and **Code echo**.

### Non-goals (v1)
- A debugger. Breakpoints and stepping through a program belong to a Live-session plugin; the visualizer only shows and changes Values.
- Charts of worked-out numbers, such as bars of totals or lines over time. Those belong in a separate charting editor. (Changed 2026-12-24: the **Plot** is in, because each of its dots *is* a Record, which can be selected and edited there as in the Table.)

## 2. How it fits the framework

| Framework concept | Data Visualizer usage |
|---|---|
| Editor type | `core.data-visualizer`, with regions **header**, **toolbar** and **main**. No sidebar or footer: an Area shows one thing (PLAN §3) |
| Header | The **Document selector** (which `dataviz.data` Document it shows; New, Duplicate, Delete and templates), Representation menu, the file's language (§4.1), the Area's **Speed**, and a **Reduced motion** shortcut (it sets the Preference, so every Area follows) |
| Toolbar | Tools: Select, Insert, Delete, and New collection (one of each Collection kind, or **Graph**: a nodes + edges pair shown as a Graph; see [GRAPH-REPRESENTATION.md §5](GRAPH-REPRESENTATION.md#5-using-it-with-real-data-suggestion-and-editing)). Tools belong to the editor; each Representation says what they mean in it (§6). A Tool with no meaning in the current Representation is greyed out |
| Main region | The Cards, laid out in a grid |
| Panels | Shown in the Properties editor, not inside the Area. The selected Item's or Collection's Fields come from the `dataviz.data` Document kind. Then this editor's **Editor panels**, one contract for every Representation (§7): Stored as, Code echo, Cost, Operations, Step through. A Representation adds a title and rows and its own panels (the Graph: Connects to, Comes from) |
| Replay | **Replay Operations**, in the Step through panel and as the `dataviz.replay` Command. The list of steps is the app's **Undo History** editor, not part of this one |
| Commands | Built. Changes: `dataviz.op` (any Operation on a Collection, `rename`, `rekey` and `place` (`{ to }`: where a Collection stands in the file) too: `target` is its Path in Python Notation, such as `bag['badges']`), `dataviz.graph` (a Graph gesture or a change to its look, as what it changed), `dataviz.language` (`{ language }`: `py`, `json` or `js`), `dataviz.new` (`{ name, value }`, or `{ vars: [{ name, value }, …] }` for several Collections as one step) and `dataviz.schema`. Example data is not part of the editor: the examples are Data templates in `plugins/example-documents` (development builds), made with `data.new { template }`. On the Selection: `dataviz.delete`, `dataviz.sort`, `dataviz.reverse`, `dataviz.convertToSet`; they run `dataviz.op`. Every button, gesture and edit goes through these, so each Undo step shows its Command call. A finished Step-through sort is `sort` with an `algorithm`. Values that JSON can't write are `{ $tuple: […] }`, `{ $set: […] }`, `{ $linked: […] }`, `{ $record: 'Type', … }` and `{ $dict: [[key, value], …] }`. A Command runs in the Data Visualizer focused last that shows its `doc`, so one must be open. Planned: `dataviz.sortStepThrough` and the rest |
| Undo | Each Operation is one Undo step in the app's history (Ctrl+Z is the app's). The **Undo History** editor lists them with every other step; the editor animates to wherever the user goes in it. A jump during a Step-through or Replay stops it first |
| Selection | The Document's Selection, shared with Properties and any other editor. Item ids are the Items' stable ids. The selected Item's Fields come from the `dataviz.data` Document kind and are drawn by the host in Properties |
| Workspace template | The host app's "Data" Workspace: Data Visualizer with the Undo History and Shapes below it, and the Outliner over Properties |

## 3. Value model

All Data sources translate their data into one **language-neutral, typed** model. Animation depends on a single rule: **every Item has a stable identity**. FLIP needs identity, not position.

```ts
type ItemId = string;                     // stable across Operations; never reused
type Scalar = { t: 'int' | 'float' | 'str' | 'bool' | 'null'; v: unknown };
type Value  = Scalar | Collection | Ref;  // Ref = Reference to a shared Value (Aliases, cycles)

interface Collection {
  id: string;
  kind: 'sequence' | 'tuple' | 'set' | 'mapping' | 'record' | 'linked';
  items: { id: ItemId; key?: Value; value: Value }[];   // key is used only by 'mapping' and 'record'
}
interface Binding { name: string; value: Value }
```

- The model never stores `list` or `Array`; it stores `sequence`. The **Notation** is the language of the Document's file (§4.1).
- **Shared Values** (Aliases) and **cycles** are drawn once, with Reference arrows from every place that refers to them. A Value is never duplicated on screen.

### 3.1 Nesting

Any Item's value can itself be a Collection, to any depth: a list of Records, each holding a list and a dict, and so on. The prototype implements all of the following (choose **Nested data** in its header).

| Concern | Design |
|---|---|
| **Drawing** | A **Nested value** is drawn *inside* its parent's slot, as a smaller block with a coloured left border in its kind's colour and its own type badge. Lists whose Items are all lists are drawn as **rows**, which gives 2-D grids. |
| **Collapsing** | Each nested block has ▾ to collapse it to a **Summary chip** (`▸ list 3`). By default, blocks deeper than 3 levels or larger than 6 Items start collapsed. Collapse state is UI state: it is saved with the Editor state, not with the data. |
| **Drill-in** | ⤢ opens a nested value as its own **Card**, headed by its **Path** (`party[0].moves`). Its Items *fly* from the parent into the new card, and its place in the parent shows a dashed "opened" chip. It is the same Value, not a copy, so edits in either place are one Operation. ↑ sends it back. |
| **Paths** | Every Item has a Path in the current Notation: `party[0].moves[1]`, `bag['badges']` (Python) or `bag.get("badges")` (JavaScript), `route.head.next.value`. Paths appear in Properties, in Code echo and in Operation labels. |
| **Operations** | Every Operation works at any depth, on the selected nested Collection. Code echo uses the full Path, for example `party[0].moves.append('Vine Whip')`. |
| **Input** | Operation inputs accept nested literals: `[1, 2]`, `(3, 4)`, `{'hp': 9}`. |
| **Rules that only nesting reveals** | Python can't put a mutable value in a Set or use one as a dict key, so the Operation is Rejected with `TypeError: unhashable type: 'list'`. JavaScript allows it and compares by reference, and the Code echo says so. A **Record** has a fixed set of fields, so adding a field is Rejected. |
| **Animation** | FLIP works across levels: each keyed element subtracts its keyed parent's movement, so a nested list sliding inside a moving card doesn't double-move. Expand, collapse, drill-in and drill-out all animate. |
| **Selection** | Clicking a nested block's header selects that nested Collection. Clicking inside selects the innermost Item. Properties shows its depth and notes that changes are visible through its parent. |
| **Moving between levels** (later) | Drag an Item from one Collection into another at any depth. That is one Operation (remove + insert) with one Code echo. |

### Turning snapshots into Operations
Some Data sources can't report Operations and can only give a new snapshot, for example when a Document is reloaded. In that case the visualizer **diffs** the two snapshots and turns the result into Operations:
- **Mappings and Records:** a keyed diff gives added, removed and changed keys.
- **Sets:** set difference gives added and removed Items.
- **Sequences:** Item ids are matched by value plus position (a Myers diff), which gives insert, remove and move.

The result is a plain Operation list, so diffed changes animate exactly like changes the user makes.

The same diff turns **gestures in other Representations** into Operations. The Graph view, for example, hands over a snapshot after each gesture, and the difference becomes `append`, field `set`, `del` and Set `add` / `discard` Operations in one Undo step ([GRAPH-REPRESENTATION.md §5](GRAPH-REPRESENTATION.md#5-using-it-with-real-data-suggestion-and-editing)). A Representation never keeps its own copy of the data.

## 4. Data sources

| Source | v1? | Reads | Writes | Notes |
|---|---|---|---|---|
| **Data Document** | ✅ | ✅ | ✅ | A Document of kind `dataviz.data`: made with New (or from a template), kept in the session, and saved as a Python, JSON or JavaScript file in the Project (§4.1). It is the learning and experimenting mode. (The prototype calls its in-memory version "Scratch".) |
| **Other files** (YAML / CSV / TOML) | Later | ✅ | ✅ | More languages for §4.1. Edits are written back as Document changes. |
| **Live session** | Phase DV5 | ✅ | optional | Provided by Plugins, one per language runtime: JavaScript in a Web Worker, Python in a sidecar process. Writing back needs the `session:write` Permission. |

A Data source declares its **capabilities** (`read`, `write`, `ops` or `snapshots`). The visualizer hides editing for read-only sources and uses diffing for snapshot-only sources.

### 4.1 Data as code

Built 2026-12-20, in place of a Code Representation that only printed the data. What the files hold is in [format.md §3](format.md); the code is `plugins/data-visualizer/src/code.ts`.

- **The text is the Document.** Its data is `{ text, lang, vars, pins, beside? }`. `text` is the file, and `vars` is what can be read in it, kept beside it so that Items keep their ids. `settle` makes the two agree whichever was changed: the kind runs it on every change, Undo and reload, so the Text Editor needs to know nothing about data, and one history covers both.
- **Read, never run.** A small reader for each language finds the collections given to a name. A value that has to be worked out is `{ $code }`: shown as its code, and refused when someone edits it.
- **A change rewrites only its value.** `rewrite` compares the old and new values, patches the text, then reads the result back. If that does not give what was asked for, the change is refused with a message.
- **Ids survive typing.** Values read again take the ids of the equal or nearest ones before, so a change typed as text animates as a gesture does, and the Selection stays.
- **The ending is the language.** The header's choice (`dataviz.language`) writes the values anew under the new name, and says what was not carried over. Renaming the file by hand does that only if there is nothing but values in it; a program keeps its text.
- **The graph's settings** are in the file beside it.
- **Comments in JSON** (`//` and `/* */`) are read past and kept, as in the other languages. Many programs write such files.

### 4.2 The files of other Plugins

Built 2026-12-28; the code is `plugins/data-visualizer/src/held.ts`. A Plugin's own kind may have a `.json`, `.py` or `.js` file as well. The Document stays of that kind, so its checks, Properties, Save and Undo are its own.

- **Only `text` is known of it.** The values are read from it as in §4.1 and kept in memory, one copy for all Areas. A change goes back into the text, and nothing else of the data is touched. If the kind refuses it, nothing changes.
- **Two Selections, one place.** The kind says where its Items stand in the text (`place`, `itemAt`). A click on a value selects the Item it is in; an Item picked elsewhere marks its value here.
- **Beside it** goes how a graph is set up, for any plain kind. Which cards are open is not kept.
- **The language stays**, since the ending belongs to the Plugin.

## 5. Representations and animations

| Kind | Default Representation | Alternatives (later) |
|---|---|---|
| Sequence | Row of indexed cells inside `[ ]` | Bar heights (for sorting), grid (2-D arrays), summary |
| Tuple | Hatched cells inside `( )`, with a lock badge | — |
| Set | Chip cluster inside a dashed `{ }` outline | Hash-bucket view (shows *why* lookups are O(1)) |
| Mapping | Key → value rows | Hash-bucket view, two-column table |
| Record | Named field rows | Like a Mapping, but fields can't be added |
| Linked list | Nodes with next-pointer arrows, from `head` to `None`/`null` | Doubly linked list, tree layout |
| Record (nested) | Field = value rows with a teal border; nested Collections drawn inside | — |
| Records that reference each other (any domain) | **Graph**, driven by a **Graph schema**: Records as boxes in **Tiers**, References as arrows. Suggested automatically. | Matrix, Tree outline. See [GRAPH-REPRESENTATION.md §5](GRAPH-REPRESENTATION.md#5-using-it-with-real-data-suggestion-and-editing) |
| Several Records with the same fields (any Collection) | Cards | **Table**: one row per Record, one column per field. **Plot**: one dot per Record, placed by two number fields |

### Representations
One **Representation menu** in the header switches how the whole Area draws the data: **Cards · Table · Plot · Graph · Matrix · Tree**. It lists only the Representations that fit the current data. Each Representation registers three things:

| Part | Purpose |
|---|---|
| **Fit test** | Looks at the Bindings and returns candidates with a confidence score (Graph 0.9; Table on a Sequence 0.6, on a Mapping 0.55). Cards always fit. |
| **Settings** | What the Representation needs to know, inferred and then confirmed. For the Graph that is the **Graph schema** and its setup panel; for the Table and the Plot it is which Binding to show (the target picker beside the menu). The Plot also has the fields of its two axes and of its colours, kept per Binding in the Area's state. |
| **Renderer** | Draws into the Area's main region, says what each Tool means in it, and may add Editor panels around the shared ones (shown in Properties). It edits only through Operations. |

The best-scoring candidate that isn't already shown is offered in a **suggestion banner** above the Cards ("party holds 2 records with the same fields…: a Table shows one row each"). The banner can be dismissed for that Binding. Selection, the Undo history, the Code echo and Notation are shared by every Representation, so switching never loses state.

The **Table** works on any Sequence or Mapping of at least two Records with a field in common. It is suggested when they share two. Double-click edits a cell (a field `set`); a missing cell adds the field to a dict, and is a Rejected operation on a typed Record; **+ Add row** appends a blank Record shaped like the others; the Insert tool adds one after the clicked row, and the Delete tool (or the Delete key) removes it.

The **Plot** draws the same Records as dots, by two of their number fields. It fits when at least two number fields are shared by two Records or more. It starts with the number fields that most Records have, and with the Graph's groups and their colours if the Graph schema has them. Colour goes with a shape, so neither is needed alone. **Trend** is a Theil–Sen line (the median of all slopes), so that an outlier shows as one and doesn't pull the line to itself. Dragging a dot is the Operation `update` (`{ values: { field: value } }`), which sets several fields in one Undo step; values snap to round numbers fine enough to reach every pixel. The code is `plot.ts`; what it works out (scales, trend, places of names) is separate from what it draws, and tested alone.

The data as code is not a Representation: it is the Document's file, which the Text Editor shows (§4.1). Selecting an Item marks its place there.

### Animation catalogue

| Operation | What moves |
|---|---|
| Insert / append | Items to the right slide over, and the new Item drops in with a slight overshoot. The closing bracket and the index labels follow. |
| Remove / pop | The Item fades and drops out, and the Items after it close the gap. |
| Set item / update key | The value flashes in the accent colour and scales up briefly. Its identity is kept, so nothing moves. |
| Move (drag) / swap / reverse / sort | Every Item glides from its old slot to its new one (FLIP). |
| Step-through sort | The two Items being compared are outlined, the Step bar's caption says "31 > 7 → swap", and swaps animate. The final count of comparisons and swaps is reported, and the sort is one Operation. Stop undoes it. |
| Step-through search | The Item being checked is outlined. Binary search also dims the half it has ruled out. The found Item gets a ring. |
| Set add, duplicate | The existing chip pulses twice. Nothing is added, and a Notification explains why. |
| Set / Mapping lookup | The matched Item is outlined, showing a single jump rather than a scan. |
| Tuple change | **Rejected:** the cell shakes and the Code echo shows the real error (`TypeError` or `TS2540`). |
| New tuple + value | Every old cell fades out and new cells fade in, showing that it is a *new* object. |
| Linked list insert / remove | Nodes slide, and the changed Reference arrows draw themselves in an amber highlight. |
| Find (walk) | Each node is visited in turn from `head`, showing why access by position is O(n). |
| Sequence → Set | Each cell flies to its chip in the new Set. When duplicates land on the same chip, it pulses. |
| Undo / redo / jump / Replay | The state animates between snapshots using the same identity-matched FLIP. Replay covers the steps the Representation on screen can draw, and runs through the Step bar, so it can be paused, stepped, sped up or finished; Stop returns to where you were. |

### Animation engine
- **FLIP** (First, Last, Invert, Play) on keyed elements uses the Web Animations API. A move is a `transform`; enter and exit use the separate `translate` and `scale` properties, so effects combine without overwriting each other.
- Removed elements become **ghost clones** in an overlay layer that animate out. The real DOM is updated at once, so state and display never disagree.
- Nested keyed elements subtract their parent's movement, which avoids double movement when a whole Card shifts.
- **Interruptible:** a new Operation measures where elements are *on screen* now, so changes in quick succession blend instead of jumping.
- **Speed** can be ¼×, ½×, 1×, 2× or 4×. It is Editor state, one value per Area: the header control, the Step bar's speed button and a hosted Representation (the Graph) all read and change the same value.
- **Reduced motion** is the app-wide Preference, defaulting to the OS setting (`prefers-reduced-motion`). The header's **Motion on/off** button is a shortcut that sets the Preference, so every Area follows it. When on, changes are instant but highlights and Notifications still appear, and a Rejected operation's shake becomes a red ring.
- The small effects (enter, exit, FLIP move, pop, pulse, flash, ring, shake, line draw), the easing curves, reduced motion and Notifications come from the framework's shared **motion kit** and **Notify** service ([PLAN.md §7.5–7.6](PLAN.md#75-notify)). The Graph Representation uses the same kit and the Data Visualizer's Notify. Only the Data Visualizer's own choreography (FLIP over keyed elements, ghosts, drill-in flights) lives here.
- **Scale budget:** above about 200 Items a Collection switches to a virtualized, windowed Representation. Above about 50 moved Items in one Operation, FLIP is replaced by a crossfade so the frame rate holds.

## 6. Editing interactions

| Input | Effect |
|---|---|
| Click | Select a Card or an Item. Properties fills with its details. |
| Double-click | Edit a value in place (Enter commits, Esc cancels). On a Tuple it is a Rejected operation. In a Set, an edit is a remove plus an add, because Set Items can't change in place. |
| Drag a Sequence cell | Reorder it. An insertion marker shows where it will land. |
| Drag a Card by its header | Moves the Collection in the file, with the same marker; near an edge the Cards scroll. The order of the Cards *is* the order in the file (`reordered` in `code.ts`). Comments right above it go along; a comment at the top of the file stays, unless the other Collections have their own. A move that would put a Collection before what it is made from, or past other code that uses it, is refused, and the Notification says what is in the way. |
| Alt+arrow keys | Moves the selected Item or Card one place |
| Delete key | Remove the selected Item. |
| Insert / Delete tools | What a Tool does depends on the Representation, and every result is an ordinary Operation:<br>**Cards:** add an Item next to the clicked one, or remove it.<br>**Table:** add a row after the clicked one, or remove it.<br>**Plot:** add a Record with the two numbers of the place clicked, or remove the clicked one.<br>**Graph:** Insert on empty space adds a node in that Tier, on a node adds a node one Tier on, connected from it; Delete removes the clicked node or connection. With Select or Insert, dragging a node moves it to another Tier, and dragging from its output or input connector onto another node connects them.<br>**Matrix:** Insert on an empty cell connects its row to its column; Delete on a filled cell removes that connection.<br>**Tree, Code:** read-only, so only Select. |
| Card `+` | Quick add (append, add, a new key, a new node, or a new tuple). |
| Card `×` | Delete the Binding. |
| Ctrl+Z / Ctrl+Y | Undo / redo, with animation. |

## 7. Understanding features

- **One set of panels for every Representation, shown in Properties.** The editor draws the shared Editor panels in the same order everywhere: Item, the Representation's own panels, Stored as, Code, Collection facts and cost, Operations (when the Representation has no edit panels of its own), Step through. The Graph, for example, titles the Item panel with the node's name, adds rows (its Tier, Progress, what it can reach), and adds Connects to, Comes from, the connection editor, Colours, Words, Qualities of a connection, and Checks. They fold as the host's Panels do.
- **Item panel:** the Item's path in the current Notation (`scores[2]`, `ages['bo']`, `route.head.next`), its value and its type.
- **Stored as:** for an Item that holds a Collection (a record, a nested list), exactly what is stored, written in the current Notation.
- **Collection facts:** whether it is ordered, whether duplicates are allowed, whether it is mutable, and how Items are accessed.
- **Cost table:** big-O costs for the kind's common Operations.
- **Code echo:** the exact code for the last Operation, including real error messages for Rejected operations. It can be copied, and a Live session can run it.
- **Step-through** panel: one panel for whatever the Representation on screen can step through. For a Sequence in Cards: insertion, selection and bubble sort; linear and binary search (on a Linked list, the walk from the head). For a node in the Graph: breadth-first and depth-first traversal. The algorithms come from the shared engine ([PLAN.md §7.7](PLAN.md#77-step-through-engine)), so adding one there adds it here.
- **Conversions:** Sequence → Set first; later Sequence → Tuple and Mapping → Sequence of pairs.

## 8. Milestones

This work runs alongside the framework phases in [PLAN.md §11](PLAN.md#11-milestones).

| Phase | Deliverable | Needs framework phase |
|---|---|---|
| **DV1 Prototype** ✅ | A standalone HTML prototype, with in-memory data, of every animation in §5 | — |
| **DV2 Editor plugin** ✅ | Port to the editor contract, plus Commands, Undo, a shared Selection and the "Data" Workspace template; its Item panel becomes a Document kind description, so the Properties editor shows the selected Item ([GENERALITY-REVIEW.md](GENERALITY-REVIEW.md) item 25) | 3 |
| **DV3 Documents** | `dataviz.data` Documents saved as Project files ✅, as Python, JSON or JavaScript (§4.1) ✅; YAML and CSV later | 4 |
| **DV4 Nesting & References** | Nested Values ✅ prototyped, drill-in ✅, Records ✅, Graph Representation ✅ prototyped; Aliases and cycles still to do | DV3 |
| **DV5 Live sessions** | The Data source plugin API, plus JavaScript (Worker) and Python (sidecar) adapters | 5 |
| **DV6 Scale** | Virtualization, a summary Representation and the animation budget | DV4 |

## 9. Open questions

1. **First Live-session language:** Python, JavaScript or both? This decides whether the sidecar-process design (PLAN.md open question 2) is needed early.
2. **Custom classes:** should user-defined classes appear as Records by default? Plugins *can* register their own Representation (fit test, settings, renderer; see §5 Representations), so a tree class could be drawn as a tree. What is still open is the plugin API shape for registering one.
3. **Teaching mode:** should there be guided lessons (Step-through scripts with narration), or is free exploration enough?
4. **Large Live sessions:** how should changes be throttled when a running program changes thousands of Items per second?
