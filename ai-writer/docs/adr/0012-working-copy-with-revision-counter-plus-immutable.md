# ADR 0012: Working copy with revision counter plus immutable version checkpoints (D11)

**Status:** Accepted

## Context
A version per autosave would flood storage; plain overwrites lose history and race across tabs.

## Decision
Autosave updates the working copy with optimistic concurrency (`revision`); versions are created on meaningful events only.

## Consequences
Two-tab conflicts are detected (`DOCUMENT_REVISION_CONFLICT`). Version restore is a new version, never an overwrite.
