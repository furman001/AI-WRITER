# ADR 0025: Phase 6 Part A2 - Word-style editor features

Status: accepted

## Context
The owner asked for MS-Word-like features: text formatting, paragraph tools, insert, find and replace, print.

## Decision
- New dependencies (all official Tiptap, pinned to the same 3.x line as the rest): text-style (font size, colour), highlight, text-align, subscript, superscript, table, list (task lists).
- Underline, strikethrough, links, code blocks and horizontal rule come from StarterKit (already installed).
- Alignment uses `start/center/end/justify` so it follows each paragraph's direction (Urdu and English).
- Line spacing is a small own extension (`blockLineHeight`): a paragraph/heading attribute limited to 1, 1.15, 1.5, 2; any other value is never rendered.
- Find and replace is a small own extension (`findReplace`): decorations only, replacement is a normal undoable edit and saves like any edit. Matches never span two blocks.
- Links: only http, https and mailto are accepted (own check plus Tiptap's), opened with `rel="noopener noreferrer nofollow"` in a new tab.
- Print: `window.print()` with print CSS that shows only the title and the document.
- No database or API change. Backend text extraction already walks any node type, so search covers tables and lists.

## Not included (on purpose)
- Images: they need private storage (Phase 7, security rule 8).
- Paragraph indent buttons (no official extension; lists nest with Tab) and a page-style (paper) view.
- Ctrl+F is not overridden; the browser's own find still works.

## Consequences
Stored JSON gains new node and mark types (table, taskList, textStyle, highlight, ...). Older documents are unaffected.
