"""Plain-text extraction from ProseMirror JSON (used for search)."""

from typing import Any

_MAX_DEPTH = 64


def extract_text(content: dict[str, Any]) -> str:
    """All text in the document; each block (paragraph, heading, ...) on its own line."""
    lines: list[str] = []

    def walk(node: Any, depth: int) -> None:
        if depth > _MAX_DEPTH or not isinstance(node, dict):
            return
        if node.get("type") == "text":
            text = node.get("text")
            if isinstance(text, str):
                lines.append(text)
            return
        children = node.get("content")
        if isinstance(children, list):
            for child in children:
                walk(child, depth + 1)
        if node.get("type") not in (None, "doc"):
            lines.append("\n")

    walk(content, 0)
    return "".join(lines).strip()
