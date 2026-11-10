# ADR-0003: One writer per file, with an operation log

Status: accepted (2026-11)

## Context

The first plan proposed a CRDT (Loro) so edits from several people or devices
could merge. Nobody needs that yet, and a CRDT costs memory on large grids and
is a hard dependency to replace.

## Decision

A file has one writer at a time. Edits are commands recorded in an operation
log; undo applies their inverses. No CRDT.

## Consequences

- Simpler and faster document model.
- Editing the same file on two machines (e.g. through a sync folder) produces a
  conflict copy, not a merge.
- Adding sync later would mean adopting a CRDT and migrating the model.
