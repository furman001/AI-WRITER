import io
import zipfile
from typing import Any

from docx import Document as open_docx
from docx.table import Table
from docx.text.paragraph import Paragraph

from app.infrastructure.extraction.common import (
    MAX_DOCX_PARTS,
    MAX_DOCX_UNCOMPRESSED_BYTES,
    ExtractedDocument,
    ExtractionError,
    document,
    paragraph,
)


def _runs(source: Paragraph) -> list[dict[str, Any]]:
    nodes: list[dict[str, Any]] = []
    for run in source.runs:
        if not run.text:
            continue
        marks: list[dict[str, Any]] = []
        if run.bold:
            marks.append({"type": "bold"})
        if run.italic:
            marks.append({"type": "italic"})
        if run.underline:
            marks.append({"type": "underline"})
        if run.font.strike:
            marks.append({"type": "strike"})
        node: dict[str, Any] = {"type": "text", "text": run.text}
        if marks:
            node["marks"] = marks
        nodes.append(node)
    return nodes


def _block(source: Paragraph) -> dict[str, Any] | None:
    inline = _runs(source)
    if not inline:
        return None
    style = (source.style.name if source.style is not None and source.style.name else "").lower()
    if style == "title":
        return {"type": "heading", "attrs": {"level": 1}, "content": inline}
    if style.startswith("heading "):
        level = style.removeprefix("heading ").strip()
        return {
            "type": "heading",
            "attrs": {"level": min(6, max(1, int(level) if level.isdigit() else 1))},
            "content": inline,
        }
    return {"type": "paragraph", "content": inline}


def _list_kind(source: Paragraph) -> str | None:
    style = (source.style.name if source.style is not None and source.style.name else "").lower()
    if style.startswith("list bullet"):
        return "bulletList"
    if style.startswith("list number"):
        return "orderedList"
    return None


def _table(source: Table) -> dict[str, Any] | None:
    rows: list[dict[str, Any]] = []
    for row_index, row in enumerate(source.rows):
        cells: list[dict[str, Any]] = []
        for cell in row.cells:
            blocks = [b for p in cell.paragraphs if (b := _block(p)) is not None]
            if blocks and blocks[0]["type"] == "heading":
                blocks[0] = {"type": "paragraph", "content": blocks[0]["content"]}
            cells.append(
                {
                    "type": "tableHeader" if row_index == 0 else "tableCell",
                    "content": [b for b in blocks if b["type"] == "paragraph"] or [paragraph("")],
                }
            )
        rows.append({"type": "tableRow", "content": cells})
    return {"type": "table", "content": rows} if rows else None


def _check_archive(data: bytes) -> None:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            infos = archive.infolist()
            if len(infos) > MAX_DOCX_PARTS:
                raise ExtractionError("CORRUPT_FILE")
            if sum(info.file_size for info in infos) > MAX_DOCX_UNCOMPRESSED_BYTES:
                raise ExtractionError("CORRUPT_FILE")
            if any("vbaproject" in info.filename.lower() for info in infos):
                raise ExtractionError("UNSUPPORTED_FILE_TYPE")
    except zipfile.BadZipFile:
        raise ExtractionError("CORRUPT_FILE") from None


def extract_docx(data: bytes) -> ExtractedDocument:
    """Paragraphs, headings, simple lists, bold/italic/underline/strike and tables."""
    _check_archive(data)
    try:
        source = open_docx(io.BytesIO(data))
        blocks: list[dict[str, Any]] = []
        for child in source.iter_inner_content():
            if isinstance(child, Paragraph):
                kind = _list_kind(child)
                block = _block(child)
                if block is None:
                    continue
                if kind is None:
                    blocks.append(block)
                    continue
                item = {
                    "type": "listItem",
                    "content": [{"type": "paragraph", "content": block["content"]}],
                }
                if blocks and blocks[-1]["type"] == kind:
                    blocks[-1]["content"].append(item)
                else:
                    blocks.append({"type": kind, "content": [item]})
            elif isinstance(child, Table):
                table = _table(child)
                if table is not None:
                    blocks.append(table)
    except ExtractionError:
        raise
    except Exception:  # python-docx and lxml raise many types for damaged files
        raise ExtractionError("CORRUPT_FILE") from None
    if not blocks:
        raise ExtractionError("NO_TEXT")
    return ExtractedDocument(document(blocks))
