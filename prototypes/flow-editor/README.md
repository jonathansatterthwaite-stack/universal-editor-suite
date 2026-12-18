# PROTOTYPE: which library for the Flow editor?

Throwaway code for ADR-0005. It stays on the branch `prototype/flow-editor`; only the decision goes to `main`.

**Question:** ProseMirror, Tiptap or Lexical, for flowing text with an embedded grid, our own Undo, Chinese and
Japanese input, right-to-left text and screen readers, as an Editor type that can also sit in a child window?

**Answer: ProseMirror.**

## Run it

    npm install
    npm run dev                                                 # then http://127.0.0.1:5173/?fresh&layout=flow
    node prototypes/flow-editor/drive.mjs [pm|lex|all] [test]   # the checks, in a headless Edge
    node prototypes/flow-editor/measure.mjs                     # bundle sizes, and steps as operations

The editors are in `plugins/flow-spike`: `pm.ts` and `lex.ts` are the two engines, the rest is shared.

## Results (2026-12-18)

| | ProseMirror | Lexical |
|---|---|---|
| Checks passed | 54 of 54 | 53 of 54, after the four workarounds below |
| Failed on the first run, not counting faults in the checks | 0 | 8 |
| Changes | Steps: JSON, with inverses | Whole states |
| Size of this spike's editor, minified and gzipped | 72 KB | 104 KB |
| Open 26,000 words (three runs of three) | 36–58 ms | 25–41 ms |
| Key to painted, median | 10–12 ms | 11–14 ms |
| A change arriving, with two Areas following | 3.5–3.8 ms | 5.7–6.4 ms |

Speed does not decide it: both are quick enough.

Tiptap (core and starter kit, without a grid) is 133 KB. It is ProseMirror underneath, so it was measured but not driven.

18,823 random ProseMirror steps were sent through JSON, replayed, and undone by their inverses; every document came out
equal. One typed word is 98 bytes as a step; the 26,000-word Document is 187 KB.

Lexical's workarounds, marked in `lex.ts`:

1. Focus the editor before moving out of a cell, or the caret stays in the cell.
2. Attach again after the shell moves an Area to its child window, since Lexical keeps the first window. Without it,
   Enter, Ctrl+B and paste fail there.
3. Keep keys pressed in a cell away from the editor, or Ctrl+A in a cell does not select the cell.
4. Carry the caret over a change from outside by hand. No way to apply a difference was found in the library.

Still failing: a word being composed while another Area changes the Document lands in the wrong paragraph. One more
attempt at it lost the word instead.

## What this does not show

- Only Edge was tested, which is the engine of WebView2. WKWebView (macOS) and WebKitGTK (Linux) were not.
- Composition came through DevTools, not from a real input method.
- The accessibility tree was read, not a screen reader's speech.
- The Lexical side was written from its docs and source, without earlier experience of it; an expert might need fewer
  workarounds.
