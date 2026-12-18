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
the layout. A step stores the state before and after it, not an inverse
operation, and keeps the Command call that made it, so the history doubles as a
log of calls that can be copied or run again
([PLAN.md §7.1–7.2](../PLAN.md)). Large Documents (big sheets, pixel layers) will
need steps that store a change rather than whole states; that is still to do.
The Flow editor needs them too: its library's changes are already small and can be inverted ([ADR-0005](0005-flowing-text-first.md)).

## Consequences

- Simpler and faster document model.
- Editing the same file on two machines (e.g. through a sync folder) produces a
  conflict copy, not a merge.
- Adding sync later would mean adopting a CRDT and migrating the model.
