# Example Documents

Example Documents for trying the editors: Data Visualizer data, a Drawing, a 3D Scene, and a Text and a Rich Text
for the Text Editor.

- They are offered under **New** (the Document selector's menu, the Outliner's **+** and right-click menu), and the
  ones marked `open` in `plugin.json` are opened when the app starts with no saved session (a first run, or `?fresh`).
- Only development builds have this Plugin: `npm run dev`, `npm run tauri:dev` and `run-desktop.bat`. `npm run build`
  and `npm run tauri:build` leave it out. Set `VITE_EXAMPLES=1` to build with it (the GitHub Pages demo does).
- Each example is a Document file in `project/`. To change one, open that folder in the app (File › Open Folder…),
  edit it and Save. A new file needs a line in `plugin.json` and one in `src/index.ts`.
- The data examples are Python files. Where one is shown as a graph, its settings are beside it, in a `.py.view.json` file.

- The creature in the 3D scene was made for this project by `scripts/make-strider.mjs`. After a change there, run it from
  the top folder: `node plugins/example-documents/scripts/make-strider.mjs`.
