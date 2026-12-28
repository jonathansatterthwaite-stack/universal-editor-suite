# Making it yours

Open **Edit › Preferences…**. Changes apply at once, in every window, and Ctrl+Z does not undo them.

![Preferences](images/preferences.png)

## App

| Setting | What it does |
|---|---|
| **Reduced Motion** | Turns animations off or on, or follows your computer's setting |
| **Open Documents In** | Where a Document goes when no editor on screen is made for it: the largest Area, a part of the largest Area, a Workspace that has an editor for it, or a new window |
| **Undo Steps** | How many steps Undo remembers (10 to 1000) |
| **Undo Pictures** | Keep a small picture of the window with each step, for the [Undo History](editors.md#undo-history) |
| **Paper Size** and **Page Numbers** | For printing and PDFs |
| **Tooltips** and **Tooltip Delay** | Whether hints show when the pointer rests on a button, and how soon |
| **Command Tooltips** | Adds the Command's name to hints, for people writing Plugins |
| **Resolution Scale** | Makes everything larger or smaller. Desktop app only: in a browser, use its zoom. |

## File Types

Each editor has a box with the endings of the files it opens, such as `.md, .markdown, .txt, *` for the Text Editor. The `*` is
every other text file. A Plugin's editor is in the list too.

- Type an ending in another box to move it there. It leaves the box it was in.
- The longest ending wins: `.units.json` in one box goes before `.json` in another.
- What is open stays as it is. A new choice counts from the next time a file is opened.
- **Use the Defaults** brings back what the editors chose themselves.

You can also right-click a file in the Outliner and choose **Open .md Files In…** (or whatever it ends in). If an editor cannot
read a file, it says so and changes nothing.

## Theme

Choose **Dark** or **Light**. Under **Theme Colours** you can change every colour, with a reset for each. **Export…** saves
your colours as a file, and **Import…** loads one.

## Keyboard shortcuts

Open **Keymap** to see them all.

1. Click a shortcut.
2. Press the new keys. Backspace removes the shortcut, and Esc leaves it as it was.

The list says if something else uses the same keys. You can also give a shortcut to a Command that has none. To start
again, press F3 and choose **Reset Keymap**.

## Plugins

Every editor is a Plugin. The **Plugins** panel lists them, and you can turn off the ones you do not use. Turning one off does
not delete your Documents.

To add one from someone else:

1. Get the Plugin's folder. It has a file called `plugin.json` in it.
2. Click **Install Plugin…** and choose the folder.
3. Read what it asks for, and confirm.

**Only install Plugins you trust.** A Plugin runs inside the app and can do what the app can do.

Writing your own? **Link Plugin Folder…** runs a Plugin from where it is and reloads it when you save. Start from the
[Sticky Note example](../../examples/sticky-note/README.md).
