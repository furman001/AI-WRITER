# ADR 0032: Word and PDF export

Status: accepted

## Decision
- **Word (.docx)** is built in the browser from the editor's JSON with the `docx` npm package (MIT, new dependency, approved). Nothing is sent to the server, there is no schema change and no new route. Pictures are fetched through the authenticated API and embedded (WebP is converted to PNG, because Word cannot read WebP); a picture that cannot be loaded becomes `[image: description]`.
- Mapped: title, headings 1-6, bold, italic, underline, strikethrough, sub/superscript, highlight, text colour, font size, inline code, links (only `http`, `https`, `mailto`), alignment, line spacing, bullet/ordered (with start number)/check lists with nesting, block quotes, code blocks, horizontal rules, tables (header row, column and row spans) and pictures (scaled to the page width, with description as alt text).
- Urdu and other right-to-left text: a paragraph is right-to-left when its first letter is from an Arabic-script or Hebrew range; such paragraphs and runs are marked bidirectional with complex-script fonts, so Word shows them right-to-left. Tables whose text starts with a right-to-left letter are mirrored.
- Fonts: Calibri, with Arial for Arabic-script text and Consolas for code. If the reader's PC lacks a font, Word substitutes one. Urdu is not set in a Nastaliq face.
- **PDF** uses the browser's own print engine: the PDF button sets the page title (browsers use it as the suggested file name) and opens the print dialog, where the owner chooses "Save as PDF". A print stylesheet hides the app (menus, toolbar, panels), sets A4 with 18 mm margins, keeps colours, avoids breaking table rows, code blocks, quotes and pictures across pages, and removes the editor frame. No library, no font file, and Urdu letter-joining is done by the browser.
- TXT and Markdown export (ADR 0027) are unchanged.

## Limits (known)
- Not exported to Word: find highlights (never exported), ordered-list `start` beyond the first item of a list, custom fonts, cell background colours, merged cells that span rows in unusual ways were not tested beyond a simple span, pictures wider than the page are scaled (not cropped), animated GIFs become still pictures.
- Word's "Title" paragraph is added from the document title.
- PDF depends on the browser's print dialog: the file name suggestion, headers/footers (browsers may add date and URL unless "Headers and footers" is switched off in the dialog) and the page size choice are the browser's.
- Tested here: unit tests that read the generated package, a sample opened with python-docx and LibreOffice (rendered with Urdu, lists, table, picture), and Chromium's print-to-PDF over three pages. **Not tested with Microsoft Word itself.**
