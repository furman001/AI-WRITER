import re
from typing import Any

from app.infrastructure.extraction.common import (
    ExtractedDocument,
    ExtractionError,
    document,
    paragraph,
)


def decode_text(data: bytes) -> str:
    """UTF-8 (with or without a byte-order mark) or UTF-16 with a byte-order mark."""
    try:
        if data.startswith((b"\xff\xfe", b"\xfe\xff")):
            return data.decode("utf-16")
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ExtractionError("UNSUPPORTED_ENCODING") from None


def extract_text(data: bytes) -> ExtractedDocument:
    """Every non-empty line becomes a paragraph."""
    text = decode_text(data).replace("\r\n", "\n").replace("\r", "\n")
    blocks = [paragraph(line.strip()) for line in text.split("\n") if line.strip()]
    if not blocks:
        raise ExtractionError("NO_TEXT")
    return ExtractedDocument(document(blocks))


_HEADING = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
_BULLET = re.compile(r"^\s*[-*+]\s+(.*)$")
_NUMBERED = re.compile(r"^\s*\d+[.)]\s+(.*)$")
_QUOTE = re.compile(r"^\s*>\s?(.*)$")
_RULE = re.compile(r"^\s*([-*_])(\s*\1){2,}\s*$")


def _list_node(kind: str, items: list[str]) -> dict[str, Any]:
    return {
        "type": kind,
        "content": [{"type": "listItem", "content": [paragraph(item)]} for item in items],
    }


def extract_markdown(data: bytes) -> ExtractedDocument:
    """Headings, lists, quotes, rules and paragraphs. Inline Markdown is kept as plain text."""
    lines = decode_text(data).replace("\r\n", "\n").replace("\r", "\n").split("\n")
    blocks: list[dict[str, Any]] = []
    buffer: list[str] = []
    in_code = False
    code: list[str] = []

    def flush_paragraph() -> None:
        if buffer:
            blocks.append(paragraph(" ".join(part.strip() for part in buffer)))
            buffer.clear()

    index = 0
    while index < len(lines):
        line = lines[index]
        if line.strip().startswith("```"):
            flush_paragraph()
            if in_code:
                node: dict[str, Any] = {"type": "codeBlock"}
                if code:
                    node["content"] = [{"type": "text", "text": "\n".join(code)}]
                blocks.append(node)
                code = []
            in_code = not in_code
            index += 1
            continue
        if in_code:
            code.append(line)
            index += 1
            continue
        heading = _HEADING.match(line)
        bullet = _BULLET.match(line)
        numbered = _NUMBERED.match(line)
        quote = _QUOTE.match(line)
        if not line.strip():
            flush_paragraph()
        elif _RULE.match(line):
            flush_paragraph()
            blocks.append({"type": "horizontalRule"})
        elif heading:
            flush_paragraph()
            blocks.append(
                {
                    "type": "heading",
                    "attrs": {"level": len(heading.group(1))},
                    "content": [{"type": "text", "text": heading.group(2)}]
                    if heading.group(2)
                    else [],
                }
            )
        elif bullet or numbered:
            flush_paragraph()
            pattern = _BULLET if bullet else _NUMBERED
            items: list[str] = []
            while index < len(lines) and (match := pattern.match(lines[index])):
                items.append(match.group(1).strip())
                index += 1
            blocks.append(_list_node("bulletList" if bullet else "orderedList", items))
            continue
        elif quote:
            flush_paragraph()
            quoted: list[str] = []
            while index < len(lines) and (match := _QUOTE.match(lines[index])):
                quoted.append(match.group(1).strip())
                index += 1
            blocks.append(
                {"type": "blockquote", "content": [paragraph(" ".join(q for q in quoted if q))]}
            )
            continue
        else:
            buffer.append(line)
        index += 1
    flush_paragraph()
    if in_code and code:
        blocks.append({"type": "codeBlock", "content": [{"type": "text", "text": "\n".join(code)}]})
    blocks = [block for block in blocks if block.get("type") != "heading" or block.get("content")]
    if not blocks:
        raise ExtractionError("NO_TEXT")
    return ExtractedDocument(document(blocks))
