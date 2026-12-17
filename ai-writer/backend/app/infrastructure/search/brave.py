"""Brave Search API adapter. Uses the key from backend/.env only; sends only the search text.

The pages in the results are never opened by the server: only Brave's titles, links and snippets
are read.
"""

import html
import re
from urllib.parse import urlparse

import httpx
from pydantic import SecretStr

from app.infrastructure.search.base import SearchHit, SearchProviderError

BASE_URL = "https://api.search.brave.com/res/v1/web/search"
_TAGS = re.compile(r"<[^>]+>")
_SPACES = re.compile(r"\s+")


def clean_text(value: object, limit: int) -> str:
    """Plain text: tags removed, entities decoded, white space collapsed, length capped."""
    text = html.unescape(_TAGS.sub("", str(value or "")))
    return _SPACES.sub(" ", text).strip()[:limit]


def safe_url(value: object) -> str | None:
    """Only absolute http(s) addresses are kept (never ``javascript:`` or ``data:``)."""
    url = str(value or "").strip()
    if len(url) > 2000:
        return None
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    return url


class BraveProvider:
    name = "brave"

    def __init__(
        self, api_key: SecretStr, timeout: float, client: httpx.AsyncClient | None = None
    ) -> None:
        self._api_key = api_key
        self._client = client or httpx.AsyncClient(timeout=timeout)

    async def search(self, query: str, *, count: int) -> list[SearchHit]:
        try:
            response = await self._client.get(
                BASE_URL,
                headers={
                    "X-Subscription-Token": self._api_key.get_secret_value(),
                    "Accept": "application/json",
                },
                params={"q": query, "count": count, "text_decorations": "false"},
            )
        except httpx.HTTPError as exc:
            raise SearchProviderError(f"Brave request failed ({type(exc).__name__}).") from exc
        if response.status_code != 200:
            raise SearchProviderError(
                f"Brave answered with HTTP {response.status_code}.", status=response.status_code
            )
        try:
            items = response.json()["web"]["results"]
        except (ValueError, KeyError, TypeError):
            return []  # no web results for this search
        hits: list[SearchHit] = []
        for item in items if isinstance(items, list) else []:
            if not isinstance(item, dict):
                continue
            url = safe_url(item.get("url"))
            title = clean_text(item.get("title"), 300)
            if url is None or not title:
                continue
            site = urlparse(url).hostname or ""
            hits.append(
                SearchHit(
                    title=title,
                    url=url,
                    snippet=clean_text(item.get("description"), 600),
                    site=site.removeprefix("www."),
                )
            )
            if len(hits) >= count:
                break
        return hits

    async def aclose(self) -> None:
        await self._client.aclose()
