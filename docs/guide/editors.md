# The other editors

## The Outliner

The Outliner lists what is open. The button beside its name switches between two views.

**Documents** shows every Document, with what is inside it: the headings of a Rich Text, the shapes of a Drawing, the collections in Data.

- Click something to select it. Hold Ctrl or Shift to select several things in the same Document.
- Press **Enter** to show the selected Document in an editor. You can also right-click it and choose **Show in Editor**.
- Double-click a Document, or press **F2**, to rename it.
- Press **Delete** to delete a Document.
- Right-click for more, such as duplicating and exporting.
- The **+** in the header makes a new Document of any kind, and shows it.

**Files** shows the folder your Project is saved in. Document files are marked. Double-click one, or press
**Enter**, to show it in an editor. Other files are listed too, but cannot be opened here.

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
- Set the size and background of the canvas in Properties, with **Document** chosen.

## For testing

The editor menu also has **Canvas Demo**, **Info** and **Crash Test**. They are for people building the app. You can hide them
by turning off **Demo Editors** in Preferences, but the Drawing Editor goes with them.
