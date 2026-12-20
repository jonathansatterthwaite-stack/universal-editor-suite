# The Data Visualizer

The Data Visualizer draws data structures and animates every change to them. Use it to learn how lists, sets,
dictionaries and graphs behave, or to plan something that is a graph, such as a skill tree or a set of course
prerequisites.

![The Data Visualizer showing a list, a dictionary, a set, a tuple and a linked list](images/data.png)

## Make a collection

1. Click **New Data** if no Document is open.
2. Click **New collection**, the last tool on the left.
3. Pick a kind. Each one starts with a few values.

| Kind | What it is |
|---|---|
| **list** | Values in order. Duplicates are allowed. |
| **tuple** | Values in order that can't be changed |
| **set** | Values with no order and no duplicates |
| **dict** | Keys, each with a value |
| **Item** | A record: named fields that stay the same |
| **LinkedList** | Nodes, each pointing to the next |
| **Graph** | Nodes joined by connections (see below) |

## Change it

| To | Do this |
|---|---|
| **Edit a value** | Double-click it, type, and press Enter. Esc cancels. With a value selected, Enter edits it and the arrow keys go to the next one. |
| **Add a value** | Click **+** on the card. It adds a sample value, which you can then edit. |
| **Add one somewhere else** | Pick the **Insert** tool and click the item to add next to. |
| **Reorder a list** | Drag its items. |
| **Remove a value** | Click it and press Delete, or use the **Delete** tool. |
| **Remove the whole collection** | Click the **bin** on the card. |

Right-clicking a value, a card, or a node in a graph also shows what you can do with it.

You can type values inside values, such as `[1, 2]` or `{'hp': 9}`. Nested values fold with **▸**, and **⤢** opens one as
a card of its own.

Some changes are refused on purpose. A tuple shakes if you try to edit it, and a set will not take the same value twice.
The app tells you why.

## Do more from Properties

Select a collection, and [Properties](editors.md#properties) shows:

- **Code**: the code for what you just did, in Python or JavaScript. Choose the language in the header.
- **Cost**: how fast each operation is, such as O(1) or O(n)
- **Operations**: append, insert, remove, sort, reverse, and more
- **Step through**: watch an algorithm work

### Watch an algorithm

1. Select a list.
2. In Properties, under **Step through**, pick a sort or a search. A search looks for the **Value** typed under
   Operations.
3. Click **Run step by step**.

![Stepping through a sort](images/steps.png)

A bar at the bottom explains each step. **Space** pauses, **→** goes one step on, and **Esc** stops and puts the list
back. The speed menu in the header, from ¼× to 4×, makes every animation slower or faster.

If nothing moves, check the **Motion** button in the header. It says **Motion off** when animations are turned off, either
by you or by your computer's own setting.

## See the same data another way

The buttons in the header switch how the Document is drawn. You see only the ones that fit your data.

| View | Good for |
|---|---|
| **Cards** | Seeing and editing each collection |
| **Table** | Several records with the same fields, one per row |
| **Graph** | How things connect |
| **Matrix** | Every possible connection, as a grid |
| **Tree** | All the paths from one node |
| **Code** | The data as Python or JavaScript |

## Graphs

![A graph of courses and what each one needs](images/graph.png)

**Start from nothing:** choose **New collection › Graph**. You get three nodes with two connections.

**Start from your data:** if a collection of records and a list of links between them look like a graph, a banner offers
**Show as Graph**. Check what the app worked out, then click **Open as Graph**. **Schema…** in the header opens these
settings again.

| To | Do this |
|---|---|
| **Connect two nodes** | Point at a node, then drag from the connector below it onto another node. Dragging from the one above it makes a connection the other way. |
| **Add a node** | Pick the **Insert** tool and click an empty space, or click a node to add one connected from it. |
| **Move a node to another level** | Drag it there. Below the last level, it makes a new one. |
| **Edit a node or connection** | Click it and use Properties. |
| **Delete one** | Click it and press Delete. |

If your data marks what has been reached or completed, double-clicking a node marks it or takes the mark off. **Progress view** in
the header then shows what is open and what is still locked.
