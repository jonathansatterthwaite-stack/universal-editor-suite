# ADR-0002: Tauri 2 and TypeScript

Status: accepted (2026-12). Replaces the first version of this record (2026-11),
which chose Electron.

## Context

The app must run on Windows, macOS and Linux. It is built by one developer and
meant to attract contributors, including Plugin authors. The first plan chose
Electron so every OS would run the same Chromium. The framework was then built on
Tauri 2 ([PLAN.md §2](../PLAN.md)), and it works.

## Decision

- Tauri 2: a Rust host with the system webview (WebView2 on Windows, WKWebView on
  macOS, WebKitGTK on Linux).
- TypeScript for the app, the shell and every Plugin. Rust stays in the Tauri host
  (`apps/desktop/src-tauri`) and is used for native work (files, SQLite) or where
  profiling shows a need (expected: pixel processing). Formulas use IronCalc's
  prebuilt WASM package.
- The core packages contain nothing specific to Tauri. Changing the shell later
  would replace only `apps/desktop` and a small platform adapter.

## Alternatives

- Electron: identical rendering and editing everywhere, but installers about
  100 MB larger and higher memory use.
- A Rust core from day one: faster native tooling, but two toolchains and a
  JS/Rust boundary for every feature before the speed is needed.

## Consequences

- Small installers and low memory use.
- Each OS has a different webview, so text input, rendering, spellcheck and
  print-to-PDF differ and must be tested on each OS.
- A Rust toolchain (rustup) is needed to build the desktop app, though not to
  work on the shell or on Plugins in the browser.
