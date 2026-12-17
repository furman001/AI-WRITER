"""The provider-neutral web-search interface (D6). Adapters implement ``SearchProvider``."""

from dataclasses import dataclass
from typing import Protocol


class SearchProviderError(Exception):
    """The search provider failed. The message is safe to log: no query text and no keys."""

    def __init__(self, message: str, *, status: int | None = None) -> None:
        super().__init__(message)
        self.status = status  # the provider's HTTP status code, when there was one


@dataclass(frozen=True)
class SearchHit:
    title: str
    url: str
    snippet: str
    site: str


class SearchProvider(Protocol):
    name: str

    async def search(self, query: str, *, count: int) -> list[SearchHit]:
        """Return up to ``count`` results, or raise ``SearchProviderError``."""
        ...
