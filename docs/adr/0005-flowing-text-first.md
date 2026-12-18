# ADR-0005: Flowing text first, with an existing editor library

Status: accepted (2026-11); library chosen 2026-12-18: **ProseMirror**. Its text is built (`plugins/flow`), as an Editor type in the framework; with images; grids in the text are not.

## Context

Real pages (pagination, headers and footers, PDF that matches the screen) need
a custom text-layout engine. Done properly, including Chinese/Japanese input,
right-to-left text and screen readers, that is a year or more of solo work.

## Decision

The first release's word processor is flowing (scrolling) text built on an
existing MIT-licensed rich-text library, **ProseMirror**, used directly (see [Choosing the library](#choosing-the-library)). PDF export uses the webview's print-to-PDF (ADR-0002), checked on each OS.

Real pages arrive later through the page model ([ADR-0001](0001-three-building-blocks.md)): a flow threads
through linked text frames on generated pages, not through the editor library.

## Consequences

- The first release ships in months, not years.
- Page layout in PDF export is basic until print layout lands.
- The grid in a flow is our own component inside one ProseMirror node, so `prosemirror-tables` is not needed.
- ProseMirror's own history plugin is not used: the app has one Undo history ([ADR-0003](0003-single-writer-operation-log.md)).

## Choosing the library

The Phase 0 spike built the same small Flow editor on ProseMirror and on Lexical, as Editor types in this framework,
and ran the same 54 checks on both in a headless Edge with real key, mouse and composition events. The code, the checks
and how to run them are on the branch
[`prototype/flow-editor`](https://github.com/jonathansatterthwaite-stack/universal-editor-suite/blob/prototype/flow-editor/prototypes/flow-editor/README.md),
which is not merged.

| | ProseMirror | Lexical |
|---|---|---|
| Checks passed | 54 of 54 | 53 of 54, after four workarounds (8 failed at first) |
| A change | Steps: small JSON, each with an inverse | A whole new state |
| Editor size, gzipped | 72 KB | 104 KB |
| Typing in 26,000 words, key to screen | 10–12 ms | 11–14 ms |

The checks cover one Undo step for each pause in typing, two Areas on one Document, an embedded grid (focus, Tab,
arrows, selecting over it), composition, right-to-left text, the accessibility tree, copy and paste, and an editor in a
child window.

Why ProseMirror:

- **Its changes are small pieces of data.** A step is JSON and can be undone by its inverse. In a test, 18,823 random
  steps were sent through JSON, replayed and undone, and every document came out equal. One typed word is 98 bytes; the
  whole 26,000-word Document is 187 KB. Undo does not depend on this: since the same day, the app works out what
  changed for every kind of Document ([PLAN.md §7.2](../PLAN.md)). It stays useful for sending changes between Areas
  and keeping carets in place.
- **It takes changes from outside well.** With Lexical, a change from another Area while a word is being composed put
  that word in the wrong paragraph, and we did not find a fix.
- **It works in our child windows as it is.** Lexical stays with the window it was first attached to.

Why not Tiptap: it is ProseMirror with a layer of its own commands and extensions. We have our own Commands, keymap and
Plugins, so the layer would do that work twice, and it is larger (133 KB, without a grid).

Speed did not decide it: both are fast enough.

**Not shown by the spike, to check while building the editor:** WKWebView on macOS and WebKitGTK on Linux; a real input
method (composition was simulated through DevTools); a real screen reader (only the accessibility tree was read).

ProseMirror's GitHub repository is archived because development moved to
<https://code.haverbeke.berlin/prosemirror/prosemirror>, which the npm packages point to. It is MIT-licensed.
