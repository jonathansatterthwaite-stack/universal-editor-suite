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
  [text file](documents.md#text-files-in-the-folder). Other files, such as pictures, are listed but cannot be opened here.
- Right-click for more, such as duplicating and exporting.

### Arrange the folder

- **Make a folder:** right-click where it should go and choose **Folder**, then type its name.
- **Make a Document:** right-click a folder and choose a kind. The **+** in the header does the same for the folder you are in.
- **Rename:** press **F2**.
- **Move:** drag it to another folder, or to the empty space below to put it in the top folder. You can also right-click it and choose **Move to Folder…**.
- **Delete:** press **Delete**.

**Nothing on your disk changes until you save.** Until then, an orange dot marks what is new, moved, renamed or changed, and what
you deleted is crossed out. Point at one to see what Save will do. Ctrl+Z undoes any of it.

## Properties

Properties shows the details of what you select, and lets you change most of them. Grey values are only for reading.

The button beside its name chooses what to show:

- **Selected item**: whatever is selected
- **Document**: the Document you are working in
- **Preferences**: the app's settings

Click the **pin** to keep showing the same thing while you select others.

## Undo History

Undo History lists every step, oldest first. Click one to go back or forward to it. The steps after it stay in the list until
you make a new change.

Under each step is the Command behind it, which is mainly useful for people writing Plugins. Click **Calls** to hide these.
**Run Again** repeats the current step.

![Undo History and the Drawing Editor](images/history.png)

## The Drawing Editor

The Drawing Editor is small, and mostly an example of what the app can do.

- **+ Add** adds a shape. **Delete**, the button or the key, removes the selected ones. Ctrl+A selects all.
- Drag a shape to move it. Hold Shift or Ctrl and click to select several.
- Change a shape's name, kind, position, size and colour in Properties.
- Where shapes overlap, right-click one to bring it to the front or send it back. Ctrl+] and Ctrl+[ move it one step.
- Set the size and background of the canvas in Properties, with **Document** chosen.

## For testing

The editor menu also has **Canvas Demo**, **Info** and **Crash Test**. They are for people building the app. You can hide them
by turning off **Demo Editors** in Preferences, but the Drawing Editor goes with them.
