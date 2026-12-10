# ADR 0011: Tiptap with ProseMirror JSON as the canonical document format

**Status:** Accepted

## Context
Plain text cannot preserve headings, lists, tables and formatting; HTML is lossy.

## Decision
Documents are stored as ProseMirror JSON plus derived plain text. Phase 1 ships a tested minimal wrapper only (`dir="auto"` for mixed Urdu/English).

## Consequences
Exporters map ProseMirror JSON to DOCX/PDF. Only the open-source Tiptap core is used; paid extensions are avoided.
