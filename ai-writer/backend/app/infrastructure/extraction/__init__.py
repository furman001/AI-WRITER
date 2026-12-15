"""Turn an uploaded file's bytes into editor content (ProseMirror JSON). Pure functions."""

from app.infrastructure.extraction.common import (
    SUPPORTED_EXTENSIONS,
    ExtractedDocument,
    ExtractionError,
    kind_for_filename,
    validate_signature,
)
from app.infrastructure.extraction.docx import extract_docx
from app.infrastructure.extraction.pdf import count_pdf_pages, extract_pdf
from app.infrastructure.extraction.text import extract_markdown, extract_text


def extract(kind: str, data: bytes, *, max_pdf_pages: int) -> ExtractedDocument:
    """Dispatch by file kind. Raises ``ExtractionError`` (with a stable code) on bad input."""
    if kind == "text":
        return extract_text(data)
    if kind == "markdown":
        return extract_markdown(data)
    if kind == "docx":
        return extract_docx(data)
    if kind == "pdf":
        return extract_pdf(data, max_pages=max_pdf_pages)
    raise ExtractionError("UNSUPPORTED_FILE_TYPE")


__all__ = [
    "SUPPORTED_EXTENSIONS",
    "ExtractedDocument",
    "ExtractionError",
    "count_pdf_pages",
    "extract",
    "kind_for_filename",
    "validate_signature",
]
