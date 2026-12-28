# Documents and saving

A **Document** is one thing you work on. There are six kinds:

| Kind | Editor | File name |
|---|---|---|
| **Text** | Text Editor: plain text | `.txt`, or any other text file |
| **Rich Text** | Text Editor, too: text with headings, lists, tables and pictures | `.md` |
| **Data** | Data Visualizer: lists, dictionaries, graphs | `.py`, `.json` or `.js` |
| **Drawing** | Drawing Editor: simple drawings | `.scene.json` |
| **Image** | [Image Editor](image-editor.md): icons, textures and pixel art | `.png` |
| **3D Scene** | [3D Viewer](3d-viewer.md): models, shapes and how they move | `.3d.json` |

## Make, switch and delete Documents

Editors that show a Document have a **Document selector** in the header, after the editor's name:

- the **document button** lists the open Documents that editor can show, so you can switch between them or duplicate one. For Text and Rich Text it also
  imports and exports.
- the **name** can be changed: click it and type
- **+** makes a new Document
- the **bin** deletes it. The Area is then empty, and offers a new Document or the others you have. Ctrl+Z brings the
  deleted one back.
- **Close**, in the menu of the document button, closes a saved Document and leaves its file alone

**New** in the File menu makes a Document of any kind.

The [Outliner](editors.md#the-outliner) shows every open Document of every kind. Clicking one there selects it, so that
Properties and the File menu use it. To see it in an editor, double-click it or press **Enter**.

It opens in the editor made for its kind that you used last. If there is none on screen, the largest Area becomes one, and
Ctrl+Z brings back what was there. [Preferences](customizing.md#app) can open it beside what is there instead, in another
Workspace, or in a new window.

Two Areas can show the same Document. A change in one appears in the other.

## Save your work in a folder

The app saves into a folder, called the **Project**. Each Document is one file in it. This needs Chrome, Edge or the
desktop app.

- **File › Save** (Ctrl+S) writes every Document that has changed. The first time, it asks for a folder.
- **File › Save As…** (Ctrl+Shift+S) writes all of them to another folder.
- **File › Open Folder…** (Ctrl+O) opens a folder you saved before, with every Document in it.
- **File › Open Recent…** lists the folders you had open before. Two with the same name also say when you opened them last.
- **File › New Project** closes everything and starts empty. It has no folder until you save.

An orange dot marks what is not saved yet: in the Outliner, and beside the Project's name at the top left.

You can arrange the folder in the [Outliner](editors.md#arrange-the-folder) too: make folders, and move, rename or delete
anything in it. Save does the same to the folder on your disk.

Good to know:

- Opening another folder, or starting a new Project, closes the Documents you have open. If any have unsaved changes, the app asks first.
- Deleting a Document removes its file the next time you save. Until then, Ctrl+Z brings back both.
- Other [text files](#text-files-in-the-folder) open when you double-click them. Nothing else in the folder is touched, unless you move, rename or delete them yourself. Save asks before it deletes
  one, because it is then gone for good: it does not go to the recycle bin.
- **Save As** copies your Documents and their pictures to the other folder, not the other files. The folder you leave stays as it was
  at the last save.
- Files saved before December 2026 that end in `.flow.json`, `.text.json` or `.data.json` still open. They become
  `.richtext.json`, `.txt` and `.py` at the next save. A `.richtext.json` is a [Rich Text](writing.md#a-rich-text-is-a-markdown-file) too.
- If another program changes the file of a Document you have open, the app reads it again when you come back to its window.
  If you changed it here as well, Save asks before it writes over the other version.
- If the app closes with unsaved changes, they are there when you open it again. They are kept on this computer only, or
  in this browser, so save to a folder anything you want to keep.

### Text files in the folder

Double-click any text file in the [Outliner](editors.md#the-outliner), such as a `.txt` or `.csv` file or source code,
to open it in the Text Editor. An `.md` file opens there as a [Rich Text](writing.md#a-rich-text-is-a-markdown-file). A `.py`, `.json` or `.js` file with data in it opens in the
[Data Visualizer](data-visualizer.md#your-data-is-a-code-file), and **Open in Text Editor** in its right-click menu shows it as text. That goes for the `.json` files of a [Plugin](data-visualizer.md#the-files-of-a-plugin) too, if it has no editor of its own for them. Save writes back exactly what you see, and changes nothing else in the file.

- Files like these open when you ask, not with the folder. That includes a Text, Rich Text or Data you saved here before.
- Which editor opens which files is [yours to choose](customizing.md#file-types).
- Such a Document goes by its whole file name. Give it a name with another ending and the file gets that too. A new Text
  is saved as `.txt`, a new Rich Text as `.md` and new Data as `.py`, unless the name already has an ending, such as `to do.md`.
- A file has to be text in UTF-8, as nearly all are, and no bigger than 2 MB. The app says so if it is not. A `.txt`, `.md` or
  `.html` file in another character set can be [imported](#import-files) instead, which makes a copy.

## Copy and paste

The same keys work everywhere: on shapes, on values and collections, on the nodes of a graph, and on text. They are also in the
**Edit** menu and when you right-click.

| Keys | What they do |
|---|---|
| Ctrl+X, Ctrl+C, Ctrl+V | Cut, copy and paste what is selected |
| Ctrl+D | Duplicate it, without using the clipboard |
| Delete | Delete it |
| Ctrl+A | Select all, in a Drawing or a text |

- You can paste into another Document of the same kind. A copy gets a name of its own, such as *Sun 2*, and is selected.
- In Data, a value goes after the selected one, or at the end of the selected collection. With nothing selected, it goes back to
  where it was copied from. A copied collection becomes a new one at the end.
- Text from other apps can be pasted into Data: one value, a list such as `1, 2, 3`, or cells from a spreadsheet, which come in
  row by row. What you copy here is plain text in other apps.
- To copy a whole Document, right-click it in the Outliner and choose **Duplicate**.

If something does not fit, such as a value in a Drawing, the app says why and changes nothing.

## Undo

**Ctrl+Z** undoes and **Ctrl+Shift+Z** (or Ctrl+Y) redoes. There is one history for everything: every Document, and
the window's layout. The [Undo History](editors.md#undo-history) editor lists all the steps and can jump to any of them.
If you undo and then do something else, what you undid is [still there](editors.md#timelines).

The app keeps the last 200 steps. You can change this in Preferences. The history is cleared when the app closes or you open
another folder.

## Import files

Use **File › Import Document…**, or drop files or a folder on the window.

| File | Becomes |
|---|---|
| Plain text (`.txt`) | a Text, which you can [make Rich Text](writing.md#make-it-rich-text-and-back) |
| Markdown (`.md`) | a Rich Text |
| HTML (`.html`) | a Rich Text |
| Data (`.py`, `.json`, `.js`) | [Data](data-visualizer.md#your-data-is-a-code-file) |
| A picture (`.png`, `.jpg`, `.webp`, `.gif`, `.bmp`) | an [Image](image-editor.md). A large one is made smaller |
| A 3D model (`.glb`, `.gltf`, `.fbx`, `.obj`, `.stl`, `.ply`) | a [3D Scene](3d-viewer.md#open-a-model) with the model in it |

Pictures inside the files come along, and so do pictures beside them if you drop them too. Dropping the whole folder is
the easiest way. Importing makes a copy: the original file never changes. To edit a text file itself, put its folder in the
Project and [open it there](#text-files-in-the-folder).

A table comes in as a table. Cells that were one over several columns or rows become the first of them, with empty ones beside it.

## Export and print

First click in the Document you want. Then use the File menu:

- **Export as Markdown…**, **HTML…** or **Plain Text…** writes a copy for other apps.
- **Export as PDF…** makes a PDF. In the Windows app it saves a file. Elsewhere the print dialog opens, where you choose
  to save as PDF.
- **Print…** (Ctrl+P) prints.

Text and Rich Text can be exported and printed. Data, Drawings and 3D Scenes cannot yet. A Text exports as plain text only.

The paper size and page numbers are in **Edit › Preferences…**, under **App**.
