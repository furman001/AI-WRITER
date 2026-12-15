"""Recognise the image types the editor accepts, from the bytes (never from the file name)."""

ALLOWED_IMAGE_TYPES = ("image/png", "image/jpeg", "image/webp", "image/gif")


def sniff_image_type(data: bytes) -> str | None:
    """The content type if ``data`` starts like a PNG, JPEG, WebP or GIF; otherwise ``None``.

    SVG is deliberately not accepted: it is a document that can carry scripts.
    """
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None
