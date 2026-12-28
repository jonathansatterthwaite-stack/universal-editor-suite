# Chimerikal user guide

Chimerikal is one app for many kinds of document: text with pictures, data structures, simple drawings, images, 3D models and plain text.
Its window works like Blender's. It is divided into tiles called **Areas**, and each Area can show any editor.

![The Writing Workspace: the Text Editor on the left, with the Outliner and Properties on the right](images/writing.png)

## Open the app

| How | What to do |
|---|---|
| **Try it in a browser** | Open the [demo](https://jonathansatterthwaite-stack.github.io/universal-editor-suite/demo/). It comes with example Documents. |
| **Windows, from the source code** | Install [Node.js](https://nodejs.org) and [Rust](https://rustup.rs), then double-click `run-desktop.bat`. The first start can take a few minutes. |
| **Mac or Linux, from the source code** | Install the same two, then run `npm install` and `npm run tauri:dev`. This has not been tried on those systems yet. |

There is no installer to download yet.

The browser and the desktop app work the same way, with a few differences:

- Opening and saving a folder needs Chrome, Edge or the desktop app.
- Only the Windows app saves a PDF directly. Elsewhere, the print dialog does it.
- A browser may block the app's extra windows until you allow pop-ups for the site.

## Your first five minutes

1. **Pick a Workspace.** Click **Writing** in the tabs at the top. A Workspace is a saved arrangement of the window.
2. **Make a Document.** Click **New Rich Text** in the large Area. (If a Document is already open there, click **+** beside its name.)
3. **Write.** Type `# ` (a hash and a space), then a title, then press Enter and type some text.
4. **Look around.** Your heading appears in the **Outliner** on the right. Click it there, and **Properties** shows its details.
5. **Change the window.** Drag the line between two Areas to resize them. Press **Ctrl+Z** to undo, which works for the layout too.
6. **Save.** Press **Ctrl+S** and choose an empty folder. Each Document becomes a file in it.

If you get lost, press **F3** and type what you want to do. Command Search finds anything that is in a menu.

## The pages

1. [The window](window.md): Areas, Workspaces and extra windows
2. [Documents and saving](documents.md): making, saving, undoing, importing, exporting and printing
3. [Writing](writing.md): the Text Editor, plain and rich text, Markdown, and Find and Replace
4. [The Data Visualizer](data-visualizer.md): see and edit data structures, graphs and algorithms
5. [The 3D Viewer](3d-viewer.md): look at models, play and blend their animations, and make your own motion
6. [The Image Editor](image-editor.md): paint icons and textures, dot by dot
7. [The other editors](editors.md): the Outliner, Properties, Undo History and the Drawing Editor
8. [Making it yours](customizing.md): Preferences, themes, shortcuts and Plugins
9. [Keyboard shortcuts](shortcuts.md)

On a Mac, press **Cmd** where this guide says Ctrl, except for **Ctrl+Space**.

Something wrong or missing? Use **Help › Report a Bug**.
