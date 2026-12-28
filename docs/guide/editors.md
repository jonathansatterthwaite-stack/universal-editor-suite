# The other editors

## The Outliner

The Outliner shows everything you are working on as one tree: your Project's folder, with each Document in its place in it.
While no folder is open, it lists just the Documents.

![The Outliner with a Project open: three folders, two Documents and some other files. A dot marks the new folder and the photo moved into it, and a deleted file is crossed out](images/outliner.png)

It follows you. The Document you are working in is highlighted and opened, so you see what is inside it: the headings of
a Rich Text, the shapes of a Drawing, the collections in Data. Nothing else in the tree moves. If you close that
Document in the tree, it stays closed.

- Click something to select it. Hold Ctrl or Shift to select several things.
- Click a folder to open or close it.
- Double-click a Document, or press **Enter**, to show it in an editor. The same opens any
  [text file](documents.md#text-files-in-the-folder) , [picture](image-editor.md) or [3D model](3d-viewer.md#open-a-model). Other files, such as sounds, are listed but cannot be opened here.
- Right-click for more, such as duplicating and exporting. The menu names each editor that can show it, such as **Open in
  Text Editor**. The first is the one a double-click opens.
- **Open as Text**, in that menu, opens a file as text that a double-click opens as something else, such as an `.obj` model.
- **Close**, in that menu, closes Documents you are done with. Their files stay in the folder. File › Close Document does the same.
- What is inside a Drawing or Data can be [copied, pasted and deleted](documents.md#copy-and-paste) here too, several at once.

### Arrange the folder

- **Make a folder:** right-click where it should go and choose **Folder**, then type its name.
- **Make a Document:** right-click a folder and choose a kind. The **+** in the header does the same for the folder you are in.
- **Rename:** press **F2**. This also renames a shape, a collection or a 3D object.
- **Move:** drag it to another folder, or to the empty space below to put it in the top folder. You can also right-click it and choose **Move to Folder…**.
- **Delete:** press **Delete**. To take that back later, right-click the crossed-out row and choose **Don't Delete**.

**Nothing on your disk changes until you save.** Until then, an orange dot marks what is new, moved, renamed or changed, and what
you deleted is crossed out. Point at one to see what Save will do. Ctrl+Z undoes any of it.

## Properties

Properties shows the details of what you select, and lets you change them. Grey values are only for reading. With nothing
selected, it shows the Document you are working in.

![A drawing and its properties: the list of shapes, and four custom properties](images/properties.png)

The button beside its name chooses what to show:

- **Selected item**: whatever is selected
- **Document**: the Document you are working in
- **Preferences**: the app's settings

Click the **pin** to keep showing the same thing while you select others.

### Change a value

- **Drag a number sideways** to change it, or click it and type. Hold Shift while you drag for smaller steps. Esc puts it back.
- A **bar** is a number between two ends, such as a percentage. It is dragged and typed in the same way.
- Other values have a text box, a dropdown, a checkbox, a colour or a date.

You see the change while you drag, and it is one step to undo.

### Lists

A list, such as the shapes of a drawing, shows one row for each thing in it. Click a row to see more about it below the list.

| Button | Key | |
|---|---|---|
| **+** | | Add one. If there are several kinds, a menu asks which. |
| **−** | Delete | Remove the chosen one |
| **▴ ▾** | Alt+Up, Alt+Down | Move the chosen one |
| | F2, or double-click | Rename it |

A right-click on a row has the same choices.

### Add your own properties

**Custom Properties**, at the bottom, holds what you want to note about a Document, such as its status or a due date. Any
Document can have them, and so can each shape of a drawing.

1. Click **+** and pick a kind: Number, Factor, Percentage, Text, Dropdown, Checkbox, Colour or Date. A factor goes from 0 to 1.
2. Double-click its name to change it.
3. Set its value in the list.

Below the list you can change its type, and more that depends on the type: the lowest and highest number, the step and unit,
or the choices of a dropdown, one on each line.

They are saved with the Document. A plain file, such as `notes.txt` or `party.py`, has no place for them, so they go in a small
file beside it, `notes.txt.view.json`. Keep the two together.

## Undo History

Undo History lists every step, oldest first. Click one to go back or forward to it. The steps after it stay in the list, dimmed.

Rest the pointer on a step, or go to it with the arrow keys, to see a small picture of the window as it was then. A step that another one followed at once has
no picture until you go to it.

### Timelines

Undoing and then doing something else does not lose what you undid. The history splits into two **timelines**: the one you are
on, and the other, indented under the step where they part. Click any step in it to go there. Your newer work then becomes the
other timeline, so you can go back and forth between the two.

- The arrow in front of an indented timeline folds it to one line.
- Page Up and Page Down go to the end of the timeline made before or after this one.
- Redo follows the timeline you were on last.
- In a low, wide area the steps are in a row. A number after a step says how many other timelines leave from it; click it to
  pick one.
- **Edit › Undo History** lists the other timelines too.

Other timelines keep as many steps as your own: 200, unless you change **Undo Steps** in Preferences. The oldest go first.

### Commands

Under each step is the Command behind it, which is mainly useful for people writing Plugins. Click **Calls** to hide these.
**Run Again** repeats the current step.

![Undo History with the undone step Move shape indented as another timeline, and the picture in its tooltip](images/history.png)

## The Drawing Editor

The Drawing Editor is small, and mostly an example of what the app can do.

- **+ Add** adds a shape. **Delete**, the button or the key, removes the selected ones. Ctrl+A selects all.
- [Copy, paste and duplicate](documents.md#copy-and-paste) shapes with the usual keys, also to another Drawing.
- Drag a shape to move it. Hold Shift or Ctrl and click to select several.
- Change a shape's name, kind, position, size, colour and opacity in Properties.
- Where shapes overlap, right-click one to bring it to the front or send it back. Ctrl+] and Ctrl+[ move it one step.
- Click an empty place, and Properties shows the size and background of the canvas, and a list of the shapes. There you can
  also add, hide, reorder and remove them.

## For testing

The editor menu also has **Canvas Demo**, **Info** and **Crash Test**. They are for people building the app. You can hide them
by turning off **Demo Editors** in Preferences, but the Drawing Editor goes with them.
