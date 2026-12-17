"""Web-search provider adapters."""

from app.core.config import Settings
from app.infrastructure.search.base import SearchHit, SearchProvider, SearchProviderError
from app.infrastructure.search.brave import BraveProvider
from app.infrastructure.search.demo import DemoSearchProvider


def build_search_provider(settings: Settings) -> SearchProvider | None:
    """The configured provider, or ``None`` when it cannot be used (no key)."""
    if settings.search_provider == "demo":
        return DemoSearchProvider()
    if settings.brave_api_key is None:
        return None
    return BraveProvider(settings.brave_api_key, settings.search_timeout_seconds)


__all__ = [
    "BraveProvider",
    "DemoSearchProvider",
    "SearchHit",
    "SearchProvider",
    "SearchProviderError",
    "build_search_provider",
]
