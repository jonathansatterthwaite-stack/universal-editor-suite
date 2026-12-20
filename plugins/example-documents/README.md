# Example Documents

Example Documents for trying the editors: Data Visualizer data, a Scene for Shapes, and a Flow and a Text for the Flow editor.

- They are offered under **New** (the Document selector's menu, the Outliner's **+** and right-click menu), and the
  ones marked `open` in `plugin.json` are opened when the app starts with no saved session (a first run, or `?fresh`).
- Only development builds have this Plugin: `npm run dev`, `npm run tauri:dev` and `run-desktop.bat`. `npm run build`
  and `npm run tauri:build` leave it out. Set `VITE_EXAMPLES=1` to build with it (the GitHub Pages demo does).
- Each example is a Document file in `project/`. To change one, open that folder in the app (File › Open Folder…),
  edit it and Save. A new file needs a line in `plugin.json` and one in `src/index.ts`.
