"""The provider-neutral AI interface (decision D3). Adapters implement ``AiProvider``."""

from typing import Protocol


class AiProviderError(Exception):
    """The provider failed. The message is safe to log: it never contains prompts or keys."""

    def __init__(self, message: str, *, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status  # the provider's HTTP status code, when there was one


class AiOutputTooLongError(AiProviderError):
    """The answer was cut off by the model's output limit, so it would be incomplete."""


class AiProvider(Protocol):
    name: str

    async def generate(self, *, system: str, prompt: str) -> str:
        """Return the model's text answer, or raise ``AiProviderError``."""
        ...

    async def read_file(self, *, system: str, prompt: str, data: bytes, mime_type: str) -> str:
        """Return the model's text answer about a file (a PDF or a picture), or raise."""
        ...
