# Interaction review

Does the app do what a person expects, who has not read the guide? This review looks for what is surprising, missing or done in two ways.

It is kept apart from the [generality review](GENERALITY-REVIEW.md). That one is about the design: are features too special, or the same under two names? It can be done by reading. This one is about use, and **can only be done in the running app**, by hand or by a script that clicks and types. A finding can belong to both: the merged Flow and Text editors came up here (one job, two places to do it) and were judged there (is the merge real?).

**When:** before a feature that people see or use is called done, for what it touches; and over the whole app after each phase of [SUITE.md](SUITE.md).

## Standards

Three rules for every module, set on 2026-12-20. A module deviates from one only for a good reason, which is written in the table below.

1. **Names in the user's words.** An editor, a kind of Document or a button is called what people already call it: Text, Drawing. Not what it is in the design or the code.
2. **Deleting what is shown leaves the empty page, never a neighbour.** Otherwise the next key or click, meant for what is gone, lands on something else. The empty page says what is missing and offers New, the others there are, and Undo brings the deleted one back to where it was. The Document selector does this for every editor. In a list, nothing is selected after a Delete.
3. **The most basic, universal form is the default.** What is special builds on it, is made from it with one action, and goes back to it. New makes the basic form. Something new is added as one more layer, not as a separate thing beside it.

| Where it is different | Why |
|---|---|
| Deleting a Workspace shows another one | The window always has a Workspace. There is no empty page to show. |
| **+** beside a Rich Text makes another Rich Text | It says "one more of these". On the empty page, New Text comes first. |
| The Drawing Editor keeps `scene` and `shapes` in its files and Commands | It is an example, to be replaced by the Page editor. Only what people read was renamed. |

## Checklist


Try each of these, and write down what happened, not what the code should do.

1. **The first try.** Do the task without the guide, starting from an empty Project. Where did you stop to look for something? An empty Area has to say what to do next, with the button for it.
2. **The usual gestures.** For anything that can be selected: click, double-click, right-click, drag, Delete, Enter, F2, Esc, arrows, Ctrl+A, Ctrl+C, X, V and D. Each does the usual thing, or there is a reason why not. Nothing is worse than a gesture that does something else.
3. **Missing controls.** If something can be made, can it be renamed, copied, moved and deleted, and from where people look: on the thing itself, in its right-click menu, in the menu bar and in Command Search? If something can be switched on, can it be switched off in the same place? Go through what the file holds and what is drawn (colours, words, order, sizes): each has a control, or a reason why not. Example files show best what has none.
4. **The same everywhere.** One gesture, one key, one icon and one word mean the same in every editor. A bin deletes and a cross closes.
5. **One way in.** Do two editors, buttons or menus do one job? Combine them, with a switch if there are two ways to see it. More than one *route* to the same Command is fine.
6. **The right target.** Keys act only in the Area being used. Try each key with the pointer, the Selection and the text caret in three different Areas.
7. **Being told.** Every action shows its result or says why it did nothing, next to where it was done. What is refused says what to do instead, and the app can do that thing.
8. **No harm.** Everything that changes data can be undone, in one step, and what would lose work asks first.
9. **The standards** above: names, what is left after a Delete, and the basic form first. No terms from the code in the interface.
10. **Reach.** It works by keyboard alone, with a narrow Area, with Reduced Motion, and every control has a name and a tooltip.

**Fix** what is small and has one obvious answer. **Propose** what needs a decision, with a recommendation. Number the findings I1, I2… and never reuse a number.

