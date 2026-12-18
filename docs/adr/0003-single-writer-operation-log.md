# ADR-0003: One writer per file, with an operation log

Status: accepted (2026-11)

## Context

The first plan proposed a CRDT (Loro) so edits from several people or devices
could merge. Nobody needs that yet, and a CRDT costs memory on large grids and
is a hard dependency to replace.

## Decision

A file has one writer at a time. Every edit is a Command with arguments and one
Undo step. No CRDT.

As built (2026-12): the app has one linear Undo history for every Document and
the layout. A step keeps the Command call that made it, so the history doubles as a
log of calls that can be copied or run again
([PLAN.md §7.1–7.2](../PLAN.md)). A data step stores what changed, as a Patch that
goes both ways and that the app works out itself for any JSON; a layout step stores the
layouts before and after. Pixel layers are not JSON and will need a Patch of their own kind.

## Consequences

- Simpler and faster document model.
- Editing the same file on two machines (e.g. through a sync folder) produces a
  conflict copy, not a merge.
- Adding sync later would mean adopting a CRDT and migrating the model.
