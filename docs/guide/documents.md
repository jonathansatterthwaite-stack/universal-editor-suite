# Documents and saving

A **Document** is one thing you work on. There are four kinds:

| Kind | Editor | File name |
|---|---|---|
| **Text** | Text Editor: plain text | `.text.json` |
| **Rich Text** | Text Editor, too: text with headings, lists and pictures | `.richtext.json` |
| **Data** | Data Visualizer: lists, dictionaries, graphs | `.data.json` |
| **Drawing** | Drawing Editor: simple drawings | `.scene.json` |

## Make, switch and delete Documents

Editors that show a Document have a **Document selector** in the header, after the editor's name:

- the **document button** lists the open Documents that editor can show, so you can switch between them or duplicate one. For Text and Rich Text it also
  imports and exports.
- the **name** can be changed: click it and type
- **+** makes a new Document
- the **bin** deletes it. The Area is then empty, and offers a new Document or the others you have. Ctrl+Z brings the
  deleted one back.

**New** in the File menu makes a Document of any kind.

The [Outliner](editors.md#the-outliner) shows every open Document of every kind. Clicking one there selects it, so that
Properties and the File menu use it. To see it in an editor, double-click it or press **Enter**.

It opens in the editor of its kind that you used last. If there is none on screen, the app says so, and shows the Document in
the next one you open.

Two Areas can show the same Document. A change in one appears in the other.

## Save your work in a folder

The app saves into a folder, called the **Project**. Each Document is one file in it. This needs Chrome, Edge or the
desktop app.

- **File › Save** (Ctrl+S) writes every Document that has changed. The first time, it asks for a folder.
- **File › Save As…** (Ctrl+Shift+S) writes all of them to another folder.
- **File › Open Folder…** (Ctrl+O) opens a folder you saved before, with every Document in it.

An orange dot marks what is not saved yet: in the Outliner, and beside the Project's name at the top left.

You can arrange the folder in the [Outliner](editors.md#arrange-the-folder) too: make folders, and move, rename or delete
anything in it. Save does the same to the folder on your disk.

Good to know:

- Opening another folder closes the Documents you have open. If any have unsaved changes, the app asks first.
- Deleting a Document removes its file the next time you save. Until then, Ctrl+Z brings back both.
- Other files in the folder are left alone, unless you move, rename or delete them yourself. Save asks before it deletes
  one, because it is then gone for good: it does not go to the recycle bin.
- **Save As** copies your Documents and their pictures to the other folder, not the other files. The folder you leave stays as it was
  at the last save.
- Files saved before December 2026 that end in `.flow.json` still open. They become `.richtext.json` at the next save.
- If the app closes with unsaved changes, they are there when you open it again. They are kept on this computer only, or
  in this browser, so save to a folder anything you want to keep.

## Undo

**Ctrl+Z** undoes and **Ctrl+Shift+Z** (or Ctrl+Y) redoes. There is one history for everything: every Document, and
the window's layout. The [Undo History](editors.md#undo-history) editor lists all the steps and can jump to any of them.

The app keeps the last 200 steps. You can change this in Preferences. The history is cleared when the app closes or you open
another folder.

## Import files

Use **File › Import Document…**, or drop files or a folder on the window.

| File | Becomes |
|---|---|
| Plain text (`.txt`) | a Text, which you can [make Rich Text](writing.md#make-it-rich-text-and-back) |
| Markdown (`.md`) | a Rich Text |
| HTML (`.html`) | a Rich Text |

Pictures inside the files come along, and so do pictures beside them if you drop them too. Dropping the whole folder is
the easiest way. Importing makes a copy: the original file never changes.

Tables are not supported yet, so they come in as plain text in columns.

## Export and print

First click in the Document you want. Then use the File menu:

- **Export as Markdown…**, **HTML…** or **Plain Text…** writes a copy for other apps.
- **Export as PDF…** makes a PDF. In the Windows app it saves a file. Elsewhere the print dialog opens, where you choose
  to save as PDF.
- **Print…** (Ctrl+P) prints.

Text and Rich Text can be exported and printed. Data and Drawings cannot yet. A Text exports as plain text only.

The paper size and page numbers are in **Edit › Preferences…**, under **App**.
