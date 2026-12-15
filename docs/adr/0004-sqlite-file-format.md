# ADR-0004: SQLite as the native file format

Status: superseded (2026-12-15) by [ADR-0006](0006-project-folder.md) for the native format: a Project is a folder of Document files. SQLite may still come back for very large data inside a Project.

## Context

The native `.ues` file must hold rich text, grids, pages, images and later large
pixel layers, and must never be left corrupt by a crash.

## Decision

Each document is one SQLite database with `meta`, `objects` (the document tree
as typed JSON rows) and `blobs` (content-addressed binary data). Saving is
explicit (a Save button); crash recovery writes unsaved changes to a separate
recovery file every few seconds.

## Alternatives

- A zip of JSON plus assets (like .docx/.odt): readable with any unzip tool, but
  every save rewrites the whole file, which gets slow once large images arrive.

## Consequences

- Atomic saves; stays fast for big sheets and images.
- Needs a native SQLite module packaged for each OS.
- Inspecting a file needs a SQLite tool; `docs/format.md` documents the schema.
- No version history in the first release; it can be added later as snapshot rows.
