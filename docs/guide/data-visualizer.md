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
| **Reorder a list** | Drag its items, or click one and press Alt+Up or Alt+Down. |
| **Rearrange the cards** | Drag a card by its top bar, or click it and press Alt+Up or Alt+Down. Its code moves with it in the file, along with the comments right above it. A collection that is made from another one has to stay after it. |
| **Copy a value or a collection** | Click it, press Ctrl+C, click where it should go and press Ctrl+V. Ctrl+D makes a copy right there. [More about copying](documents.md#copy-and-paste). |
| **Remove a value** | Click it and press Delete, or use the **Delete** tool. |
| **Rename a collection, a key or a field** | Double-click its name, type, and press Enter. |
| **Remove the whole collection** | Click the **bin** on the card, or click the card and press Delete. |

Right-clicking a value, a card, or a node in a graph also shows what you can do with it.

You can type values inside values, such as `[1, 2]` or `{'hp': 9}`. Nested values fold with **▸**, and **⤢** opens one as
a card of its own.

Some changes are refused on purpose. A tuple shakes if you try to edit it, and a set will not take the same value twice.
The app tells you why.

## Do more from Properties

Select a collection, and [Properties](editors.md#properties) shows:

- **Type**: make a list a tuple or a set, for example
- **Items**: what is in it, as a [list](editors.md#lists). Change values there, and add, remove and move them. The chosen
  one's **Type** makes a number of a text, for example, or a list of None.
- **Code**: the code for what you just did, in the language of the file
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
| **Table** | Several records with a field in common, one per row |
| **Plot** | Comparing records by two of their numbers |
| **Graph** | How things connect |
| **Matrix** | Every possible connection, as a grid |
| **Tree** | All the paths from one node |

To see the data as code, open the file in a [Text Editor](#your-data-is-a-code-file).

### Compare records in a Plot

A Plot has one dot for each record, placed by two of its numbers. It is there when a collection has at least two records with two
numbers in common, such as a price and a weight.

![A Plot of creatures by cost and hp, coloured by kind, with a trend line](images/plot.png)

| To | Do this |
|---|---|
| **Pick the numbers** | Use the list beside **Up** and the one beside **Across**. |
| **Tell groups apart** | Pick a field under **Colour by**. Each group gets a colour and a shape. Click a group's name to hide it, and again to show it. |
| **See what stands out** | Turn on **Trend**. The line follows the middle of the dots, so a few odd ones hardly move it. |
| **Read a dot** | Rest the pointer on it. |
| **Change a record** | Drag its dot. Both numbers change, as one step for Undo. Drag straight up or straight across to change only one. Esc cancels. |
| **Change the rest of it** | Click its dot. Its fields are in [Properties](editors.md#properties). |
| **Get at a dot under another** | Click again. |
| **Add a record** | Pick the **Insert** tool and click where it should be. |
| **Remove one** | Click its dot and press Delete, or use the **Delete** tool. |

With the keyboard, Tab goes to the dots, and the arrow keys go from one to the next. Records without one of the two numbers are not
shown; the line below the Plot says how many.

## Your data is a code file

Data is saved as a file of ordinary code, such as `party.py`. You can edit it in the Data Visualizer, in the Text Editor, or in
any other program.

![The same file in the Data Visualizer and in a Text Editor below it. The dictionary that is selected in one is marked in the other](images/code.png)

- **See both:** change another Area to a **Text Editor** and pick the file there. What you change in one shows in the other. Clicking a card
  or a value marks its place in the text, and putting the cursor in the text selects the value there.
- **Or switch:** change the Area itself from Data Visualizer to Text Editor. It goes on showing the same file.
- **Open one you have:** put it in your [Project's folder](documents.md#save-your-work-in-a-folder) and double-click it in the Outliner. It can be a
  `.py`, `.json` or `.js` file. Or drop it on the window, which makes a copy.

**What is shown:** lists, tuples, sets, dictionaries and records that the file gives a name to, such as `scores = [12, 7, 31]`. The app reads the
file and never runs it. What has to be worked out, such as `len(scores)`, is shown as the code it is, and can be changed only in the
text. The rest of the file, such as functions, is not shown.

**What is changed:** only the value you change. Your comments, spacing and other code stay as they are.

**If the text has a mistake**, a line above the cards says where it is. **Show Line** beside it goes there in a Text Editor, and opens one if you have none. Cards that can't be read come back when it is put right.

### The files of a Plugin

Many Plugins keep their own things in a `.json` file, such as the units of a game. The Data Visualizer shows those too, as cards, a
Table, a Plot or a graph. Double-click the file in the Outliner.

- **It stays the Plugin's file.** Its checks, its own editors and its Properties go on working, and Ctrl+S saves it as before.
- **Click a value** to see the thing it belongs to in Properties, with the fields that the Plugin made for it. What you pick in Properties
  or the Outliner is marked in the Data Visualizer.
- **Cut, Copy, Paste, Duplicate and Delete** are about the value you clicked. Click the number of a row in a Table for all of it.
- To have such files open as text instead, see [File Types](customizing.md#file-types).

### Python, JSON or JavaScript

New data is Python. To change that, pick a language in the header.

| Language | File | What it can hold |
|---|---|---|
| **Python** | `.py` | Everything |
| **JSON** | `.json` | Lists and dictionaries. Others become one of the two. Comments with `//` and `/* */` are kept. |
| **JavaScript** | `.js` | Everything but the names of record types |

Changing the language writes the values again, so comments and other code in the file do not come along. The app says what was left out, and
Ctrl+Z brings it back. Renaming `party.py` to `party.js` does the same if there is only data in it. If there is more, its text stays as it is.

The way a graph is set up has no place in code. It is in a small file beside yours, such as `party.py.view.json`. Keep the two together if
you move them outside the app. Without it, the data is all there, but the graph has to be set up again.

## Graphs

![A graph of courses and what each one needs](images/graph.png)

**Start from nothing:** choose **New collection › Graph**. You get three nodes with two connections.

**Start from your data:** if a collection of records and a list of links between them look like a graph, a banner offers
**Show as Graph**. Check what the app worked out, then click **Open as Graph**. **Set Up…** in the header opens this
again, to draw the graph from other fields.

| To | Do this |
|---|---|
| **Connect two nodes** | Point at a node, then drag from the connector below it onto another node. Dragging from the one above it makes a connection the other way. |
| **Add a node** | Pick the **Insert** tool and click an empty space, or click a node to add one connected from it. |
| **Move a node to another level** | Drag it there. Below the last level, it makes a new one. |
| **Edit a node or connection** | Click it and use Properties. |
| **Delete one** | Click it and press Delete. |

If your data marks what has been reached or completed, double-clicking a node marks it or takes the mark off. **Progress view** in
the header then shows what is open and what is still locked.

### Change how it looks

Click an empty place in the graph, so that nothing is selected. [Properties](editors.md#properties) then shows everything you can change:

| Panel | What it changes |
|---|---|
| **Colours** | **Colour by** picks the field that gives each node its colour. Click a square to change that colour for all the nodes that have it. **Reset** goes back to the one it got by itself. **Connections** has the colours of the lines that go down, up and across. |
| **Words** | What the app calls a node and a row, the name of each row, and what it says about a connection that goes down, up or across. **Small text** shows one of the fields under each name: pick it from **+ Field**. |
| **Qualities of a connection** | What each connection has besides its two ends, such as a level, a price or a chance. Click one to change its name, its choices and how it is drawn, or to move or remove it. **Add a Quality…** makes a new one. |

Right-clicking a node or a connection also offers its colour. A connection that is selected is drawn in its own way, so click an
empty place to see the colour you picked. To give one node another colour, click it, and in
Properties change the field that its colour comes from.

Removing a quality only stops showing it. Its values stay in your data, and adding a quality of that name brings them back.
