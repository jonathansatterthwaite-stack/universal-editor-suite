# ADR-0002: Electron and TypeScript only

Status: accepted (2026-11)

## Context

The app must run on Windows, macOS and Linux from the first release, with
identical editing and rendering behaviour. It is built by one developer and
meant to attract contributors.

## Decision

- Electron, so every OS runs the same Chromium.
- TypeScript only. Rust/WASM is introduced later only where profiling shows a
  need (expected: pixel processing). Formulas use IronCalc's prebuilt WASM
  package, which needs no Rust in this repo.

## Alternatives

- Tauri: smaller binaries, but each OS has a different webview, so text
  editing and rendering differ.
- A Rust core from day one: faster native tooling, but two toolchains and a
  JS/Rust boundary before the speed is needed.

## Consequences

- Installers around 100–150 MB and higher memory use than native apps.
- One toolchain for building, testing and contributing.
