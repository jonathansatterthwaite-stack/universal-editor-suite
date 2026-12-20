# ADR-0001: Three building blocks instead of five editors

Status: accepted (2026-11)

## Context

A suite of word processor, spreadsheet, slides, vector and image editors is
five products' worth of work, and it is started by one developer. Much of that
work repeats itself: slides are pages, vector and pixel editing both happen on a
canvas, document tables and spreadsheets are both grids.

## Decision

Model every file with three content types and one mode:

- **Flow**: rich text. (Shown as **Text** since 2026-12-20: plain Text is the base, and Rich Text is built on it.)
- **Grid**: cells holding one value each, with whole-cell styling.
- **Page**: a fixed-size canvas with vector and pixel layers.
- **Present**: a mode that shows pages full screen, one at a time.

Familiar features are compositions of these: slides are pages + Present;
masters, letterheads and headers/footers are a shared template layer;
document tables are grids in a flow; charts are generated vector groups linked
to a grid range; print layout is a flow threaded through text frames on pages.

## Consequences

- One canvas editor instead of separate vector and image editors.
- No separate chart, master, or header/footer subsystems.
- Grid cells cannot hold rich text (no lists, paragraphs, or mixed formatting).
- Present mode is deliberately minimal: no speaker notes, presenter view,
  transitions, or animations.
- New features should be expressed with these blocks before adding a concept.
  This is the generality review every feature goes through
  ([PLAN.md §1.1](../PLAN.md)).
- Each block is a Document kind with its own Editor type, a Plugin in the
  framework ([PLAN.md](../PLAN.md)), so any Area can show it.
