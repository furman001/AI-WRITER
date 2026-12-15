# ADR 0024: Phase 6 Part A - editor toolbar, counts and per-paragraph direction

Status: accepted

## Context
Urdu (right-to-left) and English text are mixed in one document. The basic editor had no formatting controls.

## Decision
- Toolbar with bold, italic, headings 1-2, bullet and numbered lists, quote, undo, redo. Buttons are disabled when the document is read-only or in conflict, and expose `aria-pressed`.
- Word and character counts, words counted between spaces (works for Urdu).
- A small Tiptap extension (`bidiDirection.ts`) sets `dir="auto"` on every text block, so each paragraph takes its direction from its first strong character. Nothing is stored: the saved JSON is unchanged.
- The extension imports `Extension` from `@tiptap/react` (it re-exports core), so no new dependency was added.

## Consequences
No database or API change. Alignment of lists and quotes uses CSS logical properties. Manual alignment buttons are not offered. Part B (version history) is a separate update with its own migration.
