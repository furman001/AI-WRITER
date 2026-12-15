import io
import zipfile
from dataclasses import dataclass
from typing import Any

from app.infrastructure.images import sniff_image_type

OCR_IMAGE_TYPES = ("image/png", "image/jpeg", "image/webp")

SUPPORTED_EXTENSIONS: dict[str, str] = {
    ".txt": "text",
    ".md": "markdown",
    ".markdown": "markdown",
    ".docx": "docx",
    ".pdf": "pdf",
    # Pictures have no text until OCR reads them (ADR 0031). GIF is not offered for OCR.
    ".png": "image",
    ".jpg": "image",
    ".jpeg": "image",
    ".webp": "image",
}

# A decompressed .docx larger than this, or with this many parts, is treated as a zip bomb.
MAX_DOCX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
MAX_DOCX_PARTS = 2000


class ExtractionError(Exception):
    """The file cannot be turned into a document. ``code`` is stable and safe to show."""

    def __init__(self, code: str) -> None:
        self.code = code
        super().__init__(code)


@dataclass(frozen=True)
class ExtractedDocument:
    content: dict[str, Any]
    page_count: int | None = None


def kind_for_filename(filename: str) -> str | None:
    lowered = filename.lower()
    for extension, kind in SUPPORTED_EXTENSIONS.items():
        if lowered.endswith(extension):
            return kind
    return None


def validate_signature(kind: str, data: bytes) -> bool:
    """Does the content look like what the extension claims? (Cheap checks, before parsing.)"""
    if not data:
        return False
    if kind == "image":
        return sniff_image_type(data) in OCR_IMAGE_TYPES
    if kind == "pdf":
        return data[:1024].lstrip().startswith(b"%PDF-")
    if kind == "docx":
        if not data.startswith(b"PK\x03\x04"):
            return False
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                names = set(archive.namelist())
        except zipfile.BadZipFile:
            return False
        return "word/document.xml" in names and "[Content_Types].xml" in names
    # text and markdown: no NUL bytes (except in UTF-16, which starts with a byte-order mark)
    return data.startswith((b"\xff\xfe", b"\xfe\xff")) or b"\x00" not in data[:8192]


def paragraph(text: str) -> dict[str, Any]:
    node: dict[str, Any] = {"type": "paragraph"}
    if text:
        node["content"] = [{"type": "text", "text": text}]
    return node


def empty_to_placeholder(blocks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return blocks or [{"type": "paragraph"}]


def document(blocks: list[dict[str, Any]]) -> dict[str, Any]:
    return {"type": "doc", "content": empty_to_placeholder(blocks)}
