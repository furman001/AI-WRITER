# ADR 0014: PDF libraries: pypdf to read, WeasyPrint to write; avoid PyMuPDF (D4)

**Status:** Accepted (subject to Phase 9 rendering test)

## Context
PyMuPDF is AGPL-licensed (or commercially licensed), a problem for a commercial SaaS.

## Decision
pypdf for extraction, WeasyPrint (HTML/CSS to PDF, good bidi/Arabic-script shaping) for generation, python-docx for DOCX with small raw-XML helpers for fields.

## Consequences
A rendering test with Urdu and English golden documents decides the final renderer before Phase 9.
