# ADR 0027: Phase 6 Part C - TXT and Markdown export in the browser

Status: accepted

## Decision
- Two buttons in the editor (TXT, Markdown) build the file in the browser from the editor's current content and download it. No backend route, no database change, no new package, nothing is uploaded.
- Own small converters (`features/documents/export/toMarkdown.ts`, `toPlainText.ts`) for the supported content: headings, paragraphs, bold, italic, strikethrough, underline, highlight, sub/superscript, links, code, quotes, code blocks, rules, bullet/numbered/task lists (nested), tables. Unknown node types fall back to their children's text.
- Files are UTF-8 (the .txt gets a byte-order mark so Windows Notepad reads Urdu correctly). File names keep letters of any language, digits, spaces and `. _ -`.
- Markdown has no native underline, highlight or sub/superscript, so those use inline HTML or `==x==`; viewers that do not understand them show the text without formatting.

## Not included
Word (.docx), HTML and server-side PDF. PDF is available through Print, "Save as PDF". Word export needs a new package or a backend exporter and is a separate decision.
