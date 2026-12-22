# Graph Representation

Status: draft v0.4 (2026-12-06). Terms in **bold** are in [GLOSSARY.md](../GLOSSARY.md#data-visualizer).
This doc is part of the [Data Visualizer spec](DATA-VISUALIZER.md).

- Interactive prototype: the Data Visualizer, [`prototypes/data-visualizer/index.html?example=creatures&rep=graph`](../prototypes/data-visualizer/index.html?example=creatures&rep=graph). Choose an example from the header, or use `?example=skills|courses|orders`. The old `prototypes/graph-view` page now redirects there.
- The Graph is one **Representation** of the Data Visualizer, not a separate editor. It draws and takes gestures; the Data Visualizer owns the data, Selection, Undo steps, Replay and the Code echo.
- Labelled mockups: [DESIGN.md §15–20](DESIGN.md#15--graph-representation)

## 1. What it is for

The Graph Representation shows and edits **any set of records that connect to each other**. Some examples:

| Domain | Nodes | Connections | Tiers | Progress |
|---|---|---|---|---|
| Creature evolutions | creatures | evolve / revert / shift | stage | owned |
| RPG skill tree | skills | unlocks / refunds / swaps | tier | learned |
| Course planning | courses | prerequisites | year | completed |
| Order lifecycle | states | transitions | *derived* | — |
| Also | quests, tech trees, recipes, dialogue, build pipelines, org charts, job dependencies… | | | |

The engine contains **no domain knowledge**. Everything specific to a domain lives in a **Graph schema** saved alongside the data. The prototype runs all four domains above on identical code.

## 2. The Graph schema

```jsonc
"schema": {
  "bind": {                       // where the graph lives in the data, in the data's own names
    "nodes": "courses",           //   a Mapping of Records keyed by id, or a Sequence of Records…
    "key": null,                  //   …keyed by this field ("id", "key", "slug", "code" or "name") when nodes is a Sequence
    "connections": "prerequisites", // a Sequence of Records
    "from": "before", "to": "after" // the two fields that hold node ids
  },
  "node": {
    "noun": "course",             // used in every message: "Add course", "3 courses reachable"
    "label": "title",             // field shown on the box
    "tier": "year",               // field that sets the vertical position, or null to derive it
    "tierLabel": "Year", "tierNames": { "4": "Year 4 · Final" },
    "group": "dept",              // field that sets the colour (a value or a list of values)
    "colors": { "CS": "#6aa5ff" },
    "subtitle": "{code} · {credits} cr"
  },
  "relations": { "forward": "leads to", "backward": "feeds back into", "lateral": "pairs with" },
  "progress": { "bind": "completed", "label": "Completed", "view": "Student view" },  // or null
  "qualities": [                  // typed Qualities on every connection
    { "key": "grade", "label": "Min grade", "type": "choice", "options": ["C", "B", "A"], "prefix": "grade ≥ ",
      "perWay": true },           //   per way: stored in `when` / `whenBack`, shown on the label
    { "key": "recommended", "label": "Recommended only", "type": "bool", "default": false, "encode": "dash" },
    { "key": "concurrent",  "label": "May take together", "type": "bool", "default": false, "encode": "badge", "badge": "concurrent" }
  ]
}
```

| Part | Purpose |
|---|---|
| `bind` | Reads existing data without renaming anything: `from`/`to`, `before`/`after` and `source`/`target` all work. Nodes can be a Mapping, or a Sequence keyed by one of their fields (`bind.key`). Edits write back in the same names. |
| `node` | Says which field is the label, the **Tier**, the colour group and the subtitle, and gives the vocabulary for UI text. |
| `relations` | Words for the three derived **Relations**. The geometry is the same in every domain; only the words change. `colors` (`forward`, `backward`, `lateral`) holds the line colours that were picked; one that is not there is automatic. |
| `progress` | Which Binding holds Progress: `bind` names a **Set** of node keys in the data (owned, learned, completed). Progress is therefore ordinary data: it is a Card, saved with everything else, and marking a node is a Set `add` / `discard` Operation. It drives **Requirements**, the progress view and the Reachable set. `null` turns all of that off (for example, for state machines). |
| `qualities` | Every property of a connection. Types: `number`, `percent`, `text`, `bool`, `choice`. A Quality is either **per way** (`perWay: true`: each direction of a two-way connection has its own value, stored in `when` / `whenBack`, unset means "any", shown as label text with an optional `prefix` / `suffix`; for example level, grade, event, guard) or one value for the whole connection, with a `default` and an **encoding** (below). The editor builds its fields from this list. Users can add Qualities from the editor, per way or not; they are written into the schema. Schemas that still have a separate `conditions` list are read as per-way Qualities. |

### Quality encodings
| `encode` | Drawn as | Typical use |
|---|---|---|
| `opacity` | A fainter line for a lower value, plus a % badge (for `percent` Qualities) | chance, confidence, weight |
| `dash` | A dash-dot line when the value isn't the default, plus a badge with the value | temporary, recommended only, automatic, exclusive |
| `dots` | A dotted line and an eye-off badge. With `hideInProgressView`, the connection is hidden from the progress view. | secret, hidden until found, internal |
| `badge` | A small badge on the label (`{v}` templates, such as `{v}g` or `⏱ {v}`) | cost, actor, timeout, once |
| `none` | Shown only in the editor, the table and the stored data | notes, ids, bookkeeping |

The legend, in a strip along the bottom of the graph, is generated from these declarations, so each domain gets its own legend.

## 3. How to store the data

**One Mapping of node Records (or a Sequence keyed by an `id` field) + one flat list of connection Records + a Set for Progress + the schema.** Everything else is derived.

```jsonc
{ "schema": { ... },
  "states": { "cart": { "name": "Cart", "phase": "purchase" }, "paid": { ... } },
  "transitions": [
    { "id": "t1", "source": "cart", "target": "checkout", "direction": "two-way",
      "when": { "event": "checkout" }, "whenBack": { "event": "edit cart" } },
    { "id": "t3", "source": "checkout", "target": "failed", "when": { "event": "pay", "guard": "declined" },
      "actor": "system", "automatic": true }
  ] }
```

**Structural fields** on every connection (reserved names):

| Field | Meaning |
|---|---|
| `id` | Stable identity, used by animation, undo and references |
| *from*, *to* | Node ids; the field names come from `bind` |
| `direction` | `one-way` or `two-way`. Two-way is **one record**, never two. |
| `when` / `whenBack` | The **per-way Qualities** for each way |
| `requires` | Node ids that must be in **Progress** (only when `progress` is set) |
| *Qualities* | One field per declared Quality that isn't per way. Default values are left out when saving. |

**Derived, never stored:** the **Relation** (forward, backward or sideways), the **Span**, the Tiers when there is no tier field, the layout, adjacency, the Reachable set and "what does X unlock". Storing any of these would let it drift from the data it comes from.

### Rules (validated live)
| Rule | Severity |
|---|---|
| *from*, *to* and `requires` must name existing nodes | error |
| No self-connections | rejected on input |
| At most one record per pair; a one-way A → B plus B → A can become **one two-way** record | error or one-click Merge |
| A node can't be reached from the first tier | warning |
| A requirement can never be met | warning |
| A `percent` Quality at 0 % | warning |
| A Quality key may not use a reserved field name | rejected on input |

Cycles are allowed everywhere. Traversal keeps a visited set.

### Alternatives considered
| Shape | Verdict |
|---|---|
| Nested tree | ✗ Can't hold convergence, cycles or cross-links, and duplicates nodes. The Tree view counts the repeats. |
| Domain-specific code per use case | ✗ Every new domain would need new code. A schema is data the user edits. |
| A stored `kind` per connection | ✗ It duplicates the Tiers, and goes wrong when a node moves. |
| Free-form tags instead of Qualities | ✗ Tags can't carry values or be validated, and have no encoding. |
| Two records per two-way link | ✗ The two halves can drift apart. |

## 4. How to show it

| Representation | Best for |
|---|---|
| **Graph** (default) | Seeing the whole system: Tiers as bands, connections as styled arrows |
| **Matrix** | Auditing completeness and symmetry (⇄ in mirrored cells) |
| **Tree** (from a node) | Explaining one path; repeats are marked ↺ |
| **Table** *(generic)* | Bulk editing the connection Records (or the nodes): one row per Record, one column per field |

Graph, Matrix and Tree come from this spec. Table is the Data Visualizer's generic Representation: it works on any data, so it is not a graph feature. The data as code is the Document's file, shown by the Text Editor ([DATA-VISUALIZER.md §4.1](DATA-VISUALIZER.md#41-data-as-code)). All of them are in the one **Representation menu** in the Data Visualizer header, which lists only those that fit the data. When `progress` is set, the header also shows **Designer view** or the schema's progress view (Player, Student…).

### Graph encoding
| Channel | Encodes |
|---|---|
| Vertical band | Tier (from the tier field, or derived) |
| Colour of box | The node's group value |
| Colour of line | Relation: grey forward (the Theme's dim text), teal backward, purple sideways, unless the graph has its own (`relations.colors`). Arrowheads, labels, the legend, Matrix cells and Tree links take their tint from the same colour. What is selected, reachable or locked is drawn over it |
| Arrowheads | Direction: one-way or two-way |
| Dash / dots / opacity / badges | Quality encodings (§2) |
| State colours | Blue reachable · soft blue leads here · red locked (progress view) |

### Layout
1. **Tiers**: a node that stores a number in the `node.tier` field sits in that tier. Every other node's tier is derived: a depth-first search finds back edges (connections that close a cycle) and sets them aside, then longest-path layering places every node one tier below its deepest predecessor, with stored tiers held where they are. A band whose nodes are all derived is marked *derived*.
2. **Order within a tier**: barycenter sweeps over all connections, weighted by 1/span, with sideways partners at 0.6.
3. **Routing**: connections that skip tiers are splines through the gaps between nodes in every tier they cross. Their labels sit in the open band after the first tier, never on a node.

### Interactions and animation
These work the same in every domain; the wording comes from the schema.

| Action | Result |
|---|---|
| Drag from a node's output (the connector below it) onto another node | Adds a connection from it to that node, with a default value for the first per-way Quality. The Notification names the derived Relation in the domain's words ("Leads to", "Returns to"). Dropping onto the reverse of a one-way connection makes it two-way. The connectors show when the pointer is over a node, and on every node while connecting |
| Drag from a node's input (the connector above it) onto another node | The same, the other way: a connection from that node to this one |
| Drag a node onto another Tier band | Moves it there: the Tier is stored in the node's record (one Operation; the Item panel's Tier select does the same from the keyboard). While dragging, the band it would land in is marked, and one more band below the last offers a new Tier; Esc cancels. When the Tiers were all derived, the schema first gains a `tier` field (or the first free `tierN`) and only the moved node gets it; the rest stay derived. Dropping in its own Tier puts it back |
| Select a connection | Opens an editor built from the schema: direction (with flip), then every Quality: per-way ones once for each direction, the rest with their encoding tag; Requirements, and the same panel of Qualities as when nothing is selected |
| Select nothing | Properties shows everything in the schema that is about the look, and edits it: **Colours** (the colour field, and a swatch for each group and each Relation, with Reset for the automatic one), **Words** (noun, subtitle, Tier word and names, the Relations, Progress) and **Qualities of a connection** (add, edit, reorder, remove). Each is one Undo step of `dataviz.graph`, whose `change.look` lists the places that are different. An empty field is the automatic word. Renaming an option, or changing the usual value, keeps what each connection says. Removing a Quality leaves its values in the data. The rules are in `look.ts` |
| Select a node | The host's Item panel is titled with the node's name and gains the Graph's rows (the group, with its colour and the groups there are to choose from, a Tier select that moves it and says when its Tier is derived, Progress, what it can reach). The Graph adds Connects to, Comes from and what it unlocks; the host adds Stored as, Code, the Collection's facts and Step through. All of it shows in Properties, one contract for every Representation: [DATA-VISUALIZER.md §7](DATA-VISUALIZER.md#7-understanding-features) |
| Right-click a node | Add a Connected Node, the colour of each of its groups, Delete |
| Right-click a connection | The colour of its Relation, Delete |
| Double-click a node | Adds it to, or discards it from, the Progress Set (when the schema has one) |
| Tools | Insert on empty space adds a node in the Tier band that was clicked; Insert on a node adds a node one Tier on, connected from it; Delete removes the clicked node or connection. In the Matrix, Insert on an empty cell connects its row to its column. Each is one Operation |
| Step through, from a node | The host's one Step through panel lists breadth-first and depth-first Step-through, from the shared engine ([PLAN.md §7.7](PLAN.md#77-step-through-engine)); in the Progress view, locked connections are shown as blocked |

## 5. Using it with real data: suggestion and editing

The Data Visualizer finds graph-shaped data by itself, in any Data source. This is implemented in [`prototypes/data-visualizer`](../prototypes/data-visualizer/index.html); try the **Graph** examples. Detection is the Graph's **fit test**: every Representation has one (see [DATA-VISUALIZER.md §Representations](DATA-VISUALIZER.md#representations)), and the best fit is suggested in a banner.

**1. Detect.** A pair of Bindings is graph-shaped when:
- one holds the nodes: a **Mapping** with at least two entries, all of them Records (dicts or typed Records), or a **Sequence** of at least two Records with a field whose values are unique strings (preferring `id`, `key`, `slug`, `code`, `name`), and
- the other is a **Sequence** of Records in which **two fields hold node keys** in at least 80 % of the records.

The pair of fields becomes `from`/`to`. Common pairs are recognised first (`from/to`, `source/target`, `before/after`, `parent/child`, `src/dst`, `start/end`); otherwise the first two matching fields are used. When a match is found, a suggestion banner appears above the Cards, and Graph, Matrix and Tree appear in the Representation menu. The banner can be dismissed (×).

**2. Infer a Graph schema** from the values the fields actually hold:

| Schema part | Guess |
|---|---|
| `node.label` | First text field, preferring `name`, `title` or `label` |
| `node.tier` | A small-integer field (0–20) with at least two distinct values, preferring `stage`, `tier`, `level`, `year`, `step` or `rank`. Otherwise tiers are derived. |
| `node.group` | A text field with repeated values or a list of text, preferring `group`, `type`, `category`, `element(s)`, `dept`, `branch` or `phase` |
| `node.noun` | The singular of the nodes Binding's name, without a number at its end (`courses` → course, `categories` → category, `nodes2` → node) |
| `qualities` (per way) | Every key found inside `when` / `whenBack`, typed as number, choice (a few repeated values) or text |
| `qualities` | Every other field on the connection records: yes/no → `bool` badge; numbers all in 0–1 with fractions → `percent` with opacity; other numbers → `number` badge; strings present on every record with a few repeated values → `choice` badge; other strings → `text` badge; lists and objects → kept, not drawn |
| `progress.bind` | A Set (or list) Binding whose values are all node keys, such as `completed`. If none exists but records have a `requires` field, a new empty Set `reached` is proposed. |

**3. Confirm.** A setup panel shows the proposal: the Bindings, from/to, label, tier (or derived), colour field, the Progress Set, and the names of the Qualities that were found. Words and looks are changed afterwards, in Properties. Every guess can be changed, and the summary updates live. **Open as Graph** saves the confirmed schema with the data (in the file beside it, `.view.json`). Saving is itself an Operation ("show ‹connections› as a graph", creating the Progress Set if it is new), so it can be undone, and reopening skips the panel. **Set Up…** in Graph mode reopens it; what Properties has changed stays. Deleting either Binding (`del`) deletes its schema in the same step.

**Fields the schema does not name** stay as they are in each record, and are offered as names when a Quality is added.

**Starting from nothing.** The toolbar's **New collection › Graph** makes a small graph to build on: `nodes` (three Records keyed by `id`, with a `name`) and `edges` (two `from`/`to` Records), as one Operation (`dataviz.new` with `vars`). The schema is inferred as above and saved without the setup panel, since there is nothing in it to correct, and the Area switches to Graph, where the Insert tool adds nodes and connections. A second one is `nodes2` + `edges2`.

**4. Every gesture is an Operation.** The Graph view draws and takes gestures; it does not keep its own copy of the data. After each gesture it hands the host a snapshot, and the host compares it with the Bindings and records the difference as ordinary Operations, in one Undo step with one Code echo, in the current Notation. The gesture itself is one Command, `dataviz.graph`, whose arguments are only what changed, so it shows in the Undo History and can run again:

| Gesture | Operation |
|---|---|
| Add a connection | `prerequisites.append({...})` |
| Change a Quality (per way or not) or the direction | `evolutions[3]['chance'] = 0.5` (a field `set`) |
| Delete a connection | `del evolutions[6]` |
| Delete a node | `del creatures['ashwing']`, plus removing its connections (highest index first) and clearing it from `requires` |
| Add a node | `states.append({...})` or `skills['new'] = {...}` |
| Mark Progress | `owned.add('mossling')` / `owned.discard(...)` |

So undo, redo, Replay, Rejected operations and the shared Selection work the same in every Representation, and switching back to Cards needs no write-back step. Records keep their shape:
- Node keys keep their identity.
- Typed Records stay typed (`Creature`, `Connection`). A typed Record that gains or loses a field is replaced as a whole.
- A field is written only if the record had it, or if it now differs from its default. `id` fields are added only when the dataset already uses them, and new ids follow the dataset's pattern (`e25`, `t12`).

Known limit: a Set inside a node Record comes back as a list if that field is edited from the graph.

## 6. Worked examples (in the prototype)

| Example | Shows off |
|---|---|
| **Creature evolutions** | Every Relation, including skips forward and backward; two-way shifts with different per-way values each way; `percent`, `dash`, `dots` and `badge` encodings; cross-branch Requirements; typed `Creature` Records |
| **RPG skill tree** | An exclusive-choice `dash` Quality; a gold-cost badge; a hidden link; a refund connection back from Tier IV to Tier I |
| **Course prerequisites** | **No schema**: everything is inferred. Custom `bind` names (`before`/`after`); grade and term as per-way Qualities; concurrent, recommended and waivable as badges; an existing `completed` Set found as Progress |
| **Order status** | **Nodes are a list** of Records keyed by `id`. **No tier field**: steps are derived. `progress: null`. Transitions carry event and guard per way, plus actor, automatic and timeout Qualities. |

## 7. Open questions

1. Should custom Qualities be able to choose a **colour** encoding as well? There is only one colour channel per line, and it currently shows the Relation.
2. Do Requirements need **AND / OR** logic? If so, `requires` becomes a small expression tree.
3. Should one connection be able to join **several nodes at once** (fusion, joins in a pipeline)? That makes the graph a hypergraph.
4. Large graphs (more than 150 nodes) need **grouping by `node.group`**, with collapsible clusters within each Tier.
