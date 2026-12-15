"""Turning files into editor content, and refusing bad files (no database needed)."""

import io
import json
import zipfile

import pytest
from pypdf import PdfReader, PdfWriter

from app.infrastructure.extraction import (
    ExtractionError,
    extract,
    kind_for_filename,
    validate_signature,
)
from app.infrastructure.extraction import docx as docx_module
from tests.file_samples import make_docx, make_pdf


def types(content: dict[str, object]) -> list[str]:
    blocks = content["content"]
    assert isinstance(blocks, list)
    return [str(block["type"]) for block in blocks]


def code_of(kind: str, data: bytes) -> str:
    with pytest.raises(ExtractionError) as caught:
        extract(kind, data, max_pdf_pages=100)
    return caught.value.code


def test_kind_follows_the_extension_only() -> None:
    assert kind_for_filename("A.TXT") == "text"
    assert kind_for_filename("notes.md") == "markdown"
    assert kind_for_filename("a.b.docx") == "docx"
    assert kind_for_filename("report.pdf") == "pdf"
    assert kind_for_filename("virus.exe") is None
    assert kind_for_filename("old.doc") is None
    assert kind_for_filename("noextension") is None


def test_signatures() -> None:
    assert validate_signature("pdf", make_pdf("x"))
    assert not validate_signature("pdf", b"hello")
    assert validate_signature("docx", make_docx())
    assert not validate_signature("docx", b"PK\x03\x04 not a real zip")
    assert not validate_signature("docx", b"hello")
    assert validate_signature("text", "سلام".encode())
    assert not validate_signature("text", b"abc\x00def")
    assert validate_signature("text", "hi".encode("utf-16"))
    assert not validate_signature("text", b"")


def test_a_zip_without_word_parts_is_not_a_docx() -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("readme.txt", "hello")
    assert not validate_signature("docx", buffer.getvalue())


def test_text_keeps_lines_and_urdu() -> None:
    result = extract("text", "پہلی سطر\r\n\r\nSecond line\n".encode(), max_pdf_pages=1)
    assert types(result.content) == ["paragraph", "paragraph"]
    assert "پہلی سطر" in json.dumps(result.content, ensure_ascii=False)


def test_text_encodings_and_errors() -> None:
    assert extract("text", "ok".encode("utf-8-sig"), max_pdf_pages=1)
    assert extract("text", "اردو".encode("utf-16"), max_pdf_pages=1)
    assert code_of("text", b"\xff\xfe\xfa\xfb\xfc") == "UNSUPPORTED_ENCODING"
    assert code_of("text", b"   \n\n  ") == "NO_TEXT"


def test_markdown_structure() -> None:
    source = (
        "# Title\n\nSome text\nwraps here.\n\n- a\n- b\n\n1. one\n2. two\n\n> quoted\n\n---\n\n"
        "```\ncode line\n```\n"
    )
    result = extract("markdown", source.encode(), max_pdf_pages=1)
    assert types(result.content) == [
        "heading",
        "paragraph",
        "bulletList",
        "orderedList",
        "blockquote",
        "horizontalRule",
        "codeBlock",
    ]
    assert "Some text wraps here." in json.dumps(result.content)


def test_docx_headings_marks_lists_tables_and_urdu() -> None:
    result = extract("docx", make_docx(), max_pdf_pages=1)
    assert types(result.content) == ["heading", "paragraph", "bulletList", "paragraph", "table"]
    dumped = json.dumps(result.content, ensure_ascii=False)
    assert '"bold"' in dumped
    assert '"italic"' in dumped
    assert "یہ ایک اردو جملہ ہے" in dumped
    assert dumped.count('"listItem"') == 2
    assert '"tableHeader"' in dumped


def test_docx_errors() -> None:
    assert code_of("docx", b"PK\x03\x04garbage") == "CORRUPT_FILE"
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("word/document.xml", "<broken")
        archive.writestr("[Content_Types].xml", "<Types/>")
    assert code_of("docx", buffer.getvalue()) == "CORRUPT_FILE"


def test_docx_zip_bomb_and_macros_are_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(docx_module, "MAX_DOCX_UNCOMPRESSED_BYTES", 100)
    assert code_of("docx", make_docx()) == "CORRUPT_FILE"
    monkeypatch.undo()

    buffer = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(make_docx())) as source, zipfile.ZipFile(buffer, "w") as target:
        for info in source.infolist():
            target.writestr(info, source.read(info))
        target.writestr("word/vbaProject.bin", b"macro")
    assert code_of("docx", buffer.getvalue()) == "UNSUPPORTED_FILE_TYPE"


def test_pdf_text_pages_and_errors() -> None:
    result = extract("pdf", make_pdf("Hello PDF", "Second page"), max_pdf_pages=10)
    assert result.page_count == 2
    dumped = json.dumps(result.content)
    assert "Hello PDF" in dumped
    assert "Second page" in dumped

    assert code_of("pdf", make_pdf(None)) == "NO_TEXT"  # like a scan
    assert code_of("pdf", b"%PDF-1.4 this is not really a pdf") == "CORRUPT_FILE"
    with pytest.raises(ExtractionError) as many:
        extract("pdf", make_pdf("a", "b", "c"), max_pdf_pages=2)
    assert many.value.code == "TOO_MANY_PAGES"


def test_encrypted_pdf_is_refused() -> None:
    writer = PdfWriter()
    writer.append(PdfReader(io.BytesIO(make_pdf("secret"))))
    writer.encrypt("password", algorithm="AES-256")
    buffer = io.BytesIO()
    writer.write(buffer)
    assert code_of("pdf", buffer.getvalue()) == "ENCRYPTED_FILE"


def test_unknown_kind_is_refused() -> None:
    assert code_of("exe", b"MZ") == "UNSUPPORTED_FILE_TYPE"