Reviews so far: the first (2026-12-20), over the whole app: I1–I8 are applied. A second (2026-12-20), for the Text Editor and the standards: I10, I12 and I18–I21 are applied. A third (2026-12-20), for the Outliner as one tree: I11 and I22–I25 are applied. A fourth (2026-12-20), for [text files](#fourth-review-text-files-2026-12-20): I31 and I32 are applied. A fifth (2026-12-20), for [data as code](#fifth-review-data-as-code-2026-12-20): I33–I36 are applied. A sixth (2026-12-20), for [what had no control](#sixth-review-what-had-no-control-2026-12-20): I40–I46 are applied, and since then I47–I50. A seventh (2026-12-23), for [editing every property](#seventh-review-editing-every-property-2026-12-23): I51–I58 are applied. An eighth (2026-12-23), for [timelines](#eighth-review-timelines-2026-12-23): I59–I61 are applied. A ninth (2026-12-23), for [copy and paste](#ninth-review-copy-and-paste-2026-12-23): I9 and I64–I67 are applied. A tenth (2026-12-23), for [Projects](#tenth-review-projects-2026-12-23): I13, I71 and I72 are applied. An eleventh (2026-12-23), for [links](#eleventh-review-links-2026-12-23): I14 and I74–I76 are applied. A twelfth (2026-12-23), for [the 3D Viewer](#twelfth-review-the-3d-viewer-2026-12-23): I79–I84 are applied. A thirteenth (2026-12-23), for [dragging in the 3D view](#thirteenth-review-dragging-in-the-3d-view-2026-12-23): I85, I89–I91 and I93 are applied. A fourteenth (2026-12-23), for [opening model files](#fourteenth-review-opening-model-files-2026-12-23): I94 and I95 are applied. A fifteenth (2026-12-23), for [what was open](#fifteenth-review-what-was-open-2026-12-23): I15, I17, I27, I29, I37–I39, I63, I73, I77, I96–I101 are applied. A sixteenth (2026-12-24), for [the Plot](#sixteenth-review-the-plot-2026-12-24): I103–I106 are applied. A seventeenth (2026-12-28), for [opening and reading](#seventeenth-review-opening-and-reading-2026-12-28): I108–I116 are applied. An eighteenth (2026-12-28), for [Markdown files and file types](#eighteenth-review-markdown-files-and-file-types-2026-12-28): I30 and I117–I120 are applied. I16, I26, I28, I62, I68–I70, I78, I87, I88, I102 and I121 are open.

# First review: the whole app (2026-12-20)

Done in the browser version with a script that clicks, right-clicks and presses keys in each editor, and by looking at pictures of the result.

**Not covered:** the desktop window, a Mac, a touch screen, a screen reader, and people other than the author. Watching someone use the app for ten minutes would find more than this list.

| # | Finding | Status |
|---|---|---|
| I1 | Two editors for writing | Applied |
| I2 | Keys pressed in one Area acted in another, and lost data | Applied |
| I3 | A right-click showed the browser's menu | Applied |
| I4 | The File menu had no New | Applied |
| I5 | Delete did nothing in Shapes | Applied |
| I6 | Values could not be reached or edited by keyboard | Applied |
| I7 | A cross that deletes | Applied |
| I8 | Terms from the code in tooltips | Applied |
| I9 | No copy, paste or duplicate, except for text and whole Documents | Applied |
| I10 | Names that do not say what a thing is for | Applied |
| I11 | A double-click on a Document renames it, or opens it | Applied |
| I12 | A Text cannot become a Flow | Applied |
| I13 | No recent Projects, and no way to close one | Applied |
| I14 | Links in text cannot be opened | Applied |
| I15 | The Outliner renames and deletes only Documents | Applied |
| I16 | Shapes cannot be resized or nudged on the canvas | Waits for the Page editor |
| I17 | No check by keyboard alone or with a screen reader | Applied for the keyboard; the screen reader is I102 |
| I18 | Deleting a Document showed the next one | Applied |
| I19 | Plain text looked like a side function | Applied |
| I20 | What the empty page did not offer | Applied |
| I21 | New Folder in the File menu | Applied |

## I1. Two editors for writing (applied)
**Found:** Flow and the Text Editor did one job in two places, and what was written as Markdown could only be seen as text by exporting it.

**Applied:** one editor. A Flow has **Rich Text** and **Markdown**, two views of the same text (Ctrl+/). Two Areas can show one of each, side by side. The formatting buttons and keys work in both. Plain Texts open in the same editor. Only what is edited in Markdown is written again: the rest of the Document stays exactly as it was. What was saved with the Text Editor opens in the new one.

## I2. Keys pressed in one Area acted in another (applied)
**Found:** with a node selected in a graph, **Backspace while writing in another Area deleted the node**, out of sight. While a Step-through ran, text in another Area lost its spaces, → and Esc. After clicking a node, Delete went to the text left behind instead.

**Applied:** the graph acts only on keys in its own Area. A Step-through is started from Properties, so it still takes its keys from anywhere, except from text being written. And for every editor, pressing in an Area takes the keyboard from the one left behind.

## I3. A right-click showed the browser's menu (applied)
**Found:** only the Outliner, Undo History, Workspace tabs and the edges of Areas had a menu. Everywhere else the browser's came up, with Back and Reload.

**Applied:** values, collections, nodes, connections and shapes have a menu of what can be done to them. An Area's header has one for the Area. Anywhere else nothing comes up, except over text and links, where the browser's menu has copying and spelling (and with Shift held, for developers).

## I4. The File menu had no New (applied)
**Applied:** New Data, New Flow, New Text and New Scene come first in the File menu, from the kinds the Plugins add. There is no Ctrl+N: browsers keep it for a new window.

## I5. Delete did nothing in Shapes (applied)
**Applied:** Delete, Backspace and Ctrl+A, only while the canvas has the keyboard.

## I6. Values could not be reached or edited by keyboard (applied)
**Applied:** in the Data Visualizer the arrows go to the next value, and Enter or F2 edits it. Table and Matrix still need the mouse.

## I7. A cross that deletes (applied)
**Found:** the **×** beside a Document's name, where a tab has its close button, deleted the Document, and its file at the next save.

**Applied:** it is a bin, here and on the Data Visualizer's collections. A cross now only closes.

## I8. Terms from the code in tooltips (applied)
**Applied:** "Delete this binding" is "Delete this collection", and "Quick add" is "Add a value".

## I9. No copy, paste or duplicate (applied)
**Found:** Ctrl+C, X, V and D do nothing for shapes, values, collections and nodes, and the Edit menu has no Cut, Copy, Paste, Duplicate, Delete or Select All. This is what people miss first.

**Applied:** one clipboard in the host, as Find is ([PLAN.md §7.12](PLAN.md)). The Document kind says what a copy holds and where a paste goes, so it is the same in every editor that shows it; the host has the keys, the Edit menu and the entries for right-click menus. Text keeps the browser's own.

## I10. Names that do not say what a thing is for (applied)
**Found:** **Flow** comes from the design, not from what people do with it. The editor **Shapes** edits a **Scene**.

**Applied:** the editor is the **Text Editor**, and its kinds are **Text** and **Rich Text**, in the code and the files too. The views of a Rich Text are **Formatted** and **Markdown**. Scene is shown as **Drawing** and Shapes as **Drawing Editor**.

## I11. A double-click on a Document (applied)
**Found:** in the Outliner it renamed in Documents and opened in Files.

**Applied:** there is one tree now. A double-click opens, and F2 renames, as in a file manager.

## I12. A Text cannot become a Flow (applied)
**Found:** Ctrl+B in a Text says "Make a Flow for that", but there is no way to do it except by copying the text (rule 7).

**Applied:** **Make Rich Text** in the header of a Text, and **Make Plain Text** in the style menu of a Rich Text. Markdown signs in the text become formatting. The Document stays the same one, and each way is one Undo step.

## I13. Projects (applied)
**Found:** the File menu can open a folder but not one used before, and cannot go back to an empty Project.

**Applied (2026-12-23):** **File › Open Recent…**, and **New Project**, which asks about unsaved work as Open Folder does. Not a Close Folder beside it: it would do the same, but only with a folder open.

## I14. Links in text cannot be opened (applied)
**Proposed:** Ctrl+click opens one in the browser, and its tooltip says so and shows the address.

**Applied (2026-12-23):** so it does, in formatted text, Markdown and plain text. Alt+Enter and **Open** in the link box do it without Ctrl+click.

## I15. The Outliner renames and deletes only whole things (applied)
**Found:** with a shape or a heading selected, Delete and F2 do nothing. Documents, files and folders can be renamed, moved and deleted there since 2026-12-20.

**Applied:** Delete came with the clipboard (I9). An Item of the outline says where its name is (`rename`), and F2 changes that. Not the headings of a Rich Text: their names are text with formats, to be edited as such.

## I16. Shapes (waits)
No handles to resize, no arrows to nudge, no zoom. Shapes is an example; the Page editor needs all of these and should bring them for both.

## I17. By keyboard alone (applied)
Every control the script found has a name, but nobody has used the whole app without a mouse yet. Splitting and joining Areas may not be possible that way.

**Applied:** in the [fifteenth review](#fifteenth-review-what-was-open-2026-12-23).

## I18. Deleting a Document showed the next one (applied)
**Found:** by the author. In every editor, deleting the Document shown put another in its place, so a second press of the bin, or going on typing, would have hit that one.

**Applied:** standard 2, in the Document selector, so in the Text Editor, the Data Visualizer and the Drawing Editor at once. It also holds after a restart, and for a Document deleted while its Workspace was not on screen.

## I19. Plain text looked like a side function (applied)
**Found:** by the author. The editor was named after its formatted kind, offered it first and said of plain text only what it could not do.

**Applied:** standard 3. Text comes first everywhere: in New, on the empty page and for `.txt` files, which now always become a Text.

## I20. The empty page (applied)
**Found:** once a delete leads there, it has to say how to go on. It only offered New, Import and the templates. It also overflowed a small Area.

**Applied:** **Or go to** lists up to eight other Documents, and the page scrolls.

## I21. New Folder in the File menu (applied)
**Found:** it made an empty Document for a folder that is not there. Kinds that only mirror something outside the app are no longer offered.

## I22. Two lists for one thing (applied)
**Found:** by the author. The Outliner showed the Documents or the folder, and a button switched between them. A new Document was in one and not yet in the other, and the folder could only be looked at.

**Applied:** one tree. It shows the folder as it will be after Save, with everything in it that is not saved yet, and it follows the Document being worked in.

## I23. What Save will do to the folder (applied)
**Found:** once changes wait for Save, the user has to see that they are waiting, and know what will happen.

**Applied:** a dot or a crossed-out name on each, a faint dot on a closed folder that holds some, the same words in the tooltip and in Properties, and one question at Save before files are deleted for good.

## I24. After deleting, where are you? (applied)
**Found:** with the next row selected, a second press of Delete would remove that too (standard 2).

**Applied:** the cursor stays on the crossed-out row, or nowhere, and the arrow keys go on from there.

## I25. Moved things lost their selection (applied)
**Found:** after a move or a rename, Properties still showed the old place.

**Applied:** what was moved stays selected where it is now.

## I26. Deleted files do not go to the recycle bin (open)
**Found:** Save deletes for good. It asks first, but every file manager and VS Code use the bin.

**Proposed:** the desktop app uses the system's bin (a Rust crate, to be vetted). A browser cannot.

## I27. Bringing back one deleted file (applied)
**Found:** Undo brings it back, with everything done since. The crossed-out row's menu only says so.

**Applied:** **Don't Delete** in that menu, which is a step of its own.

## I28. Finding something in a big folder (open)
**Found:** the tree has no search. Blender's Outliner and VS Code's explorer both have one.

**Proposed:** with search in every Document (item 112 of the generality review), since both answer "where is it".

# Fourth review: text files (2026-12-20)

Tried in a browser and in the desktop window, on a folder with Windows line endings, files with no ending, a picture, Markdown and code: open, type, save, rename, duplicate, delete, undo, restart, and change a file from outside while it is open.

## I29. Files that are open cannot be closed (applied)
**Found:** a text file that was opened to look at stays open, and in the Document selector, until another folder is opened. The only button beside its name deletes it.

**Applied:** **Close** in the Outliner, the selector and the File menu, for any Document whose file is saved. It stays in the tree as a file. The same for the whole Project is I13.

## I30. Formatting a Markdown file changes what file it is (applied)
**Found:** **Make Rich Text** on `notes.md` makes the next save replace it by `notes.richtext.json`. Someone with a folder of Markdown expects to write in it formatted, and to keep the `.md`.

**Applied:** the app says what the next save will do, and how to go back. **Proposed:** Formatted as a view of the Markdown file itself, as Markdown is a view of Rich Text now. What Markdown cannot say, such as the width of a picture, needs a decision.

**Applied** (2026-12-28): a Rich Text is a Markdown file. Formatted, Markdown and Preview are three views of it, and only the words that were edited change in the file. A picture's width is written as `<img>`, which Markdown allows.

## I31. A name lost its ending (applied)
**Found:** typing `notes` as a new name for `todo.md` would have made it a file of no known type. A copy was called `todo.md.001`.

**Applied:** the ending stays unless another is typed, F2 selects the name without it, and a number goes before it.

## I32. Two programs in one file (applied)
**Found:** Save wrote over whatever another program had done to a file in the meantime. With text files this will happen often.

**Applied:** the file is read again when you come back to the window, with a message. If it was changed in both places, Save asks, and a no keeps the other version and says how to keep both.

## Checked and kept

| What | Why it stays |
|---|---|
| A Delete tool, the Delete key and Delete in the menu, in the Data Visualizer | Three routes to one Command. The tool removes several with one click each, and shows that it is possible. |
| Preferences in an Area, not in a window of its own | It is an editor like the others, as in Blender, so the result of a change can be seen beside it. |
| Undo in one history for all Documents | Surprising at first, but every step says what it was and where, and the Undo History shows them all. |
| Clicking a folder opens or closes it | As in VS Code. A file manager needs a double-click, but has a second pane to show what is inside. |
| Pictures and other files that are not text are listed but do not open | No editor is for them yet. A double-click says why. |
| A text file opens when asked, not with the folder | A folder can hold thousands that have nothing to do with the work. The tree shows them all, and looks the same before and after. |
| Deleting a Document without a question | Ctrl+Z brings it back, with its file. A question each time would be clicked away. |


# Fifth review: data as code (2026-12-20)

Tried in a browser and in the desktop window, on Python, JSON and JavaScript files with comments, functions, mistakes, nothing in them and Windows line endings:
open, edit the cards and the text side by side, drag, change the language, move, rename, undo, restart, turn the Data Visualizer off, and open a session from before.

## I33. Changing an Area's editor lost the file (applied)
**Found:** changing Data Visualizer to Text Editor, the first thing anyone will try, showed the empty page.

**Applied:** the new editor goes on with the same Document if it can show it. That holds for every editor.

## I34. After a restart, Save no longer asked (applied)
**Found:** the app did not remember over a restart what it last saw in each file. If another program had changed one in the meantime, Save wrote over it
without asking (since I32).

**Applied:** it is kept in the session, with a test for every field that belongs there.

## I35. A mistake in the text looked like no data (applied)
**Found:** a file with a bracket missing, or with nothing to show, was an empty Area.

**Applied:** a line above the cards says what and where, and what can be read stays shown.

## I36. The code echo was not the language of the file (applied)
**Found:** for JavaScript it wrote a tuple as TypeScript does (`as const`), which a `.js` file cannot hold.

**Applied:** `Object.freeze([...])`, the same as in the file.

## I37. From the text to the card (applied)
**Found:** selecting a card marks its place in the text. Clicking in the text does not select the card.

**Applied:** a Document kind says what is at a place in the text (`itemAt`). It waits while something is being typed, and a caret beside every value leaves the selection.

## I38. From the mistake to its line (applied)
**Found:** the line above the cards says "Line 4", and getting there takes a Text Editor and counting.

**Applied:** **Show Line** there. If no Text Editor is on screen, one opens beside the cards (`data.show` with `editor`). Line numbers and a Go to Line of the user's own are still to come.

## I39. Dropped data files are not imported (applied)
**Found:** dropping a `.py`, `.json` or `.js` file on the window says that it cannot be imported. It opens only from the Project's folder.

**Applied:** it becomes Data, as a dropped `.txt` becomes a Text, with its whole name and its settings file.

## Checked and kept

| What | Why it stays |
|---|---|
| A refused change puts the old value back, with a message | Leaving the typed value on screen would show something that is not in the file. |
| The language in the header drops comments | They cannot be translated. The app says so at once, and Ctrl+Z brings them back. |
| A value that is code cannot be edited in a card | Typing over `len(scores)` by mistake would lose it. The message says where to change it. |


# Sixth review: what had no control (2026-12-20)

Found by the user: the example graphs have colours, and there is nowhere to change them. So for every kind of Document, everything its file can hold was compared with
what can be changed in the app. Then tried in a browser with real clicks and keys.

| Kind | What had no control |
|---|---|
| Graph | Colours, the small text, every word it uses, the names of its rows, and anything about a Quality once it was made |
| Data | The name of a collection, a key or a field |
| Drawing | Which shape is in front |
| Rich Text | The number a list starts at |
| Text, Theme, Preferences, Keymap, Workspaces | Nothing |

## I40. Colours and words of a graph (applied)
**Found:** they were in the examples' files, with no way to see that they could be changed.

**Applied:** Properties has them when nothing is selected, with the colours first. A colour shows while it is picked. Right-clicking a node offers its colour too, since that is where
one looks first.

## I41. Qualities could be added, and then not changed (applied)
**Found:** not even a spelling mistake in the name could be put right, except with Undo.

**Applied:** each one opens to edit, move or remove it. A removed one leaves its values in the data, and the message says how to get them back.

## I42. The group of a node (applied)
**Found:** shown, but not editable where a node has several.

**Applied:** at the top of Properties, with the groups there are to choose from.

## I43. An edit to a graph lost fields (applied)
**Found:** a connection in the data with a field that the graph did not know, such as one added in the text later, lost it with the next change to the graph. This was there before.

**Applied:** what the graph does not know stays as it is.

## I44. Another name (applied)
**Found:** a double-click on the name of a collection or a key did nothing.

**Applied:** it renames, as do F2 on a card, the right-click menu and Properties. If other code in the file uses the old name, a message says so. Delete on a selected card deletes it.

## I45. Panels that only looked as if they fold (applied)
**Found:** the Data Visualizer's panels in Properties have the same arrow as the others, and a click did nothing.

**Applied:** they fold, and stay so for the next thing that is selected. After Tab the focus goes on to the next field.

## I46. What is in front in a Drawing (applied)
**Found:** a shape added later covered the others, for good.

**Applied:** Bring to Front, Bring Forward, Send Backward and Send to Back, in the right-click menu and Command Search, with Ctrl+] and Ctrl+[ for one step.

## I47. The number a list starts at (applied)
**Found:** typing `5.` in an empty paragraph starts a list at 5. A list that is there already cannot be changed, except as Markdown.

**Applied (2026-12-23):** with the caret in a numbered list, Properties has its **First number**, and the tooltip of the list button says so. In a list inside a list it is the
nearest one's. The Outliner has no row for a list; the section it is in stays highlighted.

## I48. The colours of the connection lines (applied)
**Found:** down is grey, up is green and across is purple, in every graph.

**Applied (2026-12-22):** a swatch for each, with Reset, under **Connections** in the Colours panel. The same swatch is there with a connection selected, and in its right-click menu.
Selected and locked lines keep their own colours, so while a line colour is being picked nothing is drawn as selected: otherwise the lines would be white or
faint, and the pick could not be seen. Also put right: a selected line was white with a blue arrowhead, and in the Light theme the labels of what a node leads to were white on
white.

## I49. The order of the cards (applied)
**Found:** cards stand in the order of the file, and can be put in another order only in the text.

**Applied (2026-12-23):** drag a card by its header, press Alt+Up or Alt+Down, or right-click it. The code moves with it. Where that would break the file, the card
goes back and a message says why. List items had only the drag: the same keys and menu items now move them too.

## I50. Headings and lists written by hand without `attrs` (applied)
**Found:** a Rich Text file may leave `attrs` out. The app never does. In such a file Properties shows no number for the list or heading, and typing one gives an error, until
the text of it is edited once.

**Applied (2026-12-23):** what the file leaves out is filled in as it is read, so Properties shows level 1 and first number 1, and both can be set. Opening such a file does not
mark it as changed, and it is written only once you change it.

## Checked and kept

| What | Why it stays |
|---|---|
| The fields of a typed record cannot be renamed in a card | They come from the class in the file, and every record has them. The message says so. |
| A suggestion that was closed does not come back | The same choice is always in the header. |
| The type of a Quality cannot be changed | Its values would not fit. Remove it and add another. |

# Seventh review: editing every property (2026-12-23)

Everything each kind of Document stores was checked against what Properties lets you change.

| | Found | Outcome |
|---|---|---|
| I51 | Shown but not editable: line endings, the language of a data file, a heading's text, the type of a value, the name of a file, None | Applied. A heading with formats in it is still typed in the text. |
| I52 | Shapes, collections and their items could not be added, removed or reordered in Properties | Applied, with one list control |
| I53 | A number could only be typed | Applied: drag it, with bars for percentages and factors |
| I54 | With nothing selected, Properties was empty | Applied: it shows the Document |
| I55 | Clicking a file in the Outliner kept showing what was selected inside it | Applied: it shows the file |
| I56 | The width of a picture could not be cleared again | Applied |
| I57 | A picture's file cannot be replaced: delete the picture and add another, which loses its width and description | Applied: **Replace…** in Properties |
| I58 | The Image button, lit when a picture is selected, put another in its place but dropped its description and width, as pasting one did | Applied: both are kept |

What stays read-only, and why: counts and sizes, which follow from the content; the fields of a typed record and the items of a tuple or in a set, which the language does not
let change in place; and values that only the program knows.


## Eighth review: timelines (2026-12-23)

Tried in the app: typing, drawing, layouts, Workspaces and folder changes, undone and done differently, in the list and in the low row, with the mouse and the keys, and with a change made in a second window.

| | Found | Outcome |
|---|---|---|
| I59 | A change after an Undo lost everything that was undone, with no warning | Applied: it stays, on another timeline |
| I60 | Steps with the same name, such as several of Type Text, could not be told apart | Applied: a picture of the window in each step's tooltip, also in **Edit › Undo History** |
| I61 | A tooltip with a picture covered the steps below the pointer | Applied: it opens beside the list |
| I62 | A timeline cannot be named or deleted. The oldest ones go by themselves | Open |
| I63 | Going through the steps with the arrow keys shows no picture, as tooltips come with the pointer only | Applied: a tooltip also comes to what the keyboard is on |


## Ninth review: copy and paste (2026-12-23)

Tried in the app with real keys, right-click menus and the Edit menu: shapes, values, collections, graph nodes, rows in the Outliner and marked text, from one Document to another, with Undo after each, and in a second window. Not tried: the desktop window, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I64 | After choosing something in a menu, or closing it with Esc, keys did nothing until the next click | Applied: the focus goes back to where it was |
| I65 | After undoing a paste nothing was selected, so the next one went somewhere else | Applied: Undo selects what was selected before |
| I66 | After Cut nothing is selected either: a node pasted back became a new collection | Applied: with nothing selected, values go back where they came from |
| I67 | In the Outliner, a value or shape could be selected but not deleted, and the arrow keys did not go on from what was selected elsewhere | Applied |
| I68 | Files and whole Documents cannot be cut, copied and pasted in the Outliner. Dragging, **Move to Folder…** and **Duplicate** do it | Open |
| I69 | The Data Visualizer selects one thing at a time, so only the Outliner copies several values | Open |
| I70 | A copied shape is text in other apps, not a picture | Open |


## Tenth review: Projects (2026-12-23)

Tried in the app: opening two folders, going between them with **Open Recent…**, a new Project with and without unsaved work, and a restart. Not tried: the desktop window.

| | Found | Outcome |
|---|---|---|
| I71 | The Outliner's recent folders were in the order they were first picked, and had folders linked for Plugins among them | Applied: one list for the menu and the Outliner |
| I72 | A folder that was moved or deleted could not be opened because "access was not allowed" | Applied: the message names the folder and both reasons |
| I73 | Two recent folders with the same name look the same. The app does not know their paths in a browser | Applied: each says when it was last opened |



## Eleventh review: links (2026-12-23)

Tried in the app: Ctrl+click, Alt+Enter and the link box, on links to web pages, mail, files, headings and a file that is not there, in formatted text, Markdown and plain text, and the Help menu. The desktop app's way to the browser was run once by itself on Windows. Not tried: the desktop window, a second window, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I74 | A click near the top or bottom edge of formatted text scrolled it while the button was down, which could select text | Applied: only the keyboard keeps room around the caret |
| I75 | In a browser, Help links said “Could not open” though they had opened | Applied |
| I76 | In the desktop app, Help links opened in a bare window without an address bar or a Back button | Applied: they open in the browser |
| I77 | In Markdown and plain text nothing shows that an address can be opened | Applied: **Open Link** is in the header while the caret is in one |
| I78 | A link box cannot pick a file or a heading: its address has to be typed | Open |




## Twelfth review: the 3D Viewer (2026-12-23)

Tried in the app: looking around, playing, scrubbing, blending by hand and by a property, adding shapes, models and layers, replacing a file, copy and paste, Undo, dropping files (one, several, a broken one), saving to a folder and a restart, a second window, a small Area, both themes, and with the desktop app's content policy. Not tried: the desktop window, FBX files from other programs, a real touchpad, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I79 | Delete did nothing in the view with an object selected | Applied |
| I80 | A new object appeared inside another one, or outside the picture | Applied: it goes beside the others, and the view moves back if it cannot be seen |
| I81 | A menu with more in it than fits ran off the screen, in any editor | Applied: it scrolls. The viewer's right-click menu has **Add…** instead of the whole list |
| I82 | Play in a second window played the viewer in the first | Applied: a viewer's own buttons are for that viewer |
| I83 | A damaged model file gave a message for programmers | Applied: it says the file is damaged or not a glTF file |
| I84 | A scene with things that move would play by itself for people who ask for less motion | Applied: it waits for Play |
| I85 | Objects are moved with numbers in Properties. Dragging them in the view is expected | Applied: see the [thirteenth review](#thirteenth-review-dragging-in-the-3d-view-2026-12-23) |
| I86 | One object cannot be joined to another, such as a hat to a head | Kept: the viewer is for viewing ([PLAN.md §7.14](PLAN.md)) |
| I87 | Nothing can be exported: not the scene, a picture or a video | Open |
| I88 | Compressed glTF files are refused, with a message, and the colours of an OBJ (`.mtl`) are not read | Open |



## Thirteenth review: dragging in the 3D view (2026-12-23)

Tried in the app with a mouse: each Tool, with Ctrl and with Esc, one object and two, one with animation, stopped and playing, handles that follow the object, Undo after each, a small Area, and dragging in the Drawing Editor. Not tried: touch, the desktop window, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I89 | While a shape was dragged in a Drawing, its numbers in Properties stood still until it was let go | Applied: both editors show the drag everywhere |
| I90 | An object that moves by itself would run away from the pointer | Applied: the scene waits during a drag |
| I91 | A click on a handle would select what is behind it | Applied: it selects nothing else |
| I92 | Dragging an object by its body turns the view, as a model often fills it. Only the handles move it | Kept: looking around comes first in a viewer |
| I93 | The handles were drawn over every selected model, also for someone who only looks | Applied: a viewer starts with Select, without handles |
| I94 | A model file in the Project's folder does not open in the viewer when it is double-clicked in the Outliner: `.obj` opens as text. It has to be dropped or imported | Applied: see the [fourteenth review](#fourteenth-review-opening-model-files-2026-12-23) |




## Fourteenth review: opening model files (2026-12-23)

Tried in the app: double-click and Enter on `.obj` and `.gltf` files, twice on the same one, a damaged file, one with a file missing, one changed by another program, saving before and after a change, a restart, and a Workspace without a 3D Viewer. Not tried: the desktop window, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I95 | A `.gltf` that lacks a file said to drop the whole folder, also when nothing was dropped | Applied: it says to keep both in one folder |
| I96 | A model that is looked at has a row of its own beside its file's, and stays open until it is deleted, so many of them fill the Outliner | Applied: one row, and **Close** |
| I97 | `.obj`, `.gltf` and `.ply` files can be text too, but the Text Editor cannot open them any more | Applied: **Open as Text** in the right-click menu, for every file more than one editor can open |


## Fifteenth review: what was open (2026-12-23)

Tried in the app: each of the findings below; then a tour by keyboard alone in the Data Workspace, with F6, Tab, the lines between Areas, splitting, joining and resizing. Not tried: a screen reader, the desktop window, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I98 | An Area reached with Tab was not the Area worked in: its keys and Find went elsewhere | Applied: the keyboard makes it so, as a press does |
| I99 | No key went from Area to Area, and lines between Areas could only be dragged. Splitting asked for a click | Applied: F6; the lines take arrow keys and Enter; arrow keys and Enter split |
| I100 | F6 would have landed on the first button of the editor, which for the cards is one that deletes | Applied: it goes to the editor's list or text, or else to the editor itself |
| I101 | In a narrow Area the header's buttons were drawn over each other | Applied: they keep their size, and the header folds |
| I102 | Not tried with a screen reader. Cards in the Data Visualizer and nodes in a graph may not say what they are | Open |


## Sixteenth review: the Plot (2026-12-24)

Tried in the app with a mouse and by keyboard: records of a game with four groups, a list of ten, one of 600, typed records, a tuple, and data without numbers; each Tool, dragging and Undo, the right-click menu, hiding groups, a narrow and a low Area, a restart, and both themes. Not tried: touch, a screen reader, the desktop window, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I103 | A dot in the top row had no name, and a name that was left out made the Area scroll | Applied: names may use the room around the axes, and nothing scrolls |
| I104 | Hiding a group by keyboard lost the focus | Applied: it stays on the group |
| I105 | The colours were too faint on the Light theme | Applied: they are darker there |
| I106 | Of records with the same two numbers only the top one can be seen or clicked | Applied: the tooltip names the others, and clicking again goes to the next |
| I107 | The arrow keys go from dot to dot, so a number can't be changed in the Plot by keyboard. Properties and the Table can | Kept: one way of moving through dots matters more |


## Seventeenth review: opening and reading (2026-12-28)

Tried in the app with a mouse and by keyboard: opening Rich Text, data, a broken data file, Markdown and a model with no editor for it on screen, in each of the four ways of **Open Documents In**, also with the Outliner maximized; Undo after each; then Preview, with links, Find, copying, typing and pasting. Not tried: a screen reader, touch, macOS and Linux, and a new window in the desktop app.

| | Found | Outcome |
|---|---|---|
| I108 | A double-click on a file only flashed "No editor on screen shows Data Documents" | Applied: the largest Area becomes an editor for it, and Undo brings back what was there |
| I109 | With a Text Editor on screen, data opened there as raw text | Applied: the editor made for it comes first |
| I110 | Nothing said which editor a double-click opens, or offered another | Applied: the right-click menu names them |
| I111 | A split in half was refused when one editor needs more than half | Applied: the line goes where both have room, or the other way |
| I112 | Links in text could only be opened with Ctrl, also by someone who only reads | Applied: **Preview** |
| I113 | In Preview, Ctrl+A selected the whole window | Applied: it selects the text |
| I114 | Find offered Replace in Preview, where it can do nothing | Applied: it is left out there |
| I115 | In an Area half a window wide, the third view was cut off behind » | Applied: the Document’s name gives way first, in every editor |
| I116 | An empty list in an empty list in an empty list came back from Markdown as a line across the page. The tests found it | Applied: the innermost gets another sign |

## Eighteenth review: Markdown files and file types (2026-12-28)

Tried in the app with a mouse and by keyboard, in a folder with real guides, a file with HTML in it, an old `.richtext.json`, YAML and JSON: opening each, typing, tables, a pasted picture, Undo, all three views, two Areas on one Document, Find and Replace, links between files, making an old Rich Text a Markdown file, and moving endings from one editor to another. After each Save the file was compared with what it was. Not tried: touch, a screen reader, the desktop window, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I117 | After **Table** the caret stayed above the new table, so typing went there | Applied: it goes to the first cell |
| I118 | The menu of the Document selector still offered a new Rich Text of the old kind | Applied: only what is made now |
| I119 | A pasted picture was written with its width, which makes it HTML in the file | Applied: a width only when it is given one |
| I120 | `txt` typed without its dot, or an ending already in another box | Applied: both mean what they say, and the ending leaves the other box |
| I121 | A list of tasks shows `[ ]` and `[x]`, also in Preview | Open: boxes to tick |

## Nineteenth review: data in the files of Plugins (2026-12-28)

Tried in the app with a mouse and by keyboard, with the 29 files of a strategy game, some with 96 long rows: opening, all of the Cards, Table and Plot, changing a number there and in Properties, cut, paste, duplicate, delete and Undo, a file with a mistake in it, and a sheet that the Plugin writes. After each change the file was compared line by line. Cut and Paste were tried with made-up events, since this browser has no clipboard. Not tried: touch, a screen reader, the desktop window, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I122 | Fifteen folded records all read "object 11" | Applied: a record goes by its name, title or id |
| I123 | Units that leave out what is usual share only their id, so there was no Table or Plot | Applied: one field in common is enough to choose a Table; the suggestion still asks for two |
| I124 | A record with a list in it stuck out of its card, and a long text out of its cell | Applied: it wraps, and a long value ends in … |
| I125 | A long key ran into its value | Applied |
| I126 | After Duplicate and Undo the Table still marked the old row | Applied: it follows the Selection |
| I127 | After Cut nothing is selected, so Paste had nowhere to go | Applied: it goes back to where it was |
| I128 | A change that a Plugin makes in a file that is not open put that file on screen, in place of what was being edited | Applied: a Plugin can open a file without showing it |

## Twentieth review: painting (2026-12-28)

Tried in the app with a mouse and by keyboard: an icon from nothing, a PNG with see-through edges, one of 1280 × 800, and the map of a strategy game with three layers. Every tool, Mirror, moving, pasting, a picture from outside, a stroke that is refused, Undo, and saving with a piece still floating. Paste was tried with made-up events. Not tried: touch, a pen, a screen reader, the desktop window, macOS and Linux.

| | Found | Outcome |
|---|---|---|
| I129 | A PNG opened as "moon", only to look at, because a format for other pictures was asked first | Applied: a kind's own files are opened as what they are |
| I130 | The colours below were two dozen shades of the same see-through edge | Applied: only solid ones, and none that looks like another |
| I131 | The picture jumped when a tool had more options than the last | Applied: the options have a row of their own |
| I132 | The first picture opened in an empty Area stayed blank until the window was resized | Applied |
| I133 | A quick drag ended where the last move was, not where the button was let go | Applied |
| I134 | A pasted hill was on one side of a mirrored map only | Applied: Mirror counts for paste, move and delete |
| I135 | The kinds of ground in other files were missing from the choices until something changed | Applied |
| I136 | The grid can hardly be seen on empty squares | Open: it is clear as soon as something is painted |
| I137 | The right button opens a menu here and moves the view in the 3D Viewer | Open: here the middle button or Space moves it |
| I138 | In the desktop window: a file without a picture still showed the one before it, behind "There is nothing to paint" | Applied |
| I139 | **+** beside a map made another file of maps, with nothing in it to paint | Applied: it makes an Image |
| I140 | An empty Image Editor offered files with nothing to paint in them | Applied: only those with a picture |
