import io
import re
from typing import Any

from pypdf import PdfReader
from pypdf.errors import PyPdfError

from app.infrastructure.extraction.common import (
    ExtractedDocument,
    ExtractionError,
    document,
    paragraph,
)


def count_pdf_pages(data: bytes, *, max_pages: int) -> int:
    """The page count of a PDF that may be sent for OCR. Raises ``ExtractionError``."""
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise ExtractionError("ENCRYPTED_FILE")
        count = len(reader.pages)
    except ExtractionError:
        raise
    except (PyPdfError, ValueError, KeyError, TypeError, RecursionError, OSError):
        raise ExtractionError("CORRUPT_FILE") from None
    if count > max_pages:
        raise ExtractionError("TOO_MANY_PAGES")
    return count


def extract_pdf(data: bytes, *, max_pages: int) -> ExtractedDocument:
    """Selectable text only. Scanned PDFs have none (they can be read with OCR, ADR 0031)."""
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise ExtractionError("ENCRYPTED_FILE")
        page_count = len(reader.pages)
        if page_count > max_pages:
            raise ExtractionError("TOO_MANY_PAGES")
        blocks: list[dict[str, Any]] = []
        for page in reader.pages:
            text = (page.extract_text() or "").replace("\r", "\n")
            # Blank line = new paragraph; single line breaks inside a paragraph are just wrapping.
            for chunk in re.split(r"\n\s*\n", text):
                joined = " ".join(line.strip() for line in chunk.split("\n") if line.strip())
                if joined:
                    blocks.append(paragraph(joined))
    except ExtractionError:
        raise
    except (PyPdfError, ValueError, KeyError, TypeError, RecursionError, OSError):
        raise ExtractionError("CORRUPT_FILE") from None
    if not blocks:
        raise ExtractionError("NO_TEXT")
    return ExtractedDocument(document(blocks), page_count=page_count)
