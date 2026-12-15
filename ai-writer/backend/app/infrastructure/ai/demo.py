"""A fake provider: lets you try the screens without a key, and keeps tests offline."""


class DemoProvider:
    name = "demo"

    async def generate(self, *, system: str, prompt: str) -> str:
        del system
        snippet = prompt.strip().replace("\n", " ")[:80]
        return f"[Demo suggestion] {snippet}"

    async def read_file(self, *, system: str, prompt: str, data: bytes, mime_type: str) -> str:
        del system, prompt, data
        return f"[Demo OCR] Text read from a {mime_type} file."
