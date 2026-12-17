# Sticky Note: an example plugin

A plugin written outside the app: [plugin.json](plugin.json) says what it adds, and [main.js](main.js) is its code.
It adds a **Sticky Note** editor, an Edit › Sticky Note: Insert Date Command (Ctrl+Shift+D, or ⇧⌘D on a Mac), and a Note Color
preference.

## Try it

In the app (Chrome, Edge, or the desktop app), open **Edit › Preferences…**, and in the **Plugins** panel:

- **Install Plugin…** and pick this folder. The app copies it into its Plugins folder, and the editor appears in
  every Area's editor menu.
- Or **Link Plugin Folder…** and pick this folder, to write a plugin: the app runs it from here and loads it again
  each time you save `plugin.json` or `main.js`, keeping each note's text.

## What a plugin folder needs

- `plugin.json`: the manifest (docs/PLAN.md §6.1). `apiVersion` must match the app's Plugin API, and `main`
  names the code.
- The code: **one ES module with no imports**, exporting `editors`, `documentKinds` and `activate` as it needs.
  Write it in TypeScript with any UI library, and bundle it into one file, for example
  `esbuild src/index.ts --bundle --format=esm --outfile=main.js`. The types are in `@chimerikal/plugin-api`.
- `permissions` in the manifest for what it uses: `files` to open folders through `ctx.files`.
