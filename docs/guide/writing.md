# Writing

Everything you write goes in the **Text Editor**. It has two kinds of Document:

- **Text** is plain text: notes, lists, code. It keeps every character as you type it, and any
  [text file in your folder](documents.md#text-files-in-the-folder) opens as one. [Data](data-visualizer.md#your-data-is-a-code-file)
  can be edited as text here too.
- **Rich Text** adds headings, bold, lists, tables, links and pictures, for articles and reports. Its file is
  [Markdown](#a-rich-text-is-a-markdown-file) (`.md`), which many other programs read too.

## Text

**New Text** makes one. Type away: there is nothing to set up. The header counts lines and characters, and **Wrap** folds
long lines to fit the Area, or lets them run on.

### Make it Rich Text, and back

Click **Make Rich Text** in the header. If you typed signs such as `# Title` or `**bold**`, they become a heading and bold
text; everything else stays as it is. To start with Rich Text at once, choose **New Rich Text**.

To go back, choose **Make Plain Text** at the end of the style menu. The words, the signs of lists and the addresses of links
stay; formatting and pictures go. Ctrl+Z undoes either.

The two are saved as different files. If yours was saved already, the next save replaces it: `notes.txt` becomes
`notes.md`. To keep the old file, right-click it in the Outliner and choose **Duplicate** first.

## Rich Text

![Rich Text in the Text Editor, with its formatting buttons](images/writing.png)

### Format text

Select some text and use the buttons in the header, or these keys:

| Format | Keys |
|---|---|
| Bold | Ctrl+B |
| Italic | Ctrl+I |
| Underline | Ctrl+U |
| Strikethrough | Ctrl+Shift+X |
| Link | Ctrl+K |
| Code | the **<>** button |

To change a whole paragraph, use the style menu beside the Document's name: **Paragraph**, **Heading 1** to **3**, or
**Code block**.

### Type it instead

At the start of a line, type one of these and the line changes as you go. If you did not mean it, press Backspace
straight away.

| Type | For |
|---|---|
| `#` and a space | Heading 1 (`##` for Heading 2, `###` for Heading 3) |
| `-` or `*` and a space | Bulleted list |
| `1.` and a space | Numbered list |
| `>` and a space | Quote |
| three backticks (`` ` ``) | Code block |
| `---` | A line across the page |

In a list, **Tab** moves an item in and **Shift+Tab** moves it out. Press Enter on an empty item to leave the list.
**Shift+Enter** starts a new line in the same paragraph.

To carry on the numbers of an earlier list, click in the numbered list and type its **First number** in
[Properties](editors.md#properties). In Markdown, change the number itself.

### Links

- To add a link, select some words and press **Ctrl+K**, or click **Link** in the header, and type the address. Do the
  same on a link to change or remove it.
- To open one, hold **Ctrl** (⌘ on a Mac) and click it. Or put the cursor in it and press **Alt+Enter**. In a
  [Preview](#formatted-markdown-or-preview) a click is enough. Rest the pointer on a link to see where it goes before you
  open it.
- Web pages open in your browser. An address such as `notes/plan.txt` opens that file from your folder, starting where this
  Document is saved. One such as `#pictures` goes to the heading with that name.
- Ctrl+click also works in Markdown, and on addresses written out in plain text. While the cursor is in one, the header
  has an **Open Link** button.

### Pictures

- Click **Image** in the header, or drag a picture file into the text. You can also paste one.
- Click a picture to select it, and drag its handle to resize it.
- With a picture selected, Properties lets you set its exact width and a description. The description is for people who
  cannot see the picture. Clear the width to show it in its own size.
- To use another picture in its place, click **Replace…** beside **File** in Properties, or **Image** in the header. You can
  also paste one. The description and width stay.

### Tables

Click **Table** in the header to put one in. The first row is for the names of the columns.

- **Tab** goes to the next cell, **Shift+Tab** to the one before. Tab in the last cell adds a row.
- **Enter** goes to the cell below. In the last row it leaves the table, to write on under it.
- With the cursor in a table, **Table** is a menu: add or delete rows and columns, and put the text of a column on the left, in the
  middle or on the right.

A cell holds one paragraph, with formatting, links and pictures. **Shift+Enter** starts a new line in it.

### A Rich Text is a Markdown file

A new Rich Text is saved as a `.md` file, and any `.md` file in your folder opens as a Rich Text.

- Save changes only the words you edited. The rest of the file stays as it was written, also what another program wrote in it.
- Pictures you add are saved as files of their own, in an `images` folder beside it.
- A `.md` file can have HTML in it. What a Rich Text has no word for is shown as code, to edit or leave alone. The
  [Preview](#formatted-markdown-or-preview) shows what it means.
- Settings that some programs keep at the top of the file, between two lines of `---`, are there as a block of their own.
- Empty paragraphs are not kept: in Markdown there is no such thing.

Rich Texts saved before December 28, 2026 end in `.richtext.json`. They open and save as before. To change one, choose **Make It
a Markdown File** at the end of the style menu: the next save replaces the old file.

## Formatted, Markdown or Preview

![The same text as Markdown on the left and formatted on the right](images/markdown.png)

With a Rich Text, three buttons in the header choose how you see the same text:

- **Formatted** shows it as it will look, to write in.
- **Markdown** shows how it is written: `#` for a heading, `**` around bold text, `-` for a list item. The formatting
  buttons and keys work here too. **Ctrl+/** switches between this and Formatted.
- **Preview** is for reading. Nothing you click or type changes the text, and a click on a link opens it. You can still
  select, copy and find. By keyboard, **Tab** goes from link to link and **Enter** opens one.

To see two at once, [split the Area](window.md) and choose another one in each. Each follows the other shortly after you
stop typing.

- What you do not touch stays as it is written.
- Pictures show as `![…](…)`, or as `<img …>` if you gave them a width. Add them with the **Image** button. One from a web address is
  not loaded: you see its description.

## Find and Replace

![The Find and Replace bar](images/find.png)

- **Ctrl+F** finds text in the Document you are writing in. **Ctrl+H** also opens Replace.
- **Enter** goes to the next match and **Shift+Enter** to the one before.
- **Aa** matches upper and lower case exactly. **W** finds whole words only.
- **Replace All** is one step, so one Ctrl+Z undoes all of it.
- **Esc** closes the bar.

Find works on one Document at a time, in Text, Rich Text and Markdown.
