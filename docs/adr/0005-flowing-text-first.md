# ADR-0005: Flowing text first, with an existing editor library

Status: accepted (2026-11), not built yet. The Flow editor will be an Editor type (a Plugin) in the framework.

## Context

Real pages (pagination, headers and footers, PDF that matches the screen) need
a custom text-layout engine. Done properly, including Chinese/Japanese input,
right-to-left text and screen readers, that is a year or more of solo work.

## Decision

The first release's word processor is flowing (scrolling) text built on an
existing MIT-licensed rich-text library (ProseMirror, Tiptap or Lexical,
chosen by a Phase 0 spike). PDF export uses the webview's print-to-PDF (ADR-0002), checked on each OS.

Real pages arrive later through the page model ([ADR-0001](0001-three-building-blocks.md)): a flow threads
through linked text frames on generated pages, not through the editor library.

## Consequences

- The first release ships in months, not years.
- Page layout in PDF export is basic until print layout lands.
- The editor library must support an embedded grid node; the spike tests this.
