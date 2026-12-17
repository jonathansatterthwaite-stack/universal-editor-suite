# ADR-0007: Installed plugins are a folder with one ES module

Status: accepted (2026-12-15), built (milestone 5).

## Context

Until now every Plugin was built into the host app: listed in `apps/desktop/src/main.ts` and bundled by Vite.
Milestone 5 asks for a Plugin written outside the repo to install and run, for a way to turn Plugins on and off,
for permissions, and for reloading a Plugin while it is being written. The app runs in a browser and in the desktop
app's WebView2, so a Plugin's code has to arrive as JavaScript that a webview can run, with no bundler at hand.

## Decision

- **What a plugin is:** a folder with `plugin.json` (the manifest, PLAN.md §6.1) and its code, named by `main`.
  The code is **one ES module with no imports**: it is read as text and imported from a `blob:` URL, where there is
  nothing to import from. Authors bundle a larger plugin into one file (esbuild, Vite library mode). Types come
  from `@chimerikal/plugin-api`, at build time only.
- **The Plugins folder** holds installed plugins, one folder each, named by the plugin's id. In the desktop app it
  is `plugins` in the app-data folder (Rust commands `plugins_list`, `plugin_read`, `plugin_write`,
  `plugin_remove`), and a folder dropped there by hand is found at the next start. In the browser it is the site's
  private storage (OPFS). **Install Plugin…** copies a picked folder's manifest and code in, after the user agrees.
- **Linked plugins** run from a folder the user picked, read through the files service, and are loaded again
  whenever `plugin.json` or the code changes (checked every second). Linked folders are remembered; the browser
  asks for access again after a restart.
- **On and off:** any plugin can be turned off in Edit › Preferences › Plugins, except the one that shows
  Preferences. Which are off, and the linked folders, are kept in `plugins.json` next to `userprefs.json`.
  Turning a plugin off, removing it, replacing it and reloading it are the same steps: close its editors keeping
  their state, take it out of the registry (`PluginRegistry.remove`: deactivate, and remove its Commands, keys,
  menu items and settings), put the new one in, and open the editors again. An editor whose plugin is gone shows the
  Placeholder, which says whether the plugin is turned off or not installed.
- **Permissions** are listed in the manifest, shown when installing or linking, and checked by the host where
  it hands out a service. Only `files` exists: without it, `ctx.files` says it is unavailable and refuses every
  call. An unknown permission makes the manifest invalid.
- The **desktop CSP** allows `script-src 'self' blob:`, and nothing else is loosened.

## Alternatives

- **Serve the plugin's files over a custom protocol** (Tauri's asset protocol): relative imports and assets would
  work, but the browser has no equivalent, and the scope would let the webview read the whole Plugins folder.
- **Rewrite imports between blob URLs:** lets a plugin be several files, at the cost of a module loader inside
  the app. Bundling does the same job before the plugin ships.
- **Run plugins in iframes or Workers** (PLAN.md §6.4, later): the real sandbox. The host API is already
  message-shaped for it; v1 keeps the trusted model of Blender add-ons and Obsidian plugins, and says so when
  installing.
- **Keep which plugins are off as a Preference:** settings have no list type, and the list must be read before any
  plugin declares its settings.

## Consequences

- A plugin written anywhere, in any language that compiles to one ES module, installs and runs. The Sticky Note
  example (`examples/sticky-note`) is plain JavaScript with no build step.
- A plugin cannot ship images, fonts, WebAssembly or code-split chunks as separate files yet; it inlines them.
- Permissions are consent and a check on the host's services, not a sandbox: a plugin's code can still reach the
  page's own APIs, as the install prompt says.
- Undo steps made by a plugin's Commands stay in the history when it is turned off; they change Document data, so
  Undo still works on them.
